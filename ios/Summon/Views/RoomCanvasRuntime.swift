import Foundation
import Observation

struct RoomCanvasRuntimeBundle: Decodable, Sendable {
    let version: Int
    let csp: String
    let sdkTemplate: String
    let workbenchHtml: String

    static let shared: RoomCanvasRuntimeBundle = {
        if let url = Bundle.main.url(forResource: "room-canvas-runtime", withExtension: "json"),
           let data = try? Data(contentsOf: url),
           let decoded = try? JSONDecoder().decode(RoomCanvasRuntimeBundle.self, from: data) {
            return decoded
        }
        return RoomCanvasRuntimeBundle(
            version: 1,
            csp: "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'unsafe-inline' blob:; img-src data: blob:; media-src blob:; font-src data: blob:; connect-src 'none'; form-action 'none';",
            sdkTemplate: "",
            workbenchHtml: ""
        )
    }()

    static func themeSnapshot(isDark: Bool, workbench: Bool) -> SummonJSONValue {
        let vars: [String: SummonJSONValue] = isDark
            ? [
                "--bg": .string("#0B0C10"),
                "--surface": .string("#181A22"),
                "--ink": .string("#EEF1F7"),
                "--ink-2": .string("#C6CCDA"),
                "--muted": .string("#98A1B2"),
                "--faint": .string("#6E7486"),
                "--line": .string("rgba(255,255,255,0.11)"),
                "--accent": .string("#7FC2A0"),
                "--hover": .string("rgba(255,255,255,0.06)"),
                "--summon-canvas-fab-bottom": .string("0px"),
            ]
            : [
                "--bg": .string("#F8F6F1"),
                "--surface": .string("#FFFFFF"),
                "--ink": .string("#1F1D1A"),
                "--ink-2": .string("#423E37"),
                "--muted": .string("#6B675E"),
                "--faint": .string("#989388"),
                "--line": .string("rgba(31,29,26,0.10)"),
                "--accent": .string("#5F7B6A"),
                "--hover": .string("rgba(31,29,26,0.04)"),
                "--summon-canvas-fab-bottom": .string("0px"),
            ]
        let language = SummonI18n.active
        var theme: [String: SummonJSONValue] = [
            "dark": .bool(isDark), "locale": .string(language.locale), "vars": .object(vars),
        ]
        if workbench {
            let prefix = "web.workbench."
            var strings: [String: SummonJSONValue] = [:]
            for key in SummonLanguageCatalog.shared.ordinaryKeys where key.hasPrefix(prefix) {
                strings[String(key.dropFirst(prefix.count))] = .string(language.t(key))
            }
            theme["workbenchStrings"] = .object(strings)
        }
        return .object(theme)
    }

    static func jsonLiteral(_ value: SummonJSONValue) -> String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.withoutEscapingSlashes]
        guard let data = try? encoder.encode(value),
              let raw = String(data: data, encoding: .utf8) else { return "{}" }
        return raw.replacingOccurrences(of: "</", with: "<\\/")
    }

    static func injectHTML(rawHtml: String, mountID: String, theme: SummonJSONValue) -> String {
        let bundle = shared
        let cspMeta = "<meta http-equiv=\"Content-Security-Policy\" content=\"\(bundle.csp)\">"
        let mountLiteral = jsonLiteral(.string(mountID))
        let themeLiteral = jsonLiteral(theme)
        let transportLiteral = "\"ios\""
        let sdkBody = bundle.sdkTemplate
            .replacingOccurrences(of: "__SUMMON_MOUNT_ID__", with: mountLiteral)
            .replacingOccurrences(of: "__SUMMON_TRANSPORT__", with: transportLiteral)
            .replacingOccurrences(of: "__SUMMON_INITIAL_THEME__", with: themeLiteral)
        let sdkTag = "<script>\n\(sdkBody)\n</script>"
        let hasViewport = rawHtml.range(of: "<meta[^>]+name\\s*=\\s*[\"']?viewport[\"']?", options: [.regularExpression, .caseInsensitive]) != nil
        let viewportMeta = hasViewport ? "" : "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1,viewport-fit=cover\">\n"
        if let headRange = rawHtml.range(of: "<head[^>]*>", options: [.regularExpression, .caseInsensitive]) {
            var updated = rawHtml
            let insertion = "\n\(viewportMeta)\(cspMeta)\n\(sdkTag)\n"
            updated.insert(contentsOf: insertion, at: headRange.upperBound)
            return updated
        }
        return "<!doctype html><html><head><meta charset=\"utf-8\">\n\(viewportMeta)\(cspMeta)\n\(sdkTag)\n</head><body>\(rawHtml)</body></html>"
    }
}

struct RoomCanvasFileItem: Codable, Equatable, Identifiable, Sendable {
    let name: String
    let path: String
    let mtime: Int64
    let size: Int64
    var id: String { name }
}

struct RoomCanvasHistoryItem: Codable, Equatable, Identifiable, Sendable {
    let name: String
    let path: String
    let mtime: Int64
    var id: String { path }
}

struct RoomCanvasUpdateNotice: Equatable, Sendable {
    let file: String
    let mtime: Int64
    let size: Int64
}

@MainActor
final class RoomCanvasPendingSend: Identifiable {
    let id: String
    let roomID: String
    let text: String
    let targetBotID: String
    let targetName: String
    let compact: Bool
    private var settled = false
    private let onResolve: (SummonJSONValue) -> Void
    private let onReject: (String, Int) -> Void

    init(
        id: String,
        roomID: String,
        text: String,
        targetBotID: String,
        targetName: String,
        compact: Bool,
        resolve: @escaping (SummonJSONValue) -> Void,
        reject: @escaping (String, Int) -> Void
    ) {
        self.id = id
        self.roomID = roomID
        self.text = text
        self.targetBotID = targetBotID
        self.targetName = targetName
        self.compact = compact
        self.onResolve = resolve
        self.onReject = reject
    }

    func resolve(_ value: SummonJSONValue) {
        guard !settled else { return }
        settled = true
        onResolve(value)
    }

    func reject(_ reason: String, status: Int = 0) {
        guard !settled else { return }
        settled = true
        onReject(reason, status)
    }
}

private struct RoomCanvasHomePref: Codable {
    let mode: String
    let file: String
}

private struct RoomCanvasBootSentinel: Codable {
    let file: String
    let state: String
    let at: Double
}

private struct RoomCanvasCachedPage: Codable, Sendable {
    let scope: String
    let file: String
    let mtime: Int64
    let size: Int64
    let html: String
}

@MainActor
@Observable
final class RoomCanvasController {
    let roomID: String

    private(set) var mode: String = "chat" // "chat" | "canvas"
    private(set) var activeFile: String = "index.html"
    private(set) var files: [RoomCanvasFileItem] = []
    private(set) var history: [RoomCanvasHistoryItem] = []
    private(set) var catalogChecked = false
    private(set) var catalogLoading = false
    private(set) var catalogError: String? = nil

    private(set) var mountID: String = ""
    // Only mountID grants access. The same view can finish drawing after revocation.
    private(set) var displayID = ""
    private(set) var painted = false
    // Keep only the displayed revision on the transition, even when the mount is retired.
    private struct Slide {
        let id = UUID()
        let outgoing: RoomCanvasUpdateNotice?
    }
    private var transition: Slide?
    var slide: UUID? { transition?.id }
    var returning: Bool { slide != nil && !isCanvasActive }
    var releasedDuringReturn: Bool { returning && transition?.outgoing != nil && displayID.isEmpty }
    private(set) var mountedHTML: String? = nil
    private(set) var mountedFile: String = ""
    private(set) var mountLoading = false
    private(set) var reloadPending = false
    private(set) var mountReady = false
    private var mountProgressKey: String = "mobile.canvas.loading_read"
    var mountProgressText: String { SummonI18n.active.t(mountProgressKey) }
    private(set) var crashNotice: String? = nil
    private(set) var updateAvailable: RoomCanvasUpdateNotice? = nil
    private(set) var pendingSend: RoomCanvasPendingSend? = nil
    private(set) var homeIsCanvas = false
    private(set) var homeFile: String = "index.html"
    private(set) var splitChatCollapsed = false
    private(set) var splitChatWidth: Double = 360
    private(set) var busyAction = false
    private(set) var toastMessage: String? = nil

