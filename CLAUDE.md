# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Project

Incidex is a real-time incident workspace where humans and AI agents work on the same incident. A web app gives humans a live incident page; an MCP server lets coding agents create incidents, write timeline events and findings, and search and record solutions. It is a learning project and a portfolio piece.

The design lives in `docs/`. Read the relevant file before working on a step:

| File                              | What it holds                                                                                  |
| --------------------------------- | ---------------------------------------------------------------------------------------------- |
| `docs/01-idea.md`                 | Problem, users, end-to-end scenario, risks                                                     |
| `docs/02-features.md`             | Features by priority (P1–P7), non-functional targets, demo checklist                           |
| `docs/03-tech-stack.md`           | Stack, when each component is added (§1a), Yjs vs Postgres split (§3), pinned versions (§11)   |
| `docs/04-learning.md`             | What to learn per topic, exercises, learning log (§6)                                          |
| `docs/05-Implementation-plan.md`  | Ordered steps with **Done when** checks, progress table, parking lot                           |
| `docs/UIUX.md`                    | UI phase before Phase 7: steps U.1 to U.10, the chosen design, look rules, edge cases          |
| `docs/06-data-model.md`           | Tables, columns, constraints and indexes with reasons; ER diagram; list-page queries in SQL    |
| `learning/system-design/LEARN.md` | System design: capacity estimate (10k users, 1k online), decisions and their reasons, diagrams |

## How to work in this repo

- **One step at a time.** Work happens in the step order of `docs/05-Implementation-plan.md` (0.1, 0.2, ...). A step is finished only when its **Done when** check passes. Run the check and report the real result.
- **Build only what the current step needs.** Do not add Redis, the realtime server, MCP, AI, extra packages, folders or dependencies before the step that introduces them (`docs/03-tech-stack.md` §1a). If something for later comes up, add it to the "Parking lot" in `05-Implementation-plan.md` instead of building it.
- **Teach the current step only.** The user learns each topic when its step begins. When explaining, cover the concept that step lists under **Learn**, briefly, and tie it to the code just written.
- **Think through edge cases before writing code.** For every feature, list what can go wrong, from both sides: the system (failures, races, security) and the person using it (what they see, and how they recover without help). Share the list with the user before building, handle each case or park it with a reason, and add a test per case. Walk through at least:
  - **Outside services fail** (email, OAuth, AI, later Redis): slow, down, rate-limited, or a permanent error. Timeouts, retries only for errors a retry can fix, idempotency keys so a retry never acts twice, and a clear message when it finally fails.
  - **Partial failure**: the database commit succeeded but the next step did not (email, publish). Undo it, or make it safe to retry; never leave a half-done record the user cannot see or fix.
  - **Time**: links, tokens and invites expire; something is used after it expired, or twice. Every expiring thing needs a way to get a new one.
  - **Nothing arrived / wrong input**: an email never comes, a typo in the address, a link copied incompletely. The user needs a visible next step (resend, start again), not a dead end.
  - **Concurrency**: two people or tabs doing the same thing at once (double submit, two admins, accept twice). Locks, unique constraints or compare-and-set.
  - **Security**: another workspace's ids (`NotFound`), a role sending the action by hand, responses or errors that reveal which accounts exist, abuse of anything that sends email.
  - **Redirects and pages**: where a link lands when logged out, an unsafe `?next=`, an error passed in the URL that a redirect would drop.
- **Track progress.** Tick the step's checkboxes in `05-Implementation-plan.md` when done, and update the progress table at phase boundaries.
- **Branches.** All work happens directly on `main`: no feature branches, no pull requests. CI runs on every push to `main`; if it goes red, fixing it comes first. Run `bun run lint && bun run typecheck && bun run build` before pushing.
- **Commits.** One commit per step, made by the user. Never run `git commit` yourself. When a step is finished, end the report with a short commit message (1–2 lines) for the user to use. Never commit `.env`.
- **Use `bun run test`, not `bun test`.** `bun test` starts Bun's own test runner and skips Turborepo.
- **Check versions when adding a dependency.** The versions in `03-tech-stack.md` §11 were checked on 2026-11-15. Pin exact versions (no `^`). Read the installed package's docs (for Turborepo: `node_modules/turbo/docs/`) instead of relying on memory, because these libraries change quickly.

## Architecture rules (apply to every step)

