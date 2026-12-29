import SwiftUI

struct RoomWebhooksView: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    let roomID: String
    @State private var items: [SummonRoomWebhook] = []
    @State private var showCreate = false
    @State private var newName = ""
    @State private var newMode = "notify"
    @State private var newBotID = ""
    @State private var newPushApns = true
    @State private var newInstructions = ""
    @State private var editingItem: SummonRoomWebhook?
    @State private var editName = ""
    @State private var editMode = "notify"
    @State private var editBotID = ""
    @State private var editPushApns = true
    @State private var editInstructions = ""
    @State private var logsItem: SummonRoomWebhook?
    @State private var logs: [SummonWebhookLog] = []
    @State private var logsLoading = false
    @State private var createdToken: String?
    @State private var createdURL: String?
    @State private var createdCurl: String?
    @State private var createdBannerKey = "mobile.webhooks.created_once_banner"
    @State private var rotatingWebhook: SummonRoomWebhook?
    @State private var deletingWebhook: SummonRoomWebhook?
    @State private var notice: String?
    @State private var error: String?
    @State private var busy = false

    private var roomBots: [SummonBot] {
        store.room(id: roomID)?.members.compactMap { store.bot(id: $0) } ?? []
    }

    private func preferredURL(_ item: SummonRoomWebhook) -> String {
        item.preferredURL(fallbackBase: store.settings.baseURL)
    }

    private func sourceLabel(_ source: String?) -> String {
        switch source {
        case "hub": return i18n.t("mobile.webhooks.route_hub")
        case "hub_replay": return i18n.t("mobile.webhooks.route_replay")
        case "test": return i18n.t("mobile.webhooks.test")
        default: return i18n.t("mobile.webhooks.route_local")
        }
    }

    private func statusLabel(_ log: SummonWebhookLog) -> String {
        switch log.status {
        case "ok": return i18n.t("mobile.webhooks.log_ok")
        case "deduplicated": return i18n.t("mobile.webhooks.log_dedup")
        default: return i18n.t("mobile.webhooks.log_failed", ["code": log.error_code ?? "\(log.http_status ?? 0)"])
        }
    }

    var body: some View {
        List {
            if let error { Section { InlineError(message: error) } }
            if let notice {
                Section {
                    Text(notice).summonFont(.caption).foregroundStyle(.secondary)
                }
            }
            if let token = createdToken, let url = createdURL {
                Section(i18n.t(createdBannerKey)) {
                    Text(url).summonFont(.caption).textSelection(.enabled)
                    Text(token).summonFont(.caption).textSelection(.enabled)
                    if let curl = createdCurl, !curl.isEmpty {
                        Text(curl).summonFont(.caption2).foregroundStyle(.secondary).textSelection(.enabled)
                    }
                    HStack(spacing: 16) {
                        Button(i18n.t("mobile.webhooks.copy_short_url")) { UIPasteboard.general.string = url; notice = i18n.t("mobile.webhooks.copied_short_url") }
                        Button(i18n.t("mobile.webhooks.copy_token")) { UIPasteboard.general.string = token; notice = i18n.t("mobile.webhooks.copied_token") }
                        Button(i18n.t("common.close"), role: .cancel) { createdToken = nil; createdURL = nil; createdCurl = nil }
                    }
                }
            }
            Section(i18n.t("mobile.webhooks.section_count", ["count": items.count])) {
                if items.isEmpty {
                    Text(i18n.t("mobile.webhooks.empty")).foregroundStyle(.secondary)
                }
                ForEach(items) { item in
                    webhookRow(item)
                }
            }
        }
        .navigationTitle(i18n.t("mobile.webhooks.title"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    newPushApns = true
                    showCreate = true
                } label: { Image(systemName: "plus") }
                    .accessibilityLabel(i18n.t("mobile.webhooks.new_title"))
                    .disabled(!store.protocolReady)
            }
        }
        .task(id: store.protocolReady) { if store.protocolReady { await reload() } }
        .summonSheet(isPresented: $showCreate) {
            createWebhookSheet
        }
        .summonSheet(item: $editingItem) { item in
            editWebhookSheet(item)
        }
        .summonSheet(item: $logsItem) { item in
            deliveryLogSheet(item)
        }
    }

    @ViewBuilder
    private func webhookRow(_ item: SummonRoomWebhook) -> some View {
        let url = preferredURL(item)
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(item.name).summonFont(.subheadline, weight: .semibold)
                Spacer()
                Text(i18n.t(item.mode == "event" ? "mobile.webhooks.mode_event" : "mobile.webhooks.mode_notify"))
                    .summonFont(.caption2)
                    .foregroundStyle(.secondary)
            }
            Text(i18n.t("mobile.webhooks.status_triggers", [
                "status": i18n.t(item.enabled ? "common.enabled" : "common.disabled"),
                "count": item.trigger_count ?? 0,
            ]))
                .summonFont(.caption2)
                .foregroundStyle(.secondary)
            Text(url)
                .summonFont(.caption2)
                .foregroundStyle(.secondary)
                .textSelection(.enabled)
                .lineLimit(2)
            webhookActions(item, url: url)
            webhookManagement(item, url: url)
        }
        .padding(.vertical, 4)
    }

    @ViewBuilder
    private func webhookActions(_ item: SummonRoomWebhook, url: String) -> some View {
        HStack(spacing: 12) {
            Button(i18n.t(item.hub_url != nil ? "mobile.webhooks.copy_short_url" : "mobile.webhooks.copy_url")) {
                UIPasteboard.general.string = url
                notice = i18n.t("mobile.webhooks.copied_url")
            }
            .summonFont(.caption)
            Button(i18n.t("mobile.webhooks.test")) {
                guard !busy else { return }
                busy = true
                Task {
                    defer { busy = false }
                    do {
                        let res = try await store.testRoomWebhook(roomID, webhookID: item.id)
                        notice = i18n.t(res["mode"].string == "event" ? "mobile.webhooks.test_event_sent" : "mobile.webhooks.test_notify_sent")
                        await reload()
                    } catch { self.error = error.localizedDescription }
                }
            }
            .summonFont(.caption)
            Button(i18n.t("mobile.webhooks.logs")) {
                logsItem = item
                logs = []
                logsLoading = true
                Task {
                    defer { logsLoading = false }
                    do { logs = try await store.fetchRoomWebhookLogs(roomID, webhookID: item.id) }
                    catch { self.error = error.localizedDescription }
                }
            }
            .summonFont(.caption)
            Button(i18n.t("common.edit")) {
                editName = item.name
                editMode = item.mode
                editBotID = item.bot_id ?? ""
                editPushApns = item.push_apns ?? true
                editInstructions = item.instructions ?? ""
                editingItem = item
            }
            .summonFont(.caption)
        }
    }

    @ViewBuilder
    private func webhookManagement(_ item: SummonRoomWebhook, url: String) -> some View {
        HStack(spacing: 14) {
            Button(i18n.t("protect.webhook.rotate.trigger")) {
                rotatingWebhook = item
            }
            .summonFont(.caption)
            .confirmationDialog(
                i18n.t("protect.webhook.rotate.title"),
                isPresented: Binding(
                    get: { rotatingWebhook?.id == item.id },
                    set: { if !$0 && rotatingWebhook?.id == item.id { rotatingWebhook = nil } }
                ),
                titleVisibility: .visible
            ) {
                Button(i18n.t("protect.webhook.rotate.confirm"), role: .destructive) {
                    rotatingWebhook = nil
                    guard !busy else { return }
                    busy = true
                    Task {
                        defer { busy = false }
                        do {
                            let res = try await store.updateRoomWebhook(roomID, webhookID: item.id, rotate: true)
                            createdBannerKey = "mobile.webhooks.rotated_once_banner"
                            createdToken = res["token"].string
                            createdURL = res["hub_url"].string ?? url
                            createdCurl = res["curl_example"].string
                            await reload()
                        } catch { self.error = error.localizedDescription }
                    }
                }
                Button(i18n.t("protect.webhook.rotate.cancel"), role: .cancel) { rotatingWebhook = nil }
            } message: {
                Text(i18n.t("protect.webhook.rotate.body"))
            }
            Button(i18n.t(item.enabled ? "common.disable" : "common.enable")) {
                Task {
                    do { try await store.toggleRoomWebhook(roomID, webhookID: item.id, enabled: !item.enabled); await reload() }
                    catch { self.error = error.localizedDescription }
                }
            }
            .summonFont(.caption)
            Button(i18n.t("protect.webhook.delete.trigger"), role: .destructive) {
                deletingWebhook = item
            }
            .summonFont(.caption)
            .confirmationDialog(
                i18n.t("protect.webhook.delete.title"),
                isPresented: Binding(
                    get: { deletingWebhook?.id == item.id },
                    set: { if !$0 && deletingWebhook?.id == item.id { deletingWebhook = nil } }
                ),
                titleVisibility: .visible
            ) {
                Button(i18n.t("protect.webhook.delete.confirm"), role: .destructive) {
                    deletingWebhook = nil
                    Task {
                        do { try await store.deleteRoomWebhook(roomID, webhookID: item.id); await reload() }
                        catch { self.error = error.localizedDescription }
                    }
                }
                Button(i18n.t("protect.webhook.delete.cancel"), role: .cancel) { deletingWebhook = nil }
            } message: {
                Text(i18n.t("protect.webhook.delete.body"))
            }
        }
    }

    @ViewBuilder
    private var createWebhookSheet: some View {
        NavigationStack {
            Form {
                TextField(i18n.t("mobile.webhooks.name_placeholder"), text: $newName)
                Picker(i18n.t("mobile.guide.mode"), selection: $newMode) {
                    Text(i18n.t("mobile.webhooks.mode_notify_full")).tag("notify")
                    Text(i18n.t("mobile.webhooks.mode_event_full")).tag("event")
                }
                Picker(i18n.t("mobile.webhooks.target_bot_label"), selection: $newBotID) {
                    Text(i18n.t("common.default")).tag("")
                    ForEach(roomBots) { bot in Text(bot.name).tag(bot.id) }
                }
                if newMode == "notify" {
                    Toggle(i18n.t("mobile.webhooks.push_toggle"), isOn: $newPushApns)
                } else {
                    TextField(i18n.t("mobile.webhooks.instructions_placeholder"), text: $newInstructions, axis: .vertical).lineLimit(2...5)
                }
            }
            .scrollContentBackground(.hidden)
            .navigationTitle(i18n.t("mobile.webhooks.new_title"))
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(i18n.t("common.cancel")) { showCreate = false } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(i18n.t("common.create")) {
                        guard !busy else { return }
                        busy = true
                        Task {
                            defer { busy = false }
                            do {
                                let res = try await store.createRoomWebhook(roomID, name: newName.trimmingCharacters(in: .whitespacesAndNewlines), mode: newMode, botID: newBotID.isEmpty ? nil : newBotID, pushApns: newPushApns, instructions: newInstructions)
                                createdBannerKey = "mobile.webhooks.created_once_banner"
                                createdToken = res["token"].string
                                let fallbackPath = res["short_path"].string ?? res["ingest_path"].string ?? ""
                                let base = store.settings.baseURL.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
                                createdURL = res["hub_url"].string ?? (base.isEmpty ? fallbackPath : base + fallbackPath)
                                createdCurl = res["curl_example"].string
                                newName = ""; newInstructions = ""; showCreate = false
                                await reload()
                            } catch { self.error = error.localizedDescription }
                        }
                    }
                    .disabled(busy || newName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }
    }

    @ViewBuilder
    private func editWebhookSheet(_ item: SummonRoomWebhook) -> some View {
        NavigationStack {
            Form {
                TextField(i18n.t("common.name"), text: $editName)
                Picker(i18n.t("mobile.guide.mode"), selection: $editMode) {
                    Text(i18n.t("mobile.webhooks.mode_notify_full")).tag("notify")
                    Text(i18n.t("mobile.webhooks.mode_event_full")).tag("event")
                }
                Picker(i18n.t("mobile.webhooks.target_bot_label"), selection: $editBotID) {
                    Text(i18n.t("common.default")).tag("")
                    ForEach(roomBots) { bot in Text(bot.name).tag(bot.id) }
                }
                if editMode == "notify" {
                    Toggle(i18n.t("mobile.webhooks.push_toggle"), isOn: $editPushApns)
                } else {
                    TextField(i18n.t("mobile.webhooks.instructions_placeholder"), text: $editInstructions, axis: .vertical).lineLimit(2...5)
                }
            }
            .scrollContentBackground(.hidden)
            .navigationTitle(i18n.t("mobile.webhooks.edit_title"))
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(i18n.t("common.cancel")) { editingItem = nil } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(i18n.t("common.save")) {
                        guard !busy else { return }
                        busy = true
                        Task {
                            defer { busy = false }
                            do {
                                _ = try await store.updateRoomWebhook(
                                    roomID,
                                    webhookID: item.id,
                                    name: editName.trimmingCharacters(in: .whitespacesAndNewlines),
                                    mode: editMode,
                                    botID: editBotID.isEmpty ? nil : editBotID,
                                    includeBotID: true,
                                    pushApns: editPushApns,
                                    instructions: editInstructions
                                )
                                editingItem = nil
                                notice = i18n.t("mobile.webhooks.saved_notice")
                                await reload()
                            } catch { self.error = error.localizedDescription }
                        }
                    }
                    .disabled(busy || editName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }
    }

    @ViewBuilder
    private func deliveryLogSheet(_ item: SummonRoomWebhook) -> some View {
        NavigationStack {
            List {
                if logsLoading && logs.isEmpty {
                    ProgressView()
                } else if logs.isEmpty {
                    Text(i18n.t("mobile.webhooks.no_logs")).foregroundStyle(.secondary)
                } else {
                    ForEach(logs) { log in
                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                Text("\(sourceLabel(log.source)) · \(statusLabel(log))")
                                    .summonFont(.caption, weight: .semibold)
                                Spacer()
                                if let at = log.at {
                                    Text(at).summonFont(.caption2).foregroundStyle(.secondary)
                                }
                            }
                            if let queued = log.queued_at, !queued.isEmpty {
                                Text(i18n.t("mobile.webhooks.queued_at", ["time": queued])).summonFont(.caption2).foregroundStyle(.secondary)
                            }
                            if let errMsg = log.error_message, !errMsg.isEmpty {
                                Text(errMsg).summonFont(.caption2).foregroundStyle(.red)
                            }
                            if let preview = log.preview, !preview.isEmpty {
                                Text(preview).summonFont(.caption2).foregroundStyle(.secondary).lineLimit(3)
                            }
                        }
                        .padding(.vertical, 2)
                    }
                }
            }
            .navigationTitle(i18n.t("mobile.webhooks.logs_title", ["name": item.name]))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button(i18n.t("common.close")) { logsItem = nil } }
            }
        }
    }

    private func reload() async {
        do { items = try await store.fetchRoomWebhooks(roomID); error = nil }
        catch { self.error = error.localizedDescription }
    }
}