    private enum CanvasDataRevision {
        case exact(Int64)
        case missing
    }

    @ObservationIgnored private var scopeKey: String = ""
    @ObservationIgnored private var preferenceKey = ""
    @ObservationIgnored private var probeAgain = false
    @ObservationIgnored private var probedStream = -1
    @ObservationIgnored private var probedFiles = -1
    @ObservationIgnored private var pendingOpen: (file: String, navigate: Bool)?
    @ObservationIgnored private var createRequested = false
    @ObservationIgnored private var actionTask: Task<Void, Never>?
    @ObservationIgnored private var historyTask: Task<Void, Never>?
    @ObservationIgnored private var coveredByDetails = false
    @ObservationIgnored private var themeDirty = false
    @ObservationIgnored private var dataDirty = false
    @ObservationIgnored var parkWebView: (() -> Bool)?
    @ObservationIgnored var hideWebView: (() -> Void)?
    @ObservationIgnored var resumeWebView: (() -> Bool)?
    @ObservationIgnored private var checkedAt: Date? = nil
    @ObservationIgnored private var failedAt: Date? = nil
    @ObservationIgnored private var mountedPage: RoomCanvasCachedPage?
    @ObservationIgnored private var mountedFromCache = false
    struct RPCResponse {
        let ok: Bool
        let result: SummonJSONValue?
        let binaryData: Data?
        let error: String?
        let status: Int

        init(_ ok: Bool, _ result: SummonJSONValue?, _ binaryData: Data?, _ error: String?, status: Int = 0) {
            self.ok = ok
            self.result = result
            self.binaryData = binaryData
            self.error = error
            self.status = status
        }
    }

    @MainActor
    private final class DataSignal {
        private var waiters: [CheckedContinuation<Void, Never>] = []
        private var done = false

        func wait() async {
            if done { return }
            await withCheckedContinuation { waiters.append($0) }
        }

        func finish() {
            done = true
            let pending = waiters
            waiters.removeAll()
            for waiter in pending { waiter.resume() }
        }
    }

    // A read batch shares one snapshot, but each SDK Promise has its own delivery receipt.
    @MainActor
    private final class DataRead {
        var tickets: Set<UInt64> = []
        var result: RPCResponse?
        let ready = DataSignal()
        let delivered = DataSignal()
        var revision: CanvasDataRevision?
    }

    @MainActor
    private final class DataWrite {
        var refresh: DataRead?
        let ticket: UInt64
        let delivered = DataSignal()
        var revision: CanvasDataRevision?
        init(ticket: UInt64) { self.ticket = ticket }
    }

    @MainActor
    private final class DataAccess {
        var through: UInt64? = 0
        var revision: CanvasDataRevision?
        var read: DataRead?
        var write: DataWrite?
    }
    @ObservationIgnored private var dataRevisions: [String: DataAccess] = [:]

    func clearDataAccess() {
        let accesses = dataRevisions.values
        dataRevisions.removeAll()
        for access in accesses {
            let read = access.read
            let write = access.write
            access.read = nil
            access.write = nil
            read?.ready.finish()
            read?.delivered.finish()
            write?.refresh?.ready.finish()
            write?.delivered.finish()
        }
    }

    @ObservationIgnored private var cachedRoomFiles: (fetchedAt: Date, items: [SummonJSONValue])? = nil
    @ObservationIgnored private var probeTask: Task<Void, Never>? = nil
    @ObservationIgnored private var retryTask: Task<Void, Never>? = nil
    @ObservationIgnored private var debounceProbeTask: Task<Void, Never>? = nil
    @ObservationIgnored private var loadTask: Task<Void, Never>? = nil
    @ObservationIgnored private var readyTimerTask: Task<Void, Never>? = nil
    @ObservationIgnored private var toastTask: Task<Void, Never>? = nil
    @ObservationIgnored private var isDarkSnapshot = false
    @ObservationIgnored private var languageSnapshot: SummonI18n?
    @ObservationIgnored private var mountedWorkbench = false
    @ObservationIgnored var pushEventToWebView: ((String, SummonJSONValue) -> Void)? = nil

    private let defaults = UserDefaults.standard
    private static let homePrefPrefix = "summon.canvas.home.v1."
    private static let sentinelPrefix = "summon.canvas.boot.v1."
    private static let splitCollapsedPrefix = "summon.canvas.collapsed.v1."
    private static let splitWidthKey = "summon.canvas.splitWidth.v1"

    init(roomID: String) {
        self.roomID = roomID
        let savedWidth = defaults.double(forKey: Self.splitWidthKey)
        if savedWidth >= 280 && savedWidth <= 560 {
            self.splitChatWidth = savedWidth
        }
    }

    var isCanvasActive: Bool { mode == "canvas" }
    var hasCanvasFiles: Bool { !files.isEmpty }

    func historyForActiveFile(_ file: String? = nil) -> [RoomCanvasHistoryItem] {
        let target = file ?? resolvedDefaultFile()
        let stem = target.replacingOccurrences(of: "\\.html?$", with: "", options: [.regularExpression, .caseInsensitive])
        let escaped = NSRegularExpression.escapedPattern(for: stem)
        let pattern = "^\(escaped)\\.\\d{4}-\\d{2}-\\d{2}T"
        return history.filter { $0.name.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil }
    }

    func resolvedDefaultFile(preferred: String? = nil) -> String {
        if !files.isEmpty {
            if let preferred, files.contains(where: { $0.name == preferred }) { return preferred }
            if files.contains(where: { $0.name == "index.html" }) { return "index.html" }
            return files[0].name
        }
        return preferred ?? "index.html"
    }

    private func storageKey(store: SummonStore) -> String {
        guard let room = store.room(id: roomID) else { return "" }
        let fields = [store.settings.storageKey, store.settings.hubUsername ?? "", store.activeNodeID ?? "",
                      roomID, store.roomWorkspaceID(for: room), room.room_workspace?.path ?? ""]
        return fields.map { "\($0.utf8.count):\($0)" }.joined()
    }

    private func computeScope(store: SummonStore) -> String {
        guard store.activeRoomID == roomID, let room = store.room(id: roomID),
              !room.isHub, !room.isArchived else { return "" }
        return storageKey(store: store) + "|\(room.room_workspace?.write != false)|\(store.historyEpoch ?? "")|\(store.connectionGeneration)|\(store.nodeGeneration)"
    }

    func lifecycleKey(store: SummonStore) -> String {
        computeScope(store: store) + "|\(store.protocolReady)|\(store.canvasStreamGeneration)|\(store.canvasStreamRevoked)"
    }

    func current(_ store: SummonStore) -> Bool {
        !store.canvasStreamRevoked && !scopeKey.isEmpty && scopeKey == computeScope(store: store)
    }

    func accepts(_ store: SummonStore, _ id: String) -> Bool {
        !id.isEmpty && id == mountID && isCanvasActive && !coveredByDetails && activeFile == mountedFile && current(store)
    }

    var confirmedEmpty: Bool { catalogChecked && catalogError == nil && files.isEmpty }

    func canDesign(_ store: SummonStore) -> Bool {
        current(store) && store.protocolReady && !busyAction && (hasCanvasFiles || confirmedEmpty)
    }

    private func loadHomePref(key: String) -> RoomCanvasHomePref? {
        guard let data = defaults.data(forKey: Self.homePrefPrefix + key) else { return nil }
        return try? JSONDecoder().decode(RoomCanvasHomePref.self, from: data)
    }

    private func saveHomePref(_ pref: RoomCanvasHomePref?, key: String) {
        if let pref, let data = try? JSONEncoder().encode(pref) {
            defaults.set(data, forKey: Self.homePrefPrefix + key)
        } else {
            defaults.removeObject(forKey: Self.homePrefPrefix + key)
        }
    }

