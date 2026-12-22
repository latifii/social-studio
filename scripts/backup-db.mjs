import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const serverPkgPath = path.resolve(import.meta.dirname, '../studio/server/package.json');
const require = createRequire(serverPkgPath);
const Database = require('better-sqlite3');

const args = process.argv.slice(2);
const getArg = (flag, fallback) => {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
};
const hasFlag = (flag) => args.includes(flag);

const repoRoot = path.resolve(import.meta.dirname, '..');
const dataDir = path.resolve(repoRoot, process.env.DATA_DIR || 'data');
const dbPath = path.join(dataDir, 'studio.db');
const backupRoot = path.resolve(repoRoot, getArg('--dest', process.env.BACKUP_DIR || 'backups'));
const retainCount = Number(getArg('--retain', hasFlag('--retain') ? '' : '7'));
if (!Number.isSafeInteger(retainCount) || retainCount < 1) {
  throw new Error('--retain must be a positive integer');
}
const brandsSrc = path.join(dataDir, 'brands');
const relative = path.relative(brandsSrc, backupRoot);
if (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep)) {
  throw new Error('Backup destination cannot be inside brands');
}
const verifyRestore = hasFlag('--verify-restore');

if (!fs.existsSync(dbPath)) {
  console.error(`Database not found at ${dbPath}`);
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const targetDir = path.join(backupRoot, stamp);
fs.mkdirSync(backupRoot, { recursive: true });
fs.mkdirSync(targetDir);

const backupDbPath = path.join(targetDir, 'studio.db');
const db = new Database(dbPath, { readonly: true });
try {
  // VACUUM INTO creates a clean, consistent point-in-time snapshot even while WAL is active
  const escaped = backupDbPath.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}'`);
} finally {
  db.close();
}

if (fs.existsSync(brandsSrc)) {
  fs.cpSync(brandsSrc, path.join(targetDir, 'brands'), { recursive: true });
}

// A backup is eligible for rotation only after its database passes validation.
const snapshot = new Database(backupDbPath, { readonly: true });
try {
  if (snapshot.pragma('integrity_check', { simple: true }) !== 'ok') {
    throw new Error('Backup integrity check failed');
  }
  for (const { storage_key } of snapshot.prepare('SELECT storage_key FROM artifacts WHERE is_current = 1').iterate()) {
    if (storage_key.startsWith('brands/') && !fs.existsSync(path.join(targetDir, storage_key))) {
      throw new Error('Missing current artifact in backup: ' + storage_key);
    }
  }
} finally {
  snapshot.close();
}

let restoreCheck = null;
if (verifyRestore) {
  const tmpRestoreDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-restore-check-'));
  try {
    const restoredDb = path.join(tmpRestoreDir, 'studio.db');
    fs.copyFileSync(backupDbPath, restoredDb);
    const checkDb = new Database(restoredDb, { readonly: true });
    try {
      const integrity = checkDb.pragma('integrity_check', { simple: true });
      const counts = {
        brands: checkDb.prepare('SELECT COUNT(*) as c FROM brands').get().c,
        episodes: checkDb.prepare('SELECT COUNT(*) as c FROM episodes').get().c,
        artifacts: checkDb.prepare('SELECT COUNT(*) as c FROM artifacts').get().c,
      };
      restoreCheck = { integrity, counts };
      if (integrity !== 'ok') {
        throw new Error(`Restore integrity check failed: ${integrity}`);
      }
    } finally {
      checkDb.close();
    }
  } finally {
    fs.rmSync(tmpRestoreDir, { recursive: true, force: true });
  }
}

const format = 'create-social-backup-v1';
fs.writeFileSync(path.join(targetDir, 'manifest.json'), JSON.stringify({ format, stamp }));
const folders = fs.readdirSync(backupRoot, { withFileTypes: true })
  .filter(d => d.isDirectory() && /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/.test(d.name))
  .map(d => d.name)
  .filter(name => {
    try {
      const dir = path.join(backupRoot, name);
      const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
      return manifest.format === format && manifest.stamp === name &&
        fs.lstatSync(path.join(dir, 'studio.db')).isFile();
    } catch {
      return false;
    }
  }).sort();
for (const name of folders.filter(name => name !== stamp).slice(0, Math.max(0, folders.length - retainCount))) {
  fs.rmSync(path.join(backupRoot, name), { recursive: true });
}

console.log(
  JSON.stringify(
    {
      ok: true,
      backupDir: targetDir,
      retainedCount: Math.min(folders.length, retainCount),
      restoreCheck,
    },
    null,
    2
  )
);
