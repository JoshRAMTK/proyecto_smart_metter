import { readFile } from 'node:fs/promises';
import { closeDb, pool } from './db.js';

const migrationUrl = new URL('../migrations/001_init_timescale.sql', import.meta.url);

async function main(): Promise<void> {
  const sql = await readFile(migrationUrl, 'utf8');
  await pool.query(sql);
  console.log('TimescaleDB migration applied');
}

try {
  await main();
} finally {
  await closeDb();
}
