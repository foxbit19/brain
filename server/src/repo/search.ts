import type { Queryable } from '../db/pool.js';
import { BrainError } from '../errors.js';
import { getProjectBySlug } from './projects.js';
import type { PageStatus } from './types.js';

export interface SearchHit {
  project: string;
  path: string;
  type: string;
  title: string;
  description: string | null;
  status: PageStatus;
  snippet: string;
  score: number;
}

export interface SearchOptions {
  query: string;
  project?: string;
  type?: string;
  tags?: string[];
  status?: PageStatus;
  includeArchived?: boolean;
  limit?: number;
}

const MAX_LIMIT = 50;

/** Single read entry point for search; the future hybrid (vector) search plugs in here. */
export async function searchPages(db: Queryable, opts: SearchOptions): Promise<SearchHit[]> {
  const query = opts.query.trim();
  if (!query) throw new BrainError('EMPTY_QUERY', 'Search query cannot be empty.');
  const limit = Math.min(Math.max(opts.limit ?? 10, 1), MAX_LIMIT);

  const params: unknown[] = [query];
  const where = ['pg.search @@ q.tsq'];
  if (opts.project) {
    const p = await getProjectBySlug(db, opts.project);
    params.push(p.id);
    where.push(`pg.project_id = $${params.length}`);
  }
  if (opts.type) {
    params.push(opts.type);
    where.push(`pg.type = $${params.length}`);
  }
  if (opts.tags?.length) {
    params.push(opts.tags);
    where.push(`pg.tags @> $${params.length}::text[]`);
  }
  if (opts.status) {
    params.push(opts.status);
    where.push(`pg.status = $${params.length}`);
  }
  if (!opts.includeArchived) where.push(`pg.status <> 'archived'`, 'pr.archived_at is null');
  params.push(limit);

  const { rows } = await db.query<SearchHit>(
    `with q as (
       select websearch_to_tsquery('italian', $1) || websearch_to_tsquery('simple', $1) as tsq,
              websearch_to_tsquery('simple', $1) as hl
     )
     select pr.slug as project, pg.path, pg.type, pg.title, pg.description, pg.status,
            ts_headline('simple', pg.body, q.hl,
              'MaxFragments=2, MaxWords=25, MinWords=8, StartSel=**, StopSel=**') as snippet,
            ts_rank_cd(pg.search, q.tsq)::float8 as score
     from pages pg join projects pr on pr.id = pg.project_id, q
     where ${where.join(' and ')}
     order by score desc, pg.updated_at desc
     limit $${params.length}`,
    params,
  );
  return rows;
}
