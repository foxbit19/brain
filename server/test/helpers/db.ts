import pg from 'pg';
import { migrate, seedProfile } from '../../src/db/migrate.js';
import { createPool } from '../../src/db/pool.js';

const TEST_URL = process.env.TEST_DATABASE_URL ?? 'postgres://brain:brain@127.0.0.1:5433/brain_test';
let cached: pg.Pool | undefined;

async function ensureDatabase(url: string): Promise<void> {
  const u = new URL(url);
  const dbName = u.pathname.slice(1);
  u.pathname = '/postgres';
  const admin = new pg.Client({ connectionString: u.toString() });
  await admin.connect();
  try {
    const { rowCount } = await admin.query('select 1 from pg_database where datname = $1', [dbName]);
    if (!rowCount) await admin.query(`create database "${dbName}"`);
  } finally {
    await admin.end();
  }
}

export async function getTestPool(): Promise<pg.Pool> {
  if (cached) return cached;
  await ensureDatabase(TEST_URL);
  const pool = createPool(TEST_URL);
  await migrate(pool);
  cached = pool;
  return pool;
}

export async function resetDb(pool: pg.Pool): Promise<void> {
  await pool.query('truncate projects restart identity cascade');
  await seedProfile(pool);
}
