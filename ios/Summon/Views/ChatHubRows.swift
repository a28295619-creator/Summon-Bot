import SwiftUI

struct HubCardRow: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    let message: SummonMessage
    let card: SummonJSONValue
    let roomID: String
    let onReply: () -> Void
    var onJumpRoom: ((String) -> Void)? = nil
    var onError: ((String) -> Void)? = nil
    var inDigest = false
    @State private var busy = false
    @State private var foldExpanded = false

    private var kind: String { card["kind"].string ?? "relay" }
    private var status: String { card["status"].string ?? "open" }
    private var isActed: Bool { status != "open" }
    private var isUrgent: Bool { card["urgent"].bool == true }
    private var sourceRoom: SummonRoom? {
        guard let id = card["source_room_id"].string, !id.isEmpty, id != roomID else { return nil }
        return store.room(id: id)
    }
    private var hubRoom: SummonRoom? { store.room(id: roomID) }
    private var sourceLabel: String {
        if kind == "reminder" {
            if let leadID = hubRoom?.lead_bot_id, let bot = store.bot(id: leadID) { return bot.name }
            return "Summon"
        }
        return card["source_room_name"].string ?? card["title"].string ?? i18n.t("chat.feed_fallback")
    }
    private var bodyText: String {
        let s = (card["summary"].string ?? message.content).trimmingCharacters(in: .whitespacesAndNewlines)
        return s.isEmpty ? message.previewText(using: i18n) : s
    }
    private var foldedItems: [SummonJSONValue] {
        let list = card["items"].array ?? []
        return list.count > 1 ? list : []
    }
    private var bubbleShape: UnevenRoundedRectangle {
        UnevenRoundedRectangle(topLeadingRadius: 20, bottomLeadingRadius: 6, bottomTrailingRadius: 20, topTrailingRadius: 20)
    }

    private func runAction(_ action: String) {
        guard !busy else { return }
        busy = true
        Task {
            defer { busy = false }
            do {
                _ = try await store.actOnMessageCard(messageID: message.id, action: action)
            } catch {
                onError?(error.localizedDescription)
            }
        }
    }

    @ViewBuilder
    private var avatarView: some View {
        if kind == "reminder", let leadID = hubRoom?.lead_bot_id, let bot = store.bot(id: leadID) {
            MemberAvatar(bot: bot, size: 28)
        } else if let sourceRoom {
            RoomAvatar(room: sourceRoom, size: 28, showOutline: false)
        } else if let botID = card["source_bot_id"].string, let bot = store.bot(id: botID) {
            MemberAvatar(bot: bot, size: 28)
        } else if let hubRoom {
            RoomAvatar(room: hubRoom, size: 28, showOutline: false)
        } else {
            Image(systemName: "bell.circle").foregroundStyle(.secondary).frame(width: 28, height: 28)
        }
    }

    var body: some View {
        if kind == "focus_handoff" {
            let targetID = card["target_room_id"].string
            let targetRoom = targetID.flatMap { store.room(id: $0) }
            let label = targetRoom?.name ?? card["title"].string ?? i18n.t("mobile.hub.focus_topic_fallback")
            let enabled = targetRoom != nil && onJumpRoom != nil
            let pillText = targetRoom == nil
                ? i18n.t("mobile.hub.focus_expanded_deleted", ["name": label])
                : i18n.t("mobile.hub.focus_expanded", ["name": label])
            HStack {
                Spacer(minLength: 0)
                Button {
                    if let id = targetRoom?.id { onJumpRoom?(id) }
                } label: {
                    HStack(spacing: 6) {
                        Circle()
                            .fill(Color.accentColor.opacity(enabled ? 0.85 : 0.35))
                            .frame(width: 6, height: 6)
                        Text(pillText)
                            .summonFont(.caption)
                            .foregroundStyle(enabled ? .secondary : .tertiary)
                            .lineLimit(1)
                        if enabled {
                            Text("›")
                                .summonFont(.caption)
                                .foregroundStyle(.tertiary)
                        }
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 5)
                    .background(SummonTheme.surface.opacity(enabled ? 0.9 : 0.55), in: Capsule())
                    .overlay { Capsule().strokeBorder(SummonTheme.hairline, lineWidth: 0.6) }
                }
                .buttonStyle(.plain)
                .disabled(!enabled)
                Spacer(minLength: 0)
            }
            .padding(.vertical, 4)
        } else {
            HStack(alignment: .top, spacing: 10) {
                avatarView
                VStack(alignment: .leading, spacing: 6) {
                    notificationHeader
                    notificationBubble
                }
                Spacer(minLength: 24)
            }
        }
    }

    @ViewBuilder
    private var notificationHeader: some View {
        HStack(spacing: 6) {
            Text(sourceLabel)
                .summonFont(.caption, weight: .medium)
                .foregroundStyle(.secondary)
                .lineLimit(1)
            if kind == "reminder" {
                Text(i18n.t("chat.reminder_fallback"))
                    .font(.system(size: 10.5, weight: .semibold))
                    .padding(.horizontal, 6).padding(.vertical, 2)
                    .background(Color(red: 0.71, green: 0.49, blue: 0.18).opacity(0.15), in: Capsule())
                    .foregroundStyle(Color(red: 0.71, green: 0.49, blue: 0.18))
            } else if kind == "mandate" {
                Text(i18n.t("mobile.hub.badge_mandate_draft"))
                    .font(.system(size: 10.5, weight: .semibold))
                    .padding(.horizontal, 6).padding(.vertical, 2)
                    .background(Color.accentColor.opacity(0.14), in: Capsule())
                    .foregroundStyle(Color.accentColor)
            } else if isUrgent {
                Text(card["badge"].string ?? i18n.t("mobile.hub.badge_alert"))
                    .font(.system(size: 10.5, weight: .semibold))
                    .padding(.horizontal, 6).padding(.vertical, 2)
                    .background(Color(red: 0.85, green: 0.42, blue: 0.22).opacity(0.16), in: Capsule())
                    .foregroundStyle(Color(red: 0.85, green: 0.42, blue: 0.22))
            }
            let timeText = SummonFormat.time(message.createdAt, i18n: i18n)
            if !timeText.isEmpty {
                Text(timeText)
                    .summonFont(.caption2)
                    .foregroundStyle(.tertiary)
            }
            Spacer(minLength: 4)
            Menu {
                Button(i18n.t("mobile.hub.quote_reply"), systemImage: "arrowshape.turn.up.left") { onReply() }
                if kind == "relay" && !isActed {
                    Button(i18n.t("mobile.hub.less_like_this"), systemImage: "bell.slash") { runAction("less_like_this") }
                }
                if let targetID = sourceRoom?.id {
                    Button(i18n.t("chat.jump_source"), systemImage: "arrow.up.right.square") { onJumpRoom?(targetID) }
                }
            } label: {
                Image(systemName: "ellipsis")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(.tertiary)
                    .frame(width: 24, height: 20)
                    .contentShape(Rectangle())
            }
        }
    }

    @ViewBuilder
    private var notificationBubble: some View {
        VStack(alignment: .leading, spacing: 8) {
            if (kind == "relay" || kind == "mandate"), let cardTitle = card["title"].string, !cardTitle.isEmpty, cardTitle != sourceLabel {
                Text(cardTitle)
                    .summonFont(.subheadline, weight: .semibold)
                    .foregroundStyle(.primary)
            }
            MessageContentView(text: bodyText, isOwn: false).equatable()
            if !foldedItems.isEmpty {
                DisclosureGroup(i18n.t("mobile.hub.folded_recent", ["count": "\(foldedItems.count)"]), isExpanded: $foldExpanded) {
                    VStack(alignment: .leading, spacing: 4) {
                        ForEach(Array(foldedItems.enumerated()), id: \.offset) { _, it in
                            HStack(alignment: .top, spacing: 6) {
                                Text(SummonFormat.time(it["at"].string, i18n: i18n))
                                    .summonFont(.caption2).foregroundStyle(.tertiary)
                                Text(SummonMarkdown.stripMarkdown(it["summary"].string ?? "", singleLine: true))
                                    .summonFont(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                    .padding(.top, 4)
                }
                .summonFont(.caption)
                .tint(.secondary)
            }
            notificationActions
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 11)
        .background(SummonTheme.botBubble, in: bubbleShape)
        .overlay {
            bubbleShape.stroke(isUrgent ? Color(red: 0.85, green: 0.42, blue: 0.22).opacity(0.42) : SummonTheme.bubbleStroke, lineWidth: 0.7)
        }
        .contextMenu {
            Button(i18n.t("mobile.hub.quote_reply"), systemImage: "arrowshape.turn.up.left") { onReply() }
            if kind == "relay" && !isActed {
                Button(i18n.t("mobile.hub.less_like_this"), systemImage: "bell.slash") { runAction("less_like_this") }
            }
            if let targetID = sourceRoom?.id {
                Button(i18n.t("chat.jump_source"), systemImage: "arrow.up.right.square") { onJumpRoom?(targetID) }
            }
        }
    }

    @ViewBuilder
    private var notificationActions: some View {
        if kind == "relay", !isActed, let options = card["policy_options"].array {
            ForEach(Array(options.enumerated()), id: \.offset) { _, option in
                if let action = option["action"].string, let title = option["label"].string {
                    Button(title) { runAction(action) }
                        .buttonStyle(.bordered)
                        .disabled(busy)
                }
            }
        }
        if kind == "relay", let sourceRoom {
            HStack {
                Spacer()
                Button { onJumpRoom?(sourceRoom.id) } label: {
                    Text(i18n.t("mobile.hub.go_to_room", ["name": sourceRoom.name]))
                        .summonFont(.caption, weight: .medium)
                        .foregroundStyle(.secondary)
                }
                .buttonStyle(.plain)
            }
        } else if kind == "reminder" {
            if !isActed {
                HStack(spacing: 8) {
                    Spacer()
                    Button(i18n.t("mobile.hub.snooze_1h")) { runAction("snooze_reminder") }
                        .summonFont(.caption, weight: .medium)
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        .disabled(busy)
                    if !inDigest {
                        Button(i18n.t("mobile.hub.got_it")) { runAction("ack") }
                            .summonFont(.caption, weight: .medium)
                            .buttonStyle(.borderedProminent)
                            .controlSize(.small)
                            .disabled(busy)
                    }
                }
            } else if let label = card["status_label"].string, !label.isEmpty {
                HStack {
                    Spacer()
                    Text(label).summonFont(.caption2).foregroundStyle(.tertiary)
                }
            }
        } else if kind == "mandate" {
            if !isActed {
                HStack(spacing: 8) {
                    Spacer()
                    Button(i18n.t("mobile.protect.mandate.revoke")) { runAction("revoke_mandate") }
                        .summonFont(.caption)
                        .foregroundStyle(.secondary)
                        .disabled(busy)
                    Button(i18n.t("mobile.protect.mandate.pause")) { runAction("pause_mandate") }
                        .summonFont(.caption, weight: .medium)
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        .disabled(busy)
                    Button(i18n.t("mobile.protect.mandate.confirm")) { runAction("confirm_mandate") }
                        .summonFont(.caption, weight: .medium)
                        .buttonStyle(.borderedProminent)
                        .controlSize(.small)
                        .disabled(busy)
                }
            } else if let label = card["status_label"].string, !label.isEmpty {
                HStack {
                    Spacer()
                    Text(label).summonFont(.caption2).foregroundStyle(.tertiary)
                }
            }
        } else if kind == "speed_advice" {
            if !isActed {
                let isViewResets = card["speed_action_kind"].string == "view_resets"
                let offLabel = card["speed_tier"].string == "ultrafast"
                    ? i18n.t("protect.billing.speed.turn_off_ultra")
                    : i18n.t("protect.billing.speed.turn_off")
                HStack(spacing: 8) {
                    Spacer()
                    Button(i18n.t("protect.billing.speed.keep_on")) { runAction("speed_keep_on") }
                        .summonFont(.caption, weight: .medium)
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        .disabled(busy)
                    if isViewResets && !inDigest {
                        Button(i18n.t("mobile.hub.got_it")) { runAction("speed_dismiss") }
                            .summonFont(.caption, weight: .medium)
                            .buttonStyle(.borderedProminent)
                            .controlSize(.small)
                            .disabled(busy)
                    } else if !isViewResets {
                        Button(offLabel) { runAction("speed_turn_off") }
                            .summonFont(.caption, weight: .medium)
                            .buttonStyle(.borderedProminent)
                            .controlSize(.small)
                            .disabled(busy)
                    }
                }
            } else if let label = card["status_label"].string, !label.isEmpty {
                HStack {
                    Spacer()
                    Text(label).summonFont(.caption2).foregroundStyle(.tertiary)
                }
            }
        }
    }
}

struct HubQuestionBubbleRow: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    let sourceRoom: SummonRoom
    let pending: SummonPendingPrompt
    var onJumpRoom: ((String) -> Void)? = nil
    var onError: ((String) -> Void)? = nil
    @State private var replying = false
    @State private var replyText = ""
    @State private var busy = false
    @State private var feedbackText: String? = nil

    private var senderBot: SummonBot? {
        let id = pending.sender_id ?? sourceRoom.lead_bot_id ?? ""
        return store.bot(id: id)
    }
    private var senderName: String {
        pending.sender_name ?? senderBot?.name ?? sourceRoom.name
    }
    private var bubbleShape: UnevenRoundedRectangle {
        UnevenRoundedRectangle(topLeadingRadius: 20, bottomLeadingRadius: 6, bottomTrailingRadius: 20, topTrailingRadius: 20)
    }

    private func sendReply() {
        let clean = replyText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !busy, !clean.isEmpty else { return }
        busy = true
        Task {
            defer { busy = false }
            do {
                try await store.sendCrossRoomReply(
                    roomID: sourceRoom.id,
                    text: clean,
                    replyTo: pending.kind == "reply" ? pending.message_id : nil,
                    taskID: pending.task_id,
                    senderID: pending.sender_id
                )
                replyText = ""
                replying = false
                feedbackText = i18n.t("mobile.hub.replied_to_room", ["name": sourceRoom.name])
            } catch {
                onError?(error.localizedDescription)
            }
        }
    }

    private func dismissWaiting() {
        guard !busy else { return }
        busy = true
        Task {
            defer { busy = false }
            do {
                try await store.dismissAwaitingReply(
                    sourceRoom.id,
                    taskID: pending.task_id,
                    messageID: pending.kind == "reply" ? pending.message_id : nil
                )
                feedbackText = i18n.t("mobile.hub.dismissed_wait_in_room", ["name": sourceRoom.name])
            } catch {
                onError?(error.localizedDescription)
            }
        }
    }

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            if let senderBot {
                MemberAvatar(bot: senderBot, size: 28)
            } else {
                RoomAvatar(room: sourceRoom, size: 28, showOutline: false)
            }
            VStack(alignment: .leading, spacing: 6) {
                questionHeader
                questionBubble
            }
            Spacer(minLength: 24)
        }
    }

    @ViewBuilder
    private var questionHeader: some View {
        HStack(spacing: 6) {
            Text(senderName)
                .summonFont(.caption, weight: .medium)
                .foregroundStyle(.secondary)
                .lineLimit(1)
            Button { onJumpRoom?(sourceRoom.id) } label: {
                Text(i18n.t("mobile.hub.from_room", ["name": sourceRoom.name]))
                    .summonFont(.caption2)
                    .foregroundStyle(.tertiary)
            }
            .buttonStyle(.plain)
            let timeText = SummonFormat.time(pending.created_at, i18n: i18n)
            if !timeText.isEmpty {
                Text(timeText).summonFont(.caption2).foregroundStyle(.tertiary)
            }
        }
    }

    @ViewBuilder
    private var questionBubble: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let feedbackText {
                Label(feedbackText, systemImage: "checkmark.circle.fill")
                    .summonFont(.footnote, weight: .medium)
                    .foregroundStyle(SummonTheme.ok)
            } else if let prompt = pending.prompt, let questions = prompt["questions"].array, !questions.isEmpty {
                let virtualMsg = SummonMessage(
                    id: pending.message_id,
                    roomId: sourceRoom.id,
                    senderId: pending.sender_id ?? sourceRoom.lead_bot_id ?? "system",
                    content: pending.content ?? pending.preview ?? "",
                    createdAt: pending.created_at,
                    prompt: prompt
                )
                if let labels = prompt.reinviteLabels(i18n) {
                    Text(verbatim: labels.body).summonFont(.body)
                } else if let ctx = pending.content, !ctx.isEmpty, ctx != prompt["title"].string {
                    MessageContentView(text: ctx, isOwn: false).equatable()
                }
                MessagePromptCardView(message: virtualMsg, roomID: sourceRoom.id, prompt: prompt)
            } else {
                let text = (pending.content ?? pending.preview ?? pending.title ?? i18n.t("mobile.hub.awaiting_your_reply"))
                MessageContentView(text: text, isOwn: false).equatable()
                if replying {
                    HStack(spacing: 8) {
                        TextField(i18n.t("mobile.hub.reply_to_room_placeholder", ["name": sourceRoom.name]), text: $replyText)
                            .textFieldStyle(.roundedBorder)
                            .summonFont(.footnote)
                            .onSubmit { sendReply() }
                        Button(i18n.t("mobile.hub.send_short")) { sendReply() }
                            .buttonStyle(.borderedProminent)
                            .controlSize(.small)
                            .disabled(busy || replyText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                } else {
                    HStack(spacing: 8) {
                        Spacer()
                        Button(i18n.t("mobile.hub.no_need_wait")) { dismissWaiting() }
                            .summonFont(.caption, weight: .medium)
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                            .disabled(busy)
                        Button(i18n.t("mobile.hub.reply_to_source")) { replying = true }
                            .summonFont(.caption, weight: .medium)
                            .buttonStyle(.borderedProminent)
                            .controlSize(.small)
                            .disabled(busy)
                    }
                }
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 11)
        .background(feedbackText != nil ? SummonTheme.ok.opacity(0.08) : SummonTheme.botBubble, in: bubbleShape)
        .overlay {
            bubbleShape.stroke(feedbackText != nil ? SummonTheme.ok.opacity(0.28) : SummonTheme.bubbleStroke, lineWidth: 0.7)
        }
    }
}

struct HubIdeaBubbleRow: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    let idea: SummonJSONValue
    var onJumpRoom: ((String) -> Void)? = nil
    var onError: ((String) -> Void)? = nil
    @State private var busy = false
    @State private var feedbackText: String? = nil

    private var ideaID: String { idea["id"].stringValue }
    private var senderBot: SummonBot? {
        if let id = idea["source_bot_id"].string, let bot = store.bot(id: id) { return bot }
        return store.bots.first { $0.id == "bot-lead-room-default-bot-maintenance" || $0.role_id == "group-lead" || $0.role_id == "eggbot" }
    }
    private var senderName: String { idea["source_bot_name"].string ?? senderBot?.name ?? "Summon" }
    private var sourceRoomID: String? {
        guard let id = idea["room_id"].string, !id.isEmpty, store.room(id: id) != nil else { return nil }
        return id
    }
    private var sourceRoomName: String? {
        idea["source_room_name"].string ?? sourceRoomID.flatMap { store.room(id: $0)?.name }
    }
    private var bubbleShape: UnevenRoundedRectangle {
        UnevenRoundedRectangle(topLeadingRadius: 20, bottomLeadingRadius: 6, bottomTrailingRadius: 20, topTrailingRadius: 20)
    }

    private func runAction(_ action: String) {
        guard !busy, !ideaID.isEmpty else { return }
        busy = true
        Task {
            defer { busy = false }
            do {
                _ = try await store.actOnFieldIdea(id: ideaID, action: action)
                feedbackText = action == "adopt"
                    ? i18n.t("mobile.hub.idea_adopted")
                    : action == "snooze"
                        ? i18n.t("mobile.hub.idea_snoozed")
                        : i18n.t("mobile.hub.idea_dismissed")
            } catch {
                onError?(error.localizedDescription)
            }
        }
    }

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            if let senderBot {
                MemberAvatar(bot: senderBot, size: 28)
            } else {
                Image(systemName: "lightbulb.circle").foregroundStyle(SummonTheme.ok).frame(width: 28, height: 28)
            }
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 6) {
                    Text(senderName)
                        .summonFont(.caption, weight: .medium)
                        .foregroundStyle(.secondary)
                    Text(i18n.t("chat.idea_fallback"))
                        .font(.system(size: 10.5, weight: .semibold))
                        .padding(.horizontal, 6).padding(.vertical, 2)
                        .background(SummonTheme.ok.opacity(0.14), in: Capsule())
                        .foregroundStyle(SummonTheme.ok)
                    if let sourceRoomName {
                        if let sourceRoomID {
                            Button { onJumpRoom?(sourceRoomID) } label: {
                                Text(i18n.t("mobile.hub.related_room_link", ["name": sourceRoomName]))
                                    .summonFont(.caption2).foregroundStyle(.tertiary)
                            }
                            .buttonStyle(.plain)
                        } else {
                            Text(i18n.t("mobile.hub.related_room", ["name": sourceRoomName])).summonFont(.caption2).foregroundStyle(.tertiary)
                        }
                    }
                }

                VStack(alignment: .leading, spacing: 8) {
                    if let feedbackText {
                        Label(feedbackText, systemImage: "checkmark.circle.fill")
                            .summonFont(.footnote, weight: .medium)
                            .foregroundStyle(SummonTheme.ok)
                    } else {
                        if let title = idea["title"].string, !title.isEmpty {
                            Text(title).summonFont(.subheadline, weight: .semibold).foregroundStyle(.primary)
                        }
                        if let summary = idea["summary"].string, !summary.isEmpty {
                            MessageContentView(text: summary, isOwn: false).equatable()
                        }
                        if let actionHint = idea["suggested_action"].string, !actionHint.isEmpty {
                            Text(i18n.t("mobile.hub.idea_hint", ["hint": actionHint])).summonFont(.caption).foregroundStyle(.secondary)
                        }
                        HStack(spacing: 8) {
                            Spacer()
                            Button(i18n.t("mobile.hub.no_thanks")) { runAction("dismiss") }
                                .summonFont(.caption).foregroundStyle(.secondary)
                                .disabled(busy)
                            Button(i18n.t("mobile.hub.later")) { runAction("snooze") }
                                .summonFont(.caption, weight: .medium)
                                .buttonStyle(.bordered).controlSize(.small)
                                .disabled(busy)
                            Button(i18n.t("mobile.hub.adopt")) { runAction("adopt") }
                                .summonFont(.caption, weight: .medium)
                                .buttonStyle(.borderedProminent).controlSize(.small)
                                .disabled(busy)
                        }
                    }
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 11)
                .background(SummonTheme.botBubble, in: bubbleShape)
                .overlay {
                    bubbleShape.stroke(SummonTheme.bubbleStroke, lineWidth: 0.7)
                }
            }
            Spacer(minLength: 24)
        }
    }
}
