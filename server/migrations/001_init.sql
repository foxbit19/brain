create table projects (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text,
  kind text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);

create table pages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  path text not null,
  type text not null check (type <> ''),
  title text not null check (title <> ''),
  description text,
  tags text[] not null default '{}',
  body text not null,
  sources text[] not null default '{}',
  status text not null default 'draft' check (status in ('draft', 'verified', 'archived')),
  review_at date,
  extra jsonb not null default '{}',
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text not null,
  search tsvector,
  unique (project_id, path)
);

create function pages_search_update() returns trigger language plpgsql as $$
declare
  meta text := coalesce(new.description, '') || ' ' || array_to_string(new.tags, ' ');
begin
  new.search :=
    setweight(to_tsvector('italian', new.title) || to_tsvector('simple', new.title), 'A') ||
    setweight(to_tsvector('italian', meta) || to_tsvector('simple', meta), 'B') ||
    setweight(to_tsvector('italian', new.body) || to_tsvector('simple', new.body), 'C');
  return new;
end
$$;

create trigger pages_search_trg before insert or update on pages
  for each row execute function pages_search_update();

create index pages_search_idx on pages using gin (search);
create index pages_tags_idx on pages using gin (tags);
create index pages_project_updated_idx on pages (project_id, updated_at);

create table page_revisions (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references pages(id) on delete cascade,
  version int not null,
  snapshot jsonb not null,
  changed_by text not null,
  changed_at timestamptz not null default now(),
  unique (page_id, version)
);

create table page_proposals (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  path text not null,
  base_version int,
  changes jsonb not null,
  reason text not null,
  proposed_by text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'conflict')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create index page_proposals_status_idx on page_proposals (status, created_at);
