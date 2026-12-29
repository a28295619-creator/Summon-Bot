import SwiftUI

private enum ConversationRoute: Hashable {
    case room(String)
    case newGroup
    case hidden
}

private enum HomeSheet: Identifiable {
    case panel
    case settings
    case quota(String)
    case archived
    case roomDetails(String)
    var id: String {
        switch self {
        case .panel: "panel"
        case .settings: "settings"
        case .quota(let role): "quota:\(role)"
        case .archived: "archived"
        case .roomDetails(let id): "room:\(id)"
        }
    }
}

struct ConversationListView: View {
    @Environment(SummonStore.self) var store
    @Environment(SummonAppUpdater.self) private var updater
    @Environment(\.summonI18n) private var i18n
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @AppStorage(SummonDisplayKey.appearance) private var appearanceRaw = SummonAppearance.system.rawValue
    @AppStorage(SummonDisplayKey.font) private var fontPercentage = 100.0
    @State private var path: [ConversationRoute] = []
    @State private var query = ""
    @State private var org = HomeOrganization()
    @State private var loadedEndpoint: String?
    @State private var showProfileMenu = false
    @State private var activeSheet: HomeSheet?
    @State private var newFolderAlert = false
    @State private var newFolderName = ""
    @State private var pendingMoveKey: String?
    @State private var renamingFolder: HomeFolder?
    @State private var renameFolderText = ""
    @State private var archiveTargetRoom: SummonRoom?
    @State private var showArchiveConfirm = false
    @State private var deletingFolder: HomeFolder?
    @State private var focusDropdownOpen = true
    @State private var focusExpandedAll = false
    @State private var assistantQuery = ""
    @State private var openingPush = false
    @FocusState private var searchFocused: Bool

    private var rows: ConversationRows { ConversationRows(store: store, i18n: i18n) }

    private var directory: ConversationDirectory {
        ConversationDirectory(store: store, query: query, org: org, i18n: i18n)
    }

