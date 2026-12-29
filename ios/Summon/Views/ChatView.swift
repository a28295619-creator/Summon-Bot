import SwiftUI
import UIKit
import PhotosUI
import UniformTypeIdentifiers

struct ChatView: View {
    @Environment(SummonStore.self) var store
    @Environment(SummonLanguageController.self) var language
    @Environment(\.summonI18n) var i18n
    @Environment(\.accessibilityReduceMotion) var reduceMotion
    @Environment(\.colorScheme) var colorScheme
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase
    let roomID: String
    var onJumpRoom: ((String) -> Void)? = nil
    @State var canvasController: RoomCanvasController
    @State var canvasStageSize: CGSize = .zero
    @State private var canvasPosition: CGFloat = 0
    @State var focusAfterCanvas: UUID?
    @State var canvasDragStartWidth: CGFloat? = nil
    @State var canvasSendExpanded = false
    @State private var hubSheet = ""
    @State private var attachments: [SummonAttachment] = []
    @State var showFiles = false
    @State var showPhotos = false
    @State var selectedPhotos: [PhotosPickerItem] = []
    @State private var staging = false
    @State private var showReferences = false
    @State var showSpeedSettings = false
    @State var showDetails = false
    @State var showModels = false
    @State var executionsExpanded = false
    @State var expandedDoneStageTaskIDs: Set<String> = []
    @State private var showExecutionHistory = false
    @State var activityTickerIndex = 0
    @State private(set) var lastWorkingTickerItem: ActiveBotItem?
    @State var localError: String?
    @State var quoteScrollID: String?
    @State var nearBottom = true
    @State var userScrolling = false
    @State var scrollGesture = 0
    @State private(set) var sentRevision = 0
    @State var confirmStopRoom = false
    @State var confirmStopTask: SummonRoomTask?
    @State var showStopTaskConfirm = false
    @State var collapsedPromptDockKeys: Set<String> = []
    @State var composing = false
    @State private var activeMentionQuery: SummonMentionParser.ActiveQuery? = nil
    @State private var pendingMentionInsert: PendingMentionInsert? = nil
    @State private var composerTextOverflows = false

    struct PendingMentionInsert: Equatable {
        let id = UUID()
        let botName: String
        let replaceRange: NSRange
    }

    init(roomID: String, onJumpRoom: ((String) -> Void)? = nil) {
        self.roomID = roomID
        self.onJumpRoom = onJumpRoom
        _canvasController = State(initialValue: RoomCanvasController(roomID: roomID))
    }

    var chatData: ChatConversationData {
        ChatConversationData(store: store, roomID: roomID)
    }

    var room: SummonRoom? { store.room(id: roomID) }
    private var draftText: Binding<String> {
        Binding(get: { store.draft(for: roomID) }, set: { store.setDraft($0, for: roomID) })
    }
    var files: [SummonAttachment] { store.draftAttachments[roomID] ?? [] }
    private var mentions: [String] { store.draftMentions[roomID] ?? [] }
    private var references: [SummonReference] { store.draftReferences[roomID] ?? [] }
    private var replyID: String? { store.draftReplies[roomID] }
    private var directBot: SummonBot? {
        guard let room, !room.isGroup else { return nil }
        return room.members.compactMap { store.bot(id: $0) }.first
    }
    private var roomBots: [SummonBot] {
        room?.members.compactMap { store.bot(id: $0) } ?? []
    }
    private var roomMentionTargets: [SummonMentionParser.Target] {
        roomBots.map { SummonMentionParser.Target(id: $0.id, name: $0.name, colorHex: $0.resolvedAvatar.color) }
    }
    private var mentionCandidates: [SummonBot] {
        guard let activeMentionQuery else { return [] }
        let q = activeMentionQuery.query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return roomBots.filter { bot in
            if q.isEmpty { return true }
            return bot.name.lowercased().contains(q)
                || (bot.role_id?.lowercased().contains(q) == true)
                || bot.id.lowercased().contains(q)
        }
    }
    var title: String { room?.name ?? i18n.t("chat.title") }
    var isHub: Bool { room?.isHub == true }
    var roomWorkState: SummonRoomWorkState? { room?.isCompanion == true ? nil : store.workStateForRoom(roomID) }
    private var activeTask: SummonRoomTask? { chatData.roomTasks.first }

    private var composerAccent: Color {
        let bot = directBot ?? roomBots.first
        return Color(summonHex: bot?.resolvedAvatar.color ?? SummonAvatar().color)
    }
    private var hasMessageContent: Bool {
        !store.draft(for: roomID).trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !files.isEmpty || !references.isEmpty
    }

