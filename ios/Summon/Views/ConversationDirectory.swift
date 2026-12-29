import SwiftUI

private let summonHubRoomID = SummonRoom.summonHubRoomID

@MainActor
struct ConversationDirectory {
    let store: SummonStore
    let query: String
    let org: HomeOrganization
    var i18n: SummonI18n = .active

    private struct LivePhaseItem {
        let botID: String?
        let name: String
        let phase: String
        let engine: String?
        let detail: String?
    }

    private func cleanDetail(_ raw: String?) -> String? {
        guard let raw else { return nil }
        let stripped = SummonMarkdown.stripMarkdown(raw, singleLine: true)
            .trimmingCharacters(in: CharacterSet(charactersIn: "。！？!?,，；;…. "))
        return stripped.isEmpty ? nil : stripped
    }

    private func engineShortName(_ raw: String?) -> String {
        guard let trimmed = raw?.trimmingCharacters(in: .whitespacesAndNewlines), !trimmed.isEmpty else { return "" }
        switch trimmed.lowercased() {
        case "codex": return "Codex"
        case "claude-code": return "Claude Code"
        case "agy": return "AGY"
        case "opencode": return "OpenCode"
        case "grok-build": return "Grok Build"
        case "pi": return "Pi"
        default: return trimmed
        }
    }

    private func phaseRank(_ phase: String) -> Int {
        switch phase {
        case "waiting_input": return 5
        case "session": return 4
        case "tool": return 3
        case "thinking", "waiting_return": return 2
        case "planned": return 1
        default: return 0
        }
    }

    private func phaseLabel(phase: String, engine: String?, ellipsis: Bool) -> String {
        let suffix = ellipsis ? "…" : ""
        switch phase {
        case "waiting_input":
            return i18n.t("activity.awaiting_reply") + suffix
        case "session":
            let normalized = engine?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() ?? ""
            if normalized == "exec" { return i18n.t("activity.running_command") + suffix }
            let name = engineShortName(engine)
            return (name.isEmpty ? i18n.t("activity.waiting_engine_generic") : i18n.t("activity.waiting_engine", ["engine": name])) + suffix
        case "tool":
            return i18n.t("activity.running_tool") + suffix
        case "waiting_return":
            return i18n.t("activity.waiting_task") + suffix
        default:
            return i18n.t("activity.thinking") + suffix
        }
    }

    private func primaryLiveText(_ item: LivePhaseItem, ellipsis: Bool) -> String {
        if let detail = cleanDetail(item.detail) { return detail }
        return phaseLabel(phase: item.phase, engine: item.engine, ellipsis: ellipsis)
    }

