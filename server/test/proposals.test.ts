import type pg from 'pg';
import { getPage, setPageStatus } from '../src/repo/pages.js';
import { createProposal, listProposals, resolveProposal } from '../src/repo/proposals.js';
import { getTestPool, resetDb } from './helpers/db.js';

let pool: pg.Pool;
beforeAll(async () => { pool = await getTestPool(); });
beforeEach(async () => resetDb(pool));

test('proposal leaves the profile untouched until approved', async () => {
  const p = await createProposal(pool, { path: 'stile-di-scrittura', changes: { body: 'Frasi brevi.' }, reason: 'Visto in 3 articoli', agent: 'claude-code' });
  expect(p).toMatchObject({ status: 'pending', baseVersion: 1, proposedBy: 'claude-code', reason: 'Visto in 3 articoli' });
  expect((await getPage(pool, 'me', 'stile-di-scrittura')).body).toBe('Sconosciuto — da compilare');
  const [listed] = await listProposals(pool);
  expect(listed!.current).toEqual({ body: 'Sconosciuto — da compilare', version: 1, status: 'draft' });
  const { page, proposal } = await resolveProposal(pool, p.id, 'approve', 'user');
  expect(page).toMatchObject({ body: 'Frasi brevi.', status: 'verified', version: 2, updatedBy: 'user' });
  expect(proposal).toMatchObject({ status: 'approved', resolvedAt: expect.any(Date) });
  expect(await listProposals(pool)).toEqual([]);
  expect(await listProposals(pool, { status: 'approved' })).toHaveLength(1);
});

test('approving a stale proposal yields conflict and changes nothing', async () => {
  const a = await createProposal(pool, { path: 'obiettivi', changes: { body: 'A' }, reason: 'r', agent: 'x' });
  const b = await createProposal(pool, { path: 'obiettivi', changes: { body: 'B' }, reason: 'r', agent: 'y' });
  await resolveProposal(pool, a.id, 'approve', 'user');
  const res = await resolveProposal(pool, b.id, 'approve', 'user');
  expect(res).toMatchObject({ proposal: { status: 'conflict' }, page: null });
  expect((await getPage(pool, 'me', 'obiettivi')).body).toBe('A');
});

test('new profile page via proposal, reject, and guards', async () => {
  await expect(createProposal(pool, { path: 'valori', changes: { body: 'x' }, reason: 'r', agent: 'a' }))
    .rejects.toMatchObject({ code: 'MISSING_FIELDS' });
  await expect(createProposal(pool, { path: 'valori', changes: { type: 'profile', title: 'Valori', body: 'x' }, reason: ' ', agent: 'a' }))
    .rejects.toMatchObject({ code: 'REASON_REQUIRED' });
  const p = await createProposal(pool, { path: 'valori', changes: { type: 'profile', title: 'Valori', body: 'x' }, reason: 'r', agent: 'a' });
  expect(p.baseVersion).toBeNull();
  const [listed] = await listProposals(pool);
  expect(listed!.current).toBeNull();
  expect((await resolveProposal(pool, p.id, 'reject', 'user')).proposal.status).toBe('rejected');
  await expect(resolveProposal(pool, p.id, 'approve', 'user')).rejects.toMatchObject({ code: 'PROPOSAL_NOT_PENDING' });
});

test('approving a creation proposal creates the page as verified', async () => {
  const p = await createProposal(pool, { path: 'valori', changes: { type: 'profile', title: 'Valori', body: 'Onestà.' }, reason: 'r', agent: 'a' });
  const { page } = await resolveProposal(pool, p.id, 'approve', 'user');
  expect(page).toMatchObject({ path: 'valori', status: 'verified', version: 1 });
});

test('expectedVersion mismatch, archived pages, bad ids', async () => {
  await expect(createProposal(pool, { path: 'obiettivi', changes: { body: 'x' }, reason: 'r', agent: 'a', expectedVersion: 9 }))
    .rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
  await setPageStatus(pool, 'me', 'obiettivi', 'archived', 'user');
  await expect(createProposal(pool, { path: 'obiettivi', changes: { body: 'x' }, reason: 'r', agent: 'a' }))
    .rejects.toMatchObject({ code: 'PAGE_ARCHIVED' });
  await expect(resolveProposal(pool, '00000000-0000-0000-0000-000000000000', 'approve', 'user'))
    .rejects.toMatchObject({ code: 'PROPOSAL_NOT_FOUND' });
  await expect(resolveProposal(pool, 'not-a-uuid', 'approve', 'user'))
    .rejects.toMatchObject({ code: 'PROPOSAL_NOT_FOUND' });
});

test('re-verifying a profile page does not push its pending proposals into conflict', async () => {
  await setPageStatus(pool, 'me', 'obiettivi', 'verified', 'user');
  const p = await createProposal(pool, { path: 'obiettivi', changes: { body: 'X' }, reason: 'r', agent: 'a' });
  await setPageStatus(pool, 'me', 'obiettivi', 'verified', 'user');
  expect((await resolveProposal(pool, p.id, 'approve', 'user')).proposal.status).toBe('approved');
});
