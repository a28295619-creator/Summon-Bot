package org.lin0.relay

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.UriHandler
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

private fun sortAndroidEngines(items: List<SummonJson>): List<SummonJson> {
    val order = listOf("agy", "codex", "opencode", "claude-code", "grok-build")
    fun rank(id: String) = order.indexOf(id).let { if (it >= 0) it else order.size }
    return items.sortedWith(
        compareByDescending<SummonJson> { it["available"].bool == true }
            .thenByDescending { it["installed"].bool == true }
            .thenBy { rank(it["id"].stringValue) }
            .thenBy { it["id"].stringValue }
    )
}

internal fun isVisionUnsupported(conn: SummonJson): Boolean =
    conn["vision"]["status"].stringValue == "unsupported"

internal fun formatModelTestNotice(res: SummonJson): Pair<String, Boolean> {
    val ms = res["latencyMs"].int ?: 0
    val model = res["model"].stringValue
    val suffix = if (model.isNotBlank()) " ($model)" else ""
    return when (res["vision"]["status"].stringValue) {
        "unsupported" -> tr("mobile.models.test_no_vision", "ms" to ms, "suffix" to suffix) to true
        "supported" -> tr("mobile.models.test_with_vision", "ms" to ms, "suffix" to suffix) to false
        else -> tr("mobile.models.test_ok", "ms" to ms, "suffix" to suffix) to false
    }
}

internal fun defaultApiDraft(): SummonJson = SummonJson.obj(
    "kind" to SummonJson.Str("api"),
    "name" to SummonJson.Str(""),
    "provider" to SummonJson.Str("openai-compatible"),
    "api" to SummonJson.Str("openai-completions"),
    "baseUrl" to SummonJson.Str(""),
    "model" to SummonJson.Str(""),
)

internal class ModelSettingsForm {
    var data by mutableStateOf<SummonJson>(SummonJson.Null)
    var engines by mutableStateOf<List<SummonJson>>(emptyList())
    var discoveredTools by mutableStateOf<List<SummonJson>>(emptyList())
    var hostExperienceText by mutableStateOf("")
    var hostExperienceSavedText by mutableStateOf("")
    var hostExperienceMtimeMs by mutableStateOf<Double?>(null)
    var hostExperienceLoaded by mutableStateOf(false)
    var chatTab by mutableStateOf("codex")
    var draft by mutableStateOf<SummonJson>(SummonJson.Null)
    var login by mutableStateOf<SummonJson>(SummonJson.Null)
    var error by mutableStateOf<String?>(null)
    var notice by mutableStateOf<String?>(null)
    var noticeIsWarning by mutableStateOf(false)
    var busy by mutableStateOf(false)
}

