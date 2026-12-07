# Research: Making Kho-ja Board Better

**Date:** 2026-12-07  
**Scope:** Primary-source audit of `kho-ja.board` across Product & UX, Performance & Bundle, and Architecture, Reliability & Security, aligned with [docs/ROADMAP.md](../ROADMAP.md) ("product-first, package-later; built slowly, little by little; avoid over-scoping").

---

## Baseline Measurements (Verified Locally)

- **Production build (`npm run build`, Vite 8.2.2 / Rolldown):**
  - `dist/client/assets/_boardId-B_tppmuz.js`: **547.61 kB** (gzip: 160.63 kB) — triggers Vite's `> 500 kB` chunk warning.
  - `dist/client/assets/index-D2LqNjGq.js`: **539.62 kB** (gzip: 160.81 kB) — triggers Vite's `> 500 kB` chunk warning.
  - `dist/client/assets/roles-CT-Mt13P.js`: **130.24 kB** (gzip: 44.68 kB) — unintended shared chunk grouping Base UI / UI primitives.
  - `dist/server/assets/_boardId-ByY47KOR.js`: **281.01 kB** (gzip: 67.50 kB).
- **Test suite (`npm test`, Vitest 5.0.0):**
  - **27 test files, 262 tests passing** in **29.56s** (`environment 60%, import 32%, transform 5%, tests 2%`).
  - Vitest diagnostic: `27 workers spawned · ~5.52s startup each (spawn + environment, per file) — at least ~4.41s faster with isolate: false`.
- **Current milestone state:** M0–M19 complete ([docs/ROADMAP.md](../ROADMAP.md), [docs/ARCHITECTURE.md](../ARCHITECTURE.md)), plus all 15 initial polish/hardening tickets closed ([docs/wayfinder-map.md](../wayfinder-map.md)).

---

## Tier 1: Quick Wins (High Leverage, Low Risk, Small Diffs)

These close concrete security gaps, broken UI seams, and obvious performance regressions without changing the product's scope or architecture.

### 1.1 Fix Production Session Cookie `SameSite=None` + Add Origin CSRF Middleware
- **Primary source:** [src/lib/auth/session.server.ts:45-58](../../src/lib/auth/session.server.ts) sets `sameSite: (isProd ? 'none' : 'lax')` alongside `__Host-kj_session` and `secure: true` in production. There is no `src/start.ts` or CSRF middleware in the repo.
- **Official spec:** TanStack Start's first-party `auth-server-primitives` skill (`node_modules/@tanstack/start-client-core/skills/start-core/auth-server-primitives/SKILL.md:55-99,261-286`) explicitly specifies:
  - Pair `__Host-` with **`SameSite=Lax`** (not `None`), because `SameSite=None` sends the session cookie on cross-site requests and disables built-in CSRF defense.
  - Add a global `createMiddleware().server(...)` in `src/start.ts` verifying the full `Origin` header on non-GET/HEAD requests against `process.env.APP_ORIGIN`.
- **Recommendation:** Change production `sameSite` to `'lax'` in `cookieOptions()` and add Origin verification middleware in `src/start.ts`.
- **Trade-off:** None for first-party usage; `SameSite=None` is only needed if Kho-ja Board is embedded inside cross-site iframes (not a stated goal).

### 1.2 Fail Closed When `AI_ENCRYPTION_KEY` Is Missing/Invalid in Production
- **Primary source:** [src/lib/ai/encryption.ts:13-40](../../src/lib/ai/encryption.ts) returns `plaintext` whenever `process.env.AI_ENCRYPTION_KEY` is unset or not 32 decoded bytes, with no `NODE_ENV === 'production'` check and no warning log.
- **Recommendation:** In `getMasterKey()` / `encryptApiKey()`, throw an explicit error when `process.env.NODE_ENV === 'production'` and `AI_ENCRYPTION_KEY` is missing or invalid; log a one-time warning in development.
- **Trade-off:** Requires setting `AI_ENCRYPTION_KEY` in production deployments (which is already the documented contract in `encryption.ts:3-4`).

