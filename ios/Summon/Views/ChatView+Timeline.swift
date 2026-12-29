import SwiftUI

extension ChatView {
    private func timelineRow(_ message: SummonMessage, previous: SummonMessage?, isFirst: Bool,
                             handoffMap: [String: [SummonTaskHandoff]], lastBotByTask: [String: String],
                             isLatestAvatarForSender: Bool = false) -> some View {
        let gapSeconds: TimeInterval?
        if let date = SummonDate.parse(message.createdAt), let prior = SummonDate.parse(previous?.createdAt) {
            gapSeconds = date.timeIntervalSince(prior)
        } else {
            gapSeconds = nil
        }
        let showTimeDivider = isFirst || (gapSeconds.map { $0 >= 300 } ?? false)
        let grouped = !showTimeDivider && message.card == nil && previous?.card == nil && previous?.senderId == message.senderId
            && (gapSeconds.map { (0...120).contains($0) } ?? true)
        let attachedHandoffs: [SummonTaskHandoff]
        if let tid = message.taskId, !tid.isEmpty, lastBotByTask[tid] == message.id {
            attachedHandoffs = handoffMap[tid] ?? []
        } else {
            attachedHandoffs = []
        }
        return VStack(spacing: 0) {
            if showTimeDivider {
                let label = SummonFormat.dividerTime(message.createdAt, i18n: i18n)
                if !label.isEmpty {
                    Text(label)
                        .summonFont(.caption2)
                        .foregroundStyle(.tertiary)
                        .frame(maxWidth: .infinity)
                        .padding(.top, isFirst ? 4 : 18)
                        .padding(.bottom, 12)
                }
            }
            if let card = message.card {
                HubCardRow(
                    message: message,
                    card: card,
                    roomID: roomID,
                    onReply: {
                        store.setDraftReply(message.id, for: roomID)
                        composing = true
                    },
                    onJumpRoom: onJumpRoom,
                    onError: { localError = $0 }
                )
                .padding(.top, showTimeDivider ? 0 : 12)
            } else {
                MessageRow(
                    message: message,
                    roomID: roomID,
                    previousID: previous?.id,
                    grouped: grouped,
                    attachedHandoffs: attachedHandoffs,
                    isLatestAvatarForSender: isLatestAvatarForSender
                ) {
                    store.setDraftReply(message.id, for: roomID)
                    composing = true
                }
                .padding(.top, showTimeDivider ? 0 : (grouped ? 6 : 16))
            }
        }
        .id(message.stableListID)
    }

    private var timelineRows: some View {
        let displayed = chatData.visibleMessages
        let reportVisibility = !chatCoveredByCanvas && !language.isPreviewCovering
        let context = store.visibilityContext(for: roomID)
        let handoffMap = chatData.handoffsByTask
        let lastBotByTask = chatData.lastBotMsgIdByTask
        var lastAvatarBySender: [String: String] = [:]
        for (idx, msg) in displayed.enumerated() where !msg.isOwn && msg.card == nil {
            let prev: SummonMessage? = idx > 0 ? displayed[idx - 1] : nil
            let gap: TimeInterval? = {
                if let d = SummonDate.parse(msg.createdAt), let p = SummonDate.parse(prev?.createdAt) {
                    return d.timeIntervalSince(p)
                }
                return nil
            }()
            let showDivider = idx == 0 || (gap.map { $0 >= 300 } ?? false)
            let isGrouped = !showDivider && prev?.card == nil && prev?.senderId == msg.senderId
                && (gap.map { (0...120).contains($0) } ?? true)
            if !isGrouped {
                lastAvatarBySender[msg.senderId] = msg.id
            }
        }
        let indexed = Array(displayed.enumerated())
        return ForEach(indexed, id: \.element.stableListID) { item in
            let previous: SummonMessage? = item.offset > 0 ? displayed[item.offset - 1] : nil
            let isLatest = lastAvatarBySender[item.element.senderId] == item.element.id
            return timelineRow(item.element, previous: previous, isFirst: item.offset == 0,
                               handoffMap: handoffMap, lastBotByTask: lastBotByTask,
                               isLatestAvatarForSender: isLatest)
                .background {
                    // Reattach the visibility observer when the canvas uncovers the timeline.
                    if reportVisibility, let context {
                        Color.clear
                            .allowsHitTesting(false)
                            .onScrollVisibilityChange(threshold: 0.3) { isVisible in
                                if isVisible && !chatCoveredByCanvas && !language.isPreviewCovering
                                    && context == store.visibilityContext(for: roomID)
                                    && item.element.roomId == roomID && store.isCurrentMessage(item.element) {
                                    if item.element.card?["kind"].string == "focus_handoff" {
                                        store.noteVisibleMessage(
                                            roomID: roomID,
                                            sequence: nil,
                                            metas: item.element.effectiveDeliveryMetas
                                        )
                                    } else {
                                        store.noteVisibleMessage(
                                            roomID: roomID,
                                            sequence: item.element.sequence,
                                            metas: item.element.effectiveDeliveryMetas
                                        )
                                    }
                                }
                            }
                            .id(context)
                            .id(item.element.sequence)
                            .id(item.element.effectiveDeliveryMetas)
                    }
                }
        }
    }

    private struct TimelineGeometry: Equatable {
        let content: CGFloat
        let viewport: CGFloat
        let inset: CGFloat
        let atBottom: Bool
    }

    var chatScrollTimeline: some View {
        ScrollViewReader { proxy in
            timelineViewport(proxy)
        }
        .alert(i18n.t("protect.room.stop.title"), isPresented: $confirmStopRoom) {
            stopRoomActions
        } message: {
            Text(i18n.t("mobile.protect.task_stop.room_body"))
        }
    }

