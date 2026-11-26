import type { Queryable } from '../db/pool.js';
import { BrainError } from '../errors.js';
import { assertSlug, PROFILE_SLUG } from '../validation.js';
import type { Project } from './types.js';

const COLS = `id, slug, name, description, kind, created_at as "createdAt", updated_at as "updatedAt", archived_at as "archivedAt"`;

export async function listProjects(db: Queryable, opts: { includeArchived?: boolean } = {}): Promise<Project[]> {
  const where = opts.includeArchived ? '' : 'where archived_at is null';
  const { rows } = await db.query<Project>(`select ${COLS} from projects ${where} order by slug`);
  return rows;
}

export async function createProject(
  db: Queryable,
  input: { slug: string; name: string; description?: string; kind?: string },
): Promise<Project> {
  if (input.slug === PROFILE_SLUG) {
    throw new BrainError('RESERVED_SLUG', `"${PROFILE_SLUG}" is reserved for the profile.`);
  }
  assertSlug(input.slug);
  if (!input.name.trim()) throw new BrainError('MISSING_FIELDS', 'Project name is required.');
  try {
    const { rows } = await db.query<Project>(
      `insert into projects (slug, name, description, kind) values ($1, $2, $3, $4) returning ${COLS}`,
      [input.slug, input.name, input.description ?? null, input.kind ?? null],
    );
    return rows[0]!;
  } catch (err) {
    if ((err as { code?: string }).code === '23505') {
      throw new BrainError('PROJECT_EXISTS', `Project "${input.slug}" already exists.`);
    }
    throw err;
  }
}

export async function getProjectBySlug(
  db: Queryable,
  slug: string,
  opts: { forWrite?: boolean } = {},
): Promise<Project> {
  const { rows } = await db.query<Project>(`select ${COLS} from projects where slug = $1`, [slug]);
  const project = rows[0];
  if (!project) {
    throw new BrainError('PROJECT_NOT_FOUND', `Project "${slug}" not found. Call list_projects to see available slugs.`);
  }
  if (opts.forWrite && project.archivedAt) {
    throw new BrainError('PROJECT_ARCHIVED', `Project "${slug}" is archived; unarchive it before writing.`);
  }
  return project;
}

export async function setProjectArchived(db: Queryable, slug: string, archived: boolean): Promise<Project> {
  if (slug === PROFILE_SLUG) throw new BrainError('RESERVED_SLUG', 'The profile cannot be archived.');
  await getProjectBySlug(db, slug);
  const { rows } = await db.query<Project>(
    `update projects set archived_at = ${archived ? 'coalesce(archived_at, now())' : 'null'}, updated_at = now()
     where slug = $1 returning ${COLS}`,
    [slug],
  );
  return rows[0]!;
}
