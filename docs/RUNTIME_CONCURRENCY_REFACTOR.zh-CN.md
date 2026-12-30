[English](RUNTIME_CONCURRENCY_REFACTOR.md) | 简体中文

# Summon Bot 运行时并发与稳定性改造方案（最终精简版）

**状态**　第一性原理审查后定稿并直接落地实施。覆盖本机 Web、Windows / macOS Tauri 桌面端、iOS 和 Android，面向「暂时无法同步此会话」与「历史记忆整理失败」两个核心现场故障。

> **核心结论：不拆 5 种常驻线程，不造跨线程同步视图与平行权限层。**  
> 保留现有 Web + Gateway 双进程与单一权威主线程（HTTP/SSE + 同步读 + 模型异步流 + 业务控制），只做两件直击根因的事：① **根治源码里的 N+1 扫描、同步卡顿与断流分类缺陷**；② **引入 1 个极简无状态只读 SQLite 计算 Worker（`worker_threads`）**，仅把重型只读上下文/全文检索/资料反查移出主事件循环，彻底切断重计算对客户端同步和模型 WebSocket 的影响。

---

## 1. 对上一版方案（v3）的第一性原理审查：哪些「过度设计」必须砍掉

上一版 104KB 方案虽然名义上撤回了“5 个常驻子进程”，但实质上把同一套分布式架构换皮成了 **Gateway 内 5 种常驻线程角色**（网络主线程 + 同步读线程 + 模型通信线程 + 业务线程 + 计算线程池），仍然残留六类典型的过度设计：

| v3 残留设计 | 第一性原理审视 | 最终决策 |
| --- | --- | --- |
| **网络主线程 vs 业务线程拆分（M4）** | Node.js 的 `node:http`、SSE 与异步 I/O 本身运行在 libuv 非阻塞层；唯一会卡住 HTTP 的是主循环上的同步 CPU / 同步 SQLite 扫描。把 80+ 路由、流式上传下载、Webhook、SecretBroker、排空控制全部塞过一层自造的跨线程 RPC 桥，平白多出全链路序列化交接，收益趋近于零 | **砍掉**。网络接入与业务控制留在同一个主事件循环，0 次额外跨线程交接 |
| **独立同步读线程 + 可重建同步视图 + 业务单向推流 + 四端新增「运行状态待确认」（M3）** | `buildState` / `readRoom` 同时读取 SQLite 与内存实时态（`activities`、`suspendedRuns`、`liveConversationIds`、`inference_speed`、`engines`）。拆到另一条线程等于在单机进程里自建 CQRS 最终一致性镜像、推流合并协议、失联补快照，还要改四端协议。修完 N+1 后一次读请求仅几毫秒，根本不值得引入状态分裂 | **砍掉**。主线程直接读取权威数据与实时内存态，零状态镜像、零四端破坏性协议变更 |
| **独立模型通信线程 + 双向流控/背压/落盘溢出（M2 / 7.3）** | 模型 HTTP / SSE / WebSocket 底层 I/O 在 Node 中本就全异步非阻塞。15:39 与 16:14 的断流与主线程被 `findResourceBacklinks` 卡顿 47 秒和 140 秒高度相关。把紧耦合 `beforeFetch`、`ConnectionRateQueue`、`nativeSearch`、`recordUsage`、OAuth/Vault 的 `ModelProvider` 撕成双向 IPC 管道，是为了给一个不该存在的阻塞擦屁股 | **砍掉**。消除主线程阻塞 + 补齐传输断流（含 HTTP 200 SSE 中途断流）分类与压缩自动重试即可治理 |
| **计算层重建平行只读权限仓储 + 多重跨线程版本复核仪式** | 跨线程传主体身份、另写一套只读 `visibility` / `MessageAccess` 权限判断、维护多套游标与流中撤权通知，既重复代码又容易出现权限漂移 | **砍掉**。只读 Worker 只负责纯 SQLite 候选扫描，不碰凭据、不做鉴权；权限判定 100% 复用主线程现有唯一实现 |
| **先建 M0 跨 9 层、50+ 字段、T0–T3 单调时钟追踪系统** | 治病之前先建监控大楼，拖慢落地并制造额外复杂度 | **砍掉**。只在关键故障点保留清晰、轻量的错误码与状态字段，不造独立追踪框架 |
| **为反查新建多张持久化反向关系表 + 双写同步维护** | 在 `visual-shelf` 与 `platform-files` 上加两个 SQLite 部分索引 + 数学等价的候选预筛，即可将 7,637 次查询降为 0~3 次，完全无需维护易漂移的双写关系表 | **砍掉**。用 SQLite 索引 + 内存预筛，100% 保持原语义且零双写风险 |

