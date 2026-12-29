package org.lin0.relay

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

@Composable
internal fun RoomDetailsContext.FocusLifecycleCard(room: SummonRoom, canEdit: Boolean) {
    with(form) {
        val suggested = room.attention?.promoteSuggested == true
        Surface(
            shape = RoundedCornerShape(18.dp),
            color = palette.surfaceElevated,
            border = BorderStroke(0.7.dp, if (suggested) palette.ok.copy(alpha = 0.55f) else palette.bubbleStroke),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    if (suggested) tr("mobile.details.focus_suggested_title") else tr("mobile.details.focus_current_title"),
                    style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.Medium),
                )
                Text(
                    tr("mobile.details.focus_promote_desc"),
                    style = MaterialTheme.typography.labelSmall,
                    color = palette.textSecondary,
                )
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        enabled = canEdit && !leaving,
                        onClick = {
                            leaving = true
                            scope.launch {
                                try {
                                    store.promoteRoom(room)
                                    error = null
                                } catch (failure: Exception) {
                                    error = failure.localizedMessage
                                } finally {
                                    leaving = false
                                }
                            }
                        },
                        modifier = Modifier.weight(1f),
                    ) { Text(tr("room.promote"), maxLines = 1) }
                    if (!room.isShelved) {
                        TextButton(
                            enabled = canEdit && !leaving,
                            onClick = {
                                leaving = true
                                scope.launch {
                                    try {
                                        store.shelveRoom(room)
                                        onBack()
                                    } catch (failure: Exception) {
                                        error = failure.localizedMessage
                                    } finally {
                                        leaving = false
                                    }
                                }
                            },
                        ) { Text(tr("mobile.details.accept_shelve_short")) }
                    }
                }
                if (suggested) {
                    TextButton(
                        enabled = store.protocolReady && !leaving,
                        onClick = { scope.launch { runCatching { store.dismissPromoteSuggestion(room) } } },
                    ) { Text(tr("mobile.details.keep_focus_no_remind"), style = MaterialTheme.typography.labelSmall, color = palette.textSecondary) }
                }
            }
        }
    }
}

@Composable
internal fun RoomDetailsContext.ShelfPolicyCard(room: SummonRoom, canEdit: Boolean) {
    with(form) {
        val current = room.resolvedShelfPolicy
        val options = listOf(
            "auto" to tr("mobile.details.shelf_auto"),
            "pinned" to tr("room.pin_always"),
            "quiet_background" to tr("mobile.details.shelf_quiet"),
        )
        val hint = when (current) {
            "pinned" -> tr("mobile.details.shelf_pinned_desc")
            "quiet_background" -> tr("mobile.details.shelf_quiet_desc")
            else -> tr("mobile.details.shelf_auto_desc")
        }
        Surface(
            shape = RoundedCornerShape(18.dp),
            color = palette.surfaceElevated,
            border = BorderStroke(0.7.dp, palette.bubbleStroke),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(tr("mobile.details.shelf_policy_title"), style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    options.forEach { (value, label) ->
                        val active = current == value
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = if (active) MaterialTheme.colorScheme.onSurface else palette.surface,
                            border = BorderStroke(0.6.dp, palette.hairline),
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(12.dp))
                                .clickable(enabled = canEdit && !leaving && !active) {
                                    leaving = true
                                    scope.launch {
                                        try {
                                            store.setRoomShelfPolicy(room, value)
                                            error = null
                                        } catch (failure: Exception) {
                                            error = failure.localizedMessage
                                        } finally {
                                            leaving = false
                                        }
                                    }
                                },
                        ) {
                            Text(
                                label,
                                style = MaterialTheme.typography.labelSmall.copy(fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal),
                                color = if (active) palette.background else MaterialTheme.colorScheme.onSurface,
                                textAlign = TextAlign.Center,
                                modifier = Modifier.padding(vertical = 8.dp, horizontal = 4.dp),
                            )
                        }
                    }
                }
                Text(hint, style = MaterialTheme.typography.labelSmall, color = palette.textSecondary)
            }
        }
    }
}

