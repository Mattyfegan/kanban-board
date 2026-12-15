# Kanban Board — Plan

The build order for the Kanban Board app. Each milestone has a **done when**
condition that can be checked, not a description of intent.

Status legend: **done** · _in progress_ · pending

---

## M0 — Scaffold and tooling · **done**

Monorepo, toolchain, database, health endpoint.

- pnpm 12.23.0 + Turborepo 2.11.13, four workspace packages
  (`apps/web`, `packages/{db,ui,config,ai}`)
- Node 26.13.1 pinned in `.nvmrc` and `engines`
- Biome 2.6.8 for lint and format, nano-staged + simple-git-hooks for commits
- PostgreSQL 19 on port 5434 via Docker Compose, with a healthcheck
- Zod environment validation in `@kanban/config`, one `.env` at the repo root
- Prisma 7.10.1 with the `pg` driver adapter, first migration committed,
  idempotent seed
- `GET /api/health` reporting database reachability
- `GET /` rendering a placeholder that proves Server Component → Prisma →
  Postgres and the `@kanban/ui` primitives both work

**Done when:** `pnpm install && pnpm docker:up && pnpm db:migrate && pnpm db:seed && pnpm dev`
serves a working page, `/api/health` reports `ok`, and `pnpm lint`, `pnpm test`
and `pnpm build` all pass.

---

## M1 — Data model and seed · **done**

The full Kanban schema, plus realistic demo data.

- Models: `Project`, `Board`, `Column`, `Task`, `Label`, `TaskLabel`,
  `Activity`, `ProjectMember`, `BoardMember`, and the `User` model that
  already exists
- Enums: `Role` (OWNER / EDITOR / VIEWER), `Priority` (LOW / MEDIUM / HIGH /
  URGENT), `ActivityAction`
- Subtasks are tasks (`parentId` self-relation), not a separate table
- A task holds both `boardId` and `columnId`: the column is the foreign key,
  the board is denormalised so a board loads in one indexed query
- Column deletion never cascades to tasks — the delete action reassigns them
- Query helper layer in `packages/db/src/queries.js`, grouped by entity
- Seed: 2 projects, 3 boards, 15 columns, 61 tasks and 10 subtasks, 11
  labels, 8 project memberships, 2 board role overrides and 28 activity rows
- Indexes on `Task(columnId, position)`, `Task(boardId)`, `Task(assigneeId)`,
  `Task(dueDate)`, `Activity(boardId, createdAt)`

**Done when:** `pnpm db:migrate && pnpm db:seed` run twice leaves identical
row counts, and `pnpm db:studio` opens on a populated database.

---

## M2 — Projects and boards · **done**

- Project dashboard, project detail page, board switcher
- Board create / rename / describe / archive
- Column add, rename, recolour, reorder, delete (with mandatory
  reassignment target), WIP limit, "Done" column flag
- Dev user switcher — swaps the `kb_user_id` cookie so the permission matrix
  can be exercised by hand without a login
- Membership models wired to the UI: add a member, change a role, remove them

**Done when:** a project → board → custom column can be created from the UI,
deleting a column never loses a task, and the dev user switcher changes what
the UI offers.

Delivered:

- Dashboard, project page, board page, and a sidebar that switches between
  the projects and the boards of the project in view
- Board create, rename, describe, archive and restore; boards can also be
  reordered inside their project
- Columns: add, rename, recolour, reorder, set a work-in-progress limit,
  flag the "done" column, and delete with a mandatory reassignment target
- Dev user switcher that swaps the `kb_user_id` cookie
- Member management on the board: add someone, change their role, remove
  them, showing whether the role is inherited from the project or set as a
  board override
- Permission checks on every mutation, server-side, using the capability
  matrix in `@kanban/config`

---

## M3 — Tasks · **done**

- Task card: title, description, priority, due date, assignee, labels,
  subtask progress
- Task drawer (Radix Dialog) with inline title editing and every field
- Inline "add task" per column, plus a global create
- Subtasks: add, toggle complete, delete, progress shown on the parent card
- Soft delete (archive) with restore; hard delete for owners
- Due-date presentation: overdue, due today, due this week, no date

**Done when:** full task CRUD works from the board, the card shows "2/5" for
subtasks, and overdue and due-today styling are distinct.

Delivered:

- Task card with the labels, the priority, the due-date bucket, the subtask
  fraction and the assignee; the whole card is one button, so it is reachable
  with Tab and activates with Enter
- Task drawer built on the shared `Dialog` primitive, with the title edited in
  place and the priority, due date, assignee, labels and completion written as
  they change
- Inline "add a task" at the bottom of every column, plus a global "New task"
  dialog that asks for every field up front
- Subtasks: add, tick, delete, and the parent card shows the fraction
- Archive with restore from an "Archived tasks" dialog; a permanent delete that
  only an owner may perform, behind a two-step confirmation
