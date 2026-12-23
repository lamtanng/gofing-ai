import { DatabaseSync } from 'node:sqlite';
import { SCHEMA_SQL } from './schema';

export type Db = DatabaseSync;

/** Open (or reuse) a database and apply the idempotent schema. Use ':memory:' in tests. */
export function openDb(path: string, existing?: Db): Db {
  const db = existing ?? new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA_SQL);
  return db;
}

/** Run `fn` atomically. node:sqlite has no transaction helper, so do BEGIN/COMMIT/ROLLBACK by hand. */
export function tx<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
