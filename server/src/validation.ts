import { BrainError } from './errors.js';

export const PROFILE_SLUG = 'me';

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const PATH_RE = /^[a-z0-9]+(-[a-z0-9]+)*(\/[a-z0-9]+(-[a-z0-9]+)*)*$/;

export function assertSlug(s: string): void {
  if (!SLUG_RE.test(s)) {
    throw new BrainError('INVALID_SLUG', `Invalid slug "${s}": use lowercase kebab-case, e.g. "my-project".`);
  }
}

export function assertPath(p: string): void {
  if (!PATH_RE.test(p)) {
    throw new BrainError(
      'INVALID_PATH',
      `Invalid page path "${p}": use lowercase kebab-case segments separated by "/", e.g. "decisions/database-choice".`,
    );
  }
}
