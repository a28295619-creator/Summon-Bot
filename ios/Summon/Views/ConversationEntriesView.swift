import SwiftUI

struct HomeEntry: Identifiable {
    let key: String
    let nodeID: String
    let nodeName: String
    let room: SummonRoom
    let title: String
    let preview: String
    let fullPreview: String
    let timestamp: String
    let sortDate: String
    let isHub: Bool
    let isFocus: Bool
    let isShelved: Bool
    let isArchived: Bool
    let isWorking: Bool

    var id: String { key }
    var roomID: String { room.id }

    var pinnedPreview: String {
        pinnedPreview(using: .active)
    }

    func pinnedPreview(using i18n: SummonI18n) -> String {
        if isWorking {
            let liveExecs = (room.work_state?.live_executions ?? []).filter {
                SummonStore.workingExecutionStatuses.contains($0["status"].stringValue)
            }
            if let liveExec = liveExecs.first(where: {
                $0["execution_ref"]["kind"].string != "conversation" && $0["kind"].string != "conversation"
            }) ?? liveExecs.first {
                if let text = liveExec.pendingApprovalText(i18n) ?? liveExec["ui_hint"].packProgress(i18n) { return text }
                let raw = liveExec["live_progress"].string ?? liveExec["work_summary"].string ?? ""
                let clean = SummonMarkdown.stripMarkdown(raw, singleLine: true)
                if !clean.isEmpty { return clean }
            }
            if let text = room.work_state?.summary?.ui_hint?.packProgress(i18n) { return text }
            let summary = SummonMarkdown.stripMarkdown(
                room.work_state?.summary?.detail ?? room.work_state?.summary?.title ?? "",
                singleLine: true
            )
            if !summary.isEmpty { return summary }
            return preview
        }
        if let pending = room.pending_prompt, !room.isArchived {
            if let label = pending.prompt?.reinviteLabels(i18n) { return label.question }
            let text = SummonMarkdown.stripMarkdown(pending.preview ?? pending.title ?? "", singleLine: true)
            if !text.isEmpty { return text }
        }
        if let last = room.lastMessage {
            let body = last.previewText(using: i18n)
            if !body.isEmpty {
                return last.senderId == "user" ? i18n.t("chat.me_prefix", ["text": body]) : body
            }
        }
        return preview
    }
}

private struct ConversationEntryRowView: View {
    @Environment(\.summonI18n) private var i18n
    let rows: ConversationRows
    let entry: HomeEntry
    let bots: [SummonBot]?

    var body: some View {
        HStack(spacing: 15) {
            rows.entryAvatar(entry, size: 52, bots: bots)
                .overlay(alignment: .bottomTrailing) {
                    if entry.isWorking {
                        Circle()
                            .fill(Color.orange)
                            .frame(width: 11, height: 11)
                            .overlay { Circle().strokeBorder(SummonTheme.background, lineWidth: 2) }
                    }
                }
            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(entry.title)
                        .summonFont(.body, weight: .semibold)
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                    if !entry.nodeName.isEmpty {
                        Text(entry.nodeName)
                            .font(.caption2.weight(.medium))
                            .padding(.horizontal, 6).padding(.vertical, 2)
                            .background(SummonTheme.surface, in: Capsule())
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                    if let pending = entry.room.pending_prompt, !entry.room.isArchived {
                        Text(i18n.t(pending.isStrongConfirm ? "room.pending_confirm" : "room.pending_reply"))
                            .font(.caption2.weight(.bold))
                            .padding(.horizontal, 6).padding(.vertical, 2)
                            .background(
                                pending.isStrongConfirm ? Color.orange : Color.orange.opacity(0.22),
                                in: Capsule()
                            )
                            .foregroundStyle(pending.isStrongConfirm ? Color.white : Color.orange)
                            .lineLimit(1)
                    }
                    Spacer(minLength: 8)
                    if !entry.timestamp.isEmpty {
                        Text(entry.timestamp)
                            .summonFont(.caption)
                            .foregroundStyle(.tertiary)
                    }
                }
                HStack(alignment: .center, spacing: 8) {
                    Text(entry.preview)
                        .summonFont(.subheadline)
                        .foregroundStyle(entry.isWorking ? Color.orange : Color.secondary)
                        .lineLimit(1)
                        .truncationMode(.tail)
                    Spacer(minLength: 4)
                    if entry.room.hasUnreadMessages {
                        UnreadCrimsonBadge(count: entry.room.unreadCount)
                    }
                }
            }
        }
        .contentShape(Rectangle())
    }
}

