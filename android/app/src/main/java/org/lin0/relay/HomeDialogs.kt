package org.lin0.relay

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SheetState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun HomeContext.HomeOverlays(
    homeSheetState: SheetState,
    updater: SummonAppUpdater,
    hiddenEntries: List<HomeEntry>,
) {
    ArchiveDialog()
    ConversationActions()
    ArchiveConfirmation()
    FolderDialogs()
    SettingsSheet(homeSheetState, updater)
    HiddenConversations(hiddenEntries)
    if (ui.showDisplay) DisplaySettingsSheet { ui.showDisplay = false }
}

@Composable
private fun HomeContext.ArchiveDialog() {
    if (ui.showArchived) {
        var search by remember { mutableStateOf("") }
        val combined = remember(store.shelvedRooms, store.archivedRooms) {
            (store.shelvedRooms + store.archivedRooms)
                .filter { it.isGroup }
                .sortedByDescending { it.lastMessage?.createdAt ?: it.updatedAt ?: it.shelvedAt ?: it.archivedAt ?: it.createdAt.orEmpty() }
        }
        val query = search.trim()
        val filtered = if (query.isEmpty()) combined else combined.filter { it.name.contains(query, ignoreCase = true) }
        AlertDialog(
            onDismissRequest = { ui.showArchived = false },
            title = { Text(tr("room.assistant")) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = search,
                        onValueChange = { search = it },
                        placeholder = { Text(tr("mobile.home.shelf_search_placeholder")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    if (filtered.isEmpty()) {
                        Text(tr("mobile.home.shelf_no_match"), style = MaterialTheme.typography.bodySmall, color = palette.textSecondary)
                    }
                    filtered.forEach { targetRoom ->
                        val tag = when {
                            targetRoom.isArchived -> tr("common.disabled")
                            targetRoom.isFocus -> tr("room.focus_badge")
                            targetRoom.resolvedShelfPolicy == "quiet_background" -> tr("room.quiet_badge")
                            else -> tr("mobile.home.shelved_badge")
                        }
                        Row(
                            Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(12.dp))
                                .clickable {
                                    ui.showArchived = false
                                    onOpenRoom(targetRoom.id)
                                }
                                .padding(horizontal = 6.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            RoomAvatar(targetRoom, store.bots, 36.dp, showOutline = false)
                            Column(Modifier.weight(1f)) {
                                Text(targetRoom.name, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(tr("mobile.home.tag_member_count", "tag" to tag, "count" to targetRoom.members.size), style = MaterialTheme.typography.labelSmall, color = palette.textSecondary)
                            }
                            TextButton(onClick = {
                                scope.launch {
                                    runCatching {
                                        if (targetRoom.isArchived) store.restoreRoom(targetRoom)
                                        else store.unshelveRoom(targetRoom)
                                    }
                                }
                            }) { Text(if (targetRoom.isArchived) tr("room.restore") else tr("mobile.home.pull_back")) }
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { ui.showArchived = false }) { Text(tr("common.close")) } },
        )
    }
}

@Composable
private fun HomeContext.ConversationActions() {
    ui.actionEntry?.let { entry ->
        val effectivePinned = entry.room.isPinnedByPolicy
        ConversationPreviewActionDialog(
            entry = entry,
            bots = store.bots,
            org = org,
            isPinnedOverride = effectivePinned,
            onDismiss = { ui.actionEntry = null },
            onTogglePin = {
                if (entry.isFocus || entry.isArchived) {
                    updateOrg(org.togglePin(entry.key))
                } else {
                    val nextPolicy = if (effectivePinned) "auto" else "pinned"
                    updateOrg(if (nextPolicy == "pinned") org.copy(pinnedKeys = (org.pinnedKeys - entry.key) + entry.key) else org.copy(pinnedKeys = org.pinnedKeys - entry.key))
                    scope.launch { runCatching { store.setRoomShelfPolicy(entry.room, nextPolicy) } }
                }
                ui.actionEntry = null
            },
            onMoveToFolder = { folderId ->
                updateOrg(org.move(entry.key, folderId))
                ui.actionEntry = null
            },
            onCreateFolderForEntry = {
                ui.newFolderTargetKey = entry.key
                ui.newFolderName = ""
                ui.actionEntry = null
                ui.showNewFolderDialog = true
            },
            onOpenDetails = {
                ui.actionEntry = null
                ui.detailsTarget = HomeDetailsTarget.Room(entry.roomId)
            },
            onPromote = if (entry.isFocus && !entry.isArchived) {
                {
                    val target = entry.room
                    ui.actionEntry = null
                    scope.launch { runCatching { store.promoteRoom(target) } }
                }
            } else null,
            onShelve = if (!entry.isHub && !entry.isArchived && !entry.isShelved && !effectivePinned) {
                {
                    val target = entry.room
                    ui.actionEntry = null
                    scope.launch { runCatching { store.shelveRoom(target) } }
                }
            } else null,
            onArchive = if (entry.room.archivable && !entry.room.isArchived) {
                {
                    ui.actionEntry = null
                    ui.archiveTargetRoom = entry.room
                }
            } else null,
            onHide = {
                updateOrg(org.setHidden(entry.key, true))
                ui.actionEntry = null
            },
        )
    }
}

@Composable
private fun HomeContext.ArchiveConfirmation() {
    ui.archiveTargetRoom?.let { targetRoom ->
        val activeTasks = targetRoom.tasks.count { it.status in setOf("active", "waiting") }
        AlertDialog(
            onDismissRequest = { ui.archiveTargetRoom = null },
            title = { Text(tr("protect.room.archive.title")) },
            text = {
                Text(
                    if (activeTasks > 0)
                        tr("mobile.protect.archive.active", "name" to targetRoom.name, "count" to activeTasks)
                    else
                        tr("mobile.protect.archive.inactive", "name" to targetRoom.name)
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    val roomToArchive = targetRoom
                    ui.archiveTargetRoom = null
                    scope.launch { runCatching { store.archiveRoom(roomToArchive) } }
                }) { Text(tr("protect.room.archive.confirm"), color = Color(0xFFE53935)) }
            },
            dismissButton = {
                TextButton(onClick = { ui.archiveTargetRoom = null }) { Text(tr("protect.room.archive.cancel")) }
            },
        )
    }
}

@Composable
private fun HomeContext.FolderDialogs() {
    ui.folderActionTarget?.let { folder ->
        AlertDialog(
            onDismissRequest = { ui.folderActionTarget = null },
            title = { Text(folder.name) },
            text = { Text(tr("mobile.protect.folder.manage")) },
            confirmButton = {
                TextButton(onClick = {
                    ui.renameFolderText = folder.name
                    ui.renamingFolder = folder
                    ui.folderActionTarget = null
                }) { Text(tr("mobile.home.rename")) }
            },
            dismissButton = {
                Row {
                    TextButton(onClick = {
                        updateOrg(org.deleteFolder(folder.id))
                        ui.folderActionTarget = null
                    }) { Text(tr("protect.folder.delete.confirm"), color = Color(0xFFE53935)) }
                    TextButton(onClick = { ui.folderActionTarget = null }) { Text(tr("protect.folder.delete.cancel")) }
                }
            },
        )
    }

    ui.renamingFolder?.let { folder ->
        AlertDialog(
            onDismissRequest = { ui.renamingFolder = null },
            title = { Text(tr("room.rename_folder")) },
            text = { OutlinedTextField(ui.renameFolderText, { ui.renameFolderText = it }, singleLine = true) },
            confirmButton = {
                TextButton(enabled = ui.renameFolderText.isNotBlank(), onClick = {
                    updateOrg(org.renameFolder(folder.id, ui.renameFolderText))
                    ui.renamingFolder = null
                }) { Text(tr("common.save")) }
            },
            dismissButton = { TextButton(onClick = { ui.renamingFolder = null }) { Text(tr("common.cancel")) } },
        )
    }

    if (ui.showNewFolderDialog) {
        AlertDialog(
            onDismissRequest = { ui.showNewFolderDialog = false; ui.newFolderTargetKey = null },
            title = { Text(tr("room.new_folder")) },
            text = {
                OutlinedTextField(ui.newFolderName, { ui.newFolderName = it }, placeholder = { Text(tr("mobile.home.folder_name_placeholder")) }, singleLine = true)
            },
            confirmButton = {
                TextButton(
                    enabled = ui.newFolderName.isNotBlank(),
                    onClick = {
                        val (nextOrg, created) = org.createFolder(ui.newFolderName)
                        val finalOrg = if (created != null && ui.newFolderTargetKey != null) nextOrg.move(ui.newFolderTargetKey!!, created.id) else nextOrg
                        updateOrg(finalOrg)
                        ui.showNewFolderDialog = false
                        ui.newFolderTargetKey = null
                        ui.newFolderName = ""
                    },
                ) { Text(tr("common.create")) }
            },
            dismissButton = {
                TextButton(onClick = { ui.showNewFolderDialog = false; ui.newFolderTargetKey = null }) { Text(tr("common.cancel")) }
            },
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
private fun HomeContext.dismissSheet(homeSheetState: SheetState) {
    scope.launch {
        try {
            homeSheetState.hide()
        } finally {
            ui.sheetSubPage = null
            ui.activeSheet = null
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun HomeContext.SettingsSheet(homeSheetState: SheetState, updater: SummonAppUpdater) {
    ui.activeSheet?.let { sheet ->
        ModalBottomSheet(
            onDismissRequest = {
                ui.sheetSubPage = null
                ui.activeSheet = null
            },
            sheetState = homeSheetState,
            containerColor = palette.background,
        ) {
            when (val sub = ui.sheetSubPage) {
                HomeSheetSubPage.Models -> {
                    BackHandler { ui.sheetSubPage = null }
                    ModelSettingsScreen(
                        store = store,
                        onBack = { ui.sheetSubPage = null },
                        embedded = true,
                    )
                }
                HomeSheetSubPage.Vault -> {
                    BackHandler { ui.sheetSubPage = null }
                    VaultScreen(
                        store = store,
                        onBack = { ui.sheetSubPage = null },
                        embedded = true,
                    )
                }
                HomeSheetSubPage.Diagnostics -> {
                    BackHandler { ui.sheetSubPage = null }
                    FieldOverviewScreen(
                        store = store,
                        onOpenRoom = { roomId ->
                            dismissSheet(homeSheetState)
                            onOpenRoom(roomId)
                        },
                        onBack = { ui.sheetSubPage = null },
                        embedded = true,
                    )
                }
                is HomeSheetSubPage.Resources -> {
                    BackHandler { ui.sheetSubPage = null }
                    ResourcesScreen(
                        store = store,
                        section = sub.section,
                        onBack = { ui.sheetSubPage = null },
                        embedded = true,
                    )
                }
                null -> when (sheet) {
                    HomeSheet.Settings -> SettingsScreen(
                        store = store,
                        updater = updater,
                        onOpenModels = { ui.sheetSubPage = HomeSheetSubPage.Models },
                        onOpenVault = { ui.sheetSubPage = HomeSheetSubPage.Vault },
                        onOpenWakeups = { ui.sheetSubPage = HomeSheetSubPage.Resources(ResourceSection.Wakeups) },
                        onOpenConnections = { ui.sheetSubPage = HomeSheetSubPage.Resources(ResourceSection.Connections) },
                        onOpenDiagnostics = { ui.sheetSubPage = HomeSheetSubPage.Diagnostics },
                        onBack = { dismissSheet(homeSheetState) },
                        embedded = true,
                    )
                    is HomeSheet.Quota -> ModelQuotaDetailsScreen(
                        store = store,
                        role = sheet.role,
                        onBack = { dismissSheet(homeSheetState) },
                        onOpenModels = { ui.sheetSubPage = HomeSheetSubPage.Models },
                        embedded = true,
                    )
                }
            }
        }
    }
}

@Composable
private fun HomeContext.HiddenConversations(hiddenEntries: List<HomeEntry>) {
    if (ui.showHidden) {
        HiddenConversationsSheet(
            entries = hiddenEntries,
            bots = store.bots,
            onRestore = { key -> updateOrg(org.setHidden(key, false)) },
            onDismiss = { ui.showHidden = false },
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun HiddenConversationsSheet(
    entries: List<HomeEntry>,
    bots: List<SummonBot>,
    onRestore: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    val palette = LocalSummonPalette.current
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = palette.surfaceElevated,
    ) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(tr("mobile.home.hidden_groups"), style = MaterialTheme.typography.titleLarge)
            if (entries.isEmpty()) {
                Text(tr("mobile.home.no_hidden_groups"), color = palette.textSecondary, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(vertical = 12.dp))
            } else {
                entries.forEach { entry ->
                    Row(
                        Modifier.fillMaxWidth().padding(vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        HomeEntryAvatar(entry, bots, 40.dp)
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(entry.title, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(entry.preview, style = MaterialTheme.typography.labelSmall, color = palette.textSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        OutlinedButton(onClick = { onRestore(entry.key) }) { Text(tr("mobile.home.unhide")) }
                    }
                }
            }
            TextButton(onClick = onDismiss, modifier = Modifier.align(Alignment.End)) { Text(tr("common.done")) }
            Spacer(Modifier.height(16.dp))
        }
    }
}
