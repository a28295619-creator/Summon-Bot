package org.lin0.relay

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

@Composable
internal fun RoomDetailsContext.ObservePlaybook(room: SummonRoom?, playbookRevision: Int) {
    LaunchedEffect(roomID, store.protocolReady, room?.isProjectPlaybookRoom) {
        if (!store.protocolReady || room?.isProjectPlaybookRoom != true) return@LaunchedEffect
        loadPlaybook(silent = true, preserveDirty = false)
    }
    LaunchedEffect(playbookRevision) {
        if (playbookRevision == 0 || !store.protocolReady || room?.isProjectPlaybookRoom != true) return@LaunchedEffect
        loadPlaybook(silent = true, preserveDirty = true)
    }
}

@Composable
internal fun RoomDetailsContext.ProjectPlaybook(room: SummonRoom) {
    with(form) {
        Surface(
            shape = RoundedCornerShape(22.dp),
            color = palette.surfaceElevated,
            border = BorderStroke(0.7.dp, palette.bubbleStroke),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column {
                Row(
                    Modifier.fillMaxWidth().clickable {
                        playbookExpanded = !playbookExpanded
                        if (playbookExpanded && !playbookLoaded && store.protocolReady) {
                            scope.launch { loadPlaybook(silent = true, preserveDirty = true) }
                        }
                    }.padding(horizontal = 16.dp, vertical = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(tr("mobile.playbook.title"), style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold), modifier = Modifier.weight(1f))
                    Text(
                        if (playbookLoaded) (if (playbookEntryCount > 0) tr("mobile.playbook.entry_count", "count" to playbookEntryCount) else tr("mobile.playbook.unrecorded")) else tr("common.loading"),
                        style = MaterialTheme.typography.labelSmall,
                        color = palette.textSecondary,
                    )
                    Icon(
                        if (playbookExpanded) Icons.Filled.ExpandLess else Icons.Filled.ExpandMore,
                        contentDescription = if (playbookExpanded) tr("common.collapse") else tr("common.expand"),
                        tint = palette.textTertiary,
                        modifier = Modifier.size(18.dp),
                    )
                }
                if (playbookExpanded) {
                    HorizontalDivider(Modifier.padding(horizontal = 14.dp), thickness = 0.6.dp, color = palette.hairline)
                    Column(Modifier.padding(horizontal = 14.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text(
                            if (room.isArchived) tr("mobile.playbook.desc_archived")
                            else tr("mobile.playbook.desc_active"),
                            style = MaterialTheme.typography.bodySmall,
                            color = palette.textSecondary,
                        )
                        OutlinedTextField(
                            value = playbookText,
                            onValueChange = { playbookText = it },
                            enabled = !room.isArchived && playbookLoaded && !playbookSaving,
                            minLines = 6,
                            maxLines = 14,
                            placeholder = {
                                Text(tr("mobile.playbook.placeholder"))
                            },
                            modifier = Modifier.fillMaxWidth(),
                        )
                        if (!room.isArchived) PlaybookSaveBar()
                        playbookNotice?.let {
                            Text(it, style = MaterialTheme.typography.bodySmall, color = palette.ok)
                        }
                        playbookError?.let { SummonError(it) }
                    }
                }
            }
        }
    }
}

@Composable
private fun RoomDetailsContext.PlaybookSaveBar() {
    with(form) {
        Row(
            Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    if (!playbookLoaded) tr("common.loading")
                    else if (!playbookUpdatedAt.isNullOrBlank()) tr("mobile.playbook.last_updated", "time" to (formatSummonTime(playbookUpdatedAt)))
                    else tr("mobile.playbook.empty_footer"),
                    style = MaterialTheme.typography.labelSmall,
                    color = palette.textSecondary,
                )
                Text(
                    tr("mobile.playbook.char_limit", "count" to playbookText.length, "max" to 8000),
                    style = MaterialTheme.typography.labelSmall,
                    color = if (playbookText.length > 8000) palette.warn else palette.textTertiary,
                )
            }
            Button(
                enabled = store.protocolReady && playbookLoaded && !playbookSaving,
                onClick = {
                    if (playbookSaving || !playbookLoaded) return@Button
                    playbookSaving = true
                    playbookError = null
                    playbookNotice = null
                    val payloadText = playbookText
                    val expected = playbookMtimeMs
                    scope.launch {
                        try {
                            val fields = mutableListOf<Pair<String, SummonJson>>(
                                "content" to SummonJson.Str(payloadText),
                            )
                            expected?.let { fields.add("expected_mtime_ms" to SummonJson.Num(it)) }
                            val saved = store.request(playbookPath, "PUT", SummonJson.obj(*fields.toTypedArray()))
                            applyPlaybookResponse(saved, preserveDirty = false)
                            playbookNotice = if (playbookText.isBlank()) tr("mobile.playbook.cleared_notice") else tr("mobile.playbook.saved_notice")
                        } catch (cancelled: CancellationException) {
                            throw cancelled
                        } catch (failure: Exception) {
                            playbookError = failure.localizedMessage
                            if (failure is SummonApiException && failure.status == 409) {
                                loadPlaybook(silent = true, preserveDirty = false)
                            }
                        } finally {
                            playbookSaving = false
                        }
                    }
                },
            ) { Text(if (playbookSaving) tr("common.saving") else tr("mobile.playbook.save")) }
        }
    }
}
