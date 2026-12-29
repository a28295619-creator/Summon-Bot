import SwiftUI
import Foundation

enum ResourceSection: String, CaseIterable, Identifiable {
    case bots, executions, files, wakeups, connections
    var id: String { rawValue }
    func title(using i18n: SummonI18n = .active) -> String {
        switch self {
        case .bots: i18n.t("room.tab.members")
        case .executions: i18n.t("mobile.work.session_fallback")
        case .files: i18n.t("room.tab.library")
        case .wakeups: i18n.t("mobile.settings.wakeups_entry")
        case .connections: i18n.t("mobile.settings.engines_dirs_entry")
        }
    }
    var title: String { title(using: .active) }
    var symbol: String {
        switch self {
        case .bots: "person.2"
        case .executions: "terminal"
        case .files: "folder"
        case .wakeups: "clock"
        case .connections: "puzzlepiece.extension"
        }
    }
    var endpoint: String { self == .connections ? "/api/engines" : "/api/\(rawValue)" }
}

struct SummonProtocolNotice: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    let notice: String
    let needsUpdate: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            InlineError(message: notice)
            HStack {
                Button(i18n.t("common.reconnect")) { Task { await store.refresh() } }
                if needsUpdate {
                    Link(i18n.t("ios.update.open_testflight"), destination: SummonAppUpdater.testFlightURL)
                }
            }.summonFont(.caption)
        }.padding(.horizontal, 18).padding(.vertical, 5)
    }
}

