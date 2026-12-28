package org.lin0.relay

import android.annotation.SuppressLint
import android.graphics.Color
import android.os.Build
import android.util.Base64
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
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import java.io.ByteArrayInputStream

private class AndroidCanvasWebBridge(
    private val store: SummonStore,
    private val controller: RoomCanvasController,
    private val scope: CoroutineScope,
    private val webViewRef: () -> WebView?,
) {
    @Volatile
    var loadedMountId: String = ""
    private val activeJobs = mutableSetOf<Job>()

    fun cancelAll() {
        activeJobs.forEach { it.cancel() }
        activeJobs.clear()
    }

    fun deliverHostMessage(payload: SummonJson) {
        val mount = loadedMountId
        val view = webViewRef() ?: return
        if (mount.isEmpty()) return
        val keyLiteral = RoomCanvasRuntimeBundle.jsonLiteral(SummonJson.Str("__summonCanvasReceive_$mount"))
        val argLiteral = RoomCanvasRuntimeBundle.jsonLiteral(payload)
        val script = "void(window[$keyLiteral] && window[$keyLiteral]($argLiteral));"
        view.post {
            if (loadedMountId == mount) {
                view.evaluateJavascript(script, null)
            }
        }
    }

    private fun deliverBinaryRpcResult(rpcId: String, meta: SummonJson, bytes: ByteArray) {
        val b64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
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
        while (idx < b64.length) {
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
        scope.launch {
            val json = runCatching { SummonJson.parse(raw) }.getOrNull() ?: return@launch
            when (json["kind"].string.orEmpty()) {
                "ready" -> {
                    val incomingId = json["mountId"].string.orEmpty()
                    controller.markMountReady(store, incomingId)
                }
                "runtime_error" -> {
                    val incomingId = json["mountId"].string.orEmpty()
                    val msg = json["message"].string ?: "脚本异常"
                    controller.handleRuntimeError(store, incomingId, msg)
                }
                "rpc" -> {
                    val rpcId = json["id"].string ?: return@launch
                    val method = json["method"].string ?: return@launch
                    val params = json["params"]
                    val currentMount = loadedMountId
                    lateinit var job: Job
                    job = scope.launch(start = CoroutineStart.LAZY) {
                        try {
                            val response = controller.handleRPC(store, currentMount, method, params)
                            if (loadedMountId != currentMount) return@launch
                            if (response.ok) {
                                val binary = response.binaryBytes
                                if (binary != null) {
                                    deliverBinaryRpcResult(rpcId, response.result ?: SummonJson.obj(), binary)
                                } else {
                                    deliverHostMessage(
                                        SummonJson.obj(
                                            "kind" to SummonJson.Str("rpc_result"),
                                            "id" to SummonJson.Str(rpcId),
                                            "ok" to SummonJson.Bool(true),
                                            "result" to (response.result ?: SummonJson.Null),
                                        )
                                    )
                                }
                            } else {
                                deliverHostMessage(
                                    SummonJson.obj(
                                        "kind" to SummonJson.Str("rpc_result"),
                                        "id" to SummonJson.Str(rpcId),
                                        "ok" to SummonJson.Bool(false),
                                        "error" to SummonJson.Str(response.error ?: "操作失败"),
                                    )
                                )
                            }
                        } finally {
                            activeJobs.remove(job)
                        }
                    }
                    activeJobs.add(job)
                    job.start()
                }
            }
        }
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun RoomCanvasWebView(
    html: String,
    mountID: String,
    store: SummonStore,
    controller: RoomCanvasController,
    modifier: Modifier = Modifier,
) {
    val scope = rememberCoroutineScope()
    val holder = remember(mountID) { arrayOfNulls<WebView>(1) }
    val bridge = remember(mountID) {
        AndroidCanvasWebBridge(store, controller, scope) { holder[0] }
    }

    DisposableEffect(mountID) {
        controller.pushEventToWebView = { type, payload ->
            bridge.deliverHostMessage(
                SummonJson.obj(
                    "kind" to SummonJson.Str("event"),
                    "type" to SummonJson.Str(type),
                    "payload" to payload,
                )
            )
        }
        onDispose {
            bridge.cancelAll()
            if (controller.mountID == bridge.loadedMountId) {
                controller.pushEventToWebView = null
            }
            bridge.loadedMountId = ""
            holder[0]?.let { view ->
                runCatching {
                    view.removeJavascriptInterface("__summonCanvasNative")
                    view.stopLoading()
                    view.loadUrl("about:blank")
                    view.destroy()
                }
            }
            holder[0] = null
        }
    }

    key(mountID) {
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

                        override fun onRenderProcessGone(view: WebView?, detail: RenderProcessGoneDetail?): Boolean {
                            scope.launch {
                                if (bridge.loadedMountId.isNotEmpty()) {
                                    controller.handleRuntimeError(store, bridge.loadedMountId, "画布渲染进程异常中止")
                                }
                            }
                            return true
                        }
                    }
                    addJavascriptInterface(bridge, "__summonCanvasNative")
                    holder[0] = this
                    if (mountID.isNotEmpty()) {
                        bridge.loadedMountId = mountID
                        loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
                    }
                }
            },
            update = { view ->
                holder[0] = view
                if (mountID.isNotEmpty() && bridge.loadedMountId != mountID) {
                    bridge.cancelAll()
                    bridge.loadedMountId = mountID
                    view.loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
                }
            },
        )
    }
}
