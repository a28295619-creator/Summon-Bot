import SwiftUI
import Foundation

private struct ModelChatRoleDef: Identifiable {
    let id: String
    let title: String
    let optionalFollowFast: Bool
}

private struct ModelEngineTierDef: Identifiable {
    let id: String
    let title: String
    let required: Bool
}

private struct ModelWorkStyleDef: Identifiable {
    let id: String
    let title: String
    let desc: String
}

private func modelWorkStyleDefs(using i18n: SummonI18n) -> [ModelWorkStyleDef] {
    [
        ModelWorkStyleDef(id: "balanced", title: i18n.t("mobile.models.style_balanced"), desc: i18n.t("mobile.models.style_balanced_desc")),
        ModelWorkStyleDef(id: "economy", title: i18n.t("mobile.models.style_economy"), desc: i18n.t("mobile.models.style_economy_desc")),
        ModelWorkStyleDef(id: "deep", title: i18n.t("mobile.models.style_deep"), desc: i18n.t("mobile.models.style_deep_desc")),
    ]
}

private func modelChatRoleDefs(using i18n: SummonI18n) -> [ModelChatRoleDef] {
    [
        ModelChatRoleDef(id: "fast_read", title: i18n.t("mobile.models.role_fast_read"), optionalFollowFast: false),
        ModelChatRoleDef(id: "task_observer", title: i18n.t("mobile.models.role_task_observer"), optionalFollowFast: true),
        ModelChatRoleDef(id: "room_dream", title: i18n.t("mobile.models.role_room_dream"), optionalFollowFast: true),
        ModelChatRoleDef(id: "conversation", title: i18n.t("mobile.models.role_conversation"), optionalFollowFast: false),
        ModelChatRoleDef(id: "pi_session", title: i18n.t("mobile.models.role_pi_session"), optionalFollowFast: false),
    ]
}

private func modelEngineTierDefs(using i18n: SummonI18n) -> [ModelEngineTierDef] {
    [
        ModelEngineTierDef(id: "standard", title: i18n.t("mobile.models.tier_standard"), required: true),
        ModelEngineTierDef(id: "deep", title: i18n.t("mobile.models.tier_deep"), required: false),
        ModelEngineTierDef(id: "fast", title: i18n.t("mobile.models.tier_fast"), required: false),
    ]
}

private func sortSwiftEngines(_ items: [SummonJSONValue]) -> [SummonJSONValue] {
    let order = ["agy", "codex", "opencode", "claude-code", "grok-build"]
    func rank(_ id: String) -> Int { order.firstIndex(of: id) ?? order.count }
    return items.sorted { a, b in
        let aAvail = a["available"].bool == true
        let bAvail = b["available"].bool == true
        if aAvail != bAvail { return aAvail }
        let aInst = a["installed"].bool == true
        let bInst = b["installed"].bool == true
        if aInst != bInst { return aInst }
        let ra = rank(a["id"].stringValue), rb = rank(b["id"].stringValue)
        if ra != rb { return ra < rb }
        return a["id"].stringValue < b["id"].stringValue
    }
}

private func isVisionUnsupported(_ conn: SummonJSONValue) -> Bool {
    conn["vision"]["status"].stringValue == "unsupported"
}

private func formatModelTestNotice(_ res: SummonJSONValue, i18n: SummonI18n = .active) -> (text: String, isWarning: Bool) {
    let ms = res["latencyMs"].int ?? 0
    let model = res["model"].stringValue
    let suffix = model.isEmpty ? "" : " (\(model))"
    switch res["vision"]["status"].stringValue {
    case "unsupported":
        return (i18n.t("mobile.models.test_no_vision", ["ms": "\(ms)", "suffix": suffix]), true)
    case "supported":
        return (i18n.t("mobile.models.test_with_vision", ["ms": "\(ms)", "suffix": suffix]), false)
    default:
        return (i18n.t("mobile.models.test_ok", ["ms": "\(ms)", "suffix": suffix]), false)
    }
}

@MainActor struct ModelSettingsView: View {
    var embedded = false
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    @Environment(\.dismiss) private var dismiss
    @State private var data: SummonJSONValue = .null
    @State private var engines: [SummonJSONValue] = []
    @State private var discoveredTools: [SummonJSONValue] = []
    @State private var hostExperienceText = ""
    @State private var hostExperienceSavedText = ""
    @State private var hostExperienceMtimeMs: Double?
    @State private var hostExperienceLoaded = false
    @State private var chatTab: String = "codex"
    @State private var draft: SummonJSONValue = .null
    @State private var login: SummonJSONValue = .null
    @State private var pendingRemoveConnection: SummonJSONValue?
    @State private var error: String?
    @State private var notice: String?
    @State private var noticeIsWarning = false
    @State private var busy = false

    private var entries: [SummonJSONValue] { data["connections"].array ?? [] }
    private var selected: SummonJSONValue { entries.first { $0["id"] == draft["id"] } ?? .null }
    private var enabledEngines: [SummonJSONValue] { data["enabledEngines"].array ?? [] }

