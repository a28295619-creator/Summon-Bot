import SwiftUI

extension ChatView {
    var supportsRoomCanvas: Bool {
        guard let room else { return false }
        return !room.isHub && !room.isArchived
    }

    var canvasIsDark: Bool {
        colorScheme == .dark
    }

    var hasRoomCanvas: Bool {
        supportsRoomCanvas && canvasController.hasCanvasFiles && canvasController.current(store)
    }

    var showsRoomCanvas: Bool {
        hasRoomCanvas && canvasController.isCanvasActive
    }

    var canvasSideSplitAvailable: Bool {
        canvasStageSize.width >= 900
            || (canvasStageSize.width >= 600 && canvasStageSize.width > canvasStageSize.height)
    }

    var showsSplitChat: Bool {
        showsRoomCanvas && canvasSideSplitAvailable && !canvasController.splitChatCollapsed
    }

    var chatCoveredByCanvas: Bool {
        (showsRoomCanvas && !showsSplitChat) || (!canvasSideSplitAvailable && hasRoomCanvas && canvasController.returning)
    }

    var canvasOwnsBack: Bool {
        showsRoomCanvas || (hasRoomCanvas && canvasController.returning)
    }

    var canvasSplitWidth: CGFloat {
        if canvasStageSize.width >= 900 {
            return min(max(280, CGFloat(canvasController.splitChatWidth)), canvasStageSize.width - 360)
        }
        return min(340, max(260, canvasStageSize.width * 0.42))
    }

    @ViewBuilder
    var canvasTrailingToolbarControl: some View {
        if showsRoomCanvas && canvasController.slide == nil {
            canvasOptionsMenu
        } else if hasRoomCanvas && !showsRoomCanvas {
            Button {
                guard !showsRoomCanvas else { return }
                canvasController.openCanvas(store: store, isDark: canvasIsDark, navigate: true)
            } label: {
                Color.clear.contentShape(Capsule())
            }
            .accessibilityLabel("打开画布")
        }
    }