### 1.3 Wire `useBoardAccess()` Into Read-Only Viewer Surfaces
- **Primary source:** [src/components/boards/BoardAccessProvider.tsx:40](../../src/components/boards/BoardAccessProvider.tsx) exports `useBoardAccess()`, but a repo-wide search confirms it is **never called anywhere**. In [src/routes/boards/$boardId.tsx:1919-1920,2048,2063](../../src/routes/boards/$boardId.tsx), `canEdit` is only gated on `TopBar`, `ToolRail`, and the `T`/`C` hotkeys.
- **Impact:** A `viewer` can still drag blocks, double-click text to edit, right-click to switch file views, drag connection ports (`BlockShell.tsx:427-458`), edit X/Y/fields/links/alignment in `Inspector`, delete/place assets in `LeftDock`, and trigger `Backspace`/`Delete` (`$boardId.tsx:1940-1948`) or `paste` (`$boardId.tsx:1954-1973`). Because TanStack DB mutations are optimistic, viewers see the board mutate locally before server `requireBoardWrite` rejects it.
- **Recommendation:** Consume `useBoardAccess()` inside `BlockShell`, `Inspector`, and `LeftDock`, and guard `Backspace`/`Delete`, `Ctrl+Z`/`Ctrl+Y`, and `onPaste` in `$boardId.tsx` with `if (!canEdit) return`.
- **Trade-off:** Pure correctness win; aligns UI with the server-side RBAC already enforced in `src/lib/auth/guards.server.ts`.

### 1.4 Fix Custom-Field Name Mapping in Both Ask AI (`board_context`) and Search (`Ctrl+K`)
- **Primary source (Ask AI):** [src/lib/ai/board.ts:143-178](../../src/lib/ai/board.ts) returns `block.fields` directly from `data.values` (keyed by opaque `field.id` UUIDs, see [src/lib/ai/tools.server.ts:122](../../src/lib/ai/tools.server.ts) and [src/blocks/object/ObjectCard.tsx:16,41](../../src/blocks/object/ObjectCard.tsx)), while `types[].fields` only emits `{ name, fieldType }` and **omits `field.id`**. The LLM therefore receives `{ "uuid-...": "High" }` with no way to know which field name holds `"High"`.
- **Primary source (Search):** [src/components/canvas/SearchOverlay.tsx:49-51](../../src/components/canvas/SearchOverlay.tsx) indexes `Object.entries(object.values)` using raw `key` (`field.id`) instead of resolving `field.name` from `types`.
- **Recommendation:** In `serializeBoardForAi()`, map each `field.id` to `field.name` (falling back to the raw key for orphaned fields, preserving the "never destroy user data" rule from [docs/DECISIONS.md:434-439](../DECISIONS.md)). Apply the same lookup in `SearchOverlay.tsx:termsFor()`.
- **Trade-off:** Negligible cost; immediately unlocks accurate LLM reasoning and `Ctrl+K` search over custom object cards.

### 1.5 Close Unfinished Board-Management UI Seams (`renameBoardFn`, `ShareDialog`, Delete Confirm)
- **Primary sources:**
  1. **`renameBoardFn` has no UI:** [src/lib/boards/boards.functions.ts:54-60](../../src/lib/boards/boards.functions.ts) implements owner-gated `renameBoardFn` (already capped at `MAX_BOARD_NAME_LENGTH = 64`), and [docs/wayfinder-map.md:63](../wayfinder-map.md) notes no UI is wired.
  2. **`ShareDialog` closes prematurely on member removal:** [src/routes/boards/index.tsx:383-394](../../src/routes/boards/index.tsx) wraps the member `Remove` button in `<DialogClose render={<Button ... onClick={() => void remove(member.userId)} />}>`. Clicking Remove immediately closes the dialog even when `removeMemberFn` throws (e.g., `"A board must keep at least one owner."`), hiding the error alert.
  3. **Native `window.confirm`:** [src/routes/boards/index.tsx:114](../../src/routes/boards/index.tsx) uses `window.confirm(...)` for permanent board deletion even though Base UI `AlertDialog` is already in [src/components/ui/alert-dialog.tsx](../../src/components/ui/alert-dialog.tsx) and used in `AskPanel.tsx`.
  4. **No Share/Rename inside `/boards/$boardId`:** Users must leave the board and return to `/boards` to rename or share it ([src/components/boards/BoardSwitcher.tsx](../../src/components/boards/BoardSwitcher.tsx), [src/components/canvas/TopBar.tsx](../../src/components/canvas/TopBar.tsx)).
