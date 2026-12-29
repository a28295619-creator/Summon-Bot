import SwiftUI

struct ChatPromptDock: View {
    @Environment(\.summonI18n) private var i18n
    let chatData: ChatConversationData
    @Binding var collapsedPromptDockKeys: Set<String>

    var body: some View {
        let prompts = chatData.unansweredStructuredPrompts
        if let msg = prompts.first, let prompt = msg.prompt {
            let kind = prompt["kind"].string ?? "question"
            let dockKey = msg.id
            let collapsed = collapsedPromptDockKeys.contains(dockKey)
            let badgeText = kind == "secret"
                ? i18n.t("protect.auth.secret.badge")
                : kind == "permission"
                    ? i18n.t("protect.auth.grant.badge_permission")
                    : kind == "confirm"
                        ? i18n.t("protect.auth.grant.badge_pending")
                        : i18n.t("prompt.pending_choice")
            let firstQuestionLabel: String? = prompt["questions"].array?.first.flatMap { $0["label"].string }
            let titleText = prompt.reinviteLabels(i18n)?.title ?? prompt["title"].string ?? firstQuestionLabel ?? badgeText
            let extra = prompts.count + (chatData.unansweredOpenReply != nil ? 1 : 0) - 1
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 8) {
                    Circle().fill(Color.orange).frame(width: 8, height: 8)
                    Text(badgeText)
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 6).padding(.vertical, 2)
                        .background(Color.orange, in: Capsule())
                    Text(titleText)
                        .summonFont(.footnote, weight: .semibold)
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                    if extra > 0 {
                        Text("+\(extra)")
                            .font(.caption2.weight(.bold))
                            .foregroundStyle(.orange)
                    }
                    Spacer(minLength: 4)
                    Button(collapsed ? i18n.t("common.expand") : i18n.t("common.collapse")) {
                        if collapsed { collapsedPromptDockKeys.remove(dockKey) }
                        else { collapsedPromptDockKeys.insert(dockKey) }
                    }
                    .summonFont(.caption, weight: .semibold)
                    .foregroundStyle(Color.orange)
                    .buttonStyle(.plain)
                }
                if !collapsed {
                    ScrollView {
                        MessagePromptCardView(message: msg, roomID: chatData.roomID, prompt: prompt).id(msg.id)
                    }
                    .frame(maxHeight: 240)
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 9)
            .background(Color.orange.opacity(0.12), in: RoundedRectangle(cornerRadius: 15))
            .overlay { RoundedRectangle(cornerRadius: 15).stroke(Color.orange.opacity(0.45), lineWidth: 1.2) }
            .padding(.horizontal, 14)
        }
    }
}

struct ChatSuspendedRuns: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    let roomID: String
    @Binding var showModels: Bool
    @Binding var localError: String?

    var body: some View {
        let roomSuspended = store.suspendedRunsForRoom(roomID)
        if !roomSuspended.isEmpty {
            let latestByBot: [SummonJSONValue] = {
                var seen: [String: SummonJSONValue] = [:]
                var order: [String] = []
                for run in roomSuspended {
                    let key = run["bot_id"].stringValue
                    if seen[key] == nil { order.append(key) }
                    seen[key] = run
                }
                return order.compactMap { seen[$0] }
            }()
            VStack(alignment: .leading, spacing: 6) {
                ForEach(latestByBot.indices, id: \.self) { index in
                    let run = latestByBot[index]
                    let botName = store.name(for: run["bot_id"].stringValue)
                    let errCode = run["error"]["code"].stringValue
                    let isAuth = errCode == "auth_expired"
                    let isQuota = errCode == "quota_exhausted"
                    let isModelConfig = errCode == "connection_unconfigured" || errCode == "connection_forbidden" || errCode == "model_binding_changed"
                    let summary: String = switch errCode {
                    case "auth_expired": i18n.t("mobile.failure.auth_expired")
                    case "quota_exhausted": i18n.t("mobile.failure.quota_exhausted")
                    case "connection_unconfigured", "connection_forbidden", "model_binding_changed": i18n.t("mobile.failure.config_unavailable")
                    case "context_limit": i18n.t("mobile.failure.context_limit")
                    case "room_summary_incomplete", "session_summary_incomplete": i18n.t("mobile.failure.summary_incomplete")
                    case "model_transport_interrupted": i18n.t("mobile.failure.transport_interrupted")
                    case "provider_request_rejected": i18n.t("mobile.failure.provider_rejected")
                    case "model_response_incomplete": i18n.t("mobile.failure.response_incomplete")
                    default: i18n.t("mobile.failure.default")
                    }
                    HStack(spacing: 8) {
                        Text("\(botName) · \(summary)").summonFont(.caption).foregroundStyle(SummonTheme.warn)
                        Spacer()
                        if isAuth {
                            Button(i18n.t("mobile.failure.relogin")) { showModels = true }.summonFont(.caption, weight: .medium).foregroundStyle(SummonTheme.warn)
                        } else if isQuota || isModelConfig {
                            Button(i18n.t("mobile.failure.switch_model")) { showModels = true }.summonFont(.caption, weight: .medium).foregroundStyle(SummonTheme.warn)
                        } else if let convID = run["conversation_id"].string {
                            Button(i18n.t("common.retry")) {
                                Task {
                                    do { try await store.retrySuspendedRun(conversationID: convID, runID: run["run_id"].string); localError = nil }
                                    catch { localError = error.localizedDescription }
                                }
                            }.summonFont(.caption, weight: .medium).foregroundStyle(SummonTheme.warn)
                        }
                        Button(i18n.t("mobile.failure.ignore")) {
                            Task {
                                do { try await store.dismissSuspendedRun(roomID: roomID, botID: run["bot_id"].string, runID: run["run_id"].string); localError = nil }
                                catch { localError = error.localizedDescription }
                            }
                        }.summonFont(.caption, weight: .medium).foregroundStyle(.secondary)
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 7)
                    .background(SummonTheme.warn.opacity(0.1), in: RoundedRectangle(cornerRadius: 12))
                }
            }
            .padding(.horizontal, 14)
        }
    }
}

