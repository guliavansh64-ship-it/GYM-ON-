/* Standalone admin authentication (#separate-admin): completely isolated from user-app accounts
   in db.json and from user session cookies (gymsid). Admins authenticate only through
   /api/admin/auth/* against DATA_DIR/admin.json and receive a dedicated gymon_admin cookie. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { atomicWrite } from './durable.js';
import { hashPassword, verifyPassword, passwordProblem, nameKey, MIN_LENGTH, MAX_LENGTH } from './password.js';
import { MAX_PASSKEYS, passkeyName, transportsOf } from './passkeys-store.js';

const PARAMS = { ln: 15, r: 8, p: 1 };
const DUMMY_HASH = '$scrypt$v=1$ln=15,r=8,p=1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const POLICY_ERRORS = {
  'too-short': `the password needs at least ${MIN_LENGTH} characters`,
  'too-long': `the password can have at most ${MAX_LENGTH} characters`,
  'too-common': 'this password is too easy to guess',
};

function cleanUsername(raw) {
  return String(raw || '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
}

function validateUsername(username) {
  const clean = cleanUsername(username);
  if (clean.length < 2 || clean.length > 40) {
    return { ok: false, error: 'enter an admin username (2 to 40 characters)', code: 'username-invalid' };
  }
  return { ok: true, clean };
}

export function createAdminAuth({ dataDir, secret, secure = false, sameSite = 'Lax', sessionDays = 90, env = process.env }) {
  const file = path.join(dataDir, 'admin.json');
  const COOKIE = secure ? '__Host-gymon_admin' : 'gymon_admin';
  const SECURE_ATTR = secure ? ' Secure;' : '';
  const maxAge = Math.max(1, Number(sessionDays) || 90) * 86400;

  let record = null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    const hasCreds = Array.isArray(parsed?.creds) && parsed.creds.length > 0;
    if (parsed && typeof parsed === 'object' && parsed.id && parsed.username && (parsed.pw || hasCreds)) {
      record = parsed;
    }
  } catch { /* not configured yet */ }

  // Optional zero-touch bootstrap via ADMIN_USERNAME + ADMIN_PASSWORD environment variables.
  if (!record && env.ADMIN_USERNAME && env.ADMIN_PASSWORD) {
    const username = cleanUsername(env.ADMIN_USERNAME);
    const problem = passwordProblem(env.ADMIN_PASSWORD);
    if (username.length >= 2 && username.length <= 40 && !problem) {
      const salt = crypto.randomBytes(16);
      const key = crypto.scryptSync(String(env.ADMIN_PASSWORD).normalize('NFKC'), salt, 32, {
        N: 2 ** PARAMS.ln, r: PARAMS.r, p: PARAMS.p, maxmem: 128 * 2 ** PARAMS.ln * PARAMS.r + 16 * 1024 * 1024
      });
      record = {
        id: 'adm_' + crypto.randomBytes(6).toString('hex'),
        username,
        key: nameKey(username),
        pw: `$scrypt$v=1$ln=${PARAMS.ln},r=${PARAMS.r},p=${PARAMS.p}$${salt.toString('base64')}$${key.toString('base64')}`,
        sv: 0,
        created: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      atomicWrite(file, JSON.stringify(record, null, 2), 0o600);
    }
  }

  const save = () => {
    atomicWrite(file, JSON.stringify(record, null, 2), 0o600);
  };

  const sign = payload => {
    const mac = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    return payload + '.' + mac;
  };

  const verifySig = token => {
    const i = token.lastIndexOf('.');
    if (i < 0) return null;
    const payload = token.slice(0, i), mac = token.slice(i + 1);
    const expect = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    try {
      if (!crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expect))) return null;
    } catch { return null; }
    return payload;
  };

  const cookieValues = (req, name) => {
    const out = [];
    for (const c of (req.headers.cookie || '').split(';')) {
      const i = c.indexOf('=');
      if (i < 0) continue;
      if (c.slice(0, i).trim() === name) out.push(c.slice(i + 1).trim());
    }
    return out;
  };

  const readToken = req => {
    const vals = cookieValues(req, COOKIE);
    if (!vals.length || vals.some(v => v !== vals[0])) return null;
    return vals[0];
  };

  const credsOf = (adm = record) => (Array.isArray(adm?.creds) ? adm.creds : []);

  const publicAdmin = adm => (adm ? {
    id: adm.id,
    username: adm.username,
    name: adm.username,
    admin: true,
    owner: true,
    standalone: true,
    hasPassword: !!adm.pw,
    passkeyCount: credsOf(adm).length,
  } : null);

  const methods = () => (!record
    ? { passkey: true, password: true }
    : { passkey: credsOf(record).length > 0, password: !!record.pw });

  const makeCredRow = cred => {
    const now = new Date().toISOString();
    const label = passkeyName(cred.name);
    return {
      id: cred.id,
      publicKey: cred.publicKey,
      counter: cred.counter || 0,
      transports: transportsOf(cred.transports),
      ...(label ? { name: label } : {}),
      created: now,
      lastUsed: now,
    };
  };

  function readSession(req) {
    if (!record) return null;
    const tok = readToken(req);
    if (!tok) return null;
    const payload = verifySig(tok);
    if (!payload) return null;
    const parts = payload.split(':');
    if (parts.length !== 4 || parts[0] !== 'adm') return null;
    const [, id, exp, ver] = parts;
    if (!id || id !== record.id || +exp < Date.now()) return null;
    const claimed = Number(ver);
    if (!Number.isInteger(claimed) || claimed !== (record.sv || 0)) return null;
    return {
      id: record.id,
      username: record.username,
      name: record.username,
      admin: true,
      owner: true,
      isStandaloneAdmin: true,
    };
  }

  function makeCookie(adm = record) {
    const exp = Date.now() + maxAge * 1000;
    const tok = sign(`adm:${adm.id}:${exp}:${adm.sv || 0}`);
    return `${COOKIE}=${tok}; Path=/; Max-Age=${maxAge}; HttpOnly;${SECURE_ATTR} SameSite=${sameSite}`;
  }

  const clearCookie = `${COOKIE}=; Path=/; Max-Age=0; HttpOnly;${SECURE_ATTR} SameSite=${sameSite}`;

  async function setup({ username, password }) {
    if (record) return { ok: false, status: 409, error: 'admin account already configured', code: 'already-configured' };
    const u = validateUsername(username);
    if (!u.ok) return { ok: false, status: 400, error: u.error, code: u.code };
    const prob = passwordProblem(password, u.clean);
    if (prob) return { ok: false, status: 400, error: POLICY_ERRORS[prob] || 'invalid password', code: prob };
    const pw = await hashPassword(password);
    if (record) return { ok: false, status: 409, error: 'admin account already configured', code: 'already-configured' };
    const now = new Date().toISOString();
    record = {
      id: 'adm_' + crypto.randomBytes(6).toString('hex'),
      username: u.clean,
      key: nameKey(u.clean),
      pw,
      creds: [],
      sv: 0,
      created: now,
      updatedAt: now,
    };
    save();
    return { ok: true, admin: publicAdmin(record), cookie: makeCookie(record) };
  }

  function setupWithPasskey({ id, username, cred }) {
    if (record) return { ok: false, status: 409, error: 'admin account already configured', code: 'already-configured' };
    const u = validateUsername(username);
    if (!u.ok) return { ok: false, status: 400, error: u.error, code: u.code };
    if (!cred?.id || !cred?.publicKey) return { ok: false, status: 400, error: 'invalid passkey credential', code: 'invalid-credential' };
    const now = new Date().toISOString();
    record = {
      id: id || ('adm_' + crypto.randomBytes(6).toString('hex')),
      username: u.clean,
      key: nameKey(u.clean),
      pw: null,
      creds: [makeCredRow(cred)],
      sv: 0,
      created: now,
      updatedAt: now,
    };
    save();
    return { ok: true, admin: publicAdmin(record), cookie: makeCookie(record) };
  }

  function listPasskeys() {
    const passkeys = credsOf(record).map(({ id, name, created, lastUsed, transports }) => ({
      id,
      name: name || null,
      created: created || null,
      lastUsed: lastUsed || null,
      transports: transports || [],
    }));
    const ways = passkeys.length + (record?.pw ? 1 : 0);
    return {
      passkeys,
      hasPassword: !!record?.pw,
      lastWayIn: ways <= 1,
      maxPasskeys: MAX_PASSKEYS,
    };
  }

  function findCred(credId) {
    return credsOf(record).find(c => c.id === credId) || null;
  }

  function credDescriptors() {
    return credsOf(record).map(c => ({ id: c.id, transports: c.transports || [] }));
  }

  function loginWithPasskey(credId, newCounter) {
    if (!record) return { ok: false, status: 409, error: 'admin account not configured yet', code: 'not-configured' };
    const cred = findCred(credId);
    if (!cred) return { ok: false, status: 404, error: 'unknown admin passkey', code: 'unknown-credential' };
    cred.counter = newCounter;
    cred.lastUsed = new Date().toISOString();
    record.updatedAt = cred.lastUsed;
    save();
    return { ok: true, admin: publicAdmin(record), cookie: makeCookie(record) };
  }

  function addCred(cred) {
    if (!record) return { ok: false, status: 409, error: 'admin account not configured', code: 'not-configured' };
    const list = credsOf(record);
    if (list.length >= MAX_PASSKEYS) {
      return { ok: false, status: 409, error: `admin account can have at most ${MAX_PASSKEYS} passkeys`, code: 'passkey-limit' };
    }
    if (list.some(c => c.id === cred.id)) {
      return { ok: false, status: 409, error: 'passkey already registered', code: 'credential-exists' };
    }
    record.creds = [...list, makeCredRow(cred)];
    record.updatedAt = new Date().toISOString();
    save();
    return { ok: true, ...listPasskeys(), admin: publicAdmin(record) };
  }

  function removeCred(credId) {
    if (!record) return { ok: false, status: 409, error: 'admin account not configured', code: 'not-configured' };
    const list = [...credsOf(record)];
    const idx = list.findIndex(c => c.id === credId);
    if (idx < 0) return { ok: false, status: 404, error: 'passkey not found', code: 'not-found' };
    if (list.length + (record.pw ? 1 : 0) <= 1) {
      return { ok: false, status: 409, error: 'cannot remove the last sign-in method for the admin account', code: 'last-way-in' };
    }
    const [removed] = list.splice(idx, 1);
    record.creds = list;
    record.updatedAt = new Date().toISOString();
    save();
    return { ok: true, removed, ...listPasskeys(), admin: publicAdmin(record) };
  }

  async function login({ username, password }) {
    if (!record) return { ok: false, status: 409, error: 'admin account not configured yet', code: 'not-configured' };
    const key = nameKey(cleanUsername(username));
    const pw = typeof password === 'string' ? password : '';
    const userOk = !!key && key === record.key;
    const hash = userOk && record.pw ? record.pw : DUMMY_HASH;
    const match = await verifyPassword(pw, hash);
    if (userOk && !record.pw) {
      return { ok: false, status: 401, error: 'this admin account signs in with a passkey', code: 'use-passkey' };
    }
    if (!userOk || !record.pw || !match) {
      return { ok: false, status: 401, error: 'wrong admin username or password', code: 'bad-credentials' };
    }
    return { ok: true, admin: publicAdmin(record), cookie: makeCookie(record) };
  }

  async function changePassword({ currentPassword, newPassword }) {
    if (!record) return { ok: false, status: 409, error: 'admin account not configured', code: 'not-configured' };
    if (record.pw) {
      const curOk = await verifyPassword(typeof currentPassword === 'string' ? currentPassword : '', record.pw);
      if (!curOk) return { ok: false, status: 401, error: 'wrong current password', code: 'bad-credentials' };
    }
    const prob = passwordProblem(newPassword, record.username);
    if (prob) return { ok: false, status: 400, error: POLICY_ERRORS[prob] || 'invalid password', code: prob };
    record.pw = await hashPassword(newPassword);
    record.sv = (record.sv || 0) + 1;
    record.updatedAt = new Date().toISOString();
    save();
    return { ok: true, admin: publicAdmin(record), cookie: makeCookie(record) };
  }

  return {
    COOKIE,
    isConfigured: () => !!record,
    getRecord: () => record,
    publicAdmin: () => publicAdmin(record),
    methods,
    validateUsername,
    listPasskeys,
    findCred,
    credDescriptors,
    readSession,
    makeCookie,
    clearCookie,
    setup,
    setupWithPasskey,
    login,
    loginWithPasskey,
    addCred,
    removeCred,
    changePassword,
  };
}