---

## 2. 根因清单（直接对应源码事实）

### 2.1 为什么客户端频繁报「暂时无法同步此会话」

1. **51 秒–140 秒事件循环锁死（头号元凶）**：`findResourceBacklinks`（`capabilities/platform/resource-unified-search.mjs`）遍历全库 `visual-shelf` 记录时，在比对输入引用之前就对每个架子调用 `getVisualShelfSummary` → `resolveLinkedKeys`（`capabilities/platform/visual-shelf.mjs`），每次对 `platform-files` 和 `platform-file-revisions` 各做一次无索引 `json_extract` 全表扫，并反复触发 `MessageAccess.attachmentRooms` 的全库消息 `json_each` 扫描。仅 4 个输入引用就触发 **7,637 次 SQL 扫描**，将 Gateway 单线程锁死 51–140 秒。
2. **回查翻页重复触发完整组包**：`CognitionResolver.handleSessionQuery`（`capabilities/platform/cognition-resolver.mjs`）中 `op: 'messages'` 与 `op: 'attachments'` 每次翻页都重新调用完整的 `assembleWorkerPacket`（重复跑 FTS + 决策 + 反查）。
3. **同步读与 500ms 轮询的 N+1 放大器**：
   - `ProjectWorkspaces.roomWorkspaces` / `ensureRoomWorkspace`：每次 `GET /api/state` 投影每个群都会执行 4 次 `mkdirSync` + `realpathSync` + 全表查 `platform-workspaces`。
   - `DeliveryEvents.listRoomTimeWakeups`：`buildState` 逐群全表扫描并排序全部定时唤醒。
   - `execution-queries.mjs` `roomLiveViews`：逐群重复查询 `liveConvIds` 对应的每条对话记录。
   - `activity-routes.mjs` / `tasks.mjs` / `task-records.mjs`：`buildState` 展开所有任务的 `taskHandoffs`（含逐条查 Bot）随后在 `slimTaskSummary` 全部丢弃；单群 `readRoom` 未复用 `activeSessions` 与 `openPromptsByRoom`；`mandates` 与 `tensions` 重复全表扫描。
   - `inference-speed.mjs` / `speed-panel.mjs`：建了 `inference_speed_room` 索引却仍 `store.list` 全表扫；展开面板时扫描两遍引擎目录。
   - `cognition-packet.mjs` / `cognition-decisions.mjs` / `cognition-questions.mjs`：同一个工作包扫两遍全库决策表；查询均未下推 SQL 过滤条件。
   - `delivery.mjs`：`queueEvent` 内逐条唤醒规则重复 `store.get('platform-bots', ...)`。
   - `room-notifications.mjs` / `attention-scheduler.mjs` / `cognition-results.mjs` / `inference-speed.mjs`：每 500ms tick 都遍历全群最后消息、全表扫订阅和额度观察点。
   - `project-workspaces.mjs` `writeRoomDocAtomic`：Windows 重命名重试使用 `Atomics.wait` 同步卡死主线程最高 300ms（而函数本身已是 `async`）。
4. **前端增量补丁误拒与退避失效**：
   - `web/frontend/cache.js` 的 `valuePaths.room` 漏了 `'inference_speed'`，房间加速状态一变即触发 `unknown_sync_field` 丢弃补丁并退化为无游标全量重拉；`applyTaskChanges` 对数组做 `O(N²)` 线性查找。
   - `web/frontend/app/room-data.js` 同步失败后安排 1500ms 退避，但 `finally` 中 `if (entry.again) scheduleRoomRead(0)` 立即以 0ms 重发，直接击穿退避形成请求风暴。

### 2.2 为什么出现「历史记忆整理失败」