internal class ModelEditor(
    val form: ModelSettingsForm,
    val store: SummonStore,
    val scope: CoroutineScope,
    val palette: SummonPalette,
    val uriHandler: UriHandler,
) {
    fun selectDraftForTab(kind: String, currentData: SummonJson = form.data) {
        with(form) {
            val list = currentData["connections"].array.orEmpty().filter { it["kind"].stringValue == kind }
            draft = list.firstOrNull { it["active"].bool == true }
                ?: list.firstOrNull()
                ?: if (kind == "api") defaultApiDraft() else SummonJson.Null
        }
    }

    suspend fun reloadHostExperience(preserveDirty: Boolean) {
        with(form) {
            val exp = runCatching { store.request("/api/host-experience") }.getOrNull() ?: return
            val content = exp["content"].stringValue
            val dirty = hostExperienceLoaded && hostExperienceText != hostExperienceSavedText
            if (preserveDirty && dirty) return
            hostExperienceMtimeMs = exp["mtime_ms"].double ?: 0.0
            hostExperienceSavedText = content
            hostExperienceText = content
            hostExperienceLoaded = true
        }
    }

    suspend fun reloadEnginesOnly() {
        with(form) {
            runCatching { store.request("/api/engines") }.getOrNull()?.let { res ->
                res["items"].array?.let { engines = it }
                res["discovered"].array?.let { discoveredTools = it }
            }
            reloadHostExperience(preserveDirty = false)
        }
    }

    suspend fun reload() {
        with(form) {
            data = store.request("/api/model-settings")
            reloadEnginesOnly()
            val conns = data["connections"].array.orEmpty()
            if (draft !is SummonJson.Obj) {
                val active = conns.firstOrNull { it["active"].bool == true } ?: conns.firstOrNull()
                if (active != null) {
                    chatTab = active["kind"].stringValue.ifBlank { "api" }
                    draft = active
                } else {
                    val local = data["localSubscriptions"]["sources"].array.orEmpty()
                    chatTab = when {
                        local.any { it["kind"].stringValue == "codex" && it["available"].bool == true } -> "codex"
                        local.any { it["kind"].stringValue == "grok" && it["available"].bool == true } -> "grok"
                        else -> "api"
                    }
                    selectDraftForTab(chatTab, data)
                }
            } else {
                val currentId = draft["id"].string
                if (currentId != null) {
                    draft = conns.firstOrNull { it["id"].string == currentId } ?: run {
                        selectDraftForTab(chatTab, data)
                        draft
                    }
                }
            }
            store.refreshModelUsage()
        }
    }

    fun perform(block: suspend () -> Unit) {
        with(form) {
            if (!busy) scope.launch {
                busy = true; error = null; noticeIsWarning = false
                try { block() } catch (e: Exception) {
                    if (e is CancellationException) throw e
                    error = e.localizedMessage
                    if (e is SummonApiException && e.status == 422 &&
                        (e.code == "vision_unsupported_for_chat" || e.code == "vision_probe_inconclusive")
                    ) {
                        runCatching { store.request("/api/model-settings") }.getOrNull()?.let { refreshed ->
                            data = refreshed
                            val currentId = draft["id"].string
                            if (currentId != null) {
                                refreshed["connections"].array.orEmpty().firstOrNull { it["id"].string == currentId }?.let { draft = it }
                            }
                        }
                    } else if (e is SummonApiException && e.status == 409) {
                        reloadHostExperience(preserveDirty = false)
                    }
                } finally { busy = false }
            }
        }
    }

    suspend fun saveConnection(payload: SummonJson) {
        with(form) {
            val oldIds = data["connections"].array.orEmpty().map { it["id"].stringValue }.toSet()
            data = store.request("/api/model-settings/connections", "POST", payload)
            val entry = data["connections"].array.orEmpty().firstOrNull {
                if (payload["id"].stringValue.isNotEmpty()) it["id"].stringValue == payload["id"].stringValue
                else it["id"].stringValue !in oldIds
            } ?: return
            chatTab = entry["kind"].stringValue.ifBlank { chatTab }
            draft = entry
            val id = entry["id"].stringValue
            if (entry["kind"].stringValue != "api" && entry["configured"].bool != true) {
                login = store.request("/api/model-settings/connections/${SummonApiClient.component(id)}/login", "POST", SummonJson.obj())
            } else {
                notice = tr("common.saved")
            }
            store.refreshModelUsage(true)
        }
    }

    suspend fun quickStartOAuth(kind: String) {
        with(form) {
            val existingCount = data["connections"].array.orEmpty().count { it["kind"].stringValue == kind }
            val baseName = if (kind == "codex") tr("mobile.models.codex_sub") else tr("mobile.models.grok_sub")
            val name = if (existingCount > 0) "$baseName ${existingCount + 1}" else baseName
            val defaultModel = if (kind == "codex") "gpt-6.1-terra" else "grok-4.7"
            saveConnection(SummonJson.obj(
                "kind" to SummonJson.Str(kind),
                "name" to SummonJson.Str(name),
                "model" to SummonJson.Str(defaultModel),
            ))
        }
    }
}

@Composable fun ModelSettingsScreen(store: SummonStore, embedded: Boolean = false, onBack: () -> Unit) {
    val palette = LocalSummonPalette.current
    val scope = rememberCoroutineScope()
    val uriHandler = LocalUriHandler.current
    val form = remember { ModelSettingsForm() }
    val editor = ModelEditor(form, store, scope, palette, uriHandler)
    editor.ObserveSettings()
    val bodyContent: @Composable (Modifier) -> Unit = { contentModifier ->
        Column(contentModifier.verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            editor.AccountStatus()
            editor.Routing()
            editor.Connections()
            editor.LocalTools()
        }
    }
    if (embedded) {
        Column(Modifier.fillMaxWidth().imePadding()) {
            editor.SettingsHeader(onBack, Modifier.fillMaxWidth().padding(horizontal = 8.dp))
            bodyContent(Modifier.fillMaxWidth())
        }
    } else {
        Scaffold(
            containerColor = palette.background,
            topBar = { editor.SettingsHeader(onBack, Modifier.fillMaxWidth().statusBarsPadding()) },
        ) { padding ->
            bodyContent(Modifier.fillMaxSize().padding(padding))
        }
    }
}

