package org.lin0.relay

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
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
import androidx.compose.material.icons.filled.Dashboard
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Layers
import androidx.compose.material.icons.filled.MoreHoriz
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
internal fun BoxScope.ChatCanvasHeaderButton(
    chat: ChatRoomContext,
    canvas: RoomCanvasController,
    onStartDesign: () -> Unit,
) {
    with(chat) {
        if (!supportsRoomCanvas()) return
        var menuOpen by remember { mutableStateOf(false) }
        Box(Modifier.align(Alignment.CenterEnd)) {
            val hasPage = canvas.hasCanvasFiles
            val tint = if (hasPage) MaterialTheme.colorScheme.onSurface else palette.textSecondary
            Surface(
                shape = CircleShape,
                color = palette.glassPill,
                border = BorderStroke(0.8.dp, palette.bubbleStroke),
                shadowElevation = 2.dp,
                modifier = Modifier
                    .clip(CircleShape)
                    .clickable {
                        if (hasPage) canvas.openCanvas(store, isDark = palette.isDark)
                        else menuOpen = true
                    },
            ) {
                Row(
                    Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Icon(Icons.Filled.Dashboard, null, modifier = Modifier.size(15.dp), tint = tint)
                    Text(
                        "画布",
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = if (hasPage) FontWeight.SemiBold else FontWeight.Medium,
                        color = tint,
                    )
                }
            }
            if (!hasPage) {
                DropdownMenu(menuOpen, { menuOpen = false }) {
                    DropdownMenuItem(
                        text = { Text("让 AI 定制画布") },
                        leadingIcon = { Icon(Icons.Filled.Edit, null, modifier = Modifier.size(18.dp)) },
                        onClick = { menuOpen = false; onStartDesign() },
                    )
                    DropdownMenuItem(
                        text = { Text("套用工作台模板") },
                        enabled = !canvas.busyAction,
                        leadingIcon = { Icon(Icons.Filled.Layers, null, modifier = Modifier.size(18.dp)) },
                        onClick = { menuOpen = false; canvas.applyWorkbenchTemplate(store, palette.isDark) },
                    )
                }
            }
        }
    }
}

@Composable
internal fun ChatRoomContext.CanvasModeScreen(
    canvas: RoomCanvasController,
    totalWidth: Dp,
    splitWidth: Dp,
    canSplit: Boolean,
    onStartDesign: () -> Unit,
) {
    Column(Modifier.fillMaxSize()) {
        CanvasHeader(canvas)
        Surface(
            color = palette.background,
            modifier = Modifier.weight(1f).fillMaxWidth().padding(end = splitWidth),
        ) {
            Row(Modifier.fillMaxSize(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f).fillMaxHeight()) {
                    if (hasAnyCanvasBanner(canvas)) {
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
                if (splitWidth > 0.dp) {
                    CanvasSplitDivider(canvas, totalWidth)
                } else if (canSplit) {
                    IconButton(onClick = { canvas.setSplitCollapsed(false, store) }, modifier = Modifier.width(32.dp)) {
                        Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, "展开群聊栏")
                    }
                }
            }
        }
    }
}

