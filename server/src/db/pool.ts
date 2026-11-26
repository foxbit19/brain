import pg from 'pg';

export type Queryable = pg.Pool | pg.PoolClient;

// Return DATE columns as plain 'YYYY-MM-DD' strings instead of JS Dates.
pg.types.setTypeParser(1082, (v: string) => v);

export function createPool(url: string): pg.Pool {
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  // An idle client whose connection dies (db restart, admin kill) emits 'error' on the pool;
  // without a listener Node would crash the process. The pool discards that client by itself.
  pool.on('error', (err) => console.error('Postgres idle client error:', err.message));
  return pool;
}

export async function withTransaction<T>(pool: pg.Pool, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let broken: Error | undefined;
  try {
    await client.query('begin');
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (err) {
    await client.query('rollback').catch((rollbackErr: Error) => {
      broken = rollbackErr; // connection unusable: do not return it to the pool
    });
    throw err;
  } finally {
    client.release(broken);
  }
}
