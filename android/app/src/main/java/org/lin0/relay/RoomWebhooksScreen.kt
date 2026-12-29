package org.lin0.relay

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.ClipboardManager
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

private class RoomWebhookDraft(hook: SummonRoomWebhook?, defaultBotId: String) {
    var name by mutableStateOf(hook?.name.orEmpty())
    var mode by mutableStateOf(hook?.mode ?: "notify")
    var targetBotId by mutableStateOf(hook?.targetBotId ?: defaultBotId)
    var instructions by mutableStateOf(hook?.instructions.orEmpty())
    var pushApns by mutableStateOf(hook?.pushApns ?: true)
    val eventBotId: String? get() = targetBotId.takeIf { mode == "event" }
}

@Composable
private fun RoomWebhookDialog(
    hook: SummonRoomWebhook?,
    defaultBotId: String,
    roomBots: List<SummonBot>,
    busy: Boolean,
    onCancel: () -> Unit,
    onSubmit: (RoomWebhookDraft) -> Unit,
) {
    val draft = remember(hook?.id) { RoomWebhookDraft(hook, defaultBotId) }
    AlertDialog(
        onDismissRequest = { if (!busy) onCancel() },
        title = { Text(if (hook == null) tr("mobile.webhooks.new_title") else tr("mobile.webhooks.edit_title")) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                SummonTextField(tr("common.name"), draft.name, { draft.name = it })
                Row(verticalAlignment = Alignment.CenterVertically) {
                    RadioButton(selected = draft.mode == "notify", onClick = { draft.mode = "notify" })
                    Text(tr("android.webhooks.notify"), modifier = Modifier.clickable { draft.mode = "notify" })
                    Spacer(Modifier.width(8.dp))
                    RadioButton(selected = draft.mode == "event", onClick = { draft.mode = "event" })
                    Text(tr("android.webhooks.event"), modifier = Modifier.clickable { draft.mode = "event" })
                }
                if (draft.mode == "notify") {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = draft.pushApns, onCheckedChange = { draft.pushApns = it })
                        Text(tr("mobile.webhooks.push_toggle"))
                    }
                } else {
                    if (roomBots.isNotEmpty()) {
                        SummonChoice(
                            tr("mobile.webhooks.target_bot_label"),
                            draft.targetBotId,
                            roomBots.map { it.id to it.name },
                        ) { draft.targetBotId = it }
                    }
                    SummonTextField(tr("mobile.webhooks.instructions_placeholder"), draft.instructions, { draft.instructions = it }, multiline = true)
                }
            }
        },
        confirmButton = {
            TextButton(
                enabled = !busy && draft.name.isNotBlank() && (draft.mode == "notify" || draft.targetBotId.isNotBlank()),
                onClick = { onSubmit(draft) },
            ) { Text(if (hook == null) tr("common.create") else tr("common.save")) }
        },
        dismissButton = {
            TextButton(enabled = !busy, onClick = onCancel) { Text(tr("common.cancel")) }
        },
    )
}

private class WebhookForm {
    var webhooks by mutableStateOf<List<SummonRoomWebhook>>(emptyList())
    var loading by mutableStateOf(true)
    var busy by mutableStateOf(false)
    var error by mutableStateOf<String?>(null)
    var notice by mutableStateOf<String?>(null)
    var showCreate by mutableStateOf(false)
    var editingHook by mutableStateOf<SummonRoomWebhook?>(null)
    var logsHook by mutableStateOf<SummonRoomWebhook?>(null)
    var logs by mutableStateOf<List<SummonWebhookLog>>(emptyList())
    var logsLoading by mutableStateOf(false)
    var createdSecret by mutableStateOf<SummonWebhookSecret?>(null)
}

private class RoomHooks(
    val store: SummonStore,
    val roomID: String,
    val room: SummonRoom?,
    val roomBots: List<SummonBot>,
    val scope: CoroutineScope,
    val palette: SummonPalette,
    val clipboard: ClipboardManager,
    val form: WebhookForm,
) {
    suspend fun reload() {
        with(form) {
            loading = true
            try {
                webhooks = store.listRoomWebhooks(roomID)
                error = null
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                error = failure.localizedMessage
            } finally {
                loading = false
            }
        }
    }
}

