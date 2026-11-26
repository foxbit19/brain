import * as z from 'zod/v4';
import { BrainError } from '../../errors.js';

export const READ = { readOnlyHint: true } as const;
export const WRITE = { readOnlyHint: false, destructiveHint: false } as const;

export const projectArg = z.string().describe('Project slug, e.g. "foxbitbrain". The profile is "me".');
export const pathArg = z.string().describe('Page path inside the project, kebab-case segments, e.g. "decisions/database".');
export const agentArg = z.string().min(1).describe('Your agent/client name, e.g. claude-code, cursor, codex.');
export const includeArchivedArg = z.boolean().optional().describe('Include archived items (default false).');
export const statusArg = z.enum(['draft', 'verified', 'archived']);

export function parseDate(value: string, field: string): Date {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    throw new BrainError('INVALID_INPUT', `${field} must be an ISO date or datetime, got "${value}".`);
  }
  return d;
}
