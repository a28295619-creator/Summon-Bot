package org.lin0.relay

import android.content.Context
import android.util.Base64
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.currentCoroutineContext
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
        private const val DEFAULT_FALLBACK_HTML = ""

        fun themeSnapshot(isDark: Boolean, workbench: Boolean): SummonJson {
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
                    "--summon-canvas-fab-bottom" to SummonJson.Str("0px"),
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
                    "--summon-canvas-fab-bottom" to SummonJson.Str("0px"),
                )
            }
            val strings = activeStrings
            return SummonJson.Obj(buildMap {
                put("dark", SummonJson.Bool(isDark))
                put("vars", SummonJson.Obj(vars))
                put("locale", SummonJson.Str(strings.tag))
                if (workbench) put("workbenchStrings", SummonJson.Obj(
                    strings.workbenchStrings.mapValues { SummonJson.Str(it.value) }
                ))
            })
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

        // Android onPause() does not stop media or JS. Keep this guard local to this
        // document. Do not retain pages with audio graphs or detached players.
        private const val PARK_GUARD = """
            (() => {
                let hidden = false, unsafe = false;
                for (const key of ['AudioContext','webkitAudioContext','Audio']) {
                    const ctor = window[key];
                    if (!ctor) continue;
                    window[key] = new Proxy(ctor, { construct(target, args, type) {
                        if (hidden) throw new DOMException('Hidden', 'NotAllowedError');
                        unsafe = true;
                        return Reflect.construct(target, args, type);
                    }});
                }
                const play = HTMLMediaElement.prototype.play;
                HTMLMediaElement.prototype.play = function(...args) {
                    if (hidden) return Promise.reject(new DOMException('Hidden', 'NotAllowedError'));
                    unsafe = true;
                    return play.apply(this, args);
                };
                document.addEventListener('play', e => {
                    if (hidden && e.target instanceof HTMLMediaElement) e.target.pause();
                }, true);
                let inert = false;
                Object.defineProperty(window, '__summonParkCanvas', {value: value => {
                    hidden = value;
                    if (hidden) {
                        inert = document.documentElement.inert;
                        document.activeElement?.blur?.();
                        document.querySelectorAll('audio,video').forEach(m => m.pause());
                    }
                    document.documentElement.inert = hidden || inert;
                    return !unsafe;
                }});
            })();
        """

        private val HEAD_OPEN_RE = Regex("<head[^>]*>", RegexOption.IGNORE_CASE)
        private val VIEWPORT_META_RE = Regex("<meta[^>]+name\\s*=\\s*[\"']?viewport[\"']?", RegexOption.IGNORE_CASE)

        fun injectHTML(context: Context, rawHtml: String, mountId: String, theme: SummonJson): String {
            val bundle = load(context)
            val cspMeta = """<meta http-equiv="Content-Security-Policy" content="${bundle.csp}">"""
            val mountLiteral = jsonLiteral(SummonJson.Str(mountId))
            val themeLiteral = jsonLiteral(theme)
            val sdkBody = bundle.sdkTemplate
                .replace("__SUMMON_MOUNT_ID__", mountLiteral)
                .replace("__SUMMON_TRANSPORT__", "\"android\"")
                .replace("__SUMMON_INITIAL_THEME__", themeLiteral)
            val sdkTag = "<script>\n$PARK_GUARD\n</script>\n<script>\n$sdkBody\n</script>"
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

    fun reject(reason: String, status: Int? = null) {
        deferred.complete(Result.failure(SummonApiException(reason, status)))
    }
}

data class RoomCanvasRpcResponse(
    val ok: Boolean,
    val result: SummonJson? = null,
    val binaryBytes: ByteArray? = null,
    val error: String? = null,
    val status: Int = 0,
)

internal fun canvasScopeKey(store: SummonStore, room: SummonRoom?, live: Boolean = true): String {
    if (room == null || room.isHub || room.isArchived) return ""
    val fields = mutableListOf(store.settings.storageKey, store.settings.hubUsername.orEmpty(),
        store.activeNodeID.orEmpty(), room.id, store.roomWorkspaceId(room), room.roomWorkspace?.path.orEmpty())
    if (live) fields.addAll(listOf(room.roomWorkspace?.write.toString(), store.historyEpoch.orEmpty(),
        store.connectionGeneration.toString(), store.nodeGeneration.toString()))
    return fields.joinToString("") { "${it.length}:$it" }
}

// The navigation entry survives rotation. A new visit should use the saved home preference.
class RoomCanvasSession : ViewModel() {
    var view: Pair<String, String>? = null
}

