[English](PROJECT_ROOM_GOVERNANCE.md) | 简体中文

# Summon Bot 正式项目群的分工、监制与进度

**实施稿 · 2026-12-31 · 已合入 0.9.71**　本文改动已完成实现。

## 一分钟看完

**让 Summon 退出日常制作、以接近用户的视野做唯一项目主控；让单群张力监制低频从最终目标重评进度、且只向本群 Summon 纠偏；让正式目标真正单一写入、展示层回归纯展示；彻底删除全部来源的重复法条软提醒。**

| 改动 | 这次改什么 | 明确不做 |
| --- | --- | --- |
| **1 · SuperBot 减负与视野** | Summon 退回统筹、组队、取舍和交付；公开消息自动入快读；新发内部单 `@Summon` 直达主控，带 `reply_to` 的单 `@Summon` 交快读判断，其余内部交接不唤醒；堵住快读与主对话的折叠 `details` 注入入口；共用 `living-memory` 压缩前直接排除纯内部交接并在切换时一次性重建旧摘要。 | 不拆分双份 `room-public-history` 摘要键；不要求专员额外记 `directed=true` 门槛；不禁用查证工具。 |
| **2 · 单群张力监制** | 保持逐群架构；砍掉操作/截图/普通提醒触发与施工日志灌入；修好独立停滞时钟，每轮用干净上下文从用户最终目标重评三问，不被支线完工掩盖核心能力停滞；纠偏统一经 `enqueueStewardEvent` 只发给本群 Summon，不再直写 `room-tasks`。 | 不重写跨群全局合批监制；不造代码里不存在的“依赖解除”纸面事件；不绕过 Summon 直接指挥专员。 |
| **3 · 目标单一写入与展示对齐** | 减负后的 Summon `main` 为 `room-tasks` 正式结构唯一写入者（收回 `progress` 的 `update_task` 与监制直写 `rejected_routes`），维护时机绑定到每次重要派工；延后项记入 `docs/CURRENT.md` 不混入 `rejected_routes`；去掉自动结案与 `0.45` 假进度；TaskObserver 瘦身只维护 `live_summary` 与里程碑；四端统一按真实 `steps` 计数。 | 不把 `progress` 改造成异步任务中间层；不新增任务字段（如 `next_outcome`）；不把四端任务栏扩成重型看板。 |
| **4 · 删除法条软提醒** | 按全部实际产生来源清除 `authorization_*_notice`、`proposal_rejected_notice`、`proposal_soft_notice`、`soft_gate_*` 等软提醒生成、入队与注入；明确保留真实硬边界、任务 `gate.locked` 状态、`object_decision` 异议和专员任务提报。 | 不在平台层再造“旧提议再次相关自动归并重评”机制；不删历史已处理记录。 |

仅适用于由 Summon 主持的正式项目群。个人入口、Focus 轻量主题、专员工作视野与 `progress` 快答定位保持原样。无需新服务、新模型岗位、新数据库表或新用户配置。

## 为什么从这里改

系统并不缺少监督模型，真正的问题是**注意力没分开、职责多头写入、以及历史免责提醒持续污染上下文**。当工作 Bot、主控和监制在不同频率下都在检查局部做得对不对，团队很容易持续忙碌，主线却原地踏步。

以下 SZZC 重构群统计（北京时间 2026-12-30 建群至 12-31 10:08 前）只用作问题诊断依据：

- **消息污染**：692 条记录中 576 条是内部消息；344 条专员内部交接里有 342 条提及或回复了 Summon（其中单 `@Summon` 有 108 条，99 条同时带 `reply_to`，无回复的新发单 `@Summon` 仅 9 条）。排除 Summon 自己发言后，真正面向用户的外部公开输入仅 50 条。
- **职责越位**：Summon 主对话直接开了 53 个工作会话（含 8 个可写 AGY/Codex 会话），承担了 179 次正式任务更新中的 177 次，5 个阶段负责人字段全为空。
- **监制盯细节且越级**：升级通过后 05:45 到用户 09:01 追问同服真聊期间，监制触发了 47 次操作关注和 9 次时间关注、留下 45 轮成功调用，但 9 次时间关注全在盯局部代码与独审细节；且 12 条纠偏中有 9 条（75%）绕过 Summon 直接发给了专员。
- **进度失真**：连续 172 次任务更新把并行推进中的第 2 至 4 步压成了 `阶段 2/5`，进度条还给进行中阶段固定加 `0.45`。
- **提醒噪声**：1,378 条内部治理队列记录只有 61 种不同摘要（含 972 条 `authorization_discuss_only_notice`、215 条 `authorization_sample_only_notice`、191 条 `proposal_soft_notice`），单种最多重复 203 次，且每次执行都会重新入队并顺带唤醒监制。

