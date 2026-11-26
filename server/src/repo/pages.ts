import type pg from 'pg';
import { type Queryable, withTransaction } from '../db/pool.js';
import { BrainError } from '../errors.js';
import { assertPath, PROFILE_SLUG } from '../validation.js';
import { getProjectBySlug } from './projects.js';
import type { IndexEntry, Page, PageChanges, PageStatus } from './types.js';

export type SavePageInput = {
  project: string;
  path: string;
  agent: string;
  expectedVersion?: number;
  changes: PageChanges;
};
export type SavePageOpts = { status?: 'draft' | 'verified'; allowProfile?: boolean };

export const PAGE_COLS = `pg.id, pr.slug as project, pg.path, pg.type, pg.title, pg.description, pg.tags, pg.body,
  pg.sources, pg.status, pg.review_at as "reviewAt", pg.extra, pg.version, pg.created_at as "createdAt",
  pg.updated_at as "updatedAt", pg.updated_by as "updatedBy"`;

const INDEX_COLS = `pr.slug as project, pg.path, pg.type, pg.title, pg.description, pg.status, pg.version,
  pg.updated_at as "updatedAt", pg.updated_by as "updatedBy"`;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const REQUIRED = ['type', 'title', 'body'] as const;

export async function selectPage(
  db: Queryable,
  projectId: string,
  path: string,
  lock = false,
): Promise<Page | undefined> {
  const { rows } = await db.query<Page>(
    `select ${PAGE_COLS} from pages pg join projects pr on pr.id = pg.project_id
     where pg.project_id = $1 and pg.path = $2 ${lock ? 'for update of pg' : ''}`,
    [projectId, path],
  );
  return rows[0];
}

