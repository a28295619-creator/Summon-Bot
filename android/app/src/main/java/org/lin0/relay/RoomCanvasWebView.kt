package org.lin0.relay

import android.annotation.SuppressLint
import android.graphics.Color
import android.os.Build
import android.util.Base64
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlin.coroutines.resume
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.launch
import java.io.ByteArrayInputStream

// Local WebView ordering only. The SDK resolves its Promise synchronously, but the
// evaluateJavascript callback can arrive after the next await continuation posts.
private class CanvasDeliveryReceipts {
    val arrivals = AtomicLong()
    val pending = ConcurrentHashMap<String, (Long) -> Unit>()

    @JavascriptInterface
    fun acknowledge(token: String) {
        pending.remove(token)?.invoke(arrivals.get())
    }
}

private class AndroidCanvasWebBridge(
    private val store: SummonStore,
    private val controller: RoomCanvasController,
    private val scope: CoroutineScope,
    private val webViewRef: () -> WebView?,
) {
    @Volatile
    var loadedMountId: String = ""
    // postMessage arrives on WebView's bridge thread. Count it before dispatching
    // to Main and through the JS completion of the last chunk/result.
    private val outstanding = AtomicInteger()
    private val decodeOrder = Mutex()
    val receipts = CanvasDeliveryReceipts()
    @Volatile private var parked = false
    private var parkGeneration = 0L
    private var paused = false
    var finished = false

    private fun live(id: String) = !parked && id == loadedMountId && controller.accepts(store, id)

    fun park(): Boolean {
        val view = webViewRef() ?: return false
        val id = loadedMountId
        if (!live(id)) return false
        parked = true
        val generation = ++parkGeneration
        view.clearFocus()
        view.isFocusable = false
        view.isEnabled = false
        view.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        val reusable = finished && outstanding.get() == 0
        view.postDelayed({
            if (parkGeneration == generation && loadedMountId == id && parked && !paused) controller.dropParkedPage(store, id)
        }, 1000L)
        view.evaluateJavascript("window.__summonParkCanvas?.(true)") { ok ->
            if (parkGeneration == generation && loadedMountId == id && parked) {
                if (ok == "true" && reusable && outstanding.get() == 0) {
                    paused = true
                    if (view.visibility == View.INVISIBLE) view.onPause()
                } else controller.dropParkedPage(store, id, unsafeMedia = ok != "true")
            }
        }
        return reusable
    }

    fun hide() {
        if (!parked) return
        val view = webViewRef() ?: return
        view.visibility = View.INVISIBLE
        if (paused) view.onPause()
    }

    fun resume(): Boolean {
        val view = webViewRef() ?: return false
        if (!paused || !parked || outstanding.get() != 0 || loadedMountId != controller.mountID) return false
        if (view.visibility == View.INVISIBLE) view.onResume()
        paused = false
        parked = false
        view.evaluateJavascript("window.__summonParkCanvas(false)", null)
        view.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
        view.isEnabled = true
        view.isFocusableInTouchMode = true
        view.isFocusable = true
        view.visibility = View.VISIBLE
        return true
    }

    private fun script(id: String, payload: SummonJson, receipt: String? = null): String {
        val key = RoomCanvasRuntimeBundle.jsonLiteral(SummonJson.Str("__summonCanvasReceive_$id"))
        val ack = if (receipt == null) "" else "window.__summonCanvasReceipt.acknowledge('$receipt');"
        return "(() => {window[$key](${RoomCanvasRuntimeBundle.jsonLiteral(payload)});${ack}return true})()"
    }

    fun sendEvent(payload: SummonJson) {
        val id = loadedMountId
        if (live(id)) webViewRef()?.evaluateJavascript(script(id, payload), null)
    }

    private suspend fun deliverHostMessage(payload: SummonJson, onReceipt: ((Long) -> Unit)? = null) {
        val id = loadedMountId
        val receipt = onReceipt?.let { UUID.randomUUID().toString() to it }
        val js = withContext(Dispatchers.Default) { script(id, payload, receipt?.first) }
        val view = webViewRef() ?: return
        if (!live(id)) return
        if (receipt != null) {
            receipts.pending[receipt.first] = { through ->
                // Admit earlier refreshes before closing their batch, then admit chained RPCs.
                scope.launch {
                    decodeOrder.withLock { if (live(id)) receipt.second(through) }
                }
            }
        }
        try {
            val delivered = suspendCancellableCoroutine<Boolean> { continuation ->
                view.evaluateJavascript(js) { result ->
                    if (continuation.isActive) continuation.resume(result == "true")
                }
            }
            if (!live(id)) return
            if (!delivered) controller.handleRuntimeError(store, id, tr("mobile.canvas.err_reply_failed"))
            else if (receipt != null && receipts.pending.remove(receipt.first) != null) {
                val through = receipts.arrivals.get()
                decodeOrder.withLock { if (live(id)) receipt.second(through) }
            }
        } finally {
            if (receipt != null) receipts.pending.remove(receipt.first)
        }
    }

    private suspend fun deliverBinaryRpcResult(rpcId: String, meta: SummonJson, bytes: ByteArray) {
        val b64 = withContext(Dispatchers.Default) { Base64.encodeToString(bytes, Base64.NO_WRAP) }
        val baseMap = meta.obj.orEmpty().toMutableMap()
        val chunkSize = 512 * 1024
        if (b64.length <= chunkSize) {
            baseMap["bytesBase64"] = SummonJson.Str(b64)
            deliverHostMessage(
                SummonJson.obj(
                    "kind" to SummonJson.Str("rpc_result"),
                    "id" to SummonJson.Str(rpcId),
                    "ok" to SummonJson.Bool(true),
                    "result" to SummonJson.Obj(baseMap),
                )
            )
            return
        }
        var idx = 0
        while (idx < b64.length && live(loadedMountId)) {
            val end = (idx + chunkSize).coerceAtMost(b64.length)
            deliverHostMessage(
                SummonJson.obj(
                    "kind" to SummonJson.Str("rpc_chunk"),
                    "id" to SummonJson.Str(rpcId),
                    "chunk" to SummonJson.Str(b64.substring(idx, end)),
                )
            )
            idx = end
        }
        baseMap["chunkedBase64"] = SummonJson.Bool(true)
        deliverHostMessage(
            SummonJson.obj(
                "kind" to SummonJson.Str("rpc_result"),
                "id" to SummonJson.Str(rpcId),
                "ok" to SummonJson.Bool(true),
                "result" to SummonJson.Obj(baseMap),
            )
        )
    }

    @JavascriptInterface
    fun postMessage(raw: String) {
        outstanding.incrementAndGet()
        val ticket = receipts.arrivals.incrementAndGet()
        val id = loadedMountId
        val hidden = parked
        val job = scope.launch {
            if (hidden || !live(id)) {
                controller.dropParkedPage(store, id)
                return@launch
            }
            // A small refresh must not overtake a large save during decoding. Release
            // the lock before entering the RPC. A receipt waits only for decoding.
            val json = decodeOrder.withLock {
                withContext(Dispatchers.Default) { runCatching { SummonJson.parse(raw) }.getOrNull() }
            } ?: return@launch
            if (!live(id)) return@launch
            when (json["kind"].string) {
                "ready" -> if (json["mountId"].string == id) controller.markMountReady(store, id)
                "runtime_error" -> if (json["mountId"].string == id) {
                    controller.handleRuntimeError(store, id, json["message"].string ?: tr("mobile.canvas.err_script"))
                }
                "rpc" -> {
                    val rpcId = json["id"].string ?: return@launch
                    val method = json["method"].string ?: return@launch
                    val params = json["params"]
                    val response = controller.handleRPC(store, id, ticket, method, params)
                    if (!live(id)) return@launch
                    if (response.ok && response.binaryBytes != null) {
                        deliverBinaryRpcResult(rpcId, response.result ?: SummonJson.obj(), response.binaryBytes)
                    } else {
                        val receipt: ((Long) -> Unit)? = if (method == "readData" || method == "writeData") {
                            { through -> controller.dataDelivered(store, id, params, ticket, through) }
                        } else null
                        deliverHostMessage(SummonJson.Obj(buildMap {
                            put("kind", SummonJson.Str("rpc_result"))
                            put("id", SummonJson.Str(rpcId))
                            put("ok", SummonJson.Bool(response.ok))
                            put("result", response.result ?: SummonJson.Null)
                            put("error", response.error.strOrNull())
                            if (!response.ok) put("status", SummonJson.Num(response.status.toDouble()))
                        }), receipt)
                    }
                }
            }
        }
        // All jobs share the per-mount composition scope. No View state on this thread.
        job.invokeOnCompletion { outstanding.decrementAndGet() }
    }
}

