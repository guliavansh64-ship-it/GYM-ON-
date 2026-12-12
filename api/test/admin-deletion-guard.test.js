import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAdminDeletionGuard } from '../admin/deletion-guard.js';

function fixture(t, users = [{ id: 'u_target', name: 'Target' }]) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-delete-guard-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dataDir, 'secret'), 's'.repeat(64), { mode: 0o600 });
  fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify({ users }), { mode: 0o600 });
  fs.writeFileSync(path.join(dataDir, 'state-u_target.json'), JSON.stringify({ workouts: [{ id: 'w1' }] }), { mode: 0o600 });
  return dataDir;
}

test('pre-delete snapshot is private, complete for the instance data directory, and excludes previous snapshots', async t => {
  const dataDir = fixture(t);
  const guard = createAdminDeletionGuard({ dataDir });
  const prepared = await guard.prepare({ adminId: 'adm_1', targetId: 'u_target', targetName: 'Target' });
  const backupDir = path.join(dataDir, 'admin-deletion-backups', prepared.backupId);
  const snapshot = path.join(backupDir, 'snapshot');
  const manifest = JSON.parse(fs.readFileSync(path.join(backupDir, 'manifest.json'), 'utf8'));

  assert.equal(manifest.purpose, 'admin-user-deletion');
  assert.equal(manifest.targetId, 'u_target');
  assert.ok(fs.existsSync(path.join(snapshot, 'state-u_target.json')));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(snapshot, 'db.json'), 'utf8')).users.map(u => u.id), ['u_target']);
  assert.equal(fs.existsSync(path.join(snapshot, 'admin-deletion-backups')), false, 'snapshots do not recursively include their archive root');
  assert.equal(fs.statSync(snapshot).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(snapshot, 'db.json')).mode & 0o777, 0o600);
  assert.ok(prepared.confirmationToken.length >= 40);
  assert.equal(JSON.stringify(manifest).includes(prepared.confirmationToken), false, 'the confirmation token is not persisted in the backup');

  assert.equal(guard.consume({ adminId: 'adm_other', targetId: 'u_target', confirmationToken: prepared.confirmationToken }), null);
  assert.equal(guard.consume({ adminId: 'adm_1', targetId: 'u_other', confirmationToken: prepared.confirmationToken }), null);
  assert.equal(guard.pendingConfirmations(), 1, 'mismatched requests do not consume the valid token');
  assert.deepEqual(guard.consume({ adminId: 'adm_1', targetId: 'u_target', confirmationToken: prepared.confirmationToken }), { backupId: prepared.backupId });
  assert.equal(guard.consume({ adminId: 'adm_1', targetId: 'u_target', confirmationToken: prepared.confirmationToken }), null, 'the token is one-use');
});

test('an expired token and a token whose backup was removed cannot authorize deletion', async t => {
  const dataDir = fixture(t);
  let clock = 1000;
  const guard = createAdminDeletionGuard({ dataDir, now: () => clock });
  const expired = await guard.prepare({ adminId: 'adm_1', targetId: 'u_target', targetName: 'Target' });
  clock = expired.expiresAt;
  assert.equal(guard.consume({ adminId: 'adm_1', targetId: 'u_target', confirmationToken: expired.confirmationToken }), null);

  clock += 1;
  const noBackup = await guard.prepare({ adminId: 'adm_1', targetId: 'u_target', targetName: 'Target' });
  fs.rmSync(path.join(dataDir, 'admin-deletion-backups', noBackup.backupId), { recursive: true, force: true });
  assert.equal(guard.consume({ adminId: 'adm_1', targetId: 'u_target', confirmationToken: noBackup.confirmationToken }), null);
});

test('snapshot failures fail closed and retained snapshots are not silently overwritten', async t => {
  const dataDir = fixture(t);
  const guard = createAdminDeletionGuard({ dataDir, maxBackups: 1 });
  const first = await guard.prepare({ adminId: 'adm_1', targetId: 'u_target', targetName: 'Target' });
  assert.ok(first.backupId);
  await assert.rejects(
    guard.prepare({ adminId: 'adm_1', targetId: 'u_target', targetName: 'Target' }),
    error => error.code === 'backup-retention-full' && error.status === 409,
  );

  const brokenDir = fixture(t, [{ id: 'someone-else', name: 'Other' }]);
  const brokenGuard = createAdminDeletionGuard({ dataDir: brokenDir });
  await assert.rejects(
    brokenGuard.prepare({ adminId: 'adm_1', targetId: 'u_target', targetName: 'Target' }),
    error => error.code === 'backup-failed' && error.status === 503,
  );
  assert.equal(brokenGuard.pendingConfirmations(), 0);
});