    var body: some View {
        conversation
        .fileImporter(
            isPresented: $showFiles,
            allowedContentTypes: [.item],
            allowsMultipleSelection: true
        ) { result in
            switch result {
            case .success(let urls): Task { await stageFiles(urls) }
            case .failure(let error): localError = error.localizedDescription
            }
        }
        .photosPicker(
            isPresented: $showPhotos,
            selection: $selectedPhotos,
            maxSelectionCount: max(1, 8 - files.count),
            matching: .images
        )
        .onChange(of: selectedPhotos) { _, items in
            guard !items.isEmpty else { return }
            let picked = items
            selectedPhotos = []
            Task { await stagePhotos(picked) }
        }
        .onChange(of: store.lastFocusDetached) { _, detached in
            handleFocusDetach(detached)
        }
        .summonSheet(isPresented: $showDetails) {
            NavigationStack {
                RoomDetailsView(roomID: roomID, canvasActions: { AnyView(canvasSettings) })
            }
        }
        .summonSheet(isPresented: $showModels) { ModelSettingsView() }
        .summonSheet(isPresented: $showExecutionHistory) {
            NavigationStack { SummonObjectList(section: .executions, space: SummonReference(kind: "room", id: roomID)) }
        }
        .summonSheet(isPresented: $showReferences) {
            SummonReferencePicker(roomID: roomID) { ref in
                if !references.contains(ref) { store.setDraftReferences(references + [ref], for: roomID) }
            }
        }
        .summonSheet(isPresented: $showSpeedSettings) {
            ChatSpeedSheetView(roomID: roomID)
        }
        .summonSheet(isPresented: Binding(
            get: { language.isPreviewPresented },
            set: { language.setPreviewPresented($0) }
        )) {
            SummonLanguagePackPreviewSheet()
        }
        .onChange(of: roomWorkState?.summary?.isVisible) { _, visible in
            if visible == false { executionsExpanded = false }
        }
        .alert(
            confirmStopTask.map {
                Self.isIdleWaitingTask($0)
                    ? i18n.t("mobile.protect.task_stop.close_title")
                    : i18n.t("mobile.protect.task_stop.cancel_title")
            } ?? i18n.t("mobile.protect.task_stop.cancel_title"),
            isPresented: $showStopTaskConfirm
        ) {
            let isIdle = confirmStopTask.map { Self.isIdleWaitingTask($0) } ?? false
            Button(
                isIdle
                    ? i18n.t("mobile.protect.task_stop.close_short")
                    : i18n.t("mobile.protect.task_stop.cancel_item"),
                role: .destructive
            ) {
                let target = confirmStopTask
                confirmStopTask = nil
                if let target {
                    Task {
                        do { try await store.stopRoomTask(roomID, taskID: target.id); localError = nil }
                        catch { localError = error.localizedDescription }
                    }
                }
            }
            Button(i18n.t("mobile.protect.task_stop.back"), role: .cancel) { confirmStopTask = nil }
        } message: {
            if let task = confirmStopTask {
                if Self.isIdleWaitingTask(task) {
                    Text(i18n.t("mobile.protect.task_stop.close_body", ["title": task.title]))
                } else {
                    Text(i18n.t("mobile.protect.task_stop.cancel_body", ["title": task.title]))
                }
            }
        }
    }

    private func handleFocusDetach(_ detached: SummonJSONValue?) {
        guard isHub, let detached, let onJumpRoom else { return }
        guard let targetID = detached["target_room_id"].string, !targetID.isEmpty else { return }
        guard !store.handledFocusDetachIDs.contains(targetID) else { return }
        let triggerID = detached["trigger_message_id"].string
        let foldedIDs = Set(detached["folded_message_ids"].array?.compactMap(\.string) ?? [])
        guard (triggerID != nil && !(triggerID ?? "").isEmpty) || !foldedIDs.isEmpty else { return }
        let hasPendingHub = store.sendingRoomIDs.contains(roomID)
            || store.pendingMessages.contains(where: { $0.roomID == roomID })
        let draftEmpty = !hasPendingHub
            && store.draft(for: roomID).trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && files.isEmpty && replyID == nil && references.isEmpty
        store.handledFocusDetachIDs.insert(targetID)
        guard draftEmpty else { return }
        let currentMsgs = store.messagesForRoom(roomID)
        let triggerMsg = triggerID.flatMap { tid in currentMsgs.first(where: { $0.id == tid }) }
        let signpostMsg = currentMsgs.first(where: { $0.card?["kind"].string == "focus_handoff" && $0.card?["target_room_id"].string == targetID })
        let triggerCreatedAt = detached["trigger_created_at"].string
            ?? signpostMsg?.card?["trigger_created_at"].string
            ?? triggerMsg?.createdAt
            ?? currentMsgs.last(where: { foldedIDs.contains($0.id) })?.createdAt
        let isRemainingOwn: (SummonMessage) -> Bool = { msg in
            msg.isOwn && (msg.foldedIntoRoomId ?? "").isEmpty && !foldedIDs.contains(msg.id) && msg.id != triggerID
        }
        let hasNewerOwn: Bool
        if let tid = triggerID, let idx = currentMsgs.firstIndex(where: { $0.id == tid }) {
            hasNewerOwn = currentMsgs.suffix(from: currentMsgs.index(after: idx)).contains(where: isRemainingOwn)
        } else if let ts = triggerCreatedAt, !ts.isEmpty {
            hasNewerOwn = currentMsgs.contains(where: { isRemainingOwn($0) && ($0.createdAt ?? "") > ts })
        } else if let sp = signpostMsg, let spIdx = currentMsgs.firstIndex(where: { $0.id == sp.id }) {
            hasNewerOwn = currentMsgs.suffix(from: currentMsgs.index(after: spIdx)).contains(where: isRemainingOwn)
        } else {
            hasNewerOwn = true
        }
        guard !hasNewerOwn else { return }
        Task {
            if store.room(id: targetID) == nil {
                await store.refresh(includeRemote: false)
            }
            let stillClean = !store.sendingRoomIDs.contains(roomID)
                && !store.pendingMessages.contains(where: { $0.roomID == roomID })
                && store.draft(for: roomID).trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                && (store.draftAttachments[roomID]?.isEmpty ?? true)
                && (store.draftReplies[roomID] == nil)
                && (store.draftReferences[roomID]?.isEmpty ?? true)
            if store.room(id: targetID) != nil && stillClean {
                store.lastFocusDetached = nil
                onJumpRoom(targetID)
            }
        }
    }

    // Keep one timeline and composer mounted through the slide and in split view.
    private var chatPane: AnyView {
        AnyView(VStack(spacing: 0) {
            if showsSplitChat {
                canvasSplitChatHeader
            } else if !showsRoomCanvas && supportsRoomCanvas && hasAnyCanvasBanner {
                canvasNoticeBanners
            }
            chatScrollTimeline.id(roomID)
            composer
        })
    }