@Composable
internal fun RoomDetailsContext.HubSettings() {
    with(form) {
        LaunchedEffect(roomID) {
            runCatching { store.loadSummonDetail() }
        }
        val reminders = store.summonDetail["upcoming_reminders"].array.orEmpty()
        val prefs = store.summonDetail["surface_preferences"].array.orEmpty().mapNotNull { it.string }
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 6.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text(tr("mobile.details.pending_reminders_count", "count" to reminders.size), style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold), color = palette.textSecondary)
                TextButton(onClick = { section = ResourceSection.Wakeups }) { Text(tr("mobile.details.manage")) }
            }
            if (reminders.isEmpty()) {
                Surface(shape = RoundedCornerShape(14.dp), color = palette.surface, border = BorderStroke(0.6.dp, palette.hairline), modifier = Modifier.fillMaxWidth()) {
                    Text(tr("mobile.details.no_reminders_hint"), style = MaterialTheme.typography.bodySmall, color = palette.textTertiary, modifier = Modifier.padding(12.dp))
                }
            } else {
                reminders.forEach { item ->
                    Surface(shape = RoundedCornerShape(14.dp), color = palette.surface, border = BorderStroke(0.6.dp, palette.hairline), modifier = Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(item["note"].string?.takeIf { it.isNotBlank() } ?: tr("mobile.work.scheduled_reminder_plain"), style = MaterialTheme.typography.bodyMedium)
                            Text(formatSummonTime(item["at"].string), style = MaterialTheme.typography.labelSmall, color = palette.textSecondary)
                        }
                    }
                }
            }
        }

        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(tr("mobile.details.learned_surface_prefs"), style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold), color = palette.textSecondary, modifier = Modifier.padding(horizontal = 6.dp))
            if (prefs.isEmpty()) {
                Surface(shape = RoundedCornerShape(14.dp), color = palette.surface, border = BorderStroke(0.6.dp, palette.hairline), modifier = Modifier.fillMaxWidth()) {
                    Text(tr("mobile.details.no_surface_prefs_hint"), style = MaterialTheme.typography.bodySmall, color = palette.textTertiary, modifier = Modifier.padding(12.dp))
                }
            } else {
                prefs.forEach { rule ->
                    Surface(shape = RoundedCornerShape(14.dp), color = palette.surface, border = BorderStroke(0.6.dp, palette.hairline), modifier = Modifier.fillMaxWidth()) {
                        Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(rule, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
                            IconButton(onClick = { scope.launch { runCatching { store.removeSurfacePreference(rule) } } }, modifier = Modifier.size(28.dp)) {
                                Icon(Icons.Filled.Close, tr("protect.preference.delete.trigger"), tint = palette.textSecondary, modifier = Modifier.size(16.dp))
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
internal fun RoomDetailsContext.RoomActions(room: SummonRoom, canEdit: Boolean) {
    with(form) {
        error?.let { SummonError(it) }

        if (room.isShelved) {
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = palette.surfaceElevated,
                border = BorderStroke(0.7.dp, palette.bubbleStroke),
                modifier = Modifier.fillMaxWidth().padding(top = 4.dp).clip(RoundedCornerShape(16.dp))
                    .clickable(enabled = canEdit && !leaving) {
                        leaving = true
                        scope.launch {
                            try {
                                store.unshelveRoom(room)
                                error = null
                            } catch (failure: Exception) {
                                error = failure.localizedMessage
                            } finally {
                                leaving = false
                            }
                        }
                    },
            ) {
                Box(Modifier.fillMaxWidth().padding(vertical = 14.dp), contentAlignment = Alignment.Center) {
                    Text(if (room.isFocus) tr("room.unshelve_focus") else tr("room.unshelve"), style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium))
                }
            }
        }

        if (room.archivable && room.isArchived) {
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = palette.surfaceElevated,
                border = BorderStroke(0.7.dp, palette.bubbleStroke),
                modifier = Modifier.fillMaxWidth().padding(top = 4.dp).clip(RoundedCornerShape(16.dp))
                    .clickable(enabled = canEdit && !leaving) {
                        leaving = true
                        scope.launch {
                            try {
                                store.restoreRoom(room)
                                onBack()
                            } catch (failure: Exception) {
                                error = failure.localizedMessage
                            } finally {
                                leaving = false
                            }
                        }
                    },
            ) {
                Box(Modifier.fillMaxWidth().padding(vertical = 14.dp), contentAlignment = Alignment.Center) {
                    Text(tr("room.restore"), style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium))
                }
            }
        }

        if (room.isGroup && "user" in room.members) {
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = Color(0x18E53935),
                modifier = Modifier.fillMaxWidth().padding(top = 4.dp).clip(RoundedCornerShape(16.dp))
                    .clickable(enabled = canEdit && !leaving) { deletingGroup = false; leave = room },
            ) {
                Box(Modifier.fillMaxWidth().padding(vertical = 14.dp), contentAlignment = Alignment.Center) {
                    Text(tr("mobile.protect.room_leave.trigger"), color = Color(0xFFE53935), style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium))
                }
            }
        }
        if (room.deletable) {
            TextButton(enabled = canEdit && !leaving, onClick = { deletingGroup = true; leave = room }) {
                Text(tr("protect.room.delete.trigger"), color = Color(0xFFE53935))
            }
        }
        Spacer(Modifier.height(16.dp))
    }
}

@Composable
internal fun RoomDetailsContext.ConfirmationDialogs() {
    with(form) {
        ref?.let { SummonReferenceDialog(store, it) { ref = null } }
        leave?.let { target ->
            val action = if (deletingGroup) tr("protect.room.delete.confirm") else tr("mobile.protect.room_leave.confirm")
            androidx.compose.material3.AlertDialog(onDismissRequest = { if (!leaving) leave = null }, title = { Text(if (deletingGroup) tr("protect.room.delete.title_named", "name" to target.name) else tr("mobile.protect.room_leave.title")) },
                text = { Text(if (deletingGroup) tr("mobile.protect.room_delete.named", "name" to target.name) else target.name) },
                confirmButton = { TextButton(enabled = !leaving, onClick = {
                    leaving = true
                    scope.launch {
                        try {
                            if (deletingGroup) store.deleteGroup(target) else store.leaveRoom(target)
                            leave = null
                            onBack()
                        }
                        catch (failure: Exception) { leave = null; error = failure.localizedMessage }
                        finally { leaving = false }
                    }
                }) { Text(action) } },
                dismissButton = { TextButton(enabled = !leaving, onClick = { leave = null }) { Text(tr(if (deletingGroup) "protect.room.delete.cancel" else "mobile.protect.room_leave.cancel")) } })
        }
    }
}
