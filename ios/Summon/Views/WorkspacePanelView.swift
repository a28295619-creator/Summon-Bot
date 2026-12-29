import SwiftUI
import Foundation

// MARK: - Unified Panel (Workspace Overview + Token Usage)

private let overviewLiveStatuses: Set<String> = [
    "opening", "running", "submitted", "waiting", "queued", "needs_input", "awaiting_input"
]

private func cleanSummaryLine(_ raw: String?, fallback: String = "") -> String {
    let trimmed = (raw ?? "")
        .replacingOccurrences(of: "\n", with: " ")
        .trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty else { return fallback }
    if (trimmed.hasPrefix("{") && trimmed.hasSuffix("}")) || (trimmed.hasPrefix("[") && trimmed.hasSuffix("]")) {
        if let data = trimmed.data(using: .utf8),
           let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            for key in ["summary", "title", "message", "text", "result"] {
                if let val = obj[key] as? String, !val.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    let clean = val.replacingOccurrences(of: "\n", with: " ").trimmingCharacters(in: .whitespacesAndNewlines)
                    return clean.count > 100 ? String(clean.prefix(98)) + "…" : clean
                }
            }
            return fallback.isEmpty ? SummonI18n.active.t("mobile.panel.structured_output_fallback") : fallback
        }
    }
    return trimmed.count > 100 ? String(trimmed.prefix(98)) + "…" : trimmed
}

@MainActor func executionTitle(_ value: SummonJSONValue, store: SummonStore, i18n: SummonI18n = .active) -> String {
    let role = value["bot_id"].string.map { store.name(for: $0) }
    let title = value["kind"].string == "conversation" ? i18n.t("mobile.work.internal_chat") : value["engine"].string ?? i18n.t("mobile.work.session_fallback")
    return role.map { title + " · " + $0 } ?? title
}

@MainActor func executionReadableSummary(_ item: SummonJSONValue, i18n: SummonI18n = .active) -> String {
    let status = item["status"].stringValue
    if status == "needs_input" || status == "awaiting_input" {
        if let text = item.pendingApprovalText(i18n) { return text }
        return cleanSummaryLine(
            item["waiting_summary"].string ?? item["live_progress"].string ?? item["work_summary"].string,
            fallback: i18n.t("mobile.panel.awaiting_confirm_or_input")
        )
    }
    if overviewLiveStatuses.contains(status) {
        if let text = item["ui_hint"].packProgress(i18n) { return text }
        return cleanSummaryLine(
            item["live_progress"].string ?? item["work_summary"].string ?? item["waiting_summary"].string,
            fallback: i18n.t("mobile.panel.running_task_ellipsis")
        )
    }
    if status == "failed", let err = item["last_error"]["message"].string, !err.isEmpty {
        return cleanSummaryLine(item["work_summary"].string ?? err)
    }
    let fallback = (item["kind"].string == "conversation" ? i18n.t("mobile.work.internal_chat") : (item["engine"].string ?? i18n.t("mobile.work.session_fallback")))
        + " · " + SummonFormat.status(status, i18n: i18n)
    return cleanSummaryLine(
        item["work_summary"].string ?? item["last_output_summary"].string ?? item["live_progress"].string,
        fallback: fallback
    )
}

private func memorySummaryText(_ item: SummonJSONValue, i18n: SummonI18n = .active) -> String {
    if let text = item.string { return cleanSummaryLine(text) }
    for key in ["summary", "content", "text", "title", "note", "fact"] {
        if let text = item[key].string, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return cleanSummaryLine(text)
        }
    }
    return i18n.t("mobile.panel.memory_item_fallback")
}

private func memoryScopeLabel(_ item: SummonJSONValue, rooms: [SummonRoom], i18n: SummonI18n = .active) -> String {
    let scopes = item["applies_to"].array ?? []
    guard !scopes.isEmpty else { return i18n.t("mobile.panel.scope_default") }
    return scopes.map { scope in
        let kind = scope["kind"].stringValue
        if kind == "bot" { return i18n.t("mobile.panel.scope_all_groups") }
        if kind == "room" {
            let rid = scope["id"].stringValue
            let name = rooms.first { $0.id == rid }?.name ?? String(rid.prefix(8))
            return i18n.t("mobile.panel.scope_room_only", ["name": name])
        }
        return kind
    }.joined(separator: " · ")
}