    var body: some View {
        ZStack(alignment: .topLeading) {
            conversationNavigation
            if showProfileMenu {
                Color.black.opacity(0.18)
                    .ignoresSafeArea()
                    .contentShape(Rectangle())
                    .onTapGesture {
                        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.14)) {
                            showProfileMenu = false
                        }
                    }
                    .transition(.opacity)
                    .zIndex(10)

                ConversationProfileMenu(
                    showProfileMenu: $showProfileMenu, hiddenCount: directory.hiddenEntries.count,
                    openQuota: { openProfileSheet(.quota($0)) }, openPanel: { openProfileSheet(.panel) },
                    openSettings: { openProfileSheet(.settings) }, openHidden: { openProfileRoute(.hidden) }
                )
                    .background(SummonTheme.surfaceElevated, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                    .overlay {
                        RoundedRectangle(cornerRadius: 20, style: .continuous)
                            .strokeBorder(SummonTheme.bubbleStroke, lineWidth: 0.8)
                    }
                    .shadow(color: Color.black.opacity(0.16), radius: 20, x: 0, y: 8)
                    .padding(.top, 52)
                    .padding(.leading, 16)
                    .transition(.opacity.combined(with: .scale(scale: 0.94, anchor: .topLeading)))
                    .zIndex(11)
            }
        }
        .alert(i18n.t("protect.room.archive.title"), isPresented: $showArchiveConfirm) {
            Button(i18n.t("protect.room.archive.confirm"), role: .destructive) {
                let target = archiveTargetRoom
                archiveTargetRoom = nil
                if let target {
                    Task { try? await store.archiveRoom(target) }
                }
            }
            Button(i18n.t("protect.room.archive.cancel"), role: .cancel) { archiveTargetRoom = nil }
        } message: {
            if let room = archiveTargetRoom {
                Text(archiveConfirmMessage(for: room))
            }
        }
        .alert(
            i18n.t("protect.folder.delete.title"),
            isPresented: Binding(get: { deletingFolder != nil }, set: { if !$0 { deletingFolder = nil } })
        ) {
            Button(i18n.t("protect.folder.delete.confirm"), role: .destructive) {
                if let folder = deletingFolder { org.deleteFolder(id: folder.id) }
                deletingFolder = nil
            }
            Button(i18n.t("protect.folder.delete.cancel"), role: .cancel) { deletingFolder = nil }
        } message: {
            if let folder = deletingFolder {
                Text(i18n.t("protect.folder.delete.body", ["name": folder.name]))
            }
        }
    }

    private var conversationNavigation: some View {
        NavigationStack(path: $path) {
            conversationList
                .navigationDestination(for: ConversationRoute.self) { route in
                    switch route {
                    case .room(let id):
                        ChatView(roomID: id, onJumpRoom: { targetID in
                            openRoom(targetID)
                        }).id([store.activeNodeID, id])
                    case .newGroup:
                        NewGroupDraftView { room in
                            path = [.room(room.id)]
                        }
                    case .hidden:
                        HiddenConversationsView(entries: directory.hiddenEntries) { key in
                            org.setHidden(key, hidden: false)
                        }
                    }
                }
                .onAppear {
                    if loadedEndpoint != store.settings.baseURL {
                        loadedEndpoint = store.settings.baseURL
                        org = HomeOrganization.load(for: store.settings.baseURL)
                    }
                }
                .onChange(of: store.settings.baseURL) { _, newURL in
                    loadedEndpoint = newURL
                    org = HomeOrganization.load(for: newURL)
                }
                .onChange(of: org) { _, updated in
                    updated.save(for: store.settings.baseURL)
                }
                .onChange(of: [SummonPush.shared.destinationNodeID, SummonPush.shared.destinationRoomID], initial: true) { _, _ in openNotification() }
                .onChange(of: store.onlineNodes.map(\.id)) { _, _ in openNotification() }
                .onChange(of: store.protocolReady) { _, _ in openNotification() }
                .onChange(of: store.isConnected) { _, connected in if connected { openNotification() } }
                .onChange(of: store.settings) { old, new in
                    if old.baseURL != new.baseURL { path = [] }
                }
                .alert(i18n.t("room.new_folder"), isPresented: $newFolderAlert) {
                    TextField(i18n.t("mobile.home.folder_name_placeholder"), text: $newFolderName)
                    Button(i18n.t("common.cancel"), role: .cancel) { pendingMoveKey = nil; newFolderName = "" }
                    Button(i18n.t("common.create")) {
                        if let folder = org.createFolder(named: newFolderName), let key = pendingMoveKey {
                            org.move(key, toFolder: folder.id)
                        }
                        pendingMoveKey = nil
                        newFolderName = ""
                    }
                }
                .alert(i18n.t("room.rename_folder"), isPresented: Binding(get: { renamingFolder != nil }, set: { if !$0 { renamingFolder = nil } })) {
                    TextField(i18n.t("mobile.home.folder_name_label"), text: $renameFolderText)
                    Button(i18n.t("common.cancel"), role: .cancel) { renamingFolder = nil }
                    Button(i18n.t("common.save")) {
                        if let folder = renamingFolder { org.renameFolder(id: folder.id, to: renameFolderText) }
                        renamingFolder = nil
                    }
                }
                .summonSheet(item: $activeSheet) { sheet in
                    profileSheet(sheet)
                }
        }
    }

    private var conversationList: some View {
        List {
            nodeFilter
            if store.isLoading && store.bots.isEmpty || store.protocolNotice != nil || store.errorMessage != nil || (!store.isConnected && !store.bots.isEmpty) {
                rows.connectionStatus
                    .listRowInsets(EdgeInsets(top: 6, leading: 20, bottom: 8, trailing: 20))
                    .listRowSeparator(.hidden)
                    .listRowBackground(Color.clear)
            }
            hubRow
            focusSection
            if !directory.pinnedEntries.isEmpty {
                pinnedGrid
                    .listRowInsets(EdgeInsets(top: 10, leading: 20, bottom: 16, trailing: 20))
                    .listRowSeparator(.hidden)
                    .listRowBackground(Color.clear)
            }
            folderRows
            emptyListMessage
            Color.clear
                .frame(height: 16)
                .listRowInsets(EdgeInsets())
                .listRowSeparator(.hidden)
                .listRowBackground(Color.clear)
        }
        .listStyle(.plain)
        .environment(\.defaultMinListRowHeight, 10)
        .scrollContentBackground(.hidden)
        .background(SummonTheme.background)
        .scrollDismissesKeyboard(.interactively)
        .scrollEdgeEffectStyle(.soft, for: .all)
        .refreshable { await store.refresh() }
        .overlay(alignment: .top) {
            LinearGradient(
                stops: [
                    .init(color: SummonTheme.background.opacity(0.95), location: 0.0),
                    .init(color: SummonTheme.background.opacity(0.68), location: 0.56),
                    .init(color: SummonTheme.background.opacity(0.0), location: 1.0)
                ],
                startPoint: .top,
                endPoint: .bottom
            )
            .frame(height: 108)
            .ignoresSafeArea(edges: .top)
            .allowsHitTesting(false)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) { bottomSearchBar }
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(.hidden, for: .navigationBar)
        .toolbar {
            conversationToolbar
        }
    }

    @ViewBuilder
    private var nodeFilter: some View {
        if store.hubNodes.count > 1 || !store.offlineNodes.isEmpty {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    Button {
                        store.filterNodeID = nil
                    } label: {
                        Text(i18n.t("mobile.home.all_nodes", ["count": store.onlineNodes.count]))
                            .font(.caption.weight(.medium))
                            .padding(.horizontal, 12).padding(.vertical, 6)
                            .background(store.filterNodeID == nil ? Color.primary : SummonTheme.surface, in: Capsule())
                            .foregroundStyle(store.filterNodeID == nil ? Color(uiColor: .systemBackground) : .primary)
                    }
                    .buttonStyle(.plain)
                    ForEach(store.onlineNodes) { node in
                        Button {
                            store.filterNodeID = node.id
                        } label: {
                            HStack(spacing: 5) {
                                Circle().fill(Color.green).frame(width: 6, height: 6)
                                Text(node.name)
                            }
                            .font(.caption.weight(.medium))
                            .padding(.horizontal, 12).padding(.vertical, 6)
                            .background(store.filterNodeID == node.id ? Color.primary : SummonTheme.surface, in: Capsule())
                            .foregroundStyle(store.filterNodeID == node.id ? Color(uiColor: .systemBackground) : .primary)
                        }
                        .buttonStyle(.plain)
                    }
                    ForEach(store.offlineNodes) { node in
                        HStack(spacing: 5) {
                            Circle().fill(Color.secondary.opacity(0.45)).frame(width: 6, height: 6)
                            Text(i18n.t("mobile.home.node_offline", ["name": node.name]))
                        }
                        .font(.caption)
                        .padding(.horizontal, 12).padding(.vertical, 6)
                        .background(SummonTheme.surface.opacity(0.55), in: Capsule())
                        .foregroundStyle(.secondary)
                    }
                }
                .padding(.horizontal, 20)
            }
            .listRowInsets(EdgeInsets(top: 6, leading: 0, bottom: 6, trailing: 0))
            .listRowSeparator(.hidden)
            .listRowBackground(Color.clear)
        }
    }

    @ViewBuilder
    private var hubRow: some View {
        if let hubEntry = directory.hubEntry {
            Button { openEntry(hubEntry) } label: {
                rows.hubEntryLabel(hubEntry)
            }
            .buttonStyle(SummonPressStyle(compact: true))
            .contextMenu {
                entryContextMenu(hubEntry)
            } preview: {
                entryPreviewCard(hubEntry)
            }
            .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: directory.focusEntries.isEmpty ? 10 : 4, trailing: 16))
            .listRowSeparator(.hidden)
            .listRowBackground(Color.clear)
        }
    }

    @ViewBuilder
    private var focusSection: some View {
        let items = directory.focusEntries
        if !items.isEmpty {
            let anyRunning = items.contains(where: \.isWorking)
            let anyConfirm = items.contains { $0.room.pending_prompt?.isStrongConfirm == true }
            let anyReply = !anyConfirm && items.contains { $0.room.pending_prompt != nil }
            let anyUnread = items.contains { $0.room.hasUnreadMessages }
            let totalFocusUnread = items.reduce(0) { $0 + $1.room.unreadCount }
            let canExpandAll = focusDropdownOpen && items.count > 2
            let isWindowed = canExpandAll && !focusExpandedAll
            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .center, spacing: 6) {
                    Button {
                        withAnimation(reduceMotion ? nil : .spring(response: 0.25, dampingFraction: 0.86)) {
                            focusDropdownOpen.toggle()
                        }
                    } label: {
                        HStack(spacing: 6) {
                            if anyRunning {
                                Circle()
                                    .fill(SummonTheme.ok)
                                    .frame(width: 6.5, height: 6.5)
                            }
                            Text(i18n.t("room.focus_talks"))
                                .summonFont(.caption, weight: .semibold)
                                .foregroundStyle(.secondary)
                            Text("\(items.count)")
                                .font(.caption2.weight(.semibold))
                                .padding(.horizontal, 6)
                                .padding(.vertical, 1.5)
                                .background(
                                    anyRunning ? SummonTheme.ok.opacity(0.14) : SummonTheme.surface,
                                    in: Capsule()
                                )
                                .foregroundStyle(anyRunning ? SummonTheme.ok : .secondary)
                            Image(systemName: "chevron.down")
                                .font(.system(size: 10, weight: .semibold))
                                .foregroundStyle(.tertiary)
                                .rotationEffect(.degrees(focusDropdownOpen ? 0 : -90))
                        }
                        .padding(.vertical, 3)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)

                    Spacer(minLength: 6)

                    if !focusDropdownOpen {
                        HStack(spacing: 5) {
                            if anyConfirm || anyReply {
                                Text(i18n.t(anyConfirm ? "room.pending_confirm" : "room.pending_reply"))
                                    .font(.caption2.weight(.bold))
                                    .padding(.horizontal, 6).padding(.vertical, 2)
                                    .background(
                                        anyConfirm ? Color(red: 0.918, green: 0.345, blue: 0.047) : Color.orange.opacity(0.22),
                                        in: Capsule()
                                    )
                                    .foregroundStyle(anyConfirm ? Color.white : Color.orange)
                            }
                            if anyUnread {
                                UnreadCrimsonBadge(
                                    count: totalFocusUnread,
                                    accentColor: anyConfirm ? Color(red: 0.918, green: 0.345, blue: 0.047) : nil
                                )
                            }
                        }
                    } else if canExpandAll {
                        Button {
                            withAnimation(reduceMotion ? nil : .spring(response: 0.26, dampingFraction: 0.86)) {
                                focusExpandedAll.toggle()
                            }
                        } label: {
                            Text(i18n.t(focusExpandedAll ? "common.collapse" : "common.expand_all"))
                                .font(.caption2.weight(.medium))
                                .padding(.horizontal, 9)
                                .padding(.vertical, 4)
                                .background(
                                    focusExpandedAll ? SummonTheme.surface : SummonTheme.surfaceElevated.opacity(0.85),
                                    in: Capsule()
                                )
                                .overlay {
                                    if !focusExpandedAll {
                                        Capsule().strokeBorder(SummonTheme.hairline, lineWidth: 0.7)
                                    }
                                }
                                .foregroundStyle(focusExpandedAll ? .primary : .secondary)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 4)

                if focusDropdownOpen {
                    if isWindowed {
                        let scale = CGFloat(min(160, max(90, fontPercentage)) / 100)
                        let windowHeight = 178 * scale
                        ScrollView(.vertical, showsIndicators: true) {
                            VStack(spacing: 8) {
                                ForEach(items) { focus in
                                    focusNoteButton(focus)
                                }
                            }
                            .padding(.top, 2)
                            .padding(.trailing, 3)
                            .padding(.bottom, 30)
                        }
                        .frame(height: windowHeight)
                        .overlay(alignment: .bottom) {
                            LinearGradient(
                                stops: [
                                    .init(color: SummonTheme.background.opacity(0), location: 0),
                                    .init(color: SummonTheme.background.opacity(0.72), location: 0.62),
                                    .init(color: SummonTheme.background, location: 1),
                                ],
                                startPoint: .top,
                                endPoint: .bottom
                            )
                            .frame(height: 28)
                            .allowsHitTesting(false)
                        }
                    } else {
                        VStack(spacing: 8) {
                            ForEach(items) { focus in
                                focusNoteButton(focus)
                            }
                        }
                        .padding(.top, 2)
                        .padding(.trailing, 3)
                        .padding(.bottom, 4)
                    }
                }
            }
            .listRowInsets(EdgeInsets(top: 6, leading: 16, bottom: 8, trailing: 16))
            .listRowSeparator(.hidden)
            .listRowBackground(Color.clear)
        }
    }

    private func focusNoteButton(_ focus: HomeEntry) -> some View {
        Button { openEntry(focus) } label: {
            rows.focusNoteCard(focus)
        }
        .buttonStyle(.plain)
        .contextMenu {
            entryContextMenu(focus)
        } preview: {
            entryPreviewCard(focus)
        }
    }

    @ViewBuilder
    private var folderRows: some View {
        if !directory.trimmedQuery.isEmpty {
            ForEach(directory.filteredEntries) { entry in
                conversationRowCell(entry)
            }
        } else {
            defaultFolderRows
            ForEach(org.folders) { folder in
                let folderKeys = Set(folder.keys)
                let entries = directory.unpinnedEntries.filter { folderKeys.contains($0.key) }
                folderHeaderRow(id: folder.id, title: folder.name, customFolder: folder)
                if !org.isCollapsed(folder.id) {
                    if entries.isEmpty {
                        Text(i18n.t("mobile.home.folder_empty_hint"))
                            .summonFont(.caption)
                            .foregroundStyle(.tertiary)
                            .listRowInsets(EdgeInsets(top: 8, leading: 22, bottom: 14, trailing: 22))
                            .listRowSeparator(.hidden)
                            .listRowBackground(Color.clear)
                    } else {
                        ForEach(entries) { entry in
                            conversationRowCell(entry)
                        }
                    }
                }
            }
        }
    }

    @ViewBuilder
    private var defaultFolderRows: some View {
        if !directory.defaultFolderEntries.isEmpty || !directory.assistantRooms.isEmpty {
            folderHeaderRow(id: defaultFolderID, title: i18n.t("room.groups"), customFolder: nil)
            if !org.isCollapsed(defaultFolderID) {
                ForEach(directory.defaultFolderEntries) { entry in
                    conversationRowCell(entry)
                }
                if !directory.assistantRooms.isEmpty {
                    Button { activeSheet = .archived } label: {
                        HStack(spacing: 12) {
                            ZStack {
                                Circle().fill(SummonTheme.surface).frame(width: 44, height: 44)
                                Image(systemName: "archivebox").font(.system(size: 18, weight: .medium)).foregroundStyle(.secondary)
                            }
                            VStack(alignment: .leading, spacing: 3) {
                                HStack {
                                    Text(i18n.t("room.assistant"))
                                        .summonFont(.body, weight: .medium)
                                        .foregroundStyle(.primary)
                                    Spacer()
                                    Text("\(directory.assistantRooms.count)")
                                        .summonFont(.caption2, weight: .medium)
                                        .foregroundStyle(.secondary)
                                }
                                Text(directory.assistantRooms.prefix(3).map(\.name).joined(separator: ", "))
                                    .summonFont(.footnote)
                                    .foregroundStyle(.secondary)
                                    .lineLimit(1)
                            }
                        }
                        .padding(.vertical, 6)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .listRowInsets(EdgeInsets(top: 4, leading: 20, bottom: 4, trailing: 20))
                    .listRowSeparator(.hidden)
                    .listRowBackground(Color.clear)
                }
            }
        }
    }

    @ViewBuilder
    private var emptyListMessage: some View {
        if directory.allEntries.isEmpty && directory.assistantRooms.isEmpty && !store.isLoading && store.protocolReady {
            ContentUnavailableView {
                Label(i18n.t("mobile.home.empty_title"), systemImage: "bubble.left.and.bubble.right")
            } description: {
                Text(i18n.t(store.errorMessage == nil ? "mobile.home.empty_desc" : "mobile.home.empty_error"))
            } actions: {
                Button(i18n.t("room.new_group")) { path.append(.newGroup) }.buttonStyle(.glass)
                Button(i18n.t("mobile.home.connection_settings")) { openProfileSheet(.settings) }
            }
            .padding(.top, 70)
            .listRowSeparator(.hidden)
            .listRowBackground(Color.clear)
        } else if directory.filteredEntries.isEmpty && !directory.trimmedQuery.isEmpty {
            ContentUnavailableView {
                Label(i18n.t("mobile.home.no_search_results", ["query": directory.trimmedQuery]), systemImage: "magnifyingglass")
            }
            .padding(.top, 50)
            .listRowSeparator(.hidden)
            .listRowBackground(Color.clear)
        }
    }

    @ToolbarContentBuilder
    private var conversationToolbar: some ToolbarContent {
        ToolbarItem(placement: .topBarLeading) {
            Button {
                if !showProfileMenu { searchFocused = false }
                withAnimation(reduceMotion ? nil : .spring(response: 0.24, dampingFraction: 0.88)) {
                    showProfileMenu.toggle()
                }
            } label: {
                OwnerAvatarView(
                    name: store.userAvatarFallbackName,
                    signedIn: store.hasOwnerIdentity,
                    size: 34,
                    avatarPath: store.userProfile?.normalizedAvatarPath
                )
                    .overlay { Circle().strokeBorder(SummonTheme.bubbleStroke, lineWidth: 1) }
                    .overlay(alignment: .bottomTrailing) {
                        Circle().fill(store.isConnected ? SummonTheme.ok : .gray)
                            .frame(width: 9, height: 9)
                            .overlay { Circle().strokeBorder(SummonTheme.background, lineWidth: 1.8) }
                            .offset(x: 1, y: 1)
                    }
                    .overlay(alignment: .topTrailing) {
                        if updater.hasUpdate {
                            Circle().fill(SummonTheme.ok)
                                .frame(width: 9, height: 9)
                                .overlay { Circle().strokeBorder(SummonTheme.background, lineWidth: 1.8) }
                                .offset(x: 1, y: -1)
                        }
                    }
            }
            .buttonStyle(.plain)
            .accessibilityLabel(i18n.t("mobile.home.a11y_profile_menu", [
                "name": store.userDisplayName,
                "status": i18n.t(store.isConnected ? "mobile.settings.connected_short" : "mobile.settings.connecting_short"),
            ]))
        }
        if let latest = updater.latest {
            ToolbarItem(placement: .topBarLeading) {
                Button {
                    updater.openTestFlight()
                } label: {
                    HStack(spacing: 5) {
                        Image(systemName: "arrow.down.circle.fill")
                            .font(.system(size: 13, weight: .semibold))
                        Text(i18n.t("ios.update.pill", ["version": latest.version]))
                            .font(.system(size: 12.5, weight: .semibold))
                            .lineLimit(1)
                            .fixedSize()
                    }
                    .foregroundStyle(SummonTheme.onOk)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(SummonTheme.ok, in: Capsule())
                }
                .buttonStyle(SummonPressStyle(compact: true))
                .accessibilityLabel(i18n.t("ios.update.new_version_testflight", ["version": latest.version]))
            }
        }
        ToolbarItem(placement: .topBarTrailing) {
            Button { path.append(.newGroup) } label: {
                Image(systemName: "plus").summonFont(.title2)
            }
            .accessibilityLabel(i18n.t("room.new_group"))
            .disabled(!store.protocolReady)
        }
    }

    @ViewBuilder
    private func profileSheet(_ sheet: HomeSheet) -> some View {
        switch sheet {
        case .panel:
            NavigationStack {
                WorkspacePanelView(embedded: true) { roomID in
                    activeSheet = nil
                    openRoom(roomID)
                }
            }
            .presentationDetents([.medium, .large])
            .presentationDragIndicator(.visible)
            .presentationCornerRadius(28)
        case .settings:
            NavigationStack {
                ConnectionSettingsView(embedded: true)
            }
            .presentationDetents([.medium, .large])
            .presentationDragIndicator(.visible)
            .presentationCornerRadius(28)
        case .quota(let tankID):
            let allTanks = modelQuotaTanks(from: store.modelSummary)
            let selectedTank = allTanks.first(where: { $0["id"].stringValue == tankID })
                ?? allTanks.first
                ?? store.modelSummary[tankID]
            NavigationStack {
                ModelQuotaDetailsView(item: selectedTank, allTanks: allTanks, embedded: true)
            }
            .presentationDetents([.medium, .large])
            .presentationDragIndicator(.visible)
            .presentationCornerRadius(28)
        case .archived:
            archivedRoomsSheet
        case .roomDetails(let id):
            NavigationStack {
                RoomDetailsView(roomID: id)
            }
        }
    }

    @ViewBuilder
    private var archivedRoomsSheet: some View {
        let q = assistantQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        let displayed = q.isEmpty ? directory.assistantRooms : directory.assistantRooms.filter { $0.name.localizedCaseInsensitiveContains(q) }
        NavigationStack {
            List {
                if displayed.isEmpty && !q.isEmpty {
                    Text(i18n.t("mobile.home.shelf_no_match"))
                        .foregroundStyle(.secondary)
                }
                ForEach(displayed) { room in
                    let tag = i18n.t(
                        room.isArchived ? "room.archived_badge"
                            : (room.isFocus ? "room.focus_badge"
                                : (room.resolvedShelfPolicy == "quiet_background" ? "room.quiet_badge" : "mobile.home.shelved_badge"))
                    )
                    HStack(spacing: 12) {
                        Button {
                            activeSheet = nil
                            path.append(.room(room.id))
                        } label: {
                            HStack(spacing: 12) {
                                RoomAvatar(room: room, size: 40, showOutline: false)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(room.name).summonFont(.body, weight: .medium).foregroundStyle(.primary).lineLimit(1)
                                    Text(i18n.t("mobile.home.tag_member_count", ["tag": tag, "count": room.members.count]))
                                        .summonFont(.caption).foregroundStyle(.secondary)
                                }
                                Spacer()
                            }
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        Button(i18n.t(room.isArchived ? "room.restore" : "mobile.home.pull_back")) {
                            Task {
                                if room.isArchived { try? await store.restoreRoom(room) }
                                else { try? await store.unshelveRoom(room) }
                            }
                        }
                        .summonFont(.caption, weight: .medium)
                        .buttonStyle(.bordered)
                    }
                }
            }
            .searchable(text: $assistantQuery, prompt: Text(i18n.t("mobile.home.shelf_search_placeholder")))
            .navigationTitle(i18n.t("room.assistant"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(i18n.t("common.close")) { activeSheet = nil }
                }
            }
        }
    }

    private var bottomSearchBar: some View {
        GlassEffectContainer(spacing: 12) {
            HStack(spacing: 12) {
                Button { openProfileSheet(.settings) } label: {
                    Image(systemName: "gearshape")
                        .font(.system(size: 19, weight: .medium))
                        .foregroundStyle(.primary)
                        .frame(width: 48, height: 48)
                        .glassEffect(.regular, in: Circle())
                }
                .buttonStyle(SummonPressStyle(compact: true))
                .accessibilityLabel(i18n.t("settings.title"))

                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass")
                        .font(.system(size: 17, weight: .medium))
                        .foregroundStyle(.secondary)
                    TextField(i18n.t("room.search_placeholder"), text: $query)
                        .focused($searchFocused)
                        .submitLabel(.search)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    if !query.isEmpty {
                        Button { query = "" } label: {
                            Image(systemName: "xmark.circle.fill")
                                .font(.system(size: 16))
                                .foregroundStyle(.tertiary)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(i18n.t("mobile.home.clear_search"))
                    }
                }
                .padding(.horizontal, 16)
                .frame(height: 48)
                .glassEffect(.regular, in: Capsule())
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 18)
        .padding(.bottom, 10)
        .background(alignment: .bottom) {
            LinearGradient(
                stops: [
                    .init(color: SummonTheme.background.opacity(0.0), location: 0.0),
                    .init(color: SummonTheme.background.opacity(0.66), location: 0.30),
                    .init(color: SummonTheme.background.opacity(0.92), location: 0.62),
                    .init(color: SummonTheme.background.opacity(0.98), location: 1.0)
                ],
                startPoint: .top,
                endPoint: .bottom
            )
            .ignoresSafeArea(edges: .bottom)
            .allowsHitTesting(false)
        }
    }

    private var pinnedGrid: some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 10, alignment: .top), count: 3), spacing: 14) {
            ForEach(directory.pinnedEntries) { entry in
                Button { openEntry(entry) } label: {
                    rows.pinnedTile(entry)
                }
                .buttonStyle(.plain)
                .contentShape(.contextMenuPreview, RoundedRectangle(cornerRadius: 17, style: .continuous))
                .contextMenu {
                    entryContextMenu(entry)
                } preview: {
                    entryPreviewCard(entry)
                }
            }
        }
    }

    @ViewBuilder
    private func folderHeaderRow(id: String, title: String, customFolder: HomeFolder?) -> some View {
        let collapsed = org.isCollapsed(id)
        let headerButton = Button {
            withAnimation(reduceMotion ? nil : .spring(response: 0.3, dampingFraction: 0.84)) {
                org.toggleCollapsed(id)
            }
        } label: {
            HStack(spacing: 5) {
                Text(title)
                    .summonFont(.subheadline, weight: .medium)
                    .foregroundStyle(.secondary)
                Image(systemName: "chevron.down")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(.tertiary)
                    .rotationEffect(.degrees(collapsed ? -90 : 0))
                Spacer()
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)

        Group {
            if let customFolder {
                headerButton.contextMenu {
                    Button(i18n.t("room.rename_folder"), systemImage: "pencil") {
                        renameFolderText = customFolder.name
                        renamingFolder = customFolder
                    }
                    Button(i18n.t("protect.folder.delete.trigger"), systemImage: "trash", role: .destructive) {
                        deletingFolder = customFolder
                    }
                }
            } else {
                headerButton
            }
        }
        .listRowInsets(EdgeInsets(top: 20, leading: 22, bottom: 8, trailing: 22))
        .listRowSeparator(.hidden)
        .listRowBackground(Color.clear)
    }

    private func toggleEntryPin(_ entry: HomeEntry) {
        if entry.isFocus || entry.isArchived {
            withAnimation(reduceMotion ? nil : .spring(response: 0.32, dampingFraction: 0.82)) {
                org.togglePin(entry.key)
            }
            return
        }
        let nextPolicy = entry.room.isPinnedByPolicy ? "auto" : "pinned"
        withAnimation(reduceMotion ? nil : .spring(response: 0.32, dampingFraction: 0.82)) {
            if nextPolicy == "pinned" {
                if !org.isPinned(entry.key) { org.togglePin(entry.key) }
            } else {
                if org.isPinned(entry.key) { org.togglePin(entry.key) }
            }
        }
        Task { try? await store.setRoomShelfPolicy(entry.room, policy: nextPolicy) }
    }

    private func conversationRowCell(_ entry: HomeEntry) -> some View {
        let pinned = entry.room.isPinnedByPolicy
        return Button { openEntry(entry) } label: {
            rows.entryRowLabel(entry)
        }
        .buttonStyle(.plain)
        .contentShape(.contextMenuPreview, RoundedRectangle(cornerRadius: 14))
        .contextMenu {
            entryContextMenu(entry)
        } preview: {
            entryPreviewCard(entry)
        }
        .listRowInsets(EdgeInsets(top: 15, leading: 20, bottom: 15, trailing: 20))
        .listRowSeparator(.hidden)
        .listRowBackground(Color.clear)
        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
            Button(role: .destructive) {
                withAnimation(reduceMotion ? nil : .spring(response: 0.32, dampingFraction: 0.84)) {
                    org.setHidden(entry.key, hidden: true)
                }
            } label: {
                Label(i18n.t("mobile.home.hide"), systemImage: "eye.slash.fill")
            }
            .tint(.red)

            if !entry.isFocus && !entry.isArchived {
                Button {
                    toggleEntryPin(entry)
                } label: {
                    Label(i18n.t(pinned ? "room.unpin" : "room.pinned"), systemImage: pinned ? "pin.slash.fill" : "pin.fill")
                }
                .tint(Color(uiColor: .systemGray2))
            }
        }
    }

    private func entryPreviewCard(_ entry: HomeEntry) -> some View {
        let botsSnapshot = store.bots
        let scheme = (SummonAppearance(rawValue: appearanceRaw) ?? .system).colorScheme
        return VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                rows.entryAvatar(entry, size: 28, bots: botsSnapshot, background: SummonTheme.surfaceElevated)
                Text(entry.title)
                    .summonFont(.headline)
                    .foregroundStyle(.primary)
                    .lineLimit(1)
                Spacer()
                if !entry.timestamp.isEmpty {
                    Text(entry.timestamp)
                        .summonFont(.caption2)
                        .foregroundStyle(.tertiary)
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 14)

            Rectangle()
                .fill(SummonTheme.hairline)
                .frame(height: 0.6)

            VStack(alignment: .leading, spacing: 10) {
                Text(entry.fullPreview)
                    .summonFont(.body)
                    .foregroundStyle(.primary)
                    .lineLimit(8)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(SummonTheme.botBubble, in: RoundedRectangle(cornerRadius: 16))
            }
            .padding(14)
        }
        .frame(width: 320, alignment: .leading)
        .fixedSize(horizontal: false, vertical: true)
        .background(SummonTheme.surfaceElevated)
        .preferredColorScheme(scheme)
        .environment(store)
    }

    @ViewBuilder
    private func entryContextMenu(_ entry: HomeEntry) -> some View {
        if entry.isHub {
            Button(i18n.t("mobile.home.menu_reminders_prefs"), systemImage: "info.circle") {
                activeSheet = .roomDetails(entry.roomID)
            }
            Button(i18n.t("mobile.home.menu_quiet_settings"), systemImage: "gearshape") {
                activeSheet = .settings
            }
        } else if entry.isFocus {
            Button(i18n.t("room.promote"), systemImage: "sparkles") {
                Task { try? await store.promoteRoom(entry.room) }
            }
            if !entry.isShelved && !entry.isArchived {
                Button(i18n.t("mobile.home.menu_accept_shelve"), systemImage: "archivebox") {
                    Task { try? await store.shelveRoom(entry.room) }
                }
            }
            Button(i18n.t("mobile.home.menu_topic_details"), systemImage: "info.circle") {
                activeSheet = .roomDetails(entry.roomID)
            }
            if entry.room.archivable == true && !entry.room.isArchived {
                Divider()
                Button(i18n.t("protect.room.archive.trigger"), systemImage: "pause.circle") {
                    archiveTargetRoom = entry.room
                    showArchiveConfirm = true
                }
            }
        } else {
            let pinned = entry.room.isPinnedByPolicy
            Button(i18n.t(pinned ? "room.unpin" : "room.pinned"), systemImage: pinned ? "pin.slash" : "pin") {
                toggleEntryPin(entry)
            }
            Menu(i18n.t("room.move_to"), systemImage: "folder") {
                let currentFolderID = org.folderID(for: entry.key)
                Button {
                    org.move(entry.key, toFolder: nil)
                } label: {
                    Label(i18n.t("room.groups"), systemImage: currentFolderID == nil ? "checkmark" : "folder")
                }
                ForEach(org.folders) { folder in
                    Button {
                        org.move(entry.key, toFolder: folder.id)
                    } label: {
                        Label(folder.name, systemImage: currentFolderID == folder.id ? "checkmark" : "folder")
                    }
                }
                Divider()
                Button(i18n.t("room.new_folder"), systemImage: "folder.badge.plus") {
                    pendingMoveKey = entry.key
                    newFolderName = ""
                    newFolderAlert = true
                }
            }
            Button(i18n.t("mobile.home.menu_group_details"), systemImage: "info.circle") {
                activeSheet = .roomDetails(entry.roomID)
            }
            if entry.room.archivable == true && !entry.room.isArchived {
                Divider()
                if !pinned && !entry.isShelved {
                    Button(i18n.t("room.shelve"), systemImage: "archivebox") {
                        Task { try? await store.shelveRoom(entry.room) }
                    }
                }
                Button(i18n.t("protect.room.archive.trigger"), systemImage: "pause.circle") {
                    archiveTargetRoom = entry.room
                    showArchiveConfirm = true
                }
            }
            Divider()
            Button(i18n.t("mobile.home.hide"), systemImage: "eye.slash", role: .destructive) {
                withAnimation(reduceMotion ? nil : .spring(response: 0.32, dampingFraction: 0.84)) {
                    org.setHidden(entry.key, hidden: true)
                }
            }
        }
    }

    private func archiveConfirmMessage(for room: SummonRoom) -> String {
        let roomTaskCount = (room.tasks ?? []).filter { ["active", "waiting"].contains($0.status) }.count
        let storeTaskCount = store.tasksForRoom(room.id).filter { ["active", "waiting"].contains($0.status) }.count
        let activeTasks = max(roomTaskCount, storeTaskCount)
        let liveSessions = (store.workStateForRoom(room.id)?.live_executions ?? store.activeExecutionsForRoom(room.id)).count
        var parts: [String] = []
        if activeTasks > 0 && liveSessions > 0 {
            parts.append(i18n.t("protect.room.archive.warn_tasks_sessions", ["tasks": activeTasks, "sessions": liveSessions]))
        } else if activeTasks > 0 {
            parts.append(i18n.t("protect.room.archive.warn_tasks_only", ["tasks": activeTasks]))
        } else if liveSessions > 0 {
            parts.append(i18n.t("protect.room.archive.warn_sessions_only", ["sessions": liveSessions]))
        }
        parts.append(i18n.t("protect.room.archive.body"))
        return parts.joined(separator: "\n\n")
    }

    private func openEntry(_ entry: HomeEntry) {
        if !entry.nodeID.isEmpty && entry.nodeID != store.activeNodeID {
            let connection = store.connectionGeneration
            Task {
                guard connection == store.connectionGeneration else { return }
                await store.switchNode(entry.nodeID)
                guard connection == store.connectionGeneration, store.activeNodeID == entry.nodeID else { return }
                openRoom(entry.room.id)
            }
        } else {
            openRoom(entry.room.id)
        }
    }

    private func openRoute(_ route: ConversationRoute) {
        if path.last != route { path.append(route) }
    }

    private func openProfileSheet(_ sheet: HomeSheet) {
        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.14)) {
            showProfileMenu = false
        }
        activeSheet = sheet
    }

    private func openProfileRoute(_ route: ConversationRoute) {
        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.14)) {
            showProfileMenu = false
        }
        openRoute(route)
    }

    private func openNotification() {
        guard let id = SummonPush.shared.destinationRoomID, !openingPush else { return }
        let targetNode = SummonPush.shared.destinationNodeID
        if let targetNode, !store.onlineNodes.contains(where: { $0.id == targetNode }) { return }
        guard store.protocolReady || (targetNode != nil && targetNode != store.activeNodeID) else { return }
        openingPush = true
        Task {
            defer {
                openingPush = false
                if SummonPush.shared.destinationRoomID != id || SummonPush.shared.destinationNodeID != targetNode { openNotification() }
            }
            do {
                guard try await store.openPushRoom(id, nodeID: targetNode),
                      SummonPush.shared.destinationRoomID == id, SummonPush.shared.destinationNodeID == targetNode else { return }
                showProfileMenu = false
                activeSheet = nil
                path = [.room(id)]
                SummonPush.shared.destinationRoomID = nil
                SummonPush.shared.destinationNodeID = nil
            } catch {
                guard SummonPush.shared.destinationRoomID == id, SummonPush.shared.destinationNodeID == targetNode else { return }
                store.errorMessage = error.localizedDescription
            }
        }
    }

    private func openRoom(_ id: String) { path.append(.room(id)) }
}