@MainActor
struct ConversationRows {
    let store: SummonStore
    var i18n: SummonI18n = .active
    var sampleOnly = false

    func hubEntryLabel(_ hubEntry: HomeEntry) -> some View {
        HStack(spacing: 14) {
            entryAvatar(hubEntry, size: 50)
                .overlay(alignment: .bottomTrailing) {
                    if hubEntry.isWorking {
                        Circle()
                            .fill(Color.orange)
                            .frame(width: 11, height: 11)
                            .overlay { Circle().strokeBorder(SummonTheme.background, lineWidth: 2) }
                    }
                }
            VStack(alignment: .leading, spacing: 4) {
                HStack(alignment: .center, spacing: 8) {
                    Text(hubEntry.title)
                        .summonFont(.body, weight: .semibold)
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                    if let pending = hubEntry.room.pending_prompt, !hubEntry.room.isArchived {
                        Text(i18n.t(pending.isStrongConfirm ? "room.pending_confirm" : "room.pending_reply"))
                            .font(.caption2.weight(.bold))
                            .padding(.horizontal, 6).padding(.vertical, 2)
                            .background(
                                pending.isStrongConfirm ? Color(red: 0.918, green: 0.345, blue: 0.047) : Color.orange.opacity(0.22),
                                in: Capsule()
                            )
                            .foregroundStyle(pending.isStrongConfirm ? Color.white : Color.orange)
                            .lineLimit(1)
                    }
                    Spacer(minLength: 8)
                    if !hubEntry.timestamp.isEmpty {
                        Text(hubEntry.timestamp)
                            .summonFont(.caption2)
                            .foregroundStyle(.tertiary)
                    }
                    if hubEntry.room.hasUnreadMessages {
                        UnreadCrimsonBadge(count: hubEntry.room.unreadCount)
                    }
                }
                Text(hubEntry.preview)
                    .summonFont(.footnote)
                    .foregroundStyle(hubEntry.isWorking ? Color.orange : Color.secondary)
                    .lineLimit(2)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
        .background(SummonTheme.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .strokeBorder(SummonTheme.hairline, lineWidth: 0.7)
        }
        .contentShape(Rectangle())
    }

    func focusNoteCard(_ entry: HomeEntry) -> some View {
        FocusNoteCardView(entry: entry)
    }

    func pinnedTile(_ entry: HomeEntry) -> some View {
        PinnedTileView(entry: entry) { ringBg in
            entryAvatar(entry, size: 68, background: ringBg)
        }
    }

    func entryRowLabel(_ entry: HomeEntry, bots: [SummonBot]? = nil) -> some View {
        ConversationEntryRowView(rows: self, entry: entry, bots: bots)
    }

    @ViewBuilder
    func entryAvatar(_ entry: HomeEntry, size: CGFloat, bots: [SummonBot]? = nil, background: Color = SummonTheme.background) -> some View {
        let sameNode = !sampleOnly && (entry.nodeID.isEmpty || entry.nodeID == store.activeNodeID)
        let workingIDs: Set<String> = (sameNode && store.isConnected && !entry.room.isArchived)
            ? store.workingBotIDsForRoom(entry.room.id)
            : []
        RoomAvatar(
            room: entry.room,
            size: size,
            background: background,
            bots: bots,
            workingBotIDs: workingIDs,
            animated: sameNode && !entry.room.isArchived
        )
    }

    var connectionStatus: some View {
        VStack(spacing: 8) {
            if store.isLoading && store.bots.isEmpty {
                ProgressView(i18n.t("mobile.home.opening_workspace")).padding(.top, 18)
            }
            if let notice = store.protocolNotice {
                SummonProtocolNotice(notice: notice, needsUpdate: store.needsClientUpdate)
            }
            if let error = store.errorMessage {
                HStack(alignment: .top) {
                    InlineError(message: error)
                    Button(i18n.t("common.reconnect")) { Task { await store.refresh() } }.buttonStyle(.glass)
                }
            } else if !store.isConnected && !store.bots.isEmpty {
                Label(i18n.t("mobile.home.cached_connecting"), systemImage: "wifi.slash")
                    .summonFont(.footnote).foregroundStyle(.secondary)
            }
        }
    }
}

struct FocusNoteCardView: View {
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.summonI18n) private var i18n
    let entry: HomeEntry

    private var pending: SummonPendingPrompt? {
        entry.room.isArchived ? nil : entry.room.pending_prompt
    }
    private var isConfirm: Bool { pending?.isStrongConfirm == true }
    private var hasPending: Bool { pending != nil }
    private var hasUnread: Bool { entry.room.hasUnreadMessages }
    private var isLifted: Bool { entry.isWorking || hasPending || hasUnread }
    private var alertRed: Color {
        colorScheme == .dark
            ? Color(red: 1.0, green: 0.271, blue: 0.227)
            : Color(red: 0.898, green: 0.208, blue: 0.208)
    }

    private var dotColor: Color {
        if isConfirm { return Color(red: 0.918, green: 0.345, blue: 0.047) }
        if hasPending { return Color.orange }
        if entry.isWorking { return SummonTheme.ok }
        if hasUnread { return alertRed }
        return Color.secondary.opacity(0.32)
    }

    private var cardFill: Color {
        if isLifted { return SummonTheme.surfaceElevated }
        return colorScheme == .dark
            ? SummonTheme.surface.opacity(0.55)
            : SummonTheme.surfaceElevated.opacity(0.56)
    }

    private var cardBorder: Color {
        if isConfirm { return Color(red: 0.918, green: 0.345, blue: 0.047).opacity(colorScheme == .dark ? 0.42 : 0.34) }
        if isLifted { return colorScheme == .dark ? Color.white.opacity(0.18) : Color.black.opacity(0.16) }
        return SummonTheme.hairline
    }

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 13, style: .continuous)
        ZStack {
            if colorScheme == .light && isLifted {
                shape
                    .fill(Color(red: 0.906, green: 0.882, blue: 0.827))
                    .overlay {
                        shape.strokeBorder(Color(red: 0.839, green: 0.808, blue: 0.741), lineWidth: 0.8)
                    }
                    .offset(x: 2, y: 2.5)
                    .rotationEffect(.degrees(-0.45))
            }

            VStack(alignment: .leading, spacing: 4) {
                HStack(alignment: .center, spacing: 6) {
                    Circle()
                        .fill(dotColor)
                        .frame(width: 7, height: 7)
                        .overlay {
                            if hasPending {
                                Circle()
                                    .stroke(dotColor.opacity(0.22), lineWidth: 3)
                            }
                        }
                    Text(entry.title)
                        .summonFont(.subheadline, weight: isLifted ? .semibold : .medium)
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                        .truncationMode(.tail)
                    Spacer(minLength: 4)
                    if let pending {
                        Text(i18n.t(pending.isStrongConfirm ? "room.pending_confirm" : "room.pending_reply"))
                            .font(.caption2.weight(.bold))
                            .padding(.horizontal, 6).padding(.vertical, 2)
                            .background(
                                pending.isStrongConfirm ? Color(red: 0.918, green: 0.345, blue: 0.047) : Color.orange.opacity(0.22),
                                in: Capsule()
                            )
                            .foregroundStyle(pending.isStrongConfirm ? Color.white : Color.orange)
                            .lineLimit(1)
                    }
                    if hasUnread {
                        UnreadCrimsonBadge(count: entry.room.unreadCount, accentColor: isConfirm ? Color(red: 0.918, green: 0.345, blue: 0.047) : nil)
                    }
                }
                HStack(alignment: .center, spacing: 8) {
                    Text(entry.preview)
                        .summonFont(.caption)
                        .foregroundStyle(entry.isWorking ? SummonTheme.ok : Color.secondary)
                        .lineLimit(1)
                        .truncationMode(.tail)
                    Spacer(minLength: 4)
                    if !entry.timestamp.isEmpty {
                        Text(entry.timestamp)
                            .summonFont(.caption2)
                            .foregroundStyle(entry.isWorking ? SummonTheme.ok : Color.secondary.opacity(0.75))
                            .lineLimit(1)
                    }
                }
                .padding(.leading, 13)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 9)
            .frame(maxWidth: .infinity, minHeight: 62, alignment: .leading)
            .background {
                ZStack {
                    shape.fill(cardFill)
                    if isConfirm {
                        shape.fill(Color(red: 0.918, green: 0.345, blue: 0.047).opacity(colorScheme == .dark ? 0.11 : 0.045))
                    }
                }
            }
            .overlay {
                shape.strokeBorder(cardBorder, lineWidth: isLifted ? 0.9 : 0.7)
            }
            .shadow(
                color: isLifted ? Color.black.opacity(colorScheme == .dark ? 0.36 : 0.07) : .clear,
                radius: isLifted ? 7 : 0,
                x: 0,
                y: isLifted ? 2.5 : 0
            )
        }
        .contentShape(Rectangle())
    }
}

