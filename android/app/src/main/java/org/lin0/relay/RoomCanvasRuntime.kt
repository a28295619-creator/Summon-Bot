package org.lin0.relay

import android.content.Context
import android.util.Base64
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

data class RoomCanvasRuntimeBundle(
    val version: Int,
    val csp: String,
    val sdkTemplate: String,
    val workbenchHtml: String,
) {
    companion object {
        @Volatile
        private var cached: RoomCanvasRuntimeBundle? = null

        fun load(context: Context): RoomCanvasRuntimeBundle {
            cached?.let { return it }
            val loaded = runCatching {
                val raw = context.assets.open("room-canvas-runtime.json").bufferedReader().use { it.readText() }
                val json = JSONObject(raw)
                RoomCanvasRuntimeBundle(
                    version = json.optInt("version", 1),
                    csp = json.optString("csp", DEFAULT_CSP),
                    sdkTemplate = json.optString("sdkTemplate", ""),
                    workbenchHtml = json.optString("workbenchHtml", DEFAULT_FALLBACK_HTML),
                )
            }.getOrElse {
                RoomCanvasRuntimeBundle(1, DEFAULT_CSP, "", DEFAULT_FALLBACK_HTML)
            }
            cached = loaded
            return loaded
        }

        private const val DEFAULT_CSP =
            "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'unsafe-inline' blob:; img-src data: blob:; media-src blob:; font-src data: blob:; connect-src 'none'; form-action 'none';"
        private const val DEFAULT_FALLBACK_HTML =
            "<!doctype html><html><head><meta charset=\"utf-8\"></head><body><p>Canvas runtime bundle unavailable.</p></body></html>"

        fun themeSnapshot(isDark: Boolean, fabInsetPx: Int = 76): SummonJson {
            val insetVal = "${fabInsetPx.coerceAtLeast(0)}px"
            val vars = if (isDark) {
                mapOf(
                    "--bg" to SummonJson.Str("#0B0C10"),
                    "--surface" to SummonJson.Str("#151720"),
                    "--ink" to SummonJson.Str("#EDF0F7"),
                    "--ink-2" to SummonJson.Str("#C6CCDA"),
                    "--muted" to SummonJson.Str("#A2A8BA"),
                    "--faint" to SummonJson.Str("#6E7486"),
                    "--line" to SummonJson.Str("rgba(255,255,255,0.12)"),
                    "--accent" to SummonJson.Str("#7FC2A0"),
                    "--hover" to SummonJson.Str("rgba(255,255,255,0.06)"),
                    "--summon-canvas-fab-bottom" to SummonJson.Str(insetVal),
                )
            } else {
                mapOf(
                    "--bg" to SummonJson.Str("#F8F6F1"),
                    "--surface" to SummonJson.Str("#FFFFFF"),
                    "--ink" to SummonJson.Str("#1F1D1A"),
                    "--ink-2" to SummonJson.Str("#423E37"),
                    "--muted" to SummonJson.Str("#6B675E"),
                    "--faint" to SummonJson.Str("#989388"),
                    "--line" to SummonJson.Str("rgba(31,29,26,0.10)"),
                    "--accent" to SummonJson.Str("#5F7B6A"),
                    "--hover" to SummonJson.Str("rgba(31,29,26,0.04)"),
                    "--summon-canvas-fab-bottom" to SummonJson.Str(insetVal),
                )
            }
            return SummonJson.obj("dark" to SummonJson.Bool(isDark), "vars" to SummonJson.Obj(vars))
        }

        fun jsonLiteral(value: SummonJson): String {
            val raw = when (value) {
                is SummonJson.Str -> JSONObject.quote(value.value)
                is SummonJson.Num -> if (value.value.isFinite() && value.value % 1.0 == 0.0) value.value.toLong().toString() else value.value.toString()
                is SummonJson.Bool -> value.value.toString()
                SummonJson.Null -> "null"
                is SummonJson.Arr -> (value.encode() as JSONArray).toString()
                is SummonJson.Obj -> (value.encode() as JSONObject).toString()
            }
            return raw.replace("</", "<\\/")
        }

        private val HEAD_OPEN_RE = Regex("<head[^>]*>", RegexOption.IGNORE_CASE)
        private val VIEWPORT_META_RE = Regex("<meta[^>]+name\\s*=\\s*[\"']?viewport[\"']?", RegexOption.IGNORE_CASE)

        fun injectHTML(context: Context, rawHtml: String, mountId: String, isDark: Boolean, fabInsetPx: Int = 76): String {
            val bundle = load(context)
            val cspMeta = """<meta http-equiv="Content-Security-Policy" content="${bundle.csp}">"""
            val mountLiteral = jsonLiteral(SummonJson.Str(mountId))
            val themeLiteral = jsonLiteral(themeSnapshot(isDark, fabInsetPx))
            val sdkBody = bundle.sdkTemplate
                .replace("__SUMMON_MOUNT_ID__", mountLiteral)
                .replace("__SUMMON_INITIAL_THEME__", themeLiteral)
                .replace("__SUMMON_TRANSPORT__", "\"android\"")
            val sdkTag = "<script>\n$sdkBody\n</script>"
            val viewportMeta = if (VIEWPORT_META_RE.containsMatchIn(rawHtml)) {
                ""
            } else {
                """<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">""" + "\n"
            }
            val match = HEAD_OPEN_RE.find(rawHtml)
            if (match != null) {
                val idx = match.range.last + 1
                return rawHtml.substring(0, idx) + "\n$viewportMeta$cspMeta\n$sdkTag\n" + rawHtml.substring(idx)
            }
            return "<!doctype html><html><head><meta charset=\"utf-8\">\n$viewportMeta$cspMeta\n$sdkTag\n</head><body>$rawHtml</body></html>"
        }
    }
}