@Composable
internal fun RoomWebhooksScreen(store: SummonStore, roomID: String, onBack: () -> Unit) {
    val palette = LocalSummonPalette.current
    val scope = rememberCoroutineScope()
    val clipboard = LocalClipboardManager.current
    val room = store.room(roomID)
    val roomBots = room?.members?.mapNotNull { store.bot(it) }.orEmpty()
    val form = remember(roomID) { WebhookForm() }
    with(RoomHooks(store, roomID, room, roomBots, scope, palette, clipboard, form)) {
        LaunchedEffect(roomID, store.protocolReady) {
            if (store.protocolReady) reload()
        }
        with(form) {
            SummonDetailsPage(tr("mobile.webhooks.title"), onBack) {
                Text(
                    tr("mobile.webhooks.intro"),
                    style = MaterialTheme.typography.bodySmall,
                    color = palette.textSecondary,
                )
                Button(enabled = store.protocolReady && !busy, onClick = { showCreate = true }) {
                    Text(tr("mobile.webhooks.new_button"))
                }
                error?.let { SummonError(it) }
                notice?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = palette.textSecondary) }
                if (loading && webhooks.isEmpty()) {
                    CircularProgressIndicator()
                } else if (webhooks.isEmpty()) {
                    Text(tr("mobile.webhooks.empty"), style = MaterialTheme.typography.bodyMedium, color = palette.textSecondary)
                } else {
                    webhooks.forEach { hook -> WebhookRow(hook) }
                }
            }
        }
        CreateWebhook()
        EditWebhook()
        WebhookLogs()
        CreatedToken()
    }
}

@Composable
private fun RoomHooks.WebhookRow(hook: SummonRoomWebhook) {
    with(form) {
        val ingestUrl = hook.preferredUrl(store.settings.baseURL)
        Surface(
            shape = RoundedCornerShape(16.dp),
            color = palette.surfaceElevated,
            border = BorderStroke(0.7.dp, palette.bubbleStroke),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(hook.name, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                        val modeText = if (hook.mode == "event") {
                            tr("mobile.webhooks.mode_event_bot", "bot" to (hook.targetBotId?.let { store.name(it) } ?: tr("mobile.webhooks.default_bot")))
                        } else {
                            tr("mobile.webhooks.mode_notify") + if (hook.pushApns) " · " + tr("mobile.webhooks.push_tag") else ""
                        }
                        Text(tr("mobile.webhooks.status_triggers", "status" to modeText, "count" to hook.receiveCount), style = MaterialTheme.typography.labelSmall, color = palette.textSecondary)
                    }
                    Switch(
                        checked = hook.enabled,
                        enabled = !busy,
                        onCheckedChange = { enabled ->
                            busy = true
                            scope.launch {
                                try {
                                    store.updateRoomWebhook(roomID, hook.id, enabled)
                                    reload()
                                } catch (failure: Exception) {
                                    error = failure.localizedMessage
                                } finally {
                                    busy = false
                                }
                            }
                        },
                    )
                }
                Text(ingestUrl, style = MaterialTheme.typography.labelSmall, color = palette.textSecondary, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (!hook.instructions.isNullOrBlank()) {
                    Text(hook.instructions, style = MaterialTheme.typography.bodySmall, color = palette.textSecondary, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
                WebhookActions(hook, ingestUrl)
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TextButton(enabled = !busy, onClick = { editingHook = hook }) { Text(tr("common.edit")) }
                    TextButton(enabled = !busy, onClick = {
                        busy = true
                        scope.launch {
                            try {
                                val rotated = store.editRoomWebhook(roomID, hook.id, rotate = true)
                                if (!rotated.token.isNullOrBlank()) createdSecret = rotated
                                reload()
                            } catch (failure: Exception) {
                                error = failure.localizedMessage
                            } finally {
                                busy = false
                            }
                        }
                    }) { Text(tr("protect.webhook.rotate.trigger")) }
                }
            }
        }
    }
}

