package org.lin0.relay

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.focus.focusProperties
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.PushPin
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

internal fun ChatRoomContext.supportsRoomCanvas(): Boolean =
    room != null && !room.isHub && !room.isArchived

internal fun ChatRoomContext.hasAnyCanvasBanner(canvas: RoomCanvasController): Boolean =
    canvas.crashNotice != null ||
        (canvas.isCanvasActive && canvas.updateAvailable?.file == canvas.activeFile) ||
        (canvas.isCanvasActive && canvas.pendingSend != null) ||
        canvas.toastMessage != null

@Composable
internal fun ChatRoomContext.CanvasSettings(canvas: RoomCanvasController, onDesign: () -> Unit) {
    Column {
        Text(tr("room.canvas"), style = MaterialTheme.typography.titleSmall)
        if (canvas.catalogError != null || !canvas.catalogChecked) {
            TextButton(enabled = store.protocolReady && !canvas.catalogLoading, onClick = { canvas.probe(store, force = true) }) {
                Text(if (canvas.catalogLoading) tr("mobile.canvas.checking") else tr("mobile.canvas.recheck"))
            }
        }
        TextButton(
            enabled = canvas.canDesign(store),
            onClick = { ui.showDetails = false; onDesign() },
        ) {
            Text(if (canvas.hasCanvasFiles) tr("mobile.canvas.edit_page") else tr("mobile.canvas.customize_ai"))
        }
        if (canvas.confirmedEmpty) {
            TextButton(
                enabled = canvas.canDesign(store) && !canvas.catalogLoading && room?.roomWorkspace?.write != false,
                onClick = { ui.showDetails = false; canvas.applyWorkbenchTemplate(store) },
            ) { Text(tr("mobile.canvas.apply_workbench")) }
        }
    }
}

@Composable
internal fun ChatRoomContext.CanvasModeScreen(
    canvas: RoomCanvasController,
    visible: Boolean,
    progress: () -> Float,
    totalWidth: Dp,
    splitWidth: Dp,
    canSplit: Boolean,
    onStartDesign: () -> Unit,
) {
    val inactive = Modifier.clearAndSetSemantics { }.focusProperties { canFocus = false }
    Column(Modifier.fillMaxSize().graphicsLayer {
        translationX = size.width * (1f - progress())
    }.then(if (visible && canvas.slide == null) Modifier else inactive)) {
        Spacer(Modifier.fillMaxWidth().statusBarsPadding().height(56.dp))
        if (canvas.releasedDuringReturn) {
            // The WebView has been retired. Let the edge finish moving without a new loading cover.
            Box(Modifier.weight(1f).fillMaxWidth().background(palette.background.copy(alpha = 0.6f))) {
                Box(Modifier.fillMaxHeight().width(1.dp).background(palette.hairline))
            }
            return@Column
        }
        Surface(
            color = palette.background,
            modifier = Modifier.weight(1f).fillMaxWidth().padding(end = splitWidth),
        ) {
            Row(Modifier.fillMaxSize(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f).fillMaxHeight()) {
                    if ((visible || canvas.returning) && hasAnyCanvasBanner(canvas) && canvas.crashNotice == null) {
                        CanvasNoticeBanners(
                            canvas = canvas,
                            onStartDesign = onStartDesign,
                            onRevealChat = {
                                if (canSplit) canvas.setSplitCollapsed(false, store)
                                else canvas.switchToChat(store)
                            },
                        )
                    }
                    Box(Modifier.weight(1f).fillMaxWidth().navigationBarsPadding()) {
                        CanvasSurface(canvas)
                    }
                }
                if (!visible) {
                    if (canSplit) Spacer(Modifier.width(if (splitWidth == 0.dp) 32.dp else if (totalWidth >= 900.dp) 10.dp else 1.dp))
                } else if (splitWidth > 0.dp) {
                    CanvasSplitDivider(canvas, totalWidth)
                } else if (canSplit) {
                    IconButton(onClick = { canvas.setSplitCollapsed(false, store) }, modifier = Modifier.width(32.dp)) {
                        Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, tr("mobile.canvas.expand_chat_pane_a11y"))
                    }
                }
            }
        }
    }
}

