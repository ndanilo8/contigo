import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { resolveDbPath } from './config';
import * as schema from './schema';

export type DB = BetterSQLite3Database<typeof schema>;

// src/db/index.ts -> repo root is two levels up.
const MIGRATIONS_FOLDER = fileURLToPath(new URL('../../drizzle', import.meta.url));

let instance: DB | undefined;

/**
 * Lazily creates (on first call) and returns the file-backed application
 * database. Importing this module never touches the filesystem on its own;
 * the sqlite file/WAL files are only created once getDb() is actually
 * invoked (e.g. from a request handler), which keeps `createTestDb()` safe
 * to import in tests without spinning up the real db as a side effect.
 *
 * Migrations are applied out-of-band via `drizzle-kit migrate` at deploy
 * time, never here in the request path.
 */
export function getDb(): DB {
  if (!instance) {
    const path = resolveDbPath();
    mkdirSync(dirname(path), { recursive: true });
    const sqlite = new Database(path);
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('foreign_keys = ON');
    instance = drizzle(sqlite, { schema });
  }
  return instance;
}

/**
 * Creates a fresh in-memory database with all migrations applied. Intended
 * for use in tests: every server test should call this to get an isolated,
 * fully-migrated drizzle instance.
 */
export function createTestDb(): DB {
  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  return db;
}