    private func liveStatus(for room: SummonRoom, sameNode: Bool) -> (isWorking: Bool, preview: String?) {
        guard !room.isArchived, store.isConnected else { return (false, nil) }
        let activities = sameNode ? store.activitiesForRoom(room.id) : (room.activities ?? [])
        let rawExecs = (sameNode ? (store.workStateForRoom(room.id)?.live_executions ?? store.activeExecutionsForRoom(room.id)) : (room.work_state?.live_executions ?? []))
            .filter { SummonStore.workingExecutionStatuses.contains($0["status"].stringValue) }
            .sorted { a, b in
                let aConv = (a["execution_ref"]["kind"].string == "conversation" || a["kind"].string == "conversation") ? 1 : 0
                let bConv = (b["execution_ref"]["kind"].string == "conversation" || b["kind"].string == "conversation") ? 1 : 0
                return aConv < bConv
            }
        var engineByRefID: [String: String] = [:]
        for exec in rawExecs {
            if let refID = exec["execution_ref"]["id"].string ?? exec["id"].string,
               let eng = exec["engine"].string, !eng.isEmpty {
                engineByRefID[refID] = eng
            }
        }
        var seen = Set<String>()
        var items: [LivePhaseItem] = []
        for act in activities {
            let phase = act.phase ?? "thinking"
            if phase == "planned" { continue }
            guard store.bot(id: act.bot_id)?.isPaused != true else { continue }
            guard !seen.contains(act.bot_id) else { continue }
            seen.insert(act.bot_id)
            let botName = store.bot(id: act.bot_id)?.name ?? act.bot_id
            let refID = act.execution_ref?.id
            let engine = act.engine ?? (refID.flatMap { engineByRefID[$0] })
            let detail = act.ui_hint?.packProgress(i18n) ?? cleanDetail(act.detail) ?? cleanDetail(act.work_summary)
            items.append(LivePhaseItem(botID: act.bot_id, name: botName, phase: phase, engine: engine, detail: detail))
        }
        for exec in rawExecs {
            let rawBotID = exec["execution_actor"]["id"].string ?? exec["bot_id"].string ?? ""
            if !rawBotID.isEmpty, store.bot(id: rawBotID)?.isPaused == true { continue }
            let key = !rawBotID.isEmpty ? rawBotID : (exec["execution_ref"]["id"].string ?? exec["id"].string ?? "")
            guard !key.isEmpty, !seen.contains(key) else { continue }
            seen.insert(key)
            let status = exec["status"].stringValue
            let isConv = exec["execution_ref"]["kind"].string == "conversation" || exec["kind"].string == "conversation"
            let phase: String
            let engine: String?
            let detail: String?
            if status == "needs_input" || status == "awaiting_input" {
                phase = "waiting_input"
                engine = exec["engine"].string
                let q = cleanDetail(exec["pending_requests"].array?.first?["question"].string)
                detail = exec.pendingApprovalText(i18n) ?? q.map { i18n.t("activity.waiting_input_detail", ["detail": $0]) }
            } else if isConv {
                phase = status == "waiting" ? "waiting_return" : "thinking"
                engine = nil
                detail = exec["ui_hint"].packProgress(i18n) ?? cleanDetail(exec["live_progress"].string)
            } else {
                phase = "session"
                engine = exec["engine"].string
                detail = exec["ui_hint"].packProgress(i18n) ?? cleanDetail(exec["live_progress"].string) ?? cleanDetail(exec["work_summary"].string)
            }
            let bot = rawBotID.isEmpty ? nil : store.bot(id: rawBotID)
            let actorName = bot?.name ?? exec["execution_actor"]["name"].string ?? (engineShortName(engine).isEmpty ? i18n.t("protect.billing.speed.target_engines") : engineShortName(engine))
            items.append(LivePhaseItem(botID: bot?.id, name: actorName, phase: phase, engine: engine, detail: detail))
        }
        if items.isEmpty, room.work_state?.summary?.live == true {
            let summary = room.work_state?.summary
            let detail = summary?.ui_hint?.packProgress(i18n) ?? cleanDetail(summary?.detail) ?? cleanDetail(summary?.progress) ?? cleanDetail(summary?.title)
            items.append(LivePhaseItem(botID: nil, name: summary?.title ?? i18n.t("activity.working"), phase: "session", engine: nil, detail: detail))
        }
        if items.isEmpty, sameNode, let opt = store.optimisticWorkForRoom(room.id),
           store.bot(id: opt.botID)?.isPaused != true {
            let botName = store.bot(id: opt.botID)?.name ?? "Summon"
            items.append(LivePhaseItem(botID: opt.botID, name: botName, phase: "thinking", engine: nil, detail: nil))
        }
        guard !items.isEmpty else { return (false, nil) }
        let ranked = items.sorted { phaseRank($0.phase) > phaseRank($1.phase) }
        let substantive = ranked.filter { $0.phase != "fast_read" }
        let display = substantive.isEmpty ? ranked : substantive
        let primary = display[0]
        let hasWaitingInput = display.contains { $0.phase == "waiting_input" }
        let hasRunning = display.contains { $0.phase != "waiting_input" }
        let isLead = primary.botID == nil || primary.botID == room.lead_bot_id || primary.name == "Summon"
        let text: String
        if room.isFocus || room.isHub {
            if hasWaitingInput {
                text = isLead ? primaryLiveText(primary, ellipsis: true) : "\(primary.name) · \(primaryLiveText(primary, ellipsis: false))"
            } else if display.count > 1 {
                text = i18n.t("activity.members_working", ["count": display.count]) + "…"
            } else if isLead {
                text = primaryLiveText(primary, ellipsis: true)
            } else {
                text = "\(primary.name) · \(primaryLiveText(primary, ellipsis: false))"
            }
        } else {
            if hasWaitingInput {
                text = primary.botID != nil ? "\(primary.name) · \(primaryLiveText(primary, ellipsis: false))" : primaryLiveText(primary, ellipsis: true)
            } else if display.count > 1 {
                text = i18n.t("activity.members_working", ["count": display.count])
            } else if primary.botID != nil {
                text = "\(primary.name) · \(primaryLiveText(primary, ellipsis: false))"
            } else {
                text = primaryLiveText(primary, ellipsis: true)
            }
        }
        return (hasRunning || hasWaitingInput, text)
    }