struct SummonObjectList: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    let section: ResourceSection
    var space: SummonReference? = nil
    @State private var items: [SummonJSONValue] = []
    @State private var directories: [SummonJSONValue] = []
    @State private var loading = false
    @State private var error: String?
    @State private var editor: SummonEditorRoute?
    @State private var nextCursor: String?

    private var path: String {
        guard let space else { return section.endpoint }
        return section.endpoint + "?\(space.kind)=" + SummonAPIClient.component(space.id)
    }

    var body: some View {
        List {
            if let error { InlineError(message: error) }
            if loading && items.isEmpty { ProgressView() }
            resourceRows
            if items.isEmpty && !loading && section != .bots && section != .connections && section != .wakeups {
                Text(i18n.t("mobile.resources.no_records")).foregroundStyle(.secondary)
            }
        }
        .navigationTitle(section.title(using: i18n))
        .refreshable { await reload() }
        .task(id: store.protocolReady) { if store.protocolReady { await reload() } }
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Menu {
                    switch section {
                    case .bots: Button(i18n.t("mobile.bot.create_short")) { editor = .bot }
                    case .executions:
                        if space == nil { Button(i18n.t("mobile.resources.open_exec_session")) { editor = .execution } }
                    case .files: Button(i18n.t("mobile.resources.add_file")) { editor = .file }
                    case .wakeups: Button(i18n.t("mobile.resources.add_wakeup")) { editor = .wakeup(.null) }
                    case .connections:
                        Button(i18n.t("mobile.resources.register_dir")) { editor = .directory(.null) }
                    }
                    Button(i18n.t("common.refresh")) { Task { await reload() } }
                } label: { Image(systemName: "ellipsis.circle").accessibilityLabel(i18n.t("mobile.models.actions_menu")) }
                    .disabled(!store.protocolReady)
            }
        }
        .summonSheet(item: $editor, onDismiss: { Task { await reload() } }) { route in
            switch route {
            case .bot: CreateBotView { _ in editor = nil }
            case .execution: SummonExecutionEditor()
            case .file: SummonFileEditor(space: space)
            case .wakeup(let item): SummonWakeupEditor(item: item, space: space)
            case .directory(let item): SummonDirectoryEditor(item: item)
            }
        }
    }

    @ViewBuilder
    private var resourceRows: some View {
        switch section {
        case .bots:
            ForEach(store.bots) { bot in
                NavigationLink {
                    BotDetailsView(botID: bot.id)
                } label: {
                    HStack {
                        MemberAvatar(bot: bot, size: 35)
                        Text(bot.name)
                        Spacer()
                        Text(i18n.t(bot.isPaused ? "mobile.status.paused" : "mobile.status.active")).foregroundStyle(.secondary)
                    }
                }
            }
        case .executions:
            ForEach(items, id: \.prettyPrinted) { item in
                let summaryText = executionReadableSummary(item, i18n: i18n)
                VStack(alignment: .leading, spacing: 4) {
                    Text(executionTitle(item, store: store, i18n: i18n))
                    Text("\(SummonFormat.status(item["status"].stringValue, i18n: i18n)) · \(SummonFormat.status(item["control"]["state"].stringValue, i18n: i18n))")
                        .summonFont(.caption).foregroundStyle(.secondary)
                    if !summaryText.isEmpty {
                        Text(summaryText)
                            .summonFont(.caption2).foregroundStyle(.secondary).lineLimit(2)
                    }
                }
                .padding(.vertical, 2)
            }
            if nextCursor != nil {
                Button(i18n.t("mobile.panel.load_more_executions")) { Task { await reload(more: true) } }.disabled(loading)
            }
        case .files:
            ForEach(items, id: \.prettyPrinted) { item in
                if let ref = SummonReference(item["ref"]) {
                    NavigationLink(item["path"].string ?? store.label(ref, using: i18n)) { SummonFileView(ref: ref, room: space?.kind == "room" ? space : nil) }
                }
            }
        case .wakeups:
            wakeupSection(i18n.t("mobile.resources.wakeups_section"), items: items.filter { $0["rule"]["kind"].string != "room_base" })
            Section {
                Text(i18n.t("mobile.resources.wakeups_footer"))
                    .summonFont(.footnote).foregroundStyle(.secondary)
            }
        case .connections:
            connectionSections
        }
    }

    private func wakeupSection(_ title: String, items: [SummonJSONValue]) -> some View {
        Section(title) {
            if items.isEmpty { Text(i18n.t("mobile.resources.no_rules")).foregroundStyle(.secondary) }
            ForEach(items, id: \.prettyPrinted) { item in
                Button { editor = .wakeup(item) } label: {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(store.name(for: item["bot_id"].stringValue) + " · " + wakeupTitle(item["rule"], i18n: i18n))
                        Text(i18n.t(item["enabled"].bool == true ? "mobile.status.active" : "common.disabled")).summonFont(.caption).foregroundStyle(.secondary)
                    }
                }.disabled(!store.protocolReady)
            }
        }
    }

    private var connectionSections: some View {
        Group {
            Section(i18n.t("protect.billing.speed.target_engines")) {
                ForEach(items, id: \.prettyPrinted) { item in
                    let id = item["id"].stringValue
                    let enabled = item["enabled"].bool == true
                    let available = item["available"].bool == true
                    let statusText = i18n.t(available ? "mobile.models.tool_ready" : (!enabled ? "common.disabled" : "mobile.models.tool_no_cli"))
                    HStack {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("\(item["name"].string ?? id) · \(statusText)")
                            if let summary = item["summary"].string, !summary.isEmpty {
                                Text(summary).summonFont(.caption).foregroundStyle(.secondary)
                            }
                        }
                        Spacer()
                        Button(i18n.t("mobile.models.self_check")) {
                            Task {
                                do {
                                    _ = try await store.request(path: "/api/engines/\(SummonAPIClient.component(id))/check", method: "POST", body: .object(["wake": .bool(true)]))
                                    await store.refresh()
                                } catch { self.error = error.localizedDescription }
                            }
                        }.disabled(!store.protocolReady || loading)
                        Button(i18n.t(enabled ? "common.disable" : "common.enable")) {
                            Task {
                                do {
                                    _ = try await store.request(path: "/api/engines/\(SummonAPIClient.component(id))", method: "PATCH", body: .object(["enabled": .bool(!enabled)]))
                                    await store.refresh()
                                    await reload()
                                } catch { self.error = error.localizedDescription }
                            }
                        }.disabled(!store.protocolReady || loading)
                    }
                }
            }
            Section(i18n.t("mobile.resources.exec_dir_section")) {
                ForEach(directories, id: \.prettyPrinted) { directory in
                    Button { editor = .directory(directory) } label: {
                        VStack(alignment: .leading) {
                            Text(directory["name"].stringValue)
                            Text(directory["path"].stringValue).summonFont(.caption).foregroundStyle(.secondary)
                        }
                    }.disabled(!store.protocolReady || directory["revision"].int == nil)
                }
            }
        }
    }

    private func reload(more: Bool = false) async {
        guard store.protocolReady, !loading else { return }
        loading = true; error = nil
        defer { loading = false }
        do {
            if section == .bots { await store.refresh(); return }
            if section == .executions {
                let page = try await store.executionPage(path, cursor: more ? nextCursor : nil)
                guard !Task.isCancelled else { return }
                items = (more ? items : []) + (page["items"].array ?? [])
                nextCursor = page["next_cursor"].string
            } else if section == .connections {
                async let enginesRes = store.request(path: "/api/engines")
                async let workspaces = store.list("/api/workspaces")
                let (e, w) = try await (enginesRes, workspaces)
                items = e["items"].array ?? []
                directories = w
            } else {
                items = try await store.list(path)
            }
        } catch { if !Task.isCancelled { self.error = error.localizedDescription } }
    }
}

