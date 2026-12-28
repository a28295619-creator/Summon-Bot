import SwiftUI

private let botMaintenanceRoomID = SummonRoom.botMaintenanceRoomID
private let summonHubRoomID = SummonRoom.summonHubRoomID

@MainActor
struct ConversationDirectory {
    let store: SummonStore
    let query: String
    let org: HomeOrganization

    var allEntries: [HomeEntry] {
        let multiOnline = store.onlineNodes.count > 1
        let items = store.hubNodes.isEmpty
            ? store.rooms.filter(\.isGroup).map { ("", "", $0) }
            : store.mixedGroupRooms
        return items.map { (nodeID, nodeName, room) in
            let last = room.lastMessage
            let sameNode = nodeID.isEmpty || nodeID == store.activeNodeID
            let workingIDs = store.isConnected && sameNode ? store.workingBotIDsForRoom(room.id) : []
            let activeBot = store.bots.first { workingIDs.contains($0.id) }
            let hasLiveExec = !room.isArchived && store.isConnected && (
                room.work_state?.summary?.live == true
                || (room.work_state?.live_executions ?? []).contains {
                    SummonStore.workingExecutionStatuses.contains($0["status"].stringValue)
                }
            )
            let isWorkingRoom = activeBot != nil || hasLiveExec
            let singleLine: String
            let fullText: String
            if let activeBot {
                if room.isFocus && (activeBot.id == room.lead_bot_id || activeBot.name == "Summon") {
                    singleLine = "正在思考与处理…"
                } else {
                    singleLine = "\(activeBot.name) · 正在处理…"
                }
                let raw = SummonMarkdown.stripMarkdown(last?.content ?? "", singleLine: false)
                fullText = raw.isEmpty ? singleLine : raw
            } else if hasLiveExec {
                let summaryText = SummonMarkdown.stripMarkdown(
                    room.work_state?.summary?.detail ?? room.work_state?.summary?.title ?? "",
                    singleLine: true
                )
                singleLine = summaryText.isEmpty ? "正在执行任务…" : summaryText
                let raw = SummonMarkdown.stripMarkdown(last?.content ?? "", singleLine: false)
                fullText = raw.isEmpty ? singleLine : raw
            } else if let last {
                let body = last.previewText
                if let card = last.card {
                    let source = card["source_room_name"].string ?? card["title"].string ?? (card["kind"].string == "reminder" ? "提醒" : card["kind"].string == "idea" ? "建议" : "动态")
                    singleLine = "\(source)：\(body)"
                } else if room.isFocus {
                    if last.senderId == "user" {
                        singleLine = "我：\(body)"
                    } else if last.senderId == room.lead_bot_id || store.name(for: last) == "Summon" {
                        singleLine = body
                    } else {
                        singleLine = "\(store.name(for: last))：\(body)"
                    }
                } else {
                    let sender = store.name(for: last)
                    singleLine = "\(sender)：\(body)"
                }
                let raw = SummonMarkdown.stripMarkdown(last.content, singleLine: false)
                fullText = raw.isEmpty ? singleLine : raw
            } else {
                singleLine = room.isHub ? "随手问 · 通知与提醒" : (room.isFocus ? "随时继续这个话题" : "开始聊天")
                fullText = room.isHub ? "随手问点什么、搜动态，或说“几天后提醒我…”" : "还没有消息，点按开始对话。"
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
                timestamp: SummonFormat.time(last?.createdAt),
                sortDate: date,
                isHub: room.id == summonHubRoomID,
                isSystem: room.id == botMaintenanceRoomID,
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
        let existingIDs = Set(visibleEntries.map(\.roomID))
        let extraAssistant = assistantRooms.filter { !existingIDs.contains($0.id) }.map { room -> HomeEntry in
            let last = room.lastMessage
            let summary = last.map { "\(store.name(for: $0))：\($0.previewText)" } ?? (room.isArchived ? "已停用" : "已收纳")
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
                timestamp: SummonFormat.time(last?.createdAt),
                sortDate: date,
                isHub: false,
                isSystem: room.isMaintenance,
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
        let serverPinnedKeys = Set(nonHubProjectVisible.filter { !$0.isSystem && $0.room.isPinnedByPolicy }.map(\.key))
        let byLocalOrder = org.pinnedKeys.compactMap { byKey[$0] }.filter { $0.isSystem || serverPinnedKeys.contains($0.key) }
        let localSet = Set(byLocalOrder.map(\.key))
        let serverExtra = nonHubProjectVisible.filter { !$0.isSystem && $0.room.isPinnedByPolicy && !localSet.contains($0.key) }
        return byLocalOrder + serverExtra
    }

    var unpinnedEntries: [HomeEntry] {
        guard trimmedQuery.isEmpty else { return filteredEntries }
        let pinned = Set(pinnedEntries.map(\.key))
        return nonHubProjectVisible.filter { !pinned.contains($0.key) }
    }

    var defaultFolderEntries: [HomeEntry] {
        let assigned = Set(org.folders.flatMap(\.keys))
        return unpinnedEntries.filter { !assigned.contains($0.key) && !$0.isSystem }
    }

    var systemFolderEntries: [HomeEntry] {
        let assigned = Set(org.folders.flatMap(\.keys))
        return unpinnedEntries.filter { !assigned.contains($0.key) && $0.isSystem }
    }
}