    private func loadBootSentinel(key: String) -> RoomCanvasBootSentinel? {
        guard let data = defaults.data(forKey: Self.sentinelPrefix + key) else { return nil }
        return try? JSONDecoder().decode(RoomCanvasBootSentinel.self, from: data)
    }

    private func saveBootSentinel(_ sentinel: RoomCanvasBootSentinel?, key: String) {
        if let sentinel, let data = try? JSONEncoder().encode(sentinel) {
            defaults.set(data, forKey: Self.sentinelPrefix + key)
        } else {
            defaults.removeObject(forKey: Self.sentinelPrefix + key)
        }
    }

    func bootstrap(store: SummonStore, isDark: Bool) {
        guard !store.canvasStreamRevoked else { revoke(store); return }
        updateTheme(isDark: isDark)
        let nextScope = computeScope(store: store)
        guard !nextScope.isEmpty else {
            leaveRoom(store: store)
            return
        }
        if scopeKey != nextScope {
            leaveRoom(store: store)
            let skey = storageKey(store: store)
            scopeKey = nextScope
            preferenceKey = skey
            splitChatCollapsed = defaults.bool(forKey: Self.splitCollapsedPrefix + skey)
            let pref = loadHomePref(key: skey)
            homeIsCanvas = pref?.mode == "canvas"
            homeFile = pref?.file ?? "index.html"
            activeFile = homeIsCanvas ? homeFile : "index.html"
            if homeIsCanvas {
                if let sentinel = loadBootSentinel(key: skey), sentinel.state == "mounting", sentinel.file == homeFile {
                    saveBootSentinel(nil, key: skey)
                    crashNotice = SummonI18n.active.t("mobile.canvas.crash_recovered", ["file": homeFile])
                } else {
                    pendingOpen = (homeFile, false)
                }
            }
        }
        if store.protocolReady { probe(store: store, force: false) }
    }

    func updateTheme(isDark: Bool) {
        let language = SummonI18n.active
        guard isDarkSnapshot != isDark || language != languageSnapshot else { return }
        isDarkSnapshot = isDark
        languageSnapshot = language
        themeDirty = true
        flushEvents()
    }

    func notifyRoomDataChanged() {
        cachedRoomFiles = nil
        dataDirty = true
        flushEvents()
    }

    private func flushEvents() {
        guard isCanvasActive, !coveredByDetails, mountReady, let send = pushEventToWebView else { return }
        if themeDirty { send("theme.changed", RoomCanvasRuntimeBundle.themeSnapshot(isDark: isDarkSnapshot, workbench: mountedWorkbench)) }
        if dataDirty { send("data.changed", .object(["roomId": .string(roomID)])) }
        themeDirty = false
        dataDirty = false
    }

    private func catalogInvalidated(_ store: SummonStore) -> Bool {
        probedStream != store.canvasStreamGeneration || probedFiles != store.canvasFileGeneration
    }

