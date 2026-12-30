English | [简体中文](RUNTIME_CONCURRENCY_REFACTOR.zh-CN.md)

# Summon Bot Runtime Concurrency & Stability Refactor (Final Streamlined Plan)

**Status**　Finalized after first-principles review and ready for direct implementation. Covers local Web, Windows / macOS Tauri desktop, iOS, and Android, targeting two real field failures: **"Temporarily unable to sync this conversation"** and **"History memory consolidation failed"**.

> **Core decision: do not split Gateway into 5 resident thread roles, and do not build mirrored sync views or parallel permission layers.**  
> Keep the existing Web + Gateway two-service layout and a single authoritative Gateway event loop (HTTP/SSE + fast sync reads + async model streams + business control). Solve the real causes directly: (1) **eliminate the N+1 queries, synchronous stalls, and transport-error classification gaps in code**, and (2) **add 1 tiny stateless read-only SQLite compute worker (`worker_threads`)** solely for heavy read-only context/FTS/backlink scans so heavy context assembly can never starve client sync or model WebSockets.

---

## 1. First-Principles Audit of v3: Over-Engineering Cut from the Plan

Although the previous 104 KB draft withdrew its 5-child-process proposal on paper, it repackaged the same distributed architecture into **5 resident Worker Thread roles inside Gateway** (Network + Sync Reader + Model Transport + Business + Compute Pool), retaining six classic over-engineering traps:

| v3 proposal | First-principles assessment | Final decision |
| --- | --- | --- |
| **Network main thread vs. Business thread split (M4)** | Node's `node:http`, SSE, and async I/O already run non-blocking on libuv. Only synchronous CPU/SQLite bursts block HTTP. Forcing 80+ API routes, streaming uploads/downloads, webhooks, SecretBroker, and drain control through a custom cross-thread RPC bridge adds full-path serialization hops for near-zero gain | **Cut.** Keep HTTP/SSE and business control on the same event loop (0 extra thread hops) |
| **Dedicated Sync Read thread + mirrored Sync View + unidirectional push + new "status unconfirmed" client state (M3)** | `buildState` and `readRoom` read both SQLite and live in-memory runtime state (`activities`, `suspendedRuns`, `liveConversationIds`, `inference_speed`, `engines`). Moving them to another thread invents an in-process CQRS eventually-consistent mirror, push coalescing, reconnect snapshots, and protocol changes across all 4 clients—to save a few milliseconds once N+1 bugs are fixed | **Cut.** Read authoritative SQLite + in-memory runtime state directly on the main loop; zero state mirrors, zero breaking client protocol changes |
| **Dedicated Model Transport thread + bidirectional backpressure & disk spill (M2 / 7.3)** | Model HTTP/SSE/WebSocket I/O in Node is already fully asynchronous. The 15:39 and 16:14 drops strongly correlated with 47s and 140s event-loop freezes in `findResourceBacklinks`. Splitting tightly coupled `beforeFetch`, `ConnectionRateQueue`, `nativeSearch`, `recordUsage`, and OAuth/Vault hooks across an IPC stream exists only to survive stalls that should not exist | **Cut.** Remove the event-loop freeze and fix transient transport error classification (including mid-stream HTTP 200 SSE drops) + compression retries |
| **Parallel read-only permission store in Compute threads + cross-thread re-auth ceremonies** | Passing principal identities across threads and maintaining a second read-only implementation of `visibility` / `MessageAccess` duplicates security logic and invites drift | **Cut.** The read-only worker performs raw SQLite candidate scans only (no credentials, no auth decisions); the main thread runs the single existing permission checks |
| **M0 9-layer, 50+-field monotonic-clock tracing subsystem** | Building an observability framework before fixing verified root causes delays impact and adds maintenance burden | **Cut.** Keep concise, structured diagnostics at real failure points only |
| **Multiple persistent reverse-index tables with dual-write sync** | Two SQLite partial indexes on `platform-files` / `platform-file-revisions` plus a mathematically equivalent in-memory prefilter cut 7,637 queries down to 0–3 with zero dual-write staleness risk | **Cut.** Use SQLite partial indexes + exact candidate prefiltering |

