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
    let isSystem: Bool
    let isFocus: Bool
    let isShelved: Bool
    let isArchived: Bool
    let isWorking: Bool

    var id: String { key }
    var roomID: String { room.id }
}

@MainActor
struct ConversationRows {
    let store: SummonStore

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
                        Text(pending.isStrongConfirm ? "待确认" : "等你回复")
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

    func entryRowLabel(_ entry: HomeEntry) -> some View {
        HStack(spacing: 15) {
            entryAvatar(entry, size: 52)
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
                        Text(pending.isStrongConfirm ? "待确认" : "等你回复")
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
                Text(entry.preview)
                    .summonFont(.subheadline)
                    .foregroundStyle(entry.isWorking ? Color.orange : Color.secondary)
                    .lineLimit(1)
                    .truncationMode(.tail)
            }
        }
        .contentShape(Rectangle())
    }

    @ViewBuilder
    func entryAvatar(_ entry: HomeEntry, size: CGFloat, bots: [SummonBot]? = nil, background: Color = SummonTheme.background) -> some View {
        let sameNode = entry.nodeID.isEmpty || entry.nodeID == store.activeNodeID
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
                ProgressView("正在打开工作空间…").padding(.top, 18)
            }
            if let notice = store.protocolNotice {
                SummonProtocolNotice(notice: notice, needsUpdate: store.needsClientUpdate)
            }
            if let error = store.errorMessage {
                HStack(alignment: .top) {
                    InlineError(message: error)
                    Button("重连") { Task { await store.refresh() } }.buttonStyle(.glass)
                }
            } else if !store.isConnected && !store.bots.isEmpty {
                Label("已显示本机记录，正在连接…", systemImage: "wifi.slash")
                    .summonFont(.footnote).foregroundStyle(.secondary)
            }
        }
    }
}

struct FocusNoteCardView: View {
    @Environment(\.colorScheme) private var colorScheme
    let entry: HomeEntry

    private var pending: SummonPendingPrompt? {
        entry.room.isArchived ? nil : entry.room.pending_prompt
    }
    private var isConfirm: Bool { pending?.isStrongConfirm == true }
    private var hasPending: Bool { pending != nil }
    private var hasUnread: Bool { entry.room.attention?.has_unread == true }
    private var isLifted: Bool { entry.isWorking || hasPending || hasUnread }

    private var dotColor: Color {
        if isConfirm { return Color(red: 0.918, green: 0.345, blue: 0.047) }
        if hasPending { return Color.orange }
        if entry.isWorking { return SummonTheme.ok }
        if hasUnread { return Color.primary }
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
                        Text(pending.isStrongConfirm ? "待确认" : "等你回复")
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
                        Circle()
                            .fill(isConfirm ? Color(red: 0.918, green: 0.345, blue: 0.047) : Color.primary)
                            .frame(width: 7, height: 7)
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

struct HiddenConversationsView: View {
    let entries: [HomeEntry]
    let onRestore: (String) -> Void

    var body: some View {
        List {
            if entries.isEmpty {
                Text("没有已隐藏的群聊")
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
                    Button("取消隐藏") { onRestore(entry.key) }
                        .buttonStyle(.bordered)
                }
            }
        }
        .navigationTitle("已隐藏群聊")
        .navigationBarTitleDisplayMode(.inline)
    }
}
