import type { McpServer } from '@modelcontextprotocol/server';
import type pg from 'pg';
import * as z from 'zod/v4';
import {
  getPage, getPageHistory, getProfile, getProjectIndex, recentChanges, savePage, setPageStatus,
} from '../../repo/pages.js';
import { createProposal } from '../../repo/proposals.js';
import { searchPages } from '../../repo/search.js';
import type { PageChanges } from '../../repo/types.js';
import { PROFILE_SLUG } from '../../validation.js';
import { renderPageMarkdown, run } from '../format.js';
import {
  agentArg, includeArchivedArg, parseDate, pathArg, projectArg, READ, statusArg, WRITE,
} from './schemas.js';

const nullableString = z.string().nullable().optional();
const nullableList = z.array(z.string()).nullable().optional();

export function registerPageTools(server: McpServer, pool: pg.Pool): void {
  server.registerTool(
    'get_profile',
    {
      title: 'Get user profile',
      description:
        'Read the full user profile (who they are, how they write, what they do, their goals). Call this at the start of a task.',
      inputSchema: z.object({ include_archived: includeArchivedArg }),
      annotations: READ,
    },
    ({ include_archived }) =>
      run(async () =>
        (await getProfile(pool, { includeArchived: include_archived })).map(renderPageMarkdown).join('\n\n---\n\n'),
      ),
  );

  server.registerTool(
    'get_project_index',
    {
      title: 'Get project index',
      description:
        'List the pages of a project (path, type, title, description, status) without bodies. Read this first, then open pages with get_page.',
      inputSchema: z.object({ project: projectArg, include_archived: includeArchivedArg }),
      annotations: READ,
    },
    ({ project, include_archived }) =>
      run(() => getProjectIndex(pool, project, { includeArchived: include_archived })),
  );

  server.registerTool(
    'search',
    {
      title: 'Search pages',
      description:
        'Full-text search across pages (Italian stemming plus exact words). Omit project to search everywhere, profile included. If nothing comes back, retry with synonyms or browse get_project_index.',
      inputSchema: z.object({
        query: z.string().describe('Words to search for; supports "quoted phrases" and -exclusions.'),
        project: projectArg.optional(),
        type: z.string().optional().describe('Only pages of this type.'),
        tags: z.array(z.string()).optional().describe('Only pages having all these tags.'),
        status: statusArg.optional(),
        include_archived: includeArchivedArg,
        limit: z.number().int().min(1).max(50).optional().describe('Max results, default 10.'),
      }),
      annotations: READ,
    },
    ({ include_archived, ...rest }) => run(() => searchPages(pool, { ...rest, includeArchived: include_archived })),
  );

  server.registerTool(
    'get_page',
    {
      title: 'Get page',
      description: 'Read one page in full, as markdown with YAML frontmatter (type, status, version, sources…).',
      inputSchema: z.object({ project: projectArg, path: pathArg }),
      annotations: READ,
    },
    ({ project, path }) => run(async () => renderPageMarkdown(await getPage(pool, project, path))),
  );

  server.registerTool(
    'write_page',
    {
      title: 'Create or update page',
      description: [
        'Create a page or update an existing one in the project you are working on. Search first to avoid duplicates.',
        'Updates are patches: omitted fields stay unchanged, null clears a field; extra is merged key by key (null removes a key).',
        'A new page needs type, title and body. One topic per page; cite sources; write "unknown" instead of guessing.',
        'Your writes are marked draft (unverified). Pass expected_version to avoid overwriting someone else\'s change (0 = create only).',
        'On the profile (project "me") nothing is written directly: the change becomes a proposal and needs a reason; the user approves it later.',
      ].join(' '),
      inputSchema: z.object({
        project: projectArg,
        path: pathArg,
        agent: agentArg,
        type: nullableString.describe('Kind of page, e.g. decision, process, context, recipe, style, goal.'),
        title: nullableString,
        description: nullableString.describe('One sentence summary shown in indexes.'),
        tags: nullableList,
        body: nullableString.describe('Markdown body.'),
        sources: nullableList.describe('Where the facts come from (URLs, files, "chat 2026-11-20").'),
        review_at: nullableString.describe('Review date, YYYY-MM-DD.'),
        extra: z.record(z.string(), z.unknown()).nullable().optional().describe('Additional frontmatter keys.'),
        expected_version: z.number().int().optional(),
        reason: z.string().optional().describe('Required for the profile "me": why this change.'),
      }),
      annotations: WRITE,
    },
    (args) =>
      run(async () => {
        const changes: PageChanges = {};
        if (args.type !== undefined) changes.type = args.type;
        if (args.title !== undefined) changes.title = args.title;
        if (args.description !== undefined) changes.description = args.description;
        if (args.tags !== undefined) changes.tags = args.tags;
        if (args.body !== undefined) changes.body = args.body;
        if (args.sources !== undefined) changes.sources = args.sources;
        if (args.review_at !== undefined) changes.reviewAt = args.review_at;
        if (args.extra !== undefined) changes.extra = args.extra;

        if (args.project === PROFILE_SLUG) {
          const proposal = await createProposal(pool, {
            path: args.path,
            changes,
            reason: args.reason ?? '',
            agent: args.agent,
            expectedVersion: args.expected_version,
          });
          return {
            proposal,
            message: 'Saved as a proposal; the profile changes only after the user approves it.',
          };
        }
        const page = await savePage(pool, {
          project: args.project,
          path: args.path,
          agent: args.agent,
          expectedVersion: args.expected_version,
          changes,
        });
        return { project: page.project, path: page.path, version: page.version, status: page.status };
      }),
  );

  server.registerTool(
    'set_page_status',
    {
      title: 'Set page status',
      description:
        'Only when the user explicitly asks. Mark a page verified (user checked it), archived (hidden, read-only) or back to draft.',
      inputSchema: z.object({ project: projectArg, path: pathArg, status: statusArg, agent: agentArg }),
      annotations: WRITE,
    },
    ({ project, path, status, agent }) =>
      run(async () => {
        const page = await setPageStatus(pool, project, path, status, agent);
        return { path: page.path, status: page.status, version: page.version };
      }),
  );

  server.registerTool(
    'recent_changes',
    {
      title: 'Recent changes',
      description:
        'Pages changed since a date, newest first. Use it to review what agents wrote (e.g. status draft this week).',
      inputSchema: z.object({
        since: z.string().describe('ISO date or datetime, e.g. 2026-11-13.'),
        project: projectArg.optional(),
        status: statusArg.optional(),
        include_archived: includeArchivedArg,
      }),
      annotations: READ,
    },
    ({ since, project, status, include_archived }) =>
      run(() =>
        recentChanges(pool, { since: parseDate(since, 'since'), project, status, includeArchived: include_archived }),
      ),
  );

  server.registerTool(
    'get_page_history',
    {
      title: 'Get page history',
      description:
        'Previous versions of a page, newest first (default 10). Pass version to get a single snapshot. To restore one, write its content back with write_page.',
      inputSchema: z.object({
        project: projectArg,
        path: pathArg,
        limit: z.number().int().min(1).max(50).optional().describe('Max revisions, default 10.'),
        version: z.number().int().min(1).optional().describe('Return only this version.'),
      }),
      annotations: READ,
    },
    ({ project, path, limit, version }) => run(() => getPageHistory(pool, project, path, { limit, version })),
  );
}
