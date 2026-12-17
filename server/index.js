// Entry point: open the SQLite file and start listening.
import { openDatabase } from './db.js';
import { createApp } from './app.js';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';

const db = openDatabase();
const app = createApp({ db });

const server = app.listen(PORT, HOST, () => {
  console.log(`CampusFix database: ${db.path}`);
  console.log(`CampusFix running at http://localhost:${PORT}`);
});

// Close the database cleanly on Ctrl+C so every committed write is on disk.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => {
      db.close();
      console.log('CampusFix stopped.');
      process.exit(0);
    });
  });
}