1. **主线程卡死连带击穿模型连接**：47 秒与 140 秒同步冻结期间，Node 无法收发 WebSocket 心跳与流数据，直接引发 `WebSocket error` 和 120 秒 `stream-idle` 超时。
2. **短暂断网 / WebSocket 断流未被判为可重试（直接挂起原群）**：
   - `bot/src/agent/provider-settings.mjs` 的 `transientNetworkCodes` 漏了 `ENOTFOUND`。
   - `bot/src/agent/provider-transport.mjs` 中，SDK 内部抛出的 WebSocket 断流或网络错误不经过 `createFetch` 的 catch，导致 `state.transportFault` 为 `undefined`，`recordFailure` 在 `if (!phase) return;` 提前返回、未标记 `transportFailure.retryable = true`。
   - 压缩调用遇到一次 DNS 抖动或 WebSocket 中断时，因此无法触发 `model_transport_interrupted` 自动重试，而是抛 409 `room_summary_incomplete` 直接将原群挂起（`suspended`），并把已完成的工作回执提前转交私聊。
3. **后台记忆整理（`room_dream` · `consolidate`）并发冲突处置过粗**：
   - `dream-consolidation.mjs` 中只要任意一篇 `knowledge_updates` 或 `room_doc_updates` 写入冲突，就一刀切放弃整批 `project_memory_ops`（即便绝大多数槽位并未指向失败归档）。
   - `dream-archives.mjs` / `room-dreamer.mjs` 在部分冲突发生后未记录具体冲突槽位与失败列表，也未区分“部分成功待续做”与“全部完成”，却仍发出普通的 `room_dream.completed` 事件。

---

## 3. 最终目标架构（极简双层：主事件循环 + 1 个无状态只读计算 Worker）

```text
现有 Tauri 托管（不变）
├─ Web 服务（不变）         静态资源、本机代理、中转转发、SSE
└─ Gateway 服务（保留单一权威主进程）
   ├─ 主事件循环             HTTP/SSE + 快速同步读 + 模型异步流 + 平台/Bot/执行器业务控制 + 唯一 SQLite 写连接
   └─ 1 个无状态只读 Worker  capabilities/platform/read-worker.mjs（worker_threads，DatabaseSync readOnly:true）
                             仅承担重型只读 SQLite 扫描（工作包消息加载、FTS5、资料反查候选）
                             零凭据、零鉴权、零写库、零状态镜像；权限判定统一回主线程复用唯一实现
```

### 每次用户操作的真实跨线程交接次数

| 用户操作 | 执行路径 | 跨线程交接 | 新增鉴权 |
| --- | --- | ---: | --- |
| 打开会话、翻页、全局/单群增量同步 | Gateway 主事件循环直接读取（修复 N+1 后走短只读查询） | **0 次** | 无 |
| 发送消息、停止、撤销授权 | Gateway 主事件循环短事务提交 | **0 次** | 无 |
| 模型对话、历史压缩、后台整理收流 | Gateway 主事件循环原生异步 I/O | **0 次** | 无 |
| 启动工作引擎 / 纠偏重建工作包 | 主线程 → 只读 Worker 扫描候选 → 主线程唯一权限过滤与 `beforeSubmit` | **1 次** | 无 |

---

## 4. 完整修改清单（按模块落地）

### 模块 A：根治反查 N+1、分页重算与无状态只读 Worker 隔离
1. **SQLite 关键部分索引**（零双写、零新表）：
   - `capabilities/filesystem/files.mjs`：新增 `files_by_origin`（`platform-files` 按 `source_ref.workspace_id, source_ref.path, updated_at DESC`）和 `file_revisions_by_origin`（`platform-file-revisions` 同结构）。
   - `capabilities/chatroom/message-index.mjs` + `message-access.mjs`：新增 `records_message_with_attachments` 部分索引，只扫描实际含附件的消息，并将 `attachmentRooms` 加上对应过滤谓词以命中索引。
   - `capabilities/platform/cognition-store.mjs`：新增 `cognition_decisions_room`、`open_questions_room_status` 与 `cognition_claims_type_status` 部分索引。
2. **数学等价的候选预筛 + Prepared Statement 复用**：
   - `capabilities/platform/visual-shelf.mjs`：用 `WeakMap<db, stmts>` 缓存 `resolveLinkedKeys` 的 prepared statements，消除每次调用重编译 SQL。
   - `capabilities/platform/resource-unified-search.mjs`：重构 `findResourceBacklinks`，先在内存中根据 `exactKeys` 精准筛出可能命中的 `visual-shelf` 候选（含直接命中与多图 `target_refs` 关联的反向链接，100% 等价原语义、不漏多图与历史版本），仅对命中的极少数架子调用 `getVisualShelfSummary`，同时在单次调用内复用 `canReadRef` / `canReadRoom` 判定缓存。
