import type { CallToolResult } from '@modelcontextprotocol/server';
import { stringify } from 'yaml';
import { BrainError } from '../errors.js';
import type { Page } from '../repo/types.js';

export function ok(data: unknown): CallToolResult {
  const text = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
  return { content: [{ type: 'text', text }] };
}

export function fail(err: unknown): CallToolResult {
  if (err instanceof BrainError) {
    return { isError: true, content: [{ type: 'text', text: `${err.code}: ${err.message}` }] };
  }
  console.error('Unexpected tool error:', err);
  return { isError: true, content: [{ type: 'text', text: 'INTERNAL: unexpected error' }] };
}

/** Run a tool body, turning domain errors into isError results. */
export async function run(fn: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    return ok(await fn());
  } catch (err) {
    return fail(err);
  }
}

export function renderPageMarkdown(page: Page): string {
  const frontmatter = {
    ...page.extra,
    type: page.type,
    title: page.title,
    description: page.description,
    tags: page.tags,
    status: page.status,
    version: page.version,
    review_at: page.reviewAt,
    sources: page.sources,
    updated_at: new Date(page.updatedAt).toISOString(),
    updated_by: page.updatedBy,
  };
  return `---\n${stringify(frontmatter)}---\n\n# ${page.title}\n\n${page.body}`;
}