@Composable
private fun RoomHooks.WebhookActions(hook: SummonRoomWebhook, ingestUrl: String) {
    with(form) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                TextButton(onClick = {
                    clipboard.setText(AnnotatedString(ingestUrl))
                    notice = tr("mobile.webhooks.copied_url")
                }) {
                    Icon(Icons.Filled.ContentCopy, null, modifier = Modifier.size(15.dp))
                    Spacer(Modifier.width(4.dp))
                    Text(if (!hook.hubUrl.isNullOrBlank()) tr("mobile.webhooks.copy_short_url") else tr("mobile.webhooks.copy_url"))
                }
                TextButton(enabled = !busy, onClick = {
                    busy = true
                    scope.launch {
                        try {
                            val res = store.testRoomWebhook(roomID, hook.id)
                            notice = if (res["mode"].string == "event") tr("mobile.webhooks.test_event_sent") else tr("mobile.webhooks.test_notify_sent")
                            reload()
                        } catch (failure: Exception) {
                            error = failure.localizedMessage
                        } finally {
                            busy = false
                        }
                    }
                }) { Text(tr("mobile.webhooks.test")) }
                TextButton(onClick = {
                    logsHook = hook
                    logs = emptyList()
                    logsLoading = true
                    scope.launch {
                        try {
                            logs = store.listRoomWebhookLogs(roomID, hook.id)
                        } catch (failure: Exception) {
                            error = failure.localizedMessage
                        } finally {
                            logsLoading = false
                        }
                    }
                }) { Text(tr("mobile.webhooks.logs")) }
            }
            IconButton(
                enabled = !busy,
                onClick = {
                    busy = true
                    scope.launch {
                        try {
                            store.deleteRoomWebhook(roomID, hook.id)
                            reload()
                        } catch (failure: Exception) {
                            error = failure.localizedMessage
                        } finally {
                            busy = false
                        }
                    }
                },
            ) {
                Icon(Icons.Filled.Delete, tr("protect.webhook.delete.trigger"), tint = palette.warn)
            }
        }
    }
}

@Composable
private fun RoomHooks.CreateWebhook() {
    with(form) {
        if (showCreate) {
            RoomWebhookDialog(
                hook = null,
                defaultBotId = room?.leadBotId ?: roomBots.firstOrNull()?.id.orEmpty(),
                roomBots = roomBots,
                busy = busy,
                onCancel = { showCreate = false },
            ) { draft ->
                busy = true
                scope.launch {
                    try {
                        val secret = store.createRoomWebhook(
                            roomId = roomID,
                            name = draft.name,
                            mode = draft.mode,
                            targetBotId = draft.eventBotId,
                            instructions = if (draft.mode == "event") draft.instructions else null,
                            pushApns = draft.pushApns,
                        )
                        showCreate = false
                        if (!secret.token.isNullOrBlank()) createdSecret = secret
                        reload()
                    } catch (failure: Exception) {
                        error = failure.localizedMessage
                    } finally {
                        busy = false
                    }
                }
            }
        }
    }
}

@Composable
private fun RoomHooks.EditWebhook() {
    with(form) {
        editingHook?.let { hook ->
            RoomWebhookDialog(
                hook = hook,
                defaultBotId = room?.leadBotId ?: roomBots.firstOrNull()?.id.orEmpty(),
                roomBots = roomBots,
                busy = busy,
                onCancel = { editingHook = null },
            ) { draft ->
                busy = true
                scope.launch {
                    try {
                        store.editRoomWebhook(
                            roomId = roomID,
                            webhookId = hook.id,
                            name = draft.name,
                            mode = draft.mode,
                            targetBotId = draft.eventBotId,
                            includeBotId = true,
                            instructions = draft.instructions,
                            pushApns = draft.pushApns,
                        )
                        editingHook = null
                        notice = tr("mobile.webhooks.saved_notice")
                        reload()
                    } catch (failure: Exception) {
                        error = failure.localizedMessage
                    } finally {
                        busy = false
                    }
                }
            }
        }
    }
}

