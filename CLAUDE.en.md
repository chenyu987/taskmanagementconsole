# CLAUDE.md (English)

**English** · [中文](./CLAUDE.md)

> This is the full English version of [CLAUDE.md](./CLAUDE.md). Both are kept in sync in the same PR. If they ever disagree, the Chinese file wins.

This file records the project's philosophy, architecture, permission rules and key decisions. **Update it with every major change.**

## Philosophy

This is **TaskTree** (formerly LifeOS, renamed by LYC on 2026-12-04), LYC's long-term, self-maintained "life operating system": the task system for the EverHarvest team (a North American ski-ticket business), and also the home of LYC's life philosophy and private affairs.

- **Everything is a node**, with unlimited depth: life state / vision → area → project → task → subtask → bullet → sub-bullet…
- **Types are only labels**: vision / area / project / task / bullet / note can be changed at any time; a bullet can be promoted straight into a task.
- A new parent can be inserted above any node at any time.
- Each node has one primary parent, and can also link to other nodes with "also serves" (`serves`) links; dependencies use `depends_on` links.
- Progress rolls up automatically. The home page is the task table (like LYC's Notion Tasks, with several spaces' tasks in one table; LYC 2026-12-03); "To do today" is one of its views, and the Today page lives at `#/today`; the whole tree is the map view. The top nav (simplified by LYC 2026-12-04, `src/features/home/AppNav.tsx`) shows only Tasks, Today, Outline and Graphs (mind map / tree / dependency graph in one dropdown) on the left, with the current page in bold; on the right are Search (⌘K) and a "⋯" menu (activity, spaces & members, export JSON, language, sign out).
- **LYC sees everything, cxuq sees only the company** (LYC's hard requirement): when LYC opens the Today view, the task list or the board, private and EverHarvest tasks are **merged into one view**, just like his current Notion Tasks database (one table, each row tagged with its space, filterable by space), with no switching between spaces. When cxuq signs in, they only see the company (EverHarvest) tasks LYC allows. LYC decides who can see which spaces (implemented as workspace membership, see "Permission rules"; create and rename spaces, invite, remove and change roles on the "Spaces & members" page, `#/members`; the space filter at the top right of the task table also has "+ New space", which filters to the new space once created). **Current space (LYC 2026-12-03)**: Today, the task table, mind map, tree, outline, dependency graph and activity log share one space filter at the top right (`SpacePicker`): a dropdown where several spaces can be ticked (so many spaces still take one button); none ticked = all spaces. Ticking once applies on every page (stored on this device, `src/lib/currentSpace.ts`). With one space ticked, the diagrams and the outline start from that space's root; with several, those trees are drawn side by side (a ticked space mounted under another ticked space is not drawn twice).
- **Space ≠ area** (confirmed by LYC 2026-12-02): a space decides who can see things (the permission boundary; a task belongs to exactly one space); an area is just your own category label (multi-select, doesn't change who can see it). Create a new space only when another group of people needs to see something; use areas for your own categories. For deleting a space see "Deleting a space" below (2026-12-03: owners soft-delete a whole space, restorable).
- The core reason for building this project is fully customizable diagrams.
- Technology choices go for the long-term best; propose better options proactively.

## Architecture

| Layer | Choice |
| --- | --- |
| Backend | Convex (database, functions, realtime sync, full-text search, vector search) |
| Sign-in | Better Auth via the `@convex-dev/better-auth` component; email + password, no public sign-up (invite-only), 90-day rolling sessions; Google / GitHub later |
| Frontend | React + TypeScript + Vite, Tailwind v4, shadcn/ui only as low-level building blocks (re-themed per DESIGN.md) |
| Editor | The outline is a custom component (one node per line); long notes use BlockNote + `@convex-dev/prosemirror-sync` (phase 1) |
| Diagrams | React Flow + elkjs (phase 2); the gantt / timeline is a task-table layout hand-drawn with divs + SVG (2026-12-03) |
| AI | MCP server implemented as Convex HTTP actions (phase 4, `/mcp`, see "MCP server"), authenticated with API tokens (`apiTokens` table) |
| Deploy | Static frontend on Cloudflare Workers (`wrangler.jsonc`), backend on Convex cloud |
| i18n | Lingui (Chinese is the source language; English translations in `src/locales/en/messages.po`), see "Chinese and English" |

Layout:

```text
convex/
  schema.ts            data model (nodes / nodeLinks / workspaces / memberships / …)
  auth.ts, auth.config.ts, http.ts   Better Auth setup (email + password, sign-up gate, session length)
  invites.ts           sign-up gate: does the email have an unclaimed invite
  apiTokens.ts         internal: issue / revoke API tokens (used by MCP)
  mcp.ts               MCP server (HTTP action, `/mcp`): tools call the same public functions with the token
  search.ts            full-text search (⌘K): titles and long notes, per reader space
  lib/apiTokens.ts     token generation and SHA-256 hashing
  lib/email.ts         email normalization
  lib/access.ts        shared permission checks (the only entry point)
  lib/functions.ts     authedQuery / authedMutation (the only file allowed to import raw query/mutation)
  lib/status.ts        startedAt / completedAt rules
  lib/tree.ts          tree position, subtree ranges, mount rule
  lib/order.ts         sibling sort keys (fractional-indexing)
  lib/rollup.ts        progress rollup: recomputed up the ancestor chain, stops at the first unchanged level
  lib/activity.ts      writes the activity log (every entry point that changes nodes calls it; edits to the same node by the same person within 10 minutes merge into one entry)
  admin.ts             internal: bootstrap workspaces (run from the command line)
  notionImport.ts      internal: import from Notion Tasks / Projects (deduplicated by notionPageId, safe to re-run)
  spaceImport.ts       internal: import a tree as a new standalone space (data passed on the command line, never stored in code; refuses a duplicate space name)
  memberships.ts       claim invites
  prefs.ts             each user's own UI preferences (language)
  workspaces.ts        the space itself: create (the creator is the only owner; the root node goes last under "the top-level space where you are the only member") / rename (owners only; the root title follows when it matched the old name) / remove, restore, deleted (deleting a space: owners soft-delete the whole space, restorable)
  members.ts           member management: list / invite / remove / change role (owners only; enforces the mount rule and "at least one owner")
  nodes.ts             node reads and writes: get / listChildren / outline (whole tree) / create / update / move / remove / restore
  areas.ts             multi-select areas: options (area nodes in the reader's spaces) / set (keeps existing areas the reader cannot see)
  properties.ts        custom properties (task-table columns): list / create / update / duplicate / remove / restore / setValue (a property belongs to one space; values live in nodes.props)
  tasks.ts             multi-view table: list (merged task rows across spaces, with project / parent / children / level / dependencies / open dependency count) / people (assignable people) / projects / parentOptions (candidates for changing the parent)
  today.ts             Today view (home): overdue / to do today / done today / active projects / vision, merged across spaces
  links.ts             links: addDependency / addServes / remove (both ends must be accessible; rejects self-links; dependencies reject cycles of any length, CYCLE)
  viewer.ts            current user and their spaces
  exportData.ts        Export JSON: everything the current user can see (format in docs/export-format.md)
  activity.ts          reads the activity log: recent (yesterday to today / last 7 days, #/activity) / forNode (history in the task detail panel)
  comments.ts          comments: list / add / remove (follow node permissions; only the author can delete)
  notes.ts             long notes (prosemirror-sync collaborative editing, document id = node id): checkRead / checkWrite go through lib/access; snapshots write noteText + an activity entry
  graph.ts             diagram coordinates (nodeLayouts): layouts (read per reader workspace + diagram) / saveLayouts / clearLayouts (assertNode on every node) / links (dependency and "also serves" links whose both ends the reader can see) / style, saveStyle (your own diagram style, stored in viewPrefs with view = "graphStyle")
  savedViews.ts        personal task-table settings: named views get / save, column widths widths / saveWidths, per-view column settings layouts / saveLayouts, renamed built-in columns names / saveNames, level names levelNames / saveLevelNames (per space) (stored in viewPrefs with view = "tasks"; each person reads and writes only their own)
tests/                 Vitest + convex-test; fixtures.ts creates the lyc / cxuq identities
src/                   frontend (features/ per feature; lib/useHashRoute.ts is a minimal hash router, e.g. #/members, #/tasks; lib/i18n.ts switches language; features/tasks/ is the table and board, with model.ts holding the pure filter / sort / group functions; features/graph/ is the diagrams, with mindmap.ts holding expand / side split / drop rules and the ELK auto layout, and style.ts the diagram style settings)
  locales/{zh-CN,en}/messages.po   UI translation catalogs (generated by `npm run i18n:extract`)
docs/decisions/        ADRs
```

Data model notes:

- `nodes.ancestorIds` is the ancestor chain from root to parent; `nodes.path` is the string `"rootId/…/ownId/"`, used with the `by_workspace_path` index for subtree prefix-range queries (Convex indexes can't query "array contains").
- Diagram coordinates live in `nodeLayouts` (one set per diagram), not on nodes.
- Deletion is soft (`deletedAt`); nodes in the trash don't exist for any read API.
- `rollup` is a cached progress summary, updated by the server along the ancestor chain when a status changes.
- Outline editing rules (`convex/nodes.ts`):
  - Moving a subtree rewrites `ancestorIds` / `path` / `depth` for all of it (including descendants in the trash).
  - **Moves only within one workspace** (`CROSS_WORKSPACE`): a private node can't be put under EverHarvest, or cxuq would see it. A future "hand private content over to the team" feature will be its own explicit action; `move` will not be loosened.
  - A workspace root can't be moved or deleted (`ROOT_LOCKED`); mounting is handled separately later. A subtree with another workspace mounted under it can't be deleted (`CONTAINS_WORKSPACE`).
  - Delete = the whole subtree gets the same `deletedAt`; restore brings back that same batch by timestamp (the frontend offers "Undo" after deleting).
  - Deleting a node that has children (Delete in the outline's "…" menu) first asks what to do with them: "Move them up a level" = `nodes.remove({ children: "lift" })`, which moves the direct children (with their subtrees) into the deleted node's place in their original order and deletes only that node; "Delete them too" = the default whole-subtree delete. Undoing a lift restores the node and moves the children back. The ⇧⌘⌫ shortcut still deletes the whole subtree without asking.
- Statuses are backlog / pending / in_progress / blocked / done / cancelled; nodes have `priority` (p0–p2), `estimatedHours`, `actualHours`.
- **Activity log**: create, field edits, parent changes, delete, restore, adding / removing dependencies and comments are all written to `activityLog` by `lib/activity.ts`; any new entry point that changes nodes must call it too. Entries store only the ids of other nodes, and titles are resolved with the reader's permissions at read time; when the other end of a dependency is hidden from the reader, the whole entry is hidden (cxuq never sees "an EverHarvest task depends on some private task"). UI: "Activity" on the home page (`#/activity`); hovering a row in the task table shows "Open details", with comments and that task's history.
- `startedAt` / `completedAt` are written only by `applyStatusChange` in `lib/status.ts`: becoming in_progress sets startedAt (keeping the first value), becoming done sets completedAt, leaving done clears completedAt.

## Multi-view table (LYC's requirement, 2026-11-25)

LYC currently manages projects with Notion's Tasks + Projects databases, and this system needs the same "multi-dimensional table". The scope below was set against his Notion (read-only):

- **One dataset, many views**: table, board and timeline are different views of the same nodes (`nodes`), not separate tables. View settings (visible columns, column widths, filters, sorts, grouping) are saved per user in `viewPrefs`, and there can be several named views.
- **Columns** (all node fields): title, status, assignee, area (Notion's Area: the nearest ancestor with type=area; the EverHarvest root is an area; space is now the filter above the table), priority P0/P1/P2, start, due, completed date, estimated hours, actual hours, project (nearest ancestor with type=project), depends on / blocking (`depends_on` links), open dependencies (0 = ready to start), notes.
- **Statuses**: Backlog / Pending / In Progress / Blocked / Done (plus cancelled). Tasks (type = task) with no status are listed too, with an empty status cell (LYC 2026-12-03: he sets statuses himself, the system never fills them in); new tasks ("+ New", "+ Add subtask") start without a status too, unless the view's filter or the status group they are added to requires one; projects / areas etc. without a status stay out of the table. Date columns show "X days ago / today / in X days" within 5 days, otherwise the date.
- **Filters**: AND / OR, nested one level; **sorts**: multiple columns, including a custom status order (In Progress → Blocked → Pending → Done → Backlog); **grouping**: by any single-select column (assignee, status, space, priority, project); the board supports group + subgroup (e.g. columns per person, rows per status).
- **Notion views to reproduce**: default table (grouped by assignee), per-person board, timeline (start → due), AI to-do, done, dependencies, to-log-in-calendar.
- **Permissions unchanged**: the table is just another rendering of the merged view; data is still fetched per space the reader belongs to (permission rule 7). cxuq opening the same view gets only EverHarvest rows.
- **Phasing**: table + board + saved views are in phase 1 (with the Today view, this is the main daily task UI, and the phase 5 Notion import lands here); the timeline view ships with the gantt in phase 3.
- **Timeline / gantt (LYC 2026-12-03; planned for phase 3, a first version came early)**: the task table's third layout (table / board / timeline), using the same rows, filters, sort, grouping, space filter and details drawer as the table; the "Timeline" preset = unfinished tasks ordered by start date, and a named view's "Layout" can be set to timeline too. One bar per task: start → due (only one date = one day; neither = unscheduled). Drag the bar to move its dates, drag either end to change start / due, click the bar to open details; clicking an unscheduled task's row on the timeline schedules it on that day. Dependencies are arrows (do-first → do-next), drawn red when the follow-up starts before its prerequisite ends. Zoom: day / week / month (remembered on this device), "Today", weekends shaded in day zoom, a vertical line for today. Code: `src/features/tasks/Timeline.tsx` (drawing) and `timelineDates.ts` (date math, new dates after a drag, range; pure functions, `tests/timeline.test.ts`). **No visx**: bars and cells are plain divs (simple dragging and accessibility), the links are one SVG layer, and every color is a design token; visx can come in later for more complex charts.
- **Progress (2026-11-25)**: first version of table + board is in (`#/tasks`): five preset views (all tasks grouped by assignee, board by person, AI to-do, done, dependencies), space filter, inline cell editing, adding / removing dependencies, and dragging cards on the board to change assignee and status. Assigning to AI uses the fixed value `assigneeId = "ai"`; a task can only be assigned to joined members of its space (`INVALID_ASSIGNEE`). **Column widths (2026-12-02)**: drag the right edge of a header to resize, double-click to reset, or focus it and use the left / right arrow keys (16px a step); saved per person on release (`savedViews.saveWidths`, 40–1200px), one set of widths shared by all table views. **Header menu (LYC 2026-12-02, modeled on Notion)**: click a column name for a menu: filter (in a preset view this creates a named view carrying the preset's conditions), sort ascending / descending (moved to the front of the sort; empty values always last), group by this column / ungroup, calculate (count, filled, empty, % filled; number columns also sum, average, min, max, shown at the bottom of each group), freeze up to this column (stays on the left when scrolling sideways; skipped while the frozen part would be wider than 70% of the table, and any column's menu can unfreeze), and hide (the toolbar's "N hidden" brings columns back). These are saved per view (`savedViews.layouts`, keyed by preset id or `saved:<id>`, validated by `normalizeLayouts` in `src/features/tasks/layout.ts`); sort / grouping changes to a preset view are stored there too, with "Reset sort and grouping" in the toolbar. Insert column, change type and delete property: see "Custom properties" below.
- **"All tasks" matches Notion's Default view (LYC 2026-12-01)**: column order = title, assignee, status, area, est, actual, depends on, start, completed, due, priority, project, then parent / children / level / notes; grouped by assignee (collapsible; which groups are collapsed is remembered per view + grouping on this device, LYC 2026-12-04), sorted only by status (In Progress → Blocked → Pending → Done → Backlog), and within a status by manual order (`sortKey`, generated in Notion's view order on import); assignee / status / area show as neutral tags, headers have small type icons; dates more than 5 days away show as "Nov 21". Assignees show the member's display name (`memberships.displayName`, e.g. LYC, cxuq).
- **Notion import (LYC 2026-12-01)**: `importTasks` in `convex/notionImport.ts` (internal; run from the command line or the Convex MCP). The 81 Notion Tasks are imported into the production deployment (and earlier into the retired dev deployment), row-for-row in the same order as Notion's Default view. Mapping: Area = EverHarvest → EverHarvest space; 个人 / 求职 / Side Project → areas of the same name under 人生 in the private space; empty Area → private (cxuq can't see it; LYC can move it later). Projects become project nodes (the Business EverHarvest project goes to EverHarvest, the rest to private). Depends On → `depends_on` links.
  - **Goals and page bodies (2026-12-02)**: `importGoals` turns the Goals database into `type = "goal"` nodes (goals, shown in the display font in the outline), placed first under the space root (or under the area of the same name under 人生); Planned gets no status (like projects, so they stay out of the task table), In Progress / Achieved → in_progress / done. `importNotes` writes page bodies as long notes: the body is read as Markdown through the Notion MCP and converted locally to BlockNote JSON with `@blocknote/server-util` (not a project dependency) before being passed in; nodes that already have a note are not overwritten, so it can be re-run. Project Description and goal Metric are imported as note bodies too. Logged was not imported then (the `logged` field arrived 2026-12-03 and can be backfilled later if needed).
  - **Incremental sync (LYC 2026-12-04)**: to sync from Notion again, use `syncTasks`, not a re-run of `importTasks` (which re-sorts everything to Notion's order and moves moved tasks back). Read Tasks with the Notion MCP, read prod with `npx convex data --prod nodes`, compare field by field per `notionPageId`, and pass only the fields that changed in Notion (title, status, start, due, completed date, logged) plus new tasks; tasks deleted in TaskTree stay deleted. Assignees must be current members of the space (on 2026-12-04 cxuq was not a member of EverHarvest, so new tasks were left unassigned).
- **Multiple areas (LYC 2026-12-02)**: the area column is editable and a task can have several areas, like a Notion multi-select: open it to search, check / uncheck, remove with the × on a tag, or type a new name and press Enter to create it (under the root of the task's space, type = area). Stored in `nodes.areaIds` (`convex/areas.ts` options / set); tasks never edited still derive their area from the tree (nearest area ancestor, which is how imported data looks), and once set the stored list wins regardless of tree position. Readers only see areas in their own spaces; when cxuq edits an EverHarvest task's areas, private areas LYC added are kept. Adding / removing an area is logged (`area_add` / `area_remove`, storing only the area id, resolved per reader). In filters, area "is / is not" means contains / does not contain.
- **Assigning to members who haven't signed up**: `assigneeId = "invite:<email>"`, only for people invited to that space; when they claim the invite (`claimInvitesForUser`) it is replaced with their real user id.
- **Tree columns (LYC 2026-12-01)**: the table now has Parent (the direct parent; click to pick a new parent in the same space = `nodes.move`, which moves the whole subtree), Children (direct children; since 2026-12-03 "also serves" links count too: items pointing at the task follow the parent in a lighter color, items it points at appear in Children with a dashed outline, and an end the reader cannot see is left out) and Level (which level of the tree the reader can see, space root = 0). Level is computed from the tree, not typed in, so it can never disagree with the node's real position; it uses the depth after `redactNode`, so cxuq's EverHarvest levels count from the EverHarvest root and don't leak how many private levels sit above it. **Level names (LYC 2026-12-02)**: the Level column shows "number + that level's name" (e.g. "3 Task"). Click it to name each level; drag a name by the handle on its left (or ⌥↑ / ⌥↓) to move it to another level, with the names in between shifting over. Names are per person and **per space** (`savedViews.levelNames` returns "space id → level → name", levels 0–50, names up to 30 characters; editing changes the task's own space): the same task sits at a different level for different readers (cxuq counts from the EverHarvest root), and levels in different spaces mean different things (naming level 1 in one space must not rename level 1 in another).
- **Today view (2026-12-01; since 2026-12-03 at `#/today`, with the task table as the home page and a "To do today" view in the table using the same rules, `isTodayTask` in `model.ts`)**: the real Today view (`convex/today.ts` + `src/features/today/`), merged across spaces with a space filter, same as the task table. Rules: "mine" = assigned to me or unassigned; **overdue** = due before today and not done; **to do today** = due today, or started and not yet past due, or in progress, plus tasks completed today (checked, at the end of the list); **active projects** = type=project, not done, either in progress or with some subtasks done; **vision** = the first non-root node with type=vision. "Today" is the browser's local date: the client passes `today` and the local-midnight timestamp. Added the `by_workspace_type` index for this.
- **Long notes (2026-12-02)**: the top of the task detail drawer is "Note", a BlockNote editor (`/` inserts headings, lists, to-dos, quotes, code blocks; selecting text shows a formatting toolbar); simultaneous edits from several devices are merged by `@convex-dev/prosemirror-sync`. Server side, `convex/notes.ts`: the component-generated getSnapshot / submitSnapshot / latestVersion / getSteps / submitSteps don't go through authedQuery, so per permission rule 8 checkRead / checkWrite call `assertNode` (not a node id, no access, or in the trash → NOT_FOUND). When a snapshot is submitted about a second after editing stops, the plain text goes into `nodes.noteText` (for future full-text search, export, and the note icon `hasNote` in the table), and an activity entry "edited the note" is logged (merged for the same person within 10 minutes). Tasks without a note show "Write a note…", and the document is created only on click. The export's `noteDoc` holds the full content. The editor loads on demand (about 370KB gzip), and the emoji picker's per-language data stays out of the PWA precache. All colors map to design tokens (`src/features/notes/notes.css`). **In the outline**: rows with a note show a note icon at the end, the "…" menu starts with "Open note / Write a note", and the shortcut is ⇧Enter (like Workflowy); it opens a note drawer on the right (`NoteDrawer`). `nodes.outline` returns only `hasNote`, never the note text. **Offline editing** (`src/lib/noteCache.ts`): notes opened online keep a copy on the device; offline, the task table can open a note and keep writing, and changes are saved as a draft along with the content before going offline (base). Back online, opening that note merges: if the server copy is unchanged, it is replaced by the draft; if someone else changed it, the draft is appended at the end (after a line "Written offline · time"), so nothing from either side is lost. A note first written offline gets its document created automatically once online. Signing out clears these copies together with the offline snapshot.
- **Named views (2026-12-01)**: after the task table's preset views come your own saved views. "+" creates one, and "Edit view" opens a right-side editor: name, table / board, filter (all of / any of, with one level of nested condition groups; fields are status, assignee, space, area, priority, project, title, start, due, open dependencies), multi-column sort (ascending / descending) and grouping. Clicking the selected view tab again (or right-clicking it) opens a menu: rename, edit view, duplicate view, delete view (undoable for a few seconds). Changes apply and save immediately (`convex/savedViews.ts`, stored in `viewPrefs` with `view = "tasks"`; each person sees only their own). The pure filter and sort functions are in `src/features/tasks/views.ts`, and settings read back go through `normalizeViews` first. New tasks created inside a named view get the view's "all of" "assignee / status / priority is X" values.
- **Custom properties (LYC 2026-12-02, like Notion properties)**: every column is a typed property. Types: text, number, select, multi-select, status (options in three groups: not started / in progress / done), person, date, checkbox, URL. In the header menu: rename at the top; edit options (select / multi-select / status, status by group), change type, insert left / right (with several spaces and no space filter, first pick which space it belongs to), duplicate property (values copied too), delete property (soft delete, undo for a few seconds); filter / sort / group / calculate work like built-in columns (also selectable in the named-view editor).
  - Backend `convex/properties.ts`, table `properties` (`workspaceId`, `name`, `type`, `options`, `sortKey`, `deletedAt`); values in `nodes.props[propertyId]`; `setValue` checks the value against the type (`INVALID_VALUE`), a person must be a joined member of the space or AI, and a property can only be set on tasks in its own space (`CROSS_WORKSPACE`). At most 50 properties per space.
  - **Permissions**: a property belongs to one space and only that space's members see its name and values (`properties.list` reads per space). cxuq cannot see private-space properties, and EverHarvest tasks cannot hold private properties; in "all spaces", the cell is empty and not clickable for tasks of another space. Value changes are logged (`prop_set`, storing the property id, name resolved per reader; one person's edits to the same property within 10 minutes merge).
  - Built-in columns (title, status, assignee…) have fixed types and cannot change type or be deleted; their names can be changed, for yourself only (`savedViews.names`). The built-in status picker is grouped too: not started (backlog, pending) / in progress (in progress, blocked) / done (done, cancelled).
  - **Column order, delete, undo (LYC 2026-12-02)**: drag a header's name to reorder columns (the title column stays leftmost), saved per view as `order` in `layouts`. Built-in properties can be deleted too: the data stays on the task fields, the column just disappears from every view (stored in the hidden list under the `"*"` key of `layouts`), and the toolbar's hidden-columns menu brings it back. Every header action (hide, sort, group, calculate, freeze, reorder, rename, change type, edit options, insert, duplicate, delete, plus deleting a view) can be undone: a toast with "Undo" appears afterwards, the toolbar has an undo button, and ⌘Z / Ctrl+Z works outside text fields; up to 30 steps, stored on this device (`src/lib/undoHistory.ts`, per person, valid for 24 hours) so undo still works after a refresh; cleared together with the offline snapshot on sign-out.
  - When grouped by a custom property, "+ New" under a group creates the task in that property's space and fills in the group's value; a named view's "all match" custom-property "is" conditions are applied too.
  - At the right end of the header (like Notion): "+" adds a property (pick a space, then a type; it goes after the last column), and "⋯" lists every property in the view with an eye to hide or show it.
  - Popovers in the table (header menu, cell pickers, etc.) render on top of the page (portal + fixed position), so the table's horizontal scroll area never clips them, and they open upward when there's no room below. While a side drawer (task details, note, view editor) is open, clicking outside it only closes the drawer and doesn't reach the table / outline underneath. The drawer's left edge works like Notion's side peek (LYC 2026-12-04, `src/components/ResizableDrawer.tsx`): drag to resize (each drawer's width is stored on this device), click the edge or press ⌘\ to close. While a menu is open (like Notion), clicking outside only closes it and doesn't also open the neighbouring cell; clicking the cell that opened it again closes it too. Menus detect outside clicks with a capture-phase `pointerdown` (the diagram canvas, React Flow, swallows mousedown).
  - **Several parents / children (LYC 2026-12-03)**: a node has exactly one **main parent** (which decides its outline position, level, progress rollup and space), plus any number of extra parents / children, all of them also-serves links (`nodeLinks` kind = serves, from = parent, to = child). **One link is visible from both ends**: when A adds B as a child, A automatically appears among B's parents, so nothing has to be linked twice, and deleting the link removes it from both ends. The table's "Parent" / "Children" cells and the details drawer open `LinkPicker`: it lists the current ones (the main parent / children marked "Main" / "Child"; also-serves ones can be removed with ×), and searching nodes in the same space adds one with a click; only "Move here" changes the main parent (`nodes.move`). The main parent can also be removed with × (LYC 2026-12-04): if there are also-serves parents, the first one is promoted to main parent (move there, then delete that link); otherwise the task moves up one level to its parent's parent; there is no × when the main parent is the space root. A parent can't be one of the node's descendants, a child can't be one of its ancestors. `alsoParents` / `alsoChildren` in `tasks.list` carry `linkId`. The activity log describes serves links as "also put B under A" (`activity` returns `linkKind`) instead of wrongly saying "depends on".
  - **How subtasks show (LYC 2026-12-03, like Notion's Sub-items)**: the toolbar's "Subtasks" is set per view: flat (default; subtasks are listed like any other task) / nested (a task whose parent is also in the same group is tucked under it, with an expand arrow and a subtask count before the title; which ones are expanded is remembered on this device) / parents only (tasks whose parent is also a task are not listed). Stored as `subItems` in `layouts`; pure functions `nestRows` / `isSubItem` in `model.ts`. Only the primary parent counts, not also-serves links.
  - **Preset views can be deleted too (LYC 2026-12-03)**: clicking the selected preset view again opens a menu: duplicate view (becomes a named view carrying the preset's filters, sort, grouping and column settings) and delete view. Deleting = no longer shown for you (stored in `removedPresets` under the `"*"` key of `layouts`), undoable, and the "+" menu can bring it back; at least one view always remains.
  - **Properties in task details (LYC 2026-12-03, like opening a Notion page)**: the drawer's title is editable, and below it every property of the task is listed (regardless of which columns the view hides; built-ins removed with "Delete property" are left out; custom properties only from the task's space), each with the same editor as the table (`useTaskCells` / `TaskProperties` in `TasksView.tsx`). "Parent" can be changed; "Children" lists every child and the also-serves ones, a click opens that item, and the last slot adds a subtask directly (`parentId` on `actions.create`).
  - Frontend: the column id is `p:<propertyId>` (`src/features/tasks/properties.ts`); a view's column order is stored as `order` in `layouts`. Changing type leaves values alone: select ↔ multi-select ↔ status still read the value, others show empty until changed back.
## Trees and diagrams (phase 2, started 2026-12-02)

Plan: mind map, tree view, dependency graph (React Flow `@xyflow/react` + ELK `elkjs`); dragging, connecting and editing write back to the database; "also serves" links are visible; styles are customizable and saved; progress rolls up. Three steps in one PR: (1) mind map, (2) dependency graph, (3) tree view + style settings (all done).

- **Mind map** (`#/map`, one branch only: `#/map/<nodeId>`; "思维导图" on the home page): same data as the outline (`nodes.outline`); collapsing is the node's `collapsed`, shared with the outline. Like XMind: the root sits in the middle, the first half of the first level goes right and the rest left. Each node shows status and progress (`rollup`, a number plus a thin bar along the bottom edge).
  - Keyboard: Tab adds a child, Enter adds a sibling (an input appears first and the node is created on confirm, so typing is never lost while waiting for the server), double-click / Space / F2 renames, Delete removes (the whole branch goes to the trash, undoable), arrow keys move between nodes, ⌘. collapses.
  - Dragging moves the whole branch. Dropping its center onto another node moves it under that node (`nodes.move`, last position, undoable; a drop across spaces snaps back with a message); dropping on empty space remembers the position (`graph.saveLayouts`, view = "mindmap"). Manual positions win over auto layout, and descendants that were never dragged shift with their ancestor; "Auto layout" clears those positions (undoable).
  - Coordinates belong to the node, so members of the same space see the same map. `nodeLayouts` gained `workspaceId` and a `by_workspace_view` index (read one diagram's coordinates per space, rule 7).
  - Auto layout: ELK (layered, left to right, in outline order) runs in a Web Worker (`src/features/graph/elk.ts`). Each side is laid out separately and the left side is mirrored. Node widths come from measuring titles on a canvas, re-measured once fonts load. The diagram page is lazy-loaded; the ELK worker (about 1.5MB) is left out of the PWA precache and cached the first time a diagram opens.
  - React Flow uses only `base.css`; colors are mapped to design tokens in `src/features/graph/graph.css`. Note that in v13 a numeric `fitView` padding is in pixels.
  - Preview page: `/?preview=map` locally (in-memory data, same tree as the outline preview).
  - "Also serves" links are drawn on the mind map as dashed arrows (only when both ends are expanded on the map).

- **Dependency graph** (`#/deps`, "Dependencies" on the home page; preview `/?preview=deps`): shows tasks that have links plus tasks pulled in with "Add task…" (manually added ones are kept in this device's localStorage, per user), laid out left to right (ELK layered).
  - Solid arrow = dependency, from the task that comes first to the one that waits (in the data: the later task depends_on the earlier one); dashed = "also serves", which a checkbox can hide. "Waiting on N" on a task = prerequisites not done yet.
  - Drag from a task's right dot to another task to link them; the toolbar switches whether new lines are dependencies or "also serves". Click a line and press Delete (or "Delete this line") to remove it, with undo; both ends stay on the graph.
  - **Cycles of any length are rejected** (`links.addDependency` does a breadth-first walk along depends_on on the server, `CYCLE`). The walk includes links the reader can't see (otherwise cxuq could close a loop through private tasks); the cost is that when cxuq is refused they can tell "a chain they can't see exists", but not which tasks are in it. "Also serves" may form loops and is not checked.
  - Filter by space; dragged node positions are saved (`graph.saveLayouts`, view = "deps"), and "Auto layout" clears them.
  - `graph.links` reads per reader workspace and omits links whose other end is invisible or in the trash (`personalIsolation` has the cxuq case).

- **Tree view** (`#/tree`, one branch at `#/tree/<node id>`; "Tree" on the home page; preview `/?preview=tree`): the same component as the mind map (`MindMapView` with `mode = "tree"`), with the root at the top and children laid out downward. The tree does not use ELK but its own layout (`treeLayout` in `mindmap.ts`, LYC 2026-12-03, symmetric like his hand-drawn layered diagram): each node sits centered over its children, every row has one height, and lines meet on one horizontal bar; when several siblings converge on one node, they sit side by side as a block with that node centered over it. Editing, dragging, collapsing and shortcuts are the same; arrow keys: up = parent, down = first child, left/right = siblings. Manual positions are stored separately (view = "tree").
  - **Bottom-up (LYC 2026-12-02)**: "Direction" in the style menu can be "root at bottom, grows up" (`treeDir = "up"`, like his hand-drawn layered diagram): laid out top-down, then mirrored vertically. Manual positions are still stored top-down and mirrored for display, so switching direction doesn't scramble them; arrow keys flip too.
  - **Level names**: each level's name is shown on the left of its row (the same `savedViews.levelNames` as the task table's Level column, using the names of the space the row's nodes belong to; the level number counts from the top of the whole tree, also when viewing one branch). "Fit to window" includes the labels.
  - In the tree view, "also serves" dashed lines between different levels connect top/bottom; when the source is on the same level as the target's parent (several items converging on one node), the line is drawn like a parent–child line, solid and without an arrow (LYC 2026-12-03). In the tree, long titles wrap into blocks (at most about 8 CJK characters per line, lines of similar length, at most 4 lines; `balancedWrap` / `wrapLines` in `mindmap.ts` compute the size with the browser's line-break rules), with more room between levels, so the diagram is not too wide (LYC 2026-12-03). A node several items point to is centered over those items and its parent, moving its whole branch with it, unless that would overlap something (`centerOnServes` in `mindmap.ts`).
  - Previews `/?preview=layers` (tree), `/?preview=layersmap`, `/?preview=layerstasks` (task table) and `/?preview=layersoutline` (outline): a generic layered example (`src/features/design-preview/layersSeed.ts`). **The repository is public: preview data is fake only, never anyone's real content.**
  - **"人生系统" (life system) space (LYC 2026-12-02)**: LYC's hand-drawn layered (bottom-up) diagram, imported into production with `spaceImport:importSpace` as his own standalone space (not mounted under "人生", root = level 0), with that space's level names. The content lives only in the database, not in the repository. The statuses / priorities filled in during the import were cleared with `spaceImport:clearStatuses` (2026-12-03).

- **Style settings** ("Style" in all three diagram toolbars): color by (none / status / type / space / assignee), shape (rounded / pill / text only), lines (curved / elbow / straight), plus direction for the tree view (root on top / root at bottom). One set per person, shared by the three diagrams, applied immediately (`graph.style` / `graph.saveStyle`, stored in `viewPrefs` with view = "graphStyle"; settings only, no node content; `personalIsolation` checks that cxuq can't read LYC's style). No color by default; status uses the existing status colors, type / space / assignee use the diagram-only mark colors `mark-1…6` (see DESIGN.en.md; assignees get colors in id order, so the same person has the same color across diagrams, and unassigned nodes stay uncolored).

- **Data model**: status `blocked` and node fields `priority`, `actualHours` are in (outline PR). "Logged" (`logged`) was added 2026-12-03 (see "Search, offline field edits, deleting spaces, calendar").

## Search, offline field edits, deleting spaces, calendar (2026-12-03)

- **Full-text search (⌘K)**: on any page ⌘K / Ctrl+K (or "Search" in the nav) opens a search box over titles and long-note text (`convex/search.ts`, using the `search_title` / `search_note` indexes, searching each of the reader's spaces separately and merging, permission rule 7; results go through `redactNode` and breadcrumbs use only visible ancestors; trashed nodes are skipped; title hits rank first, note hits carry a short snippet). ↑↓ to select, Enter to open: tasks open their detail in the task table, other nodes (projects, bullets…) zoom to them in the outline (`src/lib/openNode.ts`). MCP has a `search` tool too.
- **Offline task field edits** (`src/lib/offlineEdits.ts`): offline, the task table in the offline page can edit fields (title, status, assignee, priority, dates, hours, notes, logged); edits go into a queue on the device, with each field's value before the edit (base). Back online, `OfflineSync` (`src/features/offline/OfflineSync.tsx`, runs once after sign-in) reads each task's current server values: untouched fields are written (through `nodes.update`, so permissions and the activity log work as usual); fields that already match are skipped; fields someone else changed while offline keep the server value, and a toast says how many weren't overwritten. Creating, moving, linking and deleting still need a connection. The queue is per account and cleared on sign-out.
- **Deleting a space** (`workspaces.remove / restore / deleted`, bottom of the "Spaces & members" page): owners only. Soft delete: the space and every node in it get the same `deletedAt`; `lib/access.ts` skips deleted spaces when building the Viewer, so every member's read APIs stop seeing it; memberships are kept. A space with a non-deleted space nested under it can't be deleted (`CONTAINS_WORKSPACE`), and at least one space must remain (`LAST_SPACE`). Owners restore it from "Deleted spaces" (if its parent node was deleted too: `PARENT_DELETED`). No permanent delete yet.
- **Calendar view (phase 6)**: the task table's fourth layout (table / board / timeline / calendar), with a "Calendar" preset and a choice in a named view's "Layout". One month at a time, weeks start on Monday; a task sits on its due date (or start date if no due date); drag it to another day to change dates (start and due move together); unscheduled tasks are listed on the right and dragging one onto a day makes it due that day. Code: `src/features/tasks/Calendar.tsx`, `calendarDates.ts` (pure functions, `tests/calendar.test.ts`).
- **Logged + "To log"**: nodes have `logged` (Notion's Logged, "written to Google Calendar"). The task table's "Logged" column (checkbox) is hidden by default and shown by default only in the "To log" preset (= done and not logged, matching Notion's "📅 待写日历": title, assignee, area, actual, completed, logged); showing it in another view from the hidden-columns menu is stored as `shown` in that layout (`DEFAULT_HIDDEN` / `defaultLayout` / `hiddenColumns` in `layout.ts`). The "To log" toolbar has "Export to calendar": it exports those tasks as an .ics file (all-day events on the completion date, with actual hours in the description, `ics.ts`) to import into Google Calendar, then marks them all logged in one click. No Google OAuth (no dependency on third-party sign-in services).

## MCP server (phase 4, 2026-12-03)

Lets AI clients such as Claude read and write tasks directly. URL `https://little-dragon-391.convex.site/mcp`, header `Authorization: Bearer <token>`.

- **Protocol**: Streamable HTTP, JSON-RPC over `POST /mcp` only (single message or batch), plain JSON responses, no SSE; notifications get 202; GET / DELETE get 405; a missing, wrong or revoked token gets 401. `initialize` supports 2025-06-18 / 2025-03-26 / 2024-11-05. Code in `convex/mcp.ts`, routes in `convex/http.ts`.
- **Tools**: `list_spaces`, `list_tasks` (filter by space / status / assignee / keyword; done tasks excluded by default; up to 500), `today` (same rules as the Today view; pass the date and timezone offset), `get_node` (node fields + children / note text / comments / progress; dependencies and serves links are in `list_tasks` results), `create_task` (give `parent_id` or `space`; no status unless one is given), `update_node` (`null` clears a field), `move_node`, `add_comment`, `link` / `unlink` (depends_on / serves), `search` (full-text search); `update_node` can also set `logged`. **No delete tool**: deleting happens only on the web (with undo). Tool failures come back as results (`isError`), not protocol errors.
- **One set of permissions**: `authedQuery` / `authedMutation` accept an optional `apiToken` argument; when present the Viewer comes from `getViewerFromApiToken` (`viaApi: true`), otherwise from the session as before. Every MCP tool calls the same public functions with the token, so `assertNode`, the mount rule, `CROSS_WORKSPACE` and the activity log all behave the same, and cxuq's token can only touch EverHarvest (cases in `tests/mcp.test.ts` and `personalIsolation`). Because of the extra optional argument, the frontend calls no-arg queries / mutations as `useQuery(api.x, {})`.
- **Recorded as AI**: edits made with a token get `actorKind = "ai"` in the activity log (`actorKind` / `sameActor` in `lib/activity.ts`) and are never merged with the owner's own web edits.
- **Issuing a token** (LYC runs it himself; the plain text is shown once): `npx convex run --prod apiTokens:issue '{"email":"<your email>","name":"claude-mcp"}'`; revoke with `apiTokens:revoke`.

## Permission rules (hard, most important)

1. Every node belongs to exactly one workspace. Whether a user can read or write a node depends **only on whether they are a member of that workspace**.
2. Every public query / mutation must be written with `authedQuery` / `authedMutation` from `convex/lib/functions.ts`; single-node reads and writes must call `assertNode` first. ESLint and `tests/wrapperGuard.test.ts` block direct imports of raw `query` / `mutation` / `action` / `httpAction`.
3. "Doesn't exist" and "no access" both return `NOT_FOUND`, so nobody can probe whether a private node exists by id.
4. Nodes returned to the frontend must go through `redactNode`: ancestors the reader can't see are trimmed (parentId, ancestorIds, path and depth all trimmed).
5. A link is visible only if both ends are readable, and editable only if both ends are writable. Notes, comments and change logs follow their node.
6. **Mount rule**: only a workspace root can sit under a node of another workspace, and the parent workspace's members must be a subset of the child workspace's members (private ⊆ EverHarvest is fine; the reverse is not). That way nothing below a node someone can see, nor its rollup, includes things they can't see.
7. List queries fetch per workspace with an index on the server; never fetch the whole table and filter on the frontend. The cross-space merged view (LYC's "all tasks") = fetch each space in `viewer.workspaceIds` separately by index and merge, not a full-table read; cxuq calling the same API naturally gets only EverHarvest.
8. Unusual entry points (prosemirror-sync's checkRead / checkWrite, search results, MCP HTTP actions) must also go through `lib/access.ts`.
9. **Every new read entry point must add a test to `tests/personalIsolation.test.ts` showing cxuq can't read private content** (use `expectNoPrivateData` to check the sentinel string and private ids). PRs failing these tests must not be merged.

Members and sign-in:

- Sign-in is email + password (Better Auth). **No public sign-up**: only emails with an unclaimed invite in `memberships` can create an account (`databaseHooks.user.create.before` in `convex/auth.ts` → `invites.hasPendingInvite`); Google / GitHub will go through the same gate later. Only a space owner (LYC) can invite, on the "Spaces & members" page (`convex/members.ts`). To invite someone into a parent space such as Private, they must already be in every space mounted under it (mount rule); every space keeps at least one joined owner.
- An email let through the gate is marked verified at sign-up (the invite is the verification); the frontend then calls `memberships.claimInvites` to bind memberships by email. Known risk: with no email verification, whoever registers an invited email first gets the invite, so ask invitees to register promptly; email verification comes once an email service is added.
- Signing in doesn't grant access; access depends only on `memberships`.
- Sessions last 90 days and renew with daily use (`session.expiresIn` / `updateAge`), so the phone PWA rarely needs a new sign-in.
- **API tokens (used by MCP)**: issue with `npx convex run --prod apiTokens:issue '{"email":"…","name":"…"}'`; the plain text is shown once and only the SHA-256 is stored. In HTTP actions, `getViewerFromApiToken` in `lib/access.ts` resolves the same `Viewer` as a web sign-in, then `assertNode` / `assertWorkspace` apply as usual; a token has exactly its owner's permissions.

## Chinese and English (LYC's requirement, 2026-11-25)

- **App**: the UI is in Chinese and English, switched in the top-right corner; the first visit follows the browser language, after that the choice is saved on the account (`convex/prefs.ts`). Only the UI is translated, never user content.
- **All UI text must use Lingui** (`<Trans>` or `` t`…` ``, imported from `@lingui/react/macro` / `@lingui/core/macro`), never hard-coded in JSX. Chinese is the source language. After adding text, run `npm run i18n:extract` and fill in the English in `src/locales/en/messages.po`. CI's `i18n:check` and `tests/i18n.test.ts` block PRs with stale catalogs or missing translations.
- The backend only returns error codes (`ConvexError({ code })`); the frontend shows the human-readable text in the current language.
- **Bilingual repository docs**: README (`README.md` English, `README.zh-CN.md` Chinese), CLAUDE (`CLAUDE.md` / `CLAUDE.en.md`), DESIGN (`DESIGN.md` / `DESIGN.en.md`) and decision records (`*.md` / `*.en.md`) all have both versions. **When changing one, update the other in the same PR.** For CLAUDE, the Chinese file is authoritative if they ever disagree.
- Code comments stay in Chinese for now.

## PWA (2026-12-01)

- Can be added to the home screen (iPhone: Safari Share → Add to Home Screen; Android: Install app) and opens full screen. The product name is **TaskTree** (home screen, browser tab, sign-in page, MCP server name, exported .ics; not translated in either language; it was LifeOS before 2026-12-04, and device settings stored as `lifeos.*` are renamed to `tasktree.*` on first launch, see `src/lib/storageMigration.ts`). The icon is a "node tree": one blue node branching into three child nodes, for "everything is a node" (LYC picked it from 4 options on 2026-12-01; `public/pwa-*.png`). Config is `VitePWA` in `vite.config.ts`; the iPhone meta tags are in `index.html`.
- The service worker only caches the frontend's own files (the app shell is precached; font slices are cached as they're used). Convex requests are never cached.
- Recent data offline: while online, the Today view and the task table save their latest data to the device's localStorage (`src/lib/offlineSnapshot.ts`); with no network, `App.tsx` shows `OfflineApp` (read-only, with a banner saying when the data is from). Signing out clears the snapshot. Offline you can write long notes (see "Long notes") and edit task fields (see "Search, offline field edits, deleting spaces, calendar"); creating, moving and linking need a connection.

## Design rules (hard)

- **Every frontend change must follow [DESIGN.md](./DESIGN.md)** ([English](./DESIGN.en.md)).
- Every PR with a frontend change includes screenshots (light + dark).
- Only the design tokens defined in `@theme` in `src/index.css` may be used; no hard-coded colors, spacing, radii or shadows.

## Development

### Database: one database for local and live (LYC 2026-12-01)

Like ikon-app, **there is only one database: the Convex production deployment `little-dragon-391`**. The live site (https://taskmanagementconsole.lucas-yu-chen.workers.dev) and local `npm run dev` both connect to it, so everything you see and change locally is real data. The old dev deployment `proper-hawk-984` is no longer used.

- Which database the frontend uses depends only on `VITE_CONVEX_URL` / `VITE_CONVEX_SITE_URL` in `.env.local` (see `.env.example`).
- Backend changes (code under `convex/`): `npm run deploy:backend` (= `npx convex deploy`), which **goes straight to production**. Run typecheck / lint / test first; only make backward-compatible schema changes (optional fields, new tables); removing a field needs a data migration first.
- Automated tests never touch the database: `npm test` uses convex-test's in-memory database.
- Local login against the production backend works because production has `TRUSTED_ORIGINS=http://localhost:5173,http://localhost:5174` (`convex/auth.ts`).
- Always add `--prod` on the command line when reading data or running functions (`npx convex run --prod …`, `npx convex data --prod …`); without it you hit the retired dev deployment.
- Frontend release: `VITE_CONVEX_URL=… VITE_CONVEX_SITE_URL=… npm run build && npx wrangler deploy` (Cloudflare Workers Builds isn't connected yet, so merging to main doesn't deploy).

```bash
npm install
npm run dev             # frontend only, connected to the production database
npm run deploy:backend  # deploy backend code to production
npm run codegen         # regenerate convex/_generated without deploying
npm run typecheck       # tsc -b && tsc -p convex
npm run lint
npm test                # vitest + convex-test, no real deployment needed
```

- `convex/_generated/` is committed (CI's typecheck needs it). After changing modules under `convex/`, run `npm run codegen` and commit the diff.
- Test files live in the root `tests/`, not in `convex/` (everything under `convex/` gets deployed).

### Convex MCP server

Use Convex's MCP server for querying data, inspecting the schema, reading logs and debugging functions; don't write throwaway scripts.

- `.mcp.json` at the repo root is already set up (Claude Code offers to enable it when opening this repo):

  ```json
  { "mcpServers": { "convex": { "command": "npx", "args": ["convex", "mcp", "start", "--project-dir", "."] } } }
  ```

- MCP connects by default to the old dev deployment named by `CONVEX_DEPLOYMENT` in `.env.local`; its data no longer updates now that there is one shared database. Whether MCP may read production data is LYC's call: adding `--prod --cautiously-allow-production-pii` (read-only) to the args in `.mcp.json`. Claude doesn't change this permission itself.
- Never add `--dangerously-enable-production-deployments`. To write production data (e.g. re-running the Notion import), use the CLI `npx convex run --prod …`, and only when LYC explicitly asks.
- Common tools: `status` (current deployment), `tables` (schema), `data` (paged table reads), `runOneoffQuery` (read-only ad-hoc query), `functionSpec` (function signatures), `run` (call a function), `logs` (logs).
- Other MCP clients (Claude Desktop, Cursor, …) use the same command and args.

## Workflow

- Delivered in phases; each phase starts only after LYC accepts the previous one. Plan doc: https://claude.ai/artifact/7jp1Tg8Gxt1GqqbCWaWtYP
- Every change goes through a branch + PR, and merges only when CI (typecheck, lint, test) is fully green.
- **PRs and CI quota (LYC 2026-12-01, hard rule)**: GitHub Actions minutes are limited and ran out quickly last month.
  - **Never open a PR unless LYC asks for it.** Commit finished work on a local branch, tell LYC, and wait until he says to open one. Don't push on your own to trigger CI either.
  - A run of small changes (like the export / activity log / PWA / delete choice / saved views batch) goes into **one PR so CI runs once**, not one PR per item.
  - Run typecheck / lint / test / build locally first and push once when everything is green; don't push, fix, push again — every push is another CI run.
  - CI runs only on PRs (`ci.yml` no longer re-runs after merging to main), and a new push to the same PR cancels the unfinished older run.
- All data is exportable as JSON from day one: the "Export JSON" button on the home page (`convex/exportData.ts`, since 2026-12-01); format in `docs/export-format.md`.

## Key decisions

| Date | Decision | Reason |
| --- | --- | --- |
| 2026-11-25 | One node tree, depth not hard-coded | Life vision down to the smallest bullet uses one structure; types can change at any time |
| 2026-11-25 | Sign-in with Better Auth (`@convex-dev/better-auth`), not Clerk; no fallback to Clerk | LYC and cxuq usually use a VPN, and Clerk's risk checks block VPN sign-ins; cxuq is in China and can't depend on third-party sign-in services. User data also stays in our own Convex, not tied to a SaaS |
| 2026-11-25 | First version is email + password only; Google / GitHub optional later | Same as above: no third-party sign-in dependency, works in China and over VPN |
| 2026-11-25 | No public sign-up, only LYC invites; 90-day rolling sessions | A personal + small-team system; no frequent re-sign-in on the phone PWA |
| 2026-11-25 | Reserve API token auth for MCP (`apiTokens` table, hashes only) | Phase 4 MCP clients don't use browser sessions; a token resolves to the same Viewer, so there's one set of permission rules |
| 2026-11-25 | Permissions inherited down the tree by workspace + mount rule | See "Permission rules" |
| 2026-11-25 | Add the `path` field, `nodeLayouts` table, soft delete, `rollup` cache | Subtree queries need an indexable path; three diagrams keep separate coordinates; deletes are recoverable; reading rollups doesn't walk the whole tree |
| 2026-11-25 | Custom outline, BlockNote for long notes | Every bullet is a real node, so it can become a task, be linked, and have node-level permissions |
| 2026-12-02 | BlockNote uses the Ariakit skin (`@blocknote/ariakit`), not the shadcn or Mantine skins | The shadcn skin needs a site-wide set of shadcn semantic colors (whose `accent` clashes with ours), and Mantine brings a whole extra UI library; Ariakit maps fully to our design tokens with CSS variables and a few overrides |
| 2026-11-25 | Gantt hand-drawn (the 2026-12-03 first version uses divs + SVG, no visx) | Shares design tokens with React Flow, fully customizable; dragging bars is simpler with plain divs |
| 2026-11-25 | Task views merge spaces by default (like Notion Tasks), filtered by membership | LYC wants private + work tasks in one place; cxuq sees only the company tasks LYC allows. One set of permission rules, no special path for the merged view |
| 2026-11-25 | Add multi-view table (table / board / timeline + saved views), matching LYC's Notion Tasks | That's how LYC manages projects today; same node data in different views, no separate tables, permission rules unchanged |
| 2026-11-25 | Bilingual UI (Lingui) and bilingual repo docs, including a full English CLAUDE.en.md | LYC wants future readers to have English too; see `docs/decisions/0003-bilingual.en.md` |
| 2026-12-01 | Local and live share one database (the Convex production deployment); the dev deployment is retired | LYC's decision, same as ikon-app: test against real data without syncing two copies. The cost is that local changes edit real data and backend changes go live at once, so automated tests only use an in-memory database, and production data is written only when LYC explicitly asks |
| 2026-11-25 | Deploy the frontend on Cloudflare, not Vercel | LYC's decision. The frontend is a pure static SPA served by Workers static assets; the backend stays on Convex |

More detailed reasoning is in `docs/decisions/`.

## TODO / to try

New to-dos and things to try go here.

### Vision picture: the concrete result of reaching a goal + AI image (LYC 2026-11-25)

- Status: to do, after the main screens (outline, Today view, table) are usable.
- Idea: add a "vision" tag / field to a node describing the concrete result you'll see once it's done. Example: "Get good at golf" → "Play a round at that course on 17 Mile Drive (Pebble Beach) I used to love". The more concrete the goal, the more motivation.
- AI can generate an image from that description, used as the background / cover of the node (and the tasks under it), visible when zooming into it in the outline, on project pages and in the Today view.
- Open questions:
  - Relationship to the existing `type = vision`. Leaning towards a "vision picture" field any node can have, regardless of type.
  - Which image model, and where images are stored (Convex file storage).
  - Images and descriptions on private nodes are visible only to their owner, under the same permission rules, with cases added to `personalIsolation`.
  - How to place a background image without hurting readability (DESIGN.md: content first).

### Design tool comparison (after LYC connects Figma MCP and v0)

- Status: to do. Until the prerequisites are met, every view uses approach 1.
- Goal: find the design workflow that produces the most premium feel.
- When: after the design system (DESIGN.md) is settled.
- Method: the same "Today view", built three ways per DESIGN.md:
  1. Cowork / Claude Code implementing DESIGN.md directly
  2. Figma Make generates the design, then the Figma MCP reads it and turns it into code
  3. Vercel v0 generates it (React + shadcn + Tailwind, the same stack as this project, so the code is reusable)
- Screenshots side by side; LYC picks the direction; the winning design language is written back into DESIGN.md and rolled out across the app.
- Prerequisite: LYC connects Figma MCP and v0 first.