    var body: some View {
        if embedded {
            formContent
                .navigationTitle(i18n.t("mobile.models.title"))
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .topBarTrailing) { Button(i18n.t("common.refresh")) { run { try await store.refreshModelUsage(force: true); try await reload() } }.disabled(busy) }
                }
        } else {
            NavigationStack {
                formContent
                    .navigationTitle(i18n.t("mobile.models.title"))
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) { Button(i18n.t("common.done")) { dismiss() } }
                        ToolbarItem(placement: .topBarTrailing) { Button(i18n.t("common.refresh")) { run { try await store.refreshModelUsage(force: true); try await reload() } }.disabled(busy) }
                    }
            }
        }
    }

    private var formContent: some View {
        let tanks = modelQuotaTanks(from: store.modelSummary)
        let visionWarn = !data["chatVisionWarning"]["message"].stringValue.isEmpty
            ? data["chatVisionWarning"]["message"].stringValue
            : store.modelSummary["chatVisionWarning"]["message"].stringValue
        return Form {
            if let error { Section { Text(error).foregroundStyle(.orange) } }
            if !visionWarn.isEmpty {
                Section {
                    Label(visionWarn, systemImage: "exclamationmark.triangle.fill")
                        .summonFont(.caption)
                        .foregroundStyle(SummonTheme.warn)
                }
            }
            if let notice { Section { Text(notice).foregroundStyle(noticeIsWarning ? SummonTheme.warn : modelTint).summonFont(.caption) } }
            ForEach(Array(tanks.enumerated()), id: \.offset) { _, tank in
                Section(modelTankDisplayLabel(tank)) { ModelUsageDetails(item: tank) }
            }
            routingSection
            chatSourcesSection
            if ["starting", "waiting"].contains(login["status"].stringValue) {
                Section(i18n.t("mobile.models.sub_auth_section")) {
                    Text(i18n.t("protect.auth.oauth.enter_code"))
                        .summonFont(.caption)
                        .foregroundStyle(.secondary)
                    Text(login["userCode"].stringValue).summonFont(.title2).textSelection(.enabled)
                    if let url = URL(string: login["verificationUri"].stringValue), ["https", "http"].contains(url.scheme ?? "") {
                        Link(i18n.t("protect.auth.oauth.open_page"), destination: url)
                    }
                    Button(i18n.t("protect.auth.oauth.cancel")) {
                        run { login = try await store.request(path: "/api/model-settings/connections/\(component(login["id"]))/login", method: "DELETE") }
                    }
                }
            }
            if !login["error"].stringValue.isEmpty {
                Section { Text(login["error"].stringValue).foregroundStyle(.orange) }
            }
            workEnginesSection
            hostExperienceSection
        }
        .scrollContentBackground(.hidden)
        .alert(
            i18n.t("protect.models.remove.title"),
            isPresented: Binding(get: { pendingRemoveConnection != nil }, set: { if !$0 { pendingRemoveConnection = nil } })
        ) {
            Button(i18n.t("protect.models.remove.confirm"), role: .destructive) {
                guard let target = pendingRemoveConnection else { return }
                let targetKind = target["kind"].stringValue.isEmpty ? chatTab : target["kind"].stringValue
                pendingRemoveConnection = nil
                run {
                    data = try await store.request(path: "/api/model-settings/connections/\(component(target["id"]))", method: "DELETE")
                    selectDraftForTab(targetKind)
                    try await store.refreshModelUsage(force: true)
                }
            }
            Button(i18n.t("protect.models.remove.cancel"), role: .cancel) {
                pendingRemoveConnection = nil
            }
        } message: {
            Text(i18n.t("protect.models.remove.body", ["name": pendingRemoveConnection?["name"].stringValue ?? ""]))
        }
        .task(id: store.protocolReady) {
            guard store.protocolReady else { return }
            do { try await reload() } catch { if !Task.isCancelled { self.error = error.localizedDescription } }
        }
        .onChange(of: store.hostExperienceRevision) { _, _ in
            guard store.protocolReady else { return }
            Task { await reloadHostExperience(preserveDirty: true) }
        }
        .task(id: login["id"].stringValue + login["status"].stringValue) { await pollLogin() }
    }

    @ViewBuilder
    private var routingSection: some View {
        let configured = entries.filter { $0["configured"].bool == true }
        let styleDefs = modelWorkStyleDefs(using: i18n)
        let roleDefs = modelChatRoleDefs(using: i18n)
        if !configured.isEmpty || !enabledEngines.isEmpty {
            Section {
                Button(i18n.t("mobile.models.ai_autofill")) {
                    run {
                        let res = try await store.request(path: "/api/model-settings/auto-recommend", method: "POST", body: .object(["apply": .bool(true)]))
                        data = res
                        notice = res["autoRecommendation"]["rationale"].string ?? i18n.t("mobile.models.ai_autofilled")
                        try await store.refreshModelUsage(force: false)
                    }
                }
                .disabled(busy)

                if !configured.isEmpty {
                    let currentStyle = data["workStyle"].string ?? "balanced"
                    let currentStyleDef = styleDefs.first(where: { $0.id == currentStyle }) ?? styleDefs[0]
                    Menu {
                        ForEach(styleDefs) { style in
                            Button("\(style.title) · \(style.desc)") {
                                run {
                                    data = try await store.request(
                                        path: "/api/model-settings/routing",
                                        method: "POST",
                                        body: .object(["workStyle": .string(style.id), "merge": .bool(true)])
                                    )
                                }
                            }
                        }
                    } label: {
                        HStack {
                            Text(i18n.t("mobile.models.work_style")).foregroundStyle(.primary)
                            Spacer()
                            Text(currentStyleDef.title)
                                .summonFont(.caption)
                                .foregroundStyle(.secondary)
                                .lineLimit(1)
                        }
                    }
                    .disabled(busy)

                    deepDiscussRow(configured: configured)

                    let routing = data["roleRouting"]
                    ForEach(roleDefs) { role in
                        chatRoleRow(key: role.id, title: role.title, optionalFollowFast: role.optionalFollowFast, routing: routing, configured: configured)
                    }
                }

                ForEach(Array(enabledEngines.enumerated()), id: \.offset) { _, eng in
                    engineTierRows(eng: eng)
                }
            } header: {
                Text(i18n.t("mobile.models.routing_section"))
            } footer: {
                Text(i18n.t("mobile.models.routing_desc"))
            }
        }
    }

    @ViewBuilder
    private func deepDiscussRow(configured: [SummonJSONValue]) -> some View {
        let deepLabel = data["effectiveDeepTrack"]["label"].stringValue
        let displayLabel = deepLabel.isEmpty ? i18n.t("mobile.models.deep_auto_short") : deepLabel
        Menu {
            Button(i18n.t("mobile.models.deep_auto_full")) {
                run {
                    data = try await store.request(
                        path: "/api/model-settings/routing",
                        method: "POST",
                        body: .object(["deepDiscuss": .object(["mode": .string("auto")]), "merge": .bool(true)])
                    )
                }
            }
            Button(i18n.t("mobile.models.deep_off_full")) {
                run {
                    data = try await store.request(
                        path: "/api/model-settings/routing",
                        method: "POST",
                        body: .object(["deepDiscuss": .object(["mode": .string("off")]), "merge": .bool(true)])
                    )
                }
            }
            ForEach(Array(configured.enumerated()), id: \.offset) { _, conn in
                let cid = conn["id"].stringValue
                let cname = conn["name"].stringValue
                let cmodel = conn["model"].stringValue
                if !isVisionUnsupported(conn) {
                    Button(i18n.t("mobile.models.deep_chat_option", ["conn": cname, "model": cmodel])) {
                        run {
                            data = try await store.request(
                                path: "/api/model-settings/routing",
                                method: "POST",
                                body: .object([
                                    "deepDiscuss": .object([
                                        "mode": .string("chat"),
                                        "connection_id": .string(cid),
                                        "model": .string(cmodel),
                                        "thinking_level": .null,
                                    ]),
                                    "merge": .bool(true),
                                ])
                            )
                        }
                    }
                }
            }
            ForEach(Array(enabledEngines.enumerated()), id: \.offset) { _, eng in
                let eid = eng["id"].stringValue
                let ename = eng["name"].stringValue
                Button(i18n.t("mobile.models.deep_engine_option", ["engine": ename])) {
                    run {
                        data = try await store.request(
                            path: "/api/model-settings/routing",
                            method: "POST",
                            body: .object([
                                "deepDiscuss": .object([
                                    "mode": .string("engine"),
                                    "engine_id": .string(eid),
                                ]),
                                "merge": .bool(true),
                            ])
                        )
                    }
                }
            }
        } label: {
            HStack {
                Text(i18n.t("mobile.models.deep_track")).foregroundStyle(.primary)
                Spacer()
                Text(displayLabel)
                    .summonFont(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
        }
        .disabled(busy)
    }

    @ViewBuilder
    private func chatRoleRow(key: String, title: String, optionalFollowFast: Bool, routing: SummonJSONValue, configured: [SummonJSONValue]) -> some View {
        let slot = routing[key]
        let currentConnID = slot["connection_id"].string ?? ""
        let currentModel = slot["model"].string ?? ""
        let connName = configured.first(where: { $0["id"].string == currentConnID })?["name"].string ?? (optionalFollowFast ? i18n.t("mobile.models.follow_fast_default") : i18n.t("common.default"))
        Menu {
            if optionalFollowFast {
                Button(i18n.t("mobile.models.follow_fast_default")) {
                    run {
                        var next = routing.object ?? [:]
                        next[key] = .null
                        data = try await store.request(path: "/api/model-settings/routing", method: "POST", body: .object(["roleRouting": .object(next), "merge": .bool(true)]))
                    }
                }
            }
            ForEach(Array(configured.enumerated()), id: \.offset) { _, conn in
                let cid = conn["id"].stringValue
                let cname = conn["name"].stringValue
                let cmodel = conn["model"].stringValue
                let visionTag = (key == "conversation" || key == "pi_session") && isVisionUnsupported(conn) ? i18n.t("mobile.models.no_vision_tag") : ""
                Button("\(cname) · \(cmodel)\(visionTag)") {
                    run {
                        var next = routing.object ?? [:]
                        next[key] = .object([
                            "connection_id": .string(cid),
                            "model": .string(cmodel),
                            "thinking_level": .null,
                        ])
                        data = try await store.request(path: "/api/model-settings/routing", method: "POST", body: .object(["roleRouting": .object(next), "merge": .bool(true)]))
                    }
                }
            }
        } label: {
            let resolvedLevel = data["resolvedRoleThinking"][key].string ?? ""
            let isManaged = key == "task_observer"
            let baseText = currentConnID.isEmpty && optionalFollowFast ? i18n.t("mobile.models.follow_fast_default") : (currentModel.isEmpty ? connName : "\(connName) · \(currentModel)")
            let thinkingTag = resolvedLevel.isEmpty ? "" : (isManaged ? " · \(i18n.t("mobile.models.system_managed_level", ["level": resolvedLevel]))" : " · \(resolvedLevel)")
            HStack {
                Text(title).foregroundStyle(.primary)
                Spacer()
                Text(baseText + thinkingTag)
                    .summonFont(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
        }
        .disabled(busy)
    }

    @ViewBuilder
    private func engineTierRows(eng: SummonJSONValue) -> some View {
        let engID = eng["id"].stringValue
        let engName = eng["name"].stringValue
        let models = eng["models"].array ?? []
        let tiers = eng["tiers"]
        ForEach(modelEngineTierDefs(using: i18n)) { tier in
            let tierKey = tier.id
            let tierTitle = tier.title
            let required = tier.required
            let currentModel = tiers[tierKey]["model"].stringValue
            let currentEffort = tiers[tierKey]["effort"].stringValue
            let labelText = currentModel.isEmpty ? i18n.t("mobile.models.not_enabled_tier") : (currentEffort.isEmpty ? currentModel : "\(currentModel) (\(currentEffort))")
            Menu {
                if !required {
                    Button(i18n.t("mobile.models.not_enabled_tier")) {
                        run {
                            data = try await store.request(
                                path: "/api/model-settings/routing",
                                method: "POST",
                                body: .object([
                                    "engineRouting": .object([engID: .object([tierKey: .null])]),
                                    "merge": .bool(true),
                                ])
                            )
                        }
                    }
                }
                ForEach(Array(models.enumerated()), id: \.offset) { _, m in
                    let mid = m["id"].stringValue
                    let mname = m["name"].string ?? mid
                    Button(mname) {
                        run {
                            let effort = currentEffort.isEmpty ? (tierKey == "deep" ? "xhigh" : tierKey == "fast" ? "low" : "high") : currentEffort
                            data = try await store.request(
                                path: "/api/model-settings/routing",
                                method: "POST",
                                body: .object([
                                    "engineRouting": .object([
                                        engID: .object([
                                            tierKey: .object([
                                                "model": .string(mid),
                                                "effort": .string(effort),
                                            ]),
                                        ]),
                                    ]),
                                    "merge": .bool(true),
                                ])
                            )
                        }
                    }
                }
            } label: {
                HStack {
                    Text("\(engName) · \(tierTitle)").foregroundStyle(.primary)
                    Spacer()
                    Text(labelText).summonFont(.caption).foregroundStyle(.secondary).lineLimit(1)
                }
            }
            .disabled(busy || models.isEmpty)
        }
    }

    private var chatSourcesSection: some View {
        Section {
            Picker(i18n.t("mobile.models.chat_sources_section"), selection: $chatTab) {
                Text(i18n.t("mobile.models.codex_sub")).tag("codex")
                Text(i18n.t("mobile.models.grok_sub")).tag("grok")
                Text(i18n.t("mobile.models.generic_api")).tag("api")
            }
            .pickerStyle(.segmented)
            .onChange(of: chatTab) { _, nextKind in
                selectDraftForTab(nextKind)
                login = .null
                notice = nil
                noticeIsWarning = false
            }

            if chatTab == "api" {
                apiConnectionsContent
            } else {
                subscriptionContent(kind: chatTab)
            }
        } header: {
            Text(i18n.t("mobile.models.chat_sources_section"))
        } footer: {
            Text(i18n.t("mobile.models.chat_sources_desc"))
        }
    }

    @ViewBuilder
    private func subscriptionContent(kind: String) -> some View {
        let label = kind == "codex" ? "Codex" : "Grok"
        let list = entries.filter { $0["kind"].stringValue == kind }
        let localAvailable = (data["localSubscriptions"]["sources"].array ?? []).contains { $0["kind"].stringValue == kind && $0["available"].bool == true }
        let hasLocalConn = list.contains { $0["authMode"].stringValue == "\(kind)-local" }

        if list.isEmpty {
            subscriptionSetup(kind: kind, label: label, localAvailable: localAvailable)
        } else {
            let activeConn = list.first { $0["id"] == draft["id"] } ?? list[0]
            let isLocal = activeConn["authMode"].stringValue == "\(kind)-local"
            subscriptionIdentity(activeConn, choices: list, isLocal: isLocal)
            if isLocal || (localAvailable && !hasLocalConn) {
                Text(i18n.t("mobile.protect.oauth.local_effect", ["label": label]))
                    .summonFont(.caption).foregroundStyle(.secondary)
            }
            subscriptionAuthorization(activeConn, kind: kind, label: label, isLocal: isLocal)
            subscriptionManagement(activeConn, kind: kind, label: label, canImport: localAvailable && !hasLocalConn)
            ModelConnectionAdvancedFields(entry: activeConn, selected: activeConn, presets: data["presets"].array ?? [], busy: busy,
                save: { payload in run { try await save(payload) } },
                discover: { try await store.request(path: "/api/model-settings/connections/\(component(activeConn["id"]))/models?discover=1")["models"].array ?? [] })
                .id("sub-\(activeConn["id"].stringValue)-\(activeConn["model"].stringValue)")
        }
    }

    @ViewBuilder
    private func subscriptionSetup(kind: String, label: String, localAvailable: Bool) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(localAvailable ? i18n.t("mobile.models.local_sub_detected", ["label": label]) : i18n.t("mobile.models.sub_not_connected", ["label": label]))
                .summonFont(.subheadline)
            Text(localAvailable ? i18n.t("mobile.models.local_sub_reuse_desc") : i18n.t("mobile.models.sub_oauth_desc"))
                .summonFont(.caption)
                .foregroundStyle(.secondary)
        }
        if localAvailable {
            Button(i18n.t("mobile.models.import_local_one_tap", ["label": label])) {
                run {
                    data = try await store.request(path: "/api/model-settings/local/import", method: "POST", body: .object(["kind": .string(kind)]))
                    draft = entries.first { $0["id"].stringValue == data["importedId"].stringValue } ?? .null
                    notice = i18n.t("mobile.models.imported_local_notice", ["label": label])
                    try await store.refreshModelUsage(force: true)
                }
            }
            .disabled(busy)
            .accessibilityHint(Text(i18n.t("mobile.protect.oauth.local_effect", ["label": label])))
        }
        Button(localAvailable ? i18n.t("mobile.models.web_auth_other") : i18n.t("mobile.models.web_auth_label", ["label": label])) {
            run { try await quickStartOAuth(kind: kind) }
        }
        .disabled(busy)
    }

    @ViewBuilder
    private func subscriptionIdentity(_ activeConn: SummonJSONValue, choices list: [SummonJSONValue], isLocal: Bool) -> some View {
        if list.count > 1 {
            ForEach(Array(list.enumerated()), id: \.offset) { _, item in
                Button { draft = item; login = .null } label: {
                    HStack {
                        Text(item["name"].stringValue).foregroundStyle(.primary)
                        Spacer()
                        if isVisionUnsupported(item) { Text(i18n.t("mobile.models.text_only_short")).summonFont(.caption).foregroundStyle(SummonTheme.warn) }
                        if item["active"].bool == true { Text(i18n.t("mobile.protect.oauth.default")).summonFont(.caption).foregroundStyle(modelTint) }
                        if item["id"] == activeConn["id"] { Image(systemName: "checkmark").foregroundStyle(modelTint) }
                    }
                }
            }
        }
        HStack(spacing: 12) {
            ModelBrandImage(item: activeConn, size: 22)
            VStack(alignment: .leading, spacing: 3) {
                Text(activeConn["name"].stringValue).summonFont(.subheadline)
                Text(activeConn["identity"].string ?? (isLocal ? i18n.t("mobile.models.identity_local") : i18n.t("mobile.models.identity_oauth")))
                    .summonFont(.caption)
                    .foregroundStyle(.secondary)
            }
            Spacer()
            Text(activeConn["active"].bool == true ? i18n.t("mobile.protect.oauth.default") : (activeConn["configured"].bool == true ? i18n.t("mobile.protect.oauth.connected") : i18n.t("mobile.protect.oauth.pending")))
                .summonFont(.caption)
                .foregroundStyle(activeConn["configured"].bool == true ? modelTint : .orange)
        }
        if isVisionUnsupported(activeConn) {
            Text(i18n.t("mobile.models.text_only_warning"))
                .summonFont(.caption)
                .foregroundStyle(SummonTheme.warn)
        }
    }

    @ViewBuilder
    private func subscriptionAuthorization(_ activeConn: SummonJSONValue, kind: String, label: String, isLocal: Bool) -> some View {
        if isLocal {
            Button(i18n.t("mobile.models.resync_local", ["label": label])) {
                run {
                    data = try await store.request(path: "/api/model-settings/local/import", method: "POST", body: .object(["kind": .string(kind)]))
                    draft = entries.first { $0["id"].stringValue == data["importedId"].stringValue } ?? activeConn
                    notice = i18n.t("mobile.models.resynced_local_notice", ["label": label])
                    try await store.refreshModelUsage(force: true)
                }
            }
            .disabled(busy)
            .accessibilityHint(Text(i18n.t("mobile.protect.oauth.local_effect", ["label": label])))
        } else {
            Button(activeConn["configured"].bool == true ? i18n.t("protect.auth.oauth.reauthorize") : i18n.t("protect.auth.oauth.start")) {
                run { login = try await store.request(path: "/api/model-settings/connections/\(component(activeConn["id"]))/login", method: "POST", body: .object([:])) }
            }
            .disabled(busy)
        }
        if activeConn["configured"].bool == true {
            Button(i18n.t("models.test_connection")) {
                run {
                    let res = try await store.request(path: "/api/model-settings/connections/\(component(activeConn["id"]))/test", method: "POST", body: .object([:]))
                    let result = formatModelTestNotice(res, i18n: i18n)
                    notice = result.text
                    noticeIsWarning = result.isWarning
                    if let refreshed = (try? await store.request(path: "/api/model-settings")) {
                        data = refreshed
                        if let updated = entries.first(where: { $0["id"] == activeConn["id"] }) { draft = updated }
                    }
                }
            }
            .disabled(busy)
        }
    }

    @ViewBuilder
    private func subscriptionManagement(_ activeConn: SummonJSONValue, kind: String, label: String, canImport: Bool) -> some View {
        let isDefault = activeConn["active"].bool == true
        Button(isDefault ? i18n.t("mobile.models.unset_default") : i18n.t("mobile.models.set_default")) {
            run {
                data = try await store.request(path: "/api/model-settings/active", method: "POST", body: .object(["id": isDefault ? .null : activeConn["id"]]))
                try await store.refreshModelUsage(force: true)
            }
        }
        .disabled(busy)
        if canImport {
            Button(i18n.t("mobile.models.import_local_one_tap", ["label": label])) {
                run {
                    data = try await store.request(path: "/api/model-settings/local/import", method: "POST", body: .object(["kind": .string(kind)]))
                    draft = entries.first { $0["id"].stringValue == data["importedId"].stringValue } ?? activeConn
                    try await store.refreshModelUsage(force: true)
                }
            }
            .disabled(busy)
            .accessibilityHint(Text(i18n.t("mobile.protect.oauth.local_effect", ["label": label])))
        }
        Button(i18n.t("mobile.models.web_auth_other")) {
            run { try await quickStartOAuth(kind: kind) }
        }
        .disabled(busy)
        if !isDefault {
            Button(i18n.t("protect.models.remove.trigger"), role: .destructive) {
                pendingRemoveConnection = activeConn
            }
            .disabled(busy)
        }
    }

    @ViewBuilder
    private var apiConnectionsContent: some View {
        let list = entries.filter { $0["kind"].stringValue == "api" }
        if !list.isEmpty {
            ForEach(Array(list.enumerated()), id: \.offset) { _, item in
                Button { draft = item; login = .null } label: {
                    HStack(spacing: 10) {
                        ModelBrandImage(item: item, size: 20)
                        Text(item["name"].stringValue).foregroundStyle(.primary)
                        Spacer()
                        if isVisionUnsupported(item) { Text(i18n.t("mobile.models.text_only_short")).summonFont(.caption).foregroundStyle(SummonTheme.warn) }
                        if item["active"].bool == true { Text(i18n.t("common.default")).summonFont(.caption).foregroundStyle(modelTint) }
                        if item["configured"].bool == false { Text(i18n.t("mobile.models.missing_key")).summonFont(.caption).foregroundStyle(.orange) }
                        if item["id"] == draft["id"] { Image(systemName: "checkmark").foregroundStyle(modelTint) }
                    }
                }
            }
            Button(i18n.t("mobile.models.add_api")) {
                draft = .object(["kind": .string("api"), "name": .string(""), "provider": .string("openai-compatible"), "api": .string("openai-completions"), "baseUrl": .string(""), "model": .string("")])
                login = .null
            }
            .disabled(busy)
        }
        let apiDraft = draft["kind"].stringValue == "api" ? draft : .object(["kind": .string("api"), "name": .string(""), "provider": .string("openai-compatible"), "api": .string("openai-completions"), "baseUrl": .string(""), "model": .string("")])
        let apiSelected = list.first { $0["id"] == apiDraft["id"] } ?? .null
        if isVisionUnsupported(apiSelected) {
            Text(i18n.t("mobile.models.text_only_warning"))
                .summonFont(.caption)
                .foregroundStyle(SummonTheme.warn)
        }
        ModelApiCompactForm(entry: apiDraft, selected: apiSelected, presets: data["presets"].array ?? [], busy: busy,
            save: { payload in run { try await save(payload) } },
            test: {
                run {
                    let res = try await store.request(path: "/api/model-settings/connections/\(component(apiSelected["id"]))/test", method: "POST", body: .object([:]))
                    let result = formatModelTestNotice(res, i18n: i18n)
                    notice = result.text
                    noticeIsWarning = result.isWarning
                    if let refreshed = (try? await store.request(path: "/api/model-settings")) {
                        data = refreshed
                        if let updated = entries.first(where: { $0["id"] == apiSelected["id"] }) { draft = updated }
                    }
                }
            },
            setDefault: { id in
                run {
                    data = try await store.request(path: "/api/model-settings/active", method: "POST", body: .object(["id": id]))
                    try await store.refreshModelUsage(force: true)
                }
            },
            remove: {
                pendingRemoveConnection = apiSelected
            },
            discover: { try await store.request(path: "/api/model-settings/connections/\(component(apiSelected["id"]))/models?discover=1")["models"].array ?? [] })
            .id("api-\(apiDraft["id"].stringValue)-\(apiSelected["configured"].bool == true)")
    }

    private var workEnginesSection: some View {
        Section {
            let sorted = sortSwiftEngines(engines)
            if sorted.isEmpty {
                Text(i18n.t("mobile.models.no_tools_detected")).foregroundStyle(.secondary).summonFont(.caption)
            }
            ForEach(Array(sorted.enumerated()), id: \.offset) { _, eng in
                let engID = eng["id"].stringValue
                let engName = eng["name"].stringValue
                let isEnabled = eng["enabled"].bool == true
                let isAvailable = eng["available"].bool == true
                let runtimeError = eng["runtime_error"].stringValue
                let statusText: String = {
                    if isAvailable { return eng.staminaLabel(i18n) }
                    if !isEnabled { return i18n.t("common.disabled") }
                    return !runtimeError.isEmpty ? i18n.t("mobile.models.tool_reauth") : i18n.t("mobile.models.tool_no_cli")
                }()
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 10) {
                        ModelBrandImage(item: .object(["role": .string("executor"), "id": .string(engID), "kind": .string(engID)]), size: 22)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(engName).summonFont(.subheadline)
                            Text(statusText).summonFont(.caption).foregroundStyle(isAvailable ? modelTint : .secondary)
                        }
                        Spacer()
                        Menu(i18n.t("mobile.models.actions_menu")) {
                            Button(isEnabled ? i18n.t("common.disable") : i18n.t("common.enable")) {
                                run {
                                    _ = try await store.request(path: "/api/engines/\(SummonAPIClient.component(engID))", method: "PATCH", body: .object(["enabled": .bool(!isEnabled)]))
                                    try await reload()
                                    notice = i18n.t("mobile.models.tool_toggled_notice", [
                                        "state": isEnabled ? i18n.t("common.disabled") : i18n.t("common.enabled"),
                                        "name": engName,
                                    ])
                                }
                            }
                            Button(i18n.t("mobile.models.self_check")) {
                                run {
                                    let result = try await store.request(path: "/api/engines/\(SummonAPIClient.component(engID))/check", method: "POST", body: .object(["wake": .bool(true)]))
                                    notice = result["background"].bool == true
                                        ? i18n.t("mobile.models.self_check_started", ["name": engName])
                                        : i18n.t("mobile.models.self_check_probed", ["name": engName])
                                }
                            }
                        }
                        .disabled(busy)
                    }
                    if !runtimeError.isEmpty {
                        Text(runtimeError).summonFont(.caption).foregroundStyle(.orange)
                    }
                }
                .padding(.vertical, 2)
            }
            if !discoveredTools.isEmpty {
                let names = discoveredTools.prefix(12).compactMap { $0["name"].string ?? $0["id"].string }.joined(separator: " · ")
                if !names.isEmpty {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(i18n.t("mobile.models.ambient_tools_label")).summonFont(.caption).foregroundStyle(.secondary)
                        Text(names).summonFont(.caption).foregroundStyle(.primary)
                    }
                }
            }
            Button(i18n.t("mobile.models.redetect_tools")) {
                run { try await reload(); notice = i18n.t("mobile.models.redetected_notice") }
            }
            .disabled(busy)
        } header: {
            Text(i18n.t("mobile.models.tools_section"))
        } footer: {
            Text(i18n.t("mobile.models.tools_desc"))
        }
    }

    private var hostExperienceSection: some View {
        Section {
            TextEditor(text: $hostExperienceText)
                .frame(minHeight: 110)
                .summonFont(.footnote)
                .disabled(busy || !hostExperienceLoaded)
            HStack {
                Text(i18n.t("mobile.playbook.char_limit", ["count": "\(hostExperienceText.count)", "max": "6000"]))
                    .summonFont(.caption2)
                    .foregroundStyle(hostExperienceText.count > 6000 ? SummonTheme.warn : .secondary)
                Spacer()
                Button(i18n.t("mobile.models.save_host_exp")) {
                    run {
                        var body: [String: SummonJSONValue] = ["content": .string(hostExperienceText)]
                        if let mtime = hostExperienceMtimeMs { body["expected_mtime_ms"] = .number(mtime) }
                        let saved = try await store.request(path: "/api/host-experience", method: "PUT", body: .object(body))
                        let content = saved["content"].stringValue
                        hostExperienceText = content
                        hostExperienceSavedText = content
                        hostExperienceMtimeMs = saved["mtime_ms"].double ?? 0
                        hostExperienceLoaded = true
                        notice = content.isEmpty ? i18n.t("mobile.models.host_exp_cleared") : i18n.t("mobile.models.host_exp_saved")
                    }
                }
                .disabled(busy || !hostExperienceLoaded)
            }
        } header: {
            Text(i18n.t("mobile.models.host_exp_title"))
        } footer: {
            Text(i18n.t("mobile.models.host_exp_desc"))
        }
    }

    private func component(_ value: SummonJSONValue) -> String { SummonAPIClient.component(value.stringValue) }

    private func selectDraftForTab(_ kind: String) {
        let list = entries.filter { $0["kind"].stringValue == kind }
        if let chosen = list.first(where: { $0["active"].bool == true }) ?? list.first {
            draft = chosen
        } else if kind == "api" {
            draft = .object(["kind": .string("api"), "name": .string(""), "provider": .string("openai-compatible"), "api": .string("openai-completions"), "baseUrl": .string(""), "model": .string("")])
        } else {
            draft = .null
        }
    }

    private func run(_ action: @escaping @MainActor () async throws -> Void) {
        guard !busy else { return }
        Task {
            busy = true; error = nil; noticeIsWarning = false
            defer { busy = false }
            do { try await action() } catch {
                if !Task.isCancelled {
                    self.error = error.localizedDescription
                    if case SummonAPIError.http(422, _, let code) = error,
                       code == "vision_unsupported_for_chat" || code == "vision_probe_inconclusive" {
                        if let refreshed = (try? await store.request(path: "/api/model-settings")) {
                            self.data = refreshed
                            if let currentID = self.draft["id"].string,
                               let updated = self.entries.first(where: { $0["id"].string == currentID }) {
                                self.draft = updated
                            }
                        }
                    } else if case SummonAPIError.http(409, _, _) = error {
                        await reloadHostExperience(preserveDirty: false)
                    }
                }
            }
        }
    }

    private func reloadHostExperience(preserveDirty: Bool) async {
        guard let exp = try? await store.request(path: "/api/host-experience") else { return }
        let content = exp["content"].stringValue
        let dirty = hostExperienceLoaded && hostExperienceText != hostExperienceSavedText
        if preserveDirty && dirty {
            return
        }
        hostExperienceMtimeMs = exp["mtime_ms"].double ?? 0
        hostExperienceSavedText = content
        hostExperienceText = content
        hostExperienceLoaded = true
    }

    private func reloadEnginesOnly() async throws {
        if let res = (try? await store.request(path: "/api/engines")) {
            if let items = res["items"].array { engines = items }
            if let discovered = res["discovered"].array { discoveredTools = discovered }
        }
        await reloadHostExperience(preserveDirty: false)
    }

    private func reload() async throws {
        data = try await store.request(path: "/api/model-settings")
        try await reloadEnginesOnly()
        if draft.object == nil {
            if let active = entries.first(where: { $0["active"].bool == true }) ?? entries.first {
                chatTab = active["kind"].stringValue.isEmpty ? "api" : active["kind"].stringValue
                draft = active
            } else {
                let local = data["localSubscriptions"]["sources"].array ?? []
                if local.contains(where: { $0["kind"].stringValue == "codex" && $0["available"].bool == true }) { chatTab = "codex" }
                else if local.contains(where: { $0["kind"].stringValue == "grok" && $0["available"].bool == true }) { chatTab = "grok" }
                else { chatTab = "api" }
                selectDraftForTab(chatTab)
            }
        } else if let currentID = draft["id"].string, let refreshed = entries.first(where: { $0["id"].string == currentID }) {
            draft = refreshed
        }
        try await store.refreshModelUsage()
    }

    private func quickStartOAuth(kind: String) async throws {
        let count = entries.filter { $0["kind"].stringValue == kind }.count
        let baseName = kind == "codex" ? i18n.t("mobile.models.codex_sub") : i18n.t("mobile.models.grok_sub")
        let name = count > 0 ? "\(baseName) \(count + 1)" : baseName
        let defaultModel = kind == "codex" ? "gpt-6.1-terra" : "grok-4.7"
        try await save(.object(["kind": .string(kind), "name": .string(name), "model": .string(defaultModel)]))
    }

    private func save(_ payload: SummonJSONValue) async throws {
        let ids = Set(entries.map { $0["id"].stringValue })
        data = try await store.request(path: "/api/model-settings/connections", method: "POST", body: payload)
        guard let entry = entries.first(where: { payload["id"].string != nil ? $0["id"] == payload["id"] : !ids.contains($0["id"].stringValue) }) else { return }
        chatTab = entry["kind"].stringValue.isEmpty ? chatTab : entry["kind"].stringValue
        draft = entry
        if entry["kind"].stringValue != "api", entry["configured"].bool != true {
            login = try await store.request(path: "/api/model-settings/connections/\(component(entry["id"]))/login", method: "POST", body: .object([:]))
        } else {
            notice = i18n.t("common.saved")
        }
        try await store.refreshModelUsage(force: true)
    }

    private func pollLogin() async {
        guard ["starting", "waiting"].contains(login["status"].stringValue) else { return }
        do {
            while !Task.isCancelled {
                try await Task.sleep(for: .seconds(2))
                let result = try await store.request(path: "/api/model-settings/connections/\(component(login["id"]))/login")
                login = result
                if !["starting", "waiting"].contains(result["status"].stringValue) {
                    if result["status"].stringValue == "completed" {
                        try await reload()
                        notice = i18n.t("mobile.models.sub_connected_notice")
                    }
                    break
                }
            }
        } catch { if !Task.isCancelled { self.error = error.localizedDescription } }
    }
}
