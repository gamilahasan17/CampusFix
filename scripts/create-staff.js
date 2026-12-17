// Create a local staff/admin account. The password is typed at the prompt
// (or passed in the STAFF_PASSWORD environment variable for automated tests)
// and is never written to the repository: only a salted scrypt hash is stored.
//
//   npm run create-staff -- <username> [staff|admin]
import { createInterface } from 'node:readline/promises';
import { openDatabase } from '../server/db.js';
import { createRepository } from '../server/repository.js';
import { hashPassword } from '../server/security.js';

const [username, role = 'staff'] = process.argv.slice(2);

if (!username || !/^[a-z0-9._-]{3,40}$/i.test(username) || !['staff', 'admin'].includes(role)) {
  console.error('Usage: npm run create-staff -- <username> [staff|admin]');
  console.error('Username: 3-40 letters, digits, dot, dash or underscore.');
  process.exit(1);
}

let password = process.env.STAFF_PASSWORD;
if (!password) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  password = await rl.question('Choose a password (at least 10 characters): ');
  rl.close();
}
if (password.length < 10) {
  console.error('Password must be at least 10 characters.');
  process.exit(1);
}

const db = openDatabase();
const repo = createRepository(db);
if (repo.findStaff(username.toLowerCase())) {
  console.error(`Account "${username}" already exists.`);
  process.exit(1);
}
const { salt, hash } = await hashPassword(password);
repo.createStaff(username.toLowerCase(), role, salt, hash);
db.close();
console.log(`Created ${role} account "${username.toLowerCase()}" in ${db.path}`);
