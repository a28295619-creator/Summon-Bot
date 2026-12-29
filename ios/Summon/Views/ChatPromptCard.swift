import SwiftUI

struct MessagePromptCardView: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    let message: SummonMessage
    let roomID: String
    let prompt: SummonJSONValue

    @State private var deliveryError: String?
    @State private var saveToVault = true
    @State private var vaultName: String
    @State private var selectedByQuestion: [String: [String]] = [:]
    @State private var customByQuestion: [String: String] = [:]
    @State private var localSubmitting = false

    init(message: SummonMessage, roomID: String, prompt: SummonJSONValue) {
        self.message = message
        self.roomID = roomID
        self.prompt = prompt
        let target = prompt["secret_target"]
        _vaultName = State(initialValue: target["vault_name"].string ?? target["label"].string ?? prompt["title"].string ?? "")
    }

    private var submitting: Bool { localSubmitting || store.submittingSecrets.contains([store.activeNodeID, message.id]) }

    private func promptText(_ key: String) -> String {
        let group: String
        switch kind {
        case "secret": group = "secret"
        case "permission", "confirm": group = "grant"
        default: return i18n.t(key)
        }
        let suffix = key.split(separator: ".").last.map(String.init) ?? key
        return i18n.t("mobile.protect.\(group).\(suffix)")
    }

    private var submittingLabel: String {
        switch kind {
        case "secret": i18n.t("mobile.protect.secret.busy")
        case "permission", "confirm": i18n.t("mobile.protect.grant.busy")
        default: i18n.t("common.submitting")
        }
    }
    private var reinvite: SummonReinviteLabels? { prompt.reinviteLabels(i18n) }
    private var kind: String { prompt["kind"].string ?? "question" }
    private var questions: [SummonJSONValue] { prompt["questions"].array ?? [] }

    private var isClosed: Bool {
        message.promptAnswer?["closed"].bool == true
    }

    private var closedReason: String {
        message.promptAnswer?["reason"].string ?? i18n.t("prompt.closed_default_reason")
    }

    private var isSkipped: Bool {
        if message.promptAnswer?["skipped"].bool == true { return true }
        return store.messagesForRoom(roomID, includePending: false).first(where: { $0.promptResponse?["prompt_message_id"].string == message.id })?
            .promptResponse?["skipped"].bool == true
    }

    private var answeredItems: [SummonJSONValue]? {
        if isClosed || isSkipped { return [] }
        if let items = message.promptAnswer?["answers"].array, !items.isEmpty { return items }
        if let reply = store.messagesForRoom(roomID, includePending: false).first(where: { $0.promptResponse?["prompt_message_id"].string == message.id }),
           let items = reply.promptResponse?["answers"].array, !items.isEmpty {
            return items
        }
        return nil
    }

    private var isReady: Bool {
        guard !questions.isEmpty else { return false }
        return questions.allSatisfy { q in
            if q["required"].bool == false { return true }
            let qid = q["id"].stringValue
            let mode = q["mode"].string ?? "single"
            let hasSelected = !(selectedByQuestion[qid] ?? []).isEmpty
            let hasCustom = !(customByQuestion[qid] ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            return mode == "text" ? hasCustom : (hasSelected || hasCustom)
        }
    }

    private var isInstantSingle: Bool {
        guard kind != "secret", questions.count == 1, let q = questions.first else { return false }
        let mode = q["mode"].string ?? "single"
        return mode == "single" && !(q["options"].array ?? []).isEmpty
    }

    private var instantHasCustomText: Bool {
        guard isInstantSingle, let q = questions.first else { return false }
        let qid = q["id"].stringValue
        return !(customByQuestion[qid] ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            promptHeader
            if let answeredItems {
                answerSummary(answeredItems)
            } else {
                ForEach(Array(questions.enumerated()), id: \.offset) { idx, q in
                    question(q, index: idx)
                }
                if kind == "secret" {
                    let target = prompt["secret_target"]["kind"].string ?? "vault"
                    if !["hub_login", "hub_register", "hub_password", "model_api_key"].contains(target) {
                        Toggle(i18n.t("mobile.prompt.save_to_vault"), isOn: $saveToVault).disabled(target == "vault" || target == "env" || submitting)
                        if saveToVault { TextField(i18n.t("mobile.prompt.vault_entry_name"), text: $vaultName).textFieldStyle(.roundedBorder) }
                    }
                    if let deliveryError { InlineError(message: deliveryError) }
                }
                promptActions
            }
        }
        .padding(12)
        .background(answeredItems != nil ? SummonTheme.ok.opacity(0.07) : SummonTheme.surface, in: RoundedRectangle(cornerRadius: 16))
        .overlay {
            RoundedRectangle(cornerRadius: 16)
                .stroke(answeredItems != nil ? SummonTheme.ok.opacity(0.28) : (kind == "permission" ? SummonTheme.warn.opacity(0.42) : SummonTheme.bubbleStroke), lineWidth: 0.9)
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(
            kind == "secret"
                ? i18n.t("protect.auth.secret.a11y_region")
                : (kind == "permission" || kind == "confirm")
                    ? i18n.t("protect.auth.grant.a11y_region")
                    : i18n.t("prompt.pending_choice")
        )
        .onAppear {
            if kind == "secret", answeredItems == nil {
                for q in questions where customByQuestion[q["id"].stringValue] == nil {
                    guard q["mode"].string != "secret", q["secret"].bool != true else { continue }
                    customByQuestion[q["id"].stringValue] = q["default_value"].string
                }
            }
        }
        .onChange(of: answeredItems != nil) { _, answered in
            if answered, kind == "secret" { customByQuestion.removeAll() }
        }
        .onDisappear { if kind == "secret" { customByQuestion.removeAll() } }
    }

    @ViewBuilder
    private var promptHeader: some View {
        HStack(spacing: 8) {
            if answeredItems != nil {
                if isClosed {
                    Text(i18n.t("prompt.closed"))
                        .summonFont(.caption2, weight: .semibold)
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 8).padding(.vertical, 3)
                        .background(Color.secondary.opacity(0.12), in: Capsule())
                    Text(closedReason)
                        .summonFont(.caption2)
                        .foregroundStyle(.tertiary)
                } else if isSkipped {
                    let skippedLabel = (kind == "permission" || kind == "confirm")
                        ? i18n.t("protect.auth.grant.skipped")
                        : kind == "secret"
                            ? i18n.t("protect.auth.secret.cancelled")
                            : i18n.t("prompt.skipped")
                    Text(skippedLabel)
                        .summonFont(.caption2, weight: .semibold)
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 8).padding(.vertical, 3)
                        .background(Color.secondary.opacity(0.14), in: Capsule())
                } else {
                    let label = switch kind {
                    case "secret": i18n.t("protect.auth.secret.done")
                    case "permission": i18n.t("protect.auth.grant.done_permission")
                    case "confirm": i18n.t("protect.auth.grant.done_confirm")
                    default: i18n.t("prompt.submitted_choice")
                    }
                    Label(label, systemImage: "checkmark.circle.fill")
                        .summonFont(.caption2, weight: .semibold)
                        .foregroundStyle(SummonTheme.ok)
                }
            } else {
                let badge = kind == "secret"
                    ? i18n.t("protect.auth.secret.badge")
                    : kind == "permission"
                        ? i18n.t("protect.auth.grant.badge_permission")
                        : kind == "confirm"
                            ? i18n.t("protect.auth.grant.badge_confirm")
                            : i18n.t("prompt.pending_choice")
                Text(badge)
                    .summonFont(.caption2, weight: .semibold)
                    .foregroundStyle(kind == "permission" ? SummonTheme.warn : .secondary)
                    .padding(.horizontal, 8).padding(.vertical, 3)
                    .background((kind == "permission" ? SummonTheme.warn : Color.secondary).opacity(0.14), in: Capsule())
                if kind == "secret" {
                    Text(i18n.t("protect.auth.secret.zero_ai_notice"))
                        .summonFont(.caption2)
                        .foregroundStyle(.secondary)
                }
            }
            if !isClosed, let title = reinvite?.title ?? prompt["title"].string, !title.isEmpty {
                Text(title).summonFont(.caption, weight: .semibold).foregroundStyle(.primary)
            }
        }
    }

    @ViewBuilder
    private func answerSummary(_ answeredItems: [SummonJSONValue]) -> some View {
        if isClosed {
            EmptyView()
        } else if isSkipped {
            Text(kind == "secret" ? i18n.t("protect.auth.secret.cancelled_detail") : i18n.t("prompt.skipped_choice_note"))
                .summonFont(.caption)
                .foregroundStyle(.secondary)
        } else {
            VStack(alignment: .leading, spacing: 6) {
                ForEach(Array(answeredItems.enumerated()), id: \.offset) { _, ans in
                    let display = ans["question_id"].string == "reinvite" ? reinvite : nil
                    let original = (ans["selected_labels"].array ?? []).compactMap(\.string)
                    let ids = ans["selected_ids"].array ?? []
                    let labels = display != nil && !ids.isEmpty ? ids.enumerated().map { index, id in
                        display?.option(id.stringValue) ?? (original.indices.contains(index) ? original[index] : id.stringValue)
                    } : original
                    let custom = ans["custom_text"].string ?? ""
                    let summary = (labels + (custom.isEmpty ? [] : [custom])).joined(separator: " · ")
                    HStack(alignment: .top, spacing: 6) {
                        Text(display?.question ?? ans["label"].string ?? ans["question_id"].stringValue)
                            .summonFont(.caption).foregroundStyle(.secondary)
                        Text(ans["redacted"].bool == true ? i18n.t("protect.auth.secret.done") : (summary.isEmpty ? "—" : summary))
                            .summonFont(.caption, weight: .medium).foregroundStyle(.primary)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func question(_ q: SummonJSONValue, index idx: Int) -> some View {
        let qid = q["id"].stringValue
        let mode = q["mode"].string ?? "single"
        let allowCustom = q["allow_custom"].bool ?? (mode != "text" && kind != "permission")
        let options = q["options"].array ?? []
        let modeLabel = mode == "secret"
            ? i18n.t("protect.auth.secret.badge")
            : mode == "multi"
                ? promptText("prompt.mode_multi")
                : mode == "text"
                    ? promptText("prompt.mode_text")
                    : promptText("prompt.mode_single")
        VStack(alignment: .leading, spacing: 7) {
            HStack {
                Text((questions.count > 1 ? "\(idx + 1). " : "") + (reinvite?.question ?? q["label"].stringValue))
                    .summonFont(.footnote, weight: .semibold).foregroundStyle(.primary)
                Spacer(minLength: 4)
                Text(modeLabel + (q["required"].bool == false ? " · \(promptText("common.optional"))" : ""))
                    .summonFont(.caption2).foregroundStyle(.tertiary)
            }
            if mode != "text" {
                ForEach(Array(options.enumerated()), id: \.offset) { _, opt in
                    optionButton(opt, qid: qid, mode: mode)
                }
            }
            if mode == "secret" || q["secret"].bool == true {
                SecureField(q["custom_placeholder"].string ?? q["label"].stringValue, text: Binding(
                    get: { customByQuestion[qid] ?? "" }, set: { customByQuestion[qid] = $0 }))
                    .textFieldStyle(.roundedBorder).textInputAutocapitalization(.never).autocorrectionDisabled()
                    .disabled(submitting).privacySensitive()
            } else if mode == "text" || allowCustom {
                let placeholder = q["custom_placeholder"].string
                    ?? (mode == "text"
                        ? promptText("mobile.prompt.placeholder_text")
                        : mode == "multi"
                            ? promptText("mobile.prompt.placeholder_multi")
                            : promptText("mobile.prompt.placeholder_single"))
                TextField(placeholder, text: Binding(
                    get: { customByQuestion[qid] ?? "" },
                    set: { newVal in
                        customByQuestion[qid] = newVal
                        if mode == "single" && !newVal.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                            selectedByQuestion[qid] = []
                        }
                    }
                ))
                .summonFont(.footnote)
                .padding(.horizontal, 10).padding(.vertical, 8)
                .background(SummonTheme.background, in: RoundedRectangle(cornerRadius: 10))
                .overlay { RoundedRectangle(cornerRadius: 10).stroke(SummonTheme.bubbleStroke, lineWidth: 0.8) }
                .submitLabel(.send)
                .onSubmit { if isReady { Task { await submit() } } }
                .disabled(submitting)
            }
        }
    }

    @ViewBuilder
    private func optionButton(_ opt: SummonJSONValue, qid: String, mode: String) -> some View {
        let oid = opt["id"].stringValue
        let selected = (selectedByQuestion[qid] ?? []).contains(oid)
        let tone = opt["tone"].string ?? "default"
        let accentColor: Color = tone == "primary" ? SummonTheme.ok : tone == "danger" ? .red : .primary
        Button {
            if isInstantSingle {
                selectedByQuestion[qid] = [oid]
                customByQuestion[qid] = ""
                Task { await submit(overrideSelected: [qid: [oid]], overrideCustom: [qid: ""]) }
            } else {
                toggleOption(qid: qid, oid: oid, mode: mode)
            }
        } label: {
            HStack(alignment: .top, spacing: 9) {
                Image(systemName: mode == "multi"
                      ? (selected ? "checkmark.square.fill" : "square")
                      : (selected ? "largecircle.fill.circle" : "circle"))
                    .font(.system(size: 16))
                    .foregroundStyle(selected ? accentColor : .secondary)
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 6) {
                        Text(reinvite?.option(oid) ?? opt["label"].stringValue)
                            .summonFont(.footnote, weight: selected ? .semibold : .regular)
                            .foregroundStyle(.primary)
                        if submitting && selected && isInstantSingle {
                            Text(submittingLabel)
                                .summonFont(.caption2, weight: .semibold)
                                .foregroundStyle(SummonTheme.ok)
                                .padding(.horizontal, 6).padding(.vertical, 1)
                                .background(SummonTheme.ok.opacity(0.14), in: Capsule())
                        } else if opt["recommended"].bool == true {
                            Text(promptText("prompt.recommended"))
                                .summonFont(.caption2, weight: .semibold)
                                .foregroundStyle(SummonTheme.ok)
                                .padding(.horizontal, 6).padding(.vertical, 1)
                                .background(SummonTheme.ok.opacity(0.14), in: Capsule())
                        }
                    }
                    if let desc = opt["description"].string, !desc.isEmpty {
                        Text(desc).summonFont(.caption2).foregroundStyle(.secondary)
                    }
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 10).padding(.vertical, 8)
            .background(selected ? accentColor.opacity(0.10) : Color.clear, in: RoundedRectangle(cornerRadius: 10))
            .overlay {
                RoundedRectangle(cornerRadius: 10)
                    .stroke(selected ? accentColor.opacity(0.6) : SummonTheme.bubbleStroke, lineWidth: selected ? 1.2 : 0.7)
            }
        }
        .buttonStyle(.plain)
        .disabled(submitting || (isInstantSingle && !store.protocolReady))
    }

    private var resolvedSubmitLabel: String {
        switch kind {
        case "permission":
            return i18n.t("protect.auth.grant.confirm_permission")
        case "confirm":
            return i18n.t("protect.auth.grant.confirm_action")
        case "secret":
            return i18n.t("protect.auth.secret.submit")
        default:
            if let custom = prompt["submit_label"].string?.trimmingCharacters(in: .whitespacesAndNewlines), !custom.isEmpty {
                return custom
            }
            return i18n.t("prompt.submit_choice")
        }
    }

    private var resolvedSkipLabel: String {
        switch kind {
        case "permission", "confirm":
            return i18n.t("protect.auth.grant.skip")
        case "secret":
            return i18n.t("protect.auth.secret.cancel")
        default:
            return i18n.t("prompt.skip")
        }
    }

    @ViewBuilder
    private var promptActions: some View {
        HStack(spacing: 8) {
            Spacer()
            Button(resolvedSkipLabel) {
                Task { await skip() }
            }
            .summonFont(.footnote, weight: .medium)
            .buttonStyle(.bordered)
            .disabled(submitting || !store.protocolReady)
            if !isInstantSingle || instantHasCustomText {
                Button {
                    Task { await submit() }
                } label: {
                    Text(submitting ? submittingLabel : resolvedSubmitLabel)
                        .summonFont(.footnote, weight: .semibold)
                        .padding(.horizontal, 14).padding(.vertical, 7)
                }
                .buttonStyle(.borderedProminent)
                .disabled(submitting || !store.protocolReady || !isReady)
            }
        }
    }

    private func toggleOption(qid: String, oid: String, mode: String) {
        var current = selectedByQuestion[qid] ?? []
        if mode == "multi" {
            if let index = current.firstIndex(of: oid) { current.remove(at: index) }
            else { current.append(oid) }
        } else {
            current = current == [oid] ? [] : [oid]
            if !current.isEmpty { customByQuestion[qid] = "" }
        }
        selectedByQuestion[qid] = current
    }

    private func submit(overrideSelected: [String: [String]]? = nil, overrideCustom: [String: String]? = nil) async {
        guard (overrideSelected != nil || isReady), !submitting, store.protocolReady else { return }
        let activeSelected = overrideSelected ?? selectedByQuestion
        let activeCustom = overrideCustom ?? customByQuestion
        localSubmitting = true
        defer { localSubmitting = false }
        if kind == "secret" {
            let values = activeCustom
            customByQuestion.removeAll()
            let target = prompt["secret_target"]["kind"].string ?? "vault"
            do {
                try await store.submitSecretPrompt(message, values: values, selections: activeSelected,
                    saveToVault: saveToVault && target != "model_api_key", vaultName: vaultName)
                deliveryError = nil
            } catch { deliveryError = error.localizedDescription }
            return
        }
        var answers: [SummonJSONValue] = []
        var lines: [String] = []
        for q in questions {
            let qid = q["id"].stringValue
            let label = q["label"].stringValue
            let options = q["options"].array ?? []
            let optMap = Dictionary(uniqueKeysWithValues: options.map { ($0["id"].stringValue, $0["label"].stringValue) })
            let selectedIds = (activeSelected[qid] ?? []).filter { optMap[$0] != nil }
            let selectedLabels = selectedIds.compactMap { optMap[$0] }
            let customText = (activeCustom[qid] ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if selectedIds.isEmpty && customText.isEmpty { continue }
            var item: [String: SummonJSONValue] = [
                "question_id": .string(qid),
                "label": .string(label),
                "selected_ids": .array(selectedIds.map(SummonJSONValue.string)),
                "selected_labels": .array(selectedLabels.map(SummonJSONValue.string))
            ]
            if q["mode"].string == "secret" || q["secret"].bool == true {
                item["redacted"] = .bool(true)
                answers.append(.object(item)); lines.append(label + "：已填写")
                continue
            }
            if !customText.isEmpty { item["custom_text"] = .string(customText) }
            answers.append(.object(item))
            var parts = selectedLabels
            if !customText.isEmpty { parts.append(selectedLabels.isEmpty ? customText : "补充：\(customText)") }
            lines.append(questions.count == 1 ? "已选择：\(parts.joined(separator: "、"))" : "\(label)：\(parts.joined(separator: "、"))")
        }
        guard !answers.isEmpty else { return }
        await store.sendPromptResponse(roomID: roomID, message: message, answers: answers, summaryText: lines.joined(separator: "\n"))
    }

    private func skip() async {
        guard !submitting else { return }
        localSubmitting = true
        defer { localSubmitting = false }
        customByQuestion.removeAll()
        let text = kind == "permission" ? "已跳过权限确认" : "已跳过选择，由你自行处理"
        await store.sendPromptResponse(roomID: roomID, message: message, answers: [], summaryText: text, skipped: true)
    }
}