struct ChatExecutionInputs: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.summonI18n) private var i18n
    let chatData: ChatConversationData
    @Binding var localError: String?

    var body: some View {
        let inputs = chatData.pendingInputExecutions
        if !inputs.isEmpty {
            let pendingBody = VStack(alignment: .leading, spacing: 8) {
                ForEach(inputs, id: \.executionPromptIdentity) { pendingExec in
                    let pendingRequests = pendingExec["pending_requests"].array ?? []
                    if !pendingRequests.isEmpty {
                        ForEach(pendingRequests, id: \.pendingRequestID) { request in
                            ExecutionPendingPromptCard(exec: pendingExec, request: request) { localError = $0 }
                                .padding(.horizontal, 14)
                                .transition(.opacity.combined(with: .offset(y: reduceMotion ? 0 : 6)))
                        }
                    } else {
                        let targetIdentity = pendingExec.executionPromptIdentity
                        Button {
                            Task {
                                await chatData.store.refresh()
                                if let err = chatData.store.errorMessage, !err.isEmpty {
                                    localError = i18n.t("mobile.prompt.refresh_failed", ["detail": err])
                                } else {
                                    let latest = chatData.pendingInputExecutions.first { $0.executionPromptIdentity == targetIdentity }
                                    if latest == nil {
                                        localError = nil
                                    } else if (latest?["pending_requests"].array ?? []).isEmpty {
                                        localError = i18n.t("mobile.prompt.refresh_empty")
                                    } else {
                                        localError = nil
                                    }
                                }
                            }
                        } label: {
                            HStack(spacing: 10) {
                                Image(systemName: "arrow.clockwise.circle.fill")
                                    .foregroundStyle(SummonTheme.warn)
                                Text(i18n.t("mobile.prompt.syncing_banner"))
                                    .summonFont(.caption, weight: .medium)
                                    .foregroundStyle(.primary)
                                Spacer()
                                Text(i18n.t("common.refresh"))
                                    .summonFont(.caption, weight: .semibold)
                                    .foregroundStyle(SummonTheme.warn)
                            }
                            .padding(.horizontal, 14)
                            .padding(.vertical, 9)
                            .glassEffect(.regular, in: .rect(cornerRadius: 16))
                        }
                        .buttonStyle(.plain)
                        .padding(.horizontal, 14)
                        .transition(.opacity.combined(with: .offset(y: reduceMotion ? 0 : 6)))
                    }
                }
            }

            ViewThatFits(in: .vertical) {
                pendingBody
                ScrollView {
                    pendingBody
                }
                .frame(height: 240)
                .scrollBounceBehavior(.basedOnSize)
            }
            .frame(maxHeight: 240)
        }
    }
}

private extension SummonJSONValue {
    var executionPromptIdentity: [String] {
        [self["execution_ref"]["kind"].stringValue, self["execution_ref"]["id"].stringValue, String(self["control_version"].int ?? 0)]
    }
    var pendingRequestID: String { self["request_id"].string ?? self["id"].stringValue }
}

