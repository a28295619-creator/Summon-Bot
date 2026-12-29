import SwiftUI
import Foundation
import QuickLook

struct SummonReferencePicker: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    @Environment(\.dismiss) private var dismiss
    let roomID: String
    let onSelect: (SummonReference) -> Void
    @State private var files: [SummonJSONValue] = []
    @State private var fileID = ""
    @State private var error: String?

    var body: some View {
        NavigationStack {
            List {
                if let error { InlineError(message: error) }
                if files.isEmpty && error == nil { Text(i18n.t("mobile.resources.no_quotable_files")).foregroundStyle(.secondary) }
                ForEach(files, id: \.prettyPrinted) { file in
                    if let ref = SummonReference(file["ref"]) {
                        Button(file["path"].string ?? store.label(ref, using: i18n)) { onSelect(ref); dismiss() }
                    }
                }
                Section(i18n.t("mobile.resources.quote_by_id")) {
                    TextField(i18n.t("mobile.resources.file_id_label"), text: $fileID).textInputAutocapitalization(.never).autocorrectionDisabled()
                    Button(i18n.t("mobile.resources.attach_to_message")) {
                        onSelect(SummonReference(kind: "file", id: fileID.trimmingCharacters(in: .whitespacesAndNewlines)))
                        dismiss()
                    }.disabled(fileID.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
            .navigationTitle(i18n.t("mobile.resources.quote_file_title"))
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(i18n.t("common.cancel")) { dismiss() } } }
            .task {
                do { files = try await store.list("/api/files?room=" + SummonAPIClient.component(roomID)) }
                catch { if !Task.isCancelled { self.error = error.localizedDescription } }
            }
        }
    }
}

