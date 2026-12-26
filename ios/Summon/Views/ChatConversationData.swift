import SwiftUI

@MainActor
struct ChatConversationData {
    let store: SummonStore
    let roomID: String
    let hubFilter: String

    var room: SummonRoom? { store.room(id: roomID) }
    var isHub: Bool { room?.isHub == true }
    var roomTasks: [SummonRoomTask] { room?.isCompanion == true ? [] : store.tasksForRoom(roomID) }
    var roomExecutions: [SummonJSONValue] { store.executionsForRoom(roomID) }

    struct HubLiveQuestion: Identifiable {
        let id: String
        let room: SummonRoom
        let pending: SummonPendingPrompt
    }

    private func isLegacySupersededHubCard(_ msg: SummonMessage) -> Bool {
        guard let card = msg.card else { return false }
        if card["superseded"].bool == true { return true }
        let kind = card["kind"].string ?? ""
        if kind == "idea" { return true }
        return false
    }

    var hubLiveQuestions: [HubLiveQuestion] {
        guard isHub else { return [] }
        var out: [HubLiveQuestion] = []
        for r in (store.rooms + store.shelvedRooms) where !r.isArchived && !r.isHub {
            let list = r.pending_prompts ?? (r.pending_prompt.map { [$0] } ?? [])
            for p in list {
                out.append(HubLiveQuestion(id: "q:\(r.id):\(p.message_id)", room: r, pending: p))
            }
        }
        return out
    }

    var hubLiveIdeas: [SummonJSONValue] {
        guard isHub else { return [] }
        return store.openIdeas
    }

    var showHubLiveQuestions: Bool {
        isHub && (hubFilter == "all" || hubFilter == "question") && !hubLiveQuestions.isEmpty
    }

    var showHubLiveIdeas: Bool {
        isHub && (hubFilter == "all" || hubFilter == "idea") && !hubLiveIdeas.isEmpty
    }

    var messages: [SummonMessage] { store.messagesForRoom(roomID) }
    var visibleMessages: [SummonMessage] {
        let foldedBySignpost: Set<String> = isHub
            ? Set(messages.flatMap { msg in
                msg.card?["kind"].string == "focus_handoff"
                    ? (msg.card?["folded_message_ids"].array?.compactMap(\.string) ?? [])
                    : []
            })
            : []
        return messages.filter { msg in
            if msg.isInternalOnly { return false }
            if !(msg.foldedIntoRoomId ?? "").isEmpty || foldedBySignpost.contains(msg.id) { return false }
            if isHub && isLegacySupersededHubCard(msg) { return false }
            if isHub && hubFilter != "all" {
                if hubFilter == "question" || hubFilter == "idea" { return false }
                return msg.card?["kind"].string == hubFilter
            }
            return true
        }
    }

    var handoffsByTask: [String: [SummonTaskHandoff]] {
        var map: [String: [SummonTaskHandoff]] = [:]
        for task in roomTasks {
            if let list = task.handoffs, !list.isEmpty {
                map[task.id] = list
            }
        }
        for item in messages where item.isInternalOnly {
            guard let tid = item.taskId, !tid.isEmpty, let det = item.trimmedDetails else { continue }
            var list = map[tid] ?? []
            if !list.contains(where: { $0.id == item.id }) {
                list.append(SummonTaskHandoff(id: item.id, sender_id: item.senderId, sender_name: nil, details: det, mentions: item.mentions, created_at: item.createdAt))
                map[tid] = list
            }
        }
        return map
    }
    var lastBotMsgIdByTask: [String: String] {
        var map: [String: String] = [:]
        for item in visibleMessages where !item.isOwn {
            if let tid = item.taskId, !tid.isEmpty {
                map[tid] = item.id
            }
        }
        return map
    }

    var pendingInputExecutions: [SummonJSONValue] {
        roomExecutions.filter { ["needs_input", "awaiting_input"].contains($0["status"].stringValue) }
    }

    var answeredPromptIDs: Set<String> {
        var ids = Set<String>()
        for msg in store.messagesForRoom(roomID, includePending: false) {
            if msg.promptAnswer != nil { ids.insert(msg.id) }
            if let pid = msg.promptResponse?["prompt_message_id"].string, !pid.isEmpty { ids.insert(pid) }
        }
        return ids
    }
    var unansweredStructuredPrompts: [SummonMessage] {
        guard room?.isArchived != true else { return [] }
        let answered = answeredPromptIDs
        let list = visibleMessages.reversed().filter { msg in
            guard !msg.isOwn && msg.senderId != "system" else { return false }
            guard let questions = msg.prompt?["questions"].array, !questions.isEmpty else { return false }
            return !answered.contains(msg.id)
        }
        return list.sorted { lhs, rhs in
            let lStrong = ["confirm", "permission", "secret"].contains(lhs.prompt?["kind"].string ?? "")
            let rStrong = ["confirm", "permission", "secret"].contains(rhs.prompt?["kind"].string ?? "")
            return lStrong && !rStrong
        }
    }
    var unansweredOpenReply: SummonPendingPrompt? {
        guard room?.isArchived != true, let pending = room?.pending_prompt, pending.kind == "reply" else { return nil }
        return pending
    }
    var waitingUserTask: SummonRoomTask? {
        guard room?.isArchived != true else { return nil }
        return roomTasks.first { task in
            task.isWaiting && !task.isGateLocked && task.effectiveRuntimeStatus == nil && task.isAwaitingUser
        }
    }
    var isAwaitingReply: Bool {
        unansweredStructuredPrompts.isEmpty && pendingInputExecutions.isEmpty && (unansweredOpenReply != nil || waitingUserTask != nil)
    }