private enum SummonEditorRoute: Identifiable {
    case bot, execution, file, wakeup(SummonJSONValue), directory(SummonJSONValue)
    var id: String {
        switch self {
        case .bot: "bot"
        case .execution: "execution"
        case .file: "file"
        case .wakeup(let item): "wakeup" + item["id"].stringValue
        case .directory(let item): "directory" + item["id"].stringValue
        }
    }
}

private func wakeupTitle(_ rule: SummonJSONValue, i18n: SummonI18n = .active) -> String {
    switch rule["kind"].string {
    case "room_base": return i18n.t(rule["mode"].string == "all" ? "mobile.resources.mode_all_messages" : "mobile.resources.mode_mentions")
    case "time":
        let dateStyle = Date.FormatStyle(date: .abbreviated, time: .shortened).locale(i18n.foundationLocale)
        let time = SummonDate.parse(rule["at"].string)?.formatted(dateStyle) ?? rule["at"].stringValue
        if let interval = rule["interval_ms"].int {
            return time + " · " + i18n.t("mobile.resources.every_minutes", ["minutes": Double(interval) / 60000])
        }
        return time
    default:
        return [rule["type"].string, rule["author"]["id"].string, rule["room"].string].compactMap { $0 }.joined(separator: " · ")
    }
}

private struct SummonExecutionEditor: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    @State private var directories: [SummonJSONValue] = []
    @State private var directory = ""
    @State private var input = ""
    @State private var clientID = SummonStore.newID()

    var body: some View {
        SummonEditorForm(title: i18n.t("mobile.resources.open_local_exec_title"), canSave: !input.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, load: {
            directories = (try? await store.list("/api/workspaces")) ?? []
        }, save: {
            var body: [String: SummonJSONValue] = [
                "engine": .string("exec"),
                "input": .object(["shell": .string(input)])
            ]
            if !directory.isEmpty { body["workspace"] = SummonReference(kind: "workspace", id: directory).json }
            _ = try await store.request(path: "/api/executions", method: "POST", body: .object(body), clientID: clientID)
        }) {
            Picker(i18n.t("mobile.resources.exec_dir_section"), selection: $directory) {
                Text(i18n.t("mobile.resources.default_dir")).tag("")
                ForEach(directories, id: \.prettyPrinted) { item in Text(item["name"].stringValue).tag(item["id"].stringValue) }
            }
            TextField(i18n.t("mobile.resources.shell_command"), text: $input, axis: .vertical).lineLimit(4...12).autocorrectionDisabled().textInputAutocapitalization(.never)
        }
        .onChange(of: directory) { _, _ in clientID = SummonStore.newID() }
        .onChange(of: input) { _, _ in clientID = SummonStore.newID() }
    }
}

