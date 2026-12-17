// Opens the SQLite database file, creates the schema and seeds a new database once.
// Uses Node's built-in SQLite module (node:sqlite), so no native package is needed.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_DB_PATH = resolve(ROOT, 'data', 'campusfix.db');

const sql = (name) => readFileSync(resolve(ROOT, 'db', name), 'utf8');

export function openDatabase(file = process.env.CAMPUSFIX_DB || DEFAULT_DB_PATH, { seed = true } = {}) {
  const path = file === ':memory:' ? file : resolve(file);
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });

  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 3000;');

  // Run a function inside one write transaction (Lecture 10: BEGIN IMMEDIATE
  // takes the write lock before we read, so check + write cannot be separated).
  db.transaction = (work) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };

  // Schema is idempotent; the seed only runs for a brand-new database file,
  // so restarting the server never overwrites stored requests.
  db.transaction(() => {
    db.exec(sql('schema.sql'));
    const { user_version: version } = db.prepare('PRAGMA user_version').get();
    if (version === 0) {
      if (seed) db.exec(sql('seed.sql'));
      db.exec('PRAGMA user_version = 1');
    }
  });

  db.path = path;
  return db;
}
