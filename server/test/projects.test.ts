import type pg from 'pg';
import { createProject, getProjectBySlug, listProjects, setProjectArchived } from '../src/repo/projects.js';
import { getTestPool, resetDb } from './helpers/db.js';

let pool: pg.Pool;
beforeAll(async () => { pool = await getTestPool(); });
beforeEach(async () => resetDb(pool));

test('create and list projects', async () => {
  await createProject(pool, { slug: 'ricette', name: 'Ricette', kind: 'ricette' });
  expect((await listProjects(pool)).map((p) => p.slug)).toEqual(['me', 'ricette']);
});

test('duplicate and reserved slugs are rejected', async () => {
  await createProject(pool, { slug: 'ricette', name: 'Ricette' });
  await expect(createProject(pool, { slug: 'ricette', name: 'X' })).rejects.toMatchObject({ code: 'PROJECT_EXISTS' });
  await expect(createProject(pool, { slug: 'me', name: 'X' })).rejects.toMatchObject({ code: 'RESERVED_SLUG' });
  await expect(createProject(pool, { slug: 'Ricette', name: 'X' })).rejects.toMatchObject({ code: 'INVALID_SLUG' });
});

test('unknown or wrong-case slug gives a helpful error', async () => {
  for (const s of ['ricete', 'Foxbitbrain'])
    await expect(getProjectBySlug(pool, s)).rejects.toMatchObject({
      code: 'PROJECT_NOT_FOUND',
      message: expect.stringContaining('list_projects'),
    });
});

test('archived projects are hidden by default and refuse writes', async () => {
  await createProject(pool, { slug: 'old', name: 'Old' });
  await setProjectArchived(pool, 'old', true);
  expect((await listProjects(pool)).map((p) => p.slug)).toEqual(['me']);
  expect((await listProjects(pool, { includeArchived: true })).map((p) => p.slug)).toEqual(['me', 'old']);
  await expect(getProjectBySlug(pool, 'old', { forWrite: true })).rejects.toMatchObject({ code: 'PROJECT_ARCHIVED' });
  await expect(setProjectArchived(pool, 'me', true)).rejects.toMatchObject({ code: 'RESERVED_SLUG' });
  expect((await setProjectArchived(pool, 'old', false)).archivedAt).toBeNull();
});