data class RoomCanvasFileItem(
    val name: String,
    val path: String,
    val mtime: Long,
    val size: Long,
)

data class RoomCanvasHistoryItem(
    val name: String,
    val path: String,
    val mtime: Long,
)

data class RoomCanvasUpdateNotice(
    val file: String,
    val mtime: Long,
    val size: Long,
)

class RoomCanvasPendingSend(
    val id: String,
    val roomId: String,
    val text: String,
    val targetBotId: String,
    val targetName: String,
    val compact: Boolean,
    private val deferred: CompletableDeferred<Result<SummonJson>>,
) {
    fun resolve(value: SummonJson) {
        deferred.complete(Result.success(value))
    }

    fun reject(reason: String) {
        deferred.complete(Result.failure(SummonApiException(reason)))
    }
}

data class RoomCanvasRpcResponse(
    val ok: Boolean,
    val result: SummonJson? = null,
    val binaryBytes: ByteArray? = null,
    val error: String? = null,
)

class RoomCanvasController(
    val roomID: String,
    private val context: Context,
    private val scope: CoroutineScope,
) {
    var mode by mutableStateOf("chat")
        private set
    var activeFile by mutableStateOf("index.html")
        private set
    var files by mutableStateOf<List<RoomCanvasFileItem>>(emptyList())
        private set
    var history by mutableStateOf<List<RoomCanvasHistoryItem>>(emptyList())
        private set
    var catalogChecked by mutableStateOf(false)
        private set
    var catalogLoading by mutableStateOf(false)
        private set
    var catalogError by mutableStateOf<String?>(null)
        private set

    var mountID by mutableStateOf("")
        private set
    var mountedHTML by mutableStateOf<String?>(null)
        private set
    var mountedFile by mutableStateOf("")
        private set
    var mountLoading by mutableStateOf(false)
        private set
    var mountReady by mutableStateOf(false)
        private set
    var mountProgressText by mutableStateOf("正在读取画布…")
        private set
    var crashNotice by mutableStateOf<String?>(null)
        private set
    var updateAvailable by mutableStateOf<RoomCanvasUpdateNotice?>(null)
        private set
    var pendingSend by mutableStateOf<RoomCanvasPendingSend?>(null)
        private set
    var homeIsCanvas by mutableStateOf(false)
        private set
    var homeFile by mutableStateOf("index.html")
        private set
    var splitChatCollapsed by mutableStateOf(false)
        private set
    var splitChatWidth by mutableDoubleStateOf(360.0)
        private set
    var busyAction by mutableStateOf(false)
        private set
    var toastMessage by mutableStateOf<String?>(null)
        private set

    val isCanvasActive: Boolean get() = mode == "canvas"
    val hasCanvasFiles: Boolean get() = files.isNotEmpty()

    private sealed class CanvasDataRevision {
        data class Exact(val value: Long) : CanvasDataRevision()
        data object Missing : CanvasDataRevision()
    }

    private val prefs = context.getSharedPreferences("SummonNative.canvas.v1", Context.MODE_PRIVATE)
    private var scopeKey = ""
    private var checkedAtMs = 0L
    private var failedAtMs = 0L
    private var mountedVersion: Pair<Long, Long>? = null
    private var mountedFromCache = false
    private var pendingCacheSource: CachedCanvasPage? = null
    private val dataRevisions = mutableMapOf<String, CanvasDataRevision>()
    private var cachedRoomFiles: Pair<Long, List<SummonJson>>? = null
    private var probeJob: Job? = null
    private var retryJob: Job? = null
    private var debounceProbeJob: Job? = null
    private var loadJob: Job? = null
    private var readyTimerJob: Job? = null
    private var toastJob: Job? = null
    private var isDarkSnapshot = false
    private var fabInsetPx = 76
    internal var pushEventToWebView: ((String, SummonJson) -> Unit)? = null

    init {
        val savedWidth = prefs.getFloat(SPLIT_WIDTH_KEY, 360f).toDouble()
        if (savedWidth in 280.0..560.0) splitChatWidth = savedWidth
    }

    private data class CachedCanvasPage(
        val scope: String,
        val file: String,
        val mtime: Long,
        val size: Long,
        val html: String,
    )

    fun historyForActiveFile(file: String? = null): List<RoomCanvasHistoryItem> {
        val target = file ?: resolvedDefaultFile()
        val stem = target.replace(Regex("\\.html?$", RegexOption.IGNORE_CASE), "")
        val re = Regex("^${Regex.escape(stem)}\\.\\d{4}-\\d{2}-\\d{2}T", RegexOption.IGNORE_CASE)
        return history.filter { re.containsMatchIn(it.name) }
    }

    fun resolvedDefaultFile(preferred: String? = null): String {
        if (files.isNotEmpty()) {
            if (!preferred.isNullOrBlank() && files.any { it.name == preferred }) return preferred
            if (files.any { it.name == "index.html" }) return "index.html"
            return files.first().name
        }
        return preferred?.ifBlank { null } ?: "index.html"
    }

    private fun storageKey(store: SummonStore): String =
        "${store.settings.storageKey}::${store.activeNodeID ?: "local"}::$roomID"

    private fun computeScope(store: SummonStore, room: SummonRoom): String =
        "${store.settings.storageKey}|${store.activeNodeID ?: "local"}|${store.historyEpoch.orEmpty()}|${room.id}|${store.roomWorkspaceId(room)}"

    private fun readHomePref(skey: String): Pair<String, String>? {
        val raw = prefs.getString("home:$skey", null) ?: return null
        val json = runCatching { JSONObject(raw) }.getOrNull() ?: return null
        val m = json.optString("mode", "")
        val f = json.optString("file", "index.html").ifBlank { "index.html" }
        return if (m == "chat" || m == "canvas") m to f else null
    }

    private fun writeHomePref(skey: String, modeValue: String, fileValue: String) {
        val obj = JSONObject().put("mode", modeValue).put("file", fileValue)
        prefs.edit().putString("home:$skey", obj.toString()).apply()
    }

    private fun readBootSentinel(skey: String): Pair<String, String>? {
        val raw = prefs.getString("boot:$skey", null) ?: return null
        val json = runCatching { JSONObject(raw) }.getOrNull() ?: return null
        val state = json.optString("state", "")
        val file = json.optString("file", "")
        return if (state.isNotEmpty()) state to file else null
    }

    private fun writeBootSentinel(skey: String, state: String?, file: String = "") {
        if (state == null) {
            prefs.edit().remove("boot:$skey").apply()
        } else {
            val obj = JSONObject().put("state", state).put("file", file).put("at", System.currentTimeMillis())
            prefs.edit().putString("boot:$skey", obj.toString()).apply()
        }
    }

    fun bootstrap(store: SummonStore, isDark: Boolean) {
        isDarkSnapshot = isDark
        val room = store.room(roomID)
        if (room == null || room.isHub || room.isArchived) {
            dispose(store)
            mode = "chat"
            return
        }
        val nextScope = computeScope(store, room)
        val skey = storageKey(store)
        if (scopeKey != nextScope) {
            val previousSentinel = readBootSentinel(skey)
            dispose(store, clearSentinel = mountID.isNotEmpty())
            scopeKey = nextScope
            files = emptyList()
            history = emptyList()
            catalogChecked = false
            checkedAtMs = 0L
            failedAtMs = 0L
            dataRevisions.clear()
            cachedRoomFiles = null
            splitChatCollapsed = prefs.getBoolean("collapsed:$skey", false)
            val pref = readHomePref(skey)
            homeIsCanvas = pref?.first == "canvas"
            homeFile = pref?.second ?: "index.html"
            val sessionSaved = store.canvasSessionViews[skey]
            val initial = sessionSaved ?: pref
            if (initial != null && initial.first == "canvas") {
                val target = initial.second.ifBlank { "index.html" }
                if (sessionSaved == null && previousSentinel != null && previousSentinel.first == "mounting" && previousSentinel.second == target) {
                    writeBootSentinel(skey, null)
                    mode = "chat"
                    activeFile = target
                    store.canvasSessionViews[skey] = "chat" to target
                    crashNotice = "上次加载画布「$target」时异常中断，已自动安全打开群聊。"
                } else {
                    mode = "canvas"
                    activeFile = target
                    store.canvasSessionViews[skey] = "canvas" to target
                }
            } else {
                mode = "chat"
                activeFile = initial?.second?.ifBlank { "index.html" } ?: "index.html"
                store.canvasSessionViews[skey] = "chat" to activeFile
            }
        }
        if (store.protocolReady) {
            probe(store, force = false)
            if (mode == "canvas" && mountedHTML == null && !mountLoading) {
                loadCanvas(store, activeFile, fresh = false, isDark = isDark)
            }
        }
    }

    fun updateTheme(isDark: Boolean) {
        if (isDarkSnapshot == isDark) return
        isDarkSnapshot = isDark
        if (mountReady) {
            pushEventToWebView?.invoke("theme.changed", RoomCanvasRuntimeBundle.themeSnapshot(isDark, fabInsetPx))
        }
    }

    fun updateFabInset(fabVisible: Boolean) {
        val nextInset = if (fabVisible) 76 else 0
        if (fabInsetPx == nextInset) return
        fabInsetPx = nextInset
        if (mountReady) {
            pushEventToWebView?.invoke("theme.changed", RoomCanvasRuntimeBundle.themeSnapshot(isDarkSnapshot, nextInset))
        }
    }

    fun notifyRoomDataChanged() {
        cachedRoomFiles = null
        if (mountReady) {
            pushEventToWebView?.invoke("data.changed", SummonJson.obj("roomId" to SummonJson.Str(roomID)))
        }
    }

    fun handleStreamEvent(store: SummonStore, eventType: String) {
        cachedRoomFiles = null
        val room = store.room(roomID) ?: return
        if (room.isHub || room.isArchived) return
        debounceProbeJob?.cancel()
        val delayMs = if (eventType == "file") 250L else 700L
        debounceProbeJob = scope.launch {
            delay(delayMs)
            probe(store, force = true)
        }
    }

    fun probe(store: SummonStore, force: Boolean) {
        val room = store.room(roomID) ?: return
        if (!store.protocolReady || room.isHub || room.isArchived) return
        if (catalogLoading && !force) return
        val now = System.currentTimeMillis()
        if (!force) {
            if (checkedAtMs > 0L && catalogError == null && now - checkedAtMs < 5000L) return
            if (failedAtMs > 0L && now - failedAtMs < 2000L) return
        }
        retryJob?.cancel(); retryJob = null
        probeJob?.cancel()
        val expectedScope = computeScope(store, room)
        val prevSigs = files.associate { it.name to "${it.mtime}:${it.size}" }
        catalogLoading = true
        val roomWsId = store.roomWorkspaceId(room)
        probeJob = scope.launch {
            try {
                val listing = store.listWorkspaceDirectory(roomWsId, "canvas", all = true)
                if (scopeKey != expectedScope) return@launch
                val items = listing["items"].array ?: listing["entries"].array.orEmpty()
                val htmlFiles = items.mapNotNull { entry ->
                    val kind = entry["kind"].string ?: entry["type"].string.orEmpty()
                    if (kind == "directory") return@mapNotNull null
                    val rawPath = entry["path"].string.orEmpty()
                    val name = entry["name"].string ?: rawPath.substringAfterLast('/')
                    if (!HTML_EXT_RE.containsMatchIn(name)) return@mapNotNull null
                    val path = rawPath.ifEmpty { "canvas/$name" }
                    val mtime = entry["mtime_ms"].long ?: entry["mtime"].long ?: 0L
                    val size = entry["size"].long ?: 0L
                    RoomCanvasFileItem(name, path, mtime, size)
                }.sortedWith { a, b ->
                    when {
                        a.name == "index.html" && b.name != "index.html" -> -1
                        b.name == "index.html" && a.name != "index.html" -> 1
                        else -> a.name.compareTo(b.name, ignoreCase = true)
                    }
                }
                files = htmlFiles
                catalogError = null
                failedAtMs = 0L
                checkedAtMs = System.currentTimeMillis()
                catalogChecked = true
                if (htmlFiles.isNotEmpty() && !isCanvasActive && htmlFiles.none { it.name == activeFile }) {
                    activeFile = resolvedDefaultFile(activeFile)
                }
                if (isCanvasActive && !mountLoading && mountedFile.isNotEmpty()) {
                    val updated = htmlFiles.firstOrNull { it.name == mountedFile }
                    if (updated == null) {
                        if (mountedFromCache) clearDiskCache()
                        handleCanvasFailure(store, mountedFile, "文件已移除或访问权限已变更")
                    } else {
                        val prevSig = prevSigs[mountedFile]
                        val nextSig = "${updated.mtime}:${updated.size}"
                        val mv = mountedVersion
                        val changedVsMounted = if (mv != null) {
                            mv.first != updated.mtime || mv.second != updated.size
                        } else {
                            prevSig != null && prevSig != nextSig
                        }
                        if (changedVsMounted) {
                            updateAvailable = RoomCanvasUpdateNotice(updated.name, updated.mtime, updated.size)
                        }
                    }
                }
                val histItems = runCatching {
                    val histListing = store.listWorkspaceDirectory(roomWsId, "canvas/.history", all = true)
                    val rawHist = histListing["items"].array ?: histListing["entries"].array.orEmpty()
                    rawHist.mapNotNull { entry ->
                        val kind = entry["kind"].string ?: entry["type"].string.orEmpty()
                        if (kind == "directory") return@mapNotNull null
                        val rawPath = entry["path"].string.orEmpty()
                        val name = entry["name"].string ?: rawPath.substringAfterLast('/')
                        if (!HTML_EXT_RE.containsMatchIn(name)) return@mapNotNull null
                        val path = rawPath.ifEmpty { "canvas/.history/$name" }
                        val mtime = entry["mtime_ms"].long ?: entry["mtime"].long ?: 0L
                        RoomCanvasHistoryItem(name, path, mtime)
                    }.sortedByDescending { it.name }
                }.getOrElse { emptyList() }
                if (scopeKey != expectedScope) return@launch
                history = histItems
                checkedAtMs = System.currentTimeMillis()
                catalogLoading = false
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (scopeKey != expectedScope) return@launch
                catalogLoading = false
                val status = (error as? SummonApiException)?.status
                if (status in setOf(401, 403, 404)) {
                    files = emptyList()
                    history = emptyList()
                    catalogError = null
                    failedAtMs = 0L
                    checkedAtMs = System.currentTimeMillis()
                    catalogChecked = true
                    clearDiskCache()
                } else {
                    catalogError = error.localizedMessage ?: "探测画布失败"
                    failedAtMs = System.currentTimeMillis()
                    retryJob = scope.launch {
                        delay(2500L)
                        probe(store, force = true)
                    }
                }
            }
        }
    }

    fun openCanvas(store: SummonStore, file: String? = null, fresh: Boolean = false, isDark: Boolean, exactFile: Boolean = false) {
        val room = store.room(roomID) ?: return
        if (room.isArchived || room.isHub) return
        isDarkSnapshot = isDark
        val targetFile = if (exactFile) {
            file?.takeIf { it.isNotBlank() } ?: "index.html"
        } else {
            resolvedDefaultFile(file ?: activeFile)
        }
        val sameMounted = !fresh && mode == "canvas" && mountedFile == targetFile && mountedHTML != null && !mountLoading
        mode = "canvas"
        activeFile = targetFile
        store.canvasSessionViews[storageKey(store)] = "canvas" to targetFile
        crashNotice = null
        if (updateAvailable?.file != targetFile) updateAvailable = null
        if (!sameMounted) {
            loadCanvas(store, targetFile, fresh = fresh, isDark = isDark)
        }
    }

    fun switchToChat(store: SummonStore) {
        clearPendingSend("已切回群聊")
        if (!mountReady) dispose(store)
        mode = "chat"
        store.canvasSessionViews[storageKey(store)] = "chat" to activeFile
    }

    fun switchFile(store: SummonStore, file: String, isDark: Boolean) {
        dispose(store)
        openCanvas(store, file = file, fresh = false, isDark = isDark)
    }

    fun reloadFresh(store: SummonStore, isDark: Boolean) {
        updateAvailable = null
        dispose(store)
        openCanvas(store, file = activeFile, fresh = true, isDark = isDark)
    }

    fun dismissCrashNotice() {
        crashNotice = null
    }

    fun dismissUpdateBanner() {
        updateAvailable = null
    }

    fun setSplitCollapsed(collapsed: Boolean, store: SummonStore) {
        splitChatCollapsed = collapsed
        prefs.edit().putBoolean("collapsed:${storageKey(store)}", collapsed).apply()
    }

    fun setSplitWidth(width: Double) {
        val clamped = width.coerceIn(280.0, 560.0)
        splitChatWidth = clamped
        prefs.edit().putFloat(SPLIT_WIDTH_KEY, clamped.toFloat()).apply()
    }

    fun toggleHomePreference(store: SummonStore) {
        val skey = storageKey(store)
        val target = resolvedDefaultFile(activeFile)
        if (homeIsCanvas && homeFile == target) {
            homeIsCanvas = false
            writeHomePref(skey, "chat", target)
            showToast("已恢复「群聊」为本端默认首页")
        } else {
            homeIsCanvas = true
            homeFile = target
            writeHomePref(skey, "canvas", target)
            showToast("已设当前画布为本端默认首页")
        }
    }

    fun applyWorkbenchTemplate(store: SummonStore, isDark: Boolean) {
        val room = store.room(roomID) ?: return
        if (busyAction || room.isArchived || room.isHub) return
        busyAction = true
        val wsId = store.roomWorkspaceId(room)
        scope.launch {
            try {
                val html = RoomCanvasRuntimeBundle.load(context).workbenchHtml
                val saved = store.writeWorkspaceFile(wsId, "canvas/index.html", html)
                val newMtime = saved["revision"].long?.let { (it + 500L) / 1000L } ?: System.currentTimeMillis()
                val newSize = saved["size"].long ?: html.toByteArray(Charsets.UTF_8).size.toLong()
                val item = RoomCanvasFileItem("index.html", "canvas/index.html", newMtime, newSize)
                files = if (files.any { it.name == "index.html" }) {
                    files.map { if (it.name == "index.html") item else it }
                } else {
                    listOf(item) + files
                }
                probe(store, force = true)
                dispose(store)
                openCanvas(store, file = "index.html", fresh = true, isDark = isDark, exactFile = true)
                showToast("已套用内置工作台模板，可随时点「改页面」定制")
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                showToast(error.localizedMessage ?: "套用工作台模板失败，原画布未改动")
            } finally {
                busyAction = false
            }
        }
    }

    fun rollbackLatest(store: SummonStore, isDark: Boolean) {
        val room = store.room(roomID) ?: return
        if (busyAction || room.isArchived || room.isHub) return
        val targetFile = if (isCanvasActive && mountedFile.isNotEmpty()) mountedFile else resolvedDefaultFile(activeFile)
        busyAction = true
        val wsId = store.roomWorkspaceId(room)
        scope.launch {
            try {
                val latestHistory = runCatching {
                    val histListing = store.listWorkspaceDirectory(wsId, "canvas/.history", all = true)
                    val rawHist = histListing["items"].array ?: histListing["entries"].array.orEmpty()
                    rawHist.mapNotNull { entry ->
                        val kind = entry["kind"].string ?: entry["type"].string.orEmpty()
                        if (kind == "directory") return@mapNotNull null
                        val rawPath = entry["path"].string.orEmpty()
                        val name = entry["name"].string ?: rawPath.substringAfterLast('/')
                        if (!HTML_EXT_RE.containsMatchIn(name)) return@mapNotNull null
                        val path = rawPath.ifEmpty { "canvas/.history/$name" }
                        val mtime = entry["mtime_ms"].long ?: entry["mtime"].long ?: 0L
                        RoomCanvasHistoryItem(name, path, mtime)
                    }.sortedByDescending { it.name }
                }.getOrNull()
                if (latestHistory != null) history = latestHistory
                val latest = historyForActiveFile(targetFile).firstOrNull()
                if (latest == null) {
                    showToast("画布「$targetFile」暂无可回滚的历史快照")
                    return@launch
                }
                val raw = store.readWorkspaceRaw(wsId, latest.path, preview = false)
                val html = raw.bytes.toString(Charsets.UTF_8)
                if (html.isEmpty()) throw SummonApiException.invalidResponse
                val saved = store.writeWorkspaceFile(wsId, "canvas/$targetFile", html)
                val newMtime = saved["revision"].long?.let { (it + 500L) / 1000L } ?: System.currentTimeMillis()
                val newSize = saved["size"].long ?: html.toByteArray(Charsets.UTF_8).size.toLong()
                val item = RoomCanvasFileItem(targetFile, "canvas/$targetFile", newMtime, newSize)
                files = if (files.any { it.name == targetFile }) {
                    files.map { if (it.name == targetFile) item else it }
                } else {
                    files + item
                }
                probe(store, force = true)
                dispose(store)
                openCanvas(store, file = targetFile, fresh = true, isDark = isDark, exactFile = true)
                showToast("已将 $targetFile 回滚至 ${latest.name}")
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                showToast("回滚失败：${error.localizedMessage ?: "未知错误"}")
            } finally {
                busyAction = false
            }
        }
    }

    private fun loadCanvas(store: SummonStore, file: String, fresh: Boolean, isDark: Boolean) {
        val room = store.room(roomID) ?: return
        if (room.isArchived || room.isHub) return
        loadJob?.cancel()
        readyTimerJob?.cancel()
        clearPendingSend("画布已重新加载")

        val nextMountId = SummonStore.newID()
        val expectedScope = computeScope(store, room)
        val skey = storageKey(store)
        mountID = nextMountId
        mountedFile = file
        mountedHTML = null
        mountLoading = true
        mountReady = false
        mountProgressText = "正在读取画布…"
        mountedFromCache = false
        mountedVersion = null
        pendingCacheSource = null
        writeBootSentinel(skey, "mounting", file)

        val wsId = store.roomWorkspaceId(room)
        loadJob = scope.launch {
            try {
                val item = files.firstOrNull { it.name == file }
                val cached = if (!fresh) readDiskCache(file) else null
                val rawHtml: String = if (cached != null && cached.scope == expectedScope && cached.file == file &&
                    (!catalogChecked || (item != null && item.mtime == cached.mtime && item.size == cached.size))
                ) {
                    mountedFromCache = true
                    mountedVersion = cached.mtime to cached.size
                    if (!catalogLoading) probe(store, force = false)
                    cached.html
                } else {
                    val res = downloadWithRetry(store, wsId, "canvas/$file")
                    if (mountID != nextMountId || scopeKey != expectedScope) return@launch
                    val decoded = res.bytes.toString(Charsets.UTF_8)
                    val mtime = res.revision?.let { (it + 500L) / 1000L } ?: item?.mtime ?: 0L
                    val size = res.bytes.size.toLong()
                    mountedVersion = mtime to size
                    pendingCacheSource = CachedCanvasPage(expectedScope, file, mtime, size, decoded)
                    decoded
                }
                if (mountID != nextMountId || scopeKey != expectedScope || mode != "canvas") return@launch
                if (rawHtml.isBlank()) {
                    handleCanvasFailure(store, file, "画布文件为空白内容")
                    return@launch
                }
                mountProgressText = "正在启动画布…"
                mountedHTML = RoomCanvasRuntimeBundle.injectHTML(context, rawHtml, nextMountId, isDark, fabInsetPx)
                startReadyDeadline(store, nextMountId, file)
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (mountID != nextMountId) return@launch
                val status = (error as? SummonApiException)?.status
                if (status in setOf(401, 403, 404)) clearDiskCache()
                handleCanvasFailure(store, file, error.localizedMessage ?: "文件无法读取")
            }
        }
    }

    private suspend fun downloadWithRetry(store: SummonStore, workspaceId: String, relPath: String): SummonRawResponse {
        var delayMs = 1000L
        val deadline = System.currentTimeMillis() + 60_000L
        while (true) {
            try {
                return store.readWorkspaceRaw(workspaceId, relPath, preview = false)
            } catch (error: CancellationException) {
                throw error
            } catch (error: SummonApiException) {
                if (error.status in setOf(502, 503, 504) && System.currentTimeMillis() < deadline) {
                    mountProgressText = "正在等待主机恢复…"
                    delay(delayMs)
                    delayMs = (delayMs * 2L).coerceAtMost(5000L)
                    continue
                }
                throw error
            }
        }
    }

    private fun startReadyDeadline(store: SummonStore, expectedMountId: String, file: String) {
        readyTimerJob?.cancel()
        readyTimerJob = scope.launch {
            delay(8000L)
            if (mountID == expectedMountId && !mountReady) {
                handleCanvasFailure(store, file, "画布脚本启动超时")
            }
        }
    }

    fun markMountReady(store: SummonStore, incomingMountId: String) {
        if (incomingMountId != mountID) return
        mountReady = true
        mountLoading = false
        readyTimerJob?.cancel(); readyTimerJob = null
        writeBootSentinel(storageKey(store), "ready", mountedFile)
        pendingCacheSource?.let { page ->
            writeDiskCache(page)
            pendingCacheSource = null
        }
        if (catalogChecked && !catalogLoading) {
            val liveItem = files.firstOrNull { it.name == mountedFile }
            if (liveItem != null) {
                val mv = mountedVersion
                if (mv != null && (mv.first != liveItem.mtime || mv.second != liveItem.size)) {
                    updateAvailable = RoomCanvasUpdateNotice(liveItem.name, liveItem.mtime, liveItem.size)
                }
            } else if (mountedFile.isNotEmpty()) {
                handleCanvasFailure(store, mountedFile, "文件已移除或访问权限已变更")
            }
        }
    }

    fun handleRuntimeError(store: SummonStore, incomingMountId: String, message: String) {
        if (incomingMountId != mountID) return
        handleCanvasFailure(store, mountedFile, message.ifBlank { "脚本异常" })
    }

    fun handleCanvasFailure(store: SummonStore, file: String, reason: String) {
        dispose(store)
        mode = "chat"
        activeFile = file.ifBlank { "index.html" }
        store.canvasSessionViews[storageKey(store)] = "chat" to activeFile
        crashNotice = "画布未能打开（$reason），已退回群聊。底层任务仍在继续。"
    }

    fun dispose(store: SummonStore, clearSentinel: Boolean = true) {
        loadJob?.cancel(); loadJob = null
        readyTimerJob?.cancel(); readyTimerJob = null
        clearPendingSend("画布已关闭")
        mountID = ""
        mountedHTML = null
        mountedFile = ""
        mountLoading = false
        mountReady = false
        pendingCacheSource = null
        if (clearSentinel) {
            writeBootSentinel(storageKey(store), null)
        }
    }

    fun cancelBackgroundWork() {
        probeJob?.cancel(); probeJob = null
        retryJob?.cancel(); retryJob = null
        debounceProbeJob?.cancel(); debounceProbeJob = null
        loadJob?.cancel(); loadJob = null
        readyTimerJob?.cancel(); readyTimerJob = null
        toastJob?.cancel(); toastJob = null
    }

    fun clearPendingSend(reason: String) {
        val current = pendingSend ?: return
        pendingSend = null
        current.reject(reason)
    }

    fun confirmPendingSend(store: SummonStore) {
        val current = pendingSend ?: return
        pendingSend = null
        scope.launch {
            try {
                val msgId = store.sendCanvasDirectedMessage(
                    roomId = current.roomId,
                    text = current.text,
                    targetBotId = current.targetBotId,
                    compact = current.compact,
                )
                showToast("已定向发送给 ${current.targetName}")
                current.resolve(
                    SummonJson.obj(
                        "ok" to SummonJson.Bool(true),
                        "messageId" to msgId.strOrNull(),
                    )
                )
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                val msg = error.localizedMessage ?: "发送失败"
                showToast(msg)
                current.reject(msg)
            }
        }
    }

    fun prefillPendingSend(store: SummonStore, openChat: () -> Unit) {
        val current = pendingSend ?: return
        pendingSend = null
        store.startCanvasPrefill(
            roomId = current.roomId,
            targetBotId = current.targetBotId,
            targetName = current.targetName,
            text = current.text,
            compact = current.compact,
        )
        current.reject("已填到底部输入框供编辑发送")
        openChat()
    }

    suspend fun handleRPC(
        store: SummonStore,
        incomingMountId: String,
        method: String,
        params: SummonJson,
    ): RoomCanvasRpcResponse {
        if (incomingMountId != mountID || mode != "canvas") {
            return RoomCanvasRpcResponse(ok = false, error = "画布实例已过期")
        }
        val room = store.room(roomID)
        if (room == null || room.isHub || room.isArchived) {
            return RoomCanvasRpcResponse(ok = false, error = "当前群聊不可操作画布")
        }
        val roomWsId = store.roomWorkspaceId(room)
        return try {
            when (method) {
                "getRoomState" -> {
                    val roomFiles = loadCachedRoomFiles(store)
                    val snap = store.buildCanvasRoomSnapshot(
                        room = room,
                        loadedRoomFiles = roomFiles,
                        theme = RoomCanvasRuntimeBundle.themeSnapshot(isDarkSnapshot, fabInsetPx),
                    )
                    RoomCanvasRpcResponse(ok = true, result = snap)
                }
                "listFiles" -> {
                    val wsId = store.resolveAllowedWorkspace(room, params["ws"].string)
                    val dir = params["dir"].string ?: "."
                    val all = params["all"].bool == true
                    val cursor = params["cursor"].string
                    val res = store.listWorkspaceDirectory(wsId, dir, cursor, all)
                    RoomCanvasRpcResponse(ok = true, result = res)
                }
                "readFile" -> {
                    val kind = params["kind"].string
                    val ws = params["ws"].string
                    if (kind == "file" || kind == "attachment" || ws == "file" || ws == "attachment") {
                        val known = cachedRoomFiles?.second.orEmpty()
                        val loaded = store.readRoomFileOrAttachmentForCanvas(room, params, known)
                        val meta = SummonJson.obj(
                            "id" to loaded.id.strOrNull(),
                            "kind" to loaded.kind.strOrNull(),
                            "mimeType" to SummonJson.Str(loaded.mimeType),
                            "size" to SummonJson.Num(loaded.size.toDouble()),
                        )
                        return RoomCanvasRpcResponse(ok = true, result = meta, binaryBytes = loaded.bytes)
                    }
                    val wsId = store.resolveAllowedWorkspace(room, ws)
                    val relPath = params["path"].string.orEmpty().trim()
                    if (relPath.isEmpty()) return RoomCanvasRpcResponse(ok = false, error = "缺少文件路径")
                    val raw = store.readWorkspaceRaw(wsId, relPath, preview = true)
                    if (raw.bytes.size > CANVAS_MAX_READ_BYTES) {
                        return RoomCanvasRpcResponse(ok = false, error = "文件过大，超出画布单次读取限制")
                    }
                    val mime = inferCanvasMimeType(raw.contentType, relPath)
                    val meta = SummonJson.obj(
                        "path" to SummonJson.Str(relPath),
                        "mimeType" to SummonJson.Str(mime),
                        "size" to SummonJson.Num(raw.bytes.size.toDouble()),
                        "revision" to (raw.revision?.let { SummonJson.Num(it.toDouble()) } ?: SummonJson.Null),
                    )
                    RoomCanvasRpcResponse(ok = true, result = meta, binaryBytes = raw.bytes)
                }
                "readData" -> {
                    val name = params["name"].string.orEmpty().trim()
                    if (!CANVAS_SAFE_DATA_NAME_RE.matches(name)) {
                        return RoomCanvasRpcResponse(ok = false, error = "无效的数据文件名")
                    }
                    val dataKey = "$scopeKey::$name"
                    try {
                        val raw = store.readWorkspaceRaw(roomWsId, "canvas/data/$name", preview = false)
                        if (raw.revision != null) dataRevisions[dataKey] = CanvasDataRevision.Exact(raw.revision)
                        else dataRevisions.remove(dataKey)
                        val text = raw.bytes.toString(Charsets.UTF_8)
                        val parsed = if (name.lowercase().endsWith(".json")) SummonJson.parse(text) else SummonJson.Str(text)
                        RoomCanvasRpcResponse(ok = true, result = parsed)
                    } catch (err: SummonApiException) {
                        if (err.status == 404) {
                            dataRevisions[dataKey] = CanvasDataRevision.Missing
                            RoomCanvasRpcResponse(ok = true, result = SummonJson.Null)
                        } else {
                            throw err
                        }
                    }
                }
                "writeData" -> {
                    val name = params["name"].string.orEmpty().trim()
                    if (!CANVAS_SAFE_DATA_NAME_RE.matches(name)) {
                        return RoomCanvasRpcResponse(ok = false, error = "无效的数据文件名（禁止路径分隔符）")
                    }
                    val dataKey = "$scopeKey::$name"
                    val dataVal = params["data"]
                    val content = if (dataVal is SummonJson.Str) {
                        dataVal.value
                    } else {
                        val payload = if (dataVal == SummonJson.Null) SummonJson.obj() else dataVal
                        payload.pretty
                    }
                    var expectedRev: Long? = null
                    var createOnly = false
                    val paramObj = params.obj
                    if (paramObj != null && paramObj.containsKey("revision")) {
                        val revNode = params["revision"]
                        if (revNode == SummonJson.Null) createOnly = true
                        else expectedRev = revNode.long
                    } else {
                        when (val tracked = dataRevisions[dataKey]) {
                            is CanvasDataRevision.Exact -> expectedRev = tracked.value
                            CanvasDataRevision.Missing -> createOnly = true
                            null -> Unit
                        }
                    }
                    val saved = store.writeWorkspaceFile(roomWsId, "canvas/data/$name", content, expectedRev, createOnly)
                    saved["revision"].long?.let { dataRevisions[dataKey] = CanvasDataRevision.Exact(it) }
                    RoomCanvasRpcResponse(
                        ok = true,
                        result = SummonJson.obj(
                            "ok" to SummonJson.Bool(true),
                            "path" to SummonJson.Str("canvas/data/$name"),
                            "revision" to saved["revision"],
                            "saved" to saved,
                        ),
                    )
                }
                "sendToBot" -> {
                    if (!store.foreground || store.activeRoomID != room.id || mode != "canvas") {
                        return RoomCanvasRpcResponse(ok = false, error = "当前画布未处于前台可见状态，已拒绝发送消息")
                    }
                    if (params["userActivated"].bool == false) {
                        return RoomCanvasRpcResponse(ok = false, error = "仅允许由你的明确点击触发向伙伴发消息，已拦截页面自动发送")
                    }
                    val text = params["text"].string.orEmpty().trim()
                    if (text.isEmpty()) return RoomCanvasRpcResponse(ok = false, error = "消息内容不能为空")
                    val activeTasks = store.tasksForRoom(room.id).filter { it.status in setOf("active", "waiting") }
                    val requestedTarget = params["targetBot"].string
                    val targetBotId = when {
                        !requestedTarget.isNullOrBlank() && requestedTarget != "auto" -> {
                            if (requestedTarget !in room.members || requestedTarget == "user") {
                                return RoomCanvasRpcResponse(ok = false, error = "指定的目标伙伴不在当前群聊中")
                            }
                            requestedTarget
                        }
                        activeTasks.size == 1 && !activeTasks[0].ownerBotId.isNullOrBlank() && activeTasks[0].ownerBotId in room.members ->
                            activeTasks[0].ownerBotId
                        else -> store.resolveCanvasDesignLeadId(room)
                    } ?: return RoomCanvasRpcResponse(ok = false, error = "当前群未找到可定向的负责伙伴，请改用底部输入框手动 @ 指定伙伴")
                    val targetName = store.name(targetBotId)
                    val compact = params["compact"].bool == true
                    clearPendingSend("已被新的发送请求替换")
                    val deferred = CompletableDeferred<Result<SummonJson>>()
                    pendingSend = RoomCanvasPendingSend(
                        id = SummonStore.newID(),
                        roomId = room.id,
                        text = text,
                        targetBotId = targetBotId,
                        targetName = targetName,
                        compact = compact,
                        deferred = deferred,
                    )
                    val outcome = deferred.await()
                    outcome.fold(
                        onSuccess = { RoomCanvasRpcResponse(ok = true, result = it) },
                        onFailure = { RoomCanvasRpcResponse(ok = false, error = it.localizedMessage ?: "已取消发送") },
                    )
                }
                else -> RoomCanvasRpcResponse(ok = false, error = "不支持的画布方法：$method")
            }
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            RoomCanvasRpcResponse(ok = false, error = error.localizedMessage ?: "操作失败")
        }
    }

    private suspend fun loadCachedRoomFiles(store: SummonStore): List<SummonJson> {
        val now = System.currentTimeMillis()
        cachedRoomFiles?.let { (at, items) ->
            if (now - at < 30_000L) return items
        }
        return runCatching {
            val items = store.loadRoomFilesForCanvas(roomID)
            cachedRoomFiles = now to items
            items
        }.getOrElse { cachedRoomFiles?.second.orEmpty() }
    }

    private fun showToast(text: String) {
        toastMessage = text
        toastJob?.cancel()
        toastJob = scope.launch {
            delay(2800L)
            toastMessage = null
        }
    }

    private fun safeCacheToken(value: String): String =
        Base64.encodeToString(value.toByteArray(Charsets.UTF_8), Base64.NO_WRAP or Base64.URL_SAFE or Base64.NO_PADDING)

    private fun cacheFile(file: String): File {
        val dir = File(context.cacheDir, "SummonCanvasCache").apply { mkdirs() }
        val safeRoom = safeCacheToken(roomID)
        val safeFile = safeCacheToken(file)
        return File(dir, "${safeRoom}__${safeFile}.json")
    }

    private fun readDiskCache(file: String): CachedCanvasPage? = runCatching {
        val f = cacheFile(file)
        if (!f.isFile) return null
        val json = JSONObject(f.readText(Charsets.UTF_8))
        CachedCanvasPage(
            scope = json.getString("scope"),
            file = json.getString("file"),
            mtime = json.getLong("mtime"),
            size = json.getLong("size"),
            html = json.getString("html"),
        )
    }.getOrNull()

    private fun writeDiskCache(page: CachedCanvasPage) {
        runCatching {
            val json = JSONObject()
                .put("scope", page.scope)
                .put("file", page.file)
                .put("mtime", page.mtime)
                .put("size", page.size)
                .put("html", page.html)
            cacheFile(page.file).writeText(json.toString(), Charsets.UTF_8)
        }
    }

    private fun clearDiskCache() {
        runCatching {
            val dir = File(context.cacheDir, "SummonCanvasCache")
            val prefix = safeCacheToken(roomID) + "__"
            dir.listFiles()?.filter { it.name.startsWith(prefix) }?.forEach { it.delete() }
        }
    }

    companion object {
        private const val SPLIT_WIDTH_KEY = "splitWidth"
        private val HTML_EXT_RE = Regex("\\.html?$", RegexOption.IGNORE_CASE)
    }
}