1. Business logic lives only in `packages/core`. `apps/*` call `core` and never import `packages/db` or query the database directly.
2. Every `core` function takes an actor `{ type: "human" | "agent", id, workspaceId, role }` and checks permissions itself.
3. Every input is validated with a Zod 4 schema from `packages/shared`. The same schemas serve the web forms and the MCP tool inputs.
4. Every query filters by `workspace_id`. A user from another workspace gets `NotFound`, not `Forbidden`.
5. Tests run against real Postgres and Redis from Docker Compose, using the `incidex_test` database. No mocks for the database, no Testcontainers.
6. Structured data (incidents, timeline events, findings, action items, solutions, approvals, audit log) lives in Postgres rows. Only free text (notes, postmortem) lives in Yjs documents. Agents never write into Yjs directly.
7. Untrusted text (logs, agent-written content) is stored as data. It never goes into a system prompt, changes permissions or triggers actions.
8. `packages/core/src` is organised by domain: one folder per domain (`incidents/`, `members/`, `invitations/`, `workspaces/`, ...) holding `service.ts` and `data.ts`, plus small helpers the domain needs (e.g. `incidents/cursor.ts`). Queries live only in `<domain>/data.ts`, which `core` does not export. A data function takes an executor (the pool or a transaction) first, and a `workspaceId` unless it is a user-level lookup. It has no actor, no permission checks and no Zod, and returns rows or `undefined`. A service may call another domain's data functions inside its transaction (e.g. `members/service.ts` clears commanders through `incidents/data.ts`). Services (`<domain>/service.ts`) own the actor, input validation, permission check, transaction and typed errors. Shared pieces sit at the top of `src/`: `actor.ts`, `errors.ts`, `validate.ts`, `db.ts`, `env.ts`, `auth.ts`, `email/`.
9. Better Auth handles identity only (users, sessions, logins). Workspaces, members and invitations are our tables, written only through `core` services.
10. A write that agents can call takes an optional `idempotency` argument and does all its work inside `once()` (`core/src/idempotency/service.ts`), using the transaction it is given and never `getDb()`, so the write and its key commit together.

## Stack (end state; parts arrive per §1a)

TypeScript strict, Node 26 (runs Next.js), Bun 1.4 (package manager, workspaces, script runner) + Turborepo, Biome for lint and format. Next.js 16 App Router + React 19 + Tailwind 4 + shadcn/ui. Drizzle ORM on Postgres 17 (pgvector image). Better Auth for humans, hashed bearer tokens for agents (over HTTP and stdio). MCP SDK v2 (`@modelcontextprotocol/server`, not the v1 `@modelcontextprotocol/sdk`) in `apps/mcp`, run on Bun. Hocuspocus 4 + Yjs in `apps/realtime`, run on Bun (the `Hocuspocus` class on `Bun.serve`; its own `Server` class is Node-only); `@hocuspocus/provider` in the browser. Redis + BullMQ (embedding jobs, step 5.3); Vercel AI SDK 7 via OpenRouter in `packages/ai` (embeddings from 5.3, chat models from 6.1).

## Layout