@Composable
internal fun ChatRoomContext.CanvasSplitChatHeader(canvas: RoomCanvasController) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(tr("room.groups"), style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold), color = palette.textSecondary)
        Row(
            modifier = Modifier.clip(CircleShape).clickable { canvas.setSplitCollapsed(true, store) }
                .padding(horizontal = 8.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(tr("common.collapse"), style = MaterialTheme.typography.labelSmall, color = palette.textSecondary)
            Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, tint = palette.textSecondary, modifier = Modifier.size(14.dp))
        }
    }
    HorizontalDivider(color = palette.hairline, thickness = 0.7.dp)
}

@Composable
private fun ChatRoomContext.CanvasSplitDivider(canvas: RoomCanvasController, totalWidth: Dp) {
    if (totalWidth < 900.dp) {
        Box(Modifier.fillMaxHeight().width(1.dp).background(palette.hairline))
        return
    }
    val density = LocalDensity.current
    Box(
        Modifier
            .fillMaxHeight()
            .width(10.dp)
            .background(palette.hairline)
            .pointerInput(totalWidth) {
                detectHorizontalDragGestures { _, dragAmount ->
                    val deltaDp = with(density) { dragAmount.toDp().value }
                    val maxW = (totalWidth.value - 360f).coerceIn(280f, 560f)
                    canvas.setSplitWidth((canvas.splitChatWidth - deltaDp).coerceIn(280.0, maxW.toDouble()))
                }
            }
            .pointerInput(Unit) {
                detectTapGestures(onDoubleTap = { canvas.setSplitWidth(360.0) })
            },
        contentAlignment = Alignment.Center,
    ) {
        Box(Modifier.width(3.dp).height(36.dp).clip(CircleShape).background(palette.textTertiary.copy(alpha = 0.5f)))
    }
}

@Composable
private fun ChatRoomContext.CanvasSurface(canvas: RoomCanvasController) {
    Box(Modifier.fillMaxSize().background(palette.background)) {
        val html = canvas.mountedHTML
        val revealed = canvas.painted && (canvas.mountReady || canvas.returning)
        if (html != null && canvas.displayID.isNotEmpty()) {
            RoomCanvasWebView(
                html = html,
                mountID = canvas.displayID,
                store = store,
                controller = canvas,
                modifier = Modifier.fillMaxSize().then(if (revealed) Modifier else Modifier.clearAndSetSemantics { }),
            )
        }
        val cover by animateFloatAsState(
            if (revealed) 0f else 1f, tween(if (revealed) 140 else 0), label = "Canvas first paint",
        )
        val fading by remember { derivedStateOf { cover > 0f } }
        if (fading || !revealed) {
            Column(
                Modifier
                    .fillMaxSize()
                    .blockTouches()
                    .graphicsLayer { alpha = if (revealed) cover else 1f }
                    .background(palette.background),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                val leadBot = room?.let { r ->
                    (store.resolveCanvasDesignLeadId(r) ?: r.members.firstOrNull { it != "user" })?.let { store.bot(it) }
                }
                if (leadBot != null) {
                    MemberAvatar(leadBot, 56.dp, motion = "think", animated = true)
                } else {
                    CircularProgressIndicator(Modifier.size(28.dp), strokeWidth = 2.4.dp)
                }
                Spacer(Modifier.height(12.dp))
                Text(canvas.crashNotice ?: canvas.mountProgressText, style = MaterialTheme.typography.bodySmall, color = palette.textSecondary)
            }
        }
    }
}

@Composable
internal fun ChatRoomContext.CanvasOptionsDropdown(
    canvas: RoomCanvasController,
    expanded: Boolean,
    onDismiss: () -> Unit,
) {
    val isHome = canvas.homeIsCanvas && canvas.homeFile == canvas.activeFile
    DropdownMenu(expanded, onDismiss) {
        DropdownMenuItem(
            text = { Text(tr("update.reload_web")) },
            enabled = !canvas.reloadPending && !canvas.mountLoading,
            leadingIcon = { Icon(Icons.Filled.Refresh, null, modifier = Modifier.size(18.dp)) },
            onClick = { onDismiss(); if (canvas.isCanvasActive && canvas.current(store)) canvas.reloadCanvas(store) },
        )
        DropdownMenuItem(
            text = { Text(tr("mobile.canvas.group_settings")) },
            leadingIcon = { Icon(Icons.Filled.Settings, null, modifier = Modifier.size(18.dp)) },
            onClick = { onDismiss(); if (canvas.isCanvasActive && canvas.current(store)) ui.showDetails = true },
        )
        DropdownMenuItem(
            text = { Text(if (isHome) tr("mobile.canvas.unset_home") else tr("mobile.canvas.set_home")) },
            leadingIcon = { Icon(Icons.Filled.PushPin, null, modifier = Modifier.size(18.dp)) },
            onClick = { onDismiss(); canvas.toggleHomePreference(store) },
        )
    }
}