- **Recommendation:** Unwrap `<DialogClose>` from the `Remove` button, replace `window.confirm` with `AlertDialog`, wire inline rename (in `BoardList` and `BoardSwitcher`), and extract `ShareDialog` into `src/components/boards/ShareDialog.tsx` so it can be opened from `TopBar` too.
- **Trade-off:** Small UI surface addition; eliminates three rough edges in the multi-board flow.

### 1.6 Call `pruneExpiredSessions()` and Pin Floating `"latest"` Dependencies
- **Primary sources:**
  - [src/lib/auth/session.server.ts:121-123](../../src/lib/auth/session.server.ts) defines `pruneExpiredSessions()` and [drizzle/0002_session_expires_at_idx.sql](../../drizzle/0002_session_expires_at_idx.sql) added its index, but `pruneExpiredSessions()` is **never called anywhere**.
  - [package.json:37-45,63](../../package.json) pins 9 core `@tanstack/*` packages (`@tanstack/react-start`, `@tanstack/react-router`, `@tanstack/react-db`, `@tanstack/query-db-collection`, `@tanstack/react-query`, etc.) to `"latest"`.
- **Recommendation:** Call `pruneExpiredSessions()` probabilistically (e.g. ~1% of `createSession()` calls, fire-and-forget with error catch) so expired sessions cannot accumulate unboundedly; pin `"latest"` entries in `package.json` to explicit semver ranges matching `package-lock.json`.
- **Trade-off:** Prevents sudden breaking upgrades on fresh installs and keeps the `sessions` table bounded without adding a cron daemon.

### 1.7 Speed Up Vitest With `isolate: false` on Pure Unit Tests
- **Primary source:** [vitest.config.ts:16-38](../../vitest.config.ts) runs two projects (`node` and `jsdom`) with default per-file worker isolation. `npm test` spends **60% of 29.56s** spawning 27 workers and only **2%** running tests.
- **Recommendation:** Enable `isolate: false` on the `node` project first (pure functions + stateless server tests), verify zero cross-test state leakage, and evaluate `isolate: false` (with Testing Library `cleanup()`) for `jsdom`.
- **Trade-off:** Requires tests to clean up global mocks/localStorage properly (most already do); cuts local and CI feedback loops dramatically.

---

## Tier 2: High-Value Next Milestones

These directly improve core canvas feel, bundle/runtime performance, AI utility, and data integrity, while staying squarely inside the product-first trajectory in [docs/ROADMAP.md](../ROADMAP.md).

### 2.1 Code-Split the Board Route & Configure Rolldown `codeSplitting`
- **Primary source:** `npm run build` outputs `_boardId-B_tppmuz.js` (**547.61 kB**) and `index-D2LqNjGq.js` (**539.62 kB**), plus `roles-CT-Mt13P.js` (**130.24 kB**). In [src/routes/boards/$boardId.tsx:32-63](../../src/routes/boards/$boardId.tsx), heavy optional surfaces — `AskPanel` (`@tanstack/ai-react` + `@tanstack/markdown/react`), `SearchOverlay` (`cmdk`), `SchemaCreator`, `MiniMap`, and export helpers (`lib/board/png.ts`, `lib/board/json.ts`) — are all statically imported on initial board load even though `aiOpen`, `searchOpen`, and `schemaCreatorOpen` all default to `false` (`$boardId.tsx:248-249,314`).
- **Official spec:** Vite 8 / Rolldown recommends dynamic `import()` and `build.rolldownOptions.output.codeSplitting` (see build output citation `https://rolldown.rs/reference/OutputOptions.codeSplitting`).
- **Recommendation:**
  1. Lazy-load `AskPanel`/`AIDrawer`, `SearchOverlay`, and `SchemaCreator` via `React.lazy()` + `<Suspense>` (they only mount when opened).
  2. Dynamically `import('#/lib/board/png')` and `import('#/lib/board/json')` inside the export/import click handlers.
  3. Add explicit `build.rolldownOptions.output.codeSplitting.groups` in [vite.config.ts](../../vite.config.ts) to separate stable vendor chunks (`react`, `tanstack`, `base-ui`, `markdown`) from route code.