---

## 2. Verified Root Causes in Code

### 2.1 Why clients frequently show "Temporarily unable to sync this conversation"

1. **51s–140s event-loop freezes (primary culprit)**: `findResourceBacklinks` (`capabilities/platform/resource-unified-search.mjs`) iterates over every `visual-shelf` record and calls `getVisualShelfSummary` → `resolveLinkedKeys` (`capabilities/platform/visual-shelf.mjs`) *before* checking whether the shelf matches the input refs. Each workspace shelf triggers two unindexed `json_extract` full scans over `platform-files` and `platform-file-revisions` plus repeated full-table `json_each` scans in `MessageAccess.attachmentRooms` (7,637 queries for 4 input refs and 0 hits).
2. **Pagination re-running full packet assembly**: `CognitionResolver.handleSessionQuery` (`capabilities/platform/cognition-resolver.mjs`) invokes full `assembleWorkerPacket` for `op: 'messages'` and `op: 'attachments'`, redoing FTS, decisions, and backlinks on every page.
3. **Sync read & 500ms tick N+1 amplifiers**:
   - `ProjectWorkspaces.roomWorkspaces` / `ensureRoomWorkspace`: every `GET /api/state` runs 4× `mkdirSync` + `realpathSync` + a full `platform-workspaces` scan per room.
   - `DeliveryEvents.listRoomTimeWakeups`: `buildState` scans and sorts all active time wakeups once per room (`G × W`).
   - `execution-queries.mjs` `roomLiveViews`: re-reads every `liveConvIds` conversation record from SQLite inside every room loop.
   - `activity-routes.mjs` / `tasks.mjs` / `task-records.mjs`: `buildState` loads full `taskHandoffs` (with per-message Bot lookups) only to discard them in `slimTaskSummary`; single-room `readRoom` omits shared `activeSessions` and `openPromptsByRoom`; `mandates` and `tensions` are scanned redundantly.
   - `inference-speed.mjs` / `speed-panel.mjs`: creates `inference_speed_room` index but calls full-table `store.list`; panel rendering scans engines twice.
   - `cognition-packet.mjs` / `cognition-decisions.mjs` / `cognition-questions.mjs`: reads room decisions twice per packet via full-table scans instead of indexed SQL predicates.
   - `delivery.mjs`: `queueEvent` re-reads `platform-bots` per wakeup rule.
   - `room-notifications.mjs` / `attention-scheduler.mjs` / `cognition-results.mjs` / `inference-speed.mjs`: 500ms ticks scan every unarchived room's latest message, all subscriptions, and all quota watchpoints.
   - `project-workspaces.mjs` `writeRoomDocAtomic`: blocks the event loop up to 300ms with `Atomics.wait` during Windows rename retries even though the function is already `async`.
4. **Frontend sync patch rejection & broken retry backoff**:
   - `web/frontend/cache.js` omits `'inference_speed'` from `valuePaths.room`, causing room deltas containing speed updates to throw `unknown_sync_field` and fall back to cursor-less full reloads; `applyTaskChanges` performs `O(N²)` linear task lookups.
   - `web/frontend/app/room-data.js` schedules a 1500ms retry on failure, but `finally` immediately calls `scheduleRoomRead(0)` whenever `entry.again` is set, defeating backoff.

### 2.2 Why "History memory consolidation failed" occurs