@Composable
internal fun ChatRoomContext.CanvasNoticeBanners(
    canvas: RoomCanvasController,
    onStartDesign: () -> Unit,
    onRevealChat: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 4.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        canvas.crashNotice?.let { notice ->
            val fileHist = canvas.historyForActiveFile(canvas.activeFile)
            Surface(
                shape = RoundedCornerShape(14.dp),
                color = palette.surfaceElevated,
                border = BorderStroke(0.9.dp, palette.warn.copy(alpha = 0.5f)),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(Icons.Filled.Warning, null, tint = palette.warn, modifier = Modifier.size(16.dp).padding(top = 2.dp))
                        Text(notice, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
                        IconButton(onClick = { canvas.dismissCrashNotice() }, modifier = Modifier.size(22.dp)) {
                            Icon(Icons.Filled.Close, tr("mobile.canvas.dismiss_notice_a11y"), tint = palette.textSecondary, modifier = Modifier.size(14.dp))
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { canvas.openCanvas(store, file = canvas.activeFile, fresh = true, isDark = palette.isDark, navigate = true) }) {
                            Text(tr("common.retry"), style = MaterialTheme.typography.labelMedium)
                        }
                        if (fileHist.isNotEmpty()) {
                            OutlinedButton(onClick = { canvas.rollbackLatest(store) }) {
                                Text(tr("mobile.canvas.rollback_prev"), style = MaterialTheme.typography.labelMedium)
                            }
                        }
                        OutlinedButton(onClick = onStartDesign) {
                            Text(tr("mobile.canvas.edit_page"), style = MaterialTheme.typography.labelMedium)
                        }
                    }
                }
            }
        }

        if (canvas.isCanvasActive && canvas.updateAvailable?.file == canvas.activeFile) {
            Surface(
                shape = RoundedCornerShape(14.dp),
                color = palette.surfaceElevated,
                border = BorderStroke(0.9.dp, palette.ok.copy(alpha = 0.5f)),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(
                    Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Icon(Icons.Filled.AutoAwesome, null, tint = palette.ok, modifier = Modifier.size(16.dp))
                    Text(tr("mobile.canvas.new_version_ready"), style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.Medium), modifier = Modifier.weight(1f))
                    Button(
                        onClick = { canvas.reloadCanvas(store) },
                        enabled = !canvas.reloadPending && !canvas.mountLoading,
                        colors = ButtonDefaults.buttonColors(containerColor = palette.ok),
                    ) {
                        Text(tr("update.reload_web"), style = MaterialTheme.typography.labelMedium)
                    }
                    IconButton(onClick = { canvas.dismissUpdateBanner() }, modifier = Modifier.size(24.dp)) {
                        Icon(Icons.Filled.Close, tr("mobile.canvas.ignore_update_a11y"), tint = palette.textSecondary, modifier = Modifier.size(14.dp))
                    }
                }
            }
        }

        if (canvas.isCanvasActive) {
            canvas.pendingSend?.let { pending ->
                var expanded by remember(pending.id) { mutableStateOf(false) }
                val trimmed = pending.text.trim()
                val isLong = trimmed.length > 120 || trimmed.count { it == '\n' } >= 3
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = palette.surfaceElevated,
                    border = BorderStroke(0.9.dp, palette.ok.copy(alpha = 0.45f)),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(
                            tr("mobile.protect.canvas_send.heading", "name" to pending.targetName),
                            style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold),
                        )
                        if (isLong && expanded) {
                            Box(
                                Modifier
                                    .fillMaxWidth()
                                    .heightIn(max = 160.dp)
                                    .verticalScroll(rememberScrollState()),
                            ) {
                                Text(
                                    pending.text,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = palette.textSecondary,
                                )
                            }
                        } else {
                            Text(
                                trimmed,
                                style = MaterialTheme.typography.bodySmall,
                                color = palette.textSecondary,
                                maxLines = if (isLong) 3 else Int.MAX_VALUE,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        if (isLong) {
                            Text(
                                if (expanded) tr("mobile.canvas.collapse_full_text") else tr("mobile.canvas.expand_full_text"),
                                style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Medium),
                                color = palette.ok,
                                modifier = Modifier.clickable { expanded = !expanded },
                            )
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = { canvas.confirmPendingSend(store, pending) },
                                colors = ButtonDefaults.buttonColors(containerColor = palette.ok),
                            ) {
                                Text(tr("mobile.protect.canvas_send.confirm"), style = MaterialTheme.typography.labelMedium)
                            }
                            OutlinedButton(onClick = { canvas.prefillPendingSend(store, pending, onRevealChat) }) {
                                Text(tr("mobile.protect.canvas_send.prefill"), style = MaterialTheme.typography.labelMedium)
                            }
                            OutlinedButton(onClick = { if (canvas.pendingSend === pending) canvas.clearPendingSend(tr("mobile.canvas.rpc_cancelled_user")) }) {
                                Text(tr("mobile.protect.canvas_send.cancel"), style = MaterialTheme.typography.labelMedium)
                            }
                        }
                    }
                }
            }
        }

        canvas.toastMessage?.let { msg ->
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = palette.surfaceElevated,
                border = BorderStroke(0.7.dp, palette.bubbleStroke),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text(
                    msg,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurface,
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                )
            }
        }
    }
}