@Composable
private fun RoomHooks.WebhookLogs() {
    with(form) {
        logsHook?.let { hook ->
            AlertDialog(
                onDismissRequest = { logsHook = null },
                title = { Text(tr("mobile.webhooks.logs_title", "name" to hook.name)) },
                text = {
                    Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (logsLoading && logs.isEmpty()) {
                            CircularProgressIndicator()
                        } else if (logs.isEmpty()) {
                            Text(tr("mobile.webhooks.no_logs"), style = MaterialTheme.typography.bodySmall, color = palette.textSecondary)
                        } else {
                            logs.forEach { log ->
                                val sourceText = when (log.source) {
                                    "hub" -> tr("mobile.webhooks.route_hub")
                                    "hub_replay" -> tr("mobile.webhooks.route_replay")
                                    "test" -> tr("mobile.webhooks.test")
                                    else -> tr("mobile.webhooks.route_local")
                                }
                                val statusText = when (log.status) {
                                    "ok" -> tr("mobile.webhooks.log_ok")
                                    "deduplicated" -> tr("mobile.webhooks.log_dedup")
                                    else -> tr("mobile.webhooks.log_failed", "code" to (log.errorCode ?: log.httpStatus ?: 0))
                                }
                                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text("$sourceText · $statusText", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
                                    if (!log.at.isNullOrBlank()) {
                                        Text(log.at, style = MaterialTheme.typography.labelSmall, color = palette.textSecondary)
                                    }
                                    if (!log.queuedAt.isNullOrBlank()) {
                                        Text(tr("mobile.webhooks.queued_at", "time" to log.queuedAt), style = MaterialTheme.typography.labelSmall, color = palette.textSecondary)
                                    }
                                    if (!log.errorMessage.isNullOrBlank()) {
                                        Text(log.errorMessage, style = MaterialTheme.typography.labelSmall, color = palette.warn)
                                    }
                                    if (!log.preview.isNullOrBlank()) {
                                        Text(log.preview, style = MaterialTheme.typography.labelSmall, color = palette.textSecondary, maxLines = 3, overflow = TextOverflow.Ellipsis)
                                    }
                                    HorizontalDivider(modifier = Modifier.padding(top = 4.dp))
                                }
                            }
                        }
                    }
                },
                confirmButton = {
                    TextButton(onClick = { logsHook = null }) { Text(tr("common.close")) }
                },
            )
        }
    }
}

@Composable
private fun RoomHooks.CreatedToken() {
    with(form) {
        createdSecret?.let { secret ->
            val ingestUrl = secret.hubUrl ?: secret.webhook.preferredUrl(store.settings.baseURL)
            val token = secret.token.orEmpty()
            AlertDialog(
                onDismissRequest = { createdSecret = null },
                title = { Text(tr(secret.titleKey)) },
                text = {
                    Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(tr("mobile.webhooks.token_once_warning"), style = MaterialTheme.typography.bodySmall, color = palette.warn)
                        Text(tr("mobile.webhooks.short_url_line", "url" to ingestUrl), style = MaterialTheme.typography.bodySmall)
                        Text("X-Webhook-Token：$token", style = MaterialTheme.typography.bodySmall)
                        if (!secret.curlExample.isNullOrBlank()) {
                            Text(secret.curlExample, style = MaterialTheme.typography.labelSmall, color = palette.textSecondary)
                        }
                    }
                },
                confirmButton = {
                    TextButton(onClick = {
                        clipboard.setText(AnnotatedString(token))
                        notice = tr("mobile.webhooks.copied_token")
                        createdSecret = null
                    }) { Text(tr("mobile.webhooks.copy_token_close")) }
                },
                dismissButton = {
                    TextButton(onClick = {
                        clipboard.setText(AnnotatedString(ingestUrl))
                        notice = tr("mobile.webhooks.copied_short_url")
                    }) { Text(tr("mobile.webhooks.copy_short_url")) }
                },
            )
        }
    }
}