```
apps/web          Next.js app (UI, server actions, route handlers, auth). The incident page (U.5) has a header.tsx, a bar that sticks (incident-bar.tsx), parts that are tabs with an address (?tab=, lib/incident-tabs.ts), only ever hidden, never unmounted (panels.tsx: a new live list calls useTabRows for its count and its dot), and edit forms that someone else's save does not wipe (components/edit-form.tsx: use EditForm for every live row). It keeps one realtime connection (live-connection.tsx), live rows in TanStack Query through use-live-rows.ts (the timeline in live-timeline.tsx, step 4.5, with its search and filters in timeline-toolbar.tsx, U.6; solutions in live-solutions.tsx, 5.1; the incident itself as a list of one in live-incident.tsx, findings and action items, U.5), similar incidents and fixes to try in similar-incidents.tsx (5.5: fetched again on a "suggestions" hint), an outbox for timeline adds made offline (outbox.ts, 4.7) and events read from pasted text, reviewed one by one in a modal (extract-events.tsx, 6.2). Its long lists share use-pages.tsx: usePages (pages in the URL, over rows the browser holds; a row being edited is on every page) and useStaying (rows a filter must not hide); short ones use-more.tsx. Rows are added in a Modal. The Fixes tab has two sub-tabs (fixes.tsx): the solution, and similar incidents with fixes to try. The notes' formatting buttons are editor-toolbar.tsx (U.6: works on any SharedEditor). The postmortem (6.3) has its own page and connection: one shared-editor.tsx per section, marks eventRef and aiGenerated in postmortem-marks.ts (must accept any attributes: the Yjs binding deletes text it cannot build; editing a paragraph removes its AI label, 6.4); AI drafts (6.4) are asked for in draft-button.tsx, one section again or after a failure too (6.5), and section-states.ts reads from the document which sections are empty, being written or failed; agents' suggestions (6.5) are in suggestions.tsx, and suggestion-content.ts turns an accepted one into editor content (ADDS_AI_TEXT keeps its AI label); its page (U.7) has one toolbar for the section used last (postmortem-editor.tsx, section.tsx), event-tool.tsx to link an event, linked-event.tsx for the card, and outline.tsx, which says what each section needs (sectionNotes in section-states.ts); the other pages (U.8): solutions/ (solution-list.tsx: words at once, similar in meaning in a group of its own; incident-picker.tsx), members/, agents/ (create-token.tsx shows a token once); a list that fetches its own pages keeps its view in the URL with lib/use-url-view.ts and typed-search.tsx, one the browser holds whole with lib/use-address-state.ts; a form that adds something in a modal uses lib/use-add-form.ts; unit tests (Vitest, no database) in apps/web/test
apps/web/components  ui/ holds every shadcn/ui component (Base UI) except its sidebar, which workspace-sidebar.tsx replaces: use one from there before writing your own or a plain HTML control. We own the files. Restyled in our look so far: alert-dialog, badge, button, command (not its dialog), dialog, dropdown-menu, input, popover, select, sheet, sonner, table, tabs, tooltip; the others are as shadcn ships them (rings, shadows, dark: colours), so restyle one when it is first used. Never run `shadcn add` with --overwrite; field.tsx (Field: a name, help, and the error), card.tsx (Card, Nothing, NoMatch), copy-button.tsx (CopyButton: use it for every copy), select-field.tsx (SelectField: every dropdown in a form, never <select>); confirm.tsx (useConfirm, in place of window.confirm), modal.tsx (Modal: a form over the page, only hidden when closed, so nothing typed is lost), pager.tsx (page numbers and rows per page), sorting.tsx (SortHead, SortMenu), search-field.tsx, theme.tsx (light, dark or system, next-themes), logo.tsx (symbol and name, always the text colour; the same symbol is in app/icon.svg, favicon.ico and apple-icon.png), workspace-sidebar.tsx (the frame of every /w/ page: sidebar, or a drawer below 768px; search, account menu; collapses to icons, styled with the `rail:` variant from a `data-sidebar` attribute that lib/sidebar-script.ts sets before the first paint), keep-fresh.tsx (refreshes a page without a live connection once a minute; never on a page with a form), incident-look.tsx (draws a status and a severity; their names and colours, and those of event types and writers, are in lib/incident-config.ts), avatar.tsx, age.tsx, chip.tsx (filters that apply on the press), long-text.tsx (LongText: what someone wrote, cut to one or three lines with "Show more", opened by a search that matches inside), empty-state.tsx, skeleton.tsx (one per page shape, as Suspense fallbacks), problem.tsx and error-problem.tsx (not-found and error pages), auth-frame.tsx (the page around sign-in, sign-up, verify email, invite and /home: the logo's ring as background, the card as its square), action-form.tsx
apps/web/e2e      Playwright (step U.2), files named *.e2e.ts so Vitest skips them: the production build and a real realtime server on ports 3100 and 3104, seeded by seed.ts into incidex_test; the web server gets a made-up OpenRouter key and an address that leads nowhere, so tests answer /extract and /suggestions themselves
apps/web/actions  Server actions, one file per domain (workspaces.ts, members.ts, ...), named <coreService>Action
apps/realtime     Hocuspocus on Bun.serve (step 4.1): server.ts (sockets, origin check, save on stop), relay.ts (row events and suggestions hints from Redis to the incident's connections as stateless messages, resync after a Redis outage; steps 4.5, 5.5; a changed incident also has access to its postmortem checked again, 6.3), agents.ts (the agents active on each open incident, sent on connect and when the list changes; 4.6), authorization.ts (document token and role on connect, read-only viewers, access checked again every minute; step 4.2; cursor names and colours written by the server, step 4.3), persistence.ts (load and save through core, retries a failed save), draft-document.ts (an AI draft written into the live postmortem through a direct connection, 6.4; a section with text is replaced only when the new text is complete, 6.5), main.ts (entry, settings; also starts core's embeddings worker, 5.3, and postmortem worker, 6.4; both off without OPENROUTER_API_KEY). Runs on Bun; tests spawn the real process, without a key or with a local stand-in for OpenRouter (OPENROUTER_BASE_URL)
apps/mcp          MCP server for agents: server.ts (createServer), tools/ (one file per domain, always through tools/define.ts), resources.ts, prompts.ts, admit.ts (first steps of every call: caller, rate limit, arguments), result.ts (errors), rate-limit.ts (shared through Redis, per process while it is down); entries: http.ts (app.ts: token check, Express) and stdio.ts (nothing may write to stdout)
packages/ai       OpenRouter through the AI SDK (step 5.3): the embedder (embeddings.ts; errors say whether a retry can help) and maskSecrets (mask.ts), applied to all text sent. Chat requests (chat.ts, step 6.1) use CHAT_MODEL and wrap masked incident text in a user data block. Timeline extraction (extraction.ts, 6.2) returns events with line numbers and times as written. Postmortem sections (postmortem.ts, 6.4) are streamed, one call each, without reasoning where the model allows it (time to first text). The only code that reads OPENROUTER_API_KEY; tests never call the network
packages/jobs     BullMQ (step 5.3): queue definitions (queues.ts: payload schema, retries, debounce per row (5.5), one job per key at a time (6.4), the per-database prefix), producer.ts, worker.ts (startWorker: own connection, schedules, PermanentJobError → no retry, RequeueJob → back to the queue, bounded close). No business logic, no database, no environment: core passes the Redis URL and prefix. Tests on real Redis
packages/shared   Zod schemas and types shared by apps and the browser
packages/core     Service layer, one folder per domain (<domain>/service.ts rules, <domain>/data.ts queries); actor.ts, errors.ts, auth.ts (Better Auth), email/, redis.ts (the command connection: skip or fall back when Redis is down, never wait), events/ (publishes each committed row write to Redis, never failing the write; step 4.5), agent-presence/ and rate-limits/ (Redis, 4.6), embeddings/ (what an embedding job does, through @incidex/jobs: services queue a job after a save; startEmbeddingWorker, run by apps/realtime, embeds and sweeps; 5.3. Hybrid search, 5.4: query.ts embeds the search text, keywords alone when it cannot; data.ts fusedSearchQuery merges GIN and HNSW by reciprocal rank fusion; search.ts the cutoff and how each result matched), overview/ (U.4: the open incident that leads the page, what waits for a person, recent activity; reads across incidents), suggestions/ (5.5: similar incidents and fixes to try for the incident page, from its stored embedding; pending until the worker has embedded it, which then publishes a hint), extraction/ (6.2: pasted text to proposed timeline events, saves nothing; times.ts turns written times into instants), postmortem/ (6.4: requestPostmortemDraft queues a job; startPostmortemWorker, run by apps/realtime, writes every empty section; record.ts is what the model reads, draft-text.ts turns its stream and [[evt:n]] markers into pieces; read.ts gives the saved Yjs document as text, for postmortem://, 6.5), postmortem-suggestions/ (6.5: rows agents propose; a person's decision is a compare-and-set, and their browser adds the text); `@incidex/core/testing` for app tests (emptyTestDatabase also empties the test queue; pointAtTestDatabase blanks OPENROUTER_API_KEY; conceptEmbedder and setQueryEmbedderForTests for searches by meaning; setTimelineExtractorForTests for extraction)
packages/db       Drizzle schema, migrations, client, seed and test helpers (only packages/core may import it)
demo/quotes       Tiny project with a deliberate bug, for running agents against Incidex; not a workspace (demo/README.md)
docker/postgres   Init scripts for local Postgres (creates incidex_test)
docker-compose.yml  Local Postgres (pgvector image) and Redis, ports 5432 and 6379 on localhost only
docker-compose.prod.yml  Production stack (web on 127.0.0.1:3001, mcp on 127.0.0.1:3003, postgres, migrate); deploy.yml copies it to the VM. Caddy runs on the VM, not here. Run locally only with `-p <other name>`: its project name is the dev one's.
.env.production.example  Production settings for ~/incidex/.env on the VM
```

