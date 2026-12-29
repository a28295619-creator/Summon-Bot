package org.lin0.relay

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.NoteAlt
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private val digestTabs get() = listOf(
    "current" to tr("mobile.hub.tab_current"), "question" to tr("mobile.hub.tab_question"), "idea" to tr("mobile.hub.tab_idea"),
    "relay" to tr("mobile.hub.tab_relay"), "reminder" to tr("mobile.hub.tab_reminder"), "history" to tr("mobile.hub.tab_history"),
)
private data class HubTarget(val source: String?, val part: String?, val version: String?)
private fun SummonJson.target() = HubTarget(this["source"].string, this["part"].string, this["version"].string)
private val SummonJson.targets get() = this["targets"].array.orEmpty()

@Composable
internal fun ChatRoomContext.HubDigest(clearance: Dp, onJumpRoom: ((String) -> Unit)?) {
    Spacer(Modifier.height(clearance))
    key(store.activeNodeID, roomID) { DigestPanel(onJumpRoom) }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ChatRoomContext.DigestPanel(onJumpRoom: ((String) -> Unit)?) {
    var panel by remember { mutableStateOf<SummonJson>(SummonJson.Null) }
    var history by remember { mutableStateOf<List<SummonJson>?>(null) }
    var cleared by remember { mutableStateOf(emptySet<HubTarget>()) }
    var retry by remember { mutableIntStateOf(0) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val panelScope = rememberCoroutineScope()
    val tab = ui.hubSheet
    val revision = store.hubDigestRevision
    val connected = store.isConnected
    val ready = store.protocolReady
    suspend fun load(includeHistory: Boolean) = store.request(
        "/api/summon/digest", "POST",
        SummonJson.obj("panel" to SummonJson.Bool(true), "history" to SummonJson.Bool(includeHistory)),
    )
    LaunchedEffect(ready, connected, revision, retry) {
        if (!ready) return@LaunchedEffect
        try {
            delay(450)
            panel = load(false)
            panel["refreshAt"].long?.let { at ->
                delay((at - System.currentTimeMillis()).coerceAtLeast(1000L))
                retry++
            }
        } catch (e: CancellationException) { throw e }
        catch (_: Exception) { error = tr("mobile.hub.error_update_digest") }
    }
    LaunchedEffect(tab, revision, retry, ready, connected) {
        if (tab != "history" || !ready) return@LaunchedEffect
        try {
            history = load(true)["history"].array.orEmpty()
        } catch (e: CancellationException) { throw e }
        catch (_: Exception) { error = tr("mobile.hub.error_load_history") }
    }
    fun visible(row: SummonJson) = row.targets.none { it.target() in cleared }
    val current = panel["current"].array.orEmpty().filter(::visible)
    fun dismiss(targets: List<SummonJson>, all: Boolean = false) {
        if (busy || targets.isEmpty()) return
        busy = true
        panelScope.launch {
            try {
                val result = store.request("/api/summon/dismiss", "POST",
                    SummonJson.obj("targets" to SummonJson.Arr(targets)))
                cleared = cleared + result["hidden"].array.orEmpty().map { it.target() }
                if (all || (ui.hubSheet == "current" && current.none(::visible))) ui.hubSheet = ""
                retry++
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) {
                if (ui.hubSheet.isEmpty()) ui.localError = tr("mobile.hub.error_clear_failed") else error = tr("mobile.hub.error_clear_failed")
            } finally { busy = false }
        }
    }
    val lines = current.firstOrNull()?.let { first ->
        listOf(first["text"].string ?: first["title"].string ?: tr("mobile.hub.summon_feed"),
            current.getOrNull(1)?.get("text")?.string ?: first["detail"].string ?: first["title"].string ?: tr("mobile.hub.summon_feed"))
    }.orEmpty()
    if (lines.isNotEmpty()) {
        Surface(
            Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 3.dp),
            shape = RoundedCornerShape(14.dp),
            color = if (palette.isDark) palette.surfaceElevated else Color(0xFFFFFCF3),
            border = BorderStroke(1.dp, Color(0x88CEAB68)),
        ) {
            Row(Modifier.padding(start = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                Row(Modifier.weight(1f).clickable { ui.hubSheet = "current" }.padding(vertical = 9.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Icon(Icons.Filled.NoteAlt, null, Modifier.size(21.dp), tint = MaterialTheme.colorScheme.primary)
                    Column(Modifier.weight(1f)) {
                        Text(lines[0], maxLines = 1, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.SemiBold,
                            style = MaterialTheme.typography.bodyMedium,
                            color = if (current.first()["category"].string == "question") palette.warn else LocalContentColor.current)
                        Text(lines[1], maxLines = 1, overflow = TextOverflow.Ellipsis,
                            style = MaterialTheme.typography.bodySmall, color = palette.textSecondary)
                    }
                    Icon(Icons.Filled.ExpandMore, tr("mobile.hub.expand_feed_a11y"), Modifier.size(16.dp))
                }
                TextButton(enabled = !busy, onClick = { dismiss(panel.targets, true) }) {
                    Text(tr("mobile.hub.clear_all"), style = MaterialTheme.typography.labelMedium)
                }
            }
        }
    }
    if (tab.isEmpty()) return
    val rows = when (tab) {
        "history" -> history.orEmpty()
        "question" -> panel["questions"].array.orEmpty().filter(::visible)
        "current" -> current
        else -> current.filter { it["category"].string == tab }
    }
    val jump: ((String) -> Unit)? = onJumpRoom?.let { callback ->
        { id: String -> ui.hubSheet = ""; callback(id) }
    }
    ModalBottomSheet(onDismissRequest = { ui.hubSheet = "" }, containerColor = palette.background) {
        Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            digestTabs.forEach { (key, title) ->
                FilterChip(selected = tab == key, onClick = { ui.hubSheet = key }, label = { Text(title) })
            }
        }
        HorizontalDivider()
        key(tab) {
            LazyColumn(Modifier.fillMaxWidth().weight(1f, fill = false),
                contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                if (error != null || (tab != "history" && panel["failed"].bool == true)) {
                    item { TextButton(onClick = { error = null; retry++ }) { Text(error?.let { it + " · " + tr("common.retry") } ?: tr("mobile.hub.digest_retry")) } }
                } else if (if (tab == "history") history == null else panel == SummonJson.Null) {
                    item { LinearProgressIndicator(Modifier.fillMaxWidth()) }
                } else if (rows.isEmpty()) {
                    item { Text(tr("mobile.hub.empty_digest"), color = palette.textSecondary) }
                }
                itemsIndexed(rows, key = { _, row -> row["source"].string.orEmpty() + row.targets.map { it.target() } }) { _, row ->
                    DigestRow(row, jump)
                    val targets = row.targets.filterNot { it.target() in cleared }
                    if (targets.isNotEmpty()) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                            OutlinedButton(enabled = !busy, onClick = { dismiss(targets) }) { Text(tr("mobile.hub.got_it")) }
                        }
                    }
                    HorizontalDivider()
                }
            }
        }
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(tr("mobile.hub.organized_by_summon"), color = palette.textSecondary, modifier = Modifier.weight(1f))
            if (lines.isNotEmpty() && current.take(2).none { it["privateItem"].bool == true }) {
                TextButton(onClick = {
                    val quote = lines.joinToString("\n") { "> $it" }
                    store.setDraft(quote + "\n\n" + store.draft(roomID), roomID)
                    ui.hubSheet = ""
                }) { Text(tr("mobile.hub.quote")) }
            }
            TextButton(onClick = { ui.hubSheet = "" }) { Text(tr("common.collapse")) }
        }
    }
}