    private static func formatLiveText(_ raw: String?) -> String {
        let trimmed = (raw ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty { return "正在处理中" }
        if trimmed.hasPrefix("正在") || trimmed.hasPrefix("等待") || trimmed.hasPrefix("准备") || trimmed.hasPrefix("已") {
            return trimmed
        }
        let firstScalar = trimmed.unicodeScalars.first
        let sep = (firstScalar.map { CharacterSet.alphanumerics.contains($0) && $0.isASCII } ?? false) ? " " : ""
        return "正在\(sep)\(trimmed)"
    }

    var activeBotItems: [ActiveBotItem] {
        let current = store.liveStatusRoomID == roomID && store.isRoomOpen(roomID) && store.isConnected
        let snapshot = room
        let live = snapshot?.work_state?.live_executions
        let executions = live?.filter { ChatWorkProjection.liveExecutionStatuses.contains($0["status"].stringValue) }
            ?? (current ? [] : store.activeExecutionsForRoom(roomID))
        let finished = Set((snapshot?.tasks ?? []).filter { ["completed", "cancelled"].contains($0.status) }.map(\.id))
        var byRef: [SummonReference: SummonJSONValue] = [:]
        var ended = Set<SummonReference>()
        if current {
            for exec in live ?? [] {
                guard let ref = SummonReference(exec["execution_ref"]), ["session", "conversation"].contains(ref.kind) else { continue }
                if !ChatWorkProjection.liveExecutionStatuses.contains(exec["status"].stringValue)
                    || exec["task_id"].string.map(finished.contains) == true {
                    ended.insert(ref)
                } else {
                    byRef[ref] = exec
                }
            }
        }
        var seen = Set<SummonReference>()
        var result: [ActiveBotItem] = []
        for activity in snapshot?.activities ?? (current ? [] : store.activitiesForRoom(roomID)) {
            let botID = activity.bot_id
            let bot = store.bot(id: botID)
            if bot?.isPaused == true { continue }
            let ref = activity.execution_ref.flatMap { value in
                ["conversation", "session"].contains(value.kind) && !value.id.isEmpty
                    ? SummonReference(kind: value.kind, id: value.id) : nil
            }
            if let ref, !seen.insert(ref).inserted { continue }
            let matched = ref.flatMap { byRef[$0] }
            var speed: WorkSpeed?
            if current, ref.map(ended.contains) != true {
                // An activity can stand alone. Never splice two partial pairs together.
                if activity.speed_scope != nil || activity.speed_state != nil {
                    speed = WorkSpeed(scope: activity.speed_scope?.string, state: activity.speed_state?.string)
                } else {
                    speed = WorkSpeed.execution(matched)
                }
            }
            let name = bot?.name ?? store.name(for: botID)
            result.append(ActiveBotItem(
                id: botID,
                bot: bot,
                name: name,
                status: activity.text.isEmpty ? "正在处理中" : activity.text,
                ref: ref, speed: speed,
                executionSpeed: WorkSpeed.execution(matched, fallback: speed),
                startedAtMs: speed == nil ? nil : SummonDate.parse(activity.started_at ?? matched?["created_at"].string).map { $0.timeIntervalSince1970 * 1000 },
                waiting: activity.phase == "waiting_input"
            ))
        }
        for exec in executions {
            let botID = exec["execution_actor"]["id"].string ?? exec["bot_id"].string ?? ""
            let bot = botID.isEmpty ? nil : store.bot(id: botID)
            if bot?.isPaused == true { continue }
            let key = botID.isEmpty ? (exec["execution_ref"]["id"].string ?? exec.prettyPrinted) : botID
            let ref = SummonReference(exec["execution_ref"])
            if let ref, !seen.insert(ref).inserted { continue }
            let speed = WorkSpeed.execution(ref.flatMap { byRef[$0] })
            let name = bot?.name ?? (botID.isEmpty ? "执行会话" : store.name(for: botID))
            let rawStatus = exec["status"].stringValue
            let status: String
            if ["needs_input", "awaiting_input"].contains(rawStatus) {
                let waiting = exec["waiting_summary"].string?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                status = waiting.isEmpty ? "等待你的输入" : "等待输入：\(waiting)"
            } else {
                let live = exec["live_progress"].string ?? exec["work_summary"].string
                status = Self.formatLiveText(live)
            }
            result.append(ActiveBotItem(
                id: key, bot: bot, name: name, status: status, ref: ref, speed: speed, executionSpeed: speed,
                startedAtMs: speed == nil ? nil : SummonDate.parse(exec["created_at"].string).map { $0.timeIntervalSince1970 * 1000 },
                waiting: ["needs_input", "awaiting_input"].contains(rawStatus)
            ))
        }
        if result.isEmpty, let optimistic = store.optimisticWorkForRoom(roomID) {
            let bot = store.bot(id: optimistic.botID)
            let name = bot?.name ?? store.name(for: optimistic.botID)
            let status = room?.auto_title_pending == true ? "等待 Bot 命名群聊" : "等待 Bot 响应"
            result.append(ActiveBotItem(id: optimistic.botID, bot: bot, name: name, status: status, ref: nil))
        }
        return result
    }

}
