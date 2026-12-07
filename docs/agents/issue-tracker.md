# Issue tracker (GitHub)

Issues live at `github.com/kho-ja/board`, published with the `ready-for-agent` label. Numbering is offset from the wayfinder tickets by one: issue #N corresponds to wayfinder ticket N+1 (ticket 01 was resolved before the issues were published and has no issue). See `docs/wayfinder-map.md` for the full frontier and resolutions log; close the remote issue when its local ticket closes.

## Closing a ticket

A ticket may be recorded resolved only after every item below is observed, not claimed:

1. `git log -1 --oneline` shows the commit that carries the fix; cite that SHA in the resolutions-log entry.
2. Local ticket status, resolutions log, remote issue, and any docs describing the changed behavior (grep the spec and map for stale wording) are all updated.
3. `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build`, and `npm run check:wayfinder` all pass before the commit lands (pre-commit runs lint-staged, typecheck, and tests; CI runs the full set).

## Stacked PRs

When opening stacked PRs, either retarget each PR's base to `main` as the bottom merges, or merge only the top-of-stack PR into `main` once. Prune merged local branches afterward.

## Tooling note

On Windows/PowerShell, quote any path containing `$` (e.g. `'src/routes/boards/$boardId.test.ts'`) or the shell expands it as a variable.
