import SwiftUI

private struct HubTarget: Codable, Hashable, Sendable {
    let source: String
    let part: String?
    let version: String
}

private struct HubTopic: Decodable, Sendable, Identifiable {
    let source: String
    let category: String
    let roomId: String?
    let title: String?
    let text: String?
    let detail: String?
    let cards: [SummonMessage]?
    let pending: SummonPendingPrompt?
    let idea: SummonJSONValue?
    let privateItem: Bool?
    let targets: [HubTarget]
    var id: [String] { [source] + targets.map { $0.part ?? $0.source } }
}

private struct HubPanel: Decodable, Sendable {
    var current: [HubTopic]?
    var questions: [HubTopic]?
    var history: [HubTopic]?
    var targets: [HubTarget]?
    var refreshAt: Double?
    var failed: Bool?
}

struct ChatHubDigest: View {
    @Environment(SummonStore.self) private var store
    @Environment(\.summonI18n) private var i18n
    @Environment(\.colorScheme) private var scheme
    let roomID: String
    @Binding var tab: String
    let onJumpRoom: ((String) -> Void)?
    let onReply: (String) -> Void
    @State private var panel = HubPanel()
    @State private var history: [HubTopic]?
    @State private var cleared = Set<HubTarget>()
    @State private var busy = false
    @State private var retry = 0
    @State private var error: String?
    private var tabs: [(String, String)] {
        [
            ("current", i18n.t("mobile.hub.tab_current")),
            ("question", i18n.t("mobile.hub.tab_question")),
            ("idea", i18n.t("mobile.hub.tab_idea")),
            ("relay", i18n.t("mobile.hub.tab_relay")),
            ("reminder", i18n.t("mobile.hub.tab_reminder")),
            ("history", i18n.t("mobile.hub.tab_history")),
        ]
    }

    private var revision: String {
        "\(store.hubDigestRevision)-\(store.protocolReady)-\(store.isConnected)-\(retry)"
    }
    private var current: [HubTopic] {
        (panel.current ?? []).filter { cleared.isDisjoint(with: $0.targets) }
    }
    private var rows: [HubTopic] {
        switch tab {
        case "history": return history ?? []
        case "question": return (panel.questions ?? []).filter { cleared.isDisjoint(with: $0.targets) }
        case "current": return current
        default: return current.filter { $0.category == tab }
        }
    }
    private var lines: [String] {
        guard let first = current.first else { return [] }
        let fallback = i18n.t("mobile.hub.summon_feed")
        let second = current.dropFirst().first?.text ?? first.detail ?? first.title ?? fallback
        return [first.text ?? first.title ?? fallback, second]
    }
    private var jump: ((String) -> Void)? {
        guard let onJumpRoom else { return nil }
        return { id in tab = ""; onJumpRoom(id) }
    }

    var body: some View {
        VStack(spacing: 0) {
            if let first = current.first {
                HStack(spacing: 8) {
                    Button { tab = "current" } label: {
                        HStack(spacing: 8) {
                            Image(systemName: "note.text").foregroundStyle(.teal)
                            VStack(alignment: .leading, spacing: 3) {
                                Text(lines[0]).font(.subheadline.weight(.semibold)).lineLimit(1)
                                    .foregroundStyle(first.category == "question" ? Color.orange : Color.primary)
                                Text(lines[1]).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                            }.frame(maxWidth: .infinity, alignment: .leading)
                            Image(systemName: "chevron.down").font(.caption2).foregroundStyle(.secondary)
                        }.contentShape(Rectangle())
                    }.buttonStyle(.plain).accessibilityHint(i18n.t("mobile.hub.expand_feed_a11y"))
                    Divider().frame(height: 22)
                    Button(i18n.t("mobile.hub.clear_all")) { dismiss(panel.targets ?? [], all: true) }
                        .font(.caption.weight(.medium)).buttonStyle(.plain).disabled(busy).fixedSize()
                }
                .padding(.horizontal, 12).padding(.vertical, 9)
                .background(scheme == .dark ? Color(white: 0.14) : Color(red: 1, green: 0.986, blue: 0.955),
                            in: RoundedRectangle(cornerRadius: 14))
                .overlay(RoundedRectangle(cornerRadius: 14).stroke(.orange.opacity(0.32)))
                .padding(.horizontal, 12).padding(.bottom, 6)
            }
        }
        .sheet(isPresented: Binding(get: { !tab.isEmpty }, set: { if !$0 { tab = "" } })) {
            sheetContent.presentationDetents([.medium, .large])
        }
        .task(id: revision) {
            guard store.protocolReady else { return }
            do {
                try await Task.sleep(for: .milliseconds(450))
                let response = try await load(history: false)
                try Task.checkCancellation()
                panel = response
                if let at = response.refreshAt {
                    let seconds = max(1, at / 1000 - Date().timeIntervalSince1970)
                    try await Task.sleep(for: .seconds(seconds))
                    retry += 1
                }
            } catch { if !Task.isCancelled { panel.failed = true } }
        }
        .alert(i18n.t("chat.feed_fallback"), isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
            Button(i18n.t("mobile.hub.ok")) { error = nil }
        } message: { Text(error ?? "") }
    }