struct SummonReferenceView: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    let ref: SummonReference
    @State private var value = SummonJSONValue.null
    @State private var preview: URL?
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        switch ref.kind {
        case "file": SummonFileView(ref: ref)
        case "bot": BotDetailsView(botID: ref.id)
        case "room": RoomDetailsView(roomID: ref.id)
        case "workspace_file":
            List {
                if let error { InlineError(message: error) }
                if let fp = ref.filePath { LabeledContent(i18n.t("mobile.resources.workspace_path"), value: fp) }
                if let ws = ref.workspaceId, let fp = ref.filePath {
                    Button(i18n.t("mobile.resources.download_latest"), systemImage: "arrow.down.circle") {
                        Task {
                            busy = true; defer { busy = false }
                            do { preview = try await store.downloadWorkspaceFile(workspaceID: ws, path: fp); error = nil }
                            catch { self.error = error.localizedDescription }
                        }
                    }.disabled(busy || !store.protocolReady)
                }
            }
            .navigationTitle(store.label(ref, using: i18n))
            .quickLookPreview($preview)
        default:
            List {
                if let error { InlineError(message: error) }
                else if value == .null { ProgressView() }
                else if ref.kind == "session" || ref.kind == "conversation" {
                    let summary = executionReadableSummary(value, i18n: i18n)
                    LabeledContent(i18n.t("mobile.work.execution_short"), value: executionTitle(value, store: store, i18n: i18n))
                    if let status = value["status"].string {
                        LabeledContent(i18n.t("mobile.resources.status_label"), value: SummonFormat.status(status, i18n: i18n))
                    }
                    if !summary.isEmpty {
                        Section(i18n.t("mobile.resources.summary_section")) {
                            Text(summary).summonFont(.body).textSelection(.enabled)
                        }
                    }
                } else if ref.kind == "event" {
                    Text(store.name(for: value["senderId"].string ?? "platform"))
                    Text(value["content"].stringValue).textSelection(.enabled)
                    ForEach(value["mentions"].array ?? [], id: \.prettyPrinted) { id in
                        Text("@" + store.name(for: id.stringValue)).summonFont(.caption)
                    }
                } else if ref.kind == "call" {
                    let execStatus = value["result"]["status"].string ?? value["status"].string ?? "unknown"
                    let httpStatus = value["result"]["status"].int
                    let exitCode = value["result"]["exit_code"].int ?? value["result"]["native"]["exit_code"].int ?? value["result"]["output"]["exit_code"].int
                    let errCode = value["result"]["code"].string ?? value["result"]["output"]["code"].string
                    let errText = value["result"]["error"].string ?? value["result"]["output"]["error"].string
                    let outText = value["result"]["output"].string ?? value["result"]["output"]["text"].string ?? value["result"]["output"]["message"].string
                    LabeledContent(i18n.t("mobile.resources.tool_label"), value: value["tool"].string ?? "—")
                    LabeledContent(i18n.t("mobile.resources.status_label"), value: SummonFormat.status(execStatus, i18n: i18n))
                    if let httpStatus { LabeledContent(i18n.t("mobile.resources.http_status"), value: String(httpStatus)) }
                    if let exitCode { LabeledContent(i18n.t("mobile.resources.exit_code"), value: String(exitCode)) }
                    if let submitter = value["submitted_by"]["id"].string { LabeledContent(i18n.t("mobile.resources.submitted_by"), value: store.name(for: submitter)) }
                    if let targetRef = SummonReference(value["target"]) { LabeledContent(i18n.t("mobile.resources.target_label"), value: store.label(targetRef, using: i18n)) }
                    if errCode != nil || errText != nil {
                        LabeledContent(i18n.t("mobile.resources.error_info"), value: [errCode, errText].compactMap { $0 }.joined(separator: " · "))
                            .foregroundStyle(SummonTheme.warn)
                    }
                    if let outText, !outText.isEmpty {
                        Section(i18n.t("mobile.resources.result_summary")) {
                            Text(String(outText.prefix(2000))).font(.system(.footnote, design: .monospaced)).textSelection(.enabled)
                        }
                    }
                    DisclosureGroup(i18n.t("mobile.resources.view_raw_json")) {
                        Text(value.prettyPrinted).font(.system(.footnote, design: .monospaced)).textSelection(.enabled)
                    }
                } else { Text(value.prettyPrinted).font(.system(.footnote, design: .monospaced)).textSelection(.enabled) }
            }
            .navigationTitle(store.label(ref, using: i18n))
            .task(id: store.protocolReady) {
                guard store.protocolReady else { return }
                do { value = try await store.read(ref); error = nil }
                catch { if !Task.isCancelled { self.error = error.localizedDescription } }
            }
        }
    }
}