    func handleStreamEvent(store: SummonStore, eventType: String) {
        cachedRoomFiles = nil
        guard current(store) else { return }
        // A file event may already be covered by a probe started before this observer ran.
        if eventType == "file" && !catalogInvalidated(store) { return }
        if catalogLoading && catalogInvalidated(store) { probeAgain = true; return }
        if debounceProbeTask != nil && eventType != "file" { return }
        debounceProbeTask?.cancel()
        let delayMs: UInt64 = eventType == "file" ? 250 : 700
        debounceProbeTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(delayMs))
            guard !Task.isCancelled, let self else { return }
            self.debounceProbeTask = nil
            // Ordinary chat traffic can join a running listing without starving it.
            if !self.catalogLoading || self.catalogInvalidated(store) { self.probe(store: store, force: true) }
        }
    }

    func probe(store: SummonStore, force: Bool) {
        guard current(store), store.protocolReady, !busyAction, let room = store.room(id: roomID) else { return }
        if catalogLoading {
            if force || catalogInvalidated(store) { probeAgain = true }
            return
        }
        if !force && !catalogInvalidated(store) {
            if let checkedAt, catalogError == nil, Date().timeIntervalSince(checkedAt) < 5.0 { return }
            if let failedAt, Date().timeIntervalSince(failedAt) < 2.0 { return }
        }
        debounceProbeTask?.cancel(); debounceProbeTask = nil
        retryTask?.cancel(); retryTask = nil
        probedStream = store.canvasStreamGeneration
        probedFiles = store.canvasFileGeneration
        catalogLoading = true
        let ws = store.roomWorkspaceID(for: room)
        probeTask = Task { [weak self] in
            guard let self else { return }
            defer {
                if !Task.isCancelled {
                    self.catalogLoading = false
                    self.probeTask = nil
                    if self.probeAgain {
                        self.probeAgain = false
                        self.probe(store: store, force: true)
                    }
                }
            }
            do {
                let pages = try await self.listPages(store, ws, "canvas")
                guard !Task.isCancelled, self.current(store) else { return }
                // Never consume a reload or publish even an empty listing from an older generation.
                if self.probeAgain || self.catalogInvalidated(store) { self.probeAgain = true; return }
                self.files = pages
                self.catalogError = nil
                self.failedAt = nil
                self.checkedAt = Date()
                self.catalogChecked = true
                let outgoing = self.returning ? self.transition?.outgoing : nil
                let displayedFile = outgoing?.file ?? self.mountedFile
                if !displayedFile.isEmpty {
                    if let item = pages.first(where: { $0.name == displayedFile }) {
                        if let outgoing {
                            if !self.displayID.isEmpty && (item.mtime != outgoing.mtime || item.size != outgoing.size) {
                                self.dispose(store: store)
                            }
                        } else if self.mountReady {
                            let changed = !self.matches(item)
                            if !self.isCanvasActive && changed {
                                self.discardPage(store)
                            } else if self.reloadPending {
                                self.refreshPage(store: store, download: changed)
                            } else {
                                self.updateAvailable = changed ? RoomCanvasUpdateNotice(file: item.name, mtime: item.mtime, size: item.size) : nil
                            }
                        }
                    } else {
                        self.discardPage(store)
                        self.clearDiskCache()
                    }
                }
                if !pages.contains(where: { $0.name == self.activeFile }) {
                    if self.returning { self.discardPage(store) }
                    self.crashNotice = nil
                    self.activeFile = self.resolvedDefaultFile()
                }
                let target = self.pendingOpen
                self.pendingOpen = nil
                if let target, pages.contains(where: { $0.name == target.file }) {
                    self.openCanvas(store: store, file: target.file, isDark: self.isDarkSnapshot, navigate: target.navigate)
                }
                if self.crashNotice != nil { self.fetchRecoveryHistory(store, ws) }
                if self.createRequested {
                    self.createRequested = false
                    if self.confirmedEmpty { self.createWorkbench(store, ws) }
                    else { self.showToast(SummonI18n.active.t("mobile.canvas.toast_already_exists")) }
                }
            } catch {
                guard !Task.isCancelled, self.current(store) else { return }
                if self.accessLost(error) {
                    self.revoke(store)
                } else {
                    if self.probeAgain || self.catalogInvalidated(store) { self.probeAgain = true; return }
                    self.createRequested = false
                    if self.reloadPending && self.catalogError == nil { self.showToast(SummonI18n.active.t("mobile.canvas.toast_catalog_retry")) }
                    self.catalogError = error.localizedDescription
                    self.failedAt = Date()
                    self.retryTask = Task { [weak self] in
                        try? await Task.sleep(for: .milliseconds(2500))
                        guard !Task.isCancelled else { return }
                        self?.probe(store: store, force: true)
                    }
                }
            }
        }
    }

    // Commit only a complete listing. A missing later page cannot prove an empty directory.
    private func listPages(_ store: SummonStore, _ ws: String, _ dir: String) async throws -> [RoomCanvasFileItem] {
        var result: [RoomCanvasFileItem] = []
        var seen = Set<String>()
        var cursor: String?
        while true {
            guard !Task.isCancelled, current(store) else { throw CancellationError() }
            let page: SummonJSONValue
            do {
                page = try await store.listWorkspaceDirectory(workspaceID: ws, directory: dir, cursor: cursor)
            } catch SummonAPIError.http(404, _, "ENOENT") where cursor == nil {
                return []
            }
            guard page["directory"].string == dir, page.object?["next_cursor"] != nil,
                  (page["ref"]["id"].string ?? ws) == ws,
                  let items = page["items"].array ?? page["entries"].array else { throw SummonAPIError.invalidResponse }
            for entry in items {
                guard let name = entry["name"].string else { throw SummonAPIError.invalidResponse }
                let kind = entry["kind"].string ?? entry["type"].string
                if kind == "directory" { continue }
                guard kind == "file", !name.contains("/"), !name.contains("\\"),
                      entry["path"].string == "\(dir)/\(name)" else { throw SummonAPIError.invalidResponse }
                let lower = name.lowercased()
                guard lower.hasSuffix(".htm") || lower.hasSuffix(".html") else { continue }
                guard let mtime = entry["mtime_ms"].int64, let size = entry["size"].int64 else { throw SummonAPIError.invalidResponse }
                result.append(RoomCanvasFileItem(name: name, path: "\(dir)/\(name)", mtime: mtime, size: size))
            }
            if page["next_cursor"] == .null { break }
            guard let next = page["next_cursor"].string, !next.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, !items.isEmpty,
                  seen.insert(next).inserted else { throw SummonAPIError.invalidResponse }
            cursor = next
        }
        return await Task.detached(priority: .userInitiated) { [result] in
            result.sorted { a, b in
                if a.name == "index.html" || b.name == "index.html" { return b.name != "index.html" }
                return a.name.localizedStandardCompare(b.name) == .orderedAscending
            }
        }.value
    }

    private func readHistory(_ store: SummonStore, _ ws: String) async throws -> [RoomCanvasHistoryItem] {
        let items = try await listPages(store, ws, "canvas/.history")
        return items.map { RoomCanvasHistoryItem(name: $0.name, path: $0.path, mtime: $0.mtime) }
            .sorted { $0.name > $1.name }
    }

    private func fetchRecoveryHistory(_ store: SummonStore, _ ws: String) {
        guard historyTask == nil, history.isEmpty else { return }
        historyTask = Task { [weak self] in
            guard let self else { return }
            defer { if !Task.isCancelled { self.historyTask = nil } }
            guard let snapshots = try? await self.readHistory(store, ws),
                  !Task.isCancelled, self.current(store), self.crashNotice != nil else { return }
            self.history = snapshots
        }
    }

    private func matches(_ item: RoomCanvasFileItem) -> Bool {
        guard let page = mountedPage else { return false }
        return page.scope == scopeKey && page.file == item.name && page.mtime == item.mtime && page.size == item.size
    }

    private func accessLost(_ error: Error) -> Bool {
        guard case SummonAPIError.http(let status, _, let code) = error else { return false }
        return status == 401 || status == 403 || code == "workspace_not_found" || code == "room_not_found"
    }

    private func revoke(_ store: SummonStore) {
        discardPage(store)
        files = []
        catalogChecked = false
        catalogError = SummonI18n.active.t("mobile.canvas.err_access_expired")
        checkedAt = nil
        pendingOpen = nil
        createRequested = false
        probeAgain = false
        actionTask?.cancel(); actionTask = nil
        historyTask?.cancel(); historyTask = nil
        probeTask?.cancel(); probeTask = nil
        retryTask?.cancel(); retryTask = nil
        debounceProbeTask?.cancel(); debounceProbeTask = nil
        catalogLoading = false
        busyAction = false
        clearDiskCache()
    }

    private func discardPage(_ store: SummonStore) {
        transition = nil
        dispose(store: store)
        mode = "chat"
        history = []
        crashNotice = nil
    }

    func openCanvas(store: SummonStore, file: String? = nil, fresh: Bool = false, isDark: Bool, navigate: Bool = false) {
        guard current(store), hasCanvasFiles, !busyAction else { return }
        pendingOpen = nil
        updateTheme(isDark: isDark)
        let targetFile = resolvedDefaultFile(preferred: file ?? activeFile)
        guard let item = files.first(where: { $0.name == targetFile }) else { return }
        if coveredByDetails {
            pendingOpen = (targetFile, navigate)
            return
        }
        let sameFileAlreadyMounted = !fresh && mountReady && painted && matches(item) && mountedHTML != nil &&
            (isCanvasActive || resumeWebView?() == true)
        if !isCanvasActive { transition = navigate ? Slide(outgoing: nil) : nil }
        mode = "canvas"
        activeFile = targetFile
        crashNotice = nil
        if updateAvailable?.file != targetFile { updateAvailable = nil }
        if sameFileAlreadyMounted {
            flushEvents()
        } else {
            loadCanvas(store: store, file: targetFile, fresh: fresh, isDark: isDark)
        }
    }

    private func returnSlide() -> Slide {
        let revision = mountedPage.map { RoomCanvasUpdateNotice(file: $0.file, mtime: $0.mtime, size: $0.size) }
        return Slide(outgoing: mountReady && painted ? revision : nil)
    }

    private func park(_ store: SummonStore, departing: Bool = false) {
        reloadPending = false
        // Input, media and bridge stop now, even if outstanding RPCs preclude reuse.
        let parked = parkWebView?() == true
        let displayable = current(store) && mountReady && painted && files.contains(where: { matches($0) })
        let safe = parked && displayable && pendingSend == nil &&
            dataRevisions.values.allSatisfy { $0.read == nil && $0.write == nil }
        if !departing { hideWebView?() }
        if !safe { dispose(store: store, keepDrawing: departing && displayable) }
    }

    func switchToChat(store: SummonStore) {
        guard isCanvasActive, current(store) else { return }
        transition = coveredByDetails ? nil : returnSlide()
        if !coveredByDetails { park(store, departing: true) }
        pendingOpen = nil
        mode = "chat"
    }

    func finishSlide(_ token: UUID) {
        guard slide == token else { return }
        if returning {
            hideWebView?()
            if mountID.isEmpty { clearDisplay() }
        }
        transition = nil
    }

    func setDetailsVisible(_ store: SummonStore, _ visible: Bool) {
        guard current(store), visible != coveredByDetails else { return }
        if visible && isCanvasActive { park(store) }
        coveredByDetails = visible
        if visible { return }
        if isCanvasActive {
            if mountReady, files.contains(where: { matches($0) }), resumeWebView?() == true {
                flushEvents()
            } else if files.contains(where: { $0.name == activeFile }) {
                loadCanvas(store: store, file: activeFile, fresh: false, isDark: isDarkSnapshot)
            } else {
                discardPage(store)
            }
        } else if let target = pendingOpen, files.contains(where: { $0.name == target.file }) {
            openCanvas(store: store, file: target.file, isDark: isDarkSnapshot, navigate: target.navigate)
        }
    }

    func dropParkedPage(_ store: SummonStore, _ id: String) {
        if !id.isEmpty, (!isCanvasActive || coveredByDetails), mountID == id {
            dispose(store: store, keepDrawing: returning && painted)
        }
    }

    func reloadCanvas(store: SummonStore) {
        guard current(store), isCanvasActive, !reloadPending, !mountLoading else { return }
        guard mountReady, store.protocolReady else {
            refreshPage(store: store, download: !mountReady)
            return
        }
        // An event may supersede a probe. Let the next completed catalog lookup serve this tap.
        reloadPending = true
        if !catalogLoading { probe(store: store, force: true) }
    }

    private func refreshPage(store: SummonStore, download: Bool) {
        loadCanvas(store: store, file: activeFile, fresh: download, isDark: isDarkSnapshot,
                   localPage: download ? nil : mountedPage)
    }

    func dismissCrashNotice() {
        crashNotice = nil
    }

    func dismissUpdateBanner() {
        updateAvailable = nil
    }

    func setSplitCollapsed(_ collapsed: Bool, store: SummonStore) {
        splitChatCollapsed = collapsed
        defaults.set(collapsed, forKey: Self.splitCollapsedPrefix + storageKey(store: store))
    }

    func setSplitWidth(_ width: Double) {
        let clamped = min(560, max(280, width.rounded()))
        splitChatWidth = clamped
        defaults.set(clamped, forKey: Self.splitWidthKey)
    }

    func toggleHomePreference(store: SummonStore) {
        guard current(store), isCanvasActive else { return }
        let skey = storageKey(store: store)
        let target = resolvedDefaultFile(preferred: activeFile)
        if homeIsCanvas && homeFile == target {
            homeIsCanvas = false
            saveHomePref(RoomCanvasHomePref(mode: "chat", file: target), key: skey)
            showToast(SummonI18n.active.t("mobile.canvas.toast_home_chat"))
        } else {
            homeIsCanvas = true
            homeFile = target
            saveHomePref(RoomCanvasHomePref(mode: "canvas", file: target), key: skey)
            showToast(SummonI18n.active.t("mobile.canvas.toast_home_canvas"))
        }
    }

    func applyWorkbenchTemplate(store: SummonStore) {
        guard canDesign(store), confirmedEmpty, !catalogLoading,
              store.room(id: roomID)?.room_workspace?.write != false else { return }
        createRequested = true
        probe(store: store, force: true)
    }

    private func createWorkbench(_ store: SummonStore, _ ws: String) {
        busyAction = true
        actionTask = Task { [weak self] in
            guard let self else { return }
            defer {
                if !Task.isCancelled {
                    self.busyAction = false
                    self.probe(store: store, force: true)
                }
            }
            do {
                let html = await Task.detached { RoomCanvasRuntimeBundle.shared.workbenchHtml }.value
                guard !Task.isCancelled, self.current(store), store.protocolReady, self.confirmedEmpty else { return }
                guard !html.isEmpty else {
                    self.showToast(SummonI18n.active.t("mobile.canvas.err_template_failed"))
                    return
                }
                _ = try await store.writeWorkspaceFile(workspaceID: ws, relPath: "canvas/index.html", content: html, createOnly: true)
                guard !Task.isCancelled, self.current(store) else { return }
                self.pendingOpen = ("index.html", false)
                self.catalogChecked = false
                self.showToast(SummonI18n.active.t("mobile.canvas.toast_workbench_applied"))
            } catch {
                guard !Task.isCancelled, self.current(store) else { return }
                if case SummonAPIError.http(409, _, _) = error {
                    self.catalogChecked = false
                    self.showToast(SummonI18n.active.t("mobile.canvas.toast_exists_rechecking"))
                } else { self.showToast(error.localizedDescription) }
            }
        }
    }

    func rollbackLatest(store: SummonStore) {
        guard current(store), !busyAction, crashNotice != nil, !catalogLoading,
              let room = store.room(id: roomID) else { return }
        let target = activeFile
        let ws = store.roomWorkspaceID(for: room)
        busyAction = true
        actionTask = Task { [weak self] in
            guard let self else { return }
            defer {
                if !Task.isCancelled {
                    self.busyAction = false
                    self.probe(store: store, force: true)
                }
            }
            do {
                let snapshots = try await self.readHistory(store, ws)
                guard !Task.isCancelled, self.current(store), self.crashNotice != nil, self.activeFile == target else { return }
                self.history = snapshots
                guard let latest = self.historyForActiveFile(target).first else {
                    self.showToast(SummonI18n.active.t("mobile.canvas.toast_no_snapshot", ["file": target]))
                    return
                }
                let raw = try await store.readWorkspaceRaw(workspaceID: ws, relPath: latest.path, preview: false)
                guard let html = String(data: raw.data, encoding: .utf8), !html.isEmpty else { throw SummonAPIError.invalidResponse }
                guard !Task.isCancelled, self.current(store), self.crashNotice != nil, self.activeFile == target else { return }
                _ = try await store.writeWorkspaceFile(workspaceID: ws, relPath: "canvas/\(target)", content: html)
                guard !Task.isCancelled, self.current(store) else { return }
                self.pendingOpen = (file: target, navigate: true)
                self.crashNotice = nil
                self.showToast(SummonI18n.active.t("mobile.canvas.toast_rolled_back", ["file": target, "snapshot": latest.name]))
            } catch {
                guard !Task.isCancelled, self.current(store) else { return }
                self.showToast(SummonI18n.active.t("mobile.canvas.toast_rollback_failed", ["detail": error.localizedDescription]))
            }
        }
    }

    private func loadCanvas(store: SummonStore, file: String, fresh: Bool, isDark: Bool,
                            localPage: RoomCanvasCachedPage? = nil) {
        guard current(store), let room = store.room(id: roomID) else { return }
        loadTask?.cancel()
        readyTimerTask?.cancel()
        clearPendingSend(reason: SummonI18n.active.t("mobile.canvas.rpc_reloaded"))

        let nextMountID = SummonStore.newID()
        let expectedScope = scopeKey
        clearDataAccess()
        themeDirty = false
        dataDirty = false
        let skey = storageKey(store: store)
        mountID = nextMountID
        mountedFile = file
        clearDisplay()
        mountLoading = true
        mountReady = false
        mountProgressKey = "mobile.canvas.loading_read"
        reloadPending = false
        updateAvailable = nil
        mountedFromCache = false
        mountedPage = nil
        mountedWorkbench = false
        saveBootSentinel(RoomCanvasBootSentinel(file: file, state: "mounting", at: Date().timeIntervalSince1970), key: skey)

        let wsID = store.roomWorkspaceID(for: room)
        loadTask = Task { [weak self] in
            guard let self else { return }
            do {
                let rawHtml: String
                let item = self.files.first(where: { $0.name == file })
                var cachedPage = localPage
                if !fresh && cachedPage == nil {
                    let roomKey = self.roomID
                    cachedPage = await Task.detached(priority: .userInitiated) {
                        RoomCanvasController.readDiskCache(roomID: roomKey, file: file)
                    }.value
                }
                guard !Task.isCancelled, self.accepts(store, nextMountID) else { return }
                if !fresh, let cached = cachedPage, cached.scope == expectedScope, cached.file == file,
                   localPage != nil || (item?.mtime == cached.mtime && item?.size == cached.size) {
                    rawHtml = cached.html
                    self.mountedFromCache = true
                    self.mountedPage = cached
                } else {
                    let res = try await self.downloadWithRetry(store: store, workspaceID: wsID, relPath: "canvas/\(file)", id: nextMountID)
                    let data = res.data
                    let text = await Task.detached(priority: .userInitiated) { String(data: data, encoding: .utf8) }.value
                    guard !Task.isCancelled, self.accepts(store, nextMountID) else { return }
                    guard let decoded = text else {
                        throw SummonAPIError.http(422, SummonI18n.active.t("mobile.canvas.err_invalid_utf8"))
                    }
                    rawHtml = decoded
                    let mtime = res.revision.map { ($0 + 500) / 1000 } ?? item?.mtime ?? 0
                    let size = Int64(res.data.count)
                    self.mountedPage = RoomCanvasCachedPage(scope: expectedScope, file: file, mtime: mtime, size: size, html: rawHtml)
                }
                self.mountProgressKey = "mobile.canvas.loading_start"
                let injected = await Task.detached(priority: .userInitiated) { () -> (String, Bool)? in
                    guard !rawHtml.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
                    // Swift string equality also accepts canonically equivalent text. Require identical UTF-8.
                    let workbench = rawHtml.utf8.elementsEqual(RoomCanvasRuntimeBundle.shared.workbenchHtml.utf8)
                    let theme = RoomCanvasRuntimeBundle.themeSnapshot(isDark: isDark, workbench: workbench)
                    return (RoomCanvasRuntimeBundle.injectHTML(rawHtml: rawHtml, mountID: nextMountID, theme: theme), workbench)
                }.value
                guard !Task.isCancelled, self.accepts(store, nextMountID) else { return }
                guard let injected else {
                    self.handleCanvasFailure(store: store, file: file, reason: SummonI18n.active.t("mobile.canvas.err_empty_html"))
                    return
                }
                self.displayID = nextMountID
                self.mountedWorkbench = injected.1
                self.mountedHTML = injected.0
                self.startReadyDeadline(store: store, mountID: nextMountID, file: file)
            } catch {
                guard !Task.isCancelled, self.accepts(store, nextMountID) else { return }
                if self.accessLost(error) {
                    self.revoke(store)
                    return
                }
                if case SummonAPIError.http(404, _, _) = error {
                    self.discardPage(store)
                    self.clearDiskCache()
                    self.probe(store: store, force: true)
                    return
                }
                self.handleCanvasFailure(store: store, file: file, reason: error.localizedDescription)
            }
        }
    }

    private func downloadWithRetry(store: SummonStore, workspaceID: String, relPath: String, id: String) async throws -> SummonRawResponse {
        var delayMs: UInt64 = 1000
        let deadline = Date().addingTimeInterval(60)
        while !Task.isCancelled && accepts(store, id) {
            do {
                return try await store.readWorkspaceRaw(workspaceID: workspaceID, relPath: relPath, preview: false)
            } catch {
                guard !Task.isCancelled, accepts(store, id) else { throw CancellationError() }
                if case SummonAPIError.http(let status, _, _) = error, [502, 503, 504].contains(status), Date() < deadline {
                    mountProgressKey = "mobile.canvas.loading_host"
                    try await Task.sleep(for: .milliseconds(delayMs))
                    delayMs = min(delayMs * 2, 5000)
                    continue
                }
                throw error
            }
        }
        throw CancellationError()
    }

    private func startReadyDeadline(store: SummonStore, mountID expectedMountID: String, file: String) {
        readyTimerTask?.cancel()
        readyTimerTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(8))
            guard !Task.isCancelled, let self, self.accepts(store, expectedMountID),
                  self.displayID == expectedMountID, !(self.mountReady && self.painted) else { return }
            self.handleCanvasFailure(store: store, file: file,
                                     reason: SummonI18n.active.t(self.mountReady ? "mobile.canvas.err_paint_timeout" : "mobile.canvas.err_boot_timeout"))
        }
    }

    func markPainted(store: SummonStore, id: String) {
        guard accepts(store, id), displayID == id, !painted else { return }
        painted = true
        finishStartupIfReady(store)
    }

    func markMountReady(store: SummonStore, mountID incomingMountID: String) {
        guard accepts(store, incomingMountID), displayID == incomingMountID, !mountReady else { return }
        mountReady = true
        flushEvents()
        finishStartupIfReady(store)
    }

    // SDK ready opens the bridge. Only the second signal completes this mount.
    private func finishStartupIfReady(_ store: SummonStore) {
        guard mountLoading, mountReady, painted else { return }
        mountLoading = false
        readyTimerTask?.cancel(); readyTimerTask = nil
        saveBootSentinel(RoomCanvasBootSentinel(file: mountedFile, state: "ready", at: Date().timeIntervalSince1970), key: storageKey(store: store))
        if !mountedFromCache, let page = mountedPage {
            let roomKey = roomID
            Task.detached(priority: .utility) { RoomCanvasController.writeDiskCache(roomID: roomKey, page: page) }
        }
        if catalogChecked && !catalogLoading {
            if let liveItem = files.first(where: { $0.name == mountedFile }) {
                if let page = mountedPage, (page.mtime != liveItem.mtime || page.size != liveItem.size) {
                    updateAvailable = RoomCanvasUpdateNotice(file: liveItem.name, mtime: liveItem.mtime, size: liveItem.size)
                }
            } else if !mountedFile.isEmpty {
                discardPage(store)
            }
        }
    }

    func handleRuntimeError(store: SummonStore, mountID incomingMountID: String, message: String) {
        guard accepts(store, incomingMountID) else {
            dropParkedPage(store, incomingMountID)
            return
        }
        handleCanvasFailure(store: store, file: mountedFile, reason: message.isEmpty ? SummonI18n.active.t("mobile.canvas.err_script") : message)
    }

    func handleCanvasFailure(store: SummonStore, file: String, reason: String) {
        transition = isCanvasActive && current(store) && !coveredByDetails ? returnSlide() : nil
        _ = parkWebView?()
        dispose(store: store, keepDrawing: slide != nil && painted && mountReady)
        mode = "chat"
        activeFile = file.isEmpty ? "index.html" : file
        crashNotice = SummonI18n.active.t("mobile.canvas.open_failed_fallback", ["reason": reason])
        if let room = store.room(id: roomID) { fetchRecoveryHistory(store, store.roomWorkspaceID(for: room)) }
    }

    private func clearDisplay() {
        displayID = ""
        mountedHTML = nil
        painted = false
    }

    private func dispose(store: SummonStore, clearSentinel: Bool = true, keepDrawing: Bool = false) {
        loadTask?.cancel(); loadTask = nil
        readyTimerTask?.cancel(); readyTimerTask = nil
        clearPendingSend(reason: SummonI18n.active.t("mobile.canvas.rpc_closed"))
        mountID = ""
        updateAvailable = nil
        pushEventToWebView = nil
        parkWebView = nil
        hideWebView = nil
        resumeWebView = nil
        clearDataAccess()
        cachedRoomFiles = nil
        if !keepDrawing { clearDisplay() }
        mountedFile = ""
        mountLoading = false
        mountReady = false
        reloadPending = false
        mountedPage = nil
        mountedWorkbench = false
        if clearSentinel && !preferenceKey.isEmpty {
            saveBootSentinel(nil, key: preferenceKey)
        }
    }

    func leaveRoom(store: SummonStore) {
        transition = nil
        dispose(store: store, clearSentinel: !mountID.isEmpty)
        mode = "chat"
        scopeKey = ""
        preferenceKey = ""
        coveredByDetails = false
        files = []
        history = []
        catalogChecked = false
        catalogLoading = false
        catalogError = nil
        checkedAt = nil
        failedAt = nil
        probeAgain = false
        createRequested = false
        pendingOpen = nil
        busyAction = false
        crashNotice = nil
        toastMessage = nil
        actionTask?.cancel(); actionTask = nil
        historyTask?.cancel(); historyTask = nil
        probeTask?.cancel(); probeTask = nil
        retryTask?.cancel(); retryTask = nil
        debounceProbeTask?.cancel(); debounceProbeTask = nil
        loadTask?.cancel(); loadTask = nil
        readyTimerTask?.cancel(); readyTimerTask = nil
        toastTask?.cancel(); toastTask = nil
    }

    func clearPendingSend(reason: String) {
        guard let pending = pendingSend else { return }
        pendingSend = nil
        pending.reject(reason)
    }

    func confirmPendingSend(store: SummonStore, pending: RoomCanvasPendingSend) {
        guard pending === pendingSend else { return }
        let id = mountID
        pendingSend = nil
        Task { [weak self] in
            guard let self, self.accepts(store, id), store.foreground,
                  store.room(id: self.roomID)?.members.contains(pending.targetBotID) == true else {
                pending.reject(SummonI18n.active.t("mobile.canvas.rpc_expired"))
                return
            }
            do {
                let msgID = try await store.sendCanvasDirectedMessage(
                    roomID: pending.roomID,
                    text: pending.text,
                    targetBotID: pending.targetBotID,
                    compact: pending.compact
                )
                guard self.accepts(store, id) else { pending.reject(SummonI18n.active.t("mobile.canvas.rpc_expired")); return }
                self.showToast(SummonI18n.active.t("mobile.canvas.toast_sent_to", ["name": pending.targetName]))
                pending.resolve(.object([
                    "ok": .bool(true),
                    "messageId": msgID.map(SummonJSONValue.string) ?? .null,
                ]))
            } catch {
                if self.accepts(store, id) {
                    if self.accessLost(error) { self.revoke(store) }
                    else { self.showToast(error.localizedDescription) }
                }
                pending.reject(error.localizedDescription, status: Self.rpcStatus(error))
            }
        }
    }

    func prefillPendingSend(store: SummonStore, pending: RoomCanvasPendingSend, openChat: () -> Void) {
        guard pending === pendingSend else { return }
        guard accepts(store, mountID), store.room(id: roomID)?.members.contains(pending.targetBotID) == true else {
            clearPendingSend(reason: SummonI18n.active.t("mobile.canvas.rpc_expired"))
            return
        }
        pendingSend = nil
        store.startCanvasPrefill(
            roomID: pending.roomID,
            targetBotID: pending.targetBotID,
            targetName: pending.targetName,
            text: pending.text,
            compact: pending.compact
        )
        pending.reject(SummonI18n.active.t("mobile.canvas.rpc_prefilled"))
        openChat()
    }

    private func exactRevision(_ value: SummonJSONValue) -> CanvasDataRevision? {
        guard let number = value.double, number >= 0, number <= 9_007_199_254_740_991,
              let revision = Int64(exactly: number) else { return nil }
        return .exact(revision)
    }

    func dataDelivered(_ store: SummonStore, id: String, params: SummonJSONValue, ticket: UInt64, through: UInt64) {
        guard accepts(store, id), let name = params["name"].string?.trimmingCharacters(in: .whitespacesAndNewlines),
              let access = dataRevisions[name] else { return }
        if let write = access.write, write.ticket == ticket {
            access.write = nil
            access.revision = write.revision
            access.read = write.refresh
            access.through = write.refresh == nil ? through : nil
            write.delivered.finish()
            return
        }
        guard let read = access.read, read.tickets.remove(ticket) != nil else { return }
        // Later receipts for this identical snapshot must not invalidate a chained save.
        if access.through == nil {
            access.through = through
            access.revision = read.revision
        }
        if read.tickets.isEmpty {
            access.read = nil
            read.delivered.finish()
        }
    }

    private static func rpcStatus(_ error: Error) -> Int {
        if case SummonAPIError.http(let status, _, _) = error { return status }
        return 0
    }

    func handleRPC(store: SummonStore, incomingMountID: String, ticket: UInt64, method: String, params: SummonJSONValue) async -> RPCResponse {
        let response = await performRPC(store: store, incomingMountID: incomingMountID, ticket: ticket, method: method, params: params)
        // The save runs immediately. Deliver its result after every copy of the
        // coalesced snapshot, so a late copy cannot revert the saved UI.
        if method == "writeData", !Task.isCancelled, accepts(store, incomingMountID),
           let name = params["name"].string?.trimmingCharacters(in: .whitespacesAndNewlines),
           let access = dataRevisions[name], access.write?.ticket == ticket {
            await access.read?.delivered.wait()
        }
        return response
    }

    private func performRPC(store: SummonStore, incomingMountID: String, ticket: UInt64, method: String, params: SummonJSONValue) async -> RPCResponse {
        let i18n = SummonI18n.active
        guard !Task.isCancelled, accepts(store, incomingMountID) else {
            return RPCResponse(false, nil, nil, i18n.t("mobile.canvas.rpc_instance_stale"))
        }
        guard let room = store.room(id: roomID), !room.isHub, !room.isArchived else {
            return RPCResponse(false, nil, nil, i18n.t("mobile.canvas.rpc_room_readonly"))
        }
        let roomWsID = store.roomWorkspaceID(for: room)
        do {
            switch method {
            case "getRoomState":
                let roomFiles = await loadCachedRoomFiles(store: store, id: incomingMountID)
                guard !Task.isCancelled, accepts(store, incomingMountID) else { throw CancellationError() }
                let snap = store.buildCanvasRoomSnapshot(
                    room: room,
                    loadedRoomFiles: roomFiles,
                    theme: RoomCanvasRuntimeBundle.themeSnapshot(isDark: isDarkSnapshot, workbench: mountedWorkbench)
                )
                return RPCResponse(true, snap, nil, nil)
            case "listFiles":
                let wsID = try store.resolveAllowedWorkspace(in: room, handle: params["ws"].string)
                let dir = params["dir"].string ?? "."
                let all = params["all"].bool == true
                let cursor = params["cursor"].string
                let res = try await store.listWorkspaceDirectory(workspaceID: wsID, directory: dir, cursor: cursor, all: all)
                return RPCResponse(true, res, nil, nil)
            case "readFile":
                let kind = params["kind"].string
                let ws = params["ws"].string
                if kind == "file" || kind == "attachment" || ws == "file" || ws == "attachment" {
                    let known = cachedRoomFiles?.items ?? []
                    let loaded = try await store.readRoomFileOrAttachmentForCanvas(room: room, params: params, knownRoomFiles: known)
                    let meta: SummonJSONValue = .object([
                        "id": loaded.id.map(SummonJSONValue.string) ?? .null,
                        "kind": loaded.kind.map(SummonJSONValue.string) ?? .null,
                        "mimeType": .string(loaded.mimeType),
                        "size": .number(Double(loaded.size)),
                    ])
                    return RPCResponse(true, meta, loaded.data, nil)
                }
                let wsID = try store.resolveAllowedWorkspace(in: room, handle: ws)
                let relPath = (params["path"].string ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                guard !relPath.isEmpty else { return RPCResponse(false, nil, nil, i18n.t("mobile.canvas.rpc_missing_path")) }
                let raw = try await store.readWorkspaceRaw(workspaceID: wsID, relPath: relPath, preview: true)
                guard raw.data.count <= SummonStore.canvasMaxReadBytes else {
                    return RPCResponse(false, nil, nil, i18n.t("mobile.canvas.rpc_file_too_large"))
                }
                let mime = SummonStore.inferCanvasMimeType(header: raw.contentType, nameOrPath: relPath)
                let meta: SummonJSONValue = .object([
                    "path": .string(relPath),
                    "mimeType": .string(mime),
                    "size": .number(Double(raw.data.count)),
                    "revision": raw.revision.map { .number(Double($0)) } ?? .null,
                ])
                return RPCResponse(true, meta, raw.data, nil)
            case "readData", "writeData":
                let name = (params["name"].string ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                guard name.range(of: SummonStore.canvasSafeDataNameRegex, options: .regularExpression) != nil else {
                    return RPCResponse(false, nil, nil, i18n.t("mobile.canvas.rpc_invalid_data_name"))
                }
                let access = dataRevisions[name] ?? DataAccess()
                dataRevisions[name] = access
                let path = "canvas/data/\(name)"
                if method == "readData" {
                    // Reserve the next batch before suspending. A 409 reread and an automatic
                    // refresh share that batch regardless of which task resumes first.
                    let writer = access.write
                    if let existing = (writer == nil ? access.read : writer?.refresh) {
                        existing.tickets.insert(ticket)
                        await existing.ready.wait()
                        guard !Task.isCancelled, accepts(store, incomingMountID), access.read === existing,
                              let reply = existing.result else { throw CancellationError() }
                        return reply
                    }
                    let batch = DataRead()
                    batch.tickets.insert(ticket)
                    if let writer {
                        writer.refresh = batch
                        await writer.delivered.wait()
                        guard !Task.isCancelled, accepts(store, incomingMountID), access.read === batch else { throw CancellationError() }
                    } else {
                        access.read = batch
                        access.through = nil
                    }
                    let response: RPCResponse
                    do {
                        let raw = try await store.readWorkspaceRaw(workspaceID: roomWsID, relPath: path, preview: false)
                        let bytes = raw.data
                        let parsed = try await Task.detached(priority: .userInitiated) { () throws -> SummonJSONValue in
                            if name.lowercased().hasSuffix(".json") {
                                return try JSONDecoder().decode(SummonJSONValue.self, from: bytes)
                            }
                            return .string(String(data: bytes, encoding: .utf8) ?? "")
                        }.value
                        guard !Task.isCancelled, accepts(store, incomingMountID), access.read === batch else { throw CancellationError() }
                        if let revision = raw.revision, (0...9_007_199_254_740_991).contains(revision) {
                            batch.revision = .exact(revision)
                        }
                        response = RPCResponse(true, parsed, nil, nil)
                    } catch SummonAPIError.http(404, _, let code) where code == "file_not_found" || code == "ENOENT" {
                        guard !Task.isCancelled, accepts(store, incomingMountID), access.read === batch else { throw CancellationError() }
                        batch.revision = .missing
                        response = RPCResponse(true, .null, nil, nil)
                    }
                    batch.result = response
                    batch.ready.finish()
                    return response
                }
                // Writes never queue. Only an already delivered snapshot can authorize an implicit save.
                guard access.write == nil, let through = access.through, ticket > through else {
                    return RPCResponse(false, nil, nil, i18n.t("mobile.canvas.rpc_concurrent_write"))
                }
                let expected: CanvasDataRevision?
                if let explicit = params.object?["revision"] {
                    expected = explicit == .null ? .missing : exactRevision(explicit)
                } else {
                    expected = access.revision
                }
                guard let expected else { return RPCResponse(false, nil, nil, i18n.t("mobile.canvas.rpc_missing_revision")) }
                let write = DataWrite(ticket: ticket)
                access.write = write
                let dataVal = params["data"]
                let content: String
                if case .string(let s) = dataVal {
                    content = s
                } else {
                    let payload = dataVal == .null ? SummonJSONValue.object([:]) : dataVal
                    content = await Task.detached { payload.prettyPrinted }.value
                }
                let expectedRev: Int64?
                switch expected {
                case .exact(let rev): expectedRev = rev
                case .missing: expectedRev = nil
                }
                guard !Task.isCancelled, accepts(store, incomingMountID), access.write === write else { throw CancellationError() }
                let saved = try await store.writeWorkspaceFile(
                    workspaceID: roomWsID, relPath: path, content: content,
                    revision: expectedRev, createOnly: expectedRev == nil
                )
                guard !Task.isCancelled, accepts(store, incomingMountID), access.write === write else { throw CancellationError() }
                write.revision = exactRevision(saved["revision"])
                return RPCResponse(true, .object([
                    "ok": .bool(true),
                    "path": .string(path),
                    "revision": saved["revision"],
                    "saved": saved,
                ]), nil, nil)
            case "sendToBot":
                guard store.foreground, store.activeRoomID == room.id, mode == "canvas" else {
                    return RPCResponse(false, nil, nil, i18n.t("mobile.canvas.rpc_not_foreground"))
                }
                if params["userActivated"].bool == false {
                    return RPCResponse(false, nil, nil, i18n.t("mobile.canvas.rpc_gesture_required"))
                }
                let text = (params["text"].string ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                guard !text.isEmpty else { return RPCResponse(false, nil, nil, i18n.t("mobile.canvas.rpc_empty_message")) }
                let activeTasks = store.tasksForRoom(room.id).filter { ["active", "waiting"].contains($0.status) }
                let targetBotID: String?
                let requestedTarget = params["targetBot"].string
                if let requestedTarget, !requestedTarget.isEmpty, requestedTarget != "auto" {
                    guard room.members.contains(requestedTarget), requestedTarget != "user" else {
                        return RPCResponse(false, nil, nil, i18n.t("mobile.canvas.rpc_target_not_member"))
                    }
                    targetBotID = requestedTarget
                } else if activeTasks.count == 1, let owner = activeTasks[0].owner_bot_id, room.members.contains(owner) {
                    targetBotID = owner
                } else {
                    targetBotID = store.resolveCanvasDesignLeadID(for: room)
                }
                guard let resolvedBotID = targetBotID else {
                    return RPCResponse(false, nil, nil, i18n.t("mobile.canvas.rpc_no_lead_target"))
                }
                let targetName = store.name(for: resolvedBotID)
                let compact = params["compact"].bool == true
                clearPendingSend(reason: i18n.t("mobile.canvas.rpc_replaced"))
                let result: Result<SummonJSONValue, SummonAPIError> = await withCheckedContinuation { continuation in
                    self.pendingSend = RoomCanvasPendingSend(
                        id: SummonStore.newID(),
                        roomID: room.id,
                        text: text,
                        targetBotID: resolvedBotID,
                        targetName: targetName,
                        compact: compact,
                        resolve: { val in
                            continuation.resume(returning: .success(val))
                        },
                        reject: { msg, status in
                            continuation.resume(returning: .failure(.http(status, msg)))
                        }
                    )
                }
                switch result {
                case .success(let val): return RPCResponse(true, val, nil, nil)
                case .failure(let err): return RPCResponse(false, nil, nil, err.localizedDescription, status: Self.rpcStatus(err))
                }
            default:
                return RPCResponse(false, nil, nil, i18n.t("mobile.canvas.rpc_unsupported_method", ["method": method]))
            }
        } catch {
            if !Task.isCancelled, accepts(store, incomingMountID), accessLost(error) {
                if case SummonAPIError.http(let status, _, let code) = error,
                   status == 401 || code == "room_not_found" ||
                    (["readData", "writeData"].contains(method) && (code == "workspace_not_found" || code == "workspace_forbidden")) {
                    revoke(store)
                } else { probe(store: store, force: true) }
            }
            let failure = RPCResponse(false, nil, nil, error.localizedDescription, status: Self.rpcStatus(error))
            if method == "readData", !Task.isCancelled, accepts(store, incomingMountID),
               let name = params["name"].string?.trimmingCharacters(in: .whitespacesAndNewlines),
               let batch = dataRevisions[name]?.read, batch.tickets.contains(ticket) {
                batch.result = failure
                batch.ready.finish()
            }
            return failure
        }
    }

    private func loadCachedRoomFiles(store: SummonStore, id: String) async -> [SummonJSONValue] {
        if let cached = cachedRoomFiles, Date().timeIntervalSince(cached.fetchedAt) < 30.0 {
            return cached.items
        }
        do {
            let items = try await store.loadRoomFilesForCanvas(roomID: roomID)
            guard !Task.isCancelled, accepts(store, id) else { return [] }
            cachedRoomFiles = (Date(), items)
            return items
        } catch {
            if !Task.isCancelled, accepts(store, id), accessLost(error) { revoke(store) }
            return cachedRoomFiles?.items ?? []
        }
    }

    private func showToast(_ text: String) {
        toastMessage = text
        toastTask?.cancel()
        toastTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(2.8))
            guard !Task.isCancelled else { return }
            self?.toastMessage = nil
        }
    }

    nonisolated private static func safeCacheToken(_ value: String) -> String {
        Data(value.utf8).base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    nonisolated private static func cacheFileURL(roomID: String, file: String) -> URL? {
        guard let caches = try? FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true) else {
            return nil
        }
        let dir = caches.appending(path: "SummonCanvasCache", directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let safeRoom = Self.safeCacheToken(roomID)
        let safeFile = Self.safeCacheToken(file)
        return dir.appending(path: "\(safeRoom)__\(safeFile).json")
    }

    nonisolated private static func readDiskCache(roomID: String, file: String) -> RoomCanvasCachedPage? {
        guard let url = cacheFileURL(roomID: roomID, file: file),
              let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(RoomCanvasCachedPage.self, from: data)
    }

    nonisolated private static func writeDiskCache(roomID: String, page: RoomCanvasCachedPage) {
        guard let url = cacheFileURL(roomID: roomID, file: page.file),
              let data = try? JSONEncoder().encode(page) else { return }
        try? data.write(to: url, options: .atomic)
    }

    private func clearDiskCache() {
        guard let caches = try? FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true) else {
            return
        }
        let dir = caches.appending(path: "SummonCanvasCache", directoryHint: .isDirectory)
        let prefix = Self.safeCacheToken(roomID) + "__"
        if let entries = try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil) {
            for entry in entries where entry.lastPathComponent.hasPrefix(prefix) {
                try? FileManager.default.removeItem(at: entry)
            }
        }
    }
}