1. **Event-loop freezes starving active model streams**: 47s–140s stalls halt WebSocket heartbeats and SSE draining, triggering `WebSocket error` and 120s `stream-idle` timeouts.
2. **Transient DNS/WebSocket drops misclassified as non-retryable (immediately suspending the room)**:
   - `bot/src/agent/provider-settings.mjs` omits `ENOTFOUND` from `transientNetworkCodes`.
   - `bot/src/agent/provider-transport.mjs`: SDK-level WebSocket/network failures bypass `createFetch`'s catch block, leaving `state.transportFault` undefined so `recordFailure` exits early without setting `transportFailure.retryable = true`.
   - A single transient DNS glitch or WebSocket disconnect during history compression therefore skips `model_transport_interrupted` retry, throws 409 `room_summary_incomplete`, immediately suspends the room run, and prematurely relays finished work receipts to Summon DM.
3. **Coarse-grained background consolidation (`room_dream` · `consolidate`) conflict handling**:
   - `dream-consolidation.mjs` drops *all* `project_memory_ops` whenever *any* single L2 archive write conflicts, even if unrelated slots do not reference the failed file.
   - `dream-archives.mjs` / `room-dreamer.mjs` fail to distinguish clean unrelated merges from genuine same-topic conflicts and emit a plain `room_dream.completed` event even on partial failures.

---

## 3. Final Target Architecture (Main Event Loop + 1 Stateless Read-Only Worker)

```text
Existing Tauri host (unchanged)
├─ Web server (unchanged)   Static assets, local proxy, relay connector, SSE
└─ Gateway server (single authoritative process)
   ├─ Main event loop       HTTP/SSE + fast sync reads + async model streams + platform/Bot/exec control + single SQLite writer
   └─ 1 Read-Only Worker    capabilities/platform/read-worker.mjs (worker_threads, DatabaseSync readOnly:true)
                            Heavy read-only SQLite scans only (packet room messages, FTS5, backlink candidates)
                            Zero credentials, zero auth decisions, zero writes, zero mirrored state
```

### Actual Cross-Thread Hops per User Action

| User action | Execution path | Thread hops | Added auth |
| --- | --- | ---: | --- |
| Open room, paginate, global/room incremental sync | Main event loop directly (short read queries after N+1 fixes) | **0** | None |
| Send message, stop, revoke authorization | Main event loop short transaction | **0** | None |
| Chat, history compression, dream model streaming | Main event loop native async I/O | **0** | None |
| Open work engine / rebuild worker packet | Main → Read-Only Worker candidate scan → Main single-source permission check & `beforeSubmit` | **1** | None |

---

## 4. Implementation Scope

### Module A: Backlink N+1 Fix, Light Pagination & Stateless Read-Only Worker
1. **Partial SQLite indexes** (`files_by_origin`, `file_revisions_by_origin` in `capabilities/filesystem/files.mjs`; `records_message_with_attachments` in `capabilities/chatroom/message-index.mjs` + `message-access.mjs`; `cognition_decisions_room`, `open_questions_room_status`, and `cognition_claims_type_status` in `capabilities/platform/cognition-store.mjs`).
2. **Prepared-statement caching & lossless candidate prefiltering** in `capabilities/platform/visual-shelf.mjs` and `capabilities/platform/resource-unified-search.mjs` (`findResourceBacklinks` prefilters candidate shelves in memory for both direct and multi-image `target_refs` reverse links before touching `getVisualShelfSummary`, plus per-call permission memoization).
3. **Stateless read-only compute worker** (`capabilities/platform/read-worker.mjs`) dispatching one active query at a time with a local FIFO queue and lossless data-only prefiltering (`packet_db_data` and `search_db_data`: room messages, FTS5 with error propagation, candidate `claims` / `preferences` / `work_cases`, room `decisions` / `open_questions`, and candidate `visual-shelf` rows) so only small candidate sets cross IPC for main-thread permission filtering. On timeout or active cancellation in real file-backed DBs, terminates and recycles the worker ONLY for that active request (never failing queued unrelated callers and never falling back synchronously onto the main event loop); queued cancellations drop out before touching SQLite; only `:memory:` stores run in-process. Shared across work-engine packet/search (`cognition-packet.mjs`, `cognition-resolver.mjs`, `execution-opening.mjs`, `execution-input.mjs`, `executions.mjs`) as well as main-chat and background reflection search (`bot/src/context/prompt-attention.mjs`, `bot/src/runtime/reflection-run.mjs`), with post-await verification of live session authority, `stop_epoch`, synced `call`/`session` `goal_revision`, and frozen `handleSessionQuery` revision labels. Decouple `handleSessionQuery` `messages` and `attachments` ops from full packet assembly.

