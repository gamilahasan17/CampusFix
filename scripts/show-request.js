// Print stored rows straight from the SQLite file (no sqlite3 tool needed).
// Use it to prove what was really saved, independent of any HTTP response.
//   npm run show-request -- 7        (one request + its status history)
//   npm run show-request             (row count per status)
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { DEFAULT_DB_PATH } from '../server/db.js';

const file = process.env.CAMPUSFIX_DB || DEFAULT_DB_PATH;
if (!existsSync(file)) {
  console.error(`No database at ${file}. Start the server once to create it.`);
  process.exit(1);
}
const db = new DatabaseSync(file, { readOnly: true });
const id = process.argv[2];
console.log(`Database: ${file}`);
if (id) {
  const row = db.prepare('SELECT * FROM requests WHERE id = ?').get(Number(id));
  console.log(row ? { ...row } : `No request with id ${id}.`);
  const history = db.prepare('SELECT from_status, to_status, changed_by, changed_at FROM status_history WHERE request_id = ? ORDER BY id').all(Number(id));
  if (history.length) console.table(history.map((h) => ({ ...h })));
} else {
  console.table(db.prepare('SELECT status, COUNT(*) AS requests FROM requests GROUP BY status ORDER BY status').all().map((r) => ({ ...r })));
  console.log(`Total: ${db.prepare('SELECT COUNT(*) AS n FROM requests').get().n}`);
}
db.close();