3. **无状态只读计算 Worker（`capabilities/platform/read-worker.mjs`）**：
   - 使用 Node `worker_threads` + `DatabaseSync(dbPath, { readOnly: true })`（WAL 并发只读），仅执行纯只读数据收集（`packet_db_data` 与 `search_db_data`：房间原始消息、FTS5 排名并透传检索错误、经无损数据条件预筛后的 `claims`/`preferences`/`work_cases` 候选、同群 `decisions`/`open_questions`、预筛后的 `visual-shelf` 反查候选），仅将极少数候选传回主线程做唯一权限过滤。
   - 队列逐条派发：仅 `:memory:` 测试库走同构主线程路径；正式文件库下若当前活跃请求超时或被中止，只销毁重建 Worker 并拒掉该单条请求，**严禁回落主线程重算，也不连带打死其他排队请求**；排队中取消则直接出队；`closeGateway()` 时干净 `terminate()`。
   - `capabilities/platform/cognition-packet.mjs` + `cognition-resolver.mjs` + `execution-opening.mjs` + `execution-input.mjs` + `executions.mjs` + `bot/src/context/prompt-attention.mjs` + `bot/src/runtime/reflection-run.mjs`：工作引擎启动/纠偏/回查（含 `packet`、`messages`、`attachments`、`search`）以及主对话上下文与后台反思检索全部复用同一 Worker；在异步返回后复核实时会话授权、`stop_epoch` 与 `goal_revision`，重算新版时同步更新 `call.goal_revision` 与 `session.goal_revision` 确保产物回执口径一致，并冻结 `handleSessionQuery` 本次查询的 `goal_revision` 标签。

### 模块 B：消除 Gateway 同步与 500ms 轮询 N+1 + 去除同步睡眠
1. `capabilities/platform/project-workspaces.mjs` + `capabilities/chatroom/service.mjs`：
   - 新增只读描述方法 `describeRoomWorkspaces(room, registeredMap)`，供 `projectRoom` 等读路径使用：绝不在读请求里调用 `mkdirSync` / `realpathSync`，空 `attached_workspaces` 直接返回空数组，传入共享 `registeredMap` 避免逐群扫表。
   - 将 `writeRoomDocAtomic` 中的 Windows `Atomics.wait` 同步睡眠改为非阻塞 `await sleep(ms)`。
2. `capabilities/platform/delivery-events.mjs` + `capabilities/platform/task-views.mjs`：
   - 新增 `listAllRoomTimeWakeups()`（单次 SQL 按房间分组），`buildState` 预取一次并放入 `shared.wakeupsByRoom`，单群路径直接按房间条件过滤，彻底消灭 `G × W` 扫描。
3. `capabilities/platform/execution-queries.mjs` + `capabilities/gateway/activity-routes.mjs` + `capabilities/gateway/room-routes.mjs`：
   - `buildState` 预加载 `liveConversationsById`、`registeredWorkspacesById`、`wakeupsByRoom`、`openPromptsByRoom`、`roomTasksByRoom`，并通过 `slimTasks: true` 跳过全局态根本不会用到的 `taskHandoffs` SQL 查询；复用单次 `listMandates()` 与已投影房间列表，避免重复枚举房间与全表扫描。
   - `readRoom` 补齐 `shared`（`activeSessions`、`openPromptsByRoom`、`liveConvIds`），避免单群每个任务重复拉取活跃会话和待确认列表。
4. `capabilities/platform/tasks.mjs` + `capabilities/platform/task-records.mjs`：
   - `buildWorkState` 支持 `slimTasks`（省略 `handoffs` 查询）并按群复用 `openPrompts`；`taskHandoffs` 在单次查询内缓存 Bot 名称映射，不再逐条查 `platform-bots`。
5. `capabilities/platform/inference-speed.mjs` + `capabilities/platform/speed-panel.mjs`：
   - `listSettings({ roomId })` 与 `listAdvice({ roomId, status })` 直接走已建好的部分索引而非全表扫。
   - `roomSpeedSummary({ includePanel: true })` 复用同一份引擎列表结果，不再重复扫描引擎目录。
6. `capabilities/platform/cognition-decisions.mjs` + `cognition-questions.mjs` + `cognition-packet.mjs`：
   - `listDecisions`、`listOpenQuestions` 使用索引 SQL 下推 `room_id` / `goal_id` / `status`；`assembleWorkerPacket` 内同群决策只取一次并复用。