改造完成后，三类角色必须形成不同的关注焦点：**工作 Bot 关心“怎样把当前工作做好”，Summon 关心“下一件最值得团队做的事是什么”，张力监制关心“团队持续这样做下去，真的会更早实现用户的最终目标吗”。**

## 1. SuperBot 退出制作，视野收敛到公开线与明确升级

### 1.1 分工与提示词对齐

正式群里 Summon 专注**定方向、做取舍、配团队、签收与交付**；具体业务制作线、工作引擎会话与常规返修由对应专员主对话直管。

- 开工或中途出现新专业缺口时，Summon 先指派已有专员，确有长期空缺再复用 `team_management` 查目录、拉人、建岗或调岗，跨端链路指定一名现有成员牵头。阶段结束按需清临时关注、调岗或移出本群（全局删除仍走既有用户授权）。
- 同步修订 [roles.mjs](../../../capabilities/bot-management/roles.mjs#L16) 与 [system-prompt.mjs](../../../bot/src/agent/system-prompt.mjs#L14) 中正式群主控与普通成员共用的指令，移除让正式群主控“发现缺陷立即自己开工作会话打回修复”的冲突引导。Summon 仍保留完整只读调查工具和用户明确指定的直接操作权，不做工具阉割或文本猜意图。
- 普通专员提示词只补一条协作原则：日常技术问题与返修直接找接手人处理，无需抄送 Summon；仅遇跨职责冲突、会改变排期的阻断或重大分歧时内部单 `@Summon`；不得为叫醒主控而把内部讨论发到前台。

### 1.2 收件与快读规则

沿用 [message-data.mjs](../../../capabilities/chatroom/message-data.mjs#L227) 的用户可见性判定。**公开即通知 Summon 进入快读**，是否发言或改派由快读与主控决定；不伪造 `@`，不改变用户看到的提及、推送和回执。

| 输入 | 正式群 Summon 默认处理 |
| --- | --- |
| 用户原话、纠偏、卡片选择、停止 | 原有直达与控制链路不变；卡片回复随原问题保留，凭据走安全句柄。用户手动回复某条明细时保留该引用原件。 |
| 专员公开的正文、附件、交付卡 | 自动通知本群 Summon 进入快读。即使消息带 `directed=true` 指向其他成员，公开消息仍给主控一份可见通知；命中多重规则按事件 ID 合并。 |
| 公开消息附带的折叠 `details` | 默认只看正文与原件入口，**快读与主对话均不自动展开**；需要裁决或用户点名时按需 `summon_read`。 |
| 仅含 `details` 的内部交接、普通回复、多人抄送 | 只投递给相关专员。即使 `reply_to` 指向 Summon 早先的派工消息，只要未单独 `@Summon` 就不唤醒它。 |
| 内部消息唯一 `@Summon` 且**无 `reply_to`**（新发裁决请求） | 直接送达主控并保留其 `details` 正文（纯内部消息无 `text`），**不以 `directed=true` 作为硬门槛**。`object_decision` 独立异议照常直达。 |
| 内部消息唯一 `@Summon` 且**带 `reply_to`**（含回执与答复） | 不直接硬推主控，交给现有 `fast_read` 判断是否需要主控介入（既拦住日常独审回复刷屏，也不漏掉关键阶段通过回执）。 |
| Summon 自己的发言 | 记为历史与承诺，不唤醒自己。 |

只调整正式群主控的默认路由与快读触发；专员协作路由、已登记等待（`wait_refs`）、独立异议和真实控制事件保持原通道。混合批次逐条判定。

### 1.3 闭环历史视角、堵住明细注入与单份纯公开摘要

为了既隔绝施工流水账、又**防止 Summon 下一轮遗忘自己的内部派工或刚处理过的私下裁决**，同时堵住会把折叠明细重新捞回上下文的入口，做四处收口：

1. **Summon 的闭环未压缩历史窗口**：在 [run-context.mjs](../../../bot/src/context/run-context.mjs#L217) 与 [fast-read-routing.mjs](../../../bot/src/runtime/fast-read-routing.mjs#L24) 组装正式群主控的近期历史（含热缓存、在途追加与重启恢复）时，保留三类消息——**用户可见消息（默认不展开折叠 `details`）、Summon 自己发出的消息、以及仅唯一提及 Summon 且经路由送达主控的内部请求**；其余纯专员内部交接跳过但正常推进读取位点，避免反复回放。发送前冲突检查 [sequenceConflict](../../../capabilities/chatroom/room-history.mjs#L129) 对主控同步对齐同一过滤集合。
2. **堵住两处自动展开 `details` 的入口**：
   - [fast-read-request.mjs](../../../bot/src/runtime/fast-read-request.mjs#L514)：对正式群主控的待评**公开消息**改为 `includeDetails: false`（仅对送达主控的 `internalOnly` 内部请求保留 `details`）。
   - [projection.mjs](../../../bot/src/context/projection.mjs#L293)（`collectRoomInputDetails`）：不再把正式群主控收到的**公开消息**被折叠的 `details` 从数据库重新取回塞进 `incomingDetails`（仍保留送达主控的 `internalOnly` 请求正文，以及用户显式引用/回复的明细原件）。
3. **共用群摘要压缩前直接排除纯内部交接，不拆双键**：仅改 `includeDetails: false` 仍会在 [projection.mjs](../../../bot/src/context/projection.mjs#L257) 留下大量 `[内部交接，按需 summon_read]` 占位行。正确做法是在 [bot/src/context/room-history.mjs](../../../bot/src/context/room-history.mjs#L160) 与 [dream-digest.mjs](../../../bot/src/runtime/dream-digest.mjs#L73) 压缩共用短期群摘要（`living-memory`）前，**先直接过滤排除 `isInternalOnlyMessage` 记录**，再对剩余公开消息使用 `includeDetails: false`。有效的内部派工和裁决长期由正式任务（`room-tasks`）、阶段备注和决策记录（`cognitionStore`）留存，不靠群聊压缩兜底；[dream-consolidation.mjs](../../../bot/src/runtime/dream-consolidation.mjs#L83) 提炼长期项目知识时保持原样，专员继续用近期完整内部消息与按需 `summon_read` 协作。**首次切换时对存量混合旧摘要按纯公开消息一次性重建**，防止旧污染沿着增量 patch 继续继承。
4. **状态注入瘦身**：[room-work-facts.mjs](../../../bot/src/context/room-work-facts.mjs#L455) 与 [room-state-summary.mjs](../../../capabilities/platform/room-state-summary.mjs#L119) 给主控保留团队职责、正式任务、当前结果、真实阻断、未决异议与用户承诺；取消自动灌入琐碎会话日志与历史软提醒。用户画像、群短期摘要和完整原始历史/文档入口照常保留。

## 2. 单群张力监制：砍碎触发、从最终目标重评、只找 Summon

**保持现有逐群张力监制架构不动**，不做跨群合批重写，避免破坏群注意力隔离以及现有的单群账本、单群权限边界和 `from_hub` 策略卡链路。改造集中在三件事：

### 2.1 砍掉施工级触发与噪音输入

- **停掉细碎触发**：在 [capabilities/platform/tension-supervisor.mjs](../../../capabilities/platform/tension-supervisor.mjs#L446) 中停止由普通操作完成（`onOperationSettled`）、截图附件（`onRoomAttachmentDelivered`）、产物小版本（`onArtifactVersionRegistered`）、以及普通治理入队通知触发监制；不再默认创建操作级 `operation` watch。
- **保留低频与结构化触发**：只由四类明确事件驱动——① 独立周期停滞巡检（约 25–30 分钟兜底）；② 监制自设时间闹钟（`time` watch / `next_check_at`，**仅限挂主线与用户可见能力预期，不挂单次代码复核/提交回执**）；③ 明确结构化节点（目标立项、用户消息/改向、任务正常结案终审）；④ 主群 `from_hub` 用户指令或策略卡回复。
- **默认输入瘦身**：[bot/src/runtime/tension-supervisor.mjs](../../../bot/src/runtime/tension-supervisor.mjs#L488) 默认只提供本群正式目标与 `done_criteria`、用户原话/纠偏、各阶段状态与主责、**总耗时与核心能力停滞时长**、在跑会话概要（含空闲成员，以及本群成员在其他群的在跑会话占用计数）、以及上轮账本结论与承诺。不再默认灌入 40 条群聊记录和 16 条操作日志；监制发现疑点时自行调用只读工具下钻原件。

### 2.2 修好时间维度，且每轮从用户最终目标重新发问

光修独立停滞时钟还不够——如果监制沿用上一轮的局部关注点，或者把任意支线进展算作主线进展，依然会“按时监督细节”。因此同时收紧基准：

- **每轮周期巡检用干净上下文独立回答三问**（写入 [SUPERVISOR_SYSTEM_PROMPT](../../../bot/src/runtime/tension-supervisor.mjs#L86)）：
  1. 距离用户最终想要的成果，还有什么关键能力没有实现？
  2. 过去这段时间，团队实际缩短了哪一部分距离？
  3. 如果现在重新安排团队，下一份派工还会是当前这件事吗？
- **结果时间与活动时间分离，且支线不冲刷主线**：`last_progress_at` 继续服务于活跃度与存活检测。监制账本复用已有 `expected_outcome` 记录本轮预期缩短的**核心目标缺口**与最近一次**主线可验证进展**时刻；心跳、交接、换措辞、监制复查以及非核心支线收尾都不应掩盖未动的核心能力停滞。时间不明标未知。
- **停滞时钟不被杂事冲刷**：周期停滞检查改按“距上次周期巡检”或到期时间闹钟独立计时，不再被其他零散触发顺延清零。仅等待用户（`waiting_on: "user"`）的分支保持安静，仍可独立推进的分支照常检查。时间到只触发重新判断，绝不自动停工。

### 2.3 唯一纠偏出口：本群 Summon，不直写任务记录

- 在 [bot/src/runtime/tension-supervisor.mjs](../../../bot/src/runtime/tension-supervisor.mjs#L1115) 中，项目纠偏统一改走 `enqueueStewardEvent` 定向送达本群 `room.lead_bot_id`（Summon 主对话），落盘前校验停止状态（`stop_epoch`）与 `goal_revision`。本群无有效主控时保留待处理、恢复后复核，**不回落给普通专员**。
- 移除监制向项目群广播消息、直接点名专员返修、以及自动向主群推送常规项目纠偏卡的路径。保留用户在主群主动问询/批示监制、`model_policy` 策略卡等既有系统交互。
- **收回监制对 `room-tasks` 的直写入口**：移除 [bot/src/runtime/tension-supervisor.mjs](../../../bot/src/runtime/tension-supervisor.mjs#L1376) 将 `rejected_routes` 直接写回正式任务记录的逻辑；监制只把识别出的否决路线记在自身账本并随纠偏建议给 Summon，由 Summon 统一决定是否写入正式任务。
- 每条纠偏只说清“核心目标缺口/停滞事实、影响哪项交付、建议改哪项安排、下次看什么”；Summon 可采纳也可据新事实维持原计划，监制下轮直接看实际派工与结果，无需另交采纳回执；无新证据或决定变化时静默。

## 3. 目标单一写入，TaskObserver 回归纯展示与四端统一

### 3.1 Summon 单一维护正式目标，维护绑定派工，区分“延后”与“否决”

沿用“群内多个目标 → 每个目标的宏观阶段（`steps`）→ 关联会话与成果”的三层结构，小问题留在专员工作记录或现有集中待办，不占正式阶段。

- **真正的单一写入权**：减负后的 **Summon `main`** 是 `room-tasks` 正式结构的唯一写入者——立项、`done_criteria`、阶段增删与主责（`steps[].owner`）、剪枝延后、阶段签收与最终结案。
  - 从 [turn-tools.mjs](../../../bot/src/agent/turn-tools.mjs#L269) 的 `progress` 工具列表移除 `update_task`，让 `progress` 严格保持“用户直接查进度时的快速只读答疑通道”，不再改造成接管 `stageProposal` 的异步书记员。
  - 配合第 2.3 节收回监制直写和第 3.2 节收回 TaskObserver 写 `steps`，彻底消除多写并发。
- **不新增任务字段**：复用现有 `done_criteria`、`steps[].title`、`steps[].note`、`first_feedback_point` 与 `rejected_routes`，不额外堆叠新字段（若 `first_feedback_point` 语义被覆盖，纯开发期直接替换而不并存两套）。
- **把维护时机绑定到 Summon 的派工行为**：不只被动等专员提报（防止团队在单一阶段内反复打磨而无人提报）。在主控提示词中明确：**每当 Summon 决定或派发下一份重要工作时，同步维护目标树里的三件事**——① 当前阶段由谁负责（`steps[].owner`）；② 下一项希望用户可验证的实际结果（写在当前阶段备注或既有反馈点字段）；③ 哪些问题已经延后，不再占用当前主线。
- **严格区分“暂时延后”与“正式否决”**：现有 [execution-opening.mjs](../../../capabilities/platform/execution-opening.mjs#L218) 会把 `rejected_routes` 明确注入为工作引擎的「已否决的做法，请勿沿用」。因此：
  - **真正被否决的技术路线**才写入 `rejected_routes`；
  - **暂时延后、以后仍要交付的事项**只记入群默认工作区 `docs/CURRENT.md`（或阶段备注），交代原因与重评条件并移出当前派工，**绝不写入 `rejected_routes`**。
  - 用户纠偏时同步核对阶段、派工与在途偏航会话，避免下一轮派工把已延后项带回来。
- **专员提报与显式结案**：专员日常推进只需维护会话 `work_summary`；仅当确需变更正式阶段、出现阻断或申请阶段签收时调用 `update_task`，提报入库 `task-governance-queue` 并通过 `task.escalation` 交给 Summon 一次决策（消费后按精确提报 ID 确认）。移除 [task-plan.mjs](../../../capabilities/platform/task-plan.mjs#L191) 中“所有阶段均为 `done` 或 `skipped` 即自动推导任务 `completed`”的隐式路径，正式群整项结案统一由 Summon 按用户要求显式执行。

### 3.2 TaskObserver 瘦身并只维护展示

- 移除 [bot/src/runtime/task-observer.mjs](../../../bot/src/runtime/task-observer.mjs#L656) 与 [capabilities/platform/task-observer.mjs](../../../capabilities/platform/task-observer.mjs#L49) 对正式 `steps` 的任何写回，以及自行发起方向变更/阶段签收/派工级 `escalate_to_lead` 的职责。
- TaskObserver 仅负责更新展示用的 `live_summary` 和 `milestones`（落地前校验任务 `revision`，防止滞后摘要盖掉新方向），顺手去掉它原本携带的重工具循环与冗余索引加载。平台 0-token 哨兵、进程失联、执行失败与用户停止告警通道保持原样。

### 3.3 四端统一真实进度投影

**顶部、展开详情、Web、Tauri、iOS、Android 统一读取同一版任务 `steps` 统计：**

- 在 [tasks.mjs](../../../capabilities/platform/tasks.mjs#L260) 与 [task-work-summary.mjs](../../../capabilities/platform/task-work-summary.mjs#L22) 中按 `steps` 实际状态统计 `done`、`in_progress`、`waiting`、`blocked`、`skipped`、`pending` 数量。分母为正式阶段总数，只有 `done` 计入已完成，`skipped` 单列。
- 去掉“进行中固定加 `0.45`”和结案强写满格逻辑。多阶段进度条按真实 `done / total` 计算；并行推进时展示真实完成数与活动阶段数（如 `已完成 1/5 · 进行中 4`），不再拿第一个进行中阶段序号代表全局（如长期显示 `阶段 2/5`）。单阶段直接以结果摘要与状态为主。
- 详情沿用现有阶段结构展示主责、状态与阶段备注，同步更新 Web/桌面、iOS、Android 格式化逻辑与本地化文案，不新增重型看板字段。

## 4. 彻底删除全部来源的重复法条软提醒

现有 `task-governance-queue` 混装了“专员正式任务提报”和来自多处执行入口的重复软提醒（如 `authorization_discuss_only_notice`、`authorization_sample_only_notice`、`proposal_rejected_notice`、`proposal_soft_notice`、`soft_gate_bypass`、`soft_gate_notice`、`soft_gate_release_unverified`、`soft_gate_unlocked_by_steward`、`soft_gate_advanced`）。保留专员提报，**按产生来源彻底清除全部法条软提醒**：

- **源头全量清除**：
  - 移除 [cognition-proposals.mjs](../../../capabilities/platform/cognition-proposals.mjs#L400) 中生成“平台已放行，请再确认”类软提醒（`authorization_discuss_only_notice`、`authorization_sample_only_notice`、`proposal_rejected_notice` 等）的逻辑；
  - 同步删除 [execution-input.mjs](../../../capabilities/platform/execution-input.mjs#L147) 与 [L305](../../../capabilities/platform/execution-input.mjs#L305)（直接按 `notice.code` 入队）、[execution-lifecycle.mjs](../../../capabilities/platform/execution-lifecycle.mjs#L332)、[session-preparation.mjs](../../../capabilities/platform/session-preparation.mjs#L310) 与 [L378](../../../capabilities/platform/session-preparation.mjs#L378)、[tool-files.mjs](../../../capabilities/platform/tool-files.mjs#L49) 以及 [task-plan.mjs](../../../capabilities/platform/task-plan.mjs#L256) 中的软提醒生成、入队和顺带唤醒监制的调用；
  - 同步清理会话回执、[room-state-summary.mjs](../../../capabilities/platform/room-state-summary.mjs#L119) 和监制快照中的冗余注入。
- **明确区分并保留真实硬边界与任务状态**：
  - **硬边界继续由平台直接执行**：用户停止与 `stop_epoch_stale`（409 硬拒绝）、真实工作区/凭据/能力授权边界、独占资源冲突，以及 [cognition-proposals.mjs](../../../capabilities/platform/cognition-proposals.mjs#L447) 中 `user_decision` 必须绑定真实用户消息的来源核验；绝不将用户沉默或已读当授权。
  - **保留任务自身的 `gate.locked` 状态与核验**：删掉的是“平台已放行”的重复法条文案和队列刷屏；任务记录上显式标记的 `gate.locked`（供 UI 顶部与 `room_state_summary` 展示待用户确认点）和 `release_message_id` 核验逻辑保持可用。
  - **保留原生目录与异议通道**：历史提议、用户决定与反例继续留在 `cognitionStore` 及 `room_state_summary.decisions` 目录中供按需查阅；专员明确异议走 `object_decision` 直达主控，不被摘要或批量已读吞掉；专员 `task_proposal` 处理完按精确 ID 消解。**不在平台层另建“旧提议再次相关自动归并重评器”**——新事实出现时由专员、Summon 或监制结合原件自然重评。

## 5. 落地顺序和改动范围

按以下 4 步一次完成，后一步直接复用前一步确定的数据与出口：

| 顺序 | 主要代码入口 | 实施重点 |
| --- | --- | --- |
| **1 · 视野与分工** | [message-data.mjs](../../../capabilities/chatroom/message-data.mjs#L227) · [delivery.mjs](../../../capabilities/platform/delivery.mjs#L209) · [fast-read.mjs](../../../bot/src/runtime/fast-read.mjs#L13) · [fast-read-routing.mjs](../../../bot/src/runtime/fast-read-routing.mjs#L24) · [fast-read-request.mjs](../../../bot/src/runtime/fast-read-request.mjs#L514) · [projection.mjs](../../../bot/src/context/projection.mjs#L257) · [L293](../../../bot/src/context/projection.mjs#L293) · [run-context.mjs](../../../bot/src/context/run-context.mjs#L217) · [service.mjs](../../../capabilities/chatroom/service.mjs#L332) · [chatroom/room-history.mjs](../../../capabilities/chatroom/room-history.mjs#L91) · [context/room-history.mjs](../../../bot/src/context/room-history.mjs#L160) · [dream-digest.mjs](../../../bot/src/runtime/dream-digest.mjs#L73) · [roles.mjs](../../../capabilities/bot-management/roles.mjs#L16) · [system-prompt.mjs](../../../bot/src/agent/system-prompt.mjs#L14) | 公开消息通知主控入快读；新发内部单 `@Summon` 直达，带 `reply_to` 的单 `@Summon` 交快读，普通内部交接/回复/多人抄送不唤醒；堵住 `fast-read-request` 与 `collectRoomInputDetails` 展开公开折叠 `details`；主控未压缩历史闭环过滤；共用 `living-memory` 压缩前先排除 `isInternalOnlyMessage` 再用 `includeDetails: false`；修订主控与专员提示词。 |
| **2 · 单群监制收敛** | [platform/tension-supervisor.mjs](../../../capabilities/platform/tension-supervisor.mjs#L446) · [tick/停滞时钟](../../../capabilities/platform/tension-supervisor.mjs#L1489) · [提示词](../../../bot/src/runtime/tension-supervisor.mjs#L86) · [快照](../../../bot/src/runtime/tension-supervisor.mjs#L488) · [纠偏出口](../../../bot/src/runtime/tension-supervisor.mjs#L1115) · [去直写](../../../bot/src/runtime/tension-supervisor.mjs#L1376) | 停掉施工级触发与聊天/操作日志灌入；每轮干净上下文从用户最终目标回答三问，`time` watch 仅挂主线预期且不被支线进展冲刷停滞；纠偏统一经 `enqueueStewardEvent` 只发本群 Summon；移除监制直写 `room-tasks.rejected_routes`。 |
| **3 · 目标单一写入与展示统一** | [turn-tools.mjs](../../../bot/src/agent/turn-tools.mjs#L269) · [tasks.mjs](../../../capabilities/platform/tasks.mjs#L188) · [view](../../../capabilities/platform/tasks.mjs#L260) · [task-plan.mjs](../../../capabilities/platform/task-plan.mjs#L191) · [task-work-summary.mjs](../../../capabilities/platform/task-work-summary.mjs#L22) · [execution-opening.mjs](../../../capabilities/platform/execution-opening.mjs#L218) · [runtime/task-observer.mjs](../../../bot/src/runtime/task-observer.mjs#L656) · [platform/task-observer.mjs](../../../capabilities/platform/task-observer.mjs#L49) · [execution-drawer.js](../../../web/frontend/app/execution-drawer.js#L23) · [ChatView+WorkDrawer.swift](../../../ios/Summon/Views/ChatView+WorkDrawer.swift#L69) · [ChatWork.kt](../../../android/app/src/main/java/org/lin0/relay/ChatWork.kt#L72) | 从 `progress` 移除 `update_task`；将目标树维护绑定到 Summon 派工，延后项仅写 `docs/CURRENT.md` 不混入 `rejected_routes`；去掉自动结案与 `0.45` 假权重；`stageProposal` 按需升级 Summon；TaskObserver 瘦身只写 `live_summary` 与里程碑；四端和顶部统一真实阶段计数与本地化文案。 |
| **4 · 清除法条软提醒** | [cognition-proposals.mjs](../../../capabilities/platform/cognition-proposals.mjs#L400) · [execution-input.mjs](../../../capabilities/platform/execution-input.mjs#L147) · [L305](../../../capabilities/platform/execution-input.mjs#L305) · [execution-lifecycle.mjs](../../../capabilities/platform/execution-lifecycle.mjs#L332) · [session-preparation.mjs](../../../capabilities/platform/session-preparation.mjs#L310) · [tool-files.mjs](../../../capabilities/platform/tool-files.mjs#L49) · [task-plan.mjs](../../../capabilities/platform/task-plan.mjs#L256) · [room-state-summary.mjs](../../../capabilities/platform/room-state-summary.mjs#L119) · [room-work-facts.mjs](../../../bot/src/context/room-work-facts.mjs#L455) | 按全部实际产生来源清除软提醒生成、入队调用与状态注入；明确保留 `stop_epoch_stale`、授权/凭据硬边界、`gate.locked` 状态、原始决策目录与 `object_decision` 通道。 |

**存量处理**：按纯开发期直接切换原则，不保留兼容分支。保留全部已有任务 ID、历史消息、成果文件、群成员、在途会话与历史已处理治理记录；上线切换时：① 对活跃正式群残留的旧混合 `room-public-history` 摘要按纯公开消息一次性重建，避免旧内部噪声沿着增量压缩继续继承；② 仅清理 `task-governance-queue` 中仍处于 **`pending`** 的非 `task_proposal` 软提醒（不删历史已处理记录）；③ 在途会话按原归属自然收尾，不强停、不重复启动。

## 6. 如何判断改对了

以下是批准并实施后可选的定向核对场景（本稿未执行）：

| 场景 | 预期结果 |
| --- | --- |
| 专员公开成果同时 `@` 同伴并附技术 `details`；内部回复单 `@Summon`（如独审回执或升级通过回执）、新发单 `@Summon` 裁决、多人抄送与用户纠偏同批到达 | Summon 收到一次公开正文（折叠 `details` 既不进快读也不被 `collectRoomInputDetails` 硬塞进主对话）与完整用户纠偏；新发单 `@Summon` 保留正文直达主控且下轮不失忆；带 `reply_to` 的单 `@Summon` 由快读判断是否介入；其余普通内部交接不唤醒主控。 |
| 首次切换后做历史压缩、热恢复或进程重启再问进度 | 旧混合摘要已按纯公开消息重建，新压缩直接排除 `isInternalOnlyMessage`（无占位行残留）；Summon 可按需 `summon_read` 原件，清楚用户承诺、当前结果和真实阻断。 |
| 主线核心能力数小时无进展，期间支线（如关于页）有完工或局部返修回执 | 独立停滞时钟不被杂事冲刷，支线进展不掩盖核心能力停滞；单群监制用干净上下文按终局三问指出缺口与调整建议，**只发给本群 Summon**，不直写 `room-tasks`、不骚扰专员、不刷群聊；群停止后旧意见不穿透。 |
| Summon 延后一项非阻断体验细节，同时否决一条错误技术路线，随后继续派发工作引擎 | 延后项写入 `docs/CURRENT.md`（不进 `rejected_routes`，不会误导工作引擎禁用该功能），真否决路线进入 `rejected_routes`；Summon 派工时同步更新阶段主责与下一步验证结果，`progress` 与监制无法绕过主控写 `room-tasks`。 |
| 存在历史“仅讨论”/“局部小样”/“已否决”提议，随后正常开会话、续接、写文件、改任务 | 全部产生源均不再生成或入队软提醒、不反复唤醒监制；`stop_epoch_stale`、缺失授权、凭据安全边界与 `gate.locked` 状态仍正常生效，`object_decision` 异议仍直达主控。 |
| 五步中一步完成、四步并行；随后跳过一步、打回一步、迟到观察回执到达 | 顶部与四端详情统一显示真实计数（如 `已完成 1/5 · 进行中 4`），无 `0.45` 假进度；`skipped` 不算完成；迟到摘要不覆盖新任务版本；全步结束后仍由 Summon 显式结案。 |

**落地后的三条真实观测指标**：依赖解除后，多久有人推进下一项用户可验证的核心能力？已延后的枝节问题，是否不再无故回流主线也不被误标为永久否决？主线停滞时，是否不再需要用户先开口催促？
