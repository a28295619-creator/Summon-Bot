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
            workbenchHtml: "<!doctype html><html><head><meta charset=\"utf-8\"></head><body><p>Canvas runtime bundle unavailable.</p></body></html>"
        )
    }()

    static func themeSnapshot(isDark: Bool, fabInsetPx: Int = 76) -> SummonJSONValue {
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
                "--summon-canvas-fab-bottom": .string("\(max(0, fabInsetPx))px"),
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
                "--summon-canvas-fab-bottom": .string("\(max(0, fabInsetPx))px"),
            ]
        return .object([
            "dark": .bool(isDark),
            "vars": .object(vars),
        ])
    }

    static func jsonLiteral(_ value: SummonJSONValue) -> String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.withoutEscapingSlashes]
        guard let data = try? encoder.encode(value),
              let raw = String(data: data, encoding: .utf8) else { return "{}" }
        return raw.replacingOccurrences(of: "</", with: "<\\/")
    }

    static func injectHTML(rawHtml: String, mountID: String, isDark: Bool, fabInsetPx: Int = 76) -> String {
        let bundle = shared
        let cspMeta = "<meta http-equiv=\"Content-Security-Policy\" content=\"\(bundle.csp)\">"
        let mountLiteral = jsonLiteral(.string(mountID))
        let themeLiteral = jsonLiteral(themeSnapshot(isDark: isDark, fabInsetPx: fabInsetPx))
        let transportLiteral = "\"ios\""
        let sdkBody = bundle.sdkTemplate
            .replacingOccurrences(of: "__SUMMON_MOUNT_ID__", with: mountLiteral)
            .replacingOccurrences(of: "__SUMMON_INITIAL_THEME__", with: themeLiteral)
            .replacingOccurrences(of: "__SUMMON_TRANSPORT__", with: transportLiteral)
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
    private let onReject: (String) -> Void

    init(
        id: String,
        roomID: String,
        text: String,
        targetBotID: String,
        targetName: String,
        compact: Bool,
        resolve: @escaping (SummonJSONValue) -> Void,
        reject: @escaping (String) -> Void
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

    func reject(_ reason: String) {
        guard !settled else { return }
        settled = true
        onReject(reason)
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

private struct RoomCanvasCachedPage: Codable {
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
    private(set) var mountedHTML: String? = nil
    private(set) var mountedFile: String = ""
    private(set) var mountLoading = false
    private(set) var mountReady = false
    private(set) var mountProgressText: String = "正在读取画布…"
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
    @ObservationIgnored private var checkedAt: Date? = nil
    @ObservationIgnored private var failedAt: Date? = nil
    @ObservationIgnored private var mountedVersion: (mtime: Int64, size: Int64)? = nil
    @ObservationIgnored private var mountedFromCache = false
    @ObservationIgnored private var pendingCacheSource: (scope: String, file: String, html: String, mtime: Int64, size: Int64)? = nil
    @ObservationIgnored private var dataRevisions: [String: CanvasDataRevision] = [:]
    @ObservationIgnored private var cachedRoomFiles: (fetchedAt: Date, items: [SummonJSONValue])? = nil
    @ObservationIgnored private var probeTask: Task<Void, Never>? = nil
    @ObservationIgnored private var retryTask: Task<Void, Never>? = nil
    @ObservationIgnored private var debounceProbeTask: Task<Void, Never>? = nil
    @ObservationIgnored private var loadTask: Task<Void, Never>? = nil
    @ObservationIgnored private var readyTimerTask: Task<Void, Never>? = nil
    @ObservationIgnored private var toastTask: Task<Void, Never>? = nil
    @ObservationIgnored private var isDarkSnapshot = false
    @ObservationIgnored private var fabInsetPx = 76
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
        "\(store.settings.storageKey)::\(store.activeNodeID ?? "local")::\(roomID)"
    }

    private func computeScope(store: SummonStore, room: SummonRoom) -> String {
        "\(store.settings.storageKey)|\(store.activeNodeID ?? "local")|\(store.historyEpoch ?? "")|\(room.id)|\(store.roomWorkspaceID(for: room))"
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
        isDarkSnapshot = isDark
        guard let room = store.room(id: roomID), !room.isHub, !room.isArchived else {
            dispose(store: store)
            mode = "chat"
            return
        }
        let nextScope = computeScope(store: store, room: room)
        let skey = storageKey(store: store)
        if scopeKey != nextScope {
            let previousSentinel = loadBootSentinel(key: skey)
            dispose(store: store, clearSentinel: !mountID.isEmpty)
            scopeKey = nextScope
            files = []
            history = []
            catalogChecked = false
            checkedAt = nil
            failedAt = nil
            dataRevisions.removeAll()
            cachedRoomFiles = nil
            if let collapsedObj = defaults.object(forKey: Self.splitCollapsedPrefix + skey) as? Bool {
                splitChatCollapsed = collapsedObj
            } else {
                splitChatCollapsed = false
            }
            if let pref = loadHomePref(key: skey) {
                homeIsCanvas = pref.mode == "canvas"
                homeFile = pref.file.isEmpty ? "index.html" : pref.file
                if pref.mode == "canvas" {
                    let target = pref.file.isEmpty ? "index.html" : pref.file
                    if let sentinel = previousSentinel, sentinel.state == "mounting", sentinel.file == target {
                        saveBootSentinel(nil, key: skey)
                        mode = "chat"
                        activeFile = target
                        crashNotice = "上次加载画布「\(target)」时异常中断，已自动安全打开群聊。"
                    } else {
                        mode = "canvas"
                        activeFile = target
                    }
                } else {
                    mode = "chat"
                    activeFile = "index.html"
                }
            } else {
                homeIsCanvas = false
                homeFile = "index.html"
                mode = "chat"
                activeFile = "index.html"
            }
        }
        if store.protocolReady {
            probe(store: store, force: false)
            if mode == "canvas" && mountedHTML == nil && !mountLoading {
                loadCanvas(store: store, file: activeFile, fresh: false, isDark: isDark)
            }
        }
    }

    func updateTheme(isDark: Bool) {
        guard isDarkSnapshot != isDark else { return }
        isDarkSnapshot = isDark
        if mountReady {
            pushEventToWebView?("theme.changed", RoomCanvasRuntimeBundle.themeSnapshot(isDark: isDark, fabInsetPx: fabInsetPx))
        }
    }

    func updateFabInset(fabVisible: Bool) {
        let nextInset = fabVisible ? 76 : 0
        guard fabInsetPx != nextInset else { return }
        fabInsetPx = nextInset
        if mountReady {
            pushEventToWebView?("theme.changed", RoomCanvasRuntimeBundle.themeSnapshot(isDark: isDarkSnapshot, fabInsetPx: nextInset))
        }
    }

    func notifyRoomDataChanged() {
        cachedRoomFiles = nil
        if mountReady {
            pushEventToWebView?("data.changed", .object(["roomId": .string(roomID)]))
        }
    }

    func handleStreamEvent(store: SummonStore, eventType: String) {
        cachedRoomFiles = nil
        guard let room = store.room(id: roomID), !room.isHub, !room.isArchived else { return }
        debounceProbeTask?.cancel()
        let delayMs: UInt64 = eventType == "file" ? 250 : 700
        debounceProbeTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(delayMs))
            guard !Task.isCancelled, let self else { return }
            self.probe(store: store, force: true)
        }
    }

    func probe(store: SummonStore, force: Bool) {
        guard store.protocolReady, let room = store.room(id: roomID), !room.isHub, !room.isArchived else { return }
        if catalogLoading && !force { return }
        if !force {
            if let checkedAt, catalogError == nil, Date().timeIntervalSince(checkedAt) < 5.0 { return }
            if let failedAt, Date().timeIntervalSince(failedAt) < 2.0 { return }
        }
        retryTask?.cancel(); retryTask = nil
        probeTask?.cancel()
        let expectedScope = computeScope(store: store, room: room)
        let prevSigs = Dictionary(uniqueKeysWithValues: files.map { ($0.name, "\($0.mtime):\($0.size)") })
        catalogLoading = true
        let roomWsID = store.roomWorkspaceID(for: room)
        probeTask = Task { [weak self] in
            guard let self else { return }
            do {
                let listing = try await store.listWorkspaceDirectory(workspaceID: roomWsID, directory: "canvas", all: true)
                guard !Task.isCancelled, self.scopeKey == expectedScope else { return }
                let items = listing["items"].array ?? listing["entries"].array ?? []
                let htmlFiles: [RoomCanvasFileItem] = items.compactMap { entry in
                    let kind = entry["kind"].string ?? entry["type"].string ?? ""
                    if kind == "directory" { return nil }
                    let rawPath = entry["path"].string ?? ""
                    let name = entry["name"].string ?? (rawPath as NSString).lastPathComponent
                    guard name.range(of: "\\.html?$", options: [.regularExpression, .caseInsensitive]) != nil else { return nil }
                    let path = rawPath.isEmpty ? "canvas/\(name)" : rawPath
                    let mtime = entry["mtime_ms"].int64 ?? entry["mtime"].int64 ?? 0
                    let size = entry["size"].int64 ?? 0
                    return RoomCanvasFileItem(name: name, path: path, mtime: mtime, size: size)
                }.sorted { lhs, rhs in
                    if lhs.name == "index.html" { return true }
                    if rhs.name == "index.html" { return false }
                    return lhs.name.localizedStandardCompare(rhs.name) == .orderedAscending
                }
                self.files = htmlFiles
                self.catalogError = nil
                self.failedAt = nil
                self.checkedAt = Date()
                self.catalogChecked = true
                if !htmlFiles.isEmpty && !self.isCanvasActive && !htmlFiles.contains(where: { $0.name == self.activeFile }) {
                    self.activeFile = self.resolvedDefaultFile(preferred: self.activeFile)
                }
                if self.isCanvasActive && !self.mountLoading && !self.mountedFile.isEmpty {
                    let updated = htmlFiles.first(where: { $0.name == self.mountedFile })
                    if updated == nil {
                        if self.mountedFromCache { self.clearDiskCache() }
                        self.handleCanvasFailure(store: store, file: self.mountedFile, reason: "文件已移除或访问权限已变更")
                    } else if let updated {
                        let prevSig = prevSigs[self.mountedFile]
                        let nextSig = "\(updated.mtime):\(updated.size)"
                        let changedVsMounted: Bool = {
                            if let mv = self.mountedVersion { return mv.mtime != updated.mtime || mv.size != updated.size }
                            return prevSig != nil && prevSig != nextSig
                        }()
                        if changedVsMounted {
                            self.updateAvailable = RoomCanvasUpdateNotice(file: updated.name, mtime: updated.mtime, size: updated.size)
                        }
                    }
                }
                var historyItems: [RoomCanvasHistoryItem] = []
                if let histListing = try? await store.listWorkspaceDirectory(workspaceID: roomWsID, directory: "canvas/.history", all: true) {
                    let rawHist = histListing["items"].array ?? histListing["entries"].array ?? []
                    historyItems = rawHist.compactMap { entry in
                        let kind = entry["kind"].string ?? entry["type"].string ?? ""
                        if kind == "directory" { return nil }
                        let rawPath = entry["path"].string ?? ""
                        let name = entry["name"].string ?? (rawPath as NSString).lastPathComponent
                        guard name.range(of: "\\.html?$", options: [.regularExpression, .caseInsensitive]) != nil else { return nil }
                        let path = rawPath.isEmpty ? "canvas/.history/\(name)" : rawPath
                        let mtime = entry["mtime_ms"].int64 ?? entry["mtime"].int64 ?? 0
                        return RoomCanvasHistoryItem(name: name, path: path, mtime: mtime)
                    }.sorted { $0.name > $1.name }
                }
                guard !Task.isCancelled, self.scopeKey == expectedScope else { return }
                self.history = historyItems
                self.checkedAt = Date()
                self.catalogLoading = false
            } catch {
                guard !Task.isCancelled, self.scopeKey == expectedScope else { return }
                self.catalogLoading = false
                if case SummonAPIError.http(let status, _, _) = error, [401, 403, 404].contains(status) {
                    self.files = []
                    self.history = []
                    self.catalogError = nil
                    self.failedAt = nil
                    self.checkedAt = Date()
                    self.catalogChecked = true
                    self.clearDiskCache()
                } else {
                    self.catalogError = error.localizedDescription
                    self.failedAt = Date()
                    self.retryTask = Task { [weak self] in
                        try? await Task.sleep(for: .milliseconds(2500))
                        guard !Task.isCancelled, let self else { return }
                        self.probe(store: store, force: true)
                    }
                }
            }
        }
    }

    func openCanvas(store: SummonStore, file: String? = nil, fresh: Bool = false, isDark: Bool, exactFile: Bool = false) {
        guard let room = store.room(id: roomID), !room.isArchived, !room.isHub else { return }
        isDarkSnapshot = isDark
        let targetFile = exactFile ? (file?.isEmpty == false ? file! : "index.html") : resolvedDefaultFile(preferred: file ?? activeFile)
        let sameFileAlreadyMounted = !fresh && mode == "canvas" && mountedFile == targetFile && mountedHTML != nil && !mountLoading
        mode = "canvas"
        activeFile = targetFile
        crashNotice = nil
        if updateAvailable?.file != targetFile { updateAvailable = nil }
        if !sameFileAlreadyMounted {
            loadCanvas(store: store, file: targetFile, fresh: fresh, isDark: isDark)
        }
    }

    func switchToChat(store: SummonStore) {
        clearPendingSend(reason: "已切回群聊")
        if !mountReady {
            dispose(store: store)
        }
        mode = "chat"
    }

    func switchFile(store: SummonStore, file: String, isDark: Bool) {
        dispose(store: store)
        openCanvas(store: store, file: file, fresh: false, isDark: isDark)
    }

    func reloadFresh(store: SummonStore, isDark: Bool) {
        updateAvailable = nil
        dispose(store: store)
        openCanvas(store: store, file: activeFile, fresh: true, isDark: isDark)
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
        let skey = storageKey(store: store)
        let target = resolvedDefaultFile(preferred: activeFile)
        if homeIsCanvas && homeFile == target {
            homeIsCanvas = false
            saveHomePref(RoomCanvasHomePref(mode: "chat", file: target), key: skey)
            showToast("已恢复「群聊」为本端默认首页")
        } else {
            homeIsCanvas = true
            homeFile = target
            saveHomePref(RoomCanvasHomePref(mode: "canvas", file: target), key: skey)
            showToast("已设当前画布为本端默认首页")
        }
    }

    func applyWorkbenchTemplate(store: SummonStore, isDark: Bool) {
        guard !busyAction, let room = store.room(id: roomID), !room.isArchived, !room.isHub else { return }
        busyAction = true
        let wsID = store.roomWorkspaceID(for: room)
        Task { [weak self] in
            defer { self?.busyAction = false }
            guard let self else { return }
            do {
                let saved = try await store.writeWorkspaceFile(workspaceID: wsID, relPath: "canvas/index.html", content: RoomCanvasRuntimeBundle.shared.workbenchHtml)
                let newMtime = saved["revision"].int64.map { ($0 + 500) / 1000 } ?? Int64(Date().timeIntervalSince1970 * 1000)
                let newSize = saved["size"].int64 ?? Int64(RoomCanvasRuntimeBundle.shared.workbenchHtml.utf8.count)
                let item = RoomCanvasFileItem(name: "index.html", path: "canvas/index.html", mtime: newMtime, size: newSize)
                if let idx = self.files.firstIndex(where: { $0.name == "index.html" }) {
                    self.files[idx] = item
                } else {
                    self.files.insert(item, at: 0)
                }
                self.probe(store: store, force: true)
                self.dispose(store: store)
                self.openCanvas(store: store, file: "index.html", fresh: true, isDark: isDark, exactFile: true)
                self.showToast("已套用内置工作台模板，可随时点「改页面」定制")
            } catch {
                self.showToast(error.localizedDescription)
            }
        }
    }

    func rollbackLatest(store: SummonStore, isDark: Bool) {
        guard !busyAction, let room = store.room(id: roomID), !room.isArchived, !room.isHub else { return }
        busyAction = true
        let targetFile = (isCanvasActive && !mountedFile.isEmpty) ? mountedFile : resolvedDefaultFile(preferred: activeFile)
        let wsID = store.roomWorkspaceID(for: room)
        Task { [weak self] in
            defer { self?.busyAction = false }
            guard let self else { return }
            do {
                if let histListing = try? await store.listWorkspaceDirectory(workspaceID: wsID, directory: "canvas/.history", all: true) {
                    let rawHist = histListing["items"].array ?? histListing["entries"].array ?? []
                    self.history = rawHist.compactMap { entry in
                        let kind = entry["kind"].string ?? entry["type"].string ?? ""
                        if kind == "directory" { return nil }
                        let rawPath = entry["path"].string ?? ""
                        let name = entry["name"].string ?? (rawPath as NSString).lastPathComponent
                        guard name.range(of: "\\.html?$", options: [.regularExpression, .caseInsensitive]) != nil else { return nil }
                        let path = rawPath.isEmpty ? "canvas/.history/\(name)" : rawPath
                        let mtime = entry["mtime_ms"].int64 ?? entry["mtime"].int64 ?? 0
                        return RoomCanvasHistoryItem(name: name, path: path, mtime: mtime)
                    }.sorted { $0.name > $1.name }
                }
                guard let latest = self.historyForActiveFile(targetFile).first else {
                    self.showToast("画布「\(targetFile)」暂无可回滚的历史快照")
                    return
                }
                let raw = try await store.readWorkspaceRaw(workspaceID: wsID, relPath: latest.path, preview: false)
                guard let html = String(data: raw.data, encoding: .utf8), !html.isEmpty else {
                    throw SummonAPIError.invalidResponse
                }
                let saved = try await store.writeWorkspaceFile(workspaceID: wsID, relPath: "canvas/\(targetFile)", content: html)
                let newMtime = saved["revision"].int64.map { ($0 + 500) / 1000 } ?? Int64(Date().timeIntervalSince1970 * 1000)
                let newSize = saved["size"].int64 ?? Int64(html.utf8.count)
                let item = RoomCanvasFileItem(name: targetFile, path: "canvas/\(targetFile)", mtime: newMtime, size: newSize)
                if let idx = self.files.firstIndex(where: { $0.name == targetFile }) {
                    self.files[idx] = item
                } else {
                    self.files.append(item)
                }
                self.probe(store: store, force: true)
                self.dispose(store: store)
                self.openCanvas(store: store, file: targetFile, fresh: true, isDark: isDark, exactFile: true)
                self.showToast("已将 \(targetFile) 回滚至 \(latest.name)")
            } catch {
                self.showToast("回滚失败：\(error.localizedDescription)")
            }
        }
    }

    func loadCanvas(store: SummonStore, file: String, fresh: Bool, isDark: Bool) {
        guard let room = store.room(id: roomID), !room.isArchived, !room.isHub else { return }
        loadTask?.cancel()
        readyTimerTask?.cancel()
        clearPendingSend(reason: "画布已重新加载")

        let nextMountID = SummonStore.newID()
        let expectedScope = computeScope(store: store, room: room)
        let skey = storageKey(store: store)
        mountID = nextMountID
        mountedFile = file
        mountedHTML = nil
        mountLoading = true
        mountReady = false
        mountProgressText = "正在读取画布…"
        mountedFromCache = false
        mountedVersion = nil
        pendingCacheSource = nil
        saveBootSentinel(RoomCanvasBootSentinel(file: file, state: "mounting", at: Date().timeIntervalSince1970), key: skey)

        let wsID = store.roomWorkspaceID(for: room)
        loadTask = Task { [weak self] in
            guard let self else { return }
            do {
                let rawHtml: String
                let item = self.files.first(where: { $0.name == file })
                if !fresh, let cached = self.readDiskCache(file: file), cached.scope == expectedScope, cached.file == file,
                   (!self.catalogChecked || (item != nil && item?.mtime == cached.mtime && item?.size == cached.size)) {
                    rawHtml = cached.html
                    self.mountedFromCache = true
                    self.mountedVersion = (cached.mtime, cached.size)
                    if !self.catalogLoading { self.probe(store: store, force: false) }
                } else {
                    let res = try await self.downloadWithRetry(store: store, workspaceID: wsID, relPath: "canvas/\(file)")
                    guard !Task.isCancelled, self.mountID == nextMountID, self.scopeKey == expectedScope else { return }
                    guard let decoded = String(data: res.data, encoding: .utf8) else {
                        throw SummonAPIError.http(422, "画布文件不是有效的 UTF-8 文本")
                    }
                    rawHtml = decoded
                    let mtime = res.revision.map { ($0 + 500) / 1000 } ?? item?.mtime ?? 0
                    let size = Int64(res.data.count)
                    self.mountedVersion = (mtime, size)
                    self.pendingCacheSource = (expectedScope, file, rawHtml, mtime, size)
                }
                guard !Task.isCancelled, self.mountID == nextMountID, self.scopeKey == expectedScope, self.mode == "canvas" else { return }
                guard !rawHtml.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                    self.handleCanvasFailure(store: store, file: file, reason: "画布文件为空白内容")
                    return
                }
                self.mountProgressText = "正在启动画布…"
                self.mountedHTML = RoomCanvasRuntimeBundle.injectHTML(rawHtml: rawHtml, mountID: nextMountID, isDark: isDark, fabInsetPx: self.fabInsetPx)
                self.startReadyDeadline(store: store, mountID: nextMountID, file: file)
            } catch {
                guard !Task.isCancelled, self.mountID == nextMountID else { return }
                if case SummonAPIError.http(let status, _, _) = error, [401, 403, 404].contains(status) {
                    self.clearDiskCache()
                }
                self.handleCanvasFailure(store: store, file: file, reason: error.localizedDescription)
            }
        }
    }

    private func downloadWithRetry(store: SummonStore, workspaceID: String, relPath: String) async throws -> SummonRawResponse {
        var delayMs: UInt64 = 1000
        let deadline = Date().addingTimeInterval(60)
        while !Task.isCancelled {
            do {
                return try await store.readWorkspaceRaw(workspaceID: workspaceID, relPath: relPath, preview: false)
            } catch {
                if case SummonAPIError.http(let status, _, _) = error, [502, 503, 504].contains(status), Date() < deadline {
                    mountProgressText = "正在等待主机恢复…"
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
            guard !Task.isCancelled, let self, self.mountID == expectedMountID, !self.mountReady else { return }
            self.handleCanvasFailure(store: store, file: file, reason: "画布脚本启动超时")
        }
    }

    func markMountReady(store: SummonStore, mountID incomingMountID: String) {
        guard incomingMountID == mountID else { return }
        mountReady = true
        mountLoading = false
        readyTimerTask?.cancel(); readyTimerTask = nil
        saveBootSentinel(RoomCanvasBootSentinel(file: mountedFile, state: "ready", at: Date().timeIntervalSince1970), key: storageKey(store: store))
        if let pending = pendingCacheSource {
            writeDiskCache(RoomCanvasCachedPage(scope: pending.scope, file: pending.file, mtime: pending.mtime, size: pending.size, html: pending.html))
            pendingCacheSource = nil
        }
        if catalogChecked && !catalogLoading {
            if let liveItem = files.first(where: { $0.name == mountedFile }) {
                if let mv = mountedVersion, (mv.mtime != liveItem.mtime || mv.size != liveItem.size) {
                    updateAvailable = RoomCanvasUpdateNotice(file: liveItem.name, mtime: liveItem.mtime, size: liveItem.size)
                }
            } else if !mountedFile.isEmpty {
                handleCanvasFailure(store: store, file: mountedFile, reason: "文件已移除或访问权限已变更")
            }
        }
    }

    func handleRuntimeError(store: SummonStore, mountID incomingMountID: String, message: String) {
        guard incomingMountID == mountID else { return }
        handleCanvasFailure(store: store, file: mountedFile, reason: message.isEmpty ? "脚本异常" : message)
    }

    func handleCanvasFailure(store: SummonStore, file: String, reason: String) {
        dispose(store: store)
        mode = "chat"
        activeFile = file.isEmpty ? "index.html" : file
        crashNotice = "画布未能打开（\(reason)），已退回群聊。底层任务仍在继续。"
    }

    func dispose(store: SummonStore, clearSentinel: Bool = true) {
        loadTask?.cancel(); loadTask = nil
        readyTimerTask?.cancel(); readyTimerTask = nil
        clearPendingSend(reason: "画布已关闭")
        mountID = ""
        mountedHTML = nil
        mountedFile = ""
        mountLoading = false
        mountReady = false
        pendingCacheSource = nil
        if clearSentinel {
            saveBootSentinel(nil, key: storageKey(store: store))
        }
    }

    func cancelBackgroundWork() {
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

    func confirmPendingSend(store: SummonStore) {
        guard let pending = pendingSend else { return }
        pendingSend = nil
        Task { [weak self] in
            guard let self else { return }
            do {
                let msgID = try await store.sendCanvasDirectedMessage(
                    roomID: pending.roomID,
                    text: pending.text,
                    targetBotID: pending.targetBotID,
                    compact: pending.compact
                )
                self.showToast("已定向发送给 \(pending.targetName)")
                pending.resolve(.object([
                    "ok": .bool(true),
                    "messageId": msgID.map(SummonJSONValue.string) ?? .null,
                ]))
            } catch {
                self.showToast(error.localizedDescription)
                pending.reject(error.localizedDescription)
            }
        }
    }

    func prefillPendingSend(store: SummonStore, openChat: () -> Void) {
        guard let pending = pendingSend else { return }
        pendingSend = nil
        store.startCanvasPrefill(
            roomID: pending.roomID,
            targetBotID: pending.targetBotID,
            targetName: pending.targetName,
            text: pending.text,
            compact: pending.compact
        )
        pending.reject("已填到底部输入框供编辑发送")
        openChat()
    }

    func handleRPC(store: SummonStore, incomingMountID: String, method: String, params: SummonJSONValue) async -> (ok: Bool, result: SummonJSONValue?, binaryData: Data?, error: String?) {
        guard incomingMountID == mountID, mode == "canvas" else {
            return (false, nil, nil, "画布实例已过期")
        }
        guard let room = store.room(id: roomID), !room.isHub, !room.isArchived else {
            return (false, nil, nil, "当前群聊不可操作画布")
        }
        let roomWsID = store.roomWorkspaceID(for: room)
        do {
            switch method {
            case "getRoomState":
                let roomFiles = await loadCachedRoomFiles(store: store)
                let snap = store.buildCanvasRoomSnapshot(
                    room: room,
                    loadedRoomFiles: roomFiles,
                    theme: RoomCanvasRuntimeBundle.themeSnapshot(isDark: isDarkSnapshot, fabInsetPx: fabInsetPx)
                )
                return (true, snap, nil, nil)
            case "listFiles":
                let wsID = try store.resolveAllowedWorkspace(in: room, handle: params["ws"].string)
                let dir = params["dir"].string ?? "."
                let all = params["all"].bool == true
                let cursor = params["cursor"].string
                let res = try await store.listWorkspaceDirectory(workspaceID: wsID, directory: dir, cursor: cursor, all: all)
                return (true, res, nil, nil)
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
                    return (true, meta, loaded.data, nil)
                }
                let wsID = try store.resolveAllowedWorkspace(in: room, handle: ws)
                let relPath = (params["path"].string ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                guard !relPath.isEmpty else { return (false, nil, nil, "缺少文件路径") }
                let raw = try await store.readWorkspaceRaw(workspaceID: wsID, relPath: relPath, preview: true)
                guard raw.data.count <= SummonStore.canvasMaxReadBytes else {
                    return (false, nil, nil, "文件过大，超出画布单次读取限制")
                }
                let mime = SummonStore.inferCanvasMimeType(header: raw.contentType, nameOrPath: relPath)
                let meta: SummonJSONValue = .object([
                    "path": .string(relPath),
                    "mimeType": .string(mime),
                    "size": .number(Double(raw.data.count)),
                    "revision": raw.revision.map { .number(Double($0)) } ?? .null,
                ])
                return (true, meta, raw.data, nil)
            case "readData":
                let name = (params["name"].string ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                guard name.range(of: SummonStore.canvasSafeDataNameRegex, options: .regularExpression) != nil else {
                    return (false, nil, nil, "无效的数据文件名")
                }
                let dataKey = "\(scopeKey)::\(name)"
                do {
                    let raw = try await store.readWorkspaceRaw(workspaceID: roomWsID, relPath: "canvas/data/\(name)", preview: false)
                    if let rev = raw.revision { dataRevisions[dataKey] = .exact(rev) }
                    else { dataRevisions.removeValue(forKey: dataKey) }
                    if name.lowercased().hasSuffix(".json") {
                        let parsed = try JSONDecoder().decode(SummonJSONValue.self, from: raw.data)
                        return (true, parsed, nil, nil)
                    }
                    let text = String(data: raw.data, encoding: .utf8) ?? ""
                    return (true, .string(text), nil, nil)
                } catch SummonAPIError.http(404, _, _) {
                    dataRevisions[dataKey] = .missing
                    return (true, .null, nil, nil)
                }
            case "writeData":
                let name = (params["name"].string ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                guard name.range(of: SummonStore.canvasSafeDataNameRegex, options: .regularExpression) != nil else {
                    return (false, nil, nil, "无效的数据文件名（禁止路径分隔符）")
                }
                let dataKey = "\(scopeKey)::\(name)"
                let dataVal = params["data"]
                let content: String
                if case .string(let s) = dataVal {
                    content = s
                } else {
                    let payload = dataVal == .null ? SummonJSONValue.object([:]) : dataVal
                    content = payload.prettyPrinted
                }
                var expectedRev: Int64? = nil
                var createOnly = false
                if let explicitObj = params.object, explicitObj.keys.contains("revision") {
                    if let rev = params["revision"].int64 { expectedRev = rev }
                    else if params["revision"] == .null { createOnly = true }
                } else if let tracked = dataRevisions[dataKey] {
                    switch tracked {
                    case .exact(let rev): expectedRev = rev
                    case .missing: createOnly = true
                    }
                }
                let saved = try await store.writeWorkspaceFile(
                    workspaceID: roomWsID,
                    relPath: "canvas/data/\(name)",
                    content: content,
                    revision: expectedRev,
                    createOnly: createOnly
                )
                if let rev = saved["revision"].int64 { dataRevisions[dataKey] = .exact(rev) }
                return (true, .object([
                    "ok": .bool(true),
                    "path": .string("canvas/data/\(name)"),
                    "revision": saved["revision"],
                    "saved": saved,
                ]), nil, nil)
            case "sendToBot":
                guard store.foreground, store.activeRoomID == room.id, mode == "canvas" else {
                    return (false, nil, nil, "当前画布未处于前台可见状态，已拒绝发送消息")
                }
                if params["userActivated"].bool == false {
                    return (false, nil, nil, "仅允许由你的明确点击触发向伙伴发消息，已拦截页面自动发送")
                }
                let text = (params["text"].string ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                guard !text.isEmpty else { return (false, nil, nil, "消息内容不能为空") }
                let activeTasks = store.tasksForRoom(room.id).filter { ["active", "waiting"].contains($0.status) }
                let targetBotID: String?
                let requestedTarget = params["targetBot"].string
                if let requestedTarget, !requestedTarget.isEmpty, requestedTarget != "auto" {
                    guard room.members.contains(requestedTarget), requestedTarget != "user" else {
                        return (false, nil, nil, "指定的目标伙伴不在当前群聊中")
                    }
                    targetBotID = requestedTarget
                } else if activeTasks.count == 1, let owner = activeTasks[0].owner_bot_id, room.members.contains(owner) {
                    targetBotID = owner
                } else {
                    targetBotID = store.resolveCanvasDesignLeadID(for: room)
                }
                guard let resolvedBotID = targetBotID else {
                    return (false, nil, nil, "当前群未找到可定向的负责伙伴，请改用底部输入框手动 @ 指定伙伴")
                }
                let targetName = store.name(for: resolvedBotID)
                let compact = params["compact"].bool == true
                clearPendingSend(reason: "已被新的发送请求替换")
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
                        reject: { msg in
                            continuation.resume(returning: .failure(.http(0, msg)))
                        }
                    )
                }
                switch result {
                case .success(let val): return (true, val, nil, nil)
                case .failure(let err): return (false, nil, nil, err.localizedDescription)
                }
            default:
                return (false, nil, nil, "不支持的画布方法：\(method)")
            }
        } catch {
            return (false, nil, nil, error.localizedDescription)
        }
    }

    private func loadCachedRoomFiles(store: SummonStore) async -> [SummonJSONValue] {
        if let cached = cachedRoomFiles, Date().timeIntervalSince(cached.fetchedAt) < 30.0 {
            return cached.items
        }
        if let items = try? await store.loadRoomFilesForCanvas(roomID: roomID) {
            cachedRoomFiles = (Date(), items)
            return items
        }
        return cachedRoomFiles?.items ?? []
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

    private static func safeCacheToken(_ value: String) -> String {
        Data(value.utf8).base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    private func cacheFileURL(file: String) -> URL? {
        guard let caches = try? FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true) else {
            return nil
        }
        let dir = caches.appending(path: "SummonCanvasCache", directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let safeRoom = Self.safeCacheToken(roomID)
        let safeFile = Self.safeCacheToken(file)
        return dir.appending(path: "\(safeRoom)__\(safeFile).json")
    }

    private func readDiskCache(file: String) -> RoomCanvasCachedPage? {
        guard let url = cacheFileURL(file: file),
              let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(RoomCanvasCachedPage.self, from: data)
    }

    private func writeDiskCache(_ page: RoomCanvasCachedPage) {
        guard let url = cacheFileURL(file: page.file),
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
