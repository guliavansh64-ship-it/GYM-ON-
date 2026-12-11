/* FIRST_USER_ADMIN (#328): the first profile made on an instance with no profiles becomes its
   admin, through either way of registering. Never retroactive — an instance that already has
   profiles changes nothing. Off unless FIRST_USER_ADMIN=1. Real server.js in a child, the
   same harness as server-passkeys.test.js. */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { hashPassword } from '../password.js';
import { boundPort } from './helpers.mjs';

const API = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECRET = crypto.randomBytes(32).toString('hex');
const ORIGIN = 'http://localhost:8080';
const b64u = b => Buffer.from(b).toString('base64url');
const sha = b => crypto.createHash('sha256').update(b).digest();

const mintSession = (uid, sv = 0) => {
  const payload = `${uid}:${Date.now() + 86400000}:${sv}`;
  return 'gymsid=' + payload + '.' + crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
};

// Just enough CBOR for an attestation object: a map of text keys to text, bytes or an empty map.
const cborHead = (major, n) => n < 24 ? Buffer.from([(major << 5) | n])
  : n < 256 ? Buffer.from([(major << 5) | 24, n]) : Buffer.from([(major << 5) | 25, n >> 8, n & 255]);
const cborText = s => Buffer.concat([cborHead(3, Buffer.byteLength(s)), Buffer.from(s)]);
const cborBytes = b => Buffer.concat([cborHead(2, b.length), b]);

function softPasskey() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  const cose = Buffer.concat([
    Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]), Buffer.from(jwk.x, 'base64url'),
    Buffer.from([0x22, 0x58, 0x20]), Buffer.from(jwk.y, 'base64url')
  ]);
  const raw = crypto.randomBytes(16);
  const id = b64u(raw);
  let counter = 0;
  return {
    id,
    row: (userId, extra = {}) => ({ id, userId, publicKey: cose.toString('base64url'), counter: 0, transports: ['internal'], ...extra }),
    // What navigator.credentials.create() hands back, serialised the way lib/api.js does.
    attestation(challenge, { origin = ORIGIN } = {}) {
      const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge, origin, crossOrigin: false }));
      const len = Buffer.from([raw.length >> 8, raw.length & 255]);
      const authData = Buffer.concat([sha('localhost'), Buffer.from([0x45]), Buffer.alloc(4), Buffer.alloc(16), len, raw, cose]);
      const attestationObject = Buffer.concat([
        Buffer.from([0xa3]), cborText('fmt'), cborText('none'), cborText('attStmt'), Buffer.from([0xa0]),
        cborText('authData'), cborBytes(authData)
      ]);
      return {
        id, rawId: id, type: 'public-key', clientExtensionResults: {}, authenticatorAttachment: 'platform',
        response: { clientDataJSON: b64u(clientDataJSON), attestationObject: b64u(attestationObject), transports: ['internal', 'hybrid'] }
      };
    },
    assertion(challenge) {
      const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge, origin: ORIGIN, crossOrigin: false }));
      const c = Buffer.alloc(4); c.writeUInt32BE(++counter);
      const authData = Buffer.concat([sha('localhost'), Buffer.from([0x05]), c]);
      const signature = crypto.sign('sha256', Buffer.concat([authData, sha(clientDataJSON)]), privateKey);
      return {
        id, rawId: id, type: 'public-key', clientExtensionResults: {}, authenticatorAttachment: 'platform',
        response: { clientDataJSON: b64u(clientDataJSON), authenticatorData: b64u(authData), signature: b64u(signature), userHandle: null }
      };
    }
  };
}

const GOOD = 'correct horse battery staple';
let pwHash;
// Made before any test runs: withPassword() reads it while a test's arguments to startServer are
// still being built, so a test run on its own would otherwise give its user no hash at all.
before(async () => { pwHash ??= await hashPassword(GOOD); });