    // A retained document stays at the same identity across chat/canvas switches.
    private var roomContent: AnyView {
        let interactive = showsRoomCanvas && canvasController.slide == nil
        return AnyView(ZStack(alignment: .trailing) {
            chatPane
                .frame(width: showsSplitChat ? canvasSplitWidth : nil)
                .allowsHitTesting(!chatCoveredByCanvas)
                .accessibilityHidden(chatCoveredByCanvas)

            // Keep the transform in place before a cold open. The page and its
            // loading surface share it, independent of download and SDK readiness.
            if hasRoomCanvas {
                AnyView(canvasWorkspaceStage)
                    .padding(.trailing, showsSplitChat ? canvasSplitWidth : 0)
                    .modifier(CanvasSlideOffset(animatableData: canvasProgress))
                    .allowsHitTesting(interactive)
                    .accessibilityHidden(!interactive)
                    .transition(.identity)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .trailing)
        .onGeometryChange(for: CGSize.self) { $0.size } action: { canvasStageSize = $0 }
        .onChange(of: canvasNavigation, initial: true) { _, navigation in
            moveCanvas(navigation)
        }
        .onChange(of: chatCoveredByCanvas) { _, covered in
            if covered { composing = false }
        })
    }

    private struct CanvasNavigation: Equatable {
        let token: UUID?
        let active: Bool
        let animated: Bool
    }

    private var canvasNavigation: CanvasNavigation {
        CanvasNavigation(token: canvasController.slide, active: showsRoomCanvas,
                         animated: hasRoomCanvas && !canvasSideSplitAvailable && !reduceMotion && !showDetails)
    }

    private var canvasProgress: CGFloat {
        if canvasController.slide != nil && canvasNavigation.animated { return canvasPosition }
        return showsRoomCanvas ? 1 : 0
    }

    var canvasAnimationsEnabled: Bool { !reduceMotion && UIView.areAnimationsEnabled }

    private func moveCanvas(_ navigation: CanvasNavigation) {
        let target: CGFloat = navigation.active ? 1 : 0
        if focusAfterCanvas != navigation.token { focusAfterCanvas = nil }
        guard let token = navigation.token else {
            canvasPosition = target
            return
        }
        guard navigation.animated, canvasAnimationsEnabled, target != canvasPosition else {
            canvasPosition = target
            finishCanvasSlide(token)
            return
        }
        // Only this scalar changes in the animation transaction. Retargeting it
        // continues from the presented position, without animating the timeline.
        withAnimation(.timingCurve(0.2, 0.72, 0.25, 1, duration: 0.22), completionCriteria: .removed) {
            canvasPosition = target
        } completion: {
            finishCanvasSlide(token)
        }
    }

    private func finishCanvasSlide(_ token: UUID) {
        guard canvasController.slide == token else { return }
        canvasController.finishSlide(token)
        if focusAfterCanvas == token {
            focusAfterCanvas = nil
            if hasRoomCanvas && !canvasOwnsBack { composing = true }
        }
    }

    private var conversationLayout: some View {
        roomContent
        .background(SummonTheme.background)
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden(canvasOwnsBack)
        .toolbar(.hidden, for: .navigationBar)
        .safeAreaInset(edge: .top, spacing: 0) {
            VStack(spacing: 0) {
                roomToolbar
                if isHub {
                    ChatHubDigest(roomID: roomID, tab: $hubSheet, onJumpRoom: onJumpRoom,
                                  onReply: { store.setDraftReply($0, for: roomID); composing = true })
                        .id(store.activeNodeID)
                }
            }
        }
        .background(RoomPopGesture(enabled: !canvasOwnsBack))
    }

    private var conversationWithRoomLifecycle: some View {
        conversationLayout
        .task(id: roomID) {
            nearBottom = true; userScrolling = false
            await store.selectRoom(roomID)
            guard !Task.isCancelled, store.activeRoomID == roomID else { return }
            canvasController.bootstrap(store: store, isDark: colorScheme == .dark)
        }
        .onAppear {
            store.ensureRoomActive(roomID)
            canvasController.bootstrap(store: store, isDark: colorScheme == .dark)
        }
        .onDisappear {
            if language.isPreviewPresented { language.cancelPreview() }
            store.deactivateRoom(roomID)
            canvasController.leaveRoom(store: store)
        }
    }

    private var conversationWithCanvasEvents: some View {
        conversationWithRoomLifecycle
        .onChange(of: canvasController.lifecycleKey(store: store)) { _, _ in
            canvasController.bootstrap(store: store, isDark: canvasIsDark)
            canvasController.setDetailsVisible(store, showDetails)
        }
        .onChange(of: showDetails) { _, visible in
            canvasController.setDetailsVisible(store, visible)
        }
        .onChange(of: colorScheme) { _, scheme in
            canvasController.updateTheme(isDark: scheme == .dark)
        }
        .onChange(of: i18n) { _, _ in
            canvasController.updateTheme(isDark: colorScheme == .dark)
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { canvasController.probe(store: store, force: false) }
        }
        .onChange(of: store.roomCanvasEvents[roomID] ?? 0) { _, _ in
            canvasController.handleStreamEvent(store: store, eventType: store.roomCanvasLastEventType[roomID] ?? "change")
        }
        .onChange(of: store.roomCanvasDataTicks[roomID] ?? 0) { _, _ in
            canvasController.notifyRoomDataChanged()
        }
    }

    private var conversation: some View {
        conversationWithCanvasEvents
        .onChange(of: nextWorkingTickerItem, initial: true) { _, item in
            if completingTickerItem == nil { lastWorkingTickerItem = item }
        }
        .onChange(of: reduceMotion) { _, _ in lastWorkingTickerItem = nextWorkingTickerItem }
        .task(id: completingTickerItem?.id) {
            guard let bot = completingTickerItem?.bot,
                  let duration = PaperLibrary.completionDuration(for: bot.resolvedAvatar.shape) else { return }
            do { try await Task.sleep(for: .seconds(duration)) } catch { return }
            lastWorkingTickerItem = nextWorkingTickerItem
        }
    }

    private var roomToolbar: AnyView {
        let progress = canvasProgress
        let focus = room?.isFocus == true && room?.isArchived != true
        return AnyView(RoomHeaderLayout(animatableData: progress, hasCanvas: hasRoomCanvas, hasAvatar: directBot != nil || room != nil) {
            Button {
                if showsRoomCanvas { canvasController.switchToChat(store: store) }
                else if !canvasOwnsBack { dismiss() }
            } label: {
                Color.clear
                    .overlay(alignment: .leading) {
                        // The arrow still responds when the label cannot fit.
                        roomSymbol("chevron.backward").scaleEffect(1 - 0.1 * progress, anchor: .center)
                    }
                    .roomPill()
            }
            .disabled(canvasController.returning)
            .accessibilityLabel(canvasOwnsBack ? i18n.t("mobile.chat.back_to_group") : i18n.t("common.back"))

            ZStack {
                if isHub {
                    Button { hubSheet = "history" } label: {
                        roomActionLabel("clock.arrow.circlepath", text: i18n.t("mobile.chat.feed_history"))
                    }
                    .accessibilityLabel(i18n.t("mobile.chat.feed_history"))
                } else if hasRoomCanvas {
                    Color.clear
                        .overlay(alignment: .leading) {
                            roomSymbol("rectangle.3.group").opacity(1 - progress)
                        }
                        .overlay(alignment: .leading) {
                            roomSymbol("ellipsis").opacity(progress)
                        }
                        .roomPill()
                        .overlay { canvasTrailingToolbarControl }
                }
            }

            Color.clear.roomPill()
                .overlay {
                    if !canvasOwnsBack {
                        Button {
                            if !canvasOwnsBack { showDetails = true }
                        } label: {
                            Color.clear.contentShape(Capsule())
                        }
                        .accessibilityLabel(i18n.t("mobile.chat.header_settings_a11y", ["title": title]))
                    }
                }
            Text(title)
                .summonFont(.subheadline, weight: .semibold)
                .lineLimit(1)
                .truncationMode(.tail)
                .allowsHitTesting(false)
                .accessibilityHidden(!canvasOwnsBack)
                .accessibilityAddTraits(.isHeader)
            Text(i18n.t("room.focus_subtitle"))
                .font(.system(size: 10))
                .foregroundStyle(.tertiary)
                .lineLimit(1)
                .opacity(focus ? 1 - progress : 0)
                .frame(height: focus ? 12 : 0)
                .allowsHitTesting(false)
                .accessibilityHidden(!focus || canvasOwnsBack)
            GeometryReader { geometry in
                if geometry.size.width > 0 { roomTitleAvatar(size: geometry.size.width) }
            }
            .scaleEffect(1 - progress, anchor: .trailing)
            .opacity(1 - progress)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
            roomActionText(i18n.t("room.groups")).opacity(hasRoomCanvas ? progress : 0)
            roomActionText(i18n.t("room.canvas")).opacity(hasRoomCanvas ? 1 - progress : 0)
        }
        .buttonStyle(.plain)
        .foregroundStyle(.primary)
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .padding(.horizontal, 14)
        .padding(.vertical, 6))
    }

    private func roomSymbol(_ name: String) -> some View {
        Image(systemName: name)
            .font(.system(size: 17, weight: .semibold))
            .frame(width: 44, height: 44)
            .accessibilityHidden(true)
    }

    private func roomActionText(_ text: String) -> some View {
        Text(text)
            .summonFont(.subheadline, weight: .medium)
            .lineLimit(1)
            .fixedSize(horizontal: true, vertical: false)
            .frame(minWidth: 0, maxWidth: .infinity, alignment: .leading)
            .clipped()
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }

    @ViewBuilder
    private func roomTitleAvatar(size: CGFloat) -> some View {
        if let bot = directBot {
            MemberAvatar(bot: bot, size: size, motion: workMotion(for: bot.id), animated: true)
        } else if let room {
            RoomAvatar(room: room, size: size, showOutline: false, workingBotIDs: workingBotIDs, animated: !room.isArchived)
        }
    }

    func roomActionLabel(_ icon: String, text: String? = nil) -> some View {
        ViewThatFits(in: .horizontal) {
            if let text {
                HStack(spacing: 4) {
                    Image(systemName: icon).frame(width: 20)
                    Text(text).summonFont(.subheadline, weight: .medium).lineLimit(1)
                }
                .fixedSize(horizontal: true, vertical: false)
                .padding(.horizontal, 12)
            }
            Image(systemName: icon).frame(width: 44)
        }
        .font(.system(size: 17, weight: .semibold))
        .roomPill()
    }

    private static func isIdleWaitingTask(_ task: SummonRoomTask) -> Bool {
        task.status == "waiting" && !task.isGateLocked && (task.liveness?.live_session_count ?? 0) == 0
    }

    @ViewBuilder
    var composer: some View {
        if let room, room.isArchived {
            archivedRoomNotice(room)
        } else {
            VStack(alignment: .leading, spacing: 8) {
                Group {
                    if let error = localError { InlineError(message: error).padding(.horizontal, 20) }
                    if let notice = store.protocolNotice {
                        SummonProtocolNotice(notice: notice, needsUpdate: store.needsClientUpdate)
                    }
                    ChatPromptDock(chatData: chatData, collapsedPromptDockKeys: $collapsedPromptDockKeys)
                    if executionsExpanded {
                        workPanelDrawer
                    }
                }
                workActivityHeader
                ChatSuspendedRuns(roomID: roomID, showModels: $showModels, localError: $localError)
                ChatExecutionInputs(chatData: chatData, localError: $localError)
                stagedAttachments
                mentionPicker
                if let room, !room.members.contains("user") {
                    Label(i18n.t("mobile.chat.viewing_bot_dialogue"), systemImage: "eye").summonFont(.footnote).padding()
                } else {
                    ChatMessageEditor(
                        chatData: chatData, draftText: draftText, roomMentionTargets: roomMentionTargets,
                        composerAccent: composerAccent, staging: staging, hasMessageContent: hasMessageContent,
                        isSpeedActive: store.isRoomAnySpeedActive(roomID),
                        composing: $composing, activeMentionQuery: $activeMentionQuery,
                        pendingMentionInsert: $pendingMentionInsert, composerTextOverflows: $composerTextOverflows,
                        showPhotos: $showPhotos, showFiles: $showFiles,
                        quoteScrollID: $quoteScrollID, localError: $localError,
                        openSpeedSettings: {
                            composing = false
                            store.speedErrors.removeValue(forKey: roomID)
                            showSpeedSettings = true
                        },
                        send: send
                    )
                }
            }
            .padding(.top, 18)
            .background(alignment: .bottom) {
                LinearGradient(
                    stops: [
                        .init(color: SummonTheme.background.opacity(0.0), location: 0.0),
                        .init(color: SummonTheme.background.opacity(0.65), location: 0.24),
                        .init(color: SummonTheme.background.opacity(0.92), location: 0.52),
                        .init(color: SummonTheme.background.opacity(0.98), location: 1.0)
                    ],
                    startPoint: .top,
                    endPoint: .bottom
                )
                .ignoresSafeArea(edges: .bottom)
                .allowsHitTesting(false)
            }
            .animation(reduceMotion ? nil : .spring(response: 0.34, dampingFraction: 0.82), value: chatData.activeBotItems)
        }
    }

    @ViewBuilder
    private func archivedRoomNotice(_ room: SummonRoom) -> some View {
        HStack(spacing: 12) {
            Label(i18n.t("mobile.chat.room_archived_banner"), systemImage: "archivebox")
                .summonFont(.footnote)
                .foregroundStyle(.secondary)
            Spacer()
            Button(i18n.t("mobile.chat.unarchive_short")) {
                Task {
                    do { try await store.restoreRoom(room); localError = nil }
                    catch { localError = error.localizedDescription }
                }
            }
            .summonFont(.footnote, weight: .medium)
            .buttonStyle(.glass)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .background(SummonTheme.surface, in: RoundedRectangle(cornerRadius: 18))
        .overlay { RoundedRectangle(cornerRadius: 18).stroke(SummonTheme.bubbleStroke, lineWidth: 0.7) }
        .padding(.horizontal, 14)
        .padding(.bottom, 10)
    }

    @ViewBuilder
    private var stagedAttachments: some View {
        Group {
            if !files.isEmpty || !references.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 10) {
                        ForEach(files) { item in
                            if item.isImage {
                                StagedImageThumbView(item: item) {
                                    store.setDraftAttachments(files.filter { $0.id != item.id }, for: roomID)
                                    store.attachmentStaging.discardStagedAttachment(item)
                                }
                            } else {
                                draftToken(item.name, icon: "doc") {
                                    store.setDraftAttachments(files.filter { $0.id != item.id }, for: roomID)
                                    store.attachmentStaging.discardStagedAttachment(item)
                                }
                            }
                        }
                        ForEach(references, id: \.self) { ref in
                            draftToken(store.label(ref), icon: "link") {
                                store.setDraftReferences(references.filter { $0 != ref }, for: roomID)
                            }
                        }
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 6)
                }
            }
        }
    }

    @ViewBuilder
    private var mentionPicker: some View {
        if let mentionQuery = activeMentionQuery, !mentionCandidates.isEmpty {
            ScrollView {
                VStack(spacing: 2) {
                    ForEach(mentionCandidates) { bot in
                        Button {
                            pendingMentionInsert = PendingMentionInsert(botName: bot.name, replaceRange: mentionQuery.range)
                            activeMentionQuery = nil
                        } label: {
                            HStack(spacing: 10) {
                                MemberAvatar(bot: bot, size: 28, animated: false)
                                Text(bot.name)
                                    .summonFont(.subheadline, weight: .semibold)
                                    .foregroundStyle(Color(summonHex: bot.resolvedAvatar.color))
                                    .lineLimit(1)
                                Spacer(minLength: 4)
                                if let roleText = bot.role_id, !roleText.isEmpty, roleText != "custom" {
                                    Text(roleText == "eggbot" ? i18n.t("room.assistant") : roleText)
                                        .summonFont(.caption2)
                                        .foregroundStyle(.secondary)
                                }
                            }
                            .padding(.horizontal, 12)
                            .padding(.vertical, 8)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(6)
            }
            .frame(maxHeight: 210)
            .scrollBounceBehavior(.basedOnSize)
            .glassEffect(.regular, in: .rect(cornerRadius: 18))
            .padding(.horizontal, 14)
            .padding(.bottom, 6)
            .transition(.opacity.combined(with: .offset(y: reduceMotion ? 0 : 6)))
        }
    }
}

private extension View {
    func roomPill() -> some View {
        frame(minWidth: 44, minHeight: 44, maxHeight: 44)
            .glassEffect(.regular, in: Capsule())
            .contentShape(Capsule())
    }
}

// A render transform keeps the WebView's bounds fixed, including on a reversal.
// Read the actual layer width instead of waiting for a geometry state update.
private struct CanvasSlideOffset: GeometryEffect {
    var animatableData: CGFloat

    func effectValue(size: CGSize) -> ProjectionTransform {
        let p = min(1, max(0, animatableData))
        return ProjectionTransform(CGAffineTransform(translationX: size.width * (1 - p), y: 0))
    }
}

private struct RoomHeaderLayout: Layout {
    var animatableData: CGFloat
    let hasCanvas: Bool
    let hasAvatar: Bool

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        CGSize(width: proposal.width ?? 0, height: 44)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard subviews.count == 8 else { return }
        let p = min(1, max(0, animatableData))
        let maxSide = max(44, min(bounds.width * 0.3, (bounds.width - 132) / 2))
        let side = ProposedViewSize(width: maxSide, height: 44)
        func expanded(_ label: Int) -> CGFloat {
            let desired = 48 + subviews[label].sizeThatFits(.unspecified).width
            return desired <= maxSide ? desired : 44
        }
        let left = hasCanvas ? expanded(6) : 44
        let right = hasCanvas ? expanded(7) : subviews[1].sizeThatFits(side).width
        let start = 44 + (left - 44) * p
        let end = hasCanvas ? right + (44 - right) * p : right
        subviews[0].place(at: CGPoint(x: bounds.minX, y: bounds.midY), anchor: .leading,
                          proposal: ProposedViewSize(width: start, height: 44))
        subviews[1].place(at: CGPoint(x: bounds.maxX, y: bounds.midY), anchor: .trailing,
                          proposal: ProposedViewSize(width: end, height: 44))
        if hasCanvas {
            subviews[6].place(at: CGPoint(x: bounds.minX + 36, y: bounds.midY), anchor: .leading,
                              proposal: ProposedViewSize(width: max(0, start - 48), height: 44))
            subviews[7].place(at: CGPoint(x: bounds.maxX - end + 36, y: bounds.midY), anchor: .leading,
                              proposal: ProposedViewSize(width: max(0, end - 48), height: 44))
        }

        // Reserve the wider endpoint once. Center the avatar and title column as
        // one group in chat mode, then return to the centered title in canvas mode.
        let limit = max(0, bounds.width - 2 * (max(left, right) + 6))
        let text = ProposedViewSize(width: max(0, limit - 24), height: 32)
        let name = subviews[3].sizeThatFits(text)
        let caption = subviews[4].sizeThatFits(text)
        let labelWidth = max(name.width, caption.height > 0 ? caption.width : 0)
        let space = hasAvatar ? limit - 24 - labelWidth - 4 : 0
        let avatar: CGFloat = space >= 24 ? 24 : (space >= 16 ? 16 : 0)
        let avatarSpan: CGFloat = avatar > 0 ? avatar + 4 : 0
        let chatWidth = labelWidth + 24 + avatarSpan
        let width = max(44, chatWidth + (name.width + 20 - chatWidth) * p)
        subviews[2].place(at: CGPoint(x: bounds.midX, y: bounds.midY), anchor: .center,
                          proposal: ProposedViewSize(width: width, height: 44))
        let textX = bounds.midX + avatarSpan * (1 - p) / 2
        let y = bounds.midY - caption.height * (1 - p) / 2
        subviews[3].place(at: CGPoint(x: textX, y: y), anchor: .center, proposal: text)
        subviews[4].place(at: CGPoint(x: textX, y: y + name.height / 2), anchor: .top, proposal: text)
        subviews[5].place(at: CGPoint(x: textX - labelWidth / 2 - 4, y: bounds.midY),
                          anchor: .trailing, proposal: ProposedViewSize(width: avatar, height: avatar))
    }
}

// A hidden navigation bar can disable UIKit's interactive pop. Keep the system
// gesture and its transition, and restore the previous configuration on exit.
private struct RoomPopGesture: UIViewControllerRepresentable {
    let enabled: Bool

    func makeUIViewController(context: Context) -> Host { Host() }
    func updateUIViewController(_ host: Host, context: Context) { host.allowPop = enabled }
    static func dismantleUIViewController(_ host: Host, coordinator: ()) { host.restore() }

    final class Host: UIViewController, UIGestureRecognizerDelegate {
        var allowPop = true
        private weak var gesture: UIGestureRecognizer?
        private weak var previous: (any UIGestureRecognizerDelegate)?
        private var wasEnabled = false

        override func viewDidAppear(_ animated: Bool) {
            super.viewDidAppear(animated)
            guard let pop = navigationController?.interactivePopGestureRecognizer,
                  pop.delegate !== self else { return }
            gesture = pop
            previous = pop.delegate
            wasEnabled = pop.isEnabled
            pop.delegate = self
            pop.isEnabled = true
        }

        override func viewDidDisappear(_ animated: Bool) {
            super.viewDidDisappear(animated)
            restore()
        }

        func restore() {
            guard let gesture, gesture.delegate === self else { return }
            gesture.delegate = previous
            gesture.isEnabled = wasEnabled
            self.gesture = nil
        }

        func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
            guard allowPop, let nav = navigationController, nav.viewControllers.count > 1,
                  nav.transitionCoordinator == nil, let top = nav.topViewController else { return false }
            return view.isDescendant(of: top.view)
        }
    }
}