@Composable
private fun ModelEditor.ObserveSettings() {
    with(form) {
        LaunchedEffect(store.settings, store.protocolReady) {
            if (!store.protocolReady) return@LaunchedEffect
            try { reload() } catch (e: Exception) { if (e is CancellationException) throw e; error = e.localizedMessage }
        }
        LaunchedEffect(store.hostExperienceRevision) {
            if (store.hostExperienceRevision == 0 || !store.protocolReady) return@LaunchedEffect
            reloadHostExperience(preserveDirty = true)
        }
        LaunchedEffect(login["id"].stringValue, login["status"].stringValue) {
            if (login["status"].stringValue in listOf("starting", "waiting")) {
                try {
                    while (isActive) {
                        delay(2000)
                        val result = store.request("/api/model-settings/connections/${SummonApiClient.component(login["id"].stringValue)}/login")
                        login = result
                        if (result["status"].stringValue !in listOf("starting", "waiting")) {
                            if (result["status"].stringValue == "completed") {
                                reload()
                                notice = tr("mobile.models.sub_connected_notice")
                            }
                            break
                        }
                    }
                } catch (e: Exception) { if (e is CancellationException) throw e; error = e.localizedMessage }
            }
        }
    }
}

@Composable
private fun ModelEditor.AccountStatus() {
    with(form) {
        error?.let { Text(it, color = palette.warn, style = MaterialTheme.typography.bodySmall) }
        val visionWarn = data["chatVisionWarning"]["message"].stringValue.ifBlank {
            store.modelSummary["chatVisionWarning"]["message"].stringValue
        }
        if (visionWarn.isNotBlank()) {
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = palette.warn.copy(alpha = 0.12f),
                border = BorderStroke(1.dp, palette.warn.copy(alpha = 0.35f)),
            ) {
                Text(
                    visionWarn,
                    color = palette.warn,
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
                )
            }
        }
        notice?.let { Text(it, color = if (noticeIsWarning) palette.warn else palette.ok, style = MaterialTheme.typography.bodySmall) }

        // 1. Quota Overview (Real deduplicated fuel tanks)
        val quotaTanks = modelQuotaTanks(store.modelSummary)
        quotaTanks.forEach { tank ->
            val label = modelTankDisplayLabel(tank)
            Surface(shape = RoundedCornerShape(18.dp), color = palette.surface) {
                Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(label, style = MaterialTheme.typography.labelMedium, color = palette.textSecondary)
                    ModelUsageDetails(tank)
                }
            }
        }
    }
}

@Composable
private fun ModelEditor.LocalTools() {
    with(form) {
        Surface(shape = RoundedCornerShape(18.dp), color = palette.surface) {
            Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(tr("android.models.tools"), style = MaterialTheme.typography.titleMedium)
                    TextButton(enabled = !busy, onClick = { perform { reload(); notice = tr("mobile.models.redetected_notice") } }) { Text(tr("android.models.redetect")) }
                }
                Text(tr("mobile.models.tools_desc"), color = palette.textSecondary, style = MaterialTheme.typography.bodySmall)
                val sortedEngines = sortAndroidEngines(engines)
                if (sortedEngines.isEmpty()) {
                    Text(tr("mobile.models.no_tools_detected"), color = palette.textSecondary, style = MaterialTheme.typography.bodySmall)
                }
                sortedEngines.forEach { eng ->
                    EngineRow(eng)
                }
                if (discoveredTools.isNotEmpty()) {
                    val names = discoveredTools.take(12).mapNotNull { it["name"].string?.takeIf { s -> s.isNotBlank() } ?: it["id"].string }.joinToString(" · ")
                    if (names.isNotBlank()) {
                        Text(tr("android.models.sensors", "names" to names), color = palette.textSecondary, style = MaterialTheme.typography.bodySmall)
                    }
                }
                HorizontalDivider(color = palette.hairline)
                HostExperience()
            }
        }
    }
}

