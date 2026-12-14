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
const retainCount = Number(getArg('--retain', '7')) || 7;
const verifyRestore = hasFlag('--verify-restore');

if (!fs.existsSync(dbPath)) {
  console.error(`Database not found at ${dbPath}`);
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const targetDir = path.join(backupRoot, stamp);
fs.mkdirSync(targetDir, { recursive: true });

const backupDbPath = path.join(targetDir, 'studio.db');
const db = new Database(dbPath, { readonly: true });
try {
  // VACUUM INTO creates a clean, consistent point-in-time snapshot even while WAL is active
  const escaped = backupDbPath.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}'`);
} finally {
  db.close();
}

const brandsSrc = path.join(dataDir, 'brands');
if (fs.existsSync(brandsSrc)) {
  fs.cpSync(brandsSrc, path.join(targetDir, 'brands'), { recursive: true });
}

// Keep only the newest `retainCount` backup folders
const folders = fs
  .readdirSync(backupRoot, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();

while (folders.length > retainCount) {
  const oldest = folders.shift();
  if (oldest) {
    fs.rmSync(path.join(backupRoot, oldest), { recursive: true, force: true });
  }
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

console.log(
  JSON.stringify(
    {
      ok: true,
      backupDir: targetDir,
      retainedCount: folders.length,
      restoreCheck,
    },
    null,
    2
  )
);