- Due dates resolved on the server against one clock, in four buckets:
  overdue, due today, due this week, later
- Every task mutation writes its `Activity` row in the same transaction as the
  change, through `assertCan` in `apps/web/src/lib/permissions.js`
- A new `task:purge` capability keeps the irreversible delete with the owner
  while an editor keeps archive and restore

Notes:

- The drawer uses the repository's native `<dialog>` primitive rather than
  Radix. The primitive already provides focus trapping, the backdrop, Escape
  and the inert background, and the plan's intent - an accessible modal - is
  met without adding a dependency.
- The primitive's fixed `dialog-title` id was replaced with a generated one.
  With fifteen dialogs on a board, every dialog had been pointing its
  accessible name at whichever one came first in the document.

---

## M4 — Drag and drop · **done**

- dnd-kit: `DndContext` at board level, a `SortableContext` per column,
  `DragOverlay` for the floating card
- PointerSensor with an 8px activation constraint, plus KeyboardSensor with
  `sortableKeyboardCoordinates` — keyboard drag is a WCAG 2.2 requirement
- Optimistic local update during the drag, server-authoritative commit on
  drop, snapshot rollback and a toast when the server rejects the move
- The server computes the position from the target index; the client never
  sends a float
- Fractional float positions with renormalisation when the gap between two
  neighbours drops below `1e-6`
- Columns are reorderable with the same primitives

**Done when:** a card can be dragged within and across columns, the order
survives a refresh, the whole flow works from the keyboard, and a rejected
move rolls back with a visible explanation.

Delivered:

- A board-level `DndContext` with PointerSensor (8px activation, so a click
  still opens a card) and KeyboardSensor (Space starts and drops, arrows
  move, Escape cancels) — keyboard-operable dragging per WCAG 2.2 2.5.7
- A `SortableContext` per column for cards and one across the board for
  columns, plus a `DragOverlay` carrying the card being dragged
- Optimistic ordering while dragging: a card crossing columns rewrites the
  local list immediately, while same-column and column moves are left to the
  sorting strategy so the drawn gap and the data never disagree
- One server call on drop, carrying the target index only; `moveTask` in
  `@kanban/db` derives the fractional position from the neighbours the
  column actually holds and renormalises when a gap drops below `1e-6`
- A rejected move falls back to the server's order and shows the server's
  explanation in a toast, announced as an alert
- Columns reorder by the grip in their header with the same primitives,
  from the pointer and the keyboard alike

Notes:

- dnd-kit ranks droppables by geometry alone, so while a column is dragged
  the cards inside it are nearer than the next column: the drag settles on a
  card, the columns' strategy sees an id that is not one of its items, and
  nothing moves. Both the collision detection and the keyboard coordinate
  getter are wrapped to ignore cards while a column is active — the keyboard
  getter runs its own `closestCorners` internally, so wrapping only one of
  the two is not enough.
- `DndContext` is given a stable `id`. dnd-kit derives the id every card
  points at for its screen-reader instructions from a module-level counter,
  which counts differently on the server than in the browser, so every load
  shipped an `aria-describedby` pointing at an element that was not there.
- The drag-ending Space keyup must not activate the card it started on, so
  the sensor's key handlers `preventDefault`; Enter is deliberately not an
  activation key, so the drawer stays reachable while a card is focused.

---

## M5 — Filtering, sorting and search · **done**

- Filter bar: assignee (including "Me"), priority, due-date bucket, label,
  free-text search over the title
- Filters AND together; each shows the number of matching tasks
- Filter state mirrored to URL search params, so a filtered view is shareable
  and survives a reload
- Column sort modes: MANUAL, PRIORITY, DUE_DATE, CREATED — manual ordering is
  preserved and restored when switching back

**Done when:** filters combine correctly, the URL restores the view on reload,
and the counts update live.

Delivered:

- A filter bar above the board: assignee (with a "Me" entry), priority, due
  bucket, label, a debounced title search, and a sort selector
- Every option carries the number of tasks picking it would show, counted
  with the other filters still applied - the number answers "what would this
  give me" before the click, and updates as the other controls change
- The view lives in the URL: `?priority=URGENT&assignee=me&sort=PRIORITY` is
  a link someone can send, and a reload lands on the same board
- Four sort modes, applied per column on the server: MANUAL, PRIORITY,
  DUE_DATE (undated last), CREATED (newest first)
- Manual order is never written by a sort: positions stay where they are, so
  switching back to MANUAL restores the stored order exactly
- Drag and drop switches off while the board is filtered or sorted, with a
  line of text saying why
- A column header shows `3/10` while a filter is narrowing it, and the
  work-in-progress warning counts the whole column rather than the visible
  part of it

Notes:

- Filtering happens on the server, against the same single `now` the due
  buckets are resolved with. The counts beside the options are computed from
  the whole board, not from what is currently shown, so "Urgent (4)" means
  four tasks and not "four of the twelve you can see".