private struct SummonEditorForm<Fields: View>: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    @Environment(\.dismiss) private var dismiss
    let title: String
    var canSave = true
    var workspaceAuthorization = false
    var load: (() async throws -> Void)? = nil
    let save: () async throws -> Void
    @ViewBuilder let fields: () -> Fields
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                fields()
                if let error { InlineError(message: error) }
            }
            .navigationTitle(title)
            .task {
                guard let load else { return }
                busy = true; defer { busy = false }
                do { try await load() }
                catch { if !Task.isCancelled { self.error = error.localizedDescription } }
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(i18n.t(workspaceAuthorization ? "protect.auth.oauth.cancel" : "common.cancel")) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(i18n.t(workspaceAuthorization ? "mobile.protect.oauth.save" : "common.save")) {
                        busy = true; error = nil
                        Task {
                            defer { busy = false }
                            do { try await save(); dismiss() }
                            catch { if !Task.isCancelled { self.error = error.localizedDescription } }
                        }
                    }.disabled(busy || !canSave || !store.protocolReady)
                }
            }
        }
    }
}

struct SummonFileEditor: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    var space: SummonReference? = nil
    var before = SummonJSONValue.null
    var original = ""
    @State private var selection: SummonReference?
    @State private var path = ""
    @State private var text = ""

    var body: some View {
        SummonEditorForm(title: i18n.t(before == .null ? "mobile.resources.add_file" : "mobile.resources.edit_file"),
                          canSave: selection != nil && !path.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, save: save) {
            if before == .null && space == nil {
                Picker(i18n.t("mobile.resources.file_space"), selection: $selection) {
                    Text(i18n.t("mobile.resources.choose_space")).tag(nil as SummonReference?)
                    ForEach(store.rooms) { room in Text(room.name).tag(Optional(SummonReference(kind: "room", id: room.id))) }
                    ForEach(store.bots) { bot in Text(i18n.t("mobile.resources.bot_private_files", ["name": bot.name])).tag(Optional(SummonReference(kind: "bot", id: bot.id))) }
                }
            }
            TextField(i18n.t("mobile.resources.file_path"), text: $path).autocorrectionDisabled().disabled(before != .null)
            TextField(i18n.t("mobile.resources.body_text"), text: $text, axis: .vertical).lineLimit(8...24)
        }
        .onAppear {
            selection = space ?? SummonReference(before["space"])
            path = before["path"].string ?? ""
            text = original
        }
    }

    private func save() async throws {
        guard let selection else { return }
        var body: [String: SummonJSONValue] = [
            "space": selection.json, "path": .string(path.trimmingCharacters(in: .whitespacesAndNewlines)), "content_or_source": .string(text)
        ]
        if let revision = before["revision"].int {
            body["revision"] = .number(Double(revision))
            body["sources"] = before["sources"].array.map(SummonJSONValue.array)
        }
        _ = try await store.request(path: "/api/files", method: "POST", body: .object(body), clientID: SummonStore.newID())
    }
}

