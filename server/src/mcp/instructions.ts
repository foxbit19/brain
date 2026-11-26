export const INSTRUCTIONS = `foxbitbrain is the user's personal knowledge base, shared by every AI agent they use.
- At the start of a task, call get_profile and get_project_index for the current project. The project slug comes from the user or from a line like "Second brain: project <slug>" in AGENTS.md / CLAUDE.md. If unsure, call list_projects and ask.
- Write only in the project you are working on. One topic per page. State where each fact comes from. Write "unknown" instead of guessing.
- Search before creating a page, and update the existing page instead of duplicating it.
- The profile (project "me") is changed only through proposals: call write_page on "me" with a reason; the user approves later.
- Approve or reject proposals, change page status, and archive projects only when the user explicitly asks.`;
