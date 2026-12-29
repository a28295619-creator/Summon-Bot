import SwiftUI

@MainActor
struct ChatConversationData {
    let store: SummonStore
    let roomID: String

    var room: SummonRoom? { store.room(id: roomID) }
    var isHub: Bool { room?.isHub == true }
    var roomTasks: [SummonRoomTask] { room?.isCompanion == true ? [] : store.tasksForRoom(roomID) }
    var roomExecutions: [SummonJSONValue] { store.executionsForRoom(roomID) }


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
            if isHub, let card = msg.card {
                if card["superseded"].bool == true { return false }
                if ["idea", "relay", "reminder", "mandate", "speed_advice"].contains(card["kind"].string ?? "") { return false }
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

    private static func formatLiveText(_ raw: String?, i18n: SummonI18n = .active) -> String {
        let trimmed = (raw ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? i18n.t("activity.processing") : trimmed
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
            let i18n = SummonI18n.active
            result.append(ActiveBotItem(
                id: botID,
                bot: bot,
                name: name,
                status: activity.ui_hint?.packProgress(i18n) ?? (activity.text.isEmpty ? i18n.t("activity.processing") : activity.text),
                ref: ref, speed: speed,
                executionSpeed: WorkSpeed.execution(matched, fallback: speed),
                startedAtMs: SummonDate.parse(activity.started_at ?? matched?["created_at"].string).map { $0.timeIntervalSince1970 * 1000 },
                waiting: activity.phase == "waiting_input"
            ))
        }
        let i18n = SummonI18n.active
        for exec in executions {
            let botID = exec["execution_actor"]["id"].string ?? exec["bot_id"].string ?? ""
            let bot = botID.isEmpty ? nil : store.bot(id: botID)
            if bot?.isPaused == true { continue }
            let key = botID.isEmpty ? (exec["execution_ref"]["id"].string ?? exec.prettyPrinted) : botID
            let ref = SummonReference(exec["execution_ref"])
            if let ref, !seen.insert(ref).inserted { continue }
            let speed = WorkSpeed.execution(ref.flatMap { byRef[$0] })
            let name = bot?.name ?? (botID.isEmpty ? i18n.t("mobile.work.session_fallback") : store.name(for: botID))
            let rawStatus = exec["status"].stringValue
            let status: String
            if ["needs_input", "awaiting_input"].contains(rawStatus) {
                let waiting = exec["waiting_summary"].string?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                status = exec.pendingApprovalText(i18n) ?? (waiting.isEmpty ? i18n.t("activity.waiting_input") : i18n.t("activity.waiting_input_detail", ["detail": waiting]))
            } else {
                let live = exec["live_progress"].string ?? exec["work_summary"].string
                status = exec["ui_hint"].packProgress(i18n) ?? Self.formatLiveText(live, i18n: i18n)
            }
            result.append(ActiveBotItem(
                id: key, bot: bot, name: name, status: status, ref: ref, speed: speed, executionSpeed: speed,
                startedAtMs: SummonDate.parse(exec["created_at"].string).map { $0.timeIntervalSince1970 * 1000 },
                waiting: ["needs_input", "awaiting_input"].contains(rawStatus)
            ))
        }
        if result.isEmpty, let optimistic = store.optimisticWorkForRoom(roomID) {
            let bot = store.bot(id: optimistic.botID)
            let name = bot?.name ?? store.name(for: optimistic.botID)
            let status = room?.auto_title_pending == true ? i18n.t("mobile.work.waiting_bot_title") : i18n.t("mobile.work.waiting_bot_reply")
            result.append(ActiveBotItem(id: optimistic.botID, bot: bot, name: name, status: status, ref: nil))
        }
        return result
    }

}
