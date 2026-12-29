import SwiftUI
import WebKit

@MainActor
private final class WeakCanvasMessageHandler: NSObject, WKScriptMessageHandler {
    weak var target: RoomCanvasWebView.Coordinator?

    init(target: RoomCanvasWebView.Coordinator) {
        self.target = target
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.handleScriptMessage(message)
    }
}

struct RoomCanvasWebView: UIViewRepresentable {
    let html: String
    let mountID: String
    let store: SummonStore
    let controller: RoomCanvasController
    let isDark: Bool

    func makeCoordinator() -> Coordinator {
        Coordinator(store: store, controller: controller)
    }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        config.defaultWebpagePreferences.allowsContentJavaScript = true

        let contentController = WKUserContentController()
        let proxy = WeakCanvasMessageHandler(target: context.coordinator)
        contentController.add(proxy, name: "summonCanvas")
        contentController.add(proxy, name: "summonCanvasReceipt")
        config.userContentController = contentController

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.allowsBackForwardNavigationGestures = false
        webView.allowsLinkPreview = false

        context.coordinator.webView = webView
        context.coordinator.bindEventPush()
        context.coordinator.loadIfNeeded(html: html, mountID: mountID)
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        guard controller.mountID == mountID else { return }
        context.coordinator.store = store
        context.coordinator.controller = controller
        context.coordinator.bindEventPush()
        context.coordinator.loadIfNeeded(html: html, mountID: mountID)
    }

    static func dismantleUIView(_ webView: WKWebView, coordinator: Coordinator) {
        coordinator.teardown()
        webView.configuration.userContentController.removeScriptMessageHandler(forName: "summonCanvas")
        webView.configuration.userContentController.removeScriptMessageHandler(forName: "summonCanvasReceipt")
        webView.navigationDelegate = nil
        webView.uiDelegate = nil
        webView.stopLoading()
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        var store: SummonStore
        var controller: RoomCanvasController
        weak var webView: WKWebView?
        private var loadedMountID: String = ""
        private var documentNavigation: WKNavigation?
        private var finished = false
        private var parked = false
        private var paused = false
        private var pauseTimeout: Task<Void, Never>?
        private var activeTasks: [UUID: Task<Void, Never>] = [:]
        private var arrivals: UInt64 = 0
        private var nextEntry: UInt64 = 1
        private var decodedWaiters: [UInt64: CheckedContinuation<Void, Never>] = [:]
        private var receipts: [String: (UInt64) -> Void] = [:]

        init(store: SummonStore, controller: RoomCanvasController) {
            self.store = store
            self.controller = controller
        }

        func bindEventPush() {
            controller.parkWebView = { [weak self] in self?.park() ?? false }
            controller.hideWebView = { [weak self] in
                guard let self, self.parked else { return }
                self.webView?.isHidden = true
            }
            controller.resumeWebView = { [weak self] in self?.resume() ?? false }
            controller.pushEventToWebView = { [weak self] type, payload in
                guard let self, self.live(self.loadedMountID) else { return }
                let js = Self.script(self.loadedMountID, .object([
                    "kind": .string("event"),
                    "type": .string(type),
                    "payload": payload,
                ]))
                self.webView?.evaluateJavaScript(js, completionHandler: nil)
            }
        }

        private func live(_ id: String) -> Bool {
            !parked && loadedMountID == id && controller.accepts(store, id)
        }

        private func park() -> Bool {
            let id = loadedMountID
            guard let webView, live(id) else { return false }
            parked = true
            webView.endEditing(true)
            webView.isUserInteractionEnabled = false
            webView.accessibilityElementsHidden = true
            webView.setAllMediaPlaybackSuspended(true, completionHandler: nil)
            guard finished, activeTasks.isEmpty else {
                cancelTasks()
                return false
            }
            // This barrier closes the bridge immediately. Hiding the view belongs to slide completion.
            webView.evaluateJavaScript("document.activeElement?.blur?.(); true") { [weak self] value, error in
                guard let self, self.loadedMountID == id, self.parked else { return }
                self.pauseTimeout?.cancel()
                if error == nil, value as? Bool == true, self.activeTasks.isEmpty {
                    self.paused = true
                } else {
                    self.controller.dropParkedPage(self.store, id)
                }
            }
            pauseTimeout = Task { [weak self] in
                try? await Task.sleep(for: .seconds(1))
                guard !Task.isCancelled, let self, self.parked, !self.paused else { return }
                self.controller.dropParkedPage(self.store, id)
            }
            return true
        }

        private func resume() -> Bool {
            guard let webView, paused, parked, controller.mountID == loadedMountID, activeTasks.isEmpty else { return false }
            paused = false
            parked = false
            webView.isHidden = false
            webView.isUserInteractionEnabled = true
            webView.accessibilityElementsHidden = false
            webView.setAllMediaPlaybackSuspended(false, completionHandler: nil)
            return true
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            let id = loadedMountID
            guard webView === self.webView, navigation === documentNavigation, live(id), !finished else { return }
            finished = true
            // The head script posts ready before the body. Cross a rendering opportunity
            // after navigation in an isolated content world, without changing the page SDK.
            webView.callAsyncJavaScript(
                "await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); return true",
                arguments: [:], in: nil, in: .defaultClient
            ) { [weak self] result in
                guard let self, self.live(id) else { return }
                if case .success = result {
                    self.controller.markPainted(store: self.store, id: id)
                } else {
                    self.controller.handleRuntimeError(store: self.store, mountID: id, message: SummonI18n.active.t("mobile.canvas.err_paint_failed"))
                }
            }
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            guard webView === self.webView, navigation === documentNavigation, !finished, live(loadedMountID) else { return }
            controller.handleRuntimeError(store: store, mountID: loadedMountID, message: error.localizedDescription)
        }

        func loadIfNeeded(html: String, mountID: String) {
            guard !mountID.isEmpty, loadedMountID != mountID, let webView else { return }
            cancelTasks()
            finished = false
            loadedMountID = mountID
            documentNavigation = webView.loadHTMLString(html, baseURL: nil)
        }

        func teardown() {
            documentNavigation = nil
            cancelTasks()
            if controller.mountID == loadedMountID {
                controller.clearDataAccess()
                controller.pushEventToWebView = nil
                controller.parkWebView = nil
                controller.hideWebView = nil
                controller.resumeWebView = nil
            }
            loadedMountID = ""
        }

        private func cancelTasks() {
            pauseTimeout?.cancel()
            for task in activeTasks.values { task.cancel() }
            activeTasks.removeAll()
            receipts.removeAll()
            nextEntry = arrivals + 1
            let waiters = decodedWaiters.values
            decodedWaiters.removeAll()
            for waiter in waiters { waiter.resume() }
        }

        func handleScriptMessage(_ message: WKScriptMessage) {
            guard message.webView === webView,
                  message.frameInfo.isMainFrame, let raw = message.body as? String else { return }
            let id = loadedMountID
            guard live(id) else {
                controller.dropParkedPage(store, id)
                return
            }
            if message.name == "summonCanvasReceipt" {
                acknowledge(raw, id: id)
            } else if message.name == "summonCanvas" {
                enqueue(id, raw: raw)
            }
        }

        private func acknowledge(_ token: String, id: String) {
            guard let receipt = receipts.removeValue(forKey: token) else { return }
            // Finish admitting earlier refreshes before closing their batch. This marker
            // precedes the RPC posted by a Promise continuation in the same document.
            enqueue(id, receipt: receipt)
        }

        private func enqueue(_ id: String, raw: String? = nil, receipt: ((UInt64) -> Void)? = nil) {
            arrivals += 1
            let ticket = arrivals
            // Keep the request in flight until JS has accepted the last result,
            // including every preceding image chunk. The SDK has no RPC timeout.
            let taskID = UUID()
            activeTasks[taskID] = Task { [weak self] in
                guard let self else { return }
                defer { self.activeTasks.removeValue(forKey: taskID) }
                let decoded: SummonJSONValue?
                if let raw {
                    decoded = await Task.detached(priority: .userInitiated) {
                        try? JSONDecoder().decode(SummonJSONValue.self, from: Data(raw.utf8))
                    }.value
                } else {
                    decoded = nil
                }
                // A small refresh must not overtake a large save during decoding.
                // Only admission is ordered. Never wait for the previous RPC to finish.
                guard !Task.isCancelled, self.live(id) else { return }
                if ticket != self.nextEntry {
                    await withCheckedContinuation { self.decodedWaiters[ticket] = $0 }
                    guard !Task.isCancelled, self.live(id) else { return }
                }
                self.nextEntry += 1
                self.decodedWaiters.removeValue(forKey: self.nextEntry)?.resume()
                if let receipt { receipt(ticket); return }
                guard let json = decoded else { return }
                switch json["kind"].string {
                case "ready" where json["mountId"].string == id:
                    self.controller.markMountReady(store: self.store, mountID: id)
                case "runtime_error" where json["mountId"].string == id:
                    self.controller.handleRuntimeError(store: self.store, mountID: id, message: json["message"].string ?? SummonI18n.active.t("mobile.canvas.err_script"))
                case "rpc":
                    guard let rpcID = json["id"].string, let method = json["method"].string else { return }
                    let response = await self.controller.handleRPC(
                        store: self.store, incomingMountID: id, ticket: ticket, method: method, params: json["params"]
                    )
                    guard !Task.isCancelled, self.live(id) else { return }
                    var result = response.result ?? .null
                    if response.ok, let data = response.binaryData {
                        var meta = result.object ?? [:]
                        let chunkBytes = 384 * 1024 // a multiple of three, 512 KiB after encoding
                        if data.count <= chunkBytes {
                            let encoded = await Task.detached { data.base64EncodedString() }.value
                            meta["bytesBase64"] = .string(encoded)
                        } else {
                            for start in stride(from: 0, to: data.count, by: chunkBytes) {
                                guard !Task.isCancelled, self.live(id) else { return }
                                let chunk = await Task.detached {
                                    data.subdata(in: start..<min(start + chunkBytes, data.count)).base64EncodedString()
                                }.value
                                guard await self.deliver(id, .object([
                                    "kind": .string("rpc_chunk"), "id": .string(rpcID), "chunk": .string(chunk)
                                ])) else { return }
                            }
                            meta["chunkedBase64"] = .bool(true)
                        }
                        result = .object(meta)
                    }
                    var receipt: ((UInt64) -> Void)?
                    if method == "readData" || method == "writeData" {
                        let params = json["params"]
                        receipt = { [weak self] through in
                            guard let self, self.live(id) else { return }
                            self.controller.dataDelivered(self.store, id: id, params: params, ticket: ticket, through: through)
                        }
                    }
                    var reply: [String: SummonJSONValue] = [
                        "kind": .string("rpc_result"), "id": .string(rpcID), "ok": .bool(response.ok),
                        "result": result, "error": response.error.map(SummonJSONValue.string) ?? .null,
                    ]
                    if !response.ok { reply["status"] = .number(Double(response.status)) }
                    _ = await self.deliver(id, .object(reply), onReceipt: receipt)
                default: break
                }
            }
        }

        nonisolated private static func script(_ id: String, _ payload: SummonJSONValue, receipt: String? = nil) -> String {
            let key = RoomCanvasRuntimeBundle.jsonLiteral(.string("__summonCanvasReceive_\(id)"))
            let ack = receipt.map { "window.webkit.messageHandlers.summonCanvasReceipt.postMessage('\($0)');" } ?? ""
            return "(() => {window[\(key)](\(RoomCanvasRuntimeBundle.jsonLiteral(payload)));\(ack)return true})()"
        }

        private func deliver(_ id: String, _ payload: SummonJSONValue, onReceipt: ((UInt64) -> Void)? = nil) async -> Bool {
            let token = onReceipt.map { _ in UUID().uuidString }
            let js = await Task.detached(priority: .userInitiated) { Coordinator.script(id, payload, receipt: token) }.value
            guard !Task.isCancelled, live(id), let webView else { return false }
            if let token, let onReceipt { receipts[token] = onReceipt }
            defer { if let token { receipts.removeValue(forKey: token) } }
            let delivered: Bool = await withCheckedContinuation { continuation in
                webView.evaluateJavaScript(js) { value, error in
                    continuation.resume(returning: error == nil && value as? Bool == true)
                }
            }
            guard !Task.isCancelled, live(id) else { return false }
            if !delivered { controller.handleRuntimeError(store: store, mountID: id, message: SummonI18n.active.t("mobile.canvas.err_reply_failed")) }
            if delivered, let token { acknowledge(token, id: id) }
            return delivered
        }

        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction) async -> WKNavigationActionPolicy {
            let url = navigationAction.request.url
            if navigationAction.navigationType == .other,
               (url == nil || url?.absoluteString == "about:blank") {
                return .allow
            }
            return .cancel
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            guard !loadedMountID.isEmpty else { return }
            controller.handleRuntimeError(store: store, mountID: loadedMountID, message: SummonI18n.active.t("mobile.canvas.err_process_terminated"))
        }

        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            nil
        }
    }
}