private struct ExecutionPendingPromptCard: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    let exec: SummonJSONValue
    let request: SummonJSONValue
    let onError: (String) -> Void

    @State private var selectedChoice = ""
    @State private var freeText = ""
    @State private var busy = false

    private var isApproval: Bool { request["kind"].string == "approval" }
    private var choices: [SummonJSONValue] { request["choices"].array ?? [] }
    private var currentValue: String { choices.isEmpty ? freeText.trimmingCharacters(in: .whitespacesAndNewlines) : selectedChoice }

    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            HStack(spacing: 8) {
                Text(isApproval ? i18n.t("protect.auth.exec.badge") : i18n.t("mobile.prompt.exec_question_badge"))
                    .summonFont(.caption2, weight: .semibold)
                    .foregroundStyle(isApproval ? SummonTheme.warn : .secondary)
                    .padding(.horizontal, 8).padding(.vertical, 3)
                    .background((isApproval ? SummonTheme.warn : Color.secondary).opacity(0.14), in: Capsule())
                let actorID = exec["execution_actor"]["id"].string ?? exec["bot_id"].string ?? ""
                Text(store.name(for: actorID) + (exec["engine"].string.map { " · \($0)" } ?? ""))
                    .summonFont(.caption, weight: .semibold).lineLimit(1)
            }
            if let q = request.approvalText(i18n) ?? request["question"].string, !q.isEmpty {
                Text(q).summonFont(.footnote).fixedSize(horizontal: false, vertical: true)
            }
            if !choices.isEmpty {
                HStack(spacing: 8) {
                    ForEach(Array(choices.enumerated()), id: \.offset) { _, choice in
                        let cid = choice["id"].stringValue
                        let label: String = {
                            if isApproval {
                                if cid == "accept" { return i18n.t("protect.auth.exec.confirm") }
                                if ["deny", "decline"].contains(cid) { return i18n.t("protect.auth.exec.decline") }
                                if cid == "cancel" { return i18n.t("protect.auth.exec.cancel") }
                            }
                            return choice["label"].string ?? cid
                        }()
                        let selected = selectedChoice == cid
                        let accent: Color = cid == "accept" ? SummonTheme.ok : ["deny", "decline", "cancel"].contains(cid) ? .red : .primary
                        Button {
                            selectedChoice = cid
                            Task { await submitValue(cid) }
                        } label: {
                            Text(busy && selected ? "\(label) · \(i18n.t(isApproval ? "mobile.protect.exec.busy" : "common.submitting"))" : label)
                                .summonFont(.footnote, weight: selected ? .semibold : .regular)
                                .padding(.horizontal, 12).padding(.vertical, 7)
                                .background(selected ? accent.opacity(0.14) : Color.clear, in: Capsule())
                                .overlay { Capsule().stroke(selected ? accent : SummonTheme.bubbleStroke, lineWidth: selected ? 1.2 : 0.7) }
                        }
                        .buttonStyle(.plain)
                        .disabled(busy || !store.protocolReady)
                    }
                }
            } else {
                TextField(i18n.t(isApproval ? "mobile.protect.exec.placeholder_text" : "mobile.prompt.placeholder_text"), text: $freeText)
                    .summonFont(.footnote)
                    .padding(.horizontal, 10).padding(.vertical, 8)
                    .background(SummonTheme.background, in: RoundedRectangle(cornerRadius: 10))
                    .overlay { RoundedRectangle(cornerRadius: 10).stroke(SummonTheme.bubbleStroke, lineWidth: 0.8) }
                    .submitLabel(.send)
                    .onSubmit { if !currentValue.isEmpty { Task { await submit() } } }
                    .disabled(busy)
            }
            let skipId: String? = isApproval ? nil : choices.first(where: { ["cancel", "decline", "deny"].contains($0["id"].stringValue) })?["id"].string
            if choices.isEmpty || skipId != nil {
                HStack(spacing: 8) {
                    Spacer()
                    if let skipId {
                        Button(i18n.t("prompt.skip")) {
                            Task { await submitValue(skipId) }
                        }
                        .summonFont(.footnote, weight: .medium)
                        .buttonStyle(.bordered)
                        .disabled(busy || !store.protocolReady)
                    }
                    if choices.isEmpty {
                        Button {
                            Task { await submit() }
                        } label: {
                            Text(busy ? i18n.t(isApproval ? "mobile.protect.exec.busy" : "common.submitting") : isApproval ? i18n.t("protect.auth.exec.confirm") : i18n.t("prompt.submit_answer"))
                                .summonFont(.footnote, weight: .semibold)
                        }
                        .buttonStyle(.borderedProminent)
                        .disabled(busy || !store.protocolReady || currentValue.isEmpty)
                    }
                }
            }
        }
        .padding(12)
        .background(SummonTheme.surface, in: RoundedRectangle(cornerRadius: 16))
        .overlay { RoundedRectangle(cornerRadius: 16).stroke(SummonTheme.warn.opacity(0.4), lineWidth: 0.9) }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(isApproval ? i18n.t("protect.auth.exec.a11y_region") : i18n.t("mobile.prompt.exec_question_badge"))
    }

    private func submit() async {
        await submitValue(currentValue)
    }

    private func submitValue(_ value: String) async {
        guard !busy, !value.isEmpty else { return }
        busy = true
        defer { busy = false }
        do {
            try await store.submitPendingExecutionInput(
                target: exec["execution_ref"],
                controlVersion: exec["control_version"].int ?? 1,
                requestId: request["request_id"].string ?? request["id"].string,
                input: value
            )
            selectedChoice = ""
            freeText = ""
        } catch {
            onError(error.localizedDescription)
        }
    }
}