Server actions: every export of a `"use server"` file is a public HTTP endpoint, so those files export only actions. Each action re-checks the session (`requireUser` / `requireActorFromForm` from `lib/session.ts`), calls one `core` service, and returns an `ActionState`. After a save it calls `refresh()` (`next/cache`), also before a `redirect()`: visited pages are kept for 30 seconds (`staleTimes` in `next.config.ts`), and without it they would not show the change. The exceptions are actions whose own page is live (adding a timeline event, marking a fix as used, postmortem drafts and suggestions). Helpers go in `lib/`, never in `actions/`. Forms bound to an action wrap it in `reachable()` (`lib/reachable.ts`) where being offline is likely, so a lost connection shows a message instead of the error page. Route handlers under `app/api/` that change data check the session themselves, accept only JSON, and refuse an `Origin` other than the app's (server actions get this check from Next.js; route handlers do not): `readJsonPost` in `lib/json-post.ts` does all of it. A GET that a live page repeats goes through `liveGet` (`lib/live-get.ts`). Slow work goes in a route handler, because a page runs its server actions one at a time.

Look (step U.2, `docs/UIUX.md`): colours, radii and fonts come from the tokens in `apps/web/app/tokens.css`; never a raw palette class (`zinc-500`) and no `dark:` colours, because the tokens change with the theme. Fields have no focus ring: their 1px border darkens. Buttons and links show a thin outline for the keyboard only. No shadows on cards, fields or buttons. Links that look like buttons use `buttonVariants()`. A form that is rebuilt after saving wraps its action in `savedToast()`. Pages are a 768px column; one that needs the room puts `data-wide` on its root.

