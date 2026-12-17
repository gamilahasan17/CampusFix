// Delete the local database file so the next start recreates the schema and
// sample data. Staff accounts are removed too: run create-staff again afterwards.
import { rmSync } from 'node:fs';
import { DEFAULT_DB_PATH } from '../server/db.js';

const file = process.env.CAMPUSFIX_DB || DEFAULT_DB_PATH;
for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(file + suffix, { force: true });
console.log(`Removed ${file}. Start the server to recreate it with sample data.`);
