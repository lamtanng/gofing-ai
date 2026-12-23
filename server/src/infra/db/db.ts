import { DatabaseSync } from 'node:sqlite';
import { ALL_TABLES, SCHEMA_SQL } from './schema';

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

/** Judge "reset": empty every table in one transaction. app_state keys listed in `keep` survive (e.g. the judge clock). */
export function wipe(db: Db, keep: string[] = []) {
  tx(db, () => {
    for (const t of ALL_TABLES) {
      if (t === 'app_state') db.prepare(`DELETE FROM app_state WHERE key NOT IN (${keep.map(() => '?').join(',') || "''"})`).run(...keep);
      else db.exec(`DELETE FROM ${t}`);
    }
  });
}