- **Trade-off:** First click on `Ctrl+I`, `Ctrl+K`, or `+ Type` incurs a tiny chunk fetch (mitigable with hover/focus prefetch), in exchange for much faster initial board paint and zero >500 kB chunk warnings.

### 2.2 Restore the Hot/Cold Canvas Performance Split & Decompose `$boardId.tsx`
- **Primary sources:**
  - [docs/DECISIONS.md:213-230](../DECISIONS.md) and [docs/ARCHITECTURE.md:84-86](../ARCHITECTURE.md) mandate: *"Memoize block components"* and *"keep per-frame viewport transform / active drag in refs + rAF + direct DOM writes, committing back to the DB on drag-end."*
  - **Violation 1 — Drag triggers full-board React re-renders every frame:** [src/components/canvas/BlockShell.tsx:95](../../src/components/canvas/BlockShell.tsx) is **not** wrapped in `React.memo`. During drag, `BlockShell.tsx:219` calls `onDragMove` on every rAF frame, which calls `setLivePositions` in [src/routes/boards/$boardId.tsx:620-648](../../src/routes/boards/$boardId.tsx), re-rendering the entire 2,219-line `Board` component, every `BlockShell`, `LinksLayer`, `MiniMap`, `Inspector`, `LeftDock`, and `TopBar` at 60fps.
  - **Violation 2 — Whole-tree `MutationObserver`:** [src/routes/boards/$boardId.tsx:272-305](../../src/routes/boards/$boardId.tsx) attaches a `MutationObserver({ childList: true, subtree: true })` to `containerRef` that re-runs `root.querySelectorAll('[data-block-id]')` and re-observes every block on *every* DOM mutation inside the canvas.
  - **Violation 3 — O(N) scans + sync layout reads:** `placements.find(...)` is called inside drag and rect loops (`$boardId.tsx:504,622,640,653`), `byId` Map is built twice (`$boardId.tsx:412,432`), and `getBlockRect` (`$boardId.tsx:666-672`) performs synchronous `document.querySelector` + `offsetWidth`/`offsetHeight` reads (forced reflow).
  - **Violation 4 — Fixed sizes used for culling & marquee:** `placedBlocks` (`$boardId.tsx:425-426`) and `onMarquee` (`$boardId.tsx:2024-2025`) ignore `measuredSizes` and use hardcoded `sizeForBlock`, which can prematurely cull wide text blocks or `360px` content-view file cards.
- **Recommendation:**
  1. Decompose [src/routes/boards/$boardId.tsx](../../src/routes/boards/$boardId.tsx) (2,219 lines) into focused modules: `useBoardActions` (CRUD + undo), `useBoardKeyboard`, `useBlockMeasurements`, and a thin route component.
  2. Memoize `BlockShell` with `React.memo` and stabilize its callbacks (avoid inline `(position) => handleDragEnd(block.id, position)` at `$boardId.tsx:2137`).
  3. Move live drag positions into a ref-backed store (or per-block DOM `style.left`/`top` + targeted subscriber for `LinksLayer` and `MiniMap`) so dragging never re-renders `Board`, `LeftDock`, `Inspector`, or unaffected blocks.
  4. Replace the subtree `MutationObserver` with a lightweight ref callback on each `BlockShell` registering with a single shared `ResizeObserver`.
  5. Maintain a `placementsById` `Map` and use `measuredSizes` in culling and marquee hit-testing.
- **Trade-off:** Moderate refactor (~1–2 focused PRs), but essential before boards grow to hundreds of blocks.

### 2.3 Upgrade Ask AI From "Whole-Board Dump" to Structured Query & Graph-Traversal Tools
- **Primary sources:**
  - [docs/ROADMAP.md:186-187](../ROADMAP.md) explicitly names the top post-v1 AI milestone: *"deeper AI that answers questions about the board's structured data rather than only acting on it."*
  - [src/lib/ai/tools.server.ts:69-79](../../src/lib/ai/tools.server.ts) only provides a single read tool (`board_context`) that dumps every block (up to `TEXT_BODY_CHARS = 8000` per block, [src/lib/ai/board.ts:14](../../src/lib/ai/board.ts)), every link, every membership, and every type in one payload. On a board with 50+ notes or inline files, this saturates context windows and forces the LLM to do multi-hop graph reasoning in raw prose.
  - [src/lib/ai/tools.server.ts:392-424](../../src/lib/ai/tools.server.ts) runs `board_make_diagram` inserts sequentially without a DB transaction, and `board_create_files` (`tools.server.ts:293-341`) has no maximum inline content size check.
