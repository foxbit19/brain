import type pg from 'pg';
import { getTestPool, resetDb } from './helpers/db.js';
import { connectTestClient } from './helpers/mcp.js';

type Conn = Awaited<ReturnType<typeof connectTestClient>>;
let pool: pg.Pool;
let c: Conn;
beforeAll(async () => { pool = await getTestPool(); });
beforeEach(async () => { await resetDb(pool); c = await connectTestClient(pool); });
afterEach(() => c.close());

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const text = (r: any) => r.content[0].text as string;
const ALL_TOOLS = [
  'create_project', 'get_page', 'get_page_history', 'get_profile', 'get_project_index', 'list_projects',
  'list_proposals', 'recent_changes', 'resolve_proposal', 'search', 'set_page_status', 'set_project_archived', 'write_page',
];

test('lists all thirteen tools, with read-only hints on reads', async () => {
  const { tools } = await c.client.listTools();
  expect(tools.map((t) => t.name).sort()).toEqual(ALL_TOOLS);
  expect(tools.find((t) => t.name === 'search')!.annotations?.readOnlyHint).toBe(true);
  expect(tools.find((t) => t.name === 'write_page')!.annotations?.readOnlyHint).toBe(false);
});

test('modern client negotiates the 2026 era', async () => {
  expect(c.client.getProtocolEra()).not.toBe('legacy');
});

test('2025-era client can list and call tools', async () => {
  const legacy = await connectTestClient(pool, 'legacy');
  expect(legacy.client.getProtocolEra()).toBe('legacy');
  expect((await legacy.client.listTools()).tools).toHaveLength(13);
  const r = await legacy.client.callTool({ name: 'list_projects', arguments: {} });
  expect(JSON.parse(text(r)).map((p: { slug: string }) => p.slug)).toEqual(['me']);
  await legacy.close();
});

