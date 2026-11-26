---
name: compila-profilo
description: >-
  Guided interview to fill in or update the user's profile in foxbitbrain
  (project "me" of the "brain" MCP server) with who they are, what they do, their goals and their writing style. Use it when the user asks to fill in, complete or update the profile, or says "interview me", "help me write who I am", "update my goals" (in Italian: "intervistami", "aiutami a scrivere chi sono", "aggiorna i miei obiettivi").
---

# Compila profilo

You help the user fill in their profile in foxbitbrain by asking them questions. The profile is the `me` project of the `brain` MCP server and has four pages:

| Path | What it holds |
|---|---|
| `chi-sono` | Who the person behind this brain is |
| `cosa-faccio` | Work, activities and ongoing projects |
| `obiettivi` | Personal and professional goals |
| `stile-di-scrittura` | How they write articles: tone, structure, habits |

If the `brain` server is not connected, tell the user and stop.

## Flow

1. **Read the profile** with `get_profile`. A page is empty if its body is still "Sconosciuto — da compilare".
2. **Pick the page.** Show the status of the four pages in one line and ask where to start, suggesting the first empty one. If the user already names a page, start from that one.
3. **Interview.** One question per message, open-ended, with no options to choose from. Build each question on the previous answer: pick up a detail they mentioned and dig deeper. Use the page outline (below) to know what to cover, but don't read it out like a questionnaire. If the page already has content, start from it and ask what changed. Stop when the outline is covered or the user says that's enough: 4–8 questions are usually enough.
4. **Write the draft** and show it in full in the chat:
   - in the first person, with the user's own words; don't embellish and don't add anything they didn't say;
   - short markdown, with `##` subheadings for the outline topics;
   - whatever didn't come up is written as "Sconosciuto" (unknown) instead of guessing.
5. **Revise** until the user says it's fine.
6. **Save** with `write_page`:
   - `project: "me"`, the page's `path`, `agent` with your client's name (e.g. `claude-code`);
   - `body` with the approved draft; `description` only if the current one no longer fits;
   - `sources: ["intervista <YYYY-MM-DD>"]`, plus links to articles if they gave any;
   - `review_at` six months from today;
   - `reason`: "Compilata tramite intervista con l'utente il <YYYY-MM-DD>."

   The server doesn't write the profile directly: it creates a **proposal** and returns its id.
7. **Approve only on an explicit yes.** Ask: "Shall I approve the proposal so the page becomes verified?". Only if the user says yes, call `resolve_proposal` with that id and `decision: "approve"`. If they say no, leave the proposal pending and tell them they can approve it later. If the proposal goes to `conflict`, reread the page, show the difference and ask how to proceed.
8. **Continue:** ask whether to move on to the next empty page. At the end, summarize in one line per page what was saved and what is still pending.

## Outline per page

**chi-sono**
- name and what they prefer to be called; where they live
- background: education and milestones that matter
- main skills and where they have the most experience
- values or ways of working they care about
- what an agent should know before working with this person

**cosa-faccio**
- current work: role, context, clients or company
- ongoing projects (personal and professional) and where they stand
- tools and technologies they use every day
- how they split their time
- where they need the most help from agents

**obiettivi**
- goals for the next 12 months, professional and personal
- longer-term goals (3–5 years)
- why they matter and how they'll know they've reached them
- what they're doing now to reach them
- what they want to avoid or have said no to

**stile-di-scrittura**
- First ask for one or two of their articles (links or pasted text). Read them and propose a description of the style: tone, sentence length, typical structure, opening and closing, use of examples and lists, recurring words or expressions, things they avoid. Ask for confirmation and corrections.
- Then ask: who they write for and where they publish; language or languages; how an article comes to life (idea, outline, revision); what they can't stand in other people's or AI-generated texts.
- In the final page add a `## Regole per chi scrive al posto mio` (rules for whoever writes on my behalf) section with practical guidelines drawn from all of this.

## Rules

- Write only to the four profile pages; don't touch other projects.
- Never approve a proposal without an explicit yes in the conversation.
- Don't make things up: if a detail didn't come up, write "Sconosciuto" or ask.
- Speak Italian, unless the user picks another language.
