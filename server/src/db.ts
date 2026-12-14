import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

export type Db = DatabaseSync;

const schema = readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8');

export function openDb(file = ':memory:'): Db {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  db.exec(schema);
  return db;
}

// BEGIN IMMEDIATE takes the write lock up front, so a bid's checks and writes see no one else's changes.
export function inTransaction<T>(db: Db, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