### Module B: Gateway Sync, Polling N+1 & Sync-Sleep Elimination
1. Read-only `describeRoomWorkspaces` in `project-workspaces.mjs` & `chatroom/service.mjs` (no `mkdirSync`/`realpathSync` on reads) + async sleep in `writeRoomDocAtomic`.
2. Batch `listAllRoomTimeWakeups()` in `delivery-events.mjs` + shared reuse in `activity-routes.mjs`, `room-routes.mjs`, `task-views.mjs`, `execution-queries.mjs`, `tasks.mjs`, `task-records.mjs` (`slimTasks` skips `taskHandoffs` on global state; per-call Bot name cache).
3. Indexed queries in `inference-speed.mjs`, single engine scan in `speed-panel.mjs`, indexed SQL filters in `cognition-decisions.mjs` / `cognition-questions.mjs` / `cognition-results.mjs`, Bot lookup cache in `delivery.mjs`, and lightweight gating on 500ms tick sweeps in `room-notifications.mjs` and `attention-scheduler.mjs`.

### Module C: Frontend Sync Cache & Retry Backoff
1. Add `'inference_speed'` to `valuePaths.room` & `snapshotValid` and use `Map` in `applyTaskChanges` (`web/frontend/cache.js`).
2. Enforce per-room exponential backoff in `web/frontend/app/room-data.js` so `entry.again` never overrides an active failure backoff with `0ms`.

### Module D: Model Transport Classification & Compression Recovery
1. Add `'ENOTFOUND'` to `transientNetworkCodes` (`bot/src/agent/provider-settings.mjs`).
2. Classify SDK/WebSocket, mid-stream HTTP 200 SSE drops, and premature EOF (`stream-truncated`) errors (strictly excluding 4xx/auth/quota errors) as retryable `transportFailure` (`bot/src/agent/provider-transport.mjs`, `bot/src/agent/provider.mjs`): ordinary turns retry only before visible output/tool calls, while side-effect-free history compression (`purpose === 'compression'`) may also discard partial unsaved summaries and retry automatically instead of prematurely suspending the room.

### Module E: Lossless Background Memory Consolidation Merge
1. Reuse the single authoritative `normalizeTopicSlug` / `tryNormalizeTopicSlug` from `capabilities/memory/store.mjs` across `room-dreamer.mjs` and `dream-consolidation.mjs` (deleting duplicate normalizers); check both `op.topic` and `op.replaces` targets for concurrent edits and distinguish clean merges from true conflicts (`conflicted_topics`).
2. Enforce strict lossless L2→L1 guards in `bot/src/runtime/dream-consolidation.mjs` and `dream-archives.mjs`: when any L2 archive fails, block all removals, replaces, and overwrites of existing slots (allowing only pure new additions that do not point to a failed archive), surface `rejected` ops from `mutateMemory`, record `deferred_topics`, emit `room_dream.partial` with exact failure metadata, and feed `previous_partial_retry` into the next pass on the updated disk files so already-persisted edits remain intact.

---

## 5. Invariants & Verification Reference

- Preserve the single production runtime, single `SUMMON_DATA_ROOT`, and existing client APIs without adding ports, daemons, or compatibility shims.
- Uphold the empower-not-constrain rule: zero natural-language/length heuristics, zero silent truncation, full cross-room knowledge and engine capability intact.
- If verification is later requested, select targeted cases from [TEST_SELECTION.md](../tools/replay/TEST_SELECTION.md).
