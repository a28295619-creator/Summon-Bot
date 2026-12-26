import SwiftUI

struct WorkSpeed: Equatable {
    enum State: String {
        case configured, sent, confirmed, downgraded

        var label: String {
            switch self {
            case .configured: "已设 Fast"
            case .sent: "已请求 Fast"
            case .confirmed: "加速中"
            case .downgraded: "已降档"
            }
        }
    }

    let scope: String
    let state: State

    init?(scope: String?, state: String?) {
        guard let scope, scope == "chat" || scope == "task" else { return nil }
        guard let state, let value = State(rawValue: state) else { return nil }
        self.scope = scope
        self.state = value
    }

    static func execution(_ row: SummonJSONValue?, fallback: WorkSpeed? = nil) -> WorkSpeed? {
        guard let row else { return nil }
        if row["speed_scope"] == .null && row["speed_state"] == .null { return fallback }
        return WorkSpeed(scope: row["speed_scope"].string, state: row["speed_state"].string)
    }

    var scopeLabel: String { scope == "chat" ? "聊天" : "工作" }
    var label: String { "\(scopeLabel)·\(state.label)" }
    var badge: Text {
        let symbol = state == .downgraded ? "bolt.slash" : (state == .confirmed ? "bolt.fill" : "bolt")
        return Text("\(Image(systemName: symbol))\(label)")
            .foregroundColor(state == .confirmed ? SummonTheme.ok : .secondary)
    }
}

struct ActiveBotItem: Identifiable, Equatable {
    let id: String
    let bot: SummonBot?
    let name: String
    let status: String
    let ref: SummonReference?
    var speed: WorkSpeed? = nil
    var executionSpeed: WorkSpeed? = nil
    var startedAtMs: Double? = nil
    var waiting = false
    var rowID: String { ref.map { "\($0.kind):\($0.id)" } ?? "bot:\(id):\(speed?.scope ?? "")" }
}

private struct ActivityRotationKey: Equatable {
    struct Turn: Equatable {
        let memberID: String
        let ref: SummonReference?
        let startedAtMs: Double?
        let speedScope: String?
    }
    let roomID: String
    let turns: [Turn]
    let includesSummary: Bool
}

struct WorkStatusText: View {
    let name: String
    let detail: String
    let speed: WorkSpeed?
    var compact = false

    var body: some View {
        if let speed {
            Group {
                if compact {
                    HStack(spacing: 6) {
                        speed.badge
                            .summonFont(.caption2, weight: .medium)
                            .fixedSize(horizontal: false, vertical: true)
                            .layoutPriority(1)
                        Text("\(name) · \(detail)")
                            .lineLimit(1)
                            .truncationMode(.tail)
                    }
                } else {
                    Text("\(name) · \(speed.badge) · \(detail)")
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(name)，\(speed.scopeLabel)，\(speed.state.label)，\(detail)")
        } else {
            Text("\(name) · \(detail)")
        }
    }
}

extension ChatView {
    var workingBotIDs: Set<String>? {
        room?.isArchived == true ? [] : store.workingBotIDsForRoom(roomID)
    }

    func workMotion(for botID: String) -> String? {
        store.botMotion(for: botID, in: roomID)
    }

    private var nextTickerItem: ActiveBotItem? {
        guard chatData.roomTasks.isEmpty, roomWorkState == nil, workingBotIDs != nil else { return nil }
        let items = chatData.activeBotItems
        return items.isEmpty ? nil : items[activityTickerIndex % items.count]
    }

    var completingTickerItem: ActiveBotItem? {
        guard !reduceMotion, chatData.roomTasks.isEmpty, roomWorkState == nil, let workingBotIDs, let item = lastWorkingTickerItem,
              !workingBotIDs.contains(item.id), let bot = item.bot,
              PaperLibrary.completionDuration(for: bot.resolvedAvatar.shape) != nil else { return nil }
        return item
    }

    var nextWorkingTickerItem: ActiveBotItem? {
        guard let item = nextTickerItem, workingBotIDs?.contains(item.id) == true else { return nil }
        return item
    }

    @ViewBuilder
    var workActivityHeader: some View {
        let items = chatData.activeBotItems
        let speeds = items.filter { $0.speed != nil }
        let summary = roomWorkState?.summary
        // The aggregate summary has no execution identity. Give it its own turn.
        let includeSummary = summary?.isVisible == true && (speeds.isEmpty || !chatData.roomTasks.isEmpty
            || summary?.isLive != true || speeds.count < items.count || speeds.contains { $0.startedAtMs == nil })
        let count = speeds.count + (includeSummary ? 1 : 0)
        let rotation = ActivityRotationKey(roomID: roomID, turns: items.map {
            .init(memberID: $0.id, ref: $0.ref, startedAtMs: $0.startedAtMs, speedScope: $0.speed?.scope)
        }, includesSummary: includeSummary)
        if count > 0 {
            let index = activityTickerIndex % count
            let item = index < speeds.count ? speeds[index] : nil
            workStatusBand(item == nil ? summary : nil, item: item)
                .task(id: rotation) {
                    await rotateActivity(count: count)
                }
        } else if let current = completingTickerItem ?? nextTickerItem {
            let safeIndex = items.isEmpty ? 0 : (activityTickerIndex % items.count)
            HStack(spacing: 8) {
                Button {
                    withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.2)) {
                        executionsExpanded.toggle()
                    }
                } label: {
                    HStack(spacing: 8) {
                        BotWorkingIndicator(
                            bot: current.bot,
                            name: current.name,
                            status: completingTickerItem == nil ? current.status : "",
                            motion: workMotion(for: current.id)
                        )
                        .id(current.rowID)
                        .transition(.asymmetric(
                            insertion: .move(edge: .bottom).combined(with: .opacity),
                            removal: .move(edge: .top).combined(with: .opacity)
                        ))
                        if completingTickerItem == nil && items.count > 1 {
                            Text("\(safeIndex + 1)/\(items.count)")
                                .summonFont(.caption2, weight: .medium)
                                .foregroundStyle(.secondary)
                                .monospacedDigit()
                        }
                        Image(systemName: executionsExpanded ? "chevron.up" : "chevron.down")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(.secondary)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 14)
            .animation(reduceMotion ? nil : .easeInOut(duration: 0.3), value: safeIndex)
            .task(id: rotation) {
                await rotateActivity(count: items.count)
            }
            .transition(.opacity.combined(with: .offset(y: reduceMotion ? 0 : 6)))
        }
    }

    private func rotateActivity(count: Int) async {
        if activityTickerIndex >= count { activityTickerIndex = 0 }
        guard count > 1 else { return }
        while !Task.isCancelled {
            do { try await Task.sleep(for: .milliseconds(3200)) } catch { return }
            guard !Task.isCancelled else { return }
            withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.3)) {
                activityTickerIndex = (activityTickerIndex + 1) % count
            }
        }
    }