struct UnreadCrimsonBadge: View {
    @Environment(\.colorScheme) private var colorScheme
    let count: Int
    var accentColor: Color? = nil
    var cutoutColor: Color? = nil
    var large: Bool = false

    private var fillColor: Color {
        if let accentColor { return accentColor }
        return colorScheme == .dark
            ? Color(red: 1.0, green: 0.271, blue: 0.227)
            : Color(red: 0.898, green: 0.208, blue: 0.208)
    }

    var body: some View {
        if count > 0 {
            let height: CGFloat = large ? 22 : 18
            Text(count > 99 ? "99+" : "\(count)")
                .font(.system(size: large ? 11.5 : 10.5, weight: .bold))
                .monospacedDigit()
                .foregroundStyle(.white)
                .padding(.horizontal, large ? 7 : 5)
                .frame(minWidth: height, minHeight: height)
                .background(fillColor, in: Capsule())
                .overlay {
                    if let cutoutColor {
                        Capsule().stroke(cutoutColor, lineWidth: large ? 2.5 : 2)
                    }
                }
                .shadow(color: large ? fillColor.opacity(0.34) : .clear, radius: large ? 5 : 0, x: 0, y: large ? 2 : 0)
        } else {
            let diameter: CGFloat = large ? 12.5 : 8.5
            Circle()
                .fill(fillColor)
                .frame(width: diameter, height: diameter)
                .overlay {
                    if let cutoutColor {
                        Circle().stroke(cutoutColor, lineWidth: large ? 2.5 : 1.5)
                    }
                }
                .shadow(color: large ? fillColor.opacity(0.45) : .clear, radius: large ? 4 : 0, x: 0, y: 0)
        }
    }
}