@Composable
private fun ModelEditor.EngineRow(eng: SummonJson) {
    with(form) {
        val engId = eng["id"].stringValue
        val engName = eng["name"].stringValue
        val isEnabled = eng["enabled"].bool == true
        val isAvailable = eng["available"].bool == true
        val runtimeError = eng["runtime_error"].stringValue
        val statusText = when {
            isAvailable -> eng.staminaLabel()
            !isEnabled -> tr("common.disabled")
            runtimeError.isNotBlank() -> tr("mobile.models.tool_reauth")
            else -> tr("mobile.models.tool_no_cli")
        }
        Surface(
            shape = RoundedCornerShape(14.dp),
            color = palette.surfaceElevated,
        ) {
            Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    ModelBrand(SummonJson.obj("role" to SummonJson.Str("executor"), "id" to SummonJson.Str(engId), "kind" to SummonJson.Str(engId)), Modifier.size(22.dp))
                    Column(Modifier.weight(1f)) {
                        Text(engName, style = MaterialTheme.typography.bodyMedium)
                        Text(statusText, color = if (isAvailable) palette.ok else palette.textSecondary, fontSize = 12.sp)
                    }
                    TextButton(enabled = !busy, onClick = {
                        perform {
                            store.request("/api/engines/${SummonApiClient.component(engId)}", "PATCH", SummonJson.obj("enabled" to SummonJson.Bool(!isEnabled)))
                            reload()
                            notice = if (isEnabled) tr("android.models.disabled", "name" to engName) else tr("android.models.enabled", "name" to engName)
                        }
                    }) { Text(if (isEnabled) tr("common.disable") else tr("common.enable")) }
                }
                if (runtimeError.isNotBlank()) {
                    Text(runtimeError, color = palette.warn, style = MaterialTheme.typography.bodySmall)
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TextButton(enabled = !busy, onClick = {
                        perform {
                            val result = store.request("/api/engines/${SummonApiClient.component(engId)}/check", "POST", SummonJson.obj("wake" to SummonJson.Bool(true)))
                            notice = if (result["background"].bool == true) {
                                tr("mobile.models.self_check_started", "name" to engName)
                            } else tr("mobile.models.self_check_probed", "name" to engName)
                        }
                    }) { Text(tr("mobile.models.self_check"), fontSize = 12.sp) }
                }
            }
        }
    }
}

@Composable
private fun ModelEditor.HostExperience() {
    with(form) {
        Text(tr("mobile.models.host_exp_title"), style = MaterialTheme.typography.titleSmall)
        Text(tr("mobile.models.host_exp_desc"), color = palette.textSecondary, style = MaterialTheme.typography.bodySmall)
        OutlinedTextField(
            value = hostExperienceText,
            onValueChange = { hostExperienceText = it },
            enabled = !busy && hostExperienceLoaded,
            minLines = 4,
            maxLines = 10,
            placeholder = { Text(tr("android.models.experience_sample")) },
            modifier = Modifier.fillMaxWidth(),
        )
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
            Text(
                tr("mobile.playbook.char_limit", "count" to hostExperienceText.length, "max" to 6000),
                style = MaterialTheme.typography.labelSmall,
                color = if (hostExperienceText.length > 6000) palette.warn else palette.textTertiary,
            )
            Button(
                enabled = !busy && hostExperienceLoaded,
                onClick = {
                    perform {
                        val fields = mutableListOf<Pair<String, SummonJson>>(
                            "content" to SummonJson.Str(hostExperienceText),
                        )
                        hostExperienceMtimeMs?.let { fields.add("expected_mtime_ms" to SummonJson.Num(it)) }
                        val saved = store.request("/api/host-experience", "PUT", SummonJson.obj(*fields.toTypedArray()))
                        val content = saved["content"].stringValue
                        hostExperienceText = content
                        hostExperienceSavedText = content
                        hostExperienceMtimeMs = saved["mtime_ms"].double ?: 0.0
                        hostExperienceLoaded = true
                        notice = if (content.isBlank()) tr("mobile.models.host_exp_cleared") else tr("mobile.models.host_exp_saved")
                    }
                },
            ) { Text(tr("mobile.models.save_host_exp")) }
        }
    }
}

@Composable
private fun ModelEditor.SettingsHeader(onBack: () -> Unit, modifier: Modifier) {
    with(form) {
        Row(modifier, verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = onBack) { Text(tr("common.back")) }
            Text(tr("mobile.models.title"), Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
            TextButton(enabled = !busy && store.protocolReady, onClick = { perform { store.refreshModelUsage(true); reload() } }) { Text(tr("common.refresh")) }
        }
    }
}