@Composable
fun RoomCanvasWebView(
    html: String,
    mountID: String,
    store: SummonStore,
    controller: RoomCanvasController,
    modifier: Modifier = Modifier,
) {
    key(mountID) {
        CanvasDocument(html, mountID, store, controller, modifier)
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun CanvasDocument(
    html: String, mountID: String, store: SummonStore, controller: RoomCanvasController, modifier: Modifier,
) {
    val scope = rememberCoroutineScope()
    val holder = remember(mountID) { arrayOfNulls<WebView>(1) }
    val bridge = remember(mountID) {
        AndroidCanvasWebBridge(store, controller, scope) { holder[0] }
    }

    DisposableEffect(mountID) {
        controller.parkWebView = bridge::park
        controller.hideWebView = bridge::hide
        controller.resumeWebView = bridge::resume
        controller.pushEventToWebView = { type, payload ->
            bridge.sendEvent(
                SummonJson.obj(
                    "kind" to SummonJson.Str("event"),
                    "type" to SummonJson.Str(type),
                    "payload" to payload,
                )
            )
        }
        onDispose {
            bridge.receipts.pending.clear()
            if (controller.mountID == bridge.loadedMountId) {
                controller.clearDataAccess()
                controller.pushEventToWebView = null
                controller.parkWebView = null
                controller.hideWebView = null
                controller.resumeWebView = null
            }
            bridge.loadedMountId = ""
            holder[0]?.let { view ->
                runCatching {
                    view.removeJavascriptInterface("__summonCanvasNative")
                    view.removeJavascriptInterface("__summonCanvasReceipt")
                    view.stopLoading()
                    view.loadUrl("about:blank")
                    view.destroy()
                }
            }
            holder[0] = null
        }
    }

    AndroidView(
        modifier = modifier,
        factory = { ctx ->
            WebView(ctx).apply {
                layoutParams = ViewGroup.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT,
                )
                setBackgroundColor(Color.TRANSPARENT)
                settings.apply {
                    javaScriptEnabled = true
                    allowFileAccess = false
                    allowContentAccess = false
                    domStorageEnabled = false
                    databaseEnabled = false
                    javaScriptCanOpenWindowsAutomatically = false
                    setSupportMultipleWindows(false)
                    mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                    mediaPlaybackRequiresUserGesture = false
                    setGeolocationEnabled(false)
                    cacheMode = WebSettings.LOAD_NO_CACHE
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        safeBrowsingEnabled = true
                    }
                }
                runCatching { CookieManager.getInstance().setAcceptThirdPartyCookies(this, false) }
                webChromeClient = WebChromeClient()
                webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean = true

                    override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                        val scheme = request?.url?.scheme?.lowercase().orEmpty()
                        if (scheme in setOf("http", "https", "file", "content", "ws", "wss", "ftp")) {
                            return WebResourceResponse(
                                "text/plain",
                                "utf-8",
                                403,
                                "Forbidden",
                                emptyMap(),
                                ByteArrayInputStream(ByteArray(0)),
                            )
                        }
                        return null
                    }

                    override fun onPageFinished(view: WebView?, url: String?) {
                        if (view == null || view !== holder[0] || bridge.loadedMountId != mountID ||
                            bridge.finished || !controller.accepts(store, mountID)) return
                        bridge.finished = true
                        // SDK ready precedes the body. Wait until the renderer can draw this DOM.
                        view.postVisualStateCallback(0L, object : WebView.VisualStateCallback() {
                            override fun onComplete(requestId: Long) {
                                if (view === holder[0] && bridge.loadedMountId == mountID) {
                                    controller.markPainted(store, mountID)
                                }
                            }
                        })
                    }

                    override fun onRenderProcessGone(view: WebView?, detail: RenderProcessGoneDetail?): Boolean {
                        scope.launch {
                            if (bridge.loadedMountId.isNotEmpty()) {
                                controller.handleRuntimeError(store, bridge.loadedMountId, tr("mobile.canvas.err_process_terminated"))
                            }
                        }
                        return true
                    }
                }
                addJavascriptInterface(bridge, "__summonCanvasNative")
                addJavascriptInterface(bridge.receipts, "__summonCanvasReceipt")
                holder[0] = this
                if (mountID.isNotEmpty()) {
                    bridge.loadedMountId = mountID
                    loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
                }
            }
        },
        update = { view -> holder[0] = view },
    )
}