@MainActor
struct WorkspacePanelView: View {
    enum PanelTab: String, CaseIterable, Identifiable {
        case overview, usage
        var id: String { rawValue }
        func title(using i18n: SummonI18n) -> String {
            self == .overview ? i18n.t("mobile.panel.overview_tab") : i18n.t("mobile.usage.title")
        }
    }

    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    @Environment(\.dismiss) private var dismiss
    let embedded: Bool
    let onOpenRoom: (String) -> Void
    @State private var selectedTab: PanelTab = .overview
    @State private var showCreateBot = false

    init(embedded: Bool = false, onOpenRoom: @escaping (String) -> Void = { _ in }) {
        self.embedded = embedded
        self.onOpenRoom = onOpenRoom
    }

    var body: some View {
        if embedded {
            panelContent
        } else {
            NavigationStack {
                panelContent
            }
        }
    }

    private var panelContent: some View {
        VStack(spacing: 0) {
            Picker(i18n.t("mobile.panel.view_picker"), selection: $selectedTab) {
                ForEach(PanelTab.allCases) { tab in
                    Text(tab.title(using: i18n)).tag(tab)
                }
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)

            if selectedTab == .overview {
                WorkspaceOverviewList(onOpenRoom: { roomID in
                    if !embedded { dismiss() }
                    onOpenRoom(roomID)
                })
            } else {
                TokenUsageView(embedded: true)
            }
        }
        .background(SummonTheme.background)
        .navigationTitle(i18n.t("room.panel"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if !embedded {
                ToolbarItem(placement: .cancellationAction) {
                    Button(i18n.t("common.done")) { dismiss() }
                }
            }
            if selectedTab == .overview {
                ToolbarItem(placement: .primaryAction) {
                    Button(i18n.t("mobile.bot.create_short"), systemImage: "plus") { showCreateBot = true }
                        .disabled(!store.protocolReady)
                }
            }
        }
        .summonSheet(isPresented: $showCreateBot) {
            CreateBotView { _ in showCreateBot = false }
        }
    }
}

@MainActor
private struct WorkspaceOverviewList: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    let onOpenRoom: (String) -> Void
    @State private var executions: [SummonJSONValue] = []
    @State private var nextCursor: String?
    @State private var files: [SummonJSONValue] = []
    @State private var expandedRooms: Set<String> = []
    @State private var expandedBots: Set<String> = []
    @State private var botDetails: [String: SummonBot] = [:]
    @State private var loadingBotIDs: Set<String> = []
    @State private var loading = false
    @State private var error: String?

    private var activeGroups: [SummonRoom] {
        store.rooms.filter { $0.isGroup && !$0.isArchived }.sorted { a, b in
            let aLive = executionsForRoom(a.id).contains { overviewLiveStatuses.contains($0["status"].stringValue) }
            let bLive = executionsForRoom(b.id).contains { overviewLiveStatuses.contains($0["status"].stringValue) }
            if aLive != bLive { return aLive }
            return (a.lastMessage?.createdAt ?? a.updatedAt ?? "") > (b.lastMessage?.createdAt ?? b.updatedAt ?? "")
        }
    }

    private var unassignedBots: [SummonBot] {
        let assigned = Set(activeGroups.flatMap(\.members))
        return store.bots.filter { !assigned.contains($0.id) }
    }

    private func executionsForRoom(_ roomID: String) -> [SummonJSONValue] {
        executions.filter { $0["space"]["kind"].string == "room" && $0["space"]["id"].string == roomID }
    }

    private func executionsFor(roomID: String, botID: String) -> [SummonJSONValue] {
        executionsForRoom(roomID).filter {
            ($0["execution_actor"]["id"].string ?? $0["bot_id"].string) == botID
        }
    }

    private func filesForRoom(_ roomID: String) -> [SummonJSONValue] {
        files.filter { $0["deleted_room"].bool != true && $0["space"]["kind"].string == "room" && $0["space"]["id"].string == roomID }
    }