// The full-width and split chat share the same draft and focus bindings.
private struct ChatMessageEditor: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.summonI18n) private var i18n
    let chatData: ChatConversationData
    @Binding var draftText: String
    let roomMentionTargets: [SummonMentionParser.Target]
    let composerAccent: Color
    let staging: Bool
    let hasMessageContent: Bool
    let isSpeedActive: Bool
    @Binding var composing: Bool
    @Binding var activeMentionQuery: SummonMentionParser.ActiveQuery?
    @Binding var pendingMentionInsert: ChatView.PendingMentionInsert?
    @Binding var composerTextOverflows: Bool
    @Binding var showPhotos: Bool
    @Binding var showFiles: Bool
    @Binding var quoteScrollID: String?
    @Binding var localError: String?
    let openSpeedSettings: () -> Void
    let send: () -> Void

    private var store: SummonStore { chatData.store }
    private var roomID: String { chatData.roomID }
    private var replyID: String? { store.draftReplies[roomID] }
    private var files: [SummonAttachment] { store.draftAttachments[roomID] ?? [] }

    var body: some View {
        let anchoredTitle = store.draftTaskTitles[roomID]
        let quotedReply = replyID.flatMap { id in chatData.messages.first { $0.id == id } }
        let canvasDesign = store.canvasDesignModes[roomID]
        let canvasPrefill = canvasDesign == nil ? store.canvasPrefills[roomID] : nil
        let hasInlineContext = canvasDesign != nil || canvasPrefill != nil || anchoredTitle != nil || replyID != nil
        let showDismissWait = chatData.isAwaitingReply
        let composerExpanded = hasInlineContext || showDismissWait || composerTextOverflows
        let composerRadius: CGFloat = 24
        let canSend = !staging && store.protocolReady && !store.sendingRoomIDs.contains(roomID) && hasMessageContent
        let composerPlaceholder: String = {
            if let canvasDesign {
                return i18n.t("mobile.chat.placeholder_canvas_design", ["file": canvasDesign.file])
            }
            if let canvasPrefill {
                return i18n.t("mobile.chat.placeholder_canvas_prefill", ["name": canvasPrefill.targetName])
            }
            if let quotedReply {
                if let card = quotedReply.card {
                    let label = card["source_room_name"].string ?? card["title"].string ?? i18n.t("chat.feed_fallback")
                    return i18n.t("composer.placeholder_reply", ["name": label])
                }
                return i18n.t("composer.placeholder_reply", ["name": store.name(for: quotedReply)])
            }
            if let pendingReply = chatData.unansweredOpenReply {
                return i18n.t("composer.placeholder_reply", ["name": pendingReply.sender_name ?? store.name(for: pendingReply.sender_id ?? "")])
            }
            if chatData.waitingUserTask != nil { return i18n.t("composer.placeholder_continue_task") }
            return chatData.isHub ? i18n.t("composer.placeholder_hub") : i18n.t("mobile.chat.placeholder_short")
        }()
        VStack(alignment: .leading, spacing: 6) {
            draftContext(anchoredTitle: anchoredTitle, quotedReply: quotedReply)
            editorControls(expanded: composerExpanded, placeholder: composerPlaceholder,
                           canSend: canSend, showDismissWait: showDismissWait)
        }
        .padding(.horizontal, 7)
        .padding(.top, hasInlineContext ? 8 : 7)
        .padding(.bottom, 7)
        .glassEffect(.regular, in: .rect(cornerRadius: composerRadius))
        .overlay {
            if showDismissWait {
                AwaitingReplyGlowOverlay(cornerRadius: composerRadius, isDark: colorScheme == .dark, reduceMotion: reduceMotion)
            }
        }
        .animation(reduceMotion ? nil : .spring(response: 0.24, dampingFraction: 0.86), value: composerExpanded)
        .padding(.horizontal, 14)
        .padding(.bottom, 8)
    }

    @ViewBuilder
    private func draftContext(anchoredTitle: String?, quotedReply: SummonMessage?) -> some View {
        CanvasComposerContextChips(roomID: roomID)
        if let anchoredTitle {
            HStack(spacing: 6) {
                Text(i18n.t("mobile.chat.task_badge"))
                    .summonFont(.caption2, weight: .semibold)
                    .foregroundStyle(SummonTheme.ok)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(SummonTheme.ok.opacity(0.14), in: Capsule())
                Text(i18n.t("mobile.chat.task_followup", ["title": anchoredTitle]))
                    .summonFont(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                Spacer(minLength: 4)
                Button {
                    store.setDraftTask(nil, for: roomID)
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(.secondary)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(i18n.t("mobile.chat.task_unlink_a11y"))
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(SummonTheme.surface.opacity(0.65), in: RoundedRectangle(cornerRadius: 11))
            .overlay { RoundedRectangle(cornerRadius: 11).stroke(SummonTheme.bubbleStroke, lineWidth: 0.7) }
            .padding(.horizontal, 3)
        }
        if replyID != nil {
            HStack(spacing: 6) {
                if let quotedReply {
                    Button { quoteScrollID = quotedReply.stableListID } label: {
                        Text("\(store.name(for: quotedReply))：\(quotedReply.previewText(using: i18n))")
                            .summonFont(.caption).foregroundStyle(.secondary).lineLimit(1)
                    }
                    .buttonStyle(.plain)
                } else {
                    Text(i18n.t("mobile.chat.reply_message"))
                        .summonFont(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
                Spacer(minLength: 4)
                Button {
                    store.setDraftReply(nil, for: roomID)
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(.secondary)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(i18n.t("mobile.chat.cancel_reply_a11y"))
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(SummonTheme.surface.opacity(0.65), in: RoundedRectangle(cornerRadius: 11))
            .overlay { RoundedRectangle(cornerRadius: 11).stroke(SummonTheme.bubbleStroke, lineWidth: 0.7) }
            .padding(.horizontal, 3)
        }
    }

    @ViewBuilder
    private func editorControls(expanded composerExpanded: Bool, placeholder composerPlaceholder: String,
                                canSend: Bool, showDismissWait: Bool) -> some View {
        ComposerShellLayout(expanded: composerExpanded) {
            InlineMentionTextView(
                text: $draftText,
                isFocused: $composing,
                isExpanded: composerExpanded,
                placeholder: composerPlaceholder,
                mentionTargets: roomMentionTargets,
                onMentionQueryChange: { query in activeMentionQuery = query },
                onOverflowChange: { overflows in
                    if composerTextOverflows != overflows {
                        composerTextOverflows = overflows
                    }
                },
                pendingInsert: pendingMentionInsert,
                onPendingInsertHandled: { pendingMentionInsert = nil }
            )
            attachmentMenu
            speedButton
            sendButton(canSend: canSend)
            if showDismissWait {
                dismissWaitButton
            }
        }
    }

    @ViewBuilder
    private var attachmentMenu: some View {
        Menu {
            Button(i18n.t("composer.attach_image"), systemImage: "photo") { showPhotos = true }.disabled(staging || files.count >= 8)
            Button(i18n.t("composer.attach_file"), systemImage: "folder") { showFiles = true }.disabled(staging || files.count >= 8)
        } label: {
            ZStack {
                Circle()
                    .fill(Color.primary.opacity(colorScheme == .dark ? 0.11 : 0.065))
                if staging {
                    ProgressView().scaleEffect(0.75)
                } else {
                    Image(systemName: "plus")
                        .font(.system(size: 16, weight: .medium))
                        .foregroundStyle(.primary.opacity(0.78))
                }
            }
            .frame(width: 34, height: 34)
            .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(i18n.t("composer.attach"))
    }

    @ViewBuilder
    private var speedButton: some View {
        Button { openSpeedSettings() } label: {
            ZStack {
                Circle()
                    .fill(isSpeedActive
                        ? SummonTheme.warn.opacity(colorScheme == .dark ? 0.20 : 0.15)
                        : Color.primary.opacity(colorScheme == .dark ? 0.11 : 0.065))
                Image(systemName: isSpeedActive ? "bolt.fill" : "bolt")
                    .font(.system(size: 15, weight: isSpeedActive ? .semibold : .medium))
                    .foregroundStyle(isSpeedActive ? SummonTheme.warn : .primary.opacity(0.74))
            }
            .frame(width: 34, height: 34)
            .contentShape(Circle())
        }
        .buttonStyle(SummonPressStyle(compact: true))
        .disabled(!store.protocolReady || chatData.room?.isArchived == true)
        .accessibilityLabel(i18n.t(isSpeedActive ? "protect.billing.speed.title_active" : "protect.billing.speed.title"))
    }

    @ViewBuilder
    private func sendButton(canSend: Bool) -> some View {
        Button { send() } label: {
            ZStack {
                Circle()
                    .fill(canSend ? composerAccent : Color.primary.opacity(colorScheme == .dark ? 0.11 : 0.065))
                Image(systemName: "arrow.up")
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(canSend ? Color.white : Color.secondary.opacity(0.65))
            }
            .frame(width: 34, height: 34)
            .contentShape(Circle())
        }
        .buttonStyle(SummonPressStyle(compact: true))
        .disabled(!canSend)
        .accessibilityLabel(i18n.t("composer.send"))
    }

    @ViewBuilder
    private var dismissWaitButton: some View {
        Button {
            Task {
                do {
                    try await store.dismissAwaitingReply(roomID, messageID: chatData.unansweredOpenReply?.message_id)
                    localError = nil
                } catch { localError = error.localizedDescription }
            }
        } label: {
            HStack(spacing: 3) {
                Text(i18n.t("composer.dismiss_wait"))
                    .summonFont(.caption2, weight: .medium)
                Image(systemName: "xmark")
                    .font(.system(size: 10, weight: .semibold))
            }
            .foregroundStyle(.secondary)
            .padding(.horizontal, 9)
            .padding(.vertical, 6)
            .background(SummonTheme.surface.opacity(0.72), in: Capsule())
            .overlay { Capsule().stroke(SummonTheme.bubbleStroke, lineWidth: 0.7) }
        }
        .buttonStyle(.plain)
        .disabled(store.dismissingRoomIDs.contains(roomID))
        .accessibilityLabel(i18n.t("mobile.chat.dismiss_wait_a11y"))
    }
}

extension ChatView {
    private func draftToken(_ title: String, icon: String, remove: @escaping () -> Void) -> some View {
        HStack(spacing: 8) {
            Label(title, systemImage: icon).lineLimit(1)
            Button(i18n.t("mobile.chat.remove_item_a11y", ["title": title]), systemImage: "xmark.circle.fill", action: remove).labelStyle(.iconOnly)
        }
        .summonFont(.caption).padding(10).background(SummonTheme.surface, in: Capsule())
    }

    private func send() {
        guard !chatCoveredByCanvas, !language.isPreviewCovering, store.protocolReady, room?.members.contains("user") == true,
              !store.sendingRoomIDs.contains(roomID), !staging, hasMessageContent else { return }
        activeMentionQuery = nil
        pendingMentionInsert = nil
        composerTextOverflows = false
        nearBottom = true; userScrolling = false; sentRevision += 1
        localError = nil
        Task { if !chatCoveredByCanvas && !language.isPreviewCovering { await store.sendMessage(roomID: roomID) } }
    }

    func stageFiles(_ urls: [URL]) async {
        guard !staging else { return }
        staging = true; localError = nil
        let settings = store.settings
        defer { staging = false }
        for url in urls {
            guard files.count < 8 else { localError = i18n.t("mobile.error.too_many_attachments"); break }
            do {
                let file = try await store.attachmentStaging.stageAttachment(fileURL: url)
                if Task.isCancelled || settings.baseURL != store.settings.baseURL || settings.activeNodeID != store.activeNodeID { store.attachmentStaging.discardStagedAttachment(file); return }
                store.setDraftAttachments(files + [file], for: roomID)
            } catch { localError = error.localizedDescription; break }
        }
    }

    private func stagePhotos(_ items: [PhotosPickerItem]) async {
        guard !staging, !items.isEmpty else { return }
        staging = true; localError = nil
        let settings = store.settings
        defer { staging = false }
        for item in items {
            guard files.count < 8 else { localError = i18n.t("mobile.error.too_many_attachments"); break }
            do {
                guard let rawData = try await item.loadTransferable(type: Data.self) else {
                    throw CocoaError(.fileReadCorruptFile)
                }
                guard !Task.isCancelled, settings.baseURL == store.settings.baseURL, settings.activeNodeID == store.activeNodeID else { return }
                let file = try store.attachmentStaging.stagePhoto(data: rawData, declaredType: item.supportedContentTypes.first)
                store.setDraftAttachments(files + [file], for: roomID)
            } catch {
                localError = error.localizedDescription
                break
            }
        }
    }
}

private struct AwaitingReplyGlowOverlay: View {
    let cornerRadius: CGFloat
    let isDark: Bool
    let reduceMotion: Bool

    private var colors: [Color] {
        if isDark {
            return [
                Color(summonHex: "#CFA065"),
                Color(summonHex: "#C97B68"),
                Color(summonHex: "#A288BF"),
                Color(summonHex: "#6E9FC0"),
                Color(summonHex: "#6FA17D"),
                Color(summonHex: "#CFA065"),
            ]
        } else {
            return [
                Color(summonHex: "#C48B52"),
                Color(summonHex: "#BD7160"),
                Color(summonHex: "#A87D91"),
                Color(summonHex: "#658AA0"),
                Color(summonHex: "#6E9170"),
                Color(summonHex: "#C48B52"),
            ]
        }
    }

    var body: some View {
        TimelineView(.animation(paused: reduceMotion)) { context in
            let progress = reduceMotion
                ? 0.375
                : (context.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 7.5) / 7.5)
            let gradient = AngularGradient(
                gradient: Gradient(colors: colors),
                center: .center,
                angle: .degrees(progress * 360.0)
            )
            ZStack {
                RoundedRectangle(cornerRadius: cornerRadius)
                    .stroke(gradient, lineWidth: 3)
                    .blur(radius: 6)
                    .opacity(isDark ? 0.34 : 0.26)
                RoundedRectangle(cornerRadius: cornerRadius)
                    .stroke(gradient, lineWidth: 1.8)
            }
            .allowsHitTesting(false)
        }
    }
}

struct RoomHeaderPreview: View {
    @Environment(\.summonI18n) private var i18n
    let title: String
    let bot: SummonBot

    var body: some View {
        RoomHeaderLayout(animatableData: 0, hasCanvas: true, hasAvatar: true) {
            Image(systemName: "chevron.backward").roomPill()
            Color.clear.overlay(alignment: .leading) {
                Image(systemName: "rectangle.3.group").frame(width: 44, height: 44)
            }.roomPill()
            Color.clear.roomPill()
            Text(title).summonFont(.subheadline, weight: .semibold).lineLimit(1)
            Text(i18n.t("room.focus_subtitle")).font(.system(size: 10)).lineLimit(1).frame(height: 12)
            GeometryReader { geometry in
                if geometry.size.width > 0 { MemberAvatar(bot: bot, size: geometry.size.width, animated: false) }
            }
            Text(i18n.t("room.groups")).lineLimit(1).opacity(0)
            Text(i18n.t("room.canvas")).summonFont(.subheadline, weight: .medium).lineLimit(1).clipped()
        }
    }
}