- A facet count ignores its own facet. The number beside "High" is what
  choosing High would show with the other filters still applied; counting it
  with its own facet already applied would just repeat the visible total.
- The URL is parsed one parameter at a time. A hand-edited
  `?priority=WHENEVER` drops that parameter and keeps the rest, because a
  URL is user input and the worst a bad value should do is filter nothing.
- "Me" is stored in the URL as the word, not as a user id, so a link
  filtered to someone's own work means the same thing to whoever opens it.
- Dragging is deliberately unavailable under a filter or a sort. A drop
  carries an index, and that index is only meaningful against the manual,
  unfiltered list - committing it from a filtered view would write a
  position that means something else. The board says so rather than
  silently mis-ordering the column.

---

## M6 — Activity history and permissions

- Every mutation writes an `Activity` row in the same transaction as the change
- `metadata` holds the diff (`fromColumnId`, `toColumnId`, `fromAssigneeId`, …)
- Timeline UI: actor, action, relative time, filter by actor and by action,
  paginated
- Permission module in `@kanban/config` with `assertCan(userId, boardId,
  capability)` called as the first line of every server action
- Member management UI, restricted to owners

**Done when:** every change appears in the timeline with the right actor, a
viewer's mutation is rejected by the server and not merely hidden in the UI,
and an editor cannot manage members.

---

## M7 — Live updates

- `pg_notify` on the `board_events` channel, emitted in the same transaction
  as the activity row
- A dedicated `pg` client holding a long-lived `LISTEN` connection — pooled
  connections cannot hold a listener
- SSE route at `/api/boards/[boardId]/events` with an in-process subscriber
  filtered by board id
- `EventSource` client that patches the local store on each event, with
  native reconnection and a refresh fallback

**Done when:** a second browser window sees a task move in about a second
without refreshing, and the client recovers when the stream drops.

---

## M8 — AI surface

- Provider contract in `@kanban/ai` with a `null` provider that reports no
  model is configured
- Server actions: suggest subtasks, categorise a task, draft a description —
  all Zod-validated and wired to real UI affordances
- Clean "not configured" states rather than errors
- A settings page showing the active provider and whether it is usable
- Activity rows recorded when an AI suggestion is accepted

**Done when:** the buttons exist, validate, and report that no provider is
configured — and adding a real provider later is one file plus an environment
change, with no edits outside `packages/ai`.

---

## M9 — Polish and accessibility

- Keyboard navigation across the whole board, visible focus rings
- ARIA roles and labels on the board, columns and cards
- Screen-reader announcements when a task moves
- Colour contrast audit against WCAG 2.2 AA
- Empty states, skeletons, error boundaries, toasts
- Rate limiting on mutations

**Done when:** there are no console errors, the board is usable at 1440px and
375px, and the basic WCAG 2.2 AA checks pass.

---

## M10 — Documentation, CI and portfolio packaging

- README with the feature list, a screen recording, the architecture diagram
  (mermaid), the ERD, five-step quick start, the notable engineering
  decisions and a "what I learned"
- `docs/` for the architecture and data model write-ups
- `CLAUDE.md`, `.cursor/rules/` and `.github/copilot-instructions.md`
- GitHub Actions: lint, test (with a PostgreSQL service container) and build
- Seed data that looks like a real product screenshot
- An honest statement of the two deliberate limitations: no authentication and
  no deployment

**Done when:** `pnpm lint`, `pnpm test` and `pnpm build` are green in CI, and a
stranger can clone the repository and get to a running board in five commands.

---

## Estimated effort

| Milestone | Days         |
| --------- | ------------ |
| M0        | 0.5 (done)   |
| M1        | 1 (done)     |
| M2        | 1–1.5 (done) |
| M3        | 2 (done)     |
| M4        | 1.5 (done)   |
| M5        | 1 (done)     |
| M6        | 1.5          |
| M7        | 1            |
| M8        | 1            |
| M9        | 1            |
| M10       | 0.5–1        |
| **Total** | **12–14**    |

M0–M5 is about seven days and yields a fully working board.

---

## Known constraints

- **Single instance.** The SSE listener lives in the app process. With no
  deployment target this is a non-issue, but it is why the notifier sits
  behind its own module — adding Redis pub/sub later is a one-file change.
- **Simulated identity.** The permission _enforcement_ is real and server-side;
  only the identity is a dev cookie.
- **Prisma 8 is not usable.** npm's `latest` tag points at `8.0.0-rc.35`. The
  CLI, client and driver adapter are all pinned to 7.10.1.
- **Prisma 7.10.1 warns on Node 26.** Its preinstall check lists Node 20.19+,
  22.12+ and 24.0+. The warning is cosmetic and the toolchain works, but it
  is the first thing to look at if Prisma misbehaves.
