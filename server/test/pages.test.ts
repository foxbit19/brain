import type pg from 'pg';
import {
  getPage, getPageHistory, getProfile, getProjectIndex, recentChanges, savePage, setPageStatus,
} from '../src/repo/pages.js';
import { createProject, setProjectArchived } from '../src/repo/projects.js';
import { getTestPool, resetDb } from './helpers/db.js';

let pool: pg.Pool;
beforeAll(async () => { pool = await getTestPool(); });
beforeEach(async () => { await resetDb(pool); await createProject(pool, { slug: 'p', name: 'P' }); });
const base = { type: 'decision', title: 'Scelta DB', body: 'Postgres. Fonte: design 2026-11-20.' };

test('create then patch keeps omitted fields and records a revision', async () => {
  await savePage(pool, { project: 'p', path: 'decisioni/db', agent: 'claude-code', changes: { ...base, tags: ['db'], extra: { a: 1, b: 2 } } });
  const v2 = await savePage(pool, { project: 'p', path: 'decisioni/db', agent: 'cursor', changes: { description: 'Perché Postgres', extra: { b: null, c: 3 } } });
  expect(v2).toMatchObject({ version: 2, status: 'draft', tags: ['db'], title: 'Scelta DB', description: 'Perché Postgres', extra: { a: 1, c: 3 }, updatedBy: 'cursor', project: 'p' });
  expect(v2.extra).not.toHaveProperty('b');
  const hist = await getPageHistory(pool, 'p', 'decisioni/db');
  expect(hist).toHaveLength(1);
  expect(hist[0]).toMatchObject({ version: 1, changedBy: 'cursor', snapshot: { description: null, version: 1 } });
});

test('null clears optional fields', async () => {
  await savePage(pool, { project: 'p', path: 'x', agent: 'a', changes: { ...base, description: 'd', tags: ['t'], sources: ['s'], reviewAt: '2027-01-01', extra: { k: 1 } } });
  const v2 = await savePage(pool, { project: 'p', path: 'x', agent: 'a', changes: { description: null, tags: null, sources: null, reviewAt: null, extra: null } });
  expect(v2).toMatchObject({ description: null, tags: [], sources: [], reviewAt: null, extra: {} });
});

test('agent write resets verified to draft', async () => {
  await savePage(pool, { project: 'p', path: 'x', agent: 'a', changes: base });
  await setPageStatus(pool, 'p', 'x', 'verified', 'user');
  expect((await savePage(pool, { project: 'p', path: 'x', agent: 'a', changes: { body: 'nuovo' } })).status).toBe('draft');
});

test('null on required fields and missing fields on create are domain errors', async () => {
  await expect(savePage(pool, { project: 'p', path: 'y', agent: 'a', changes: { type: 'x', title: 'T' } }))
    .rejects.toMatchObject({ code: 'MISSING_FIELDS', message: expect.stringContaining('body') });
  await savePage(pool, { project: 'p', path: 'y', agent: 'a', changes: base });
  await expect(savePage(pool, { project: 'p', path: 'y', agent: 'a', changes: { title: null } }))
    .rejects.toMatchObject({ code: 'MISSING_FIELDS' });
});

test('invalid review date and path are rejected', async () => {
  await expect(savePage(pool, { project: 'p', path: 'z', agent: 'a', changes: { ...base, reviewAt: 'tomorrow' } }))
    .rejects.toMatchObject({ code: 'INVALID_INPUT' });
  await expect(savePage(pool, { project: 'p', path: '/z', agent: 'a', changes: base }))
    .rejects.toMatchObject({ code: 'INVALID_PATH' });
});

test('expectedVersion mismatch is rejected', async () => {
  await savePage(pool, { project: 'p', path: 'x', agent: 'a', changes: base });
  await expect(savePage(pool, { project: 'p', path: 'x', agent: 'a', expectedVersion: 5, changes: { body: 'z' } }))
    .rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
});

test('concurrent writes serialize without losing revisions', async () => {
  await savePage(pool, { project: 'p', path: 'x', agent: 'a', changes: base });
  await Promise.all([
    savePage(pool, { project: 'p', path: 'x', agent: 'a1', changes: { body: 'uno' } }),
    savePage(pool, { project: 'p', path: 'x', agent: 'a2', changes: { body: 'due' } }),
  ]);
  expect((await getPage(pool, 'p', 'x')).version).toBe(3);
  expect((await getPageHistory(pool, 'p', 'x')).map((h) => h.version)).toEqual([2, 1]);
});

test('concurrent creates of the same new page do not crash with a raw error', async () => {
  const results = await Promise.allSettled([
    savePage(pool, { project: 'p', path: 'nuova', agent: 'a1', changes: base }),
    savePage(pool, { project: 'p', path: 'nuova', agent: 'a2', changes: base }),
  ]);
  expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
  expect((await getPage(pool, 'p', 'nuova')).version).toBe(2);
});

test('profile writes require a proposal unless allowProfile', async () => {
  await expect(savePage(pool, { project: 'me', path: 'chi-sono', agent: 'a', changes: { body: 'x' } }))
    .rejects.toMatchObject({ code: 'PROFILE_REQUIRES_PROPOSAL' });
  const p = await savePage(pool, { project: 'me', path: 'chi-sono', agent: 'user', changes: { body: 'x' } }, { allowProfile: true, status: 'verified' });
  expect(p.status).toBe('verified');
});