7. `capabilities/platform/delivery.mjs`：
   - `queueEvent` 内按 `bot_id` 缓存本轮 `platform-bots` 读取，避免逐条唤醒规则重复查库。
8. `capabilities/platform/room-notifications.mjs` + `capabilities/platform/attention-scheduler.mjs` + `capabilities/platform/cognition-results.mjs`：
   - `checkUnansweredFallbacks` 增加轻量节流（空闲无新消息时跳过全群扫描，有新消息或每 5 秒检查一次），消除每 500ms 遍历全部未归档群的无效查询。
   - `listDueSubscriptions` 走已有 `external_subs_due` 索引直接查到期行；`listDueQuotaWatchpoints` 增加 5 秒节流（到期或状态变更时即时触发）。

### 模块 C：修复前端补丁丢弃与失败退避击穿
1. `web/frontend/cache.js`：
   - 在 `valuePaths.room` 补齐 `'inference_speed'`，并在 `snapshotValid` 中允许 `inference_speed` 为 `null` 或对象。
   - `applyTaskChanges` 先建 `Map(tasks.map(t => [t.id, t]))` 将 `O(N²)` 查找降为 `O(1)`。
2. `web/frontend/app/room-data.js`：
   - 按房间维护独立失败退避（指数退避 1.5s → 3s → 6s → 12s，上限 15s，成功后清零）；失败时 `finally` 中的 `entry.again` 不得以 `0ms` 覆盖退避计时器。

### 模块 D：修复模型断流分类与历史压缩恢复
1. `bot/src/agent/provider-settings.mjs`：将 `'ENOTFOUND'` 加入 `transientNetworkCodes`。
2. `bot/src/agent/provider-transport.mjs` + `bot/src/agent/provider.mjs`：在 `recordFailure` 中识别 SDK / WebSocket / HTTP 200 SSE 中途断开及流提前 EOF（`stream-truncated`）等瞬时传输错误（严格排除 4xx / 认证 / 额度错误）。普通对话仅在未产生可见输出或工具调用前判为可重试；对无外部副作用且未落盘的历史压缩（`purpose === 'compression'`），即便已吐出部分摘要中途断流也允许丢弃半截文本并走 `model_transport_interrupted` 自动重试，避免立刻挂起原群或提前转交已完成结果。

### 模块 E：修复后台记忆整理并发合并与状态准确性
1. `capabilities/memory/store.mjs` + `bot/src/runtime/room-dreamer.mjs`：全仓统一复用存储层唯一主题规范化函数 `normalizeTopicSlug` / `tryNormalizeTopicSlug`（删除重复实现），同时核对 `op.topic` 与 `op.replaces` 指向的旧条目在整理期间是否发生变化，准确区分可安全合并槽位与冲突槽位（`conflicted_topics`）。
2. `bot/src/runtime/dream-consolidation.mjs` + `bot/src/runtime/dream-archives.mjs`：
   - **严格无损 L2 → L1 保护**：复用 `tryNormalizeTopicSlug` 判断已有槽位；只要任意 L2 归档失败，一律禁止执行已有槽位的删除、替换或覆盖改写，仅放行不指向失败归档的纯新增槽位，确保已有细节绝不丢失。
   - 纳入底层 `mutateMemory` 返回的 `rejected` 拒绝列表，防止被拒绝条目误报成功。
   - 记录 `failed_archives`、`conflicted_topics`、`deferred_topics`、`rejected_ops` 与 `deferred_ops_count`：仅在全部无失败、无冲突、无延后时推进 `last_consolidate_mtime_ms` 并发 `room_dream.completed`；部分失败时发 `room_dream.partial`，已落盘的无冲突条目与归档保留在磁盘，下一轮携带 `previous_partial_retry` 提示基于最新磁盘内容补齐未完成项。

---

## 5. 不变红线与验收依据

- 保留单一本机正式环境、单一 `SUMMON_DATA_ROOT` 与现有四端接口，不新增端口、守护服务或兼容层。
- 严格遵守「赋能而非束缚」：零自然语言词表/字数预筛、零静默截断、不削减跨群知识与工作引擎能力。
- 后续若由用户明确要求验证，可按 [按改动选择回放](../tools/replay/TEST_SELECTION.zh-CN.md) 选择对应场景核对。
