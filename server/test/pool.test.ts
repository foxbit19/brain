import { setTimeout as sleep } from 'node:timers/promises';
import { createPool } from '../src/db/pool.js';
import { getTestPool } from './helpers/db.js';

test('an idle connection killed by Postgres does not crash the process', async () => {
  const admin = await getTestPool();
  const url = (admin as unknown as { options: { connectionString: string } }).options.connectionString;
  const pool = createPool(url);
  const client = await pool.connect();
  const { rows } = await client.query<{ pid: number }>('select pg_backend_pid() as pid');
  client.release(); // now idle in the pool
  await admin.query('select pg_terminate_backend($1)', [rows[0]!.pid]);
  await sleep(200);
  // The pool must still work afterwards.
  expect((await pool.query('select 1 as one')).rows[0].one).toBe(1);
  await pool.end();
});