    var allEntries: [HomeEntry] {
        let multiOnline = store.onlineNodes.count > 1
        let items = store.hubNodes.isEmpty
            ? store.rooms.filter(\.isGroup).map { ("", "", $0) }
            : store.mixedGroupRooms
        return items.map { (nodeID, nodeName, room) in
            let last = room.lastMessage
            let sameNode = nodeID.isEmpty || nodeID == store.activeNodeID
            let live = liveStatus(for: room, sameNode: sameNode)
            let isWorkingRoom = live.isWorking
            let singleLine: String
            let fullText: String
            if let liveText = live.preview {
                singleLine = liveText
                let raw = SummonMarkdown.stripMarkdown(last?.content ?? "", singleLine: false)
                fullText = raw.isEmpty ? singleLine : raw
            } else if let last {
                let body = last.previewText(using: i18n)
                if let card = last.card {
                    let source = card["source_room_name"].string ?? card["title"].string ?? (
                        card["kind"].string == "reminder" ? i18n.t("chat.reminder_fallback")
                            : card["kind"].string == "idea" ? i18n.t("chat.idea_fallback")
                            : i18n.t("chat.feed_fallback")
                    )
                    singleLine = "\(source): \(body)"
                } else if room.isFocus {
                    if last.senderId == "user" {
                        singleLine = i18n.t("chat.me_prefix", ["text": body])
                    } else if last.senderId == room.lead_bot_id || store.name(for: last) == "Summon" {
                        singleLine = body
                    } else {
                        singleLine = "\(store.name(for: last)): \(body)"
                    }
                } else {
                    let sender = store.name(for: last)
                    singleLine = "\(sender): \(body)"
                }
                let raw = SummonMarkdown.stripMarkdown(last.content, singleLine: false)
                fullText = raw.isEmpty ? singleLine : raw
            } else {
                singleLine = room.isHub ? i18n.t("mobile.home.hub_preview_idle") : (room.isFocus ? i18n.t("mobile.home.focus_preview_idle") : i18n.t("room.start_chat"))
                fullText = room.isHub ? i18n.t("composer.placeholder_hub") : i18n.t("mobile.home.room_empty_full")
            }
            let date = last?.createdAt ?? room.updatedAt ?? room.createdAt ?? ""
            let entryKey = multiOnline && !nodeID.isEmpty ? "room:\(nodeID):\(room.id)" : "room:\(room.id)"
            return HomeEntry(
                key: entryKey,
                nodeID: nodeID,
                nodeName: multiOnline ? nodeName : "",
                room: room,
                title: room.name,
                preview: singleLine,
                fullPreview: fullText,
                timestamp: SummonFormat.time(last?.createdAt, i18n: i18n),
                sortDate: date,
                isHub: room.id == summonHubRoomID,
                isFocus: room.isFocus,
                isShelved: room.isShelved,
                isArchived: room.isArchived,
                isWorking: isWorkingRoom
            )
        }
        .sorted {
            if $0.sortDate != $1.sortDate { return $0.sortDate > $1.sortDate }
            return $0.title.localizedStandardCompare($1.title) == .orderedAscending
        }
    }

    var visibleEntries: [HomeEntry] {
        let hidden = Set(org.hiddenKeys)
        return allEntries.filter { !hidden.contains($0.key) }
    }

    var hiddenEntries: [HomeEntry] {
        let hidden = Set(org.hiddenKeys)
        return allEntries.filter { hidden.contains($0.key) }
    }