    private func filesForBot(_ botID: String) -> [SummonJSONValue] {
        files.filter { $0["deleted_room"].bool != true && $0["space"]["kind"].string == "bot" && $0["space"]["id"].string == botID }
    }

    private func memoriesFor(bot: SummonBot, roomID: String) -> [SummonJSONValue] {
        (botDetails[bot.id]?.memory_items ?? bot.memory_items ?? []).filter { item in
            let scopes = item["applies_to"].array ?? []
            if scopes.isEmpty { return true }
            return scopes.contains { $0["kind"].string == "bot" || ($0["kind"].string == "room" && $0["id"].string == roomID) }
        }
    }

    private func ensureBotDetails(_ botID: String) async {
        guard store.protocolReady, !botID.isEmpty, botDetails[botID] == nil, !loadingBotIDs.contains(botID) else { return }
        loadingBotIDs.insert(botID)
        defer { loadingBotIDs.remove(botID) }
        if let detail = (try? await store.fetchBot(botID)) {
            botDetails[botID] = detail
        }
    }

    private func roleOrder(_ bot: SummonBot, in room: SummonRoom) -> Int {
        if room.lead_bot_id == bot.id || bot.role_id == "group-lead" { return 0 }
        if bot.role_id == "eggbot" { return 2 }
        if bot.role_id == "tool-onboarding" { return 3 }
        return 1
    }

    private func roleBadge(_ bot: SummonBot, in room: SummonRoom) -> String? {
        if room.lead_bot_id == bot.id || bot.role_id == "group-lead" { return i18n.t("mobile.role.lead") }
        if bot.role_id == "eggbot" { return i18n.t("mobile.role.eggbot") }
        if bot.role_id == "tool-onboarding" { return i18n.t("mobile.role.onboarding") }
        return nil
    }

