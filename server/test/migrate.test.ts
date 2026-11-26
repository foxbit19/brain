import { migrate, seedProfile } from '../src/db/migrate.js';
import { getTestPool, resetDb } from './helpers/db.js';

test('migrate is idempotent', async () => {
  const pool = await getTestPool();
  expect(await migrate(pool)).toEqual([]);
});

test('seedProfile creates me with four draft pages, idempotently', async () => {
  const pool = await getTestPool();
  await resetDb(pool);
  await seedProfile(pool);
  const { rows } = await pool.query(
    `select p.path, p.status, p.body from pages p join projects pr on pr.id = p.project_id where pr.slug = 'me' order by p.path`,
  );
  expect(rows.map((r) => r.path)).toEqual(['chi-sono', 'cosa-faccio', 'obiettivi', 'stile-di-scrittura']);
  expect(rows.every((r) => r.status === 'draft' && r.body === 'Sconosciuto — da compilare')).toBe(true);
});

test('search trigger fills the tsvector', async () => {
  const pool = await getTestPool();
  await resetDb(pool);
  const { rows } = await pool.query(
    `select count(*)::int n from pages where search @@ websearch_to_tsquery('simple', 'compilare')`,
  );
  expect(rows[0].n).toBe(4);
});