private struct SummonWakeupEditor: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    let item: SummonJSONValue
    let space: SummonReference?
    @State private var botID = ""
    @State private var kind = "event"
    @State private var roomID = ""
    @State private var mode = "all"
    @State private var eventType = "message"
    @State private var authorID = ""
    @State private var referenceKind = ""
    @State private var referenceID = ""
    @State private var at = Date()
    @State private var interval = ""
    @State private var enabled = true

    private var rule: SummonJSONValue { item["rule"] }
    private var bots: [SummonBot] {
        if let room = store.room(id: roomID) {
            return store.bots.filter { room.members.contains($0.id) }
        }
        return store.bots
    }

    var body: some View {
        SummonEditorForm(title: i18n.t(item == .null ? "mobile.resources.add_wakeup" : "mobile.resources.edit_wakeup"), canSave: !botID.isEmpty, save: save) {
            if item == .null {
                Picker(i18n.t("mobile.resources.target_bot"), selection: $botID) {
                    Text(i18n.t("mobile.resources.choose_bot")).tag("")
                    ForEach(bots) { bot in Text(bot.name).tag(bot.id) }
                }
                Picker(i18n.t("mobile.resources.rule_type"), selection: $kind) {
                    Text(i18n.t("mobile.resources.type_event")).tag("event")
                    Text(i18n.t("mobile.resources.type_time")).tag("time")
                }
            }
            if kind == "room_base" {
                Picker(i18n.t("mobile.resources.watch_mode"), selection: $mode) {
                    Text(i18n.t("mobile.resources.mode_all_messages")).tag("all")
                    Text(i18n.t("mobile.resources.mode_mentions")).tag("mentions")
                }
            } else {
                Picker(i18n.t("mobile.resources.room_scope"), selection: $roomID) {
                    Text(i18n.t("mobile.resources.all_accessible_spaces")).tag("")
                    ForEach(store.rooms.filter { item == .null || $0.members.contains(botID) || $0.id == roomID }) { room in
                        Text(room.name).tag(room.id)
                    }
                }
                if kind == "time" {
                    DatePicker(i18n.t("mobile.resources.reminder_time"), selection: $at)
                    TextField(i18n.t("mobile.resources.repeat_minutes_optional"), text: $interval).keyboardType(.decimalPad)
                } else {
                    TextField(i18n.t("mobile.resources.event_type"), text: $eventType).autocorrectionDisabled()
                    Picker(i18n.t("mobile.resources.author_label"), selection: $authorID) {
                        Text(i18n.t("mobile.resources.any_author")).tag("")
                        Text(store.userDisplayName).tag("user")
                        ForEach(bots) { bot in Text(bot.name).tag(bot.id) }
                        if let saved = rule["author"]["id"].string, saved != "user", !bots.contains(where: { $0.id == saved }) {
                            Text(i18n.t("mobile.resources.current_author", ["id": saved])).tag(saved)
                        }
                    }
                    TextField(i18n.t("mobile.resources.ref_kind_optional"), text: $referenceKind).textInputAutocapitalization(.never).autocorrectionDisabled()
                    TextField(i18n.t("mobile.resources.ref_id_optional"), text: $referenceID).textInputAutocapitalization(.never).autocorrectionDisabled()
                }
            }
            Toggle(i18n.t("common.enable"), isOn: $enabled)
        }.onAppear {
            kind = rule["kind"].string ?? "event"
            roomID = rule["room"].string ?? rule["room"]["id"].string
                ?? (rule["scope"]["kind"].string == "room" ? rule["scope"]["id"].string : nil)
                ?? (item == .null && space?.kind == "room" ? space?.id : nil) ?? ""
            botID = item["bot_id"].string ?? (space?.kind == "bot" ? space?.id : nil) ?? bots.first?.id ?? ""
            mode = rule["mode"].string ?? "all"
            eventType = rule["type"].string ?? "message"
            authorID = rule["author"]["id"].string ?? ""
            referenceKind = rule["ref"]["kind"].stringValue
            referenceID = rule["ref"]["id"].stringValue
            at = SummonDate.parse(rule["at"].string) ?? Date()
            interval = rule["interval_ms"].int.map { String(Double($0) / 60_000) } ?? ""
            enabled = item["enabled"].bool ?? true
        }
        .onChange(of: roomID) { _, _ in
            if item == .null && !bots.contains(where: { $0.id == botID }) { botID = "" }
        }
    }

    private func save() async throws {
        var settings: [String: SummonJSONValue] = ["kind": .string(kind)]
        switch kind {
        case "room_base":
            settings["room"] = .string(roomID)
            settings["mode"] = .string(mode)
        case "time":
            settings["at"] = .string(ISO8601DateFormatter().string(from: at))
            if !interval.isEmpty {
                let stored = rule["interval_ms"].int
                let initial = stored.map { String(Double($0) / 60_000) }
                let milliseconds = initial == interval ? stored.map(Double.init) : Double(interval).map { ($0 * 60_000).rounded() }
                guard let milliseconds, milliseconds >= 1000, milliseconds <= 9_007_199_254_740_991 else {
                    throw SummonAPIError.http(0, i18n.t("mobile.resources.err_min_interval"))
                }
                settings["interval_ms"] = .number(milliseconds)
            }
            if !roomID.isEmpty { settings["scope"] = SummonReference(kind: "room", id: roomID).json }
            else if rule["scope"]["kind"].string != "room", rule["scope"].object != nil { settings["scope"] = rule["scope"] }
        default:
            settings["type"] = .string(eventType.trimmingCharacters(in: .whitespacesAndNewlines))
            if !roomID.isEmpty { settings["room"] = .string(roomID) }
            if !authorID.isEmpty {
                settings["author"] = authorID == rule["author"]["id"].string
                    ? rule["author"] : SummonReference(kind: authorID == "user" ? "user" : "bot", id: authorID).json
            }
            let type = referenceKind.trimmingCharacters(in: .whitespacesAndNewlines)
            let id = referenceID.trimmingCharacters(in: .whitespacesAndNewlines)
            guard type.isEmpty == id.isEmpty else { throw SummonAPIError.http(0, i18n.t("mobile.resources.err_ref_pair")) }
            if !type.isEmpty { settings["ref"] = SummonReference(kind: type, id: id).json }
        }
        var body: [String: SummonJSONValue] = ["bot": .string(botID), "event_or_time": .object(settings), "enabled": .bool(enabled)]
        if let id = item["id"].string, let revision = item["revision"].int {
            body["id"] = .string(id); body["revision"] = .number(Double(revision))
        }
        _ = try await store.request(path: "/api/wakeups", method: "POST", body: .object(body), clientID: SummonStore.newID())
    }
}