@Composable
private fun ChatRoomContext.CanvasHeader(canvas: RoomCanvasController) {
    var menuOpen by remember { mutableStateOf(false) }
    Surface(color = palette.background) {
        Box(
            Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 14.dp, vertical = 8.dp),
        ) {
            Surface(
                shape = CircleShape,
                color = palette.glassPill,
                border = BorderStroke(0.8.dp, palette.bubbleStroke),
                shadowElevation = 2.dp,
                modifier = Modifier
                    .align(Alignment.CenterStart)
                    .height(40.dp)
                    .clip(CircleShape)
                    .clickable { canvas.switchToChat(store) },
            ) {
                Row(
                    Modifier.padding(start = 6.dp, end = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, null, modifier = Modifier.size(20.dp))
                    Text("群聊", style = MaterialTheme.typography.labelLarge, maxLines = 1)
                }
            }
            Text(
                title,
                style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.align(Alignment.Center).padding(horizontal = 80.dp),
            )
            Box(Modifier.align(Alignment.CenterEnd)) {
                Surface(
                    shape = CircleShape,
                    color = palette.glassPill,
                    border = BorderStroke(0.8.dp, palette.bubbleStroke),
                    shadowElevation = 2.dp,
                    modifier = Modifier.size(40.dp).clip(CircleShape).clickable { menuOpen = true },
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(Icons.Filled.MoreHoriz, "画布选项", modifier = Modifier.size(20.dp))
                    }
                }
                CanvasOptionsDropdown(canvas, menuOpen) { menuOpen = false }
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
        Text("群聊", style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold), color = palette.textSecondary)
        Row(
            modifier = Modifier.clip(CircleShape).clickable { canvas.setSplitCollapsed(true, store) }
                .padding(horizontal = 8.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("收起", style = MaterialTheme.typography.labelSmall, color = palette.textSecondary)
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
        if (html != null && canvas.mountID.isNotEmpty()) {
            RoomCanvasWebView(
                html = html,
                mountID = canvas.mountID,
                store = store,
                controller = canvas,
                modifier = Modifier.fillMaxSize(),
            )
        }
        if (!canvas.mountReady) {
            Column(
                Modifier
                    .fillMaxSize()
                    .background(palette.background.copy(alpha = 0.94f)),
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
                Text(canvas.mountProgressText, style = MaterialTheme.typography.bodySmall, color = palette.textSecondary)
            }
        }
    }
}

@Composable
private fun ChatRoomContext.CanvasOptionsDropdown(
    canvas: RoomCanvasController,
    expanded: Boolean,
    onDismiss: () -> Unit,
) {
    val isHome = canvas.homeIsCanvas && canvas.homeFile == canvas.activeFile
    DropdownMenu(expanded, onDismiss) {
        DropdownMenuItem(
            text = { Text("重新加载") },
            enabled = !canvas.reloadPending && !canvas.mountLoading,
            leadingIcon = { Icon(Icons.Filled.Refresh, null, modifier = Modifier.size(18.dp)) },
            onClick = { onDismiss(); canvas.reloadCanvas(store) },
        )
        DropdownMenuItem(
            text = { Text("群聊设置") },
            leadingIcon = { Icon(Icons.Filled.Settings, null, modifier = Modifier.size(18.dp)) },
            onClick = { onDismiss(); ui.showDetails = true },
        )
        DropdownMenuItem(
            text = { Text(if (isHome) "取消设为首页" else "设置成首页") },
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
                            Icon(Icons.Filled.Close, "关闭提示", tint = palette.textSecondary, modifier = Modifier.size(14.dp))
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { canvas.openCanvas(store, file = canvas.activeFile, fresh = true, isDark = palette.isDark) }) {
                            Text("重试", style = MaterialTheme.typography.labelMedium)
                        }
                        if (fileHist.isNotEmpty()) {
                            OutlinedButton(onClick = { canvas.rollbackLatest(store, palette.isDark) }) {
                                Text("回滚上一版", style = MaterialTheme.typography.labelMedium)
                            }
                        }
                        OutlinedButton(onClick = onStartDesign) {
                            Text("改页面", style = MaterialTheme.typography.labelMedium)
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
                    Text("画布已有新版本", style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.Medium), modifier = Modifier.weight(1f))
                    Button(
                        onClick = { canvas.reloadCanvas(store) },
                        enabled = !canvas.reloadPending && !canvas.mountLoading,
                        colors = ButtonDefaults.buttonColors(containerColor = palette.ok),
                    ) {
                        Text("重新加载", style = MaterialTheme.typography.labelMedium)
                    }
                    IconButton(onClick = { canvas.dismissUpdateBanner() }, modifier = Modifier.size(24.dp)) {
                        Icon(Icons.Filled.Close, "忽略更新", tint = palette.textSecondary, modifier = Modifier.size(14.dp))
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
                            "画布请求定向发给 @${pending.targetName}",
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
                                if (expanded) "收起全文" else "展开全文",
                                style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Medium),
                                color = palette.ok,
                                modifier = Modifier.clickable { expanded = !expanded },
                            )
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = { canvas.confirmPendingSend(store) },
                                colors = ButtonDefaults.buttonColors(containerColor = palette.ok),
                            ) {
                                Text("确认发送", style = MaterialTheme.typography.labelMedium)
                            }
                            OutlinedButton(onClick = { canvas.prefillPendingSend(store, onRevealChat) }) {
                                Text("填到输入框", style = MaterialTheme.typography.labelMedium)
                            }
                            OutlinedButton(onClick = { canvas.clearPendingSend("用户已取消发送") }) {
                                Text("取消", style = MaterialTheme.typography.labelMedium)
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
        val recipient = design.leadId?.let { "@${store.name(it)}" } ?: "主对话"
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
                        "改页面",
                        color = palette.ok,
                        style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold),
                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 1.dp),
                    )
                }
                Text(
                    "调整 canvas/${design.file} · 定向交给 $recipient",
                    color = palette.textSecondary,
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.weight(1f),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                IconButton(onClick = { store.restoreCanvasDesignDraft(roomID) }, modifier = Modifier.size(24.dp)) {
                    Icon(Icons.Filled.Close, "退出改页面模式", tint = palette.textSecondary, modifier = Modifier.size(14.dp))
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
                        "画布指令",
                        color = palette.ok,
                        style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold),
                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 1.dp),
                    )
                }
                Text(
                    "定向发给 @${prefill.targetName}（不串用原草稿）",
                    color = palette.textSecondary,
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.weight(1f),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                IconButton(onClick = { store.restoreCanvasPrefillDraft(roomID) }, modifier = Modifier.size(24.dp)) {
                    Icon(Icons.Filled.Close, "取消画布预填并恢复原草稿", tint = palette.textSecondary, modifier = Modifier.size(14.dp))
                }
            }
        }
    }
}
