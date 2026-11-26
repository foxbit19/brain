# foxbitbrain

A personal, local second brain that any AI agent (Claude Code, Cursor, Codex, Claude Desktop…) can read and write through MCP.

It holds:

- **the profile** (project `me`): who you are, how you write, what you do, what your goals are;
- **projects** of any kind: repositories, recipes, article series…

The method follows the idea of a knowledge base written for AI:

- one topic per page;
- a source for every claim;
- "unknown" written explicitly instead of guessing;
- a status and a review date on every page.

## Getting started

```bash
cp .env.example .env
docker compose up -d
```

Three services start:

| Service | What it does | Address |
|---|---|---|
| `db` | Postgres 18 with pgvector | `127.0.0.1:5433` |
| `mcp` | MCP server (Streamable HTTP) | `http://127.0.0.1:3100/mcp` |
| `backup` | daily `pg_dump` | `BACKUP_DIR` folder |

Everything listens on `127.0.0.1` only: the server has no authentication and must not be reachable from the network.

To check that the server is responding:

```bash
curl http://127.0.0.1:3100/health
```

## Connecting agents

**Claude Code**

```bash
claude mcp add --transport http --scope user brain http://127.0.0.1:3100/mcp
```

With `--scope user` the brain is available in every session, from any folder. Without it, Claude Code registers it only for the folder you run the command in.

**Cursor**: in `~/.cursor/mcp.json`

```json
{ "mcpServers": { "brain": { "url": "http://127.0.0.1:3100/mcp" } } }
```

**Codex**: in `~/.codex/config.toml`

```toml
[mcp_servers.brain]
url = "http://127.0.0.1:3100/mcp"
```

**Claude Desktop** (uses stdio, so it goes through a bridge to HTTP): in `claude_desktop_config.json`

```json
{ "mcpServers": { "brain": { "command": "npx", "args": ["-y", "mcp-remote", "http://127.0.0.1:3100/mcp"] } } }
```

The same rule applies to any other agent: a Streamable HTTP MCP server at `http://127.0.0.1:3100/mcp`. The server accepts both recent clients (spec 2026-07-28) and "2025" clients.

### Linking a repository to a project

Add this to the repo's `AGENTS.md` or `CLAUDE.md`:

```
Second brain: use the `brain` MCP server, project `<slug>`. Read the profile and the project index at the start.
```

Outside a repo, just tell the agent ("let's work on the recipes project").

## MCP tools

| Tool | What it's for |
|---|---|
| `list_projects`, `create_project`, `set_project_archived` | Manage projects |
| `get_profile` | Read the whole profile (at the start of a session) |
| `get_project_index` | Index of a project's pages, without their text |
| `search` | Full-text search (Italian + exact words) |
| `get_page`, `write_page` | Read and write a page |
| `set_page_status` | Mark a page as `verified`, `archived` or `draft` |
| `recent_changes`, `get_page_history` | See what changed and earlier versions |
| `list_proposals`, `resolve_proposal` | Review and approve proposed profile changes |

The usage instructions for agents ship with the server, so every client receives them automatically.

## How writing works

- **In projects** the agent writes directly. The page becomes `draft` (unverified) and the previous version goes into the history.
- **On the profile** the agent doesn't write: it creates a **proposal** with a reason. To approve it, ask an agent "show me the profile proposals" and then "approve the first one". Once approved, the page becomes `verified`. If the page changed in the meantime, the proposal goes to `conflict` and overwrites nothing.
- Nothing is deleted: it gets archived.

### Filling in the profile with an interview

The [`compila-profilo`](skills/compila-profilo/SKILL.md) skill asks questions one at a time, writes the profile pages in your own words and approves them only when you confirm. To install it (Agent Skills format):

```bash
ln -s "$PWD/skills/compila-profilo" ~/.agents/skills/compila-profilo
ln -s ../../.agents/skills/compila-profilo ~/.claude/skills/compila-profilo
```

Then in Claude Code: `/compila-profilo`, or "help me fill in my profile".

To review the agents' work: "what changed this week in project X?" (`recent_changes`), then "mark this page as verified" (`set_page_status`).

## Backup and restore

- The `backup` service checks every hour and takes a dump only if the last one is older than 24 hours (by wall clock, so also after the Mac has been asleep). It keeps the last `BACKUP_KEEP` dumps (default 14).
- A restore from a broken dump fails without touching the current data.
- Dumps go to `BACKUP_DIR` (default `./backups`). For an off-machine copy, point `BACKUP_DIR` to a synced folder, for example iCloud or Dropbox.

Immediate backup:

```bash
./scripts/backup.sh
```

Restore (asks for confirmation):

```bash
./scripts/restore.sh backups/brain-YYYYMMDD-HHMMSS.dump
```

> ⚠️ `docker compose down -v` deletes the database volume, that is **all the data**. To stop the services use `docker compose down` without `-v`.

## Development

Tests run against the compose Postgres, in a separate `brain_test` database:

```bash
docker compose up -d db
cd server
npm install
npm test
```

Code in `server/src`:

- `repo/` holds the logic and the SQL;
- `mcp/` holds the tools;
- `http.ts` holds the HTTP server.

Migrations are in `server/migrations` and are applied at startup.

## Semantic search (future)

The database image already includes pgvector. All writes go through `savePage` and all searches through `searchPages`. Adding embeddings (for example with Ollama and `bge-m3`) takes four steps:

1. a migration that adds the vector column;
2. computing the embedding in `savePage`;
3. a backfill of the existing pages;
4. hybrid search in `searchPages`.
