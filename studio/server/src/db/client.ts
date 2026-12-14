import Database from 'better-sqlite3';
import { drizzle, BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import fs from 'node:fs';
import path from 'node:path';
import * as schema from './schema.js';

export type StudioDb = BetterSQLite3Database<typeof schema>;

export interface DbConnection {
  sqlite: Database.Database;
  db: StudioDb;
  dbPath: string;
}

export function openStudioDb(dbPath: string, migrationsFolder?: string): DbConnection {
  const resolved = path.resolve(dbPath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });

  const sqlite = new Database(resolved);
  // Mandatory SQLite settings from Spec Section 5.2
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  sqlite.pragma('synchronous = NORMAL');

  const db = drizzle(sqlite, { schema });

  const migDir =
    migrationsFolder ?? path.resolve(import.meta.dirname, '../../drizzle');
  if (fs.existsSync(migDir)) {
    migrate(db, { migrationsFolder: migDir });
  }

  return { sqlite, db, dbPath: resolved };
}
