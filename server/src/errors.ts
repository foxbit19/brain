export type ErrorCode =
  | 'PROJECT_NOT_FOUND'
  | 'PROJECT_EXISTS'
  | 'PROJECT_ARCHIVED'
  | 'RESERVED_SLUG'
  | 'INVALID_SLUG'
  | 'INVALID_PATH'
  | 'PAGE_NOT_FOUND'
  | 'PAGE_ARCHIVED'
  | 'MISSING_FIELDS'
  | 'VERSION_CONFLICT'
  | 'PROFILE_REQUIRES_PROPOSAL'
  | 'REASON_REQUIRED'
  | 'PROPOSAL_NOT_FOUND'
  | 'PROPOSAL_NOT_PENDING'
  | 'EMPTY_QUERY'
  | 'INVALID_INPUT';

export class BrainError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'BrainError';
    this.code = code;
  }
}
