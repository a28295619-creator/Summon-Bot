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
        context.coordinator.store = store
        context.coordinator.controller = controller
        context.coordinator.bindEventPush()
        context.coordinator.loadIfNeeded(html: html, mountID: mountID)
    }

    static func dismantleUIView(_ webView: WKWebView, coordinator: Coordinator) {
        coordinator.teardown()
        webView.configuration.userContentController.removeScriptMessageHandler(forName: "summonCanvas")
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
        private var activeTasks: [UUID: Task<Void, Never>] = [:]

        init(store: SummonStore, controller: RoomCanvasController) {
            self.store = store
            self.controller = controller
        }

        func bindEventPush() {
            controller.pushEventToWebView = { [weak self] type, payload in
                self?.deliverHostMessage(.object([
                    "kind": .string("event"),
                    "type": .string(type),
                    "payload": payload,
                ]))
            }
        }

        func loadIfNeeded(html: String, mountID: String) {
            guard !mountID.isEmpty, loadedMountID != mountID, let webView else { return }
            cancelTasks()
            loadedMountID = mountID
            webView.loadHTMLString(html, baseURL: nil)
        }

        func teardown() {
            cancelTasks()
            if controller.mountID == loadedMountID {
                controller.pushEventToWebView = nil
            }
            loadedMountID = ""
        }

        private func cancelTasks() {
            for task in activeTasks.values { task.cancel() }
            activeTasks.removeAll()
        }

        func handleScriptMessage(_ message: WKScriptMessage) {
            guard message.name == "summonCanvas",
                  let rawText = message.body as? String,
                  let data = rawText.data(using: .utf8),
                  let json = try? JSONDecoder().decode(SummonJSONValue.self, from: data) else { return }
            let kind = json["kind"].string ?? ""
            if kind == "ready" {
                let incomingID = json["mountId"].string ?? ""
                controller.markMountReady(store: store, mountID: incomingID)
                return
            }
            if kind == "runtime_error" {
                let incomingID = json["mountId"].string ?? ""
                let msg = json["message"].string ?? "脚本异常"
                controller.handleRuntimeError(store: store, mountID: incomingID, message: msg)
                return
            }
            if kind == "rpc", let rpcID = json["id"].string, let method = json["method"].string {
                let params = json["params"]
                let currentMount = loadedMountID
                let taskID = UUID()
                let task = Task { [weak self] in
                    defer { self?.activeTasks.removeValue(forKey: taskID) }
                    guard let self else { return }
                    let response = await self.controller.handleRPC(
                        store: self.store,
                        incomingMountID: currentMount,
                        method: method,
                        params: params
                    )
                    guard !Task.isCancelled, self.loadedMountID == currentMount else { return }
                    if response.ok {
                        if let binaryData = response.binaryData {
                            self.deliverBinaryRpcResult(rpcID: rpcID, meta: response.result ?? .object([:]), data: binaryData)
                        } else {
                            self.deliverHostMessage(.object([
                                "kind": .string("rpc_result"),
                                "id": .string(rpcID),
                                "ok": .bool(true),
                                "result": response.result ?? .null,
                            ]))
                        }
                    } else {
                        self.deliverHostMessage(.object([
                            "kind": .string("rpc_result"),
                            "id": .string(rpcID),
                            "ok": .bool(false),
                            "error": .string(response.error ?? "操作失败"),
                        ]))
                    }
                }
                activeTasks[taskID] = task
            }
        }

        private func deliverBinaryRpcResult(rpcID: String, meta: SummonJSONValue, data: Data) {
            let b64 = data.base64EncodedString()
            var obj = meta.object ?? [:]
            let chunkSize = 512 * 1024
            if b64.count <= chunkSize {
                obj["bytesBase64"] = .string(b64)
                deliverHostMessage(.object([
                    "kind": .string("rpc_result"),
                    "id": .string(rpcID),
                    "ok": .bool(true),
                    "result": .object(obj),
                ]))
                return
            }
            var index = b64.startIndex
            while index < b64.endIndex {
                let next = b64.index(index, offsetBy: chunkSize, limitedBy: b64.endIndex) ?? b64.endIndex
                let slice = String(b64[index..<next])
                deliverHostMessage(.object([
                    "kind": .string("rpc_chunk"),
                    "id": .string(rpcID),
                    "chunk": .string(slice),
                ]))
                index = next
            }
            obj["chunkedBase64"] = .bool(true)
            deliverHostMessage(.object([
                "kind": .string("rpc_result"),
                "id": .string(rpcID),
                "ok": .bool(true),
                "result": .object(obj),
            ]))
        }

        private func deliverHostMessage(_ payload: SummonJSONValue) {
            guard let webView, !loadedMountID.isEmpty else { return }
            let receiverKey = RoomCanvasRuntimeBundle.jsonLiteral(.string("__summonCanvasReceive_\(loadedMountID)"))
            let jsonArg = RoomCanvasRuntimeBundle.jsonLiteral(payload)
            let js = "void(window[\(receiverKey)] && window[\(receiverKey)](\(jsonArg)));"
            webView.evaluateJavaScript(js, completionHandler: nil)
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
            controller.handleRuntimeError(store: store, mountID: loadedMountID, message: "画布渲染进程异常中止")
        }

        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            nil
        }
    }
}