    @ViewBuilder
    var canvasSettings: some View {
        if supportsRoomCanvas {
            VStack(alignment: .leading, spacing: 12) {
                Text("画布").summonFont(.subheadline, weight: .semibold)
                if !canvasController.catalogChecked || canvasController.catalogError != nil {
                    Button(canvasController.catalogLoading ? "正在检查画布…" : "重新检查画布") {
                        canvasController.probe(store: store, force: true)
                    }
                    .disabled(canvasController.catalogLoading || !store.protocolReady)
                }
                Button {
                    showDetails = false
                    beginCanvasDesignFromHost()
                } label: {
                    Label(canvasController.hasCanvasFiles ? "改页面" : "让 AI 定制画布", systemImage: "pencil")
                }
                .disabled(!canvasController.canDesign(store))
                if canvasController.confirmedEmpty {
                    Button {
                        showDetails = false
                        canvasController.applyWorkbenchTemplate(store: store)
                    } label: {
                        Label("套用工作台模板", systemImage: "square.stack.3d.up")
                    }
                    .disabled(!canvasController.canDesign(store) || canvasController.catalogLoading || room?.room_workspace?.write == false)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(16)
            .background(SummonTheme.surfaceElevated, in: RoundedRectangle(cornerRadius: 16))
        }
    }

    private var canvasOptionsMenu: some View {
        let isHome = canvasController.homeIsCanvas && canvasController.homeFile == canvasController.activeFile
        let mount = canvasController.mountID
        func canAct() -> Bool {
            showsRoomCanvas && canvasController.slide == nil && mount == canvasController.mountID
        }
        return Menu {
            Button {
                guard canAct() else { return }
                canvasController.reloadCanvas(store: store)
            } label: {
                Label("重新加载", systemImage: "arrow.clockwise")
            }
            .disabled(canvasController.reloadPending || canvasController.mountLoading)
            Button {
                guard canAct() else { return }
                showDetails = true
            } label: {
                Label("群聊设置", systemImage: "slider.horizontal.3")
            }
            Button {
                guard canAct() else { return }
                canvasController.toggleHomePreference(store: store)
            } label: {
                Label(isHome ? "取消设为首页" : "设置成首页", systemImage: isHome ? "pin.slash" : "pin")
            }
        } label: {
            Color.clear.contentShape(Capsule())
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
                    canvasController.openCanvas(store: store, file: canvasController.activeFile, fresh: true, isDark: canvasIsDark, navigate: true)
                }
                .summonFont(.caption, weight: .medium)
                .buttonStyle(.bordered)

                if !fileHist.isEmpty {
                    Button("回滚上一版") {
                        canvasController.rollbackLatest(store: store)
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
            Button("重新加载") {
                canvasController.reloadCanvas(store: store)
            }
            .disabled(canvasController.reloadPending || canvasController.mountLoading)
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
                    canvasController.confirmPendingSend(store: store, pending: pending)
                }
                .summonFont(.caption, weight: .semibold)
                .buttonStyle(.borderedProminent)
                .tint(SummonTheme.ok)

                Button("填到输入框") {
                    canvasSendExpanded = false
                    canvasController.prefillPendingSend(store: store, pending: pending) {
                        revealChatFromCanvas()
                    }
                }
                .summonFont(.caption, weight: .medium)
                .buttonStyle(.bordered)

                Button("取消") {
                    canvasSendExpanded = false
                    if canvasController.pendingSend === pending { canvasController.clearPendingSend(reason: "用户已取消发送") }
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

    var canvasSplitChatHeader: some View {
        HStack(spacing: 8) {
            Text("群聊")
                .summonFont(.caption, weight: .semibold)
                .foregroundStyle(.secondary)
            Spacer()
            Button {
                canvasController.setSplitCollapsed(true, store: store)
            } label: {
                Label("收起", systemImage: "arrow.right.to.line")
                    .summonFont(.caption, weight: .medium)
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 7)
        .overlay(alignment: .bottom) {
            Rectangle().fill(SummonTheme.hairline).frame(height: 0.6)
        }
    }

    @ViewBuilder
    var canvasWorkspaceStage: some View {
        if canvasController.releasedDuringReturn {
            // A retired revision cannot be drawn. Keep the moving edge without a new loading cover.
            SummonTheme.background.opacity(0.6)
                .overlay(alignment: .leading) {
                    Rectangle().fill(SummonTheme.hairline).frame(width: 0.6)
                }
        } else {
            canvasWorkspaceContent
        }
    }

    private var canvasWorkspaceContent: some View {
        HStack(spacing: 0) {
            VStack(spacing: 0) {
                if canvasOwnsBack && hasAnyCanvasBanner && canvasController.crashNotice == nil {
                    canvasNoticeBanners
                }
                canvasSurfaceView
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            if showsSplitChat {
                if canvasStageSize.width >= 900 {
                    canvasSplitDivider(totalWidth: canvasStageSize.width)
                } else {
                    Rectangle().fill(SummonTheme.hairline).frame(width: 0.8)
                }
            } else if canvasSideSplitAvailable {
                Button {
                    canvasController.setSplitCollapsed(false, store: store)
                } label: {
                    Image(systemName: "chevron.left")
                        .frame(width: 28, height: 56)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("展开群聊栏")
            }
        }
        .background(SummonTheme.background)
    }

    var hasAnyCanvasBanner: Bool {
        canvasController.crashNotice != nil
            || (canvasController.isCanvasActive && canvasController.updateAvailable?.file == canvasController.activeFile)
            || (canvasController.isCanvasActive && canvasController.pendingSend != nil)
            || canvasController.toastMessage != nil
    }

    @ViewBuilder
    private var canvasSurfaceView: some View {
        let revealed = canvasController.painted && (canvasController.mountReady || canvasController.returning)
        ZStack {
            SummonTheme.background
            if let html = canvasController.mountedHTML, !canvasController.displayID.isEmpty {
                RoomCanvasWebView(
                    html: html,
                    mountID: canvasController.displayID,
                    store: store,
                    controller: canvasController,
                    isDark: canvasIsDark
                )
                .id(canvasController.displayID)
                .transition(.identity)
                .allowsHitTesting(revealed && showsRoomCanvas)
                .accessibilityHidden(!revealed || !showsRoomCanvas)
                .ignoresSafeArea(.container, edges: .bottom)
            }
            canvasLoadingCover(revealed: revealed)
        }
    }

    private func canvasLoadingCover(revealed: Bool) -> some View {
        ZStack {
            if !revealed && canvasOwnsBack {
                VStack(spacing: 12) {
                    if let leadID = room.flatMap({ store.resolveCanvasDesignLeadID(for: $0) }) ?? room?.members.first(where: { $0 != "user" }),
                       let bot = store.bot(id: leadID) {
                        MemberAvatar(bot: bot, size: 56, motion: "think", animated: true)
                    } else {
                        ProgressView()
                    }
                    Text(canvasController.crashNotice ?? canvasController.mountProgressText)
                        .summonFont(.footnote)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(SummonTheme.background.ignoresSafeArea(.container, edges: .bottom))
                .transition(.opacity)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .animation(revealed && canvasAnimationsEnabled ? .easeOut(duration: 0.14) : nil, value: revealed)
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
        guard canvasController.canDesign(store) else { return }
        let targetFile = canvasController.resolvedDefaultFile(preferred: canvasController.activeFile)
        guard store.startCanvasDesignMode(roomID: roomID, file: targetFile) else {
            localError = store.errorMessage
            return
        }
        revealChatFromCanvas()
    }

    func revealChatFromCanvas() {
        if showsRoomCanvas {
            if canvasSideSplitAvailable {
                canvasController.setSplitCollapsed(false, store: store)
            } else {
                canvasController.switchToChat(store: store)
                if let token = canvasController.slide {
                    focusAfterCanvas = token
                    return
                }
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
