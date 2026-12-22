import { it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStudioDb } from '../db/client.js';

it('rotates only verified Studio backups and preserves unrelated folders on errors', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-rotation-'));
  const dest = path.join(root, 'backups');
  const unrelated = path.join(dest, '2000-01-01T00-00-00-000Z');
  const run = (retain: string) => spawnSync(process.execPath, [
    path.resolve(import.meta.dirname, '../../../../scripts/backup-db.mjs'),
    '--dest', dest, '--retain', retain, '--verify-restore',
  ], { env: { ...process.env, DATA_DIR: root }, encoding: 'utf8' });
  try {
    openStudioDb(path.join(root, 'studio.db')).sqlite.close();
    fs.mkdirSync(unrelated, { recursive: true });
    const first = run('1');
    expect(first.status, first.stderr).toBe(0);
    const old = JSON.parse(first.stdout).backupDir;
    for (const bad of ['-1', '0', '1.5']) expect(run(bad).status).toBe(1);
    expect(fs.existsSync(old)).toBe(true);
    const second = run('1');
    expect(second.status, second.stderr).toBe(0);
    expect(fs.existsSync(old)).toBe(false);
    const db = openStudioDb(path.join(root, 'studio.db'));
    db.sqlite.exec('DROP TABLE artifacts');
    db.sqlite.close();
    expect(run('1').status).toBe(1);
    expect(fs.existsSync(JSON.parse(second.stdout).backupDir)).toBe(true);
    expect(fs.existsSync(unrelated)).toBe(true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}, 60_000);
