import type { McpServer } from '@modelcontextprotocol/server';
import type pg from 'pg';
import * as z from 'zod/v4';
import { createProject, listProjects, setProjectArchived } from '../../repo/projects.js';
import { run } from '../format.js';
import { includeArchivedArg, projectArg, READ, WRITE } from './schemas.js';

export function registerProjectTools(server: McpServer, pool: pg.Pool): void {
  server.registerTool(
    'list_projects',
    {
      title: 'List projects',
      description: 'List the projects in the brain (slug, name, description, kind). "me" is the user profile.',
      inputSchema: z.object({ include_archived: includeArchivedArg }),
      annotations: READ,
    },
    ({ include_archived }) =>
      run(async () =>
        (await listProjects(pool, { includeArchived: include_archived })).map((p) => ({
          slug: p.slug,
          name: p.name,
          description: p.description,
          kind: p.kind,
          archived: p.archivedAt !== null,
        })),
      ),
  );

  server.registerTool(
    'create_project',
    {
      title: 'Create project',
      description:
        'Create a new project. A project can be anything: a code repository, a recipe collection, an article series. Check list_projects first.',
      inputSchema: z.object({
        slug: z.string().describe('Lowercase kebab-case identifier, e.g. "recipes".'),
        name: z.string().describe('Human-readable name.'),
        description: z.string().optional().describe('One sentence: what this project is for.'),
        kind: z.string().optional().describe('Free label, e.g. repo, recipes, writing.'),
      }),
      annotations: WRITE,
    },
    (args) => run(() => createProject(pool, args)),
  );

  server.registerTool(
    'set_project_archived',
    {
      title: 'Archive or unarchive project',
      description:
        'Only when the user explicitly asks. Archive (hide, make read-only) or unarchive a project. The profile "me" cannot be archived.',
      inputSchema: z.object({ project: projectArg, archived: z.boolean() }),
      annotations: WRITE,
    },
    ({ project, archived }) => run(() => setProjectArchived(pool, project, archived)),
  );
}
