import SwiftUI

struct RoomDetailsView: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    @Environment(\.dismiss) private var dismiss
    let roomID: String
    var canvasActions: (@MainActor () -> AnyView)? = nil
    @State private var editing = false
    @State private var confirmsLeave = false
    @State private var deletingGroup = false
    @State private var leaving = false
    @State private var error: String?
    @State private var playbookExpanded = false
    @State private var playbookLoaded = false
    @State private var playbookSaving = false
    @State private var playbookText = ""
    @State private var playbookSavedText = ""
    @State private var playbookMtimeMs: Double?
    @State private var playbookUpdatedAt: String?
    @State private var playbookEntryCount = 0
    @State private var playbookNotice: String?
    @State private var playbookError: String?

    private var room: SummonRoom? { store.room(id: roomID) }
    private var playbookPath: String { "/api/rooms/\(SummonAPIClient.component(roomID))/memory" }
    private var playbookRevisionToken: Int {
        (store.roomMemoryRevisions[roomID] ?? 0) + (store.roomMemoryRevisions[""] ?? 0)
    }
    private var directBot: SummonBot? {
        guard let room, !room.isGroup else { return nil }
        return room.members.compactMap { store.bot(id: $0) }.first
    }
    private var canEdit: Bool {
        guard let room else { return false }
        return store.protocolReady && room.revision != nil
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 22) {
                if let room {
                    let roomRef = SummonReference(kind: "room", id: roomID)
                    roomHeader(room)
                    if room.isFocus && !room.isArchived {
                        focusLifecycleCard(room)
                    }
                    if room.isGroup && !room.isHub && !room.isFocus && !room.isArchived {
                        shelfPolicyCard(room)
                    }
                    if room.isHub {
                        let reminders = store.summonDetail["upcoming_reminders"].array ?? []
                        let prefs = store.summonDetail["surface_preferences"].array?.compactMap(\.string) ?? []
                        upcomingReminders(reminders, roomRef: roomRef)
                        surfacePreferences(prefs)
                    }
                    roomShortcuts(room, roomRef: roomRef)
                    canvasActions?()
                    if room.isGroup || directBot == nil {
                        memberGrid(room)
                    }
                    if room.room_workspace != nil || room.isGroup {
                        roomWorkspacesCard(room)
                    }

                    // Project Playbook ("项目活规矩") for regular project group rooms
                    if room.isProjectPlaybookRoom {
                        projectPlaybookCard(room)
                    }
                    pinnedItems(room)
                    if let error { InlineError(message: error) }
                    roomLifecycleActions(room)
                }
            }
            .padding(.horizontal, 18)
            .padding(.bottom, 28)
        }
        .background(SummonTheme.background)
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) {
                Button(i18n.t("common.close"), systemImage: "xmark") { dismiss() }
                    .labelStyle(.iconOnly)
            }
            if canEdit {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(i18n.t("common.edit")) { editing = true }
                }
            }
        }
        .summonSheet(isPresented: $editing) { if let room { RoomEditView(room: room) } }
        .task(id: "\(roomID):\(store.protocolReady)") {
            guard store.protocolReady, room?.isProjectPlaybookRoom == true else { return }
            await loadPlaybook(silent: true, preserveDirty: false)
        }
        .onChange(of: playbookRevisionToken) { _, _ in
            guard store.protocolReady, room?.isProjectPlaybookRoom == true else { return }
            Task { await loadPlaybook(silent: true, preserveDirty: true) }
        }
        .confirmationDialog(
            deletingGroup
                ? (room.map { i18n.t("protect.room.delete.title_named", ["name": $0.name]) } ?? i18n.t("protect.room.delete.title"))
                : i18n.t("mobile.protect.room_leave.title"),
            isPresented: $confirmsLeave,
            titleVisibility: .visible
        ) {
            Button(i18n.t(deletingGroup ? "protect.room.delete.confirm" : "mobile.protect.room_leave.confirm"), role: .destructive) {
                guard let room, !leaving else { return }
                leaving = true
                Task {
                    defer { leaving = false }
                    do {
                        if deletingGroup { try await store.deleteGroup(room) }
                        else { try await store.leaveRoom(room) }
                        dismiss()
                    }
                    catch { self.error = error.localizedDescription }
                }
            }
            Button(i18n.t(deletingGroup ? "protect.room.delete.cancel" : "mobile.protect.room_leave.cancel"), role: .cancel) {}
        } message: {
            if deletingGroup {
                Text(i18n.t("protect.room.delete.body"))
            }
        }
    }

    @ViewBuilder
    private func roomHeader(_ room: SummonRoom) -> some View {
        VStack(spacing: 12) {
            if let bot = directBot {
                MemberAvatar(bot: bot, size: 88, motion: store.botMotion(for: bot.id, in: roomID), animated: true)
            } else {
                RoomAvatar(room: room, size: 92, workingBotIDs: store.workingBotIDsForRoom(roomID), animated: !room.isArchived)
            }
            VStack(spacing: 4) {
                Text(room.name)
                    .summonFont(.title2, weight: .semibold)
                    .multilineTextAlignment(.center)
                Text(
                    room.isHub
                        ? i18n.t("mobile.details.hub_subtitle_full")
                        : (room.isGroup
                            ? i18n.t("mobile.details.member_count", ["count": room.members.count])
                            : i18n.t(directBot?.isPaused == true ? "mobile.status.paused" : "mobile.details.direct_active"))
                )
                    .summonFont(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 8)
    }

    @ViewBuilder
    private func focusLifecycleCard(_ room: SummonRoom) -> some View {
        let suggested = room.attention?.promote_suggested == true
        VStack(alignment: .leading, spacing: 10) {
            Text(i18n.t(suggested ? "mobile.details.focus_suggested_title" : "mobile.details.focus_current_title"))
                .summonFont(.footnote, weight: .medium)
                .foregroundStyle(.primary)
            Text(i18n.t("mobile.details.focus_promote_desc"))
                .summonFont(.caption)
                .foregroundStyle(.secondary)
            HStack(spacing: 10) {
                Button {
                    guard canEdit, !leaving else { return }
                    leaving = true
                    Task {
                        defer { leaving = false }
                        do {
                            try await store.promoteRoom(room)
                            error = nil
                        } catch { self.error = error.localizedDescription }
                    }
                } label: {
                    Text(i18n.t("room.promote"))
                        .summonFont(.footnote, weight: .semibold)
                        .foregroundStyle(SummonTheme.userBubbleText)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 10)
                        .background(SummonTheme.userBubble, in: RoundedRectangle(cornerRadius: 12))
                }
                .buttonStyle(SummonPressStyle(compact: true))
                .disabled(!canEdit || leaving)

                if !room.isShelved {
                    Button {
                        guard canEdit, !leaving else { return }
                        leaving = true
                        Task {
                            defer { leaving = false }
                            do {
                                try await store.shelveRoom(room)
                                dismiss()
                            } catch { self.error = error.localizedDescription }
                        }
                    } label: {
                        Text(i18n.t("mobile.details.accept_shelve_short"))
                            .summonFont(.footnote, weight: .medium)
                            .foregroundStyle(.primary)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 10)
                            .background(SummonTheme.surface, in: RoundedRectangle(cornerRadius: 12))
                    }
                    .buttonStyle(SummonPressStyle(compact: true))
                    .disabled(!canEdit || leaving)
                }
            }
            if suggested {
                Button(i18n.t("mobile.details.keep_focus_no_remind")) {
                    Task { try? await store.dismissPromoteSuggestion(room) }
                }
                .summonFont(.caption)
                .foregroundStyle(.secondary)
                .disabled(!store.protocolReady || leaving)
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(SummonTheme.surfaceElevated, in: RoundedRectangle(cornerRadius: 18))
        .overlay {
            RoundedRectangle(cornerRadius: 18)
                .stroke(suggested ? SummonTheme.ok.opacity(0.55) : SummonTheme.bubbleStroke, lineWidth: 0.7)
        }
    }

    @ViewBuilder
    private func shelfPolicyCard(_ room: SummonRoom) -> some View {
        let current = room.resolvedShelfPolicy
        let options: [(String, String)] = [
            ("auto", i18n.t("mobile.details.shelf_auto")),
            ("pinned", i18n.t("room.pin_always")),
            ("quiet_background", i18n.t("mobile.details.shelf_quiet")),
        ]
        let hint: String = {
            switch current {
            case "pinned": return i18n.t("mobile.details.shelf_pinned_desc")
            case "quiet_background": return i18n.t("mobile.details.shelf_quiet_desc")
            default: return i18n.t("mobile.details.shelf_auto_desc")
            }
        }()
        VStack(alignment: .leading, spacing: 8) {
            Text(i18n.t("mobile.details.shelf_policy_title"))
                .summonFont(.subheadline, weight: .semibold)
            HStack(spacing: 6) {
                ForEach(options, id: \.0) { item in
                    let active = current == item.0
                    Button {
                        guard canEdit, !leaving, !active else { return }
                        leaving = true
                        Task {
                            defer { leaving = false }
                            do {
                                try await store.setRoomShelfPolicy(room, policy: item.0)
                                error = nil
                            } catch { self.error = error.localizedDescription }
                        }
                    } label: {
                        Text(item.1)
                            .summonFont(.caption, weight: active ? .semibold : .regular)
                            .foregroundStyle(active ? Color(uiColor: .systemBackground) : .primary)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 8)
                            .background(active ? Color.primary : SummonTheme.surface, in: RoundedRectangle(cornerRadius: 10))
                    }
                    .buttonStyle(.plain)
                    .disabled(!canEdit || leaving)
                }
            }
            Text(hint)
                .summonFont(.caption)
                .foregroundStyle(.secondary)
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(SummonTheme.surfaceElevated, in: RoundedRectangle(cornerRadius: 18))
        .overlay { RoundedRectangle(cornerRadius: 18).stroke(SummonTheme.bubbleStroke, lineWidth: 0.7) }
    }

    @ViewBuilder
    private func upcomingReminders(_ reminders: [SummonJSONValue], roomRef: SummonReference) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(i18n.t("mobile.details.pending_reminders_count", ["count": reminders.count]))
                    .summonFont(.footnote, weight: .semibold)
                    .foregroundStyle(.secondary)
                Spacer()
                NavigationLink(i18n.t("mobile.details.manage")) {
                    SummonObjectList(section: .wakeups, space: roomRef)
                }
                .summonFont(.caption)
            }
            if reminders.isEmpty {
                Text(i18n.t("mobile.details.no_reminders_hint"))
                    .summonFont(.footnote)
                    .foregroundStyle(.tertiary)
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(SummonTheme.surface, in: RoundedRectangle(cornerRadius: 12))
            } else {
                VStack(spacing: 8) {
                    ForEach(Array(reminders.enumerated()), id: \.offset) { _, item in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(item["note"].string?.isEmpty == false ? item["note"].stringValue : i18n.t("mobile.work.scheduled_reminder_plain"))
                                .summonFont(.subheadline, weight: .medium)
                            Text(SummonFormat.time(item["at"].string, i18n: i18n))
                                .summonFont(.caption)
                                .foregroundStyle(.secondary)
                        }
                        .padding(10)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(SummonTheme.surface, in: RoundedRectangle(cornerRadius: 12))
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func surfacePreferences(_ prefs: [String]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(i18n.t("mobile.details.learned_surface_prefs"))
                .summonFont(.footnote, weight: .semibold)
                .foregroundStyle(.secondary)
            if prefs.isEmpty {
                Text(i18n.t("mobile.details.no_surface_prefs_hint"))
                    .summonFont(.footnote)
                    .foregroundStyle(.tertiary)
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(SummonTheme.surface, in: RoundedRectangle(cornerRadius: 12))
            } else {
                VStack(spacing: 8) {
                    ForEach(prefs, id: \.self) { rule in
                        HStack(spacing: 8) {
                            Text(rule)
                                .summonFont(.footnote)
                                .foregroundStyle(.primary)
                            Spacer(minLength: 6)
                            Button {
                                Task {
                                    do { try await store.removeSurfacePreference(rule) }
                                    catch { self.error = error.localizedDescription }
                                }
                            } label: {
                                Label(i18n.t("protect.preference.delete.trigger"), systemImage: "xmark.circle.fill")
                                    .labelStyle(.iconOnly)
                                    .foregroundStyle(.secondary)
                            }
                            .buttonStyle(.plain)
                        }
                        .padding(10)
                        .background(SummonTheme.surface, in: RoundedRectangle(cornerRadius: 12))
                    }
                }
            }
        }
        .task(id: roomID) {
            _ = try? await store.loadSummonDetail()
        }
    }

    @ViewBuilder
    private func roomShortcuts(_ room: SummonRoom, roomRef: SummonReference) -> some View {
        HStack(spacing: 10) {
            if let bot = directBot {
                quickActionTile(i18n.t("mobile.details.bot_settings"), symbol: "slider.horizontal.3") {
                    BotDetailsView(botID: bot.id)
                }
            }
            quickActionTile(i18n.t(room.isGroup ? "mobile.details.group_files" : "room.tab.library"), symbol: "folder") {
                SummonObjectList(section: .files, space: roomRef)
            }
            quickActionTile(i18n.t("mobile.hub.tab_reminder"), symbol: "clock") {
                SummonObjectList(section: .wakeups, space: roomRef)
            }
            quickActionTile(i18n.t("room.tab.executions"), symbol: "terminal") {
                SummonObjectList(section: .executions, space: roomRef)
            }
            quickActionTile("Webhook", symbol: "bolt.horizontal") {
                RoomWebhooksView(roomID: roomID)
            }
        }
    }

    @ViewBuilder
    private func memberGrid(_ room: SummonRoom) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(i18n.t("room.tab.members"))
                    .summonFont(.footnote, weight: .semibold)
                    .foregroundStyle(.secondary)
                Spacer()
                Text("\(room.members.count)")
                    .summonFont(.caption)
                    .foregroundStyle(.tertiary)
            }
            .padding(.horizontal, 6)

            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12), count: 4), spacing: 16) {
                ForEach(room.members, id: \.self) { id in
                    memberTile(id: id)
                }
                if canEdit {
                    Button { editing = true } label: {
                        VStack(spacing: 7) {
                            ZStack {
                                Circle()
                                    .fill(SummonTheme.surface)
                                    .frame(width: 48, height: 48)
                                Circle()
                                    .strokeBorder(SummonTheme.hairline, style: StrokeStyle(lineWidth: 1, dash: [4, 3]))
                                    .frame(width: 48, height: 48)
                                Image(systemName: "plus")
                                    .font(.system(size: 18, weight: .medium))
                                    .foregroundStyle(.secondary)
                            }
                            Text(i18n.t("mobile.details.manage"))
                                .summonFont(.caption2)
                                .foregroundStyle(.secondary)
                                .lineLimit(1)
                        }
                        .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(SummonPressStyle(compact: true))
                    .accessibilityLabel(i18n.t("mobile.details.manage_members_a11y"))
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 16)
            .background(SummonTheme.surfaceElevated, in: RoundedRectangle(cornerRadius: 22))
            .overlay { RoundedRectangle(cornerRadius: 22).stroke(SummonTheme.bubbleStroke, lineWidth: 0.7) }
        }
    }

    @ViewBuilder
    private func roomWorkspacesCard(_ room: SummonRoom) -> some View {
        let attached = room.attached_workspaces ?? []
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(i18n.t("mobile.details.dual_workspaces"))
                    .summonFont(.footnote, weight: .semibold)
                    .foregroundStyle(.secondary)
                Spacer()
                if room.isGroup && canEdit {
                    Button(i18n.t("mobile.details.configure")) { editing = true }
                        .summonFont(.caption)
                }
            }
            .padding(.horizontal, 6)

            VStack(alignment: .leading, spacing: 10) {
                if let rw = room.room_workspace {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(i18n.t("mobile.details.default_ws_label"))
                            .summonFont(.caption2, weight: .semibold)
                            .foregroundStyle(.secondary)
                        Text(rw.path)
                            .summonFont(.caption)
                            .foregroundStyle(.primary)
                            .textSelection(.enabled)
                    }
                }
                if room.isGroup {
                    if room.room_workspace != nil {
                        Rectangle().fill(SummonTheme.hairline).frame(height: 0.6)
                    }
                    VStack(alignment: .leading, spacing: 4) {
                        Text(i18n.t("mobile.details.attached_ws_label"))
                            .summonFont(.caption2, weight: .semibold)
                            .foregroundStyle(.secondary)
                        if attached.isEmpty {
                            Text(i18n.t("mobile.details.attached_ws_none"))
                                .summonFont(.caption)
                                .foregroundStyle(.tertiary)
                        } else {
                            ForEach(attached) { ws in
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(ws.name)
                                        .summonFont(.caption, weight: .semibold)
                                        .foregroundStyle(.primary)
                                    Text(ws.path)
                                        .summonFont(.caption2)
                                        .foregroundStyle(.secondary)
                                        .textSelection(.enabled)
                                }
                            }
                        }
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
            .background(SummonTheme.surfaceElevated, in: RoundedRectangle(cornerRadius: 20))
            .overlay { RoundedRectangle(cornerRadius: 20).stroke(SummonTheme.bubbleStroke, lineWidth: 0.7) }
        }
    }

    @ViewBuilder
    private func pinnedItems(_ room: SummonRoom) -> some View {
        let pins = room.pins ?? []
        if !pins.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    Text(i18n.t("room.tab.pins"))
                        .summonFont(.footnote, weight: .semibold)
                        .foregroundStyle(.secondary)
                    Spacer()
                    Text("\(pins.count)")
                        .summonFont(.caption)
                        .foregroundStyle(.tertiary)
                }
                .padding(.horizontal, 6)

                VStack(spacing: 0) {
                    ForEach(Array(pins.enumerated()), id: \.element) { index, ref in
                        HStack(spacing: 10) {
                            NavigationLink { SummonReferenceView(ref: ref) } label: {
                                HStack(spacing: 10) {
                                    Image(systemName: "pin.fill")
                                        .font(.system(size: 12))
                                        .foregroundStyle(SummonTheme.ok)
                                    Text(store.label(ref, using: i18n))
                                        .summonFont(.subheadline)
                                        .foregroundStyle(.primary)
                                        .lineLimit(1)
                                    Spacer()
                                }
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)

                            Button {
                                Task {
                                    do { try await store.setPin(ref, in: room, remove: true) }
                                    catch { self.error = error.localizedDescription }
                                }
                            } label: {
                                Image(systemName: "xmark.circle.fill")
                                    .font(.system(size: 16))
                                    .foregroundStyle(.tertiary)
                            }
                            .buttonStyle(.plain)
                            .disabled(!store.protocolReady)
                            .accessibilityLabel(i18n.t("room.unpin"))
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 12)
                        if index < pins.count - 1 {
                            Rectangle()
                                .fill(SummonTheme.hairline)
                                .frame(height: 0.6)
                                .padding(.leading, 36)
                        }
                    }
                }
                .background(SummonTheme.surfaceElevated, in: RoundedRectangle(cornerRadius: 20))
                .overlay { RoundedRectangle(cornerRadius: 20).stroke(SummonTheme.bubbleStroke, lineWidth: 0.7) }
            }
        }
    }

    @ViewBuilder
    private func roomLifecycleActions(_ room: SummonRoom) -> some View {
        if room.isShelved {
            Button {
                guard !leaving else { return }
                leaving = true
                Task {
                    defer { leaving = false }
                    do {
                        try await store.unshelveRoom(room)
                        error = nil
                    } catch { self.error = error.localizedDescription }
                }
            } label: {
                Text(i18n.t(room.isFocus ? "room.unshelve_focus" : "room.unshelve"))
                    .summonFont(.subheadline, weight: .medium)
                    .foregroundStyle(.primary)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 14)
                    .background(SummonTheme.surfaceElevated, in: RoundedRectangle(cornerRadius: 16))
                    .overlay { RoundedRectangle(cornerRadius: 16).stroke(SummonTheme.bubbleStroke, lineWidth: 0.7) }
            }
            .buttonStyle(SummonPressStyle())
            .disabled(!canEdit || leaving)
            .padding(.top, 6)
        }

        if room.archivable == true && room.isArchived {
            Button {
                guard !leaving else { return }
                leaving = true
                Task {
                    defer { leaving = false }
                    do {
                        try await store.restoreRoom(room)
                        dismiss()
                    }
                    catch { self.error = error.localizedDescription }
                }
            } label: {
                Text(i18n.t("room.restore"))
                    .summonFont(.subheadline, weight: .medium)
                    .foregroundStyle(.primary)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 14)
                    .background(SummonTheme.surfaceElevated, in: RoundedRectangle(cornerRadius: 16))
                    .overlay { RoundedRectangle(cornerRadius: 16).stroke(SummonTheme.bubbleStroke, lineWidth: 0.7) }
            }
            .buttonStyle(SummonPressStyle())
            .disabled(!canEdit || leaving)
            .padding(.top, 6)
        }

        // Destructive leave button
        if room.isGroup && room.members.contains("user") {
            Button { deletingGroup = false; confirmsLeave = true } label: {
                Text(i18n.t("mobile.protect.room_leave.trigger"))
                    .summonFont(.subheadline, weight: .medium)
                    .foregroundStyle(.red)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 14)
                    .background(Color.red.opacity(0.09), in: RoundedRectangle(cornerRadius: 16))
            }
            .buttonStyle(SummonPressStyle())
            .disabled(!canEdit || leaving)
            .padding(.top, 6)
        }
        if room.deletable == true {
            Button(i18n.t("protect.room.delete.trigger"), role: .destructive) { deletingGroup = true; confirmsLeave = true }
                .disabled(!canEdit || leaving)
        }
    }

    private func projectPlaybookCard(_ room: SummonRoom) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 0) {
                Button {
                    withAnimation(.easeInOut(duration: 0.18)) { playbookExpanded.toggle() }
                    if playbookExpanded && !playbookLoaded && store.protocolReady {
                        Task { await loadPlaybook(silent: true, preserveDirty: true) }
                    }
                } label: {
                    HStack(spacing: 8) {
                        Text(i18n.t("mobile.playbook.title"))
                            .summonFont(.subheadline, weight: .semibold)
                            .foregroundStyle(.primary)
                        Spacer()
                        Text(playbookLoaded ? (playbookEntryCount > 0 ? i18n.t("mobile.playbook.entry_count", ["count": playbookEntryCount]) : i18n.t("mobile.playbook.unrecorded")) : i18n.t("common.loading"))
                            .summonFont(.caption)
                            .foregroundStyle(.secondary)
                        Image(systemName: playbookExpanded ? "chevron.down" : "chevron.right")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(.tertiary)
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 14)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)

                if playbookExpanded {
                    playbookEditor(archived: room.isArchived)
                }
            }
            .background(SummonTheme.surfaceElevated, in: RoundedRectangle(cornerRadius: 22))
            .overlay { RoundedRectangle(cornerRadius: 22).stroke(SummonTheme.bubbleStroke, lineWidth: 0.7) }
        }
    }

    @ViewBuilder
    private func playbookEditor(archived: Bool) -> some View {
        Rectangle()
            .fill(SummonTheme.hairline)
            .frame(height: 0.6)
            .padding(.horizontal, 14)

        VStack(alignment: .leading, spacing: 10) {
            Text(i18n.t(archived ? "mobile.playbook.desc_archived" : "mobile.playbook.desc_active"))
                .summonFont(.caption)
                .foregroundStyle(.secondary)

            ZStack(alignment: .topLeading) {
                if playbookText.isEmpty {
                    Text(i18n.t("mobile.playbook.placeholder"))
                        .summonFont(.footnote)
                        .foregroundStyle(.tertiary)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 10)
                        .allowsHitTesting(false)
                }
                TextEditor(text: $playbookText)
                    .scrollContentBackground(.hidden)
                    .summonFont(.footnote)
                    .frame(minHeight: 150)
                    .padding(6)
                    .disabled(archived || !playbookLoaded || playbookSaving)
            }
            .background(SummonTheme.surface, in: RoundedRectangle(cornerRadius: 12))
            .overlay { RoundedRectangle(cornerRadius: 12).stroke(SummonTheme.hairline, lineWidth: 0.7) }

            if !archived {
                HStack(alignment: .center, spacing: 8) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(playbookMetaText)
                            .summonFont(.caption2)
                            .foregroundStyle(.secondary)
                        Text(i18n.t("mobile.playbook.char_limit", ["count": playbookText.count, "max": 8000]))
                            .summonFont(.caption2)
                            .foregroundStyle(playbookText.count > 8000 ? SummonTheme.warn : .secondary)
                    }
                    Spacer(minLength: 8)
                    Button {
                        savePlaybook()
                    } label: {
                        Text(i18n.t(playbookSaving ? "common.saving" : "mobile.playbook.save"))
                            .summonFont(.caption, weight: .semibold)
                            .foregroundStyle(SummonTheme.userBubbleText)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 8)
                            .background(SummonTheme.userBubble, in: Capsule())
                    }
                    .buttonStyle(SummonPressStyle(compact: true))
                    .disabled(!store.protocolReady || !playbookLoaded || playbookSaving)
                    .opacity(!store.protocolReady || !playbookLoaded || playbookSaving ? 0.5 : 1)
                }
            }

            if let playbookNotice {
                Text(playbookNotice)
                    .summonFont(.caption)
                    .foregroundStyle(SummonTheme.ok)
            }
            if let playbookError {
                InlineError(message: playbookError)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
    }

    private var playbookMetaText: String {
        guard playbookLoaded else { return i18n.t("common.loading") }
        if let updated = playbookUpdatedAt, !updated.isEmpty {
            return i18n.t("mobile.playbook.last_updated", ["time": SummonFormat.time(updated, i18n: i18n)])
        }
        return i18n.t("mobile.playbook.empty_footer")
    }

    private func applyPlaybookResponse(_ res: SummonJSONValue, preserveDirty: Bool) {
        let serverContent = res["content"].stringValue
        let dirty = playbookLoaded && playbookText != playbookSavedText
        if preserveDirty && dirty {
            return
        }
        playbookMtimeMs = res["mtime_ms"].double ?? 0
        playbookUpdatedAt = res["updated_at"].string
        playbookEntryCount = res["entry_count"].int ?? 0
        playbookSavedText = serverContent
        playbookText = serverContent
        playbookLoaded = true
    }

    private func loadPlaybook(silent: Bool, preserveDirty: Bool) async {
        do {
            let res = try await store.request(path: playbookPath)
            applyPlaybookResponse(res, preserveDirty: preserveDirty)
            if !silent { playbookError = nil }
        } catch {
            if !Task.isCancelled && !silent {
                playbookError = error.localizedDescription
            }
        }
    }

    private func savePlaybook() {
        guard store.protocolReady, playbookLoaded, !playbookSaving else { return }
        playbookSaving = true
        playbookError = nil
        playbookNotice = nil
        let payloadText = playbookText
        let expected = playbookMtimeMs
        Task {
            defer { playbookSaving = false }
            do {
                var body: [String: SummonJSONValue] = ["content": .string(payloadText)]
                if let expected { body["expected_mtime_ms"] = .number(expected) }
                let saved = try await store.request(path: playbookPath, method: "PUT", body: .object(body))
                applyPlaybookResponse(saved, preserveDirty: false)
                playbookNotice = i18n.t(playbookText.isEmpty ? "mobile.playbook.cleared_notice" : "mobile.playbook.saved_notice")
            } catch {
                if !Task.isCancelled {
                    playbookError = error.localizedDescription
                    if case SummonAPIError.http(409, _, _) = error {
                        await loadPlaybook(silent: true, preserveDirty: false)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func memberTile(id: String) -> some View {
        if id == "user" {
            VStack(spacing: 7) {
                OwnerAvatarView(
                    name: store.userAvatarFallbackName,
                    signedIn: store.hasOwnerIdentity,
                    size: 48,
                    avatarPath: store.userProfile?.normalizedAvatarPath
                )
                    .overlay { Circle().strokeBorder(SummonTheme.bubbleStroke, lineWidth: 0.8) }
                Text(store.name(for: id))
                    .summonFont(.caption2)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity)
        } else if let bot = store.bot(id: id) {
            NavigationLink { BotDetailsView(botID: id, roomID: roomID) } label: {
                VStack(spacing: 7) {
                    MemberAvatar(bot: bot, size: 48, motion: store.botMotion(for: bot.id, in: roomID), animated: !bot.isPaused)
                        .opacity(bot.isPaused ? 0.45 : 1)
                    Text(bot.name)
                        .summonFont(.caption2, weight: .medium)
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                }
                .frame(maxWidth: .infinity)
            }
            .buttonStyle(SummonPressStyle(compact: true))
        } else {
            VStack(spacing: 7) {
                Circle()
                    .fill(SummonTheme.surface)
                    .frame(width: 48, height: 48)
                    .overlay {
                        Text(String(store.name(for: id).prefix(1)))
                            .summonFont(.subheadline, weight: .medium)
                            .foregroundStyle(.secondary)
                    }
                Text(store.name(for: id))
                    .summonFont(.caption2)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity)
        }
    }

    private func quickActionTile<Destination: View>(_ title: String, symbol: String, @ViewBuilder destination: () -> Destination) -> some View {
        NavigationLink(destination: destination) {
            VStack(spacing: 7) {
                Image(systemName: symbol)
                    .font(.system(size: 18, weight: .medium))
                    .foregroundStyle(.primary)
                Text(title)
                    .summonFont(.caption, weight: .medium)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 14)
            .background(SummonTheme.surfaceElevated, in: RoundedRectangle(cornerRadius: 18))
            .overlay { RoundedRectangle(cornerRadius: 18).stroke(SummonTheme.bubbleStroke, lineWidth: 0.7) }
        }
        .buttonStyle(SummonPressStyle(compact: true))
    }
}