Images: `apps/web/Dockerfile` (web), `apps/mcp/Dockerfile` (mcp) and `packages/db/Dockerfile` (migrate); deploy guide in `learning/deploy/LEARN.md`. `BETTER_AUTH_URL` in production is the public `https://` URL, never the internal port. Internal packages are named `@incidex/<name>` and export TypeScript source directly (no build step); Next.js compiles them through `transpilePackages`.

## Commands

Run from the repository root:

```sh
docker compose up -d --wait   # local Postgres (databases incidex and incidex_test) and Redis
cp .env.example .env          # once
bun install
bun run dev      # all dev servers (Next.js on http://localhost:3000, MCP on http://127.0.0.1:3002/mcp, realtime on ws://127.0.0.1:3004)
bun run lint     # Biome check (lint + format check) on the whole repo
bun run format   # Biome: apply formatting and safe fixes
bun run typecheck # tsc --noEmit in every package
bun run build    # turbo build
bun run test     # turbo test, one package at a time (they share incidex_test): Vitest, migrated first, tables emptied per test file
bun run test:e2e # builds the web app, then the browser tests (Playwright); not at the same time as `bun run test` (same database). Once: cd apps/web && bunx playwright install chromium
bun run db:generate -- --name <what>  # write a migration from packages/db/src/schema.ts
bun run db:migrate   # apply migrations to the dev database (DATABASE_URL)
bun --env-file=.env packages/ai/scripts/check-chat.ts # live OpenRouter check with a synthetic log (6.1)
bun --env-file=.env packages/ai/scripts/check-extraction.ts # live timeline extraction on six fixed samples (6.2)
bun --env-file=.env packages/ai/scripts/check-postmortem.ts # live postmortem sections on a made-up incident: time to first text, links (6.4)
bun run db:seed      # demo workspace 'acme' with members, incidents, action items (safe to re-run)
bun run db:seed:large --keep you@example.com  # DELETES everything in the local database except the accounts named (--keep repeats), then fills workspace 'northwind' with a year of made-up data
bun run db:studio    # Drizzle Studio: browse and edit the dev database at https://local.drizzle.studio
bun --cwd apps/mcp src/stdio.ts  # MCP server over stdio; a client starts it, with INCIDEX_AGENT_TOKEN set
bun run agent:create-token --workspace acme --as ana@acme.test --agent "Claude Code" --scope read_write  # token on stdout, once
bun run agent:revoke-token --workspace acme --as ana@acme.test [--token <id>]  # without --token: lists them
docker compose down           # stop Postgres, keep data
docker compose down -v        # stop and DELETE data (re-runs docker/postgres/init on next start)
docker build -f apps/web/Dockerfile -t incidex-web .        # production web image (from the repo root)
docker build -f apps/mcp/Dockerfile -t incidex-mcp .        # production MCP image
docker build -f packages/db/Dockerfile -t incidex-migrate .  # one-off migration image
```

Add new commands here when a step introduces them.

Every migration must work with the release before it (expand/contract): a deploy migrates first and starts the new code second, and a failed deploy rolls the code back but not the schema. Add columns as nullable or with a default; drop or rename a column only in a later release, once no running code uses it.

After `db:generate`, read the SQL before migrating. Drizzle cannot write `ON DELETE SET NULL (column)`, so composite keys that clear one column are hand-edited in the migration (see `docs/06-data-model.md` §4).