- **Official spec:** TanStack AI's `tool-calling` skill (`node_modules/@tanstack/ai/skills/ai-core/tool-calling/SKILL.md`) supports typed `toolDefinition()` tools with Zod schemas and `lazy: true` discovery so extra read-only query tools do not bloat every prompt.
- **Recommendation:**
  1. Add **read-only structured query tools** (no approval needed, available to viewers too):
     - `board_query_blocks`: filter by `kind`, `typeName`, `fieldFilters` (`eq`, `contains`, `gt`, `lt`, `isEmpty`), `placed` flag, `inGroupId`, and `textSearch`, with `limit` and optional `includeBody`.
     - `board_traverse_graph`: BFS/DFS from one or more `blockIds` over typed `links` (`depends-on`, `responsible-for`, `part-of`, `related-to`) with `direction: 'outgoing' | 'incoming' | 'both'` and `maxDepth` — directly answering *"which APIs does Feature X depend on?"* or *"who is responsible for anything blocking Release Y?"* ([docs/DESIGN.md:184-191](../DESIGN.md)).
     - `board_summary`: lightweight counts, type schemas (with field names/types), and group directory so `board_context` isn't forced to send 8 KB bodies on every turn.
  2. Wrap `board_make_diagram` and multi-item `board_create_blocks` / `board_edit_blocks` in `db.transaction(...)` and cap inline file content size (e.g. 256 KB) in `board_create_files`.
- **Trade-off:** Slightly more tool surface area, mitigated by keeping `board_summary` + `board_query_blocks` + `board_traverse_graph` small, deterministic, and unit-tested against `src/lib/ai/board.test.ts`.

### 2.4 Batch TanStack DB Mutations, Deduplicate Board Loaders, and Validate Server Inputs With Zod
- **Primary sources:**
  - [src/collections/blocks.ts:25-47](../../src/collections/blocks.ts) (and sibling collections) loop over `transaction.mutations` and `await` one HTTP `createServerFn` call per row, then trigger an automatic full-table refetch after every mutation. Moving 10 blocks in a group drag or importing a board fires 10–100+ sequential POST requests plus refetches.
  - [src/db/queries.functions.ts:60-290](../../src/db/queries.functions.ts) uses TypeScript-only identity validators (`.validator((input: ...) => input)`) with **zero runtime validation**, despite `zod` and [src/types/schemas.ts](../../src/types/schemas.ts) already existing in the repo.
  - [src/routes/boards/$boardId.tsx:92](../../src/routes/boards/$boardId.tsx) calls `listBoardsFn()` directly in the loader instead of `context.queryClient.ensureQueryData({ queryKey: ['boards'], queryFn: () => listBoardsFn() })`, causing `BoardSwitcher` (`BoardSwitcher.tsx:28-31`) to fetch `listBoardsFn()` a second time on mount. Similarly, [src/routes/boards/index.tsx:56-62,89-92](../../src/routes/boards/index.tsx) doesn't prefetch `['boards']` in its loader.
- **Official spec:**
  - TanStack DB Query Adapter (`node_modules/@tanstack/db/skills/db-core/collection-setup/references/query-adapter.md:60-72,321-340`): pass batched arrays to a single API call per transaction, apply server results via `collection.utils.writeBatch(...)`, and `return { refetch: false }` to avoid redundant full-table refetches.
  - TanStack Start `auth-server-primitives` (`SKILL.md:35,144`): use Zod `.validator(...)` on every server function that accepts input.
- **Recommendation:**
  1. Replace identity validators in `src/db/queries.functions.ts`, `src/lib/auth/auth.functions.ts`, and `src/lib/boards/boards.functions.ts` with Zod schemas from `src/types/schemas.ts`.
  2. Add batched server functions (e.g., `upsertPlacementsBatchFn`, `updatePlacementsBatchFn`, `deleteBlocksBatchFn`) and return `{ refetch: false }` after `writeBatch` in collection handlers.
  3. Use `queryClient.ensureQueryData` for `['boards']` in both `/boards/` and `/boards/$boardId` loaders.
