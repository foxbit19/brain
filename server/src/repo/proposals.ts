import type pg from 'pg';
import { type Queryable, withTransaction } from '../db/pool.js';
import { BrainError } from '../errors.js';
import { assertPath, PROFILE_SLUG } from '../validation.js';
import { assertCreatable, savePageTx, selectPage, validateChanges } from './pages.js';
import { getProjectBySlug } from './projects.js';
import type { Page, PageChanges } from './types.js';

export type ProposalStatus = 'pending' | 'approved' | 'rejected' | 'conflict';

export interface Proposal {
  id: string;
  path: string;
  baseVersion: number | null;
  changes: PageChanges;
  reason: string;
  proposedBy: string;
  status: ProposalStatus;
  createdAt: Date;
  resolvedAt: Date | null;
}

const COLS = `id, path, base_version as "baseVersion", changes, reason, proposed_by as "proposedBy", status,
  created_at as "createdAt", resolved_at as "resolvedAt"`;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function createProposal(
  db: Queryable,
  input: { path: string; changes: PageChanges; reason: string; agent: string; expectedVersion?: number },
): Promise<Proposal> {
  assertPath(input.path);
  if (!input.reason?.trim()) {
    throw new BrainError('REASON_REQUIRED', 'Changes to the profile need a reason explaining why.');
  }
  validateChanges(input.changes);
  const project = await getProjectBySlug(db, PROFILE_SLUG);
  const current = await selectPage(db, project.id, input.path);
  if (current) {
    if (input.expectedVersion !== undefined && input.expectedVersion !== current.version) {
      throw new BrainError(
        'VERSION_CONFLICT',
        `Page "${input.path}" is at version ${current.version}, not ${input.expectedVersion}.`,
      );
    }
    if (current.status === 'archived') {
      throw new BrainError('PAGE_ARCHIVED', `Profile page "${input.path}" is archived.`);
    }
  } else {
    assertCreatable(input.changes);
  }
  const { rows } = await db.query<Proposal>(
    `insert into page_proposals (project_id, path, base_version, changes, reason, proposed_by)
     values ($1, $2, $3, $4, $5, $6) returning ${COLS}`,
    [project.id, input.path, current?.version ?? null, JSON.stringify(input.changes), input.reason.trim(), input.agent],
  );
  return rows[0]!;
}

export async function listProposals(
  db: Queryable,
  opts: { status?: ProposalStatus } = {},
): Promise<(Proposal & { current: Partial<Page> | null })[]> {
  const project = await getProjectBySlug(db, PROFILE_SLUG);
  const { rows } = await db.query<Proposal>(
    `select ${COLS} from page_proposals where project_id = $1 and status = $2 order by created_at, id`,
    [project.id, opts.status ?? 'pending'],
  );
  const result: (Proposal & { current: Partial<Page> | null })[] = [];
  for (const proposal of rows) {
    const page = await selectPage(db, project.id, proposal.path);
    let current: Partial<Page> | null = null;
    if (page) {
      const picked: Record<string, unknown> = {};
      for (const key of Object.keys(proposal.changes)) picked[key] = page[key as keyof Page];
      current = { ...picked, version: page.version, status: page.status } as Partial<Page>;
    }
    result.push({ ...proposal, current });
  }
  return result;
}

export function resolveProposal(
  pool: pg.Pool,
  id: string,
  decision: 'approve' | 'reject',
  agent: string,
): Promise<{ proposal: Proposal; page: Page | null }> {
  return withTransaction(pool, async (c) => {
    if (!UUID_RE.test(id)) throw new BrainError('PROPOSAL_NOT_FOUND', `Proposal "${id}" not found.`);
    const { rows } = await c.query<Proposal & { projectId: string }>(
      `select ${COLS}, project_id as "projectId" from page_proposals where id = $1 for update`,
      [id],
    );
    const proposal = rows[0];
    if (!proposal) throw new BrainError('PROPOSAL_NOT_FOUND', `Proposal "${id}" not found.`);
    if (proposal.status !== 'pending') {
      throw new BrainError('PROPOSAL_NOT_PENDING', `Proposal "${id}" is already ${proposal.status}.`);
    }

    const finish = async (status: ProposalStatus): Promise<Proposal> =>
      (
        await c.query<Proposal>(
          `update page_proposals set status = $2, resolved_at = now() where id = $1 returning ${COLS}`,
          [id, status],
        )
      ).rows[0]!;

    if (decision === 'reject') return { proposal: await finish('rejected'), page: null };

    const current = await selectPage(c, proposal.projectId, proposal.path, true);
    const stale = proposal.baseVersion === null ? current !== undefined : current?.version !== proposal.baseVersion;
    if (stale) return { proposal: await finish('conflict'), page: null };

    const page = await savePageTx(
      c,
      {
        project: PROFILE_SLUG,
        path: proposal.path,
        agent,
        expectedVersion: proposal.baseVersion ?? undefined,
        changes: proposal.changes,
      },
      { allowProfile: true, status: 'verified' },
    );
    return { proposal: await finish('approved'), page };
  });
}