function isCalendarDate(v: string): boolean {
  if (!DATE_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export function validateChanges(changes: PageChanges): void {
  for (const key of REQUIRED) {
    const v = changes[key];
    if (v === null || (typeof v === 'string' && !v.trim())) {
      throw new BrainError('MISSING_FIELDS', `"${key}" cannot be empty.`);
    }
  }
  if (changes.reviewAt != null && !isCalendarDate(changes.reviewAt)) {
    throw new BrainError('INVALID_INPUT', `review_at must be a YYYY-MM-DD date, got "${changes.reviewAt}".`);
  }
}

export function assertCreatable(changes: PageChanges): void {
  const missing = REQUIRED.filter((k) => typeof changes[k] !== 'string' || !(changes[k] as string).trim());
  if (missing.length) {
    throw new BrainError('MISSING_FIELDS', `A new page needs: ${missing.join(', ')}.`);
  }
}

function mergeExtra(
  current: Record<string, unknown>,
  patch: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  if (patch === undefined) return current;
  if (patch === null) return {};
  const next: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(current)) {
    if (!(k in patch)) next[k] = v;
  }
  for (const [k, v] of Object.entries(patch)) {
    if (v !== null) next[k] = v;
  }
  return next;
}

async function writeRevision(db: Queryable, page: Page, changedBy: string): Promise<void> {
  await db.query('insert into page_revisions (page_id, version, snapshot, changed_by) values ($1, $2, $3, $4)', [
    page.id,
    page.version,
    JSON.stringify(page),
    changedBy,
  ]);
}

export async function savePageTx(
  client: pg.PoolClient,
  input: SavePageInput,
  opts: SavePageOpts = {},
): Promise<Page> {
  assertPath(input.path);
  const project = await getProjectBySlug(client, input.project, { forWrite: true });
  if (project.slug === PROFILE_SLUG && !opts.allowProfile) {
    throw new BrainError('PROFILE_REQUIRES_PROPOSAL', 'The profile can only change through proposals approved by the user.');
  }
  const { changes } = input;
  validateChanges(changes);
  const status = opts.status ?? 'draft';

  let current = await selectPage(client, project.id, input.path, true);
  if (!current) {
    if (input.expectedVersion !== undefined && input.expectedVersion !== 0) {
      throw new BrainError(
        'VERSION_CONFLICT',
        `Page "${input.path}" does not exist, so it is not at version ${input.expectedVersion}. Check the path; use expected_version 0 to create.`,
      );
    }
    assertCreatable(changes);
    const { rows } = await client.query<{ id: string }>(
      `insert into pages (project_id, path, type, title, description, tags, body, sources, status, review_at, extra, updated_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       on conflict (project_id, path) do nothing returning id`,
      [
        project.id,
        input.path,
        changes.type,
        changes.title,
        changes.description ?? null,
        changes.tags ?? [],
        changes.body,
        changes.sources ?? [],
        status,
        changes.reviewAt ?? null,
        JSON.stringify(mergeExtra({}, changes.extra)),
        input.agent,
      ],
    );
    if (rows[0]) return (await selectPage(client, project.id, input.path))!;
    // Created concurrently by another transaction: treat this write as an update.
    current = (await selectPage(client, project.id, input.path, true))!;
  }

  if (input.expectedVersion !== undefined && input.expectedVersion !== current.version) {
    throw new BrainError(
      'VERSION_CONFLICT',
      `Page "${input.path}" is at version ${current.version}, not ${input.expectedVersion}. Re-read it and retry.`,
    );
  }
  if (current.status === 'archived') {
    throw new BrainError(
      'PAGE_ARCHIVED',
      `Page "${input.path}" is archived. Set it back to draft with set_page_status before writing.`,
    );
  }

  await writeRevision(client, current, input.agent);
  const keep = <K extends keyof PageChanges>(k: K, fallback: unknown): unknown =>
    changes[k] === undefined ? fallback : changes[k];
  await client.query(
    `update pages set type = $2, title = $3, description = $4, tags = $5, body = $6, sources = $7,
       review_at = $8, extra = $9, status = $10, version = version + 1, updated_by = $11, updated_at = now()
     where id = $1`,
    [
      current.id,
      keep('type', current.type),
      keep('title', current.title),
      keep('description', current.description),
      changes.tags === undefined ? current.tags : (changes.tags ?? []),
      keep('body', current.body),
      changes.sources === undefined ? current.sources : (changes.sources ?? []),
      keep('reviewAt', current.reviewAt),
      JSON.stringify(mergeExtra(current.extra, changes.extra)),
      status,
      input.agent,
    ],
  );
  return (await selectPage(client, project.id, input.path))!;
}

export function savePage(pool: pg.Pool, input: SavePageInput, opts?: SavePageOpts): Promise<Page> {
  return withTransaction(pool, (c) => savePageTx(c, input, opts));
}

export async function getPage(db: Queryable, project: string, path: string): Promise<Page> {
  const p = await getProjectBySlug(db, project);
  const page = await selectPage(db, p.id, path);
  if (!page) {
    throw new BrainError(
      'PAGE_NOT_FOUND',
      `Page "${path}" not found in project "${project}". Use get_project_index or search.`,
    );
  }
  return page;
}

export const HISTORY_DEFAULT_LIMIT = 10;
export const HISTORY_MAX_LIMIT = 50;

export async function getPageHistory(
  db: Queryable,
  project: string,
  path: string,
  opts: { limit?: number; version?: number } = {},
): Promise<{ version: number; snapshot: Page; changedBy: string; changedAt: Date }[]> {
  const page = await getPage(db, project, path);
  const limit = Math.min(Math.max(opts.limit ?? HISTORY_DEFAULT_LIMIT, 1), HISTORY_MAX_LIMIT);
  const byVersion = opts.version !== undefined;
  const { rows } = await db.query(
    `select version, snapshot, changed_by as "changedBy", changed_at as "changedAt"
     from page_revisions where page_id = $1 ${byVersion ? 'and version = $3' : ''}
     order by version desc limit $2`,
    byVersion ? [page.id, limit, opts.version] : [page.id, limit],
  );
  return rows;
}

export async function getProjectIndex(
  db: Queryable,
  project: string,
  opts: { includeArchived?: boolean } = {},
): Promise<IndexEntry[]> {
  const p = await getProjectBySlug(db, project);
  const { rows } = await db.query<IndexEntry>(
    `select ${INDEX_COLS} from pages pg join projects pr on pr.id = pg.project_id
     where pg.project_id = $1 ${opts.includeArchived ? '' : `and pg.status <> 'archived'`}
     order by pg.path`,
    [p.id],
  );
  return rows;
}

export async function getProfile(db: Queryable, opts: { includeArchived?: boolean } = {}): Promise<Page[]> {
  const { rows } = await db.query<Page>(
    `select ${PAGE_COLS} from pages pg join projects pr on pr.id = pg.project_id
     where pr.slug = $1 ${opts.includeArchived ? '' : `and pg.status <> 'archived'`}
     order by pg.path`,
    [PROFILE_SLUG],
  );
  return rows;
}

export function setPageStatus(
  pool: pg.Pool,
  project: string,
  path: string,
  status: PageStatus,
  agent: string,
): Promise<Page> {
  return withTransaction(pool, async (c) => {
    const p = await getProjectBySlug(c, project, { forWrite: true });
    const current = await selectPage(c, p.id, path, true);
    if (!current) throw new BrainError('PAGE_NOT_FOUND', `Page "${path}" not found in project "${project}".`);
    if (current.status === status) return current; // no-op: keeps version, so pending proposals stay valid
    await writeRevision(c, current, agent);
    await c.query(
      'update pages set status = $2, version = version + 1, updated_by = $3, updated_at = now() where id = $1',
      [current.id, status, agent],
    );
    return (await selectPage(c, p.id, path))!;
  });
}

export async function recentChanges(
  db: Queryable,
  opts: { since: Date; project?: string; status?: PageStatus; includeArchived?: boolean },
): Promise<IndexEntry[]> {
  const params: unknown[] = [opts.since];
  const where = ['pg.updated_at >= $1'];
  if (opts.project) {
    const p = await getProjectBySlug(db, opts.project);
    params.push(p.id);
    where.push(`pg.project_id = $${params.length}`);
  }
  if (opts.status) {
    params.push(opts.status);
    where.push(`pg.status = $${params.length}`);
  }
  if (!opts.includeArchived) where.push(`pg.status <> 'archived'`, 'pr.archived_at is null');
  const { rows } = await db.query<IndexEntry>(
    `select ${INDEX_COLS} from pages pg join projects pr on pr.id = pg.project_id
     where ${where.join(' and ')} order by pg.updated_at desc, pg.path`,
    params,
  );
  return rows;
}