- **Trade-off:** Small backend expansion in `queries.server.ts` / `queries.functions.ts`, paying off immediately on group drags, JSON imports, and security hygiene.

### 2.5 Harden Auth Lifecycle, Server-Only Boundaries, and Drizzle Migration Discipline
- **Primary sources:**
  - **Auth hardening:** [src/lib/auth/auth.functions.ts:26-82](../../src/lib/auth/auth.functions.ts) has no rate limiting on `loginFn`/`registerFn`, no session rotation on login/privilege change (`auth-server-primitives/SKILL.md:288-341`), and `registerFn` (`auth.functions.ts:37-39`) explicitly reveals `'That email address is already registered.'` (contradicting its own file header comment at line 16). Also `createBoard()` ([src/lib/boards/queries.server.ts:83-92](../../src/lib/boards/queries.server.ts)) inserts into `boards` and `board_members` without `db.transaction()`, and `setMemberRoleFn`/`removeMemberFn` check `countBoardOwners` outside a transaction.
  - **Import protection:** [src/db/client.ts](../../src/db/client.ts) and [src/lib/ai/encryption.ts](../../src/lib/ai/encryption.ts) are server-only modules without a `.server.ts` suffix or `import '@tanstack/react-start/server-only'` marker (`node_modules/@tanstack/start-client-core/skills/start-core/execution-model/SKILL.md:133-147`).
  - **Migrations:** [drizzle/README.md](../../drizzle/README.md) documents a hybrid `db:push` + manual `psql -f drizzle/0001_...sql` workflow with no `drizzle-kit` migration journal (`meta/_journal.json`). As multi-board deployments grow, `db:push` cannot safely express data backfills or zero-downtime column changes.
- **Recommendation:**
  1. Add `import '@tanstack/react-start/server-only'` to `src/db/client.ts` and `src/lib/ai/encryption.ts` (or rename to `.server.ts`).
  2. Wrap `createBoard()`, `setMemberRoleFn()`, and `removeMemberFn()` in `db.transaction()`.
  3. Add lightweight in-memory / Postgres-backed rate limiting on `loginFn` and `registerFn`, and revoke/rotate the current session on login.
  4. Establish a baseline `drizzle-kit generate` migration journal so `npm run db:migrate` is the single reproducible path for both fresh installs and upgrades.
- **Trade-off:** Switching to `drizzle-kit migrate` adds one extra command (`db:generate`) when changing `schema.ts`, but eliminates schema drift between dev and production.

### 2.6 Expand Right-Click Context Menu & Canvas Block Ergonomics
- **Primary sources:**
  - [src/components/canvas/BlockShell.tsx:467-483](../../src/components/canvas/BlockShell.tsx) only opens a context menu on `file` blocks (`kindViews.length > 0`) and renders a literal placeholder: `"More actions coming soon"`.
  - [docs/DECISIONS.md:599-630](../DECISIONS.md) established views as projections across block types, yet `text`, `file-group`, and custom `object` blocks have no context menu actions.
- **Recommendation:** Replace the placeholder with real context-menu actions available on **all** placed blocks (filtered by `canEdit`): **Duplicate**, **Connect from here**, **Remove from board (Unplace)**, **Delete permanently**, plus **View switcher** (`card`/`content`/`meta` for files; `card`/`list` for file groups) and **Edit type schema** for custom objects.
- **Trade-off:** Uses the Base UI `ContextMenu` already wired in `BlockShell.tsx` — zero new dependencies.

---

## Tier 3: Longer-Term Bets (Aligned With Deferred Roadmap)

Keep these explicitly deferred until Tier 1 and Tier 2 are solid, honoring [docs/ROADMAP.md:197-201](../ROADMAP.md).