    var body: some View {
        List {
            if let error { Section { InlineError(message: error) } }
            if loading && executions.isEmpty && files.isEmpty {
                Section { ProgressView(i18n.t("mobile.panel.syncing")) }
            }

            Section(i18n.t("mobile.panel.groups_expand_hint")) {
                if activeGroups.isEmpty {
                    Text(i18n.t("mobile.panel.no_active_groups")).foregroundStyle(.secondary)
                }
                ForEach(activeGroups) { room in
                    roomRow(room)
                }
            }

            if !store.archivedRooms.isEmpty || !unassignedBots.isEmpty {
                Section(i18n.t("mobile.panel.archived_and_unassigned")) {
                    ForEach(store.archivedRooms) { room in
                        roomRow(room)
                    }
                    ForEach(unassignedBots) { bot in
                        NavigationLink {
                            BotDetailsView(botID: bot.id)
                        } label: {
                            HStack(spacing: 10) {
                                MemberAvatar(bot: bot, size: 32)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(bot.name).summonFont(.body, weight: .medium)
                                    Text(i18n.t("mobile.panel.not_in_active_group")).summonFont(.caption).foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                }
            }
            if nextCursor != nil {
                Button(i18n.t("mobile.panel.load_more_executions")) { Task { await reload(more: true) } }.disabled(loading)
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(SummonTheme.background)
        .refreshable { await reload() }
        .task(id: store.protocolReady) { if store.protocolReady { await reload() } }
    }

    @ViewBuilder
    private func roomRow(_ room: SummonRoom) -> some View {
        let isExpanded = Binding(
            get: { expandedRooms.contains(room.id) },
            set: { open in
                withAnimation(.easeInOut(duration: 0.22)) {
                    if open { expandedRooms.insert(room.id) } else { expandedRooms.remove(room.id) }
                }
            }
        )
        let members = room.members
            .filter { $0 != "user" }
            .compactMap { id in store.bots.first { $0.id == id } }
            .sorted { roleOrder($0, in: room) < roleOrder($1, in: room) }
        let roomExecs = executionsForRoom(room.id)
        let liveCount = roomExecs.filter { overviewLiveStatuses.contains($0["status"].stringValue) }.count
        let roomFiles = filesForRoom(room.id)

        DisclosureGroup(isExpanded: isExpanded) {
            Button {
                onOpenRoom(room.id)
            } label: {
                Label(i18n.t("mobile.panel.enter_group"), systemImage: "arrow.up.right.circle")
                    .summonFont(.subheadline, weight: .medium)
            }

            ForEach(members) { bot in
                botSubRow(bot: bot, room: room)
            }

            if !roomFiles.isEmpty {
                DisclosureGroup {
                    ForEach(roomFiles, id: \.prettyPrinted) { file in
                        if let ref = SummonReference(file["ref"]) {
                            NavigationLink {
                                SummonFileView(ref: ref, room: SummonReference(kind: "room", id: room.id))
                            } label: {
                                HStack {
                                    Image(systemName: "doc.text").foregroundStyle(.secondary)
                                    Text(file["name"].string ?? file["path"].string ?? store.label(ref, using: i18n))
                                        .lineLimit(1)
                                    Spacer()
                                    Text("v\(file["revision"].int ?? 1)")
                                        .summonFont(.caption).foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                } label: {
                    Label(i18n.t("mobile.panel.shared_files_count", ["count": roomFiles.count]), systemImage: "book")
                        .summonFont(.subheadline, weight: .medium)
                }
            }
        } label: {
            HStack(spacing: 12) {
                RoomAvatar(room: room, size: 38)
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 6) {
                        Text(room.name).summonFont(.body, weight: .semibold).lineLimit(1)
                        if room.isArchived {
                            Text(i18n.t("mobile.panel.archived_short")).summonFont(.caption2).foregroundStyle(.secondary)
                        }
                        if liveCount > 0 {
                            Circle().fill(SummonTheme.ok).frame(width: 7, height: 7)
                        }
                    }
                    let metaParts: [String?] = [
                        i18n.t("room.partner_count", ["count": members.count]),
                        liveCount > 0 ? i18n.t("mobile.panel.live_count", ["count": liveCount]) : (roomExecs.isEmpty ? nil : i18n.t("mobile.panel.exec_count", ["count": roomExecs.count])),
                        roomFiles.isEmpty ? nil : i18n.t("mobile.panel.file_count", ["count": roomFiles.count])
                    ]
                    let meta = metaParts.compactMap { $0 }.joined(separator: " · ")
                    Text(meta).summonFont(.caption).foregroundStyle(.secondary)
                }
            }
            .padding(.vertical, 3)
        }
    }

    @ViewBuilder
    private func botSubRow(bot: SummonBot, room: SummonRoom) -> some View {
        let key = "\(room.id):\(bot.id)"
        let isExpanded = Binding(
            get: { expandedBots.contains(key) },
            set: { open in
                withAnimation(.easeInOut(duration: 0.2)) {
                    if open { expandedBots.insert(key) } else { expandedBots.remove(key) }
                }
                if open {
                    Task { await ensureBotDetails(bot.id) }
                }
            }
        )
        let execs = executionsFor(roomID: room.id, botID: bot.id)
        let mems = memoriesFor(bot: bot, roomID: room.id)
        let bFiles = filesForBot(bot.id)
        let liveCount = execs.filter { overviewLiveStatuses.contains($0["status"].stringValue) }.count
        let badge = roleBadge(bot, in: room)

        DisclosureGroup(isExpanded: isExpanded) {
            NavigationLink {
                BotDetailsView(botID: bot.id)
            } label: {
                Label(i18n.t("mobile.bot.view_edit"), systemImage: "person.text.rectangle")
                    .summonFont(.footnote)
            }
            botExecutionLinks(execs)
            botMemories(mems)
            botFileLinks(bFiles)
            if execs.isEmpty && mems.isEmpty && bFiles.isEmpty {
                Text(i18n.t("mobile.panel.no_exec_or_memory"))
                    .summonFont(.caption).foregroundStyle(.secondary)
            }
        } label: {
            HStack(spacing: 10) {
                MemberAvatar(bot: bot, size: 32)
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 5) {
                        Text(bot.name).summonFont(.subheadline, weight: .medium).lineLimit(1)
                        if let badge {
                            Text(badge).summonFont(.caption2).foregroundStyle(.secondary)
                        }
                        if liveCount > 0 {
                            Circle().fill(SummonTheme.ok).frame(width: 6, height: 6)
                        }
                    }
                    let summaryParts: [String?] = [
                        execs.isEmpty ? nil : i18n.t("mobile.panel.exec_count", ["count": execs.count]),
                        mems.isEmpty ? nil : i18n.t("mobile.panel.memory_count", ["count": mems.count]),
                        bFiles.isEmpty ? nil : i18n.t("mobile.panel.file_count", ["count": bFiles.count])
                    ]
                    let summaryBits = summaryParts.compactMap { $0 }.joined(separator: " · ")
                    Text(summaryBits.isEmpty ? i18n.t("mobile.status.idle") : summaryBits)
                        .summonFont(.caption).foregroundStyle(.secondary)
                }
            }
        }
    }

    @ViewBuilder
    private func botExecutionLinks(_ execs: [SummonJSONValue]) -> some View {
        if !execs.isEmpty {
            Text(i18n.t("mobile.panel.exec_sessions_count", ["count": execs.count]))
                .summonFont(.caption, weight: .semibold).foregroundStyle(.secondary)
            ForEach(Array(execs.prefix(8).enumerated()), id: \.offset) { _, ex in
                let status = ex["status"].stringValue
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 6) {
                        Text(SummonFormat.status(status, i18n: i18n))
                            .summonFont(.caption2, weight: .semibold)
                            .foregroundStyle(overviewLiveStatuses.contains(status) ? SummonTheme.ok : status == "failed" ? SummonTheme.warn : .secondary)
                        Text(ex["kind"].string == "conversation" ? i18n.t("mobile.work.internal_chat") : (ex["engine"].string ?? i18n.t("mobile.work.execution_short")))
                            .summonFont(.caption2).foregroundStyle(.secondary)
                    }
                    Text(executionReadableSummary(ex, i18n: i18n))
                        .summonFont(.footnote).foregroundStyle(.primary).lineLimit(2)
                }
                .padding(.vertical, 2)
            }
        }
    }

    @ViewBuilder
    private func botMemories(_ mems: [SummonJSONValue]) -> some View {
        if !mems.isEmpty {
            Text(i18n.t("mobile.panel.memories_count", ["count": mems.count]))
                .summonFont(.caption, weight: .semibold).foregroundStyle(.secondary)
            ForEach(Array(mems.prefix(8).enumerated()), id: \.offset) { _, mem in
                VStack(alignment: .leading, spacing: 3) {
                    Text(memoryScopeLabel(mem, rooms: store.rooms, i18n: i18n))
                        .summonFont(.caption2).foregroundStyle(.secondary)
                    Text(memorySummaryText(mem, i18n: i18n))
                        .summonFont(.footnote).foregroundStyle(.primary).lineLimit(3)
                }
                .padding(.vertical, 2)
            }
        }
    }

    @ViewBuilder
    private func botFileLinks(_ bFiles: [SummonJSONValue]) -> some View {
        if !bFiles.isEmpty {
            Text(i18n.t("mobile.panel.private_files_count", ["count": bFiles.count]))
                .summonFont(.caption, weight: .semibold).foregroundStyle(.secondary)
            ForEach(bFiles, id: \.prettyPrinted) { file in
                if let ref = SummonReference(file["ref"]) {
                    NavigationLink {
                        SummonFileView(ref: ref)
                    } label: {
                        HStack {
                            Image(systemName: "doc").foregroundStyle(.secondary)
                            Text(file["name"].string ?? file["path"].string ?? store.label(ref, using: i18n)).lineLimit(1)
                            Spacer()
                            Text("v\(file["revision"].int ?? 1)").summonFont(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
            }
        }
    }

    private func reload(more: Bool = false) async {
        guard store.protocolReady, !loading else { return }
        loading = true; error = nil
        defer { loading = false }
        do {
            let page = try await store.executionPage("/api/executions", cursor: more ? nextCursor : nil)
            guard !Task.isCancelled else { return }
            executions = (more ? executions : []) + (page["items"].array ?? [])
            nextCursor = page["next_cursor"].string
            if !more {
                files = try await store.list("/api/files")
                botDetails = [:]
            }
        } catch {
            if !Task.isCancelled { self.error = error.localizedDescription }
        }
    }
}
