import type pg from 'pg';
import { savePage, setPageStatus } from '../src/repo/pages.js';
import { createProject, setProjectArchived } from '../src/repo/projects.js';
import { searchPages } from '../src/repo/search.js';
import { getTestPool, resetDb } from './helpers/db.js';

let pool: pg.Pool;
beforeAll(async () => { pool = await getTestPool(); });
beforeEach(async () => {
  await resetDb(pool);
  await createProject(pool, { slug: 'ricette', name: 'Ricette' });
  await savePage(pool, { project: 'ricette', path: 'pasta-aglio-olio', agent: 'a', changes: { type: 'recipe', title: 'Pasta aglio e olio', body: 'Ricetta veloce, 15 minuti.', tags: ['veloce'] } });
  await savePage(pool, { project: 'ricette', path: 'lasagne', agent: 'a', changes: { type: 'recipe', title: 'Lasagne', body: 'Ricette della domenica, tre ore.' } });
});

test('italian stemming matches singular/plural', async () => {
  const hits = await searchPages(pool, { query: 'ricetta', project: 'ricette' });
  expect(hits.map((h) => h.path).sort()).toEqual(['lasagne', 'pasta-aglio-olio']);
});

test('title match ranks first and snippet highlights the term', async () => {
  await savePage(pool, { project: 'ricette', path: 'note', agent: 'a', changes: { type: 'note', title: 'Note varie', body: 'Le lasagne di nonna.' } });
  const hits = await searchPages(pool, { query: 'lasagne' });
  expect(hits[0]).toMatchObject({ path: 'lasagne', project: 'ricette', type: 'recipe', status: 'draft' });
  expect(hits.find((h) => h.path === 'note')!.snippet).toContain('**lasagne**');
});

test('filters by tags and type, and excludes archived pages and projects', async () => {
  expect((await searchPages(pool, { query: 'ricetta', tags: ['veloce'] })).map((h) => h.path)).toEqual(['pasta-aglio-olio']);
  expect(await searchPages(pool, { query: 'ricetta', type: 'note' })).toEqual([]);
  await setPageStatus(pool, 'ricette', 'lasagne', 'archived', 'user');
  expect(await searchPages(pool, { query: 'lasagne' })).toEqual([]);
  expect(await searchPages(pool, { query: 'lasagne', includeArchived: true })).toHaveLength(1);
  await setProjectArchived(pool, 'ricette', true);
  expect(await searchPages(pool, { query: 'pasta' })).toEqual([]);
});

test('limit caps results', async () => {
  expect(await searchPages(pool, { query: 'ricetta', limit: 1 })).toHaveLength(1);
});

test('odd queries never throw', async () => {
  for (const q of ['C++', '"unbalanced', '-', 'il la di', 'a & b | !c', "o'reilly", ':*', '\\'])
    await expect(searchPages(pool, { query: q })).resolves.toBeInstanceOf(Array);
  await expect(searchPages(pool, { query: '   ' })).rejects.toMatchObject({ code: 'EMPTY_QUERY' });
});

test('unknown project is PROJECT_NOT_FOUND', async () => {
  await expect(searchPages(pool, { query: 'x', project: 'nope' })).rejects.toMatchObject({ code: 'PROJECT_NOT_FOUND' });
});

test('search spans the profile too when no project is given', async () => {
  const hits = await searchPages(pool, { query: 'compilare' });
  expect(hits).toHaveLength(4);
  expect(hits.every((h) => h.project === 'me')).toBe(true);
});
