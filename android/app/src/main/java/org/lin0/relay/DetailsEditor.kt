package org.lin0.relay

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

@Composable
internal fun RoomEditor(store: SummonStore, room: SummonRoom, onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var name by remember(room) { mutableStateOf(room.name) }
    var members by remember(room) { mutableStateOf(room.members.toSet()) }
    var initiativePolicy by remember(room) { mutableStateOf(room.resolvedInitiativePolicy) }
    var roomPresentation by remember(room) { mutableStateOf(room.resolvedRoomPresentation) }
    var availableWorkspaces by remember(room) { mutableStateOf<List<SummonJson>>(emptyList()) }
    var attachedWorkspaceIds by remember(room) { mutableStateOf(room.attachedWorkspaces.map { it.id }.toSet()) }
    var workspacesLoaded by remember(room) { mutableStateOf(!room.isGroup) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(room.id, room.isGroup, store.protocolReady) {
        if (room.isGroup && store.protocolReady) {
            runCatching { store.list("/api/workspaces") }.onSuccess { availableWorkspaces = it }
            workspacesLoaded = true
        }
    }
    val selectableWorkspaces = remember(availableWorkspaces, attachedWorkspaceIds) {
        availableWorkspaces.filter { item ->
            val id = item["id"].string.orEmpty()
            id.isNotEmpty() && (item["write"].bool != false || id in attachedWorkspaceIds)
        }
    }
    SummonDetailsPage(tr("room.edit_session"), onBack) {
        SummonTextField(tr("common.name"), name, { name = it })
        WorkspaceChoices(room, workspacesLoaded, selectableWorkspaces, attachedWorkspaceIds) { id, enabled ->
            attachedWorkspaceIds = if (enabled) attachedWorkspaceIds + id else attachedWorkspaceIds - id
        }
        PolicyChoices(initiativePolicy, roomPresentation, { initiativePolicy = it }, { roomPresentation = it })
        Text(tr("room.tab.members"), style = MaterialTheme.typography.titleMedium)
        store.bots.filterNot { it.id == SUMMON_LEAD_ID && it.id in room.members }.forEach { bot ->
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Checkbox(checked = bot.id in members, onCheckedChange = { members = if (it) members + bot.id else members - bot.id })
                MemberAvatar(bot, 30.dp)
                Spacer(Modifier.width(10.dp))
                Text(bot.name)
            }
        }
        Button(enabled = !busy && store.protocolReady, onClick = {
            busy = true; error = null
            scope.launch {
                val orderedAttached = if (room.isGroup && workspacesLoaded) {
                    selectableWorkspaces.mapNotNull { it["id"].string }.filter { it in attachedWorkspaceIds }
                } else null
                try {
                    store.updateRoom(room, name, members.sorted(), initiativePolicy, roomPresentation, orderedAttached)
                    onBack()
                }
                catch (failure: Exception) { error = failure.localizedMessage }
                finally { busy = false }
            }
        }) { Text(tr("common.save")) }
        error?.let { SummonError(it) }
    }
}

@Composable
private fun WorkspaceChoices(
    room: SummonRoom, workspacesLoaded: Boolean, selectableWorkspaces: List<SummonJson>,
    attachedWorkspaceIds: Set<String>, onToggle: (String, Boolean) -> Unit,
) {
    val palette = LocalSummonPalette.current
    room.roomWorkspace?.let { rw ->
        Text(tr("mobile.details.default_ws_auto"), style = MaterialTheme.typography.titleMedium)
        Text(rw.path, style = MaterialTheme.typography.bodySmall, color = palette.textSecondary)
        Text(tr("mobile.details.default_ws_desc"), style = MaterialTheme.typography.labelSmall, color = palette.textTertiary)
    }
    if (room.isGroup) {
        Text(tr("mobile.details.attached_ws_multi"), style = MaterialTheme.typography.titleMedium)
        if (!workspacesLoaded) {
            Text(tr("mobile.details.loading_workspaces"), style = MaterialTheme.typography.bodySmall, color = palette.textSecondary)
        } else if (selectableWorkspaces.isEmpty()) {
            Text(tr("mobile.details.no_host_workspaces"), style = MaterialTheme.typography.bodySmall, color = palette.textSecondary)
        } else {
            selectableWorkspaces.forEach { ws ->
                val wsId = ws["id"].string.orEmpty()
                val wsName = ws["name"].string?.takeIf { it.isNotBlank() } ?: wsId
                val wsPath = ws["path"].string.orEmpty()
                val checked = wsId in attachedWorkspaceIds
                Row(
                    Modifier.fillMaxWidth().clickable {
                        onToggle(wsId, !checked)
                    },
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Checkbox(checked = checked, onCheckedChange = {
                        onToggle(wsId, it)
                    })
                    Column(Modifier.weight(1f)) {
                        Text(wsName, style = MaterialTheme.typography.bodyMedium)
                        if (wsPath.isNotEmpty()) {
                            Text(wsPath, style = MaterialTheme.typography.labelSmall, color = palette.textSecondary)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PolicyChoices(
    initiativePolicy: String, roomPresentation: String,
    selectInitiative: (String) -> Unit, selectPresentation: (String) -> Unit,
) {
    Text(tr("mobile.details.initiative_section"), style = MaterialTheme.typography.titleMedium)
    val policyOptions = listOf(
        "important_only" to tr("mobile.details.initiative_important"),
        "ambient" to tr("mobile.details.initiative_ambient"),
        "off" to tr("mobile.details.initiative_off"),
    )
    policyOptions.forEach { (value, label) ->
        Row(
            Modifier.fillMaxWidth().clickable { selectInitiative(value) },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            RadioButton(selected = initiativePolicy == value, onClick = { selectInitiative(value) })
            Text(label)
        }
    }
    Text(tr("mobile.details.presentation_section"), style = MaterialTheme.typography.titleMedium)
    val presentationOptions = listOf(
        "work" to tr("mobile.details.presentation_work"),
        "companion" to tr("mobile.details.presentation_companion"),
    )
    presentationOptions.forEach { (value, label) ->
        Row(
            Modifier.fillMaxWidth().clickable { selectPresentation(value) },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            RadioButton(selected = roomPresentation == value, onClick = { selectPresentation(value) })
            Text(label)
        }
    }
}