test('project write/read round trip', async () => {
  await c.client.callTool({ name: 'create_project', arguments: { slug: 'ricette', name: 'Ricette' } });
  const w = await c.client.callTool({ name: 'write_page', arguments: { project: 'ricette', path: 'carbonara', agent: 'test', type: 'recipe', title: 'Carbonara', body: 'Guanciale.' } });
  expect(JSON.parse(text(w))).toMatchObject({ project: 'ricette', path: 'carbonara', version: 1, status: 'draft' });
  const g = await c.client.callTool({ name: 'get_page', arguments: { project: 'ricette', path: 'carbonara' } });
  expect(text(g)).toMatch(/^---\n[\s\S]*type: recipe[\s\S]*\n---\n\n# Carbonara\n\nGuanciale\.$/);
  const idx = await c.client.callTool({ name: 'get_project_index', arguments: { project: 'ricette' } });
  expect(JSON.parse(text(idx))).toHaveLength(1);
  const s = await c.client.callTool({ name: 'search', arguments: { query: 'guanciale', project: 'ricette' } });
  expect(JSON.parse(text(s))[0].path).toBe('carbonara');
});

test('write_page patch uses snake_case fields and null clears', async () => {
  await c.client.callTool({ name: 'create_project', arguments: { slug: 'p', name: 'P' } });
  await c.client.callTool({ name: 'write_page', arguments: { project: 'p', path: 'x', agent: 't', type: 'note', title: 'X', body: 'b', review_at: '2027-01-01', tags: ['a'] } });
  const w = await c.client.callTool({ name: 'write_page', arguments: { project: 'p', path: 'x', agent: 't', review_at: null, expected_version: 1 } });
  expect(JSON.parse(text(w)).version).toBe(2);
  const g = await c.client.callTool({ name: 'get_page', arguments: { project: 'p', path: 'x' } });
  expect(text(g)).toContain('review_at: null');
  expect(text(g)).toContain('- a');
});

test('write_page on me becomes a proposal; resolve applies it', async () => {
  const w = await c.client.callTool({ name: 'write_page', arguments: { project: 'me', path: 'obiettivi', agent: 'test', body: 'Lanciare il brain', reason: 'detto in chat' } });
  const out = JSON.parse(text(w));
  expect(out.proposal.status).toBe('pending');
  expect(out.message).toContain('approves');
  const r = await c.client.callTool({ name: 'write_page', arguments: { project: 'me', path: 'obiettivi', agent: 'test', body: 'x' } });
  expect(r.isError).toBe(true);
  expect(text(r)).toMatch(/^REASON_REQUIRED:/);
  const list = JSON.parse(text(await c.client.callTool({ name: 'list_proposals', arguments: {} })));
  expect(list).toHaveLength(1);
  const res = await c.client.callTool({ name: 'resolve_proposal', arguments: { id: out.proposal.id, decision: 'approve', agent: 'user' } });
  expect(JSON.parse(text(res)).page.status).toBe('verified');
  const prof = await c.client.callTool({ name: 'get_profile', arguments: {} });
  expect(text(prof)).toContain('Lanciare il brain');
  expect(text(prof).split('\n\n---\n\n')).toHaveLength(4);
});

test('status, archive, history and recent changes tools', async () => {
  await c.client.callTool({ name: 'create_project', arguments: { slug: 'p', name: 'P' } });
  await c.client.callTool({ name: 'write_page', arguments: { project: 'p', path: 'x', agent: 't', type: 'note', title: 'X', body: 'b' } });
  const st = await c.client.callTool({ name: 'set_page_status', arguments: { project: 'p', path: 'x', status: 'verified', agent: 'user' } });
  expect(JSON.parse(text(st))).toMatchObject({ path: 'x', status: 'verified', version: 2 });
  const h = await c.client.callTool({ name: 'get_page_history', arguments: { project: 'p', path: 'x' } });
  expect(JSON.parse(text(h))).toHaveLength(1);
  const rc = await c.client.callTool({ name: 'recent_changes', arguments: { since: '2000-01-01', project: 'p' } });
  expect(JSON.parse(text(rc))[0].path).toBe('x');
  await c.client.callTool({ name: 'set_project_archived', arguments: { project: 'p', archived: true } });
  const lp = await c.client.callTool({ name: 'list_projects', arguments: {} });
  expect(JSON.parse(text(lp)).map((p: { slug: string }) => p.slug)).toEqual(['me']);
});

test('domain errors come back as isError with code', async () => {
  const r = await c.client.callTool({ name: 'get_project_index', arguments: { project: 'nope' } });
  expect(r.isError).toBe(true);
  expect(text(r)).toMatch(/^PROJECT_NOT_FOUND: .*list_projects/);
  const bad = await c.client.callTool({ name: 'recent_changes', arguments: { since: 'yesterday' } });
  expect(bad.isError).toBe(true);
  expect(text(bad)).toMatch(/^INVALID_INPUT:/);
});

test('server instructions are exposed', async () => {
  expect(c.client.getInstructions()).toContain('foxbitbrain');
});

test('get_page_history accepts limit and version', async () => {
  await c.client.callTool({ name: 'create_project', arguments: { slug: 'p', name: 'P' } });
  await c.client.callTool({ name: 'write_page', arguments: { project: 'p', path: 'x', agent: 't', type: 'note', title: 'X', body: 'b0' } });
  for (const b of ['b1', 'b2', 'b3']) await c.client.callTool({ name: 'write_page', arguments: { project: 'p', path: 'x', agent: 't', body: b } });
  const h = await c.client.callTool({ name: 'get_page_history', arguments: { project: 'p', path: 'x', limit: 2 } });
  expect(JSON.parse(text(h)).map((r: { version: number }) => r.version)).toEqual([3, 2]);
  const v = await c.client.callTool({ name: 'get_page_history', arguments: { project: 'p', path: 'x', version: 1 } });
  expect(JSON.parse(text(v))[0].snapshot.body).toBe('b0');
});

test('MCP: null title and impossible dates are domain errors', async () => {
  await c.client.callTool({ name: 'create_project', arguments: { slug: 'p', name: 'P' } });
  await c.client.callTool({ name: 'write_page', arguments: { project: 'p', path: 'x', agent: 't', type: 'note', title: 'X', body: 'b' } });
  const n = await c.client.callTool({ name: 'write_page', arguments: { project: 'p', path: 'x', agent: 't', title: null } });
  expect(text(n)).toMatch(/^MISSING_FIELDS:/);
  const d = await c.client.callTool({ name: 'write_page', arguments: { project: 'p', path: 'x', agent: 't', review_at: '2026-02-31' } });
  expect(text(d)).toMatch(/^INVALID_INPUT:/);
});