@Composable
internal fun ChatRoomContext.CanvasComposerBanner() {
    val design = store.canvasDesignModes[roomID]
    val prefill = if (design == null) store.canvasPrefills[roomID] else null
    if (design != null) {
        val recipient = design.leadId?.let { "@${store.name(it)}" } ?: tr("mobile.canvas.lead_fallback")
        Surface(
            shape = RoundedCornerShape(11.dp),
            color = palette.surface.copy(alpha = 0.65f),
            border = BorderStroke(0.7.dp, palette.bubbleStroke),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Row(
                Modifier.padding(start = 9.dp, end = 4.dp, top = 5.dp, bottom = 5.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Surface(shape = CircleShape, color = palette.ok.copy(alpha = 0.14f)) {
                    Text(
                        tr("mobile.canvas.edit_page"),
                        color = palette.ok,
                        style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold),
                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 1.dp),
                    )
                }
                Text(
                    tr("mobile.canvas.design_target", "file" to design.file, "recipient" to recipient),
                    color = palette.textSecondary,
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.weight(1f),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                IconButton(onClick = { store.restoreCanvasDesignDraft(roomID) }, modifier = Modifier.size(24.dp)) {
                    Icon(Icons.Filled.Close, tr("mobile.canvas.exit_design_a11y"), tint = palette.textSecondary, modifier = Modifier.size(14.dp))
                }
            }
        }
    } else if (prefill != null) {
        Surface(
            shape = RoundedCornerShape(11.dp),
            color = palette.surface.copy(alpha = 0.65f),
            border = BorderStroke(0.7.dp, palette.bubbleStroke),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Row(
                Modifier.padding(start = 9.dp, end = 4.dp, top = 5.dp, bottom = 5.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Surface(shape = CircleShape, color = palette.ok.copy(alpha = 0.14f)) {
                    Text(
                        tr("mobile.canvas.prefill_badge"),
                        color = palette.ok,
                        style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold),
                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 1.dp),
                    )
                }
                Text(
                    tr("mobile.canvas.prefill_target", "name" to prefill.targetName),
                    color = palette.textSecondary,
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.weight(1f),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                IconButton(onClick = { store.restoreCanvasPrefillDraft(roomID) }, modifier = Modifier.size(24.dp)) {
                    Icon(Icons.Filled.Close, tr("mobile.canvas.cancel_prefill_a11y"), tint = palette.textSecondary, modifier = Modifier.size(14.dp))
                }
            }
        }
    }
}
