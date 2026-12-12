/* Issue #107: disabling locks an account out but deliberately leaves state-<uid>.json and the
   credential record in place, so "no data remains" was not reachable from the dashboard. Delete
   removes the user, their credentials, their push subscriptions, their training history and any
   Coach credential — and refuses the two cases nothing in the UI could undo afterwards. Real
   server.js in a child, same harness as server-admin-state.test.js. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { boundPort, writeTestAdmin } from './helpers.mjs';

const API = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECRET = crypto.randomBytes(32).toString('hex');
const mintSession = uid => {
  const payload = `${uid}:${Date.now() + 86400000}:0`;
  return payload + '.' + crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
};
const ADMIN = 'u_adm_1', ADMIN2 = 'u_adm_2', VICTIM = 'u_vic_1';
const as = uid => ({ Cookie: `gymsid=${mintSession(uid)}`, 'Content-Type': 'application/json' });
async function startServer(t, { twoAdmins = false } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-del-'));
  fs.writeFileSync(path.join(dataDir, 'secret'), SECRET, { mode: 0o600 });
  const adminCookie = writeTestAdmin(dataDir, SECRET);
  const users = [
    { id: ADMIN, name: 'Adminna', created: new Date().toISOString(), admin: true },
    { id: VICTIM, name: 'Mallory', created: new Date().toISOString(), invitedBy: 'CODE1' },
  ];
  if (twoAdmins) users.push({ id: ADMIN2, name: 'Second', created: new Date().toISOString(), admin: true });
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify({
    users,
    creds: [{ id: 'c-victim', userId: VICTIM, publicKey: 'x' }, { id: 'c-admin', userId: ADMIN, publicKey: 'y' }],
    subs: [{ endpoint: 'https://push/victim', userId: VICTIM }, { endpoint: 'https://push/admin', userId: ADMIN }],
    invites: [{ code: 'CODE1', usedBy: VICTIM, usedAt: new Date().toISOString() }],
  }));
  fs.writeFileSync(path.join(dataDir, `state-${VICTIM}.json`), JSON.stringify({ unit: 'kg', workouts: [], _rev: 3 }));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: API, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: '0', DATA_DIR: dataDir, ORIGIN: 'http://localhost:8080', RP_ID: 'localhost' },
  });
  const h = { api: '', log: '', dataDir, adminCookie };
  child.stdout.on('data', d => h.log += d);
  child.stderr.on('data', d => h.log += d);
  t.after(() => { child.kill('SIGKILL'); fs.rmSync(dataDir, { recursive: true, force: true }); });
  // The boot line carries the port the listener bound, so it is both the address and the
  // readiness signal — see boundPort in helpers.mjs for why the test does not pick one.
  h.port = await boundPort(child, () => h.log);
  h.api = `http://127.0.0.1:${h.port}`;
  h.post = async (route, body, uid = null) => {
    const hdrs = uid ? as(uid) : { Cookie: adminCookie, 'Content-Type': 'application/json' };
    const r = await fetch(`${h.api}${route}`, { method: 'POST', headers: { ...hdrs, Origin: 'http://localhost:8080' }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  h.prepare = async (id, uid = null) => h.post('/api/admin/user/delete/prepare', { id }, uid);
  h.del = async (id, uid = null, confirmationToken = undefined) => {
    const hdrs = uid ? as(uid) : { Cookie: adminCookie, 'Content-Type': 'application/json' };
    const body = { id, ...(confirmationToken ? { confirmationToken } : {}) };
    const r = await fetch(`${h.api}/api/admin/user/delete`, { method: 'POST', headers: { ...hdrs, Origin: 'http://localhost:8080' }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  h.confirmedDelete = async (id, uid = null) => {
    const prepared = await h.prepare(id, uid);
    if (prepared.status !== 200) return prepared;
    return h.del(id, uid, prepared.body.confirmationToken);
  };
  h.db = () => JSON.parse(fs.readFileSync(path.join(h.dataDir, 'db.json'), 'utf8'));
  h.stackFrames = () => h.log.split('\n').filter(l => /^\s+at /.test(l)).length;
  return h;
}

test('removes the account and everything attached to it, after preserving a server-side snapshot', async t => {
  const h = await startServer(t);
  assert.ok(fs.existsSync(path.join(h.dataDir, `state-${VICTIM}.json`)));
  const prepared = await h.prepare(VICTIM);
  assert.equal(prepared.status, 200);
  assert.ok(prepared.body.confirmationToken);
  const backupDir = path.join(h.dataDir, 'admin-deletion-backups', prepared.body.backupId);
  const snapshot = path.join(backupDir, 'snapshot');
  const manifest = JSON.parse(fs.readFileSync(path.join(backupDir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.targetId, VICTIM);
  assert.ok(fs.existsSync(path.join(snapshot, `state-${VICTIM}.json`)), 'the pre-delete snapshot includes the target state');
  assert.ok(JSON.parse(fs.readFileSync(path.join(snapshot, 'db.json'), 'utf8')).users.some(u => u.id === VICTIM));

  const res = await h.del(VICTIM, null, prepared.body.confirmationToken);
  assert.equal(res.status, 200);
  assert.equal(res.body.backupId, prepared.body.backupId);

  const db = h.db();
  assert.deepEqual(db.users.map(u => u.id), [ADMIN], 'the user is gone');
  assert.deepEqual(db.creds.map(c => c.userId), [ADMIN], 'their passkeys are gone');
  assert.deepEqual(db.subs.map(s => s.userId), [ADMIN], 'their push subscriptions are gone');
  assert.equal(fs.existsSync(path.join(h.dataDir, `state-${VICTIM}.json`)), false, 'their history is gone');
  // The code they joined with stays burned: it was used, and freeing it would quietly widen
  // an invite-only instance.
  assert.equal(db.invites[0].usedBy, VICTIM);
  assert.equal(h.stackFrames(), 0, `no stack traces:\n${h.log}`);
});

test('their session stops working immediately', async t => {
  const h = await startServer(t);
  const before = await fetch(`${h.api}/api/me`, { headers: as(VICTIM) });
  assert.equal(before.status, 200);
  await h.confirmedDelete(VICTIM);
  const after = await fetch(`${h.api}/api/me`, { headers: as(VICTIM) });
  assert.equal(after.status, 401, 'a cookie for a deleted account is worthless');
});

test('standalone admin can clear audit log and delete any user record, while role promotion via user app is disabled', async t => {
  const h = await startServer(t, { twoAdmins: true });
  assert.equal((await h.post('/api/admin/audit/clear', {}, VICTIM)).status, 403);
  assert.equal((await h.post('/api/admin/audit/clear', {}, ADMIN2)).status, 403, 'legacy user-app admin flag gives no admin access');
  assert.equal((await h.post('/api/admin/audit/clear', {})).status, 200);

  assert.equal((await h.post('/api/admin/user/role', { id: VICTIM, admin: true })).status, 400);
  assert.equal((await h.post('/api/admin/owner', { id: ADMIN2 })).status, 400);

  assert.equal((await h.confirmedDelete(ADMIN2)).status, 200);
  assert.equal((await h.confirmedDelete(ADMIN)).status, 200);
  assert.deepEqual(h.db().users.map(u => u.id), [VICTIM]);
});

test('says so plainly when the account is not there, and needs an admin', async t => {
  const h = await startServer(t);
  const missing = await h.del('nobody');
  assert.equal(missing.status, 404);
  const withoutConfirmation = await h.del(VICTIM);
  assert.equal(withoutConfirmation.status, 428, 'the final delete cannot bypass the server-issued confirmation token');
  assert.equal(withoutConfirmation.body.code, 'deletion-confirmation-required');
  const asVictim = await h.del(ADMIN, VICTIM);
  assert.equal(asVictim.status, 403, 'an ordinary user cannot delete anyone');
  assert.equal(h.db().users.length, 2);
});

test('account deletion fails closed when a secure pre-delete snapshot cannot be made', async t => {
  const h = await startServer(t);
  fs.writeFileSync(path.join(h.dataDir, 'admin-deletion-backups'), 'not a directory');
  const prepared = await h.prepare(VICTIM);
  assert.equal(prepared.status, 503);
  assert.equal(prepared.body.code, 'backup-failed');
  const withoutToken = await h.del(VICTIM);
  assert.equal(withoutToken.status, 428);
  assert.equal(h.db().users.some(u => u.id === VICTIM), true);
});
