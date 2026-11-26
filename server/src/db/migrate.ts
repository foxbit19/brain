import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import type { Queryable } from './pool.js';

const DEFAULT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../migrations');
const LOCK_KEY = 727274;

export async function migrate(pool: pg.Pool, dir: string = DEFAULT_DIR): Promise<string[]> {
  const client = await pool.connect();
  const applied: string[] = [];
  try {
    await client.query('select pg_advisory_lock($1)', [LOCK_KEY]);
    await client.query(
      'create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())',
    );
    const done = new Set(
      (await client.query<{ name: string }>('select name from schema_migrations')).rows.map((r) => r.name),
    );
    const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      if (done.has(file)) continue;
      const sql = await readFile(path.join(dir, file), 'utf8');
      await client.query('begin');
      try {
        await client.query(sql);
        await client.query('insert into schema_migrations (name) values ($1)', [file]);
        await client.query('commit');
      } catch (err) {
        await client.query('rollback');
        throw new Error(`Migration ${file} failed: ${(err as Error).message}`);
      }
      applied.push(file);
    }
  } finally {
    await client.query('select pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => {});
    client.release();
  }
  return applied;
}

const PROFILE_PAGES: { path: string; title: string; description: string }[] = [
  { path: 'chi-sono', title: 'Chi sono', description: 'Chi è la persona dietro questo brain.' },
  { path: 'stile-di-scrittura', title: 'Stile di scrittura', description: 'Come scrive gli articoli: tono, struttura, abitudini.' },
  { path: 'cosa-faccio', title: 'Cosa faccio', description: 'Lavoro, attività e progetti in corso.' },
  { path: 'obiettivi', title: 'Obiettivi', description: 'Obiettivi personali e professionali.' },
];

export async function seedProfile(db: Queryable): Promise<void> {
  const { rows } = await db.query<{ id: string }>(
    `insert into projects (slug, name, description, kind)
     values ('me', 'Profilo', 'Chi sono, come scrivo, cosa faccio, che obiettivi ho.', 'profile')
     on conflict (slug) do update set slug = excluded.slug
     returning id`,
  );
  const projectId = rows[0]!.id;
  for (const p of PROFILE_PAGES) {
    await db.query(
      `insert into pages (project_id, path, type, title, description, body, status, updated_by)
       values ($1, $2, 'profile', $3, $4, 'Sconosciuto — da compilare', 'draft', 'seed')
       on conflict (project_id, path) do nothing`,
      [projectId, p.path, p.title, p.description],
    );
  }
}