struct SummonFileView: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    let ref: SummonReference
    var room: SummonReference? = nil
    @State private var value = SummonJSONValue.null
    @State private var text = ""
    @State private var cursor: String?
    @State private var selectedRevision: Int?
    @State private var preview: URL?
    @State private var editor = false
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        List {
            if let error { InlineError(message: error) }
            if let path = value["path"].string { LabeledContent(i18n.t("composer.attach_file"), value: path) }
            if let revision = value["revision"].int {
                let latest = value["latest_revision"].int ?? revision
                LabeledContent(
                    i18n.t("mobile.resources.revision_label"),
                    value: revision == latest ? "v\(revision)" : i18n.t("mobile.resources.revision_historical", ["rev": String(revision), "latest": String(latest)])
                )
            }
            if let spaceKind = value["space"]["kind"].string {
                LabeledContent(
                    i18n.t("mobile.resources.scope_label"),
                    value: spaceKind == "bot" ? i18n.t("mobile.resources.scope_private") : (spaceKind == "room" ? i18n.t("mobile.resources.scope_room_shared") : spaceKind)
                )
            }
            let revisions = value["revisions"].array ?? []
            if revisions.count > 1 {
                Section(i18n.t("mobile.resources.revision_history")) {
                    ForEach(revisions, id: \.prettyPrinted) { rev in
                        if let r = rev["revision"].int {
                            let latest = value["latest_revision"].int ?? value["revision"].int ?? r
                            Button(i18n.t(r == latest ? "mobile.resources.revision_current_btn" : "mobile.resources.revision_hist_btn", ["rev": String(r)])) {
                                selectedRevision = (r == latest) ? nil : r
                                Task { await load() }
                            }.disabled(busy || r == value["revision"].int)
                        }
                    }
                }
            }
            let rawSources = value["sources"].array ?? []
            if !rawSources.isEmpty {
                Section(i18n.t("mobile.resources.sources_section")) {
                    ForEach(rawSources, id: \.prettyPrinted) { src in
                        if src["access"].string == "redacted" {
                            Text(i18n.t("mobile.resources.restricted_source", ["id": String(src["id"].stringValue.prefix(8))])).foregroundStyle(.secondary)
                        } else if let sref = SummonReference(src) {
                            NavigationLink(store.label(sref, using: i18n)) { SummonReferenceView(ref: sref) }
                        }
                    }
                }
            }
            if !text.isEmpty { Text(text).textSelection(.enabled) }
            if value["content_status"].string == "unavailable" { Text(i18n.t("mobile.resources.content_unavailable")).foregroundStyle(.secondary) }
            if cursor != nil { Button(i18n.t("mobile.resources.read_more_content")) { Task { await load(append: true) } }.disabled(busy) }
            if value["url"].string != nil {
                Button(i18n.t("chat.download_file"), systemImage: "arrow.down.circle") {
                    Task {
                        busy = true; defer { busy = false }
                        do {
                            if value["url"].string?.hasPrefix("/api/attachments/") == true {
                                let attachment = SummonAttachment(id: ref.id, name: value["name"].string ?? i18n.t("mobile.chat.attachment_default_name"),
                                                                  mimeType: value["mimeType"].string)
                                preview = try await store.attachmentFileURL(attachment)
                            } else { preview = try await store.downloadFile(id: ref.id, name: value["name"].string ?? i18n.t("room.tab.library"), revision: selectedRevision) }
                        } catch { self.error = error.localizedDescription }
                    }
                }.disabled(busy || !store.protocolReady)
            }
            if cursor == nil && value["path"].string != nil && value["content"].string != nil {
                Button(i18n.t("mobile.resources.edit_file"), systemImage: "pencil") { editor = true }.disabled(busy || !store.protocolReady)
            }
            if let room, let record = store.room(id: room.id) {
                let pinned = record.pins?.contains(ref) == true
                Button(i18n.t(pinned ? "room.unpin" : "mobile.resources.pin_in_group"), systemImage: "pin") {
                    Task {
                        do { try await store.setPin(ref, in: record, remove: pinned) }
                        catch { self.error = error.localizedDescription }
                    }
                }.disabled(busy || !store.protocolReady)
            }
        }
        .navigationTitle(value["name"].string ?? i18n.t("room.tab.library"))
        .quickLookPreview($preview)
        .task(id: store.protocolReady) { if store.protocolReady { await load() } }
        .refreshable { await load() }
        .summonSheet(isPresented: $editor, onDismiss: { Task { await load() } }) {
            SummonFileEditor(before: value, original: text)
        }
    }

    private func load(append: Bool = false) async {
        guard !busy else { return }
        busy = true; error = nil
        defer { busy = false }
        do {
            let previousRevision = value["revision"].int
            var queryItems: [String] = []
            if append, let cursor { queryItems.append("cursor=" + SummonAPIClient.component(cursor)) }
            if let rev = selectedRevision { queryItems.append("revision=\(rev)") }
            let base = ref.path ?? "/api/files/\(SummonAPIClient.component(ref.id))"
            let page = try await store.request(path: queryItems.isEmpty ? base : base + "?" + queryItems.joined(separator: "&"))
            if append && page["revision"].int != previousRevision {
                throw SummonAPIError.http(409, i18n.t("mobile.resources.err_file_revised"))
            }
            value = page; cursor = page["next_cursor"].string
            text = (append ? text : "") + (page["content"].string ?? "")
        } catch { if !Task.isCancelled { self.error = error.localizedDescription } }
    }
}