struct PinnedTileView<Avatar: View>: View {
    @Environment(\.summonI18n) private var i18n
    let entry: HomeEntry
    let avatar: (Color) -> Avatar

    private var pending: SummonPendingPrompt? {
        entry.room.isArchived ? nil : entry.room.pending_prompt
    }
    private var isConfirm: Bool { pending?.isStrongConfirm == true }
    private var isReply: Bool { !isConfirm && pending != nil }
    private var hasUnread: Bool { entry.room.hasUnreadMessages }
    private var unreadCount: Int { entry.room.unreadCount }
    private var isActive: Bool { hasUnread || isConfirm || isReply || entry.isWorking }
    private var hasSticker: Bool { isConfirm || isReply || entry.isWorking }

    private var confirmOrange: Color { Color(red: 0.918, green: 0.345, blue: 0.047) }

    var body: some View {
        let cutout = SummonTheme.background
        VStack(spacing: 5) {
            ZStack {
                avatar(cutout)
                    .overlay(alignment: .topTrailing) {
                        if hasUnread {
                            UnreadCrimsonBadge(count: unreadCount, cutoutColor: cutout, large: true)
                                .offset(x: unreadCount > 0 ? 6 : 3, y: unreadCount > 0 ? -4 : -1)
                        }
                    }
                    .overlay(alignment: .bottom) {
                        if isConfirm {
                            stickerPill(i18n.t("room.pending_confirm"), fill: confirmOrange, cutout: cutout, showDot: false)
                                .offset(y: 5)
                        } else if isReply {
                            stickerPill(i18n.t("room.pending_reply"), fill: Color.orange, cutout: cutout, showDot: false)
                                .offset(y: 5)
                        } else if entry.isWorking {
                            stickerPill(i18n.t("activity.working"), fill: SummonTheme.ok, cutout: cutout, showDot: true)
                                .offset(y: 5)
                        }
                    }
            }
            .padding(.bottom, hasSticker ? 4 : 0)

            Text(entry.title)
                .summonFont(.footnote, weight: isActive ? .semibold : .medium)
                .foregroundStyle(.primary)
                .lineLimit(1)
                .truncationMode(.tail)
                .multilineTextAlignment(.center)

            if isActive {
                Text(entry.pinnedPreview(using: i18n))
                    .font(.system(size: 11))
                    .foregroundStyle((entry.isWorking && !isConfirm && !isReply) ? SummonTheme.ok : Color.secondary)
                    .lineLimit(2)
                    .truncationMode(.tail)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 4)
        .padding(.vertical, 6)
        .contentShape(Rectangle())
    }

    private func stickerPill(_ text: String, fill: Color, cutout: Color, showDot: Bool) -> some View {
        HStack(spacing: 3) {
            if showDot {
                Circle()
                    .fill(Color.white)
                    .frame(width: 5, height: 5)
            }
            Text(text)
                .font(.system(size: 9.5, weight: .bold))
                .foregroundStyle(.white)
                .lineLimit(1)
        }
        .padding(.horizontal, 6)
        .padding(.vertical, 1.5)
        .background(fill, in: Capsule())
        .overlay { Capsule().strokeBorder(cutout, lineWidth: 2) }
        .shadow(color: Color.black.opacity(0.14), radius: 3, x: 0, y: 1.5)
    }
}

struct HiddenConversationsView: View {
    @Environment(\.summonI18n) private var i18n
    let entries: [HomeEntry]
    let onRestore: (String) -> Void

    var body: some View {
        List {
            if entries.isEmpty {
                Text(i18n.t("mobile.home.no_hidden_groups"))
                    .foregroundStyle(.secondary)
            }
            ForEach(entries) { entry in
                HStack(spacing: 12) {
                    RoomAvatar(room: entry.room, size: 38)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(entry.title).summonFont(.body, weight: .medium)
                        Text(entry.preview).summonFont(.caption).foregroundStyle(.secondary).lineLimit(1)
                    }
                    Spacer()
                    Button(i18n.t("mobile.home.unhide")) { onRestore(entry.key) }
                        .buttonStyle(.bordered)
                }
            }
        }
        .navigationTitle(i18n.t("mobile.home.hidden_groups"))
        .navigationBarTitleDisplayMode(.inline)
    }
}