class RoomCanvasController(
    val roomID: String,
    private val context: Context,
    private val scope: CoroutineScope,
    private val session: RoomCanvasSession,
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
    // A departing document may still be drawn after its RPC identity has been retired.
    var displayID by mutableStateOf("")
        private set
    var painted by mutableStateOf(false)
        private set
    // Retain the displayed revision independently of the mount, never the page itself.
    internal class Slide(val outgoing: RoomCanvasUpdateNotice? = null)
    internal var slide by mutableStateOf<Slide?>(null)
        private set
    val returning get() = slide != null && !isCanvasActive
    val releasedDuringReturn get() = returning && slide?.outgoing != null && displayID.isEmpty()
    var mountedHTML by mutableStateOf<String?>(null)
        private set
    var mountedFile by mutableStateOf("")
        private set
    var mountLoading by mutableStateOf(false)
        private set
    var reloadPending by mutableStateOf(false)
        private set
    var mountReady by mutableStateOf(false)
        private set
    var mountProgressText by mutableStateOf(tr("mobile.canvas.loading_read"))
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
    private var preferenceKey = ""
    private var probeAgain = false
    private var probedStream = -1
    private var probedFiles = -1
    private data class PendingOpen(val file: String, val navigate: Boolean = false)
    private var pendingOpen: PendingOpen? = null
    private var createRequested = false
    private var actionJob: Job? = null
    private var historyJob: Job? = null
    private var coveredByDetails = false
    private var themeDirty = false
    private var dataDirty = false
    internal var parkWebView: (() -> Boolean)? = null
    internal var hideWebView: (() -> Unit)? = null
    internal var resumeWebView: (() -> Boolean)? = null
    val confirmedEmpty get() = catalogChecked && catalogError == null && files.isEmpty()

    internal fun current(store: SummonStore) = !store.canvasStreamRevoked && scopeKey.isNotEmpty() && store.activeRoomID == roomID &&
        scopeKey == canvasScopeKey(store, store.room(roomID))

    internal fun accepts(store: SummonStore, id: String) = id.isNotEmpty() && id == mountID &&
        isCanvasActive && !coveredByDetails && activeFile == mountedFile && current(store)

    fun canDesign(store: SummonStore) = current(store) && store.protocolReady && !busyAction &&
        (hasCanvasFiles || confirmedEmpty)
    private var checkedAtMs = 0L
    private var failedAtMs = 0L
    private var mountedPage: CachedCanvasPage? = null
    private var mountedFromCache = false
    // A read batch shares one snapshot, but each SDK Promise has its own delivery receipt.
    private class DataRead {
        val tickets = mutableSetOf<Long>()
        val result = CompletableDeferred<RoomCanvasRpcResponse>()
        val delivered = CompletableDeferred<Unit>()
        var revision: CanvasDataRevision? = null
    }

    private class DataWrite(val ticket: Long) {
        var refresh: DataRead? = null
        val delivered = CompletableDeferred<Unit>()
        var revision: CanvasDataRevision? = null
    }

    private class DataAccess {
        var through: Long? = 0L
        var revision: CanvasDataRevision? = null
        var read: DataRead? = null
        var write: DataWrite? = null
    }
    private val dataRevisions = mutableMapOf<String, DataAccess>()

    internal fun clearDataAccess() {
        val accesses = dataRevisions.values.toList()
        dataRevisions.clear()
        accesses.forEach { access ->
            val read = access.read
            val write = access.write
            access.read = null
            access.write = null
            read?.result?.cancel()
            read?.delivered?.cancel()
            write?.refresh?.result?.cancel()
            write?.delivered?.cancel()
        }
    }

    private var cachedRoomFiles: Pair<Long, List<SummonJson>>? = null
    private var probeJob: Job? = null
    private var retryJob: Job? = null
    private var debounceProbeJob: Job? = null
    private var loadJob: Job? = null
    private var readyTimerJob: Job? = null
    private var toastJob: Job? = null
    private var isDarkSnapshot = false
    private var stringsSnapshot: SummonStrings? = null
    private var mountedWorkbench = false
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

    private fun storageKey(store: SummonStore) = canvasScopeKey(store, store.room(roomID), live = false)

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
        if (store.canvasStreamRevoked) {
            revoke(store)
            return
        }
        updateTheme(isDark)
        val room = store.room(roomID)
        val nextScope = canvasScopeKey(store, room)
        if (nextScope.isEmpty() || store.activeRoomID != roomID) {
            leaveRoom(store)
            return
        }
        val skey = storageKey(store)
        if (scopeKey != nextScope) {
            leaveRoom(store)
            val previousSentinel = readBootSentinel(skey)
            scopeKey = nextScope
            preferenceKey = skey
            splitChatCollapsed = prefs.getBoolean("collapsed:$skey", false)
            val pref = readHomePref(skey)
            homeIsCanvas = pref?.first == "canvas"
            homeFile = pref?.second ?: "index.html"
            val sessionSaved = session.view
            val initial = sessionSaved ?: pref
            if (initial != null && initial.first == "canvas") {
                val target = initial.second.ifBlank { "index.html" }
                if (sessionSaved == null && previousSentinel != null && previousSentinel.first == "mounting" && previousSentinel.second == target) {
                    writeBootSentinel(skey, null)
                    mode = "chat"
                    activeFile = target
                    crashNotice = tr("mobile.canvas.crash_recovered", "file" to target)
                } else {
                    pendingOpen = PendingOpen(target)
                    activeFile = target
                }
            } else {
                mode = "chat"
                activeFile = initial?.second?.ifBlank { "index.html" } ?: "index.html"
            }
        }
        if (store.protocolReady) probe(store, force = false)
    }

    fun updateTheme(isDark: Boolean) {
        val strings = activeStrings
        if (isDarkSnapshot == isDark && stringsSnapshot === strings) return
        isDarkSnapshot = isDark
        stringsSnapshot = strings
        themeDirty = true
        flushEvents()
    }

    fun notifyRoomDataChanged() {
        cachedRoomFiles = null
        dataDirty = true
        flushEvents()
    }

    private fun flushEvents() {
        if (!isCanvasActive || coveredByDetails || !mountReady) return
        val send = pushEventToWebView ?: return
        if (themeDirty) send("theme.changed", RoomCanvasRuntimeBundle.themeSnapshot(isDarkSnapshot, mountedWorkbench))
        if (dataDirty) send("data.changed", SummonJson.obj("roomId" to SummonJson.Str(roomID)))
        themeDirty = false
        dataDirty = false
    }

    private fun catalogInvalidated(store: SummonStore) =
        probedStream != store.canvasStreamGeneration || probedFiles != store.canvasFileGeneration

    fun handleStreamEvent(store: SummonStore, eventType: String) {
        cachedRoomFiles = null
        val room = store.room(roomID) ?: return
        if (room.isHub || room.isArchived || !current(store)) return
        // A file event may already be covered by a probe started before this observer ran.
        if (eventType == "file" && !catalogInvalidated(store)) return
        if (catalogLoading && catalogInvalidated(store)) {
            probeAgain = true
            return
        }
        if (debounceProbeJob?.isActive == true && eventType != "file") return
        debounceProbeJob?.cancel()
        val delayMs = if (eventType == "file") 250L else 700L
        debounceProbeJob = scope.launch {
            delay(delayMs)
            debounceProbeJob = null
            // Ordinary chat traffic can join a running listing without starving it.
            if (!catalogLoading || catalogInvalidated(store)) probe(store, force = true)
        }
    }

    fun probe(store: SummonStore, force: Boolean) {
        val room = store.room(roomID) ?: return
        if (!store.protocolReady || room.isHub || room.isArchived) return
        if (!current(store) || busyAction) return
        if (catalogLoading) {
            if (force || catalogInvalidated(store)) probeAgain = true
            return
        }
        val now = System.currentTimeMillis()
        if (!force && !catalogInvalidated(store)) {
            if (checkedAtMs > 0L && catalogError == null && now - checkedAtMs < 5000L) return
            if (failedAtMs > 0L && now - failedAtMs < 2000L) return
        }
        debounceProbeJob?.cancel(); debounceProbeJob = null
        retryJob?.cancel(); retryJob = null
        probedStream = store.canvasStreamGeneration
        probedFiles = store.canvasFileGeneration
        catalogLoading = true
        val wsId = store.roomWorkspaceId(room)
        probeJob = scope.launch {
            try {
                val pages = listPages(store, wsId, "canvas")
                if (!current(store)) return@launch
                // Never consume a reload or publish even an empty listing from an older generation.
                if (probeAgain || catalogInvalidated(store)) {
                    probeAgain = true
                    return@launch
                }
                files = pages
                catalogError = null
                failedAtMs = 0L
                checkedAtMs = System.currentTimeMillis()
                catalogChecked = true
                val outgoing = if (returning) slide?.outgoing else null
                val displayedFile = outgoing?.file ?: mountedFile
                val item = pages.firstOrNull { it.name == displayedFile }
                if ((displayedFile.isNotEmpty() && item == null) || (returning && pages.none { it.name == activeFile })) {
                    discardPage(store)
                    clearDiskCache()
                } else if (item != null && outgoing != null) {
                    if (displayID.isNotEmpty() && (item.mtime != outgoing.mtime || item.size != outgoing.size)) {
                        dispose(store)
                    }
                } else if (item != null && mountReady) {
                    val changed = !matches(item)
                    when {
                        !isCanvasActive && changed -> discardPage(store)
                        reloadPending -> refreshPage(store, download = changed)
                        changed -> updateAvailable = RoomCanvasUpdateNotice(item.name, item.mtime, item.size)
                        else -> updateAvailable = null
                    }
                }
                if (pages.none { it.name == activeFile }) {
                    crashNotice = null
                    activeFile = resolvedDefaultFile()
                }
                val target = pendingOpen
                pendingOpen = null
                if (target != null && pages.any { it.name == target.file }) {
                    openCanvas(store, target.file, isDark = isDarkSnapshot, navigate = target.navigate)
                }
                session.view = mode to activeFile
                if (crashNotice != null) fetchRecoveryHistory(store, wsId)
                if (createRequested) {
                    createRequested = false
                    if (confirmedEmpty) createWorkbench(store, wsId)
                    else showToast(tr("mobile.canvas.toast_already_exists"))
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (!current(store)) return@launch
                if (accessLost(error)) {
                    revoke(store)
                } else {
                    if (probeAgain || catalogInvalidated(store)) {
                        probeAgain = true
                        return@launch
                    }
                    createRequested = false
                    if (reloadPending && catalogError == null) showToast(tr("mobile.canvas.toast_catalog_retry"))
                    catalogError = error.localizedMessage ?: tr("mobile.canvas.err_probe_failed")
                    failedAtMs = System.currentTimeMillis()
                    retryJob = scope.launch { delay(2500L); probe(store, force = true) }
                }
            } finally {
                if (probeJob == currentCoroutineContext()[Job]) {
                    catalogLoading = false
                    probeJob = null
                    if (probeAgain) {
                        probeAgain = false
                        probe(store, force = true)
                    }
                }
            }
        }
    }

    // Only a complete directory is authoritative. A missing later page is not an empty directory.
    private suspend fun listPages(store: SummonStore, ws: String, dir: String): List<RoomCanvasFileItem> {
        val result = mutableListOf<RoomCanvasFileItem>()
        val seen = mutableSetOf<String>()
        var cursor: String? = null
        do {
            currentCoroutineContext().ensureActive()
            if (!current(store)) throw CancellationException()
            val page = try {
                store.listWorkspaceDirectory(ws, dir, cursor)
            } catch (error: SummonApiException) {
                if (cursor == null && error.status == 404 && error.code == "ENOENT") return emptyList()
                throw error
            }
            val items = page["items"].array ?: page["entries"].array ?: throw SummonApiException.invalidResponse
            if (page["directory"].string != dir || page.obj?.containsKey("next_cursor") != true ||
                (page["ref"]["id"].string?.let { it != ws } == true)) throw SummonApiException.invalidResponse
            for (entry in items) {
                val name = entry["name"].string ?: throw SummonApiException.invalidResponse
                val kind = entry["kind"].string ?: entry["type"].string
                if (kind == "directory") continue
                if (kind != "file" || '/' in name || '\\' in name || entry["path"].string != "$dir/$name") {
                    throw SummonApiException.invalidResponse
                }
                if (!name.endsWith(".htm", ignoreCase = true) && !name.endsWith(".html", ignoreCase = true)) continue
                result.add(RoomCanvasFileItem(name, "$dir/$name",
                    entry["mtime_ms"].long ?: throw SummonApiException.invalidResponse,
                    entry["size"].long ?: throw SummonApiException.invalidResponse))
            }
            if (page["next_cursor"] == SummonJson.Null) break
            val next = page["next_cursor"].string ?: throw SummonApiException.invalidResponse
            if (next.isBlank() || items.isEmpty() || !seen.add(next)) throw SummonApiException.invalidResponse
            cursor = next
        } while (true)
        return withContext(Dispatchers.Default) {
            result.sortedWith(compareBy<RoomCanvasFileItem> { it.name != "index.html" }.thenBy { it.name.lowercase() })
        }
    }

    private suspend fun readHistory(store: SummonStore, ws: String) =
        listPages(store, ws, "canvas/.history").map { RoomCanvasHistoryItem(it.name, it.path, it.mtime) }
            .sortedByDescending { it.name }

    private fun fetchRecoveryHistory(store: SummonStore, ws: String) {
        if (historyJob?.isActive == true || history.isNotEmpty()) return
        historyJob = scope.launch {
            val snapshots = runCatching { readHistory(store, ws) }.getOrNull() ?: return@launch
            currentCoroutineContext().ensureActive()
            if (current(store) && crashNotice != null) history = snapshots
        }
    }

    private fun matches(item: RoomCanvasFileItem) = mountedPage?.let {
        it.scope == scopeKey && it.file == item.name && it.mtime == item.mtime && it.size == item.size
    } == true

    private fun accessLost(error: Exception) = error is SummonApiException &&
        (error.status == 401 || error.status == 403 || error.code in setOf("workspace_not_found", "room_not_found"))

    private fun revoke(store: SummonStore) {
        discardPage(store)
        files = emptyList()
        catalogChecked = false
        catalogError = tr("mobile.canvas.err_access_expired")
        checkedAtMs = 0L
        pendingOpen = null
        createRequested = false
        probeAgain = false
        actionJob?.cancel(); actionJob = null
        historyJob?.cancel(); historyJob = null
        probeJob?.cancel(); probeJob = null
        retryJob?.cancel(); retryJob = null
        debounceProbeJob?.cancel(); debounceProbeJob = null
        catalogLoading = false
        busyAction = false
        clearDiskCache()
    }

    private fun discardPage(store: SummonStore) {
        slide = null
        dispose(store)
        mode = "chat"
        session.view = mode to activeFile
        history = emptyList()
        crashNotice = null
    }

    fun openCanvas(store: SummonStore, file: String? = null, fresh: Boolean = false, isDark: Boolean, navigate: Boolean = false) {
        if (!current(store) || busyAction || !hasCanvasFiles) return
        pendingOpen = null
        updateTheme(isDark)
        val targetFile = resolvedDefaultFile(file ?: activeFile)
        val item = files.firstOrNull { it.name == targetFile } ?: return
        if (coveredByDetails) {
            pendingOpen = PendingOpen(targetFile, navigate)
            return
        }
        val sameMounted = !fresh && mountReady && painted && matches(item) && mountedHTML != null &&
            (isCanvasActive || resumeWebView?.invoke() == true)
        if (!isCanvasActive) slide = if (navigate) Slide() else null
        mode = "canvas"
        activeFile = targetFile
        session.view = mode to activeFile
        crashNotice = null
        if (updateAvailable?.file != targetFile) updateAvailable = null
        if (sameMounted) flushEvents() else loadCanvas(store, targetFile, fresh = fresh, isDark = isDark)
    }

    private fun returnSlide() = Slide(
        if (mountReady && painted) mountedPage?.let { RoomCanvasUpdateNotice(it.file, it.mtime, it.size) } else null
    )

    private fun park(store: SummonStore, departing: Boolean = false) {
        reloadPending = false
        // Revoke input, media and bridge even when pending work precludes reuse.
        val parked = parkWebView?.invoke() == true
        val displayable = current(store) && mountReady && painted && files.any { matches(it) }
        val safe = parked && displayable && pendingSend == null &&
            dataRevisions.values.none { it.read != null || it.write != null }
        if (!departing) hideWebView?.invoke()
        if (!safe) dispose(store, keepDrawing = departing && displayable)
    }

    fun switchToChat(store: SummonStore) {
        if (!current(store)) return
        pendingOpen = null
        if (!isCanvasActive) return
        slide = if (coveredByDetails) null else returnSlide()
        if (!coveredByDetails) park(store, departing = true)
        mode = "chat"
        session.view = mode to activeFile
    }

    internal fun finishSlide(token: Slide) {
        if (slide !== token) return
        if (returning) {
            hideWebView?.invoke()
            if (mountID.isEmpty()) clearDisplay()
        }
        slide = null
    }

    fun setDetailsVisible(store: SummonStore, visible: Boolean) {
        if (!current(store) || visible == coveredByDetails) return
        if (visible && isCanvasActive) park(store)
        coveredByDetails = visible
        if (visible) return
        val target = pendingOpen
        if (isCanvasActive) {
            if (mountReady && files.any { matches(it) } && resumeWebView?.invoke() == true) flushEvents()
            else if (files.any { it.name == activeFile }) loadCanvas(store, activeFile, false, isDarkSnapshot)
            else discardPage(store)
        } else if (target != null && files.any { it.name == target.file }) {
            openCanvas(store, target.file, isDark = isDarkSnapshot, navigate = target.navigate)
        }
    }

    fun dropParkedPage(store: SummonStore, id: String, unsafeMedia: Boolean = false) {
        if (id.isEmpty() || (isCanvasActive && !coveredByDetails)) return
        if (mountID == id) {
            dispose(store, keepDrawing = returning && painted && !unsafeMedia)
        } else if (unsafeMedia && returning && displayID == id) {
            clearDisplay()
        }
    }

    fun reloadCanvas(store: SummonStore) {
        if (!current(store) || !isCanvasActive || reloadPending || mountLoading) return
        if (!mountReady || !store.protocolReady) {
            refreshPage(store, download = !mountReady)
            return
        }
        // An event may supersede a probe. Let the next completed catalog lookup serve this tap.
        reloadPending = true
        if (!catalogLoading) probe(store, force = true)
    }

    private fun refreshPage(store: SummonStore, download: Boolean) {
        loadCanvas(store, activeFile, fresh = download, isDark = isDarkSnapshot,
            localPage = if (download) null else mountedPage)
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
        if (!current(store) || !isCanvasActive) return
        val skey = storageKey(store)
        val target = resolvedDefaultFile(activeFile)
        if (homeIsCanvas && homeFile == target) {
            homeIsCanvas = false
            writeHomePref(skey, "chat", target)
            showToast(tr("mobile.canvas.toast_home_chat"))
        } else {
            homeIsCanvas = true
            homeFile = target
            writeHomePref(skey, "canvas", target)
            showToast(tr("mobile.canvas.toast_home_canvas"))
        }
    }

    fun applyWorkbenchTemplate(store: SummonStore) {
        if (!canDesign(store) || !confirmedEmpty || catalogLoading || store.room(roomID)?.roomWorkspace?.write == false) return
        createRequested = true
        probe(store, force = true)
    }

    private fun createWorkbench(store: SummonStore, wsId: String) {
        busyAction = true
        actionJob = scope.launch {
            try {
                val html = withContext(Dispatchers.IO) { RoomCanvasRuntimeBundle.load(context).workbenchHtml }
                if (!current(store) || !confirmedEmpty || !store.protocolReady) return@launch
                if (html.isEmpty()) {
                    showToast(tr("mobile.canvas.err_template_failed"))
                    return@launch
                }
                store.writeWorkspaceFile(wsId, "canvas/index.html", html, createOnly = true)
                if (!current(store)) return@launch
                pendingOpen = PendingOpen("index.html")
                catalogChecked = false
                showToast(tr("mobile.canvas.toast_workbench_applied"))
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (!current(store)) return@launch
                if ((error as? SummonApiException)?.status == 409) {
                    catalogChecked = false
                    showToast(tr("mobile.canvas.toast_exists_rechecking"))
                } else showToast(error.localizedMessage ?: tr("mobile.canvas.err_template_failed"))
            } finally {
                if (actionJob == currentCoroutineContext()[Job]) {
                    busyAction = false
                    probe(store, force = true)
                }
            }
        }
    }

    fun rollbackLatest(store: SummonStore) {
        val room = store.room(roomID) ?: return
        if (!current(store) || busyAction || crashNotice == null || catalogLoading) return
        val targetFile = activeFile
        busyAction = true
        val wsId = store.roomWorkspaceId(room)
        actionJob = scope.launch {
            try {
                val latestHistory = readHistory(store, wsId)
                if (!current(store) || crashNotice == null || activeFile != targetFile) return@launch
                history = latestHistory
                val latest = historyForActiveFile(targetFile).firstOrNull()
                if (latest == null) {
                    showToast(tr("mobile.canvas.toast_no_snapshot", "file" to targetFile))
                    return@launch
                }
                val raw = store.readWorkspaceRaw(wsId, latest.path, preview = false)
                val html = withContext(Dispatchers.Default) { raw.bytes.toString(Charsets.UTF_8) }
                if (!current(store) || crashNotice == null || activeFile != targetFile) return@launch
                if (html.isEmpty()) throw SummonApiException.invalidResponse
                store.writeWorkspaceFile(wsId, "canvas/$targetFile", html)
                if (!current(store)) return@launch
                pendingOpen = PendingOpen(targetFile, navigate = true)
                crashNotice = null
                showToast(tr("mobile.canvas.toast_rolled_back", "file" to targetFile, "snapshot" to latest.name))
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (current(store)) showToast(tr("mobile.canvas.toast_rollback_failed", "detail" to (error.localizedMessage ?: tr("android.canvas.unknown"))))
            } finally {
                if (actionJob == currentCoroutineContext()[Job]) {
                    busyAction = false
                    probe(store, force = true)
                }
            }
        }
    }

    private fun loadCanvas(
        store: SummonStore,
        file: String,
        fresh: Boolean,
        isDark: Boolean,
        localPage: CachedCanvasPage? = null,
    ) {
        val room = store.room(roomID) ?: return
        if (!current(store)) return
        loadJob?.cancel()
        readyTimerJob?.cancel()
        clearPendingSend(tr("mobile.canvas.rpc_reloaded"))

        val nextMountId = SummonStore.newID()
        val expectedScope = scopeKey
        clearDataAccess()
        themeDirty = false
        dataDirty = false
        val skey = storageKey(store)
        mountID = nextMountId
        mountedFile = file
        clearDisplay()
        mountLoading = true
        mountReady = false
        mountProgressText = tr("mobile.canvas.loading_read")
        reloadPending = false
        updateAvailable = null
        mountedFromCache = false
        mountedPage = null
        mountedWorkbench = false
        writeBootSentinel(skey, "mounting", file)

        val wsId = store.roomWorkspaceId(room)
        loadJob = scope.launch {
            try {
                val item = files.firstOrNull { it.name == file }
                val cached = if (fresh) null else localPage ?: withContext(Dispatchers.IO) { readDiskCache(file) }
                if (!accepts(store, nextMountId)) return@launch
                val rawHtml: String = if (cached != null && cached.scope == expectedScope && cached.file == file &&
                    (localPage != null || (item != null && item.mtime == cached.mtime && item.size == cached.size))
                ) {
                    mountedFromCache = true
                    mountedPage = cached
                    cached.html
                } else {
                    val res = downloadWithRetry(store, wsId, "canvas/$file", nextMountId)
                    val decoded = withContext(Dispatchers.Default) { res.bytes.toString(Charsets.UTF_8) }
                    if (!accepts(store, nextMountId)) return@launch
                    val mtime = res.revision?.let { (it + 500L) / 1000L } ?: item?.mtime ?: 0L
                    val size = res.bytes.size.toLong()
                    mountedPage = CachedCanvasPage(expectedScope, file, mtime, size, decoded)
                    decoded
                }
                if (!accepts(store, nextMountId)) return@launch
                mountProgressText = tr("mobile.canvas.loading_start")
                val (html, isWorkbench) = withContext(Dispatchers.Default) {
                    if (rawHtml.isBlank()) throw SummonApiException(tr("mobile.canvas.err_empty_html"))
                    val workbench = rawHtml == RoomCanvasRuntimeBundle.load(context).workbenchHtml
                    val theme = RoomCanvasRuntimeBundle.themeSnapshot(isDark, workbench)
                    RoomCanvasRuntimeBundle.injectHTML(context, rawHtml, nextMountId, theme) to workbench
                }
                if (!accepts(store, nextMountId)) return@launch
                mountedWorkbench = isWorkbench
                displayID = nextMountId
                mountedHTML = html
                startReadyDeadline(store, nextMountId, file)
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                if (!accepts(store, nextMountId)) return@launch
                if (accessLost(error)) {
                    revoke(store)
                    return@launch
                }
                if ((error as? SummonApiException)?.status == 404) {
                    discardPage(store)
                    clearDiskCache()
                    probe(store, force = true)
                    return@launch
                }
                handleCanvasFailure(store, file, error.localizedMessage ?: tr("mobile.canvas.err_unreadable"))
            }
        }
    }

    private suspend fun downloadWithRetry(store: SummonStore, workspaceId: String, relPath: String, id: String): SummonRawResponse {
        var delayMs = 1000L
        val deadline = System.currentTimeMillis() + 60_000L
        while (true) {
            if (!accepts(store, id)) throw CancellationException()
            try {
                return store.readWorkspaceRaw(workspaceId, relPath, preview = false)
            } catch (error: CancellationException) {
                throw error
            } catch (error: SummonApiException) {
                if (!accepts(store, id)) throw CancellationException()
                if (error.status in setOf(502, 503, 504) && System.currentTimeMillis() < deadline) {
                    mountProgressText = tr("mobile.canvas.loading_host")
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
            if (accepts(store, expectedMountId) && displayID == expectedMountId && !(mountReady && painted)) {
                handleCanvasFailure(store, file, if (mountReady) tr("mobile.canvas.err_paint_timeout") else tr("mobile.canvas.err_boot_timeout"))
            }
        }
    }

    fun markPainted(store: SummonStore, id: String) {
        if (!accepts(store, id) || displayID != id || painted) return
        painted = true
        finishStartupIfReady(store)
    }

    fun markMountReady(store: SummonStore, incomingMountId: String) {
        if (!accepts(store, incomingMountId) || displayID != incomingMountId || mountReady) return
        mountReady = true
        flushEvents()
        finishStartupIfReady(store)
    }

    // SDK ready opens the bridge. Only the second signal completes this mount.
    private fun finishStartupIfReady(store: SummonStore) {
        if (!mountLoading || !mountReady || !painted) return
        mountLoading = false
        readyTimerJob?.cancel(); readyTimerJob = null
        writeBootSentinel(storageKey(store), "ready", mountedFile)
        if (!mountedFromCache) mountedPage?.let { page -> scope.launch(Dispatchers.IO) { writeDiskCache(page) } }
        if (catalogChecked && !catalogLoading) {
            val liveItem = files.firstOrNull { it.name == mountedFile }
            if (liveItem != null) {
                val page = mountedPage
                if (page != null && (page.mtime != liveItem.mtime || page.size != liveItem.size)) {
                    updateAvailable = RoomCanvasUpdateNotice(liveItem.name, liveItem.mtime, liveItem.size)
                }
            } else if (mountedFile.isNotEmpty()) {
                discardPage(store)
            }
        }
    }

    fun handleRuntimeError(store: SummonStore, incomingMountId: String, message: String) {
        if (!accepts(store, incomingMountId)) {
            dropParkedPage(store, incomingMountId)
            return
        }
        handleCanvasFailure(store, mountedFile, message.ifBlank { tr("mobile.canvas.err_script") })
    }

    fun handleCanvasFailure(store: SummonStore, file: String, reason: String) {
        slide = if (isCanvasActive && current(store) && !coveredByDetails) returnSlide() else null
        parkWebView?.invoke()
        dispose(store, keepDrawing = slide != null && painted && mountReady)
        mode = "chat"
        activeFile = file.ifBlank { "index.html" }
        session.view = mode to activeFile
        crashNotice = tr("mobile.canvas.open_failed_fallback", "reason" to reason)
        store.room(roomID)?.let { fetchRecoveryHistory(store, store.roomWorkspaceId(it)) }
    }

    private fun clearDisplay() {
        displayID = ""
        mountedHTML = null
        painted = false
    }

    private fun dispose(store: SummonStore, clearSentinel: Boolean = true, keepDrawing: Boolean = false) {
        loadJob?.cancel(); loadJob = null
        readyTimerJob?.cancel(); readyTimerJob = null
        clearPendingSend(tr("mobile.canvas.rpc_closed"))
        mountID = ""
        updateAvailable = null
        pushEventToWebView = null
        parkWebView = null
        hideWebView = null
        resumeWebView = null
        clearDataAccess()
        cachedRoomFiles = null
        if (!keepDrawing) clearDisplay()
        mountedFile = ""
        mountLoading = false
        mountReady = false
        reloadPending = false
        mountedPage = null
        mountedWorkbench = false
        if (clearSentinel && preferenceKey.isNotEmpty()) {
            writeBootSentinel(preferenceKey, null)
        }
    }

    fun leaveRoom(store: SummonStore) {
        slide = null
        dispose(store, clearSentinel = mountID.isNotEmpty())
        mode = "chat"
        scopeKey = ""
        preferenceKey = ""
        coveredByDetails = false
        files = emptyList()
        history = emptyList()
        catalogChecked = false
        catalogLoading = false
        catalogError = null
        checkedAtMs = 0L
        failedAtMs = 0L
        probeAgain = false
        createRequested = false
        pendingOpen = null
        busyAction = false
        crashNotice = null
        toastMessage = null
        historyJob?.cancel(); historyJob = null
        actionJob?.cancel(); actionJob = null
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

    fun confirmPendingSend(store: SummonStore, current: RoomCanvasPendingSend) {
        if (current !== pendingSend) return
        val id = mountID
        if (!accepts(store, id) || !store.foreground || store.room(roomID)?.members?.contains(current.targetBotId) != true) return clearPendingSend(tr("mobile.canvas.rpc_expired"))
        pendingSend = null
        scope.launch {
            if (!accepts(store, id) || !store.foreground || store.room(roomID)?.members?.contains(current.targetBotId) != true) {
                current.reject(tr("mobile.canvas.rpc_expired"))
                return@launch
            }
            try {
                val msgId = store.sendCanvasDirectedMessage(
                    roomId = current.roomId,
                    text = current.text,
                    targetBotId = current.targetBotId,
                    compact = current.compact,
                )
                if (!accepts(store, id)) {
                    current.reject(tr("mobile.canvas.rpc_expired"))
                    return@launch
                }
                showToast(tr("mobile.canvas.toast_sent_to", "name" to current.targetName))
                current.resolve(
                    SummonJson.obj(
                        "ok" to SummonJson.Bool(true),
                        "messageId" to msgId.strOrNull(),
                    )
                )
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                val msg = error.localizedMessage ?: tr("android.canvas.failed")
                if (accepts(store, id)) {
                    if (accessLost(error)) revoke(store) else showToast(msg)
                }
                current.reject(msg, (error as? SummonApiException)?.status)
            }
        }
    }

    fun prefillPendingSend(store: SummonStore, current: RoomCanvasPendingSend, openChat: () -> Unit) {
        if (current !== pendingSend) return
        if (!accepts(store, mountID) || store.room(roomID)?.members?.contains(current.targetBotId) != true) return clearPendingSend(tr("mobile.canvas.rpc_expired"))
        pendingSend = null
        store.startCanvasPrefill(
            roomId = current.roomId,
            targetBotId = current.targetBotId,
            targetName = current.targetName,
            text = current.text,
            compact = current.compact,
        )
        current.reject(tr("mobile.canvas.rpc_prefilled"))
        openChat()
    }

    private fun exactRevision(value: SummonJson): CanvasDataRevision.Exact? {
        val number = value.double ?: return null
        if (number < 0 || number > 9_007_199_254_740_991.0 || number % 1.0 != 0.0) return null
        return CanvasDataRevision.Exact(number.toLong())
    }

    internal fun dataDelivered(store: SummonStore, id: String, params: SummonJson, ticket: Long, through: Long) {
        if (!accepts(store, id)) return
        val access = dataRevisions[params["name"].string.orEmpty().trim()] ?: return
        val write = access.write
        if (write?.ticket == ticket) {
            access.write = null
            access.revision = write.revision
            access.read = write.refresh
            access.through = if (write.refresh == null) through else null
            write.delivered.complete(Unit)
            return
        }
        val read = access.read ?: return
        if (!read.tickets.remove(ticket)) return
        // Later receipts for this identical snapshot must not invalidate a chained save.
        if (access.through == null) {
            access.through = through
            access.revision = read.revision
        }
        if (read.tickets.isEmpty()) {
            access.read = null
            read.delivered.complete(Unit)
        }
    }

    suspend fun handleRPC(
        store: SummonStore, incomingMountId: String, ticket: Long, method: String, params: SummonJson,
    ): RoomCanvasRpcResponse {
        val response = performRPC(store, incomingMountId, ticket, method, params)
        // A save chained from the first coalesced reply can run immediately. Deliver its
        // result after the other identical replies, so none can revert the saved UI.
        if (method == "writeData" && accepts(store, incomingMountId)) {
            val access = dataRevisions[params["name"].string.orEmpty().trim()]
            if (access != null && access.write?.ticket == ticket) access.read?.delivered?.await()
        }
        return response
    }

    private suspend fun performRPC(
        store: SummonStore,
        incomingMountId: String,
        ticket: Long,
        method: String,
        params: SummonJson,
    ): RoomCanvasRpcResponse {
        if (!accepts(store, incomingMountId)) {
            return RoomCanvasRpcResponse(ok = false, error = tr("mobile.canvas.rpc_instance_stale"))
        }
        val room = store.room(roomID)
        if (room == null || room.isHub || room.isArchived) {
            return RoomCanvasRpcResponse(ok = false, error = tr("mobile.canvas.rpc_room_readonly"))
        }
        val roomWsId = store.roomWorkspaceId(room)
        return try {
            when (method) {
                "getRoomState" -> {
                    val roomFiles = loadCachedRoomFiles(store, incomingMountId)
                    if (!accepts(store, incomingMountId)) throw CancellationException()
                    val snap = store.buildCanvasRoomSnapshot(
                        room = room,
                        loadedRoomFiles = roomFiles,
                        theme = RoomCanvasRuntimeBundle.themeSnapshot(isDarkSnapshot, mountedWorkbench),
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
                    if (relPath.isEmpty()) return RoomCanvasRpcResponse(ok = false, error = tr("mobile.canvas.rpc_missing_path"))
                    val raw = store.readWorkspaceRaw(wsId, relPath, preview = true)
                    if (raw.bytes.size > CANVAS_MAX_READ_BYTES) {
                        return RoomCanvasRpcResponse(ok = false, error = tr("mobile.canvas.rpc_file_too_large"))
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
                "readData", "writeData" -> {
                    val name = params["name"].string.orEmpty().trim()
                    if (!CANVAS_SAFE_DATA_NAME_RE.matches(name)) {
                        return RoomCanvasRpcResponse(ok = false, error = tr("mobile.canvas.rpc_invalid_data_name"))
                    }
                    val access = dataRevisions.getOrPut(name) { DataAccess() }
                    val path = "canvas/data/$name"
                    if (method == "readData") {
                        // Reserve the next batch before suspending. A 409 reread and an automatic
                        // refresh share that batch regardless of which coroutine resumes first.
                        val writer = access.write
                        val existing = if (writer == null) access.read else writer.refresh
                        if (existing != null) {
                            existing.tickets.add(ticket)
                            val reply = existing.result.await()
                            if (!accepts(store, incomingMountId) || access.read !== existing) throw CancellationException()
                            return reply
                        }
                        val batch = DataRead()
                        batch.tickets.add(ticket)
                        if (writer == null) {
                            access.read = batch
                            access.through = null
                        } else {
                            writer.refresh = batch
                            writer.delivered.await()
                            if (!accepts(store, incomingMountId) || access.read !== batch) throw CancellationException()
                        }
                        val response = try {
                            val raw = store.readWorkspaceRaw(roomWsId, path, preview = false)
                            val parsed = withContext(Dispatchers.Default) {
                                val text = raw.bytes.toString(Charsets.UTF_8)
                                if (name.endsWith(".json", ignoreCase = true)) SummonJson.parse(text) else SummonJson.Str(text)
                            }
                            if (!accepts(store, incomingMountId) || access.read !== batch) throw CancellationException()
                            batch.revision = raw.revision?.takeIf { it in 0L..9_007_199_254_740_991L }?.let { CanvasDataRevision.Exact(it) }
                            RoomCanvasRpcResponse(ok = true, result = parsed)
                        } catch (err: SummonApiException) {
                            if (err.status != 404 || err.code !in setOf("file_not_found", "ENOENT")) throw err
                            if (!accepts(store, incomingMountId) || access.read !== batch) throw CancellationException()
                            batch.revision = CanvasDataRevision.Missing
                            RoomCanvasRpcResponse(ok = true, result = SummonJson.Null)
                        }
                        batch.result.complete(response)
                        response
                    } else {
                        // Writes never queue. Only an already delivered snapshot can authorize an implicit save.
                        if (access.write != null || ticket <= (access.through ?: Long.MAX_VALUE)) {
                            return RoomCanvasRpcResponse(ok = false, error = tr("mobile.canvas.rpc_concurrent_write"))
                        }
                        val expected = when (val explicit = params.obj?.get("revision")) {
                            null -> access.revision
                            SummonJson.Null -> CanvasDataRevision.Missing
                            else -> exactRevision(explicit)
                        } ?: return RoomCanvasRpcResponse(ok = false, error = tr("mobile.canvas.rpc_missing_revision"))
                        val write = DataWrite(ticket)
                        access.write = write
                        val data = params["data"]
                        val content = if (data is SummonJson.Str) data.value else withContext(Dispatchers.Default) {
                            (if (data == SummonJson.Null) SummonJson.obj() else data).pretty
                        }
                        currentCoroutineContext().ensureActive()
                        if (!accepts(store, incomingMountId) || access.write !== write) throw CancellationException()
                        val saved = store.writeWorkspaceFile(
                            roomWsId, path, content, (expected as? CanvasDataRevision.Exact)?.value,
                            createOnly = expected == CanvasDataRevision.Missing,
                        )
                        if (!accepts(store, incomingMountId) || access.write !== write) throw CancellationException()
                        write.revision = exactRevision(saved["revision"])
                        RoomCanvasRpcResponse(
                            ok = true,
                            result = SummonJson.obj(
                                "ok" to SummonJson.Bool(true),
                                "path" to SummonJson.Str(path),
                                "revision" to saved["revision"],
                                "saved" to saved,
                            ),
                        )
                    }
                }
                "sendToBot" -> {
                    if (!store.foreground || store.activeRoomID != room.id || mode != "canvas") {
                        return RoomCanvasRpcResponse(ok = false, error = tr("mobile.canvas.rpc_not_foreground"))
                    }
                    if (params["userActivated"].bool == false) {
                        return RoomCanvasRpcResponse(ok = false, error = tr("mobile.canvas.rpc_gesture_required"))
                    }
                    val text = params["text"].string.orEmpty().trim()
                    if (text.isEmpty()) return RoomCanvasRpcResponse(ok = false, error = tr("mobile.canvas.rpc_empty_message"))
                    val activeTasks = store.tasksForRoom(room.id).filter { it.status in setOf("active", "waiting") }
                    val requestedTarget = params["targetBot"].string
                    val targetBotId = when {
                        !requestedTarget.isNullOrBlank() && requestedTarget != "auto" -> {
                            if (requestedTarget !in room.members || requestedTarget == "user") {
                                return RoomCanvasRpcResponse(ok = false, error = tr("mobile.canvas.rpc_target_not_member"))
                            }
                            requestedTarget
                        }
                        activeTasks.size == 1 && !activeTasks[0].ownerBotId.isNullOrBlank() && activeTasks[0].ownerBotId in room.members ->
                            activeTasks[0].ownerBotId
                        else -> store.resolveCanvasDesignLeadId(room)
                    } ?: return RoomCanvasRpcResponse(ok = false, error = tr("mobile.canvas.rpc_no_lead_target"))
                    val targetName = store.name(targetBotId)
                    val compact = params["compact"].bool == true
                    clearPendingSend(tr("mobile.canvas.rpc_replaced"))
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
                        onFailure = { RoomCanvasRpcResponse(ok = false, error = it.localizedMessage ?: tr("android.canvas.cancelled"), status = (it as? SummonApiException)?.status ?: 0) },
                    )
                }
                else -> RoomCanvasRpcResponse(ok = false, error = tr("mobile.canvas.rpc_unsupported_method", "method" to method))
            }
        } catch (error: Exception) {
            if (error is CancellationException) {
                currentCoroutineContext().ensureActive()
                if (!accepts(store, incomingMountId)) throw error
                // A cancelled underlying request on a still-live document must also settle its callers.
                val access = dataRevisions[params["name"].string.orEmpty().trim()]
                if (access?.write?.ticket != ticket && access?.read?.tickets?.contains(ticket) != true) throw error
            }
            if (accepts(store, incomingMountId) && error is SummonApiException) {
                if (error.status == 401 || error.code == "room_not_found" ||
                    (method in setOf("readData", "writeData") && error.code in setOf("workspace_not_found", "workspace_forbidden"))) revoke(store)
                else if (accessLost(error)) probe(store, force = true)
            }
            val failure = RoomCanvasRpcResponse(
                ok = false, error = error.localizedMessage ?: tr("android.canvas.action_failed"),
                status = (error as? SummonApiException)?.status ?: 0,
            )
            if (method == "readData" && accepts(store, incomingMountId)) {
                val batch = dataRevisions[params["name"].string.orEmpty().trim()]?.read
                if (batch != null && ticket in batch.tickets) batch.result.complete(failure)
            }
            failure
        }
    }

    private suspend fun loadCachedRoomFiles(store: SummonStore, id: String): List<SummonJson> {
        val now = System.currentTimeMillis()
        cachedRoomFiles?.let { (at, items) ->
            if (now - at < 30_000L) return items
        }
        return runCatching {
            val items = store.loadRoomFilesForCanvas(roomID)
            if (accepts(store, id)) cachedRoomFiles = now to items
            items
        }.getOrElse { error ->
            if (error is CancellationException) throw error
            if (error is SummonApiException && accessLost(error) && accepts(store, id)) revoke(store)
            cachedRoomFiles?.second.orEmpty()
        }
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
    }
}