    @ViewBuilder
    private func timelineViewport(_ proxy: ScrollViewProxy) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                timelineContent(proxy)
            }
            .padding(.horizontal, 18).padding(.top, 18)
        }
        .scrollDismissesKeyboard(.interactively)
        .scrollEdgeEffectStyle(.soft, for: .all)
        .defaultScrollAnchor(.bottom, for: .initialOffset)
        .defaultScrollAnchor(.bottom, for: .alignment)
        .defaultScrollAnchor(nearBottom && !userScrolling ? .bottom : nil, for: .sizeChanges)
        .onScrollPhaseChange { _, phase in
            switch phase {
            case .tracking, .interacting, .decelerating:
                if !userScrolling { scrollGesture += 1 }
                userScrolling = true
            default: userScrolling = false
            }
        }
        .onScrollGeometryChange(for: TimelineGeometry.self) { geometry in
            TimelineGeometry(content: geometry.contentSize.height, viewport: geometry.containerSize.height,
                             inset: geometry.contentInsets.bottom,
                             atBottom: geometry.contentSize.height - geometry.visibleRect.maxY < 20)
        } action: { previous, current in
            if userScrolling { nearBottom = current.atBottom }
            else if nearBottom && (previous.content != current.content || previous.viewport != current.viewport || previous.inset != current.inset) {
                proxy.scrollTo("conversation-bottom", anchor: .bottom)
            }
        }
        .onChange(of: quoteScrollID) { _, id in
            guard let id else { return }
            nearBottom = false
            withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) { proxy.scrollTo(id, anchor: .center) }
            quoteScrollID = nil
        }
        .onChange(of: sentRevision) { _, _ in
            nearBottom = true
            proxy.scrollTo("conversation-bottom", anchor: .bottom)
        }
        .onChange(of: chatData.visibleMessages.last?.stableListID) { _, _ in
            guard nearBottom && !userScrolling else { return }
            proxy.scrollTo("conversation-bottom", anchor: .bottom)
        }
        .overlay(alignment: .top) {
            topFade
        }
        .overlay(alignment: .bottom) {
            if !nearBottom && !chatData.visibleMessages.isEmpty {
                Button { nearBottom = true; withAnimation { proxy.scrollTo("conversation-bottom", anchor: .bottom) } } label: {
                    Image(systemName: "chevron.down")
                        .font(.system(size: 14, weight: .semibold))
                        .frame(width: 24, height: 24)
                }
                .buttonStyle(.glass)
                .buttonBorderShape(.circle)
                .padding(.bottom, 2)
                .transition(.scale(scale: 0.85).combined(with: .opacity))
                .accessibilityLabel(i18n.t("mobile.chat.scroll_latest_a11y"))
            }
        }
    }

    @ViewBuilder
    private func timelineContent(_ proxy: ScrollViewProxy) -> some View {
        if chatData.visibleMessages.isEmpty && !store.isLoading {
            ContentUnavailableView(
                isHub ? "Summon" : i18n.t("room.start_chat"),
                systemImage: "bubble.left.and.text.bubble.right",
                description: Text(isHub ? i18n.t("composer.placeholder_hub") : i18n.t("mobile.chat.empty_send_to", ["name": title]))
            )
            .padding(.top, 70)
        }
        if store.canLoadOlder(roomID) {
            Button(i18n.t("chat.older_messages")) {
                let first = chatData.visibleMessages.first?.stableListID, gesture = scrollGesture
                nearBottom = false
                Task { @MainActor in
                    await store.loadRoom(roomID, older: true)
                    if let first, first != chatData.visibleMessages.first?.stableListID, gesture == scrollGesture, !nearBottom {
                        proxy.scrollTo(first, anchor: .top)
                    }
                }
            }
                .buttonStyle(.bordered).disabled(!store.protocolReady)
                .padding(.bottom, 12)
        }
        timelineRows
        Color.clear.frame(height: 12).id("conversation-bottom").accessibilityHidden(true)
    }

    @ViewBuilder
    private var topFade: some View {
        LinearGradient(
            stops: [
                .init(color: SummonTheme.background.opacity(0.95), location: 0.0),
                .init(color: SummonTheme.background.opacity(0.76), location: 0.48),
                .init(color: SummonTheme.background.opacity(0.26), location: 0.80),
                .init(color: SummonTheme.background.opacity(0.0), location: 1.0)
            ],
            startPoint: .top,
            endPoint: .bottom
        )
        .frame(height: 118)
        .ignoresSafeArea(edges: .top)
        .allowsHitTesting(false)
    }

    @ViewBuilder
    private var stopRoomActions: some View {
        let hasWakeups = !(roomWorkState?.active_wakeups ?? []).isEmpty
        if hasWakeups {
            Button(i18n.t("mobile.protect.task_stop.stop_and_pause_reminders"), role: .destructive) {
                stopRoom(pauseWakeups: true)
            }
            Button(i18n.t("mobile.protect.task_stop.stop_work_only"), role: .destructive) {
                stopRoom(pauseWakeups: false)
            }
        } else {
            Button(i18n.t("protect.room.stop.trigger_all"), role: .destructive) {
                stopRoom(pauseWakeups: true)
            }
        }
        Button(i18n.t("protect.room.stop.cancel"), role: .cancel) {}
    }

    private func stopRoom(pauseWakeups: Bool) {
        Task {
            do {
                try await store.stopRoom(roomID, pauseWakeups: pauseWakeups)
                executionsExpanded = false
                localError = nil
            } catch { localError = error.localizedDescription }
        }
    }
}