    @ViewBuilder
    private func workStatusBand(_ summary: SummonRoomWorkSummary?, item: ActiveBotItem?) -> some View {
        let isWarn = item?.waiting == true || summary?.isWarn == true
        let isLive = item.map { !$0.waiting } ?? (summary?.isLive == true)
        let railPct: Double? = summary?.rail_pct.map { max(4, min(100, $0)) / 100.0 }
        Button {
            withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.2)) {
                executionsExpanded.toggle()
            }
        } label: {
            VStack(alignment: .leading, spacing: 5) {
                HStack(spacing: 6) {
                    WorkStatusDot(isWarn: isWarn, isLive: isLive, reduceMotion: reduceMotion)
                    if let item {
                        WorkStatusText(name: item.name, detail: item.status, speed: item.speed, compact: true)
                            .summonFont(.caption, weight: .medium)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    } else {
                        Text(summary?.title ?? "")
                            .summonFont(.caption, weight: .semibold)
                            .foregroundStyle(.primary)
                            .lineLimit(1)
                    }
                    if let progress = summary?.progress, !progress.isEmpty {
                        Text(progress)
                            .summonFont(.caption2, weight: .medium)
                            .foregroundStyle(.secondary)
                            .monospacedDigit()
                    }
                    if let detail = summary?.detail, !detail.isEmpty {
                        Text("·")
                            .summonFont(.caption)
                            .foregroundStyle(.tertiary)
                        Text(detail)
                            .summonFont(.caption)
                            .foregroundStyle(isWarn ? SummonTheme.warn : .secondary)
                            .lineLimit(1)
                    }
                    Spacer(minLength: 4)
                    if isLive, let startedAt = item?.startedAtMs ?? summary?.started_at, startedAt > 0 {
                        WorkElapsedClockText(startedAtMs: startedAt)
                            .fixedSize()
                            .layoutPriority(2)
                    }
                    Image(systemName: executionsExpanded ? "chevron.up" : "chevron.down")
                        .font(.system(size: 10, weight: .semibold))
                        .foregroundStyle(.secondary)
                        .fixedSize()
                }
                if let railPct {
                    GeometryReader { geo in
                        ZStack(alignment: .leading) {
                            Capsule().fill(SummonTheme.bubbleStroke)
                            Capsule()
                                .fill(isWarn ? SummonTheme.warn : SummonTheme.ok)
                                .frame(width: max(8, geo.size.width * railPct))
                        }
                    }
                    .frame(height: 2)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(SummonTheme.surface, in: RoundedRectangle(cornerRadius: 14))
        .overlay {
            RoundedRectangle(cornerRadius: 14).stroke(isWarn ? SummonTheme.warn.opacity(0.4) : SummonTheme.bubbleStroke, lineWidth: 0.7)
        }
        .padding(.horizontal, 14)
        .transition(.opacity.combined(with: .offset(y: reduceMotion ? 0 : 6)))
    }
}

struct WorkStatusDot: View {
    let isWarn: Bool
    let isLive: Bool
    let reduceMotion: Bool
    @State private var pulse = false

    var body: some View {
        let color = isWarn ? SummonTheme.warn : SummonTheme.ok
        ZStack {
            if isLive && !reduceMotion {
                Circle()
                    .fill(color.opacity(pulse ? 0.0 : 0.35))
                    .frame(width: pulse ? 13 : 7, height: pulse ? 13 : 7)
                    .animation(.easeOut(duration: 1.4).repeatForever(autoreverses: false), value: pulse)
            }
            Circle()
                .fill(color)
                .frame(width: 7, height: 7)
        }
        .frame(width: 10, height: 10)
        .onAppear {
            if isLive && !reduceMotion { pulse = true }
        }
        .onChange(of: isLive) { _, live in
            pulse = live && !reduceMotion
        }
    }
}

struct WorkElapsedClockText: View {
    let startedAtMs: Double

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let sec = max(0, Int((context.date.timeIntervalSince1970 * 1000 - startedAtMs) / 1000))
            let text: String = sec >= 3600
                ? String(format: "%d:%02d:%02d", sec / 3600, (sec % 3600) / 60, sec % 60)
                : String(format: "%d:%02d", sec / 60, sec % 60)
            Text(text)
                .summonFont(.caption2, weight: .medium)
                .foregroundStyle(.secondary)
                .monospacedDigit()
        }
    }
}