    var assistantRooms: [SummonRoom] {
        (store.shelvedRooms + store.archivedRooms)
            .filter(\.isGroup)
            .sorted { a, b in
                let da = a.lastMessage?.createdAt ?? a.updatedAt ?? a.shelved_at ?? a.archived_at ?? a.createdAt ?? ""
                let db = b.lastMessage?.createdAt ?? b.updatedAt ?? b.shelved_at ?? b.archived_at ?? b.createdAt ?? ""
                if da != db { return da > db }
                return a.name.localizedStandardCompare(b.name) == .orderedAscending
            }
    }

    var trimmedQuery: String {
        query.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    var filteredEntries: [HomeEntry] {
        guard !trimmedQuery.isEmpty else { return visibleEntries }
        let existingIDs = Set(visibleEntries.filter {
            $0.nodeID.isEmpty || $0.nodeID == store.activeNodeID
        }.map(\.roomID))
        let extraAssistant = assistantRooms.filter { !existingIDs.contains($0.id) }.map { room -> HomeEntry in
            let last = room.lastMessage
            let summary = last.map { "\(store.name(for: $0)): \($0.previewText(using: i18n))" } ?? i18n.t(room.isArchived ? "room.archived_badge" : "mobile.home.shelved_badge")
            let date = last?.createdAt ?? room.updatedAt ?? room.shelved_at ?? room.archived_at ?? room.createdAt ?? ""
            let cleanFull = SummonMarkdown.stripMarkdown(last?.content ?? "", singleLine: false)
            return HomeEntry(
                key: "room:\(room.id)",
                nodeID: "",
                nodeName: "",
                room: room,
                title: room.name,
                preview: summary,
                fullPreview: cleanFull.isEmpty ? summary : cleanFull,
                timestamp: SummonFormat.time(last?.createdAt, i18n: i18n),
                sortDate: date,
                isHub: false,
                isFocus: room.isFocus,
                isShelved: room.isShelved,
                isArchived: room.isArchived,
                isWorking: false
            )
        }
        return (visibleEntries + extraAssistant).filter {
            $0.title.localizedCaseInsensitiveContains(trimmedQuery) ||
            $0.preview.localizedCaseInsensitiveContains(trimmedQuery)
        }
    }

    var hubEntry: HomeEntry? {
        guard trimmedQuery.isEmpty else { return nil }
        if let activeNode = store.activeNodeID,
           let matched = visibleEntries.first(where: { $0.isHub && ($0.nodeID.isEmpty || $0.nodeID == activeNode) }) {
            return matched
        }
        return visibleEntries.first(where: \.isHub)
    }

    var focusEntries: [HomeEntry] {
        guard trimmedQuery.isEmpty else { return [] }
        let hubNode = hubEntry?.nodeID ?? ""
        return visibleEntries
            .filter { $0.isFocus && (hubNode.isEmpty || $0.nodeID.isEmpty || $0.nodeID == hubNode) }
            .sorted { a, b in
                if a.sortDate != b.sortDate { return a.sortDate > b.sortDate }
                return a.title.localizedStandardCompare(b.title) == .orderedAscending
            }
    }

    var nonHubProjectVisible: [HomeEntry] {
        visibleEntries.filter { !$0.isHub && !$0.isFocus }
    }

    var pinnedEntries: [HomeEntry] {
        guard trimmedQuery.isEmpty else { return [] }
        let byKey = Dictionary(uniqueKeysWithValues: nonHubProjectVisible.map { ($0.key, $0) })
        let serverPinnedKeys = Set(nonHubProjectVisible.filter { $0.room.isPinnedByPolicy }.map(\.key))
        let byLocalOrder = org.pinnedKeys.compactMap { byKey[$0] }.filter { serverPinnedKeys.contains($0.key) }
        let localSet = Set(byLocalOrder.map(\.key))
        let serverExtra = nonHubProjectVisible.filter { $0.room.isPinnedByPolicy && !localSet.contains($0.key) }
        return byLocalOrder + serverExtra
    }

    var unpinnedEntries: [HomeEntry] {
        guard trimmedQuery.isEmpty else { return filteredEntries }
        let pinned = Set(pinnedEntries.map(\.key))
        return nonHubProjectVisible.filter { !pinned.contains($0.key) }
    }

    var defaultFolderEntries: [HomeEntry] {
        let assigned = Set(org.folders.flatMap(\.keys))
        return unpinnedEntries.filter { !assigned.contains($0.key) }
    }
}