private struct SummonDirectoryEditor: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    let item: SummonJSONValue
    @State private var name = ""
    @State private var path = ""
    @State private var writable = false

    var body: some View {
        SummonEditorForm(title: i18n.t(item == .null ? "mobile.resources.register_dir" : "mobile.resources.edit_dir"), canSave: !name.isEmpty && !path.isEmpty, workspaceAuthorization: true, save: {
            var body: [String: SummonJSONValue] = ["name": .string(name.trimmingCharacters(in: .whitespacesAndNewlines)),
                "path": .string(path.trimmingCharacters(in: .whitespacesAndNewlines)), "write": .bool(writable)]
            if let id = item["id"].string, let revision = item["revision"].int {
                body["revision"] = .number(Double(revision))
                _ = try await store.request(path: "/api/workspaces/" + SummonAPIClient.component(id), method: "PATCH", body: .object(body))
            } else { _ = try await store.request(path: "/api/workspaces", method: "POST", body: .object(body)) }
        }) {
            TextField(i18n.t("mobile.resources.dir_name"), text: $name)
            TextField(i18n.t("mobile.resources.abs_path"), text: $path).autocorrectionDisabled().textInputAutocapitalization(.never)
            Toggle(i18n.t("protect.auth.oauth.workspace_write_label"), isOn: $writable)
        }.onAppear {
            name = item["name"].string ?? ""; path = item["path"].string ?? ""; writable = item["write"].bool ?? false
        }
    }
}