test('archived pages refuse writes and are hidden from index and recent changes', async () => {
  await savePage(pool, { project: 'p', path: 'x', agent: 'a', changes: base });
  await setPageStatus(pool, 'p', 'x', 'archived', 'user');
  await expect(savePage(pool, { project: 'p', path: 'x', agent: 'a', changes: { body: 'z' } }))
    .rejects.toMatchObject({ code: 'PAGE_ARCHIVED', message: expect.stringContaining('set_page_status') });
  expect(await getProjectIndex(pool, 'p')).toEqual([]);
  expect(await getProjectIndex(pool, 'p', { includeArchived: true })).toHaveLength(1);
  expect(await recentChanges(pool, { since: new Date(0), project: 'p' })).toEqual([]);
  expect((await getPage(pool, 'p', 'x')).status).toBe('archived');
  await setPageStatus(pool, 'p', 'x', 'draft', 'user');
  expect((await savePage(pool, { project: 'p', path: 'x', agent: 'a', changes: { body: 'z' } })).body).toBe('z');
});

test('archived projects refuse writes and vanish from recent changes', async () => {
  await savePage(pool, { project: 'p', path: 'x', agent: 'a', changes: base });
  await setProjectArchived(pool, 'p', true);
  await expect(savePage(pool, { project: 'p', path: 'y', agent: 'a', changes: base })).rejects.toMatchObject({ code: 'PROJECT_ARCHIVED' });
  expect((await recentChanges(pool, { since: new Date(0) })).filter((e) => e.project === 'p')).toEqual([]);
  expect((await recentChanges(pool, { since: new Date(0), includeArchived: true })).filter((e) => e.project === 'p')).toHaveLength(1);
});

test('recent changes is newest first and filters by status', async () => {
  await savePage(pool, { project: 'p', path: 'a', agent: 'x', changes: base });
  await savePage(pool, { project: 'p', path: 'b', agent: 'x', changes: base });
  await setPageStatus(pool, 'p', 'a', 'verified', 'user');
  const all = await recentChanges(pool, { since: new Date(0), project: 'p' });
  expect(all.map((e) => e.path)).toEqual(['a', 'b']);
  expect((await recentChanges(pool, { since: new Date(0), project: 'p', status: 'draft' })).map((e) => e.path)).toEqual(['b']);
  expect(await recentChanges(pool, { since: new Date(Date.now() + 60_000), project: 'p' })).toEqual([]);
});

test('getPage on a missing page is PAGE_NOT_FOUND', async () => {
  await expect(getPage(pool, 'p', 'nope')).rejects.toMatchObject({ code: 'PAGE_NOT_FOUND' });
});

test('getProfile returns the four seeded pages with bodies', async () => {
  const prof = await getProfile(pool);
  expect(prof.map((p) => p.path)).toEqual(['chi-sono', 'cosa-faccio', 'obiettivi', 'stile-di-scrittura']);
  expect(prof[0]!.body).toBe('Sconosciuto — da compilare');
});

test('page history is limited (default 10, newest first) and can fetch one version', async () => {
  await savePage(pool, { project: 'p', path: 'h', agent: 'a', changes: base });
  for (let i = 0; i < 12; i++) await savePage(pool, { project: 'p', path: 'h', agent: 'a', changes: { body: `v${i}` } });
  const hist = await getPageHistory(pool, 'p', 'h');
  expect(hist).toHaveLength(10);
  expect(hist[0]!.version).toBe(12);
  expect(await getPageHistory(pool, 'p', 'h', { limit: 3 })).toHaveLength(3);
  const one = await getPageHistory(pool, 'p', 'h', { version: 1 });
  expect(one).toHaveLength(1);
  expect(one[0]!.snapshot.body).toBe(base.body);
});

test('a well-formed but impossible review date is INVALID_INPUT, not an internal error', async () => {
  await expect(savePage(pool, { project: 'p', path: 'd', agent: 'a', changes: { ...base, reviewAt: '2026-02-31' } }))
    .rejects.toMatchObject({ code: 'INVALID_INPUT' });
});

test('expectedVersion on a page that does not exist is a conflict, 0 means create-only', async () => {
  await expect(savePage(pool, { project: 'p', path: 'typo', agent: 'a', expectedVersion: 3, changes: base }))
    .rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
  expect((await savePage(pool, { project: 'p', path: 'fresh', agent: 'a', expectedVersion: 0, changes: base })).version).toBe(1);
  await expect(savePage(pool, { project: 'p', path: 'fresh', agent: 'a', expectedVersion: 0, changes: { body: 'x' } }))
    .rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
});

test('setting the same status again is a no-op (no version bump, no revision)', async () => {
  await savePage(pool, { project: 'p', path: 's', agent: 'a', changes: base });
  await setPageStatus(pool, 'p', 's', 'verified', 'user');
  const again = await setPageStatus(pool, 'p', 's', 'verified', 'user');
  expect(again.version).toBe(2);
  expect(await getPageHistory(pool, 'p', 's')).toHaveLength(1);
});