@Composable
private fun ChatRoomContext.DigestRow(row: SummonJson, jump: ((String) -> Unit)?) {
    val pending = SummonPendingPrompt.parse(row["pending"])
    val source = row["roomId"].string?.let { store.room(it) }
    val summarized = ui.hubSheet != "history" && row["category"].string == "relay" && row["privateItem"].bool != true
    var expanded by remember { mutableStateOf(false) }
    when {
        pending != null && source != null -> HubQuestionBubbleRow(store, source, pending, jump)
        row["idea"].obj != null -> HubIdeaBubbleRow(store, row["idea"], jump)
        else -> {
            if (summarized) {
                Text(row["title"].string ?: "Summon", fontWeight = FontWeight.SemiBold)
                Text(row["text"].string.orEmpty(), color = palette.textSecondary)
                TextButton(onClick = { expanded = !expanded }) { Text(if (expanded) tr("mobile.hub.hide_original") else tr("mobile.hub.view_original")) }
            }
            if (expanded || !summarized) {
                row["cards"].array.orEmpty().forEach { raw ->
                    val message = remember(raw) { SummonMessage.parse(raw) }
                    HubCardRow(store, roomID, message, raw["card"],
                        onReply = { ui.hubSheet = ""; store.setDraftReply(message.id, roomID) },
                        onJumpRoom = jump, inDigest = true)
                }
            }
        }
    }
}
