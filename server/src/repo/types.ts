export type PageStatus = 'draft' | 'verified' | 'archived';

export interface Project {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  kind: string | null;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
}

export interface Page {
  id: string;
  project: string;
  path: string;
  type: string;
  title: string;
  description: string | null;
  tags: string[];
  body: string;
  sources: string[];
  status: PageStatus;
  reviewAt: string | null;
  extra: Record<string, unknown>;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  updatedBy: string;
}

export interface PageChanges {
  type?: string | null;
  title?: string | null;
  description?: string | null;
  tags?: string[] | null;
  body?: string | null;
  sources?: string[] | null;
  reviewAt?: string | null;
  extra?: Record<string, unknown> | null;
}

export interface IndexEntry {
  project: string;
  path: string;
  type: string;
  title: string;
  description: string | null;
  status: PageStatus;
  version: number;
  updatedAt: Date;
  updatedBy: string;
}
