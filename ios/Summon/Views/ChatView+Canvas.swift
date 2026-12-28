import SwiftUI
import PhotosUI
import UniformTypeIdentifiers

extension ChatView {
    var supportsRoomCanvas: Bool {
        guard let room else { return false }
        return !room.isHub && !room.isArchived
    }

    var canvasIsDark: Bool {
        colorScheme == .dark
    }

    private var canvasFabUnreadCount: Int {
        room?.unreadCount ?? 0
    }

    private var canvasFabHasPending: Bool {
        !chatData.unansweredStructuredPrompts.isEmpty
            || chatData.unansweredOpenReply != nil
            || chatData.waitingUserTask != nil
            || !chatData.pendingInputExecutions.isEmpty
    }

    @ViewBuilder
    var canvasModePrincipalControl: some View {
        HStack(spacing: 2) {
            Button {
                showCanvasChatSheet = false
                canvasController.switchToChat(store: store)
            } label: {
                Text("群聊")
                    .summonFont(.caption, weight: canvasController.isCanvasActive ? .medium : .semibold)
                    .foregroundStyle(canvasController.isCanvasActive ? .secondary : .primary)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 5)
                    .background(
                        canvasController.isCanvasActive ? Color.clear : SummonTheme.surfaceElevated,
                        in: Capsule()
                    )
            }
            .buttonStyle(.plain)

            Button {
                canvasController.openCanvas(store: store, isDark: canvasIsDark)
            } label: {
                Text("画布")
                    .summonFont(.caption, weight: canvasController.isCanvasActive ? .semibold : .medium)
                    .foregroundStyle(canvasController.isCanvasActive ? .primary : .secondary)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 5)
                    .background(
                        canvasController.isCanvasActive ? SummonTheme.surfaceElevated : Color.clear,
                        in: Capsule()
                    )
            }
            .buttonStyle(.plain)
        }
        .padding(3)
        .glassEffect(.regular, in: Capsule())
        .accessibilityElement(children: .contain)
        .accessibilityLabel("切换群聊与画布")
    }

    @ViewBuilder
    var canvasTrailingToolbarControl: some View {
        if canvasController.isCanvasActive {
            canvasOptionsMenu(isCompactSplitCapable: canvasSideSplitAvailable) {
                Image(systemName: "ellipsis")
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(.primary)
                    .frame(width: 32, height: 32)
                    .glassEffect(.regular, in: Circle())
            }
        } else if canvasController.hasCanvasFiles {
            Button {
                canvasController.openCanvas(store: store, isDark: canvasIsDark)
            } label: {
                HStack(spacing: 4) {
                    Image(systemName: "rectangle.3.group")
                        .font(.system(size: 12, weight: .semibold))
                    Text("画布")
                        .summonFont(.caption, weight: .semibold)
                }
                .foregroundStyle(.primary)
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .glassEffect(.regular, in: Capsule())
            }
            .buttonStyle(SummonPressStyle(compact: true))
            .accessibilityLabel("打开画布")
        } else {
            canvasOptionsMenu(isCompactSplitCapable: false) {
                HStack(spacing: 4) {
                    Image(systemName: "rectangle.3.group")
                        .font(.system(size: 12, weight: .medium))
                    Text("画布")
                        .summonFont(.caption, weight: .medium)
                }
                .foregroundStyle(.secondary)
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .glassEffect(.regular, in: Capsule())
            }
        }
    }

    @ViewBuilder
    private func canvasOptionsMenu<LabelView: View>(isCompactSplitCapable: Bool, @ViewBuilder label: () -> LabelView) -> some View {
        let targetFile = canvasController.resolvedDefaultFile(preferred: canvasController.activeFile)
        let fileHistory = canvasController.historyForActiveFile(targetFile)
        let isCanvasHome = canvasController.homeIsCanvas && canvasController.homeFile == targetFile
        Menu {
            if canvasController.files.count > 1 {
                Section("画布页面") {
                    ForEach(canvasController.files) { item in
                        let displayName = item.name.replacingOccurrences(of: "\\.html?$", with: "", options: [.regularExpression, .caseInsensitive])
                        Button {
                            canvasController.switchFile(store: store, file: item.name, isDark: canvasIsDark)
                        } label: {
                            Label(
                                displayName,
                                systemImage: canvasController.isCanvasActive && canvasController.activeFile == item.name ? "checkmark" : "doc.richtext"
                            )
                        }
                    }
                }
            }
            if isCompactSplitCapable && canvasController.isCanvasActive {
                Button {
                    canvasController.setSplitCollapsed(!canvasController.splitChatCollapsed, store: store)
                } label: {
                    Label(
                        canvasController.splitChatCollapsed ? "展开右侧对话栏" : "收起右侧对话栏",
                        systemImage: canvasController.splitChatCollapsed ? "sidebar.right" : "rectangle.expand.vertical"
                    )
                }
            }
            Button {
                beginCanvasDesignFromHost()
            } label: {
                Label(canvasController.hasCanvasFiles ? "让 AI 改页面" : "让 AI 定制画布", systemImage: "pencil")
            }
            Button {
                canvasController.applyWorkbenchTemplate(store: store, isDark: canvasIsDark)
            } label: {
                Label("套用工作台模板", systemImage: "square.stack.3d.up")
            }
            .disabled(canvasController.busyAction)
            if canvasController.hasCanvasFiles {
                Button {
                    canvasController.toggleHomePreference(store: store)
                } label: {
                    Label(isCanvasHome ? "恢复群聊为默认首页" : "设此画布为本端首页", systemImage: isCanvasHome ? "bubble.left" : "pin")
                }
            }
            if canvasController.isCanvasActive {
                Button {
                    canvasController.reloadFresh(store: store, isDark: canvasIsDark)
                } label: {
                    Label("重新加载画布", systemImage: "arrow.clockwise")
                }
            }
            if !fileHistory.isEmpty {
                Button {
                    canvasController.rollbackLatest(store: store, isDark: canvasIsDark)
                } label: {
                    Label("回滚上一版（\(fileHistory.count)）", systemImage: "clock.arrow.circlepath")
                }
                .disabled(canvasController.busyAction)
            }
            Divider()
            Button {
                showDetails = true
            } label: {
                Label("群聊设置", systemImage: "slider.horizontal.3")
            }
        } label: {
            label()
        }
        .accessibilityLabel("画布选项")
    }

    @ViewBuilder
    var canvasNoticeBanners: some View {
        VStack(spacing: 8) {
            if let notice = canvasController.crashNotice {
                canvasRecoveryBanner(notice)
            }
            if canvasController.isCanvasActive,
               let update = canvasController.updateAvailable,
               update.file == canvasController.activeFile {
                canvasUpdateBanner
            }
            if canvasController.isCanvasActive, let pending = canvasController.pendingSend {
                canvasSendConfirmBanner(pending)
            }
            if let toast = canvasController.toastMessage {
                HStack(spacing: 8) {
                    Image(systemName: "info.circle")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(SummonTheme.ok)
                    Text(toast)
                        .summonFont(.caption)
                        .foregroundStyle(.primary)
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(SummonTheme.surfaceElevated, in: RoundedRectangle(cornerRadius: 12))
                .overlay { RoundedRectangle(cornerRadius: 12).stroke(SummonTheme.bubbleStroke, lineWidth: 0.7) }
            }
        }
        .padding(.horizontal, 12)
        .padding(.top, 6)
    }

    @ViewBuilder
    private func canvasRecoveryBanner(_ notice: String) -> some View {
        let fileHist = canvasController.historyForActiveFile(canvasController.activeFile)
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top, spacing: 8) {
                Image(systemName: "exclamationmark.triangle.fill")
                    .font(.system(size: 14))
                    .foregroundStyle(SummonTheme.warn)
                    .padding(.top, 1)
                Text(notice)
                    .summonFont(.caption)
                    .foregroundStyle(.primary)
                Spacer(minLength: 4)
                Button {
                    canvasController.dismissCrashNotice()
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(.secondary)
                        .padding(4)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("关闭提示")
            }
            HStack(spacing: 8) {
                Button("重试") {
                    canvasController.openCanvas(store: store, file: canvasController.activeFile, fresh: true, isDark: canvasIsDark)
                }
                .summonFont(.caption, weight: .medium)
                .buttonStyle(.bordered)

                if !fileHist.isEmpty {
                    Button("回滚上一版") {
                        canvasController.rollbackLatest(store: store, isDark: canvasIsDark)
                    }
                    .summonFont(.caption, weight: .medium)
                    .buttonStyle(.bordered)
                }

                Button("改页面") {
                    beginCanvasDesignFromHost()
                }
                .summonFont(.caption, weight: .medium)
                .buttonStyle(.bordered)
            }
        }
        .padding(12)
        .background(SummonTheme.surfaceElevated, in: RoundedRectangle(cornerRadius: 14))
        .overlay { RoundedRectangle(cornerRadius: 14).stroke(SummonTheme.warn.opacity(0.45), lineWidth: 0.9) }
    }

    @ViewBuilder
    private var canvasUpdateBanner: some View {
        HStack(spacing: 10) {
            Image(systemName: "sparkles")
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(SummonTheme.ok)
            Text("画布已有新版本")
                .summonFont(.caption, weight: .medium)
                .foregroundStyle(.primary)
            Spacer(minLength: 4)
            Button("立即刷新") {
                canvasController.reloadFresh(store: store, isDark: canvasIsDark)
            }
            .summonFont(.caption, weight: .semibold)
            .buttonStyle(.borderedProminent)
            .tint(SummonTheme.ok)

            Button {
                canvasController.dismissUpdateBanner()
            } label: {
                Image(systemName: "xmark")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(.secondary)
                    .padding(4)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("忽略更新")
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(SummonTheme.surfaceElevated, in: RoundedRectangle(cornerRadius: 14))
        .overlay { RoundedRectangle(cornerRadius: 14).stroke(SummonTheme.ok.opacity(0.45), lineWidth: 0.9) }
    }

    @ViewBuilder
    private func canvasSendConfirmBanner(_ pending: RoomCanvasPendingSend) -> some View {
        let trimmedText = pending.text.trimmingCharacters(in: .whitespacesAndNewlines)
        let isLong = trimmedText.count > 120 || trimmedText.components(separatedBy: "\n").count > 3
        VStack(alignment: .leading, spacing: 8) {
            Text("画布请求定向发给 @\(pending.targetName)")
                .summonFont(.caption, weight: .semibold)
                .foregroundStyle(.primary)
            if isLong {
                VStack(alignment: .leading, spacing: 4) {
                    if canvasSendExpanded {
                        ScrollView {
                            Text(pending.text)
                                .summonFont(.caption)
                                .foregroundStyle(.secondary)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .textSelection(.enabled)
                        }
                        .frame(maxHeight: 160)
                    } else {
                        Text(trimmedText)
                            .summonFont(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(3)
                            .truncationMode(.tail)
                    }
                    Button(canvasSendExpanded ? "收起全文" : "展开全文") {
                        canvasSendExpanded.toggle()
                    }
                    .summonFont(.caption2, weight: .medium)
                    .buttonStyle(.plain)
                    .foregroundStyle(SummonTheme.ok)
                }
            } else {
                Text(trimmedText)
                    .summonFont(.caption)
                    .foregroundStyle(.secondary)
            }
            HStack(spacing: 8) {
                Button("确认发送") {
                    canvasSendExpanded = false
                    canvasController.confirmPendingSend(store: store)
                }
                .summonFont(.caption, weight: .semibold)
                .buttonStyle(.borderedProminent)
                .tint(SummonTheme.ok)

                Button("填到输入框") {
                    canvasSendExpanded = false
                    canvasController.prefillPendingSend(store: store) {
                        revealChatFromCanvas()
                    }
                }
                .summonFont(.caption, weight: .medium)
                .buttonStyle(.bordered)

                Button("取消") {
                    canvasSendExpanded = false
                    canvasController.clearPendingSend(reason: "用户已取消发送")
                }
                .summonFont(.caption, weight: .medium)
                .buttonStyle(.bordered)
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(SummonTheme.surfaceElevated, in: RoundedRectangle(cornerRadius: 14))
        .overlay { RoundedRectangle(cornerRadius: 14).stroke(SummonTheme.ok.opacity(0.4), lineWidth: 0.9) }
    }

    @ViewBuilder
    var canvasWorkspaceStage: some View {
        GeometryReader { geo in
            let isTabletWide = geo.size.width >= 900
            let isLandscapeSplit = geo.size.width >= 600 && geo.size.width > geo.size.height
            let useSideSplit = isTabletWide || isLandscapeSplit
            let showSplitChat = useSideSplit && !canvasController.splitChatCollapsed
            let splitWidth: CGFloat = isTabletWide
                ? min(max(280, CGFloat(canvasController.splitChatWidth)), max(280, geo.size.width - 360))
                : min(340, max(260, geo.size.width * 0.42))

            VStack(spacing: 0) {
                if hasAnyCanvasBanner {
                    canvasNoticeBanners
                }
                HStack(spacing: 0) {
                    ZStack(alignment: .bottomTrailing) {
                        canvasSurfaceView
                        if !showSplitChat {
                            canvasFloatingChatFab(useSplitExpand: useSideSplit)
                                .padding(.trailing, 14)
                                .padding(.bottom, 16)
                        }
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)

                    if showSplitChat {
                        if isTabletWide {
                            canvasSplitDivider(totalWidth: geo.size.width)
                        } else {
                            Rectangle()
                                .fill(SummonTheme.hairline)
                                .frame(width: 0.8)
                        }
                        VStack(spacing: 0) {
                            HStack(spacing: 8) {
                                Text("群聊")
                                    .summonFont(.caption, weight: .semibold)
                                    .foregroundStyle(.secondary)
                                Spacer()
                                Button {
                                    canvasController.setSplitCollapsed(true, store: store)
                                } label: {
                                    HStack(spacing: 3) {
                                        Image(systemName: "arrow.right.to.line")
                                            .font(.system(size: 11, weight: .semibold))
                                        Text("收起")
                                            .summonFont(.caption2, weight: .medium)
                                    }
                                    .foregroundStyle(.secondary)
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 4)
                                    .background(SummonTheme.surface, in: Capsule())
                                }
                                .buttonStyle(.plain)
                            }
                            .padding(.horizontal, 12)
                            .padding(.vertical, 7)
                            .overlay(alignment: .bottom) {
                                Rectangle().fill(SummonTheme.hairline).frame(height: 0.6)
                            }
                            chatScrollTimeline.id(roomID)
                            composer
                        }
                        .frame(width: splitWidth)
                        .background(SummonTheme.background)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            .onAppear {
                canvasSideSplitAvailable = useSideSplit
                canvasStageSize = geo.size
                canvasController.updateFabInset(fabVisible: !showSplitChat)
            }
            .onChange(of: geo.size) { _, newSize in
                canvasStageSize = newSize
            }
            .onChange(of: showSplitChat) { _, splitShown in
                canvasController.updateFabInset(fabVisible: !splitShown)
            }
            .onChange(of: useSideSplit) { _, side in
                canvasSideSplitAvailable = side
                if side && showCanvasChatSheet {
                    showCanvasChatSheet = false
                }
            }
        }
        .sheet(isPresented: $showCanvasChatSheet, onDismiss: {
            if canvasPendingShowDetails {
                canvasPendingShowDetails = false
                showDetails = true
            }
        }) {
            SummonDisplayContainer {
                NavigationStack {
                    VStack(spacing: 0) {
                        chatScrollTimeline.id("sheet-\(roomID)")
                        composer
                    }
                    .background(SummonTheme.background)
                    .navigationTitle(title)
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .topBarLeading) {
                            Button("群设置") {
                                canvasPendingShowDetails = true
                                showCanvasChatSheet = false
                            }
                            .summonFont(.subheadline)
                        }
                        ToolbarItem(placement: .confirmationAction) {
                            Button("返回画布") {
                                showCanvasChatSheet = false
                            }
                            .summonFont(.subheadline, weight: .semibold)
                        }
                    }
                    .fileImporter(
                        isPresented: Binding(get: { showFiles && showCanvasChatSheet }, set: { showFiles = $0 }),
                        allowedContentTypes: [.item],
                        allowsMultipleSelection: true
                    ) { result in
                        switch result {
                        case .success(let urls): Task { await stageFiles(urls) }
                        case .failure(let error): localError = error.localizedDescription
                        }
                    }
                    .photosPicker(
                        isPresented: Binding(get: { showPhotos && showCanvasChatSheet }, set: { showPhotos = $0 }),
                        selection: $selectedPhotos,
                        maxSelectionCount: max(1, 8 - files.count),
                        matching: .images
                    )
                }
            }
            .presentationDetents([.fraction(0.74), .large])
            .presentationDragIndicator(.visible)
        }
    }

    var hasAnyCanvasBanner: Bool {
        canvasController.crashNotice != nil
            || (canvasController.isCanvasActive && canvasController.updateAvailable?.file == canvasController.activeFile)
            || (canvasController.isCanvasActive && canvasController.pendingSend != nil)
            || canvasController.toastMessage != nil
    }

    @ViewBuilder
    private var canvasSurfaceView: some View {
        ZStack {
            SummonTheme.background
            if let html = canvasController.mountedHTML, !canvasController.mountID.isEmpty {
                RoomCanvasWebView(
                    html: html,
                    mountID: canvasController.mountID,
                    store: store,
                    controller: canvasController,
                    isDark: canvasIsDark
                )
                .id(canvasController.mountID)
                .ignoresSafeArea(.container, edges: .bottom)
            }
            if !canvasController.mountReady {
                VStack(spacing: 12) {
                    if let leadID = room.flatMap({ store.resolveCanvasDesignLeadID(for: $0) }) ?? room?.members.first(where: { $0 != "user" }),
                       let bot = store.bot(id: leadID) {
                        MemberAvatar(bot: bot, size: 56, motion: "think", animated: true)
                    } else {
                        ProgressView()
                    }
                    Text(canvasController.mountProgressText)
                        .summonFont(.footnote)
                        .foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(SummonTheme.background.opacity(0.94))
            }
        }
    }

    @ViewBuilder
    private func canvasFloatingChatFab(useSplitExpand: Bool) -> some View {
        HStack(spacing: 0) {
            Button {
                if useSplitExpand {
                    canvasController.setSplitCollapsed(false, store: store)
                } else {
                    showCanvasChatSheet = true
                }
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: "bubble.left.and.bubble.right.fill")
                        .font(.system(size: 13, weight: .semibold))
                    Text(useSplitExpand ? "展开对话" : "对话")
                        .summonFont(.caption, weight: .semibold)
                    if canvasFabUnreadCount > 0 {
                        Text(canvasFabUnreadCount > 99 ? "99+" : "\(canvasFabUnreadCount)")
                            .font(.system(size: 10, weight: .bold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 5)
                            .padding(.vertical, 1)
                            .background(Color(summonHex: "#DC2626"), in: Capsule())
                    } else if canvasFabHasPending {
                        Circle()
                            .fill(Color(summonHex: "#EA580C"))
                            .frame(width: 8, height: 8)
                    }
                }
                .foregroundStyle(.primary)
                .padding(.horizontal, 12)
                .padding(.vertical, 9)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            Rectangle()
                .fill(SummonTheme.hairline)
                .frame(width: 0.8, height: 18)

            Button {
                beginCanvasDesignFromHost()
            } label: {
                HStack(spacing: 4) {
                    Image(systemName: "pencil")
                        .font(.system(size: 12, weight: .semibold))
                    Text("改页面")
                        .summonFont(.caption, weight: .medium)
                }
                .foregroundStyle(.primary)
                .padding(.horizontal, 11)
                .padding(.vertical, 9)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
        .glassEffect(.regular, in: Capsule())
        .shadow(color: Color.black.opacity(0.14), radius: 12, x: 0, y: 4)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("画布对话快捷栏")
    }

    @ViewBuilder
    private func canvasSplitDivider(totalWidth: CGFloat) -> some View {
        Rectangle()
            .fill(SummonTheme.hairline)
            .frame(width: 8)
            .overlay {
                Capsule()
                    .fill(Color.secondary.opacity(0.35))
                    .frame(width: 3, height: 34)
            }
            .contentShape(Rectangle())
            .gesture(
                DragGesture(minimumDistance: 2)
                    .onChanged { value in
                        let startWidth = canvasDragStartWidth ?? CGFloat(canvasController.splitChatWidth)
                        if canvasDragStartWidth == nil { canvasDragStartWidth = startWidth }
                        let maxWidth = max(280, min(560, totalWidth - 360))
                        let nextWidth = min(maxWidth, max(280, startWidth - value.translation.width))
                        canvasController.setSplitWidth(Double(nextWidth))
                    }
                    .onEnded { _ in
                        canvasDragStartWidth = nil
                    }
            )
            .onTapGesture(count: 2) {
                canvasController.setSplitWidth(360)
            }
    }

    func beginCanvasDesignFromHost() {
        let targetFile = (canvasController.isCanvasActive && !canvasController.mountedFile.isEmpty)
            ? canvasController.mountedFile
            : canvasController.resolvedDefaultFile(preferred: canvasController.activeFile)
        var viewportHint: String? = nil
        if canvasController.isCanvasActive && canvasStageSize.width > 0 && canvasStageSize.height > 0 {
            let isTablet = canvasStageSize.width >= 900
            let isLandscape = canvasStageSize.width > canvasStageSize.height
            let formFactor = isTablet ? "iPad" : (isLandscape ? "iOS 横屏" : "iOS 竖屏")
            let showSplit = canvasSideSplitAvailable && !canvasController.splitChatCollapsed
            let splitWidth = isTablet
                ? min(max(280, CGFloat(canvasController.splitChatWidth)), max(280, canvasStageSize.width - 360))
                : min(340, max(260, canvasStageSize.width * 0.42))
            let availW = Int((showSplit ? max(240, canvasStageSize.width - splitWidth) : canvasStageSize.width).rounded())
            let availH = Int(canvasStageSize.height.rounded())
            let layoutTag = showSplit ? "左右分屏" : "全屏画布/右下悬浮对话栏"
            let themeTag = canvasIsDark ? "深色" : "浅色"
            viewportHint = "\(formFactor) \(availW)×\(availH) · \(layoutTag) · \(themeTag)"
        }
        guard store.startCanvasDesignMode(roomID: roomID, file: targetFile, viewportHint: viewportHint) else {
            localError = store.errorMessage
            return
        }
        revealChatFromCanvas()
    }

    func revealChatFromCanvas() {
        if canvasController.isCanvasActive {
            canvasController.setSplitCollapsed(false, store: store)
            if !canvasSideSplitAvailable {
                showCanvasChatSheet = true
            }
        }
        composing = true
    }
}

struct CanvasComposerContextChips: View {
    @Environment(SummonStore.self) private var store
    let roomID: String

    var body: some View {
        if let design = store.canvasDesignModes[roomID] {
            let recipient = design.leadID.map { "@\(store.name(for: $0))" } ?? "主对话"
            HStack(spacing: 6) {
                Text("改页面")
                    .summonFont(.caption2, weight: .semibold)
                    .foregroundStyle(SummonTheme.ok)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(SummonTheme.ok.opacity(0.14), in: Capsule())
                Text("调整 canvas/\(design.file) · 定向交给 \(recipient)")
                    .summonFont(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                Spacer(minLength: 4)
                Button {
                    store.restoreCanvasDesignDraft(roomID: roomID)
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(.secondary)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("退出改页面模式")
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(SummonTheme.surface.opacity(0.65), in: RoundedRectangle(cornerRadius: 11))
            .overlay { RoundedRectangle(cornerRadius: 11).stroke(SummonTheme.bubbleStroke, lineWidth: 0.7) }
            .padding(.horizontal, 3)
        } else if let prefill = store.canvasPrefills[roomID] {
            HStack(spacing: 6) {
                Text("画布指令")
                    .summonFont(.caption2, weight: .semibold)
                    .foregroundStyle(SummonTheme.ok)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(SummonTheme.ok.opacity(0.14), in: Capsule())
                Text("定向发给 @\(prefill.targetName)（不串用原草稿）")
                    .summonFont(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                Spacer(minLength: 4)
                Button {
                    store.restoreCanvasPrefillDraft(roomID: roomID)
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(.secondary)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("取消画布预填并恢复原草稿")
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(SummonTheme.surface.opacity(0.65), in: RoundedRectangle(cornerRadius: 11))
            .overlay { RoundedRectangle(cornerRadius: 11).stroke(SummonTheme.bubbleStroke, lineWidth: 0.7) }
            .padding(.horizontal, 3)
        }
    }
}
