import { createApp } from './app.js';
import { openDb } from './db.js';

const port = Number(process.env.PORT ?? 4000);
const db = openDb(process.env.DB_FILE ?? 'auction.db');

createApp({ db }).listen(port, () => {
  console.log(`API listening on http://localhost:${port}`);
});
