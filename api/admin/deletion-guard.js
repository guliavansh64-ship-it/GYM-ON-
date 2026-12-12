import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { atomicWrite, syncDir, syncFile } from '../durable.js';

const DEFAULT_MAX_BACKUPS = 10;
const MIN_MAX_BACKUPS = 1;
const MAX_MAX_BACKUPS = 100;
const CONFIRMATION_TTL_MS = 5 * 60 * 1000;
const MAX_CONFIRMATIONS = 256;

function problem(code, message, status) {
  return Object.assign(new Error(message), { code, status });
}

function tokenHash(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function boundedBackupLimit(value) {
  if (value == null || String(value).trim() === '') return DEFAULT_MAX_BACKUPS;
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_MAX_BACKUPS;
  return Math.max(MIN_MAX_BACKUPS, Math.min(MAX_MAX_BACKUPS, Math.floor(n)));
}

async function lockTree(root) {
  const stat = await fsp.lstat(root);
  if (stat.isSymbolicLink()) throw new Error('snapshot contains a symbolic link and cannot be verified as complete');
  if (stat.isDirectory()) {
    for (const name of await fsp.readdir(root)) await lockTree(path.join(root, name));
    await fsp.chmod(root, 0o700);
    syncDir(root);
    return;
  }
  if (stat.isFile()) {
    await fsp.chmod(root, 0o600);
    syncFile(root);
    return;
  }
  throw new Error('snapshot contains an unsupported filesystem entry');
}

/**
 * A private, full DATA_DIR snapshot plus a short-lived, one-use deletion confirmation.
 * The snapshot lives beside the instance data so its normal host backup includes it. It is not
 * an off-site backup. Previous deletion snapshots are excluded from the next snapshot to avoid
 * recursive growth, and old snapshots are never deleted automatically.
 */
export function createAdminDeletionGuard({ dataDir, maxBackups = DEFAULT_MAX_BACKUPS, now = Date.now } = {}) {
  if (!dataDir) throw new Error('dataDir is required');
  const sourceRoot = path.resolve(dataDir);
  const backupRoot = path.join(sourceRoot, 'admin-deletion-backups');
  const keepLimit = boundedBackupLimit(maxBackups);
  const confirmations = new Map(); // sha256(token) -> admin, target, backup, expiry
  let preparing = false;

  function sweepConfirmations() {
    const time = now();
    for (const [hash, item] of confirmations) {
      if (item.expiresAt <= time) confirmations.delete(hash);
    }
  }

  async function ensureBackupRoot() {
    const rootStat = await fsp.stat(sourceRoot);
    if (!rootStat.isDirectory()) throw new Error('instance data path is not a directory');
    await fsp.mkdir(backupRoot, { recursive: true, mode: 0o700 });
    const backupStat = await fsp.lstat(backupRoot);
    if (!backupStat.isDirectory() || backupStat.isSymbolicLink()) throw new Error('backup path must be a real directory');
    await fsp.chmod(backupRoot, 0o700);
    syncDir(sourceRoot);
  }

  async function removeInterruptedSnapshots() {
    const entries = await fsp.readdir(backupRoot, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.pending-')) {
        await fsp.rm(path.join(backupRoot, entry.name), { recursive: true, force: true });
      }
    }
  }

  async function completedSnapshotCount() {
    const entries = await fsp.readdir(backupRoot, { withFileTypes: true });
    return entries.filter(entry => entry.isDirectory() && !entry.name.startsWith('.pending-')).length;
  }

  async function makeSnapshot({ adminId, targetId, targetName }) {
    const backupId = `delete-${now()}-${crypto.randomBytes(8).toString('hex')}`;
    const stagingName = `.pending-${crypto.randomBytes(12).toString('hex')}`;
    const stagingPath = path.join(backupRoot, stagingName);
    const snapshotPath = path.join(stagingPath, 'snapshot');
    const backupPath = path.join(backupRoot, backupId);
    await fsp.mkdir(stagingPath, { mode: 0o700 });

    try {
      await fsp.mkdir(snapshotPath, { mode: 0o700 });
      // fs.cp rejects a destination inside its source before consulting `filter`, even when the
      // nested backup directory is excluded. Copy each top-level entry instead, skipping the
      // archive root itself so prior snapshots can neither recurse nor inflate this one.
      for (const entry of await fsp.readdir(sourceRoot, { withFileTypes: true })) {
        if (entry.name === path.basename(backupRoot)) continue;
        await fsp.cp(path.join(sourceRoot, entry.name), path.join(snapshotPath, entry.name), {
          recursive: true,
          force: false,
          errorOnExist: true,
        });
      }
      await lockTree(snapshotPath);

      const dbPath = path.join(snapshotPath, 'db.json');
      const savedDb = JSON.parse(await fsp.readFile(dbPath, 'utf8'));
      if (!Array.isArray(savedDb?.users) || !savedDb.users.some(user => user?.id === targetId)) {
        throw new Error('snapshot does not contain the target account');
      }

      const createdAt = new Date(now()).toISOString();
      const manifest = {
        version: 1,
        id: backupId,
        purpose: 'admin-user-deletion',
        createdAt,
        createdBy: String(adminId).slice(0, 80),
        targetId: String(targetId).slice(0, 80),
        targetName: String(targetName || '').slice(0, 80),
      };
      atomicWrite(path.join(stagingPath, 'manifest.json'), JSON.stringify(manifest, null, 2), 0o600);
      await fsp.chmod(stagingPath, 0o700);
      await fsp.rename(stagingPath, backupPath);
      syncDir(backupRoot);
      return { backupId, createdAt, backupPath };
    } catch (error) {
      await fsp.rm(stagingPath, { recursive: true, force: true }).catch(() => {});
      throw error;
    }
  }

  function backupStillExists(backupId, targetId) {
    const dir = path.join(backupRoot, backupId);
    try {
      const stat = fs.lstatSync(dir);
      if (!stat.isDirectory() || stat.isSymbolicLink()) return false;
      const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
      const dbPath = path.join(dir, 'snapshot', 'db.json');
      const dbStat = fs.lstatSync(dbPath);
      return manifest?.version === 1 && manifest?.id === backupId && manifest?.targetId === targetId
        && dbStat.isFile() && !dbStat.isSymbolicLink();
    } catch {
      return false;
    }
  }

  return {
    async prepare({ adminId, targetId, targetName }) {
      sweepConfirmations();
      if (preparing) throw problem('backup-in-progress', 'A deletion backup is already being prepared. Try again shortly.', 409);
      if (confirmations.size >= MAX_CONFIRMATIONS) throw problem('too-many-confirmations', 'Too many deletion confirmations are pending. Wait for one to expire and try again.', 429);
      preparing = true;
      try {
        await ensureBackupRoot();
        await removeInterruptedSnapshots();
        if (await completedSnapshotCount() >= keepLimit) {
          throw problem('backup-retention-full', 'The deletion-backup limit is full. Archive or remove an older deletion backup before deleting another account.', 409);
        }
        const snapshot = await makeSnapshot({ adminId, targetId, targetName });
        const confirmationToken = crypto.randomBytes(32).toString('base64url');
        const expiresAt = now() + CONFIRMATION_TTL_MS;
        confirmations.set(tokenHash(confirmationToken), {
          adminId: String(adminId),
          targetId: String(targetId),
          backupId: snapshot.backupId,
          expiresAt,
        });
        return {
          confirmationToken,
          backupId: snapshot.backupId,
          createdAt: snapshot.createdAt,
          expiresAt,
        };
      } catch (error) {
        if (error?.code && Number.isInteger(error?.status)) throw error;
        throw problem('backup-failed', 'The required pre-delete data backup could not be created. Nothing was deleted.', 503);
      } finally {
        preparing = false;
      }
    },

    consume({ adminId, targetId, confirmationToken }) {
      sweepConfirmations();
      if (typeof confirmationToken !== 'string' || confirmationToken.length < 32 || confirmationToken.length > 128) return null;
      const hash = tokenHash(confirmationToken);
      const item = confirmations.get(hash);
      if (!item || item.adminId !== String(adminId) || item.targetId !== String(targetId)) return null;
      if (!backupStillExists(item.backupId, item.targetId)) {
        confirmations.delete(hash);
        return null;
      }
      confirmations.delete(hash);
      return { backupId: item.backupId };
    },

    backupRoot,
    pendingConfirmations: () => confirmations.size,
  };
}