    private var sheetContent: some View {
        VStack(spacing: 0) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(tabs, id: \.0) { key, label in
                        Button(label) { tab = key }.font(.subheadline.weight(.medium)).buttonStyle(.plain)
                            .padding(.horizontal, 11).padding(.vertical, 8)
                            .background(tab == key ? Color.secondary.opacity(0.14) : Color.clear, in: Capsule())
                    }
                }.padding(.horizontal)
            }.padding(.top, 20).padding(.bottom, 10)
            Divider()
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 14) {
                    if let error {
                        Button("\(error) · \(i18n.t("common.retry"))") { self.error = nil; retry += 1 }
                    } else if tab != "history" && panel.failed == true {
                        Button(i18n.t("mobile.hub.digest_retry")) { retry += 1 }
                    } else if tab == "history" ? history == nil : panel.current == nil {
                        ProgressView().frame(maxWidth: .infinity)
                    } else if rows.isEmpty {
                        Text(i18n.t("mobile.hub.empty_digest")).foregroundStyle(.secondary)
                    }
                    ForEach(rows) { row in
                        topic(row)
                        Divider()
                    }
                }.padding()
            }.id(tab)
            Divider()
            HStack {
                Text(i18n.t("mobile.hub.organized_by_summon")).foregroundStyle(.secondary)
                Spacer()
                if !current.isEmpty && !current.prefix(2).contains(where: { $0.privateItem == true }) {
                    Button(i18n.t("mobile.hub.quote")) {
                        let draft = store.draft(for: roomID)
                        let quote = lines.map { "> " + $0 }.joined(separator: "\n")
                        store.setDraft(quote + "\n\n" + draft, for: roomID)
                        tab = ""
                    }
                }
                Button(i18n.t("common.collapse")) { tab = "" }.padding(.leading)
            }.font(.subheadline).padding()
        }
        .background(SummonTheme.background)
        .task(id: "\(revision)-\(tab)") {
            guard tab == "history" else { return }
            do {
                let response = try await load(history: true)
                try Task.checkCancellation()
                history = response.history
            } catch { if !Task.isCancelled { self.error = i18n.t("mobile.hub.error_load_history") } }
        }
    }

    @ViewBuilder private func topic(_ row: HubTopic) -> some View {
        if let pending = row.pending, let roomID = row.roomId, let room = store.room(id: roomID) {
            HubQuestionBubbleRow(sourceRoom: room, pending: pending, onJumpRoom: jump, onError: { error = $0 })
        } else if let idea = row.idea {
            HubIdeaBubbleRow(idea: idea, onJumpRoom: jump, onError: { error = $0 })
        } else if tab != "history" && row.category == "relay" && row.privateItem != true {
            Text(row.title ?? "Summon").font(.subheadline.bold())
            Text(row.text ?? "").textSelection(.enabled)
            DisclosureGroup(i18n.t("mobile.hub.view_original")) { originals(row) }.font(.subheadline)
        } else {
            originals(row)
        }
        let targets = row.targets.filter { !cleared.contains($0) }
        if !targets.isEmpty {
            Button(i18n.t("mobile.hub.got_it")) { dismiss(targets) }.buttonStyle(.bordered).controlSize(.small)
                .disabled(busy).frame(maxWidth: .infinity, alignment: .trailing)
        }
    }

    private func originals(_ row: HubTopic) -> some View {
        ForEach(row.cards ?? []) { message in
            if let card = message.card {
                HubCardRow(message: message, card: card, roomID: roomID, onReply: {
                    tab = ""; onReply(message.id)
                }, onJumpRoom: jump, onError: { error = $0 }, inDigest: true)
            }
        }
    }

    private func load(history: Bool) async throws -> HubPanel {
        try await store.business(HubPanel.self, "/api/summon/digest", "POST",
                                 .object(["panel": .bool(true), "history": .bool(history)]))
    }

    private func dismiss(_ targets: [HubTarget], all: Bool = false) {
        guard !busy, !targets.isEmpty else { return }
        busy = true
        Task {
            defer { busy = false }
            do {
                struct Result: Decodable, Sendable { let hidden: [HubTarget] }
                let value = try JSONDecoder().decode(SummonJSONValue.self, from: JSONEncoder().encode(targets))
                let result = try await store.business(Result.self, "/api/summon/dismiss", "POST", .object(["targets": value]))
                cleared.formUnion(result.hidden)
                if all || (tab == "current" && current.isEmpty) { tab = "" }
                retry += 1
            } catch { self.error = i18n.t("mobile.hub.error_clear_failed") }
        }
    }
}
