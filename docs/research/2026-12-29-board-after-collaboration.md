# Board after collaboration · 2026-12-29

Local source review at `d3116aa`. The [roadmap](../ROADMAP.md#L193) still lists collaboration as future work. The [board route](../../src/routes/boards/$boardId.tsx#L1145) now mounts live collaboration. These priorities reflect code inspection only. User impact and production load remain unmeasured.

## 1. Make interruptions visible

On stream failure the client clears peers. An empty room and a disconnected room then look alike. On reconnect, the client schedules refreshes for all tables before those reads finish. The entire presence overlay is hidden from assistive technology. [Stream and overlay](../../src/components/canvas/Collaboration.tsx#L38)

Add a visible, accessible status outside the overlay. Distinguish reconnecting, catching up and failed refresh. Keep save errors separate. Offer retry and a way back to Boards if access is denied. Test with two sessions by disconnecting one, editing in the other and checking that the returning session sees the change before reporting success. Extend the [remote update test](../../src/components/canvas/Collaboration.test.tsx#L11) and retain [revocation coverage](../../src/lib/collaboration/rooms.server.test.ts#L15).

**Follow-up from browser QA.** The branch now displays interruption and
catch-up messages, retries failed streams and returns revoked users to Boards.
In a two-account check, an editor reconnected and saw the block created during
the interruption. Next, distinguish unsaved local changes from sync delays.

## 2. Keep Tier 3.3 private

The [product-first decision](../DECISIONS.md#L126) requires proven reuse before committing to a public API. [Layout](../../src/lib/canvas/layout.ts#L29) already computes movement, alignment and distribution from rectangles with [behavior tests](../../src/lib/canvas/layout.test.ts#L19). [Geometry](../../src/lib/canvas/geometry.ts#L1) depends on a local vector type. These are good candidates for a small internal trial. The [block collection](../../src/collections/blocks.ts#L1) still couples schemas, server functions, caching and tab identity.

Wait for a second real consumer. Have it import only the math and types, run the existing tests without app aliases or server setup, and use the shared operations to define the export surface. Leave persistence, presence and route UI in the app.

## 3. Measure before adopting ElectricSQL

The [room registry](../../src/lib/collaboration/rooms.server.ts#L11) lives in process memory. [Remote notices](../../src/components/canvas/Collaboration.tsx#L38) coalesce for 60 ms and invalidate board/table queries. A single block edit can therefore trigger a [board-wide block read](../../src/collections/blocks.ts#L24). Reconnection refreshes [six collections](../../src/collections/index.ts#L10).

- **Multiple servers.** Route two editors to different processes and verify convergence. If notices fail to cross processes, compare shared event delivery with a durable sync service. Presence alone calls for shared transient messaging.
- **Expensive refreshes.** Record bytes per remote edit, database reads and p95 time to visible change by board size and peer count. Pilot incremental sync if repeated full reads exceed the agreed latency or cost budget.
- **Pilot gate.** Start with blocks. Compare against the current query adapter under the same workload. Require board isolation, access revocation, recovery after missed changes and no duplicate optimistic writes. Preserve [board authorization](../../src/lib/collaboration/events.server.ts#L26) and verify reconciliation against the [batch writer](../../src/collections/batch-writer.ts). Keep cursors and drag previews on the [separate presence path](../../src/components/canvas/Collaboration.tsx#L81).