### 3.1 Real-Time Multi-User Collaboration via ElectricSQL + TanStack DB
- **Primary sources:** [docs/ROADMAP.md:193](../ROADMAP.md) and [docs/ARCHITECTURE.md:67-68](../ARCHITECTURE.md) explicitly anticipate **ElectricSQL** as the eventual sync layer when real-time collaboration moves up the roadmap.
- **Official spec:** TanStack DB's `electric-adapter` reference (`node_modules/@tanstack/db/skills/db-core/collection-setup/references/electric-adapter.md`) confirms that swapping `queryCollectionOptions` for `electricCollectionOptions` (`@tanstack/electric-db-collection`) preserves the entire `useLiveQuery` + optimistic mutation surface with minimal UI churn:
  - **Shape proxy routes:** TanStack Start server routes (e.g. `/api/sync/boards/$boardId/$table`) enforce `requireBoardRead(boardId)` and proxy Electric `ShapeStream` SSE requests filtered by `board_id = $boardId`.
  - **Transaction ID sync (`txid`):** Each mutation server function runs `SELECT pg_current_xact_id()::xid::text as txid` **inside the same Postgres transaction** as the write and returns `{ txid }` so `onInsert`/`onUpdate`/`onDelete` can reconcile optimistic state cleanly against the Electric stream.
  - **Sync mode:** `syncMode: 'progressive'` loads the active board quickly while resuming full sync in the background.
  - **Ephemeral presence:** Keep live cursors, selection highlights, and active-drag ghosts **out of Postgres** (use a lightweight WebSocket/SSE broadcast channel per board) so 60fps pointer traffic never hits WAL/Electric.
- **Trade-off:** Adds an ElectricSQL service to the deployment topology and requires Postgres logical replication (`wal_level = logical`). Do **not** adopt until multi-user simultaneous editing is an active priority; until then, `queryCollectionOptions` + batched mutations (Tier 2.4) is far simpler.

### 3.2 Real File Blob Storage & Rich Previews (Beyond Metadata-Only & Inline Text)
- **Primary sources:** [docs/DECISIONS.md:453-475](../DECISIONS.md) intentionally kept v1 files metadata-only, and M16 ([docs/ROADMAP.md:121-123](../ROADMAP.md)) added inline `content` in `blocks.data` JSONB for AI-authored text/SVG files.
- **Bet:** When users want real PDFs, images, and office docs persisted across reloads and shared across collaborators, add an S3-compatible / local-disk object store with signed upload/download URLs (`storageKey` + `sha256` on `FileBlockData`) rather than storing binary blobs in Postgres JSONB.
- **Trade-off:** Introduces blob storage ops, quota/cleanup lifecycle, and content-type sanitization; defer until metadata + inline text hits a real user ceiling.

### 3.3 Extract a Public Canvas/Knowledge-Model Package (Product-First, Package-Later)
- **Primary source:** [docs/DECISIONS.md:117-136](../DECISIONS.md) and [docs/ROADMAP.md:194-195](../ROADMAP.md) — *"extract a reusable package only after a stable, proven core exists."*
- **Bet:** Once `$boardId.tsx` is decomposed (Tier 2.2), the pure canvas math (`src/lib/canvas/*`), block/view registry (`src/lib/blocks/views.ts`), and connection model (`src/lib/board/connections.ts`) already have clean boundaries with zero DB/auth coupling. Extracting them into a workspace package (`packages/canvas-core` or similar) will be low-friction when real external demand exists.

---

## Suggested Execution Order

1. **Security & correctness pass (1 PR):** 1.1 (`SameSite=Lax` + Origin CSRF), 1.2 (fail-closed `AI_ENCRYPTION_KEY`), 1.3 (`useBoardAccess()` viewer guards), 1.6 (`pruneExpiredSessions` + pin `"latest"`).
2. **Product & AI quick fixes (1 PR):** 1.4 (`field.id -> field.name` in `serializeBoardForAi` + `SearchOverlay`), 1.5 (`renameBoardFn` UI, `ShareDialog` fix + reuse in `TopBar`, `AlertDialog` delete confirm), 1.7 (Vitest `isolate: false`).
3. **Performance & bundle pass (2 PRs):** 2.1 (lazy panels + Rolldown `codeSplitting`), 2.2 (`BlockShell` `React.memo` + ref-backed drag hot path + `$boardId.tsx` split).
4. **Data & AI depth pass (2 PRs):** 2.4 (Zod validators + batched TanStack DB mutations + loader `ensureQueryData`), 2.3 (`board_query_blocks` + `board_traverse_graph` + transactional AI mutations), 2.5 (Drizzle `db:migrate` journal + auth rate limiting/transactions), 2.6 (full block context menu).