async function startServer(t, { env = {}, users = [], creds = [], deviceLinks } = {}) {
  pwHash ??= await hashPassword(GOOD);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-fa-'));
  fs.writeFileSync(path.join(dataDir, 'secret'), SECRET, { mode: 0o600 });
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify({ users, creds, subs: [], invites: [], ...(deviceLinks ? { deviceLinks } : {}) }));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: API, stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env, PORT: '0', DATA_DIR: dataDir, ORIGIN, RP_ID: 'localhost',
      PASSWORD_LOGIN: '1', TRUST_PROXY: '1', INVITE_ONLY: '', ADMIN_UIDS: '', AUDIT_LOG: '1', ...env
    }
  });
  const h = { api: '', log: '', dataDir };
  child.stdout.on('data', d => h.log += d);
  child.stderr.on('data', d => h.log += d);
  t.after(() => { child.kill('SIGKILL'); fs.rmSync(dataDir, { recursive: true, force: true }); });
  h.api = `http://127.0.0.1:${await boundPort(child, () => h.log)}`;
  h.req = async (method, p, { body, cookie, ip = '198.51.100.1', headers = {} } = {}) => {
    const r = await fetch(`${h.api}${p}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin', 'X-Forwarded-For': ip, ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const setCookie = r.headers.getSetCookie().find(c => c.startsWith('gymsid=') && !c.startsWith('gymsid=;'));
    const admCookie = r.headers.getSetCookie().find(c => c.startsWith('gymon_admin=') && !c.startsWith('gymon_admin=;'));
    return {
      status: r.status,
      body: await r.json(),
      headers: r.headers,
      cookie: setCookie ? setCookie.split(';')[0] : null,
      adminCookie: admCookie ? admCookie.split(';')[0] : null,
    };
  };
  h.db = () => JSON.parse(fs.readFileSync(path.join(dataDir, 'db.json'), 'utf8'));
  h.audit = () => { try { return fs.readFileSync(path.join(dataDir, 'audit.log'), 'utf8').trim().split('\n').map(l => JSON.parse(l)); } catch { return []; } };
  // A passkey assertion made for this request, the way Settings confirms before adding.
  h.stepUp = async (key, ip) => {
    const { cid, options } = (await h.req('POST', '/api/login/options', { body: {}, ip })).body;
    return { cid, credential: key.assertion(options.challenge) };
  };
  return h;
}
const user = (id, name, extra = {}) => ({ id, name, created: new Date().toISOString(), ...extra });
const withPassword = (id, name) => user(id, name, { pw: { h: pwHash, set: new Date().toISOString() } });


const registerPassword = (h, name, ip) => h.req('POST', '/api/register/password', { body: { name, password: GOOD }, ip });
async function registerPasskey(h, name, ip) {
  const opt = await h.req('POST', '/api/register/options', { body: { name }, ip });
  assert.equal(opt.status, 200);
  return h.req('POST', '/api/register/verify', { body: { cid: opt.body.cid, credential: softPasskey().attestation(opt.body.options.challenge) }, ip });
}
const stored = (h, id) => h.db().users.find(u => u.id === id);

test('first password and passkey registrations stay plain user profiles even with FIRST_USER_ADMIN=1', async t => {
  const h = await startServer(t, { env: { FIRST_USER_ADMIN: '1' } });
  const first = await registerPassword(h, 'Ana', '198.51.100.10');
  assert.equal(first.status, 200);
  assert.equal(first.body.user.admin, false);
  assert.equal(stored(h, first.body.user.id).admin, undefined);
  assert.equal((await h.req('GET', '/api/admin/users', { cookie: first.cookie })).status, 403);

  const second = await registerPasskey(h, 'Bea', '198.51.100.11');
  assert.equal(second.status, 200);
  assert.equal(second.body.user.admin, false);
  assert.equal('admin' in stored(h, second.body.user.id), false);
  assert.equal((await h.req('GET', '/api/admin/users', { cookie: second.cookie })).status, 403);
});

test('ADMIN_UIDS does not elevate user-app sessions or expose admin routes in the user app', async t => {
  const h = await startServer(t, { env: { ADMIN_UIDS: 'u1', FIRST_USER_ADMIN: '1' }, users: [user('u1', 'Owner')] });
  const me = await h.req('GET', '/api/me', { cookie: mintSession('u1') });
  assert.equal(me.status, 200);
  assert.equal(me.body.user.admin, false);
  assert.equal((await h.req('GET', '/api/admin/users', { cookie: mintSession('u1') })).status, 403);
  const r = await registerPassword(h, 'Guest', '198.51.100.50');
  assert.equal(r.body.user.admin, false);
});

test('standalone admin portal auth is isolated from user accounts and user cookies', async t => {
  const h = await startServer(t);
  const s0 = await h.req('GET', '/api/admin/auth/status');
  assert.equal(s0.status, 200);
  assert.deepEqual(s0.body, {
    configured: false,
    signedIn: false,
    admin: null,
    methods: { passkey: true, password: true },
  });

  // Weak or common passwords return a descriptive policy error (never an empty 400).
  const weak = await h.req('POST', '/api/admin/auth/setup', {
    body: { username: 'admin', password: 'admin12345' },
    ip: '198.51.100.59',
  });
  assert.equal(weak.status, 400);
  assert.equal(weak.body.code, 'too-common');
  assert.ok(weak.body.error && weak.body.error.length > 5);

  const short = await h.req('POST', '/api/admin/auth/setup', {
    body: { username: 'admin', password: 'short' },
    ip: '198.51.100.59',
  });
  assert.equal(short.status, 400);
  assert.equal(short.body.code, 'too-short');
  assert.ok(short.body.error && short.body.error.length > 5);

  const uReg = await registerPassword(h, 'RegularUser', '198.51.100.60');
  assert.equal(uReg.status, 200);
  assert.equal(uReg.body.user.admin, false);

  const setup = await h.req('POST', '/api/admin/auth/setup', {
    body: { username: 'sysadmin', password: 'super-secret-admin-pw' },
    ip: '198.51.100.61',
  });
  assert.equal(setup.status, 200);
  assert.equal(setup.body.admin.username, 'sysadmin');
  assert.equal(setup.body.admin.admin, true);
  assert.equal(setup.cookie, null, 'admin setup must never set user gymsid cookie');
  assert.ok(setup.adminCookie, 'admin setup sets dedicated gymon_admin cookie');

  // Cannot run setup twice.
  assert.equal((await h.req('POST', '/api/admin/auth/setup', {
    body: { username: 'other', password: 'super-secret-admin-pw' },
    ip: '198.51.100.61',
  })).status, 409);

  // Admin cookie grants access to admin APIs, never grants user-app session on /api/me or /api/data.
  assert.equal((await h.req('GET', '/api/admin/users', { cookie: setup.adminCookie })).status, 200);
  assert.equal((await h.req('GET', '/api/admin/me', { cookie: setup.adminCookie })).body.admin.username, 'sysadmin');
  assert.equal((await h.req('GET', '/api/me', { cookie: setup.adminCookie })).status, 401);
  assert.equal((await h.req('GET', '/api/data', { cookie: setup.adminCookie })).status, 401);

  // User cookie still rejected from admin APIs.
  assert.equal((await h.req('GET', '/api/admin/users', { cookie: uReg.cookie })).status, 403);
  assert.equal((await h.req('GET', '/api/admin/me', { cookie: uReg.cookie })).status, 403);

  // Password update rotates admin session version and invalidates old admin cookie.
  const pw = await h.req('POST', '/api/admin/auth/password', {
    body: { currentPassword: 'super-secret-admin-pw', newPassword: 'updated-admin-password-2' },
    cookie: setup.adminCookie,
    ip: '198.51.100.62',
  });
  assert.equal(pw.status, 200);
  assert.ok(pw.adminCookie);
  assert.equal((await h.req('GET', '/api/admin/users', { cookie: setup.adminCookie })).status, 401);
  assert.equal((await h.req('GET', '/api/admin/users', { cookie: pw.adminCookie })).status, 200);

  // Admin logout clears admin cookie, and new password works to log back in.
  const out = await h.req('POST', '/api/admin/auth/logout', { body: {}, cookie: pw.adminCookie });
  assert.equal(out.status, 200);
  const relogin = await h.req('POST', '/api/admin/auth/login', {
    body: { username: 'sysadmin', password: 'updated-admin-password-2' },
    ip: '198.51.100.63',
  });
  assert.equal(relogin.status, 200);
  assert.ok(relogin.adminCookie);
  assert.equal((await h.req('GET', '/api/admin/users', { cookie: relogin.adminCookie })).status, 200);
});

test('ADMIN_USERNAME and ADMIN_PASSWORD bootstrap standalone admin login at server start', async t => {
  const h = await startServer(t, { env: { ADMIN_USERNAME: 'bootadmin', ADMIN_PASSWORD: 'bootstrap-password-123' } });
  const st = await h.req('GET', '/api/admin/auth/status');
  assert.equal(st.body.configured, true);
  assert.equal(st.body.signedIn, false);
  const bad = await h.req('POST', '/api/admin/auth/login', {
    body: { username: 'bootadmin', password: 'wrong-password-123' },
    ip: '198.51.100.70',
  });
  assert.equal(bad.status, 401);
  const ok = await h.req('POST', '/api/admin/auth/login', {
    body: { username: 'bootadmin', password: 'bootstrap-password-123' },
    ip: '198.51.100.71',
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.admin.username, 'bootadmin');
  assert.ok(ok.adminCookie);
  assert.equal((await h.req('GET', '/api/admin/users', { cookie: ok.adminCookie })).status, 200);
});

test('standalone single admin supports passkey setup, passkey login, passkey management, and enforces single admin', async t => {
  const h = await startServer(t);

  // Create a regular user-app profile with its own passkey to prove strict credential isolation.
  const userKey = softPasskey();
  const uOpt = await h.req('POST', '/api/register/options', { body: { name: 'UserBob' }, ip: '198.51.100.80' });
  assert.equal(uOpt.status, 200);
  const uVer = await h.req('POST', '/api/register/verify', {
    body: { cid: uOpt.body.cid, credential: userKey.attestation(uOpt.body.options.challenge) },
    ip: '198.51.100.80',
  });
  assert.equal(uVer.status, 200);

  // Configure the single standalone admin account with a passkey.
  const adminKey1 = softPasskey();
  const opt = await h.req('POST', '/api/admin/auth/passkey/setup/options', {
    body: { username: 'solo_admin' },
    ip: '198.51.100.81',
  });
  assert.equal(opt.status, 200);
  const ver = await h.req('POST', '/api/admin/auth/passkey/setup/verify', {
    body: { cid: opt.body.cid, credential: adminKey1.attestation(opt.body.options.challenge), name: 'Primary Key' },
    ip: '198.51.100.81',
  });
  assert.equal(ver.status, 200);
  assert.equal(ver.body.admin.username, 'solo_admin');
  assert.equal(ver.body.admin.hasPassword, false);
  assert.equal(ver.body.admin.passkeyCount, 1);
  assert.equal(ver.cookie, null);
  assert.ok(ver.adminCookie);

  // Strictly only one admin account can be created (via passkey or password).
  const secondPasskeySetup = await h.req('POST', '/api/admin/auth/passkey/setup/options', {
    body: { username: 'second_admin' },
    ip: '198.51.100.82',
  });
  assert.equal(secondPasskeySetup.status, 409);
  assert.equal(secondPasskeySetup.body.code, 'already-configured');
  const secondPasswordSetup = await h.req('POST', '/api/admin/auth/setup', {
    body: { username: 'second_admin', password: 'another-strong-password-1' },
    ip: '198.51.100.82',
  });
  assert.equal(secondPasswordSetup.status, 409);
  assert.equal(secondPasswordSetup.body.code, 'already-configured');

  // Password login fails cleanly when admin is passkey-only.
  const pwAttempt = await h.req('POST', '/api/admin/auth/login', {
    body: { username: 'solo_admin', password: 'anything-here' },
    ip: '198.51.100.83',
  });
  assert.equal(pwAttempt.status, 401);
  assert.equal(pwAttempt.body.code, 'use-passkey');

  // Sign out and verify status reflects passkey-only configuration.
  assert.equal((await h.req('POST', '/api/admin/auth/logout', { body: {}, cookie: ver.adminCookie })).status, 200);
  const status = await h.req('GET', '/api/admin/auth/status');
  assert.equal(status.body.configured, true);
  assert.equal(status.body.signedIn, false);
  assert.deepEqual(status.body.methods, { passkey: true, password: false });

  // User-app passkey cannot sign into the admin portal.
  const lOptBad = await h.req('POST', '/api/admin/auth/passkey/login/options', { body: {}, ip: '198.51.100.84' });
  assert.equal(lOptBad.status, 200);
  const badKeyLogin = await h.req('POST', '/api/admin/auth/passkey/login/verify', {
    body: { cid: lOptBad.body.cid, credential: userKey.assertion(lOptBad.body.options.challenge) },
    ip: '198.51.100.84',
  });
  assert.equal(badKeyLogin.status, 404);
  assert.equal(badKeyLogin.body.code, 'unknown-credential');

  // Admin passkey cannot sign into the user app.
  const userLoginOpt = await h.req('POST', '/api/login/options', { body: {}, ip: '198.51.100.85' });
  const adminKeyOnUserApp = await h.req('POST', '/api/login/verify', {
    body: { cid: userLoginOpt.body.cid, credential: adminKey1.assertion(userLoginOpt.body.options.challenge) },
    ip: '198.51.100.85',
  });
  assert.equal(adminKeyOnUserApp.status, 404);

  // Admin passkey signs into the standalone admin portal.
  const lOpt = await h.req('POST', '/api/admin/auth/passkey/login/options', { body: {}, ip: '198.51.100.86' });
  assert.equal(lOpt.status, 200);
  const lVer = await h.req('POST', '/api/admin/auth/passkey/login/verify', {
    body: { cid: lOpt.body.cid, credential: adminKey1.assertion(lOpt.body.options.challenge) },
    ip: '198.51.100.86',
  });
  assert.equal(lVer.status, 200);
  assert.equal(lVer.body.admin.username, 'solo_admin');
  assert.ok(lVer.adminCookie);
  assert.equal(lVer.cookie, null);

  // Cannot delete the last sign-in passkey.
  const list1 = await h.req('GET', '/api/admin/auth/passkeys', { cookie: lVer.adminCookie });
  assert.equal(list1.status, 200);
  assert.equal(list1.body.passkeys.length, 1);
  assert.equal(list1.body.lastWayIn, true);
  assert.equal((await h.req('DELETE', `/api/admin/auth/passkeys?id=${encodeURIComponent(adminKey1.id)}`, {
    cookie: lVer.adminCookie,
  })).status, 409);

  // Add a second passkey, then remove the first passkey.
  const adminKey2 = softPasskey();
  const addOpt = await h.req('POST', '/api/admin/auth/passkeys/options', { body: {}, cookie: lVer.adminCookie });
  assert.equal(addOpt.status, 200);
  const addVer = await h.req('POST', '/api/admin/auth/passkeys/verify', {
    body: { cid: addOpt.body.cid, credential: adminKey2.attestation(addOpt.body.options.challenge), name: 'Phone Key' },
    cookie: lVer.adminCookie,
  });
  assert.equal(addVer.status, 200);
  assert.equal(addVer.body.passkeys.length, 2);
  assert.equal(addVer.body.lastWayIn, false);

  const del = await h.req('DELETE', `/api/admin/auth/passkeys?id=${encodeURIComponent(adminKey1.id)}`, {
    cookie: lVer.adminCookie,
  });
  assert.equal(del.status, 200);
  assert.equal(del.body.passkeys.length, 1);
  assert.equal(del.body.passkeys[0].id, adminKey2.id);

  // Passkey-only admin can set an initial backup password while signed in.
  const setPw = await h.req('POST', '/api/admin/auth/password', {
    body: { newPassword: 'backup-admin-password-9' },
    cookie: lVer.adminCookie,
    ip: '198.51.100.87',
  });
  assert.equal(setPw.status, 200);
  assert.equal(setPw.body.admin.hasPassword, true);
  assert.ok(setPw.adminCookie);

  const pwLogin = await h.req('POST', '/api/admin/auth/login', {
    body: { username: 'solo_admin', password: 'backup-admin-password-9' },
    ip: '198.51.100.88',
  });
  assert.equal(pwLogin.status, 200);
  assert.ok(pwLogin.adminCookie);
});
