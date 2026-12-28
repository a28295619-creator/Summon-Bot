package org.lin0.relay

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.ChatBubble
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Dashboard
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Layers
import androidx.compose.material.icons.filled.MoreHoriz
import androidx.compose.material.icons.filled.PushPin
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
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
            if (canvas.hasCanvasFiles) {
                Surface(
                    shape = CircleShape,
                    color = palette.glassPill,
                    border = BorderStroke(0.8.dp, palette.bubbleStroke),
                    shadowElevation = 2.dp,
                    modifier = Modifier
                        .clip(CircleShape)
                        .clickable { canvas.openCanvas(store, isDark = palette.isDark) },
                ) {
                    Row(
                        Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Icon(Icons.Filled.Dashboard, null, modifier = Modifier.size(15.dp), tint = MaterialTheme.colorScheme.onSurface)
                        Text("画布", style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold))
                    }
                }
            } else {
                Surface(
                    shape = CircleShape,
                    color = palette.glassPill,
                    border = BorderStroke(0.8.dp, palette.bubbleStroke),
                    shadowElevation = 2.dp,
                    modifier = Modifier
                        .clip(CircleShape)
                        .clickable { menuOpen = true },
                ) {
                    Row(
                        Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Icon(Icons.Filled.Dashboard, null, modifier = Modifier.size(15.dp), tint = palette.textSecondary)
                        Text("画布", style = MaterialTheme.typography.labelMedium, color = palette.textSecondary)
                    }
                }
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
    timeline: ChatTimeline,
    listState: LazyListState,
    activity: ChatActivity,
    ticker: ActivityTicker,
    prompts: ChatPrompts,
    draft: ChatDraft,
    editor: MentionEditor,
    pickers: AttachmentPickers,
    onBack: () -> Unit,
    onOpenModels: () -> Unit,
    onJumpRoom: ((String) -> Unit)?,
) {
    var showChatSheet by remember(roomID) { mutableStateOf(false) }
    var chatSheetExpanded by remember(roomID) { mutableStateOf(false) }
    var sideSplitAvailable by remember(roomID) { mutableStateOf(false) }
    var stageWidthDp by remember(roomID) { mutableStateOf(0f) }
    var stageHeightDp by remember(roomID) { mutableStateOf(0f) }
    var menuOpen by remember { mutableStateOf(false) }

    fun revealChat() {
        canvas.setSplitCollapsed(false, store)
        if (!sideSplitAvailable) {
            showChatSheet = true
        }
    }

    fun startDesign() {
        val targetFile = if (canvas.isCanvasActive && canvas.mountedFile.isNotEmpty()) {
            canvas.mountedFile
        } else {
            canvas.resolvedDefaultFile(canvas.activeFile)
        }
        val viewportHint = if (canvas.isCanvasActive && stageWidthDp > 0f && stageHeightDp > 0f) {
            val isTablet = stageWidthDp >= 900f
            val isLandscape = stageWidthDp > stageHeightDp
            val formFactor = when {
                isTablet -> "Android 平板"
                isLandscape -> "Android 横屏"
                else -> "Android 竖屏"
            }
            val showSplit = sideSplitAvailable && !canvas.splitChatCollapsed
            val splitW = if (isTablet) {
                canvas.splitChatWidth.toFloat().coerceIn(280f, (stageWidthDp - 360f).coerceAtLeast(280f))
            } else {
                (stageWidthDp * 0.42f).coerceIn(260f, 340f)
            }
            val availW = (if (showSplit) (stageWidthDp - splitW).coerceAtLeast(240f) else stageWidthDp).toInt()
            val availH = stageHeightDp.toInt()
            val layoutTag = if (showSplit) "左右分屏" else "全屏画布/右下悬浮对话栏"
            val themeTag = if (palette.isDark) "深色" else "浅色"
            "$formFactor ${availW}×${availH} · $layoutTag · $themeTag"
        } else null
        if (!store.startCanvasDesignMode(roomID, targetFile, viewportHint)) {
            ui.localError = store.errorMessage
            return
        }
        revealChat()
    }

    if (showChatSheet) {
        BackHandler { showChatSheet = false }
    }

    val unreadCount = room?.unreadCount ?: 0
    val hasPending = prompts.unansweredStructuredPrompts.isNotEmpty() ||
        prompts.unansweredOpenReply != null ||
        prompts.waitingUserTask != null ||
        activity.pendingInputExecutions.isNotEmpty()

    Box(Modifier.fillMaxSize().background(palette.background).imePadding()) {
        Column(Modifier.fillMaxSize()) {
            // Canvas Top Bar
            Box(
                Modifier
                    .fillMaxWidth()
                    .statusBarsPadding()
                    .padding(horizontal = 14.dp, vertical = 8.dp),
            ) {
                Surface(
                    shape = CircleShape,
                    color = palette.glassPill,
                    border = BorderStroke(0.8.dp, palette.bubbleStroke),
                    shadowElevation = 2.dp,
                    modifier = Modifier
                        .align(Alignment.CenterStart)
                        .size(40.dp)
                        .clip(CircleShape)
                        .clickable(onClick = onBack),
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            Icons.AutoMirrored.Filled.ArrowBack,
                            "返回",
                            tint = MaterialTheme.colorScheme.onBackground,
                            modifier = Modifier.size(20.dp),
                        )
                    }
                }

                // Mode switcher (群聊 | 画布)
                Surface(
                    shape = CircleShape,
                    color = palette.glassPill,
                    border = BorderStroke(0.8.dp, palette.bubbleStroke),
                    shadowElevation = 2.dp,
                    modifier = Modifier.align(Alignment.Center),
                ) {
                    Row(
                        Modifier.padding(3.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        Surface(
                            shape = CircleShape,
                            color = Color.Transparent,
                            modifier = Modifier
                                .clip(CircleShape)
                                .clickable {
                                    showChatSheet = false
                                    canvas.switchToChat(store)
                                },
                        ) {
                            Text(
                                "群聊",
                                style = MaterialTheme.typography.labelMedium,
                                color = palette.textSecondary,
                                modifier = Modifier.padding(horizontal = 13.dp, vertical = 6.dp),
                            )
                        }
                        Surface(
                            shape = CircleShape,
                            color = palette.surfaceElevated,
                            shadowElevation = 1.dp,
                        ) {
                            Text(
                                "画布",
                                style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold),
                                color = MaterialTheme.colorScheme.onSurface,
                                modifier = Modifier.padding(horizontal = 13.dp, vertical = 6.dp),
                            )
                        }
                    }
                }

                // Trailing options menu
                Box(Modifier.align(Alignment.CenterEnd)) {
                    Surface(
                        shape = CircleShape,
                        color = palette.glassPill,
                        border = BorderStroke(0.8.dp, palette.bubbleStroke),
                        shadowElevation = 2.dp,
                        modifier = Modifier
                            .size(40.dp)
                            .clip(CircleShape)
                            .clickable { menuOpen = true },
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(Icons.Filled.MoreHoriz, "画布选项", tint = MaterialTheme.colorScheme.onBackground, modifier = Modifier.size(20.dp))
                        }
                    }
                    CanvasOptionsDropdown(
                        expanded = menuOpen,
                        onDismiss = { menuOpen = false },
                        canvas = canvas,
                        sideSplitCapable = sideSplitAvailable,
                        onStartDesign = { startDesign() },
                        onOpenDetails = { showChatSheet = false; ui.showDetails = true },
                    )
                }
            }

            if (hasAnyCanvasBanner(canvas)) {
                CanvasNoticeBanners(
                    canvas = canvas,
                    onStartDesign = { startDesign() },
                    onRevealChat = { revealChat() },
                )
            }

            BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
                val isTabletWide = maxWidth >= 900.dp
                val isLandscapeSplit = maxWidth >= 600.dp && maxWidth > maxHeight
                val useSideSplit = isTabletWide || isLandscapeSplit
                val showSplitChat = useSideSplit && !canvas.splitChatCollapsed
                LaunchedEffect(maxWidth, maxHeight, useSideSplit, showSplitChat) {
                    stageWidthDp = maxWidth.value
                    stageHeightDp = maxHeight.value
                    sideSplitAvailable = useSideSplit
                    canvas.updateFabInset(!showSplitChat)
                    if (useSideSplit && showChatSheet) showChatSheet = false
                }
                val splitWidth: Dp = if (isTabletWide) {
                    canvas.splitChatWidth.dp.coerceIn(280.dp, (maxWidth - 360.dp).coerceAtLeast(280.dp))
                } else {
                    (maxWidth * 0.42f).coerceIn(260.dp, 340.dp)
                }
                val density = LocalDensity.current

                Row(Modifier.fillMaxSize()) {
                    Box(Modifier.weight(1f).fillMaxHeight()) {
                        CanvasSurface(canvas)
                        if (!showSplitChat) {
                            CanvasFloatingChatFab(
                                useSplitExpand = useSideSplit,
                                unreadCount = unreadCount,
                                hasPending = hasPending,
                                onOpenChat = {
                                    if (useSideSplit) canvas.setSplitCollapsed(false, store)
                                    else showChatSheet = true
                                },
                                onStartDesign = { startDesign() },
                                modifier = Modifier
                                    .align(Alignment.BottomEnd)
                                    .navigationBarsPadding()
                                    .padding(end = 14.dp, bottom = 16.dp),
                            )
                        }
                    }

                    if (showSplitChat) {
                        if (isTabletWide) {
                            val totalWidthDp = maxWidth
                            Box(
                                Modifier
                                    .fillMaxHeight()
                                    .width(10.dp)
                                    .background(palette.hairline)
                                    .pointerInput(totalWidthDp) {
                                        detectHorizontalDragGestures { _, dragAmount ->
                                            val deltaDp = with(density) { dragAmount.toDp().value }
                                            val maxW = (totalWidthDp.value - 360f).coerceAtLeast(280f).coerceAtMost(560f)
                                            val next = (canvas.splitChatWidth - deltaDp).coerceIn(280.0, maxW.toDouble())
                                            canvas.setSplitWidth(next)
                                        }
                                    }
                                    .pointerInput(Unit) {
                                        detectTapGestures(onDoubleTap = { canvas.setSplitWidth(360.0) })
                                    },
                                contentAlignment = Alignment.Center,
                            ) {
                                Box(
                                    Modifier
                                        .width(3.dp)
                                        .height(36.dp)
                                        .clip(CircleShape)
                                        .background(palette.textTertiary.copy(alpha = 0.5f)),
                                )
                            }
                        } else {
                            Box(Modifier.fillMaxHeight().width(1.dp).background(palette.hairline))
                        }

                        Column(Modifier.width(splitWidth).fillMaxHeight().background(palette.background)) {
                            Row(
                                Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 12.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text("群聊", style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold), color = palette.textSecondary)
                                Surface(
                                    shape = CircleShape,
                                    color = palette.surface,
                                    modifier = Modifier
                                        .clip(CircleShape)
                                        .clickable { canvas.setSplitCollapsed(true, store) },
                                ) {
                                    Row(
                                        Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(2.dp),
                                    ) {
                                        Text("收起", style = MaterialTheme.typography.labelSmall, color = palette.textSecondary)
                                        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, tint = palette.textSecondary, modifier = Modifier.size(14.dp))
                                    }
                                }
                            }
                            HorizontalDivider(color = palette.hairline, thickness = 0.7.dp)
                            EmbeddedNativeChatPane(
                                timeline = timeline,
                                listState = listState,
                                activity = activity,
                                ticker = ticker,
                                prompts = prompts,
                                draft = draft,
                                editor = editor,
                                pickers = pickers,
                                onOpenModels = onOpenModels,
                                onJumpRoom = onJumpRoom,
                                modifier = Modifier.weight(1f).fillMaxWidth(),
                            )
                        }
                    }
                }
            }
        }

        // Portrait phone bottom chat sheet overlay (shares activity window for rock-solid IME & pickers)
        AnimatedVisibility(
            visible = showChatSheet,
            enter = fadeIn(),
            exit = fadeOut(),
        ) {
            Box(
                Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = 0.42f))
                    .clickable { showChatSheet = false },
            )
        }
        AnimatedVisibility(
            visible = showChatSheet,
            enter = slideInVertically { it },
            exit = slideOutVertically { it },
            modifier = Modifier.align(Alignment.BottomCenter),
        ) {
            Surface(
                shape = RoundedCornerShape(topStart = 22.dp, topEnd = 22.dp),
                color = palette.background,
                border = BorderStroke(0.8.dp, palette.bubbleStroke),
                shadowElevation = 12.dp,
                modifier = Modifier
                    .fillMaxWidth()
                    .fillMaxHeight(if (chatSheetExpanded) 0.94f else 0.74f),
            ) {
                Column(Modifier.fillMaxSize()) {
                    Box(
                        Modifier
                            .fillMaxWidth()
                            .clickable { chatSheetExpanded = !chatSheetExpanded }
                            .padding(top = 8.dp, bottom = 4.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Box(
                            Modifier
                                .width(38.dp)
                                .height(4.dp)
                                .clip(CircleShape)
                                .background(palette.textTertiary.copy(alpha = 0.45f)),
                        )
                    }
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 14.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(
                            title,
                            style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                            TextButton(onClick = { chatSheetExpanded = !chatSheetExpanded }) {
                                Text(if (chatSheetExpanded) "标准高度" else "全展开", style = MaterialTheme.typography.labelMedium)
                            }
                            TextButton(onClick = { showChatSheet = false }) {
                                Text("返回画布", style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold))
                            }
                        }
                    }
                    HorizontalDivider(color = palette.hairline, thickness = 0.7.dp)
                    EmbeddedNativeChatPane(
                        timeline = timeline,
                        listState = listState,
                        activity = activity,
                        ticker = ticker,
                        prompts = prompts,
                        draft = draft,
                        editor = editor,
                        pickers = pickers,
                        onOpenModels = onOpenModels,
                        onJumpRoom = onJumpRoom,
                        modifier = Modifier.weight(1f).fillMaxWidth(),
                    )
                }
            }
        }
    }
}

@Composable
private fun ChatRoomContext.EmbeddedNativeChatPane(
    timeline: ChatTimeline,
    listState: LazyListState,
    activity: ChatActivity,
    ticker: ActivityTicker,
    prompts: ChatPrompts,
    draft: ChatDraft,
    editor: MentionEditor,
    pickers: AttachmentPickers,
    onOpenModels: () -> Unit,
    onJumpRoom: ((String) -> Unit)?,
    modifier: Modifier = Modifier,
) {
    val density = LocalDensity.current
    val bottomClearance = with(density) { viewport.composerHeightPx.toDp() }.coerceAtLeast(86.dp) + 12.dp
    Box(modifier) {
        Stream(timeline, listState, topBarClearance = 8.dp, bottomClearance = bottomClearance, onJumpRoom = onJumpRoom)
        Column(
            Modifier.fillMaxWidth().align(Alignment.BottomCenter),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            ChatDock(timeline.visibleMessages, listState, activity, ticker, prompts, draft, editor, pickers, onOpenModels)
        }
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
private fun ChatRoomContext.CanvasFloatingChatFab(
    useSplitExpand: Boolean,
    unreadCount: Int,
    hasPending: Boolean,
    onOpenChat: () -> Unit,
    onStartDesign: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        shape = CircleShape,
        color = palette.glassPill,
        border = BorderStroke(0.9.dp, palette.bubbleStroke),
        shadowElevation = 6.dp,
        modifier = modifier,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Row(
                Modifier
                    .clip(RoundedCornerShape(topStart = 24.dp, bottomStart = 24.dp))
                    .clickable(onClick = onOpenChat)
                    .padding(horizontal = 13.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Icon(Icons.Filled.ChatBubble, null, modifier = Modifier.size(15.dp), tint = MaterialTheme.colorScheme.onSurface)
                Text(
                    if (useSplitExpand) "展开对话" else "对话",
                    style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold),
                )
                if (unreadCount > 0) {
                    Surface(shape = CircleShape, color = Color(0xFFDC2626)) {
                        Text(
                            if (unreadCount > 99) "99+" else "$unreadCount",
                            color = Color.White,
                            style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Bold),
                            modifier = Modifier.padding(horizontal = 5.dp, vertical = 1.dp),
                        )
                    }
                } else if (hasPending) {
                    Box(Modifier.size(8.dp).clip(CircleShape).background(Color(0xFFEA580C)))
                }
            }
            Box(Modifier.width(1.dp).height(18.dp).background(palette.hairline))
            Row(
                Modifier
                    .clip(RoundedCornerShape(topEnd = 24.dp, bottomEnd = 24.dp))
                    .clickable(onClick = onStartDesign)
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Icon(Icons.Filled.Edit, null, modifier = Modifier.size(14.dp), tint = MaterialTheme.colorScheme.onSurface)
                Text("改页面", style = MaterialTheme.typography.labelMedium)
            }
        }
    }
}

@Composable
private fun ChatRoomContext.CanvasOptionsDropdown(
    expanded: Boolean,
    onDismiss: () -> Unit,
    canvas: RoomCanvasController,
    sideSplitCapable: Boolean,
    onStartDesign: () -> Unit,
    onOpenDetails: () -> Unit,
) {
    val targetFile = canvas.resolvedDefaultFile(canvas.activeFile)
    val fileHistory = canvas.historyForActiveFile(targetFile)
    val isCanvasHome = canvas.homeIsCanvas && canvas.homeFile == targetFile

    DropdownMenu(expanded, onDismiss) {
        if (canvas.files.size > 1) {
            canvas.files.forEach { f ->
                val label = f.name.replace(Regex("\\.html?$", RegexOption.IGNORE_CASE), "")
                val selected = canvas.isCanvasActive && canvas.activeFile == f.name
                DropdownMenuItem(
                    text = { Text(label, fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal) },
                    trailingIcon = if (selected) ({ Icon(Icons.Filled.Check, null, modifier = Modifier.size(16.dp)) }) else null,
                    onClick = { onDismiss(); canvas.switchFile(store, f.name, palette.isDark) },
                )
            }
            HorizontalDivider(color = palette.hairline)
        }
        if (sideSplitCapable && canvas.isCanvasActive) {
            DropdownMenuItem(
                text = { Text(if (canvas.splitChatCollapsed) "展开右侧对话栏" else "收起右侧对话栏") },
                leadingIcon = {
                    Icon(
                        if (canvas.splitChatCollapsed) Icons.Filled.Visibility else Icons.Filled.VisibilityOff,
                        null,
                        modifier = Modifier.size(18.dp),
                    )
                },
                onClick = { onDismiss(); canvas.setSplitCollapsed(!canvas.splitChatCollapsed, store) },
            )
        }
        DropdownMenuItem(
            text = { Text(if (canvas.hasCanvasFiles) "让 AI 改页面" else "让 AI 定制画布") },
            leadingIcon = { Icon(Icons.Filled.Edit, null, modifier = Modifier.size(18.dp)) },
            onClick = { onDismiss(); onStartDesign() },
        )
        DropdownMenuItem(
            text = { Text("套用工作台模板") },
            enabled = !canvas.busyAction,
            leadingIcon = { Icon(Icons.Filled.Layers, null, modifier = Modifier.size(18.dp)) },
            onClick = { onDismiss(); canvas.applyWorkbenchTemplate(store, palette.isDark) },
        )
        if (canvas.hasCanvasFiles) {
            DropdownMenuItem(
                text = { Text(if (isCanvasHome) "恢复群聊为默认首页" else "设此画布为本端首页") },
                leadingIcon = { Icon(Icons.Filled.PushPin, null, modifier = Modifier.size(18.dp)) },
                onClick = { onDismiss(); canvas.toggleHomePreference(store) },
            )
        }
        if (canvas.isCanvasActive) {
            DropdownMenuItem(
                text = { Text("重新加载画布") },
                leadingIcon = { Icon(Icons.Filled.Refresh, null, modifier = Modifier.size(18.dp)) },
                onClick = { onDismiss(); canvas.reloadFresh(store, palette.isDark) },
            )
        }
        if (fileHistory.isNotEmpty()) {
            DropdownMenuItem(
                text = { Text("回滚上一版（${fileHistory.size}）") },
                enabled = !canvas.busyAction,
                leadingIcon = { Icon(Icons.Filled.History, null, modifier = Modifier.size(18.dp)) },
                onClick = { onDismiss(); canvas.rollbackLatest(store, palette.isDark) },
            )
        }
        HorizontalDivider(color = palette.hairline)
        DropdownMenuItem(
            text = { Text("群聊设置") },
            leadingIcon = { Icon(Icons.Filled.Settings, null, modifier = Modifier.size(18.dp)) },
            onClick = { onDismiss(); onOpenDetails() },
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
                        onClick = { canvas.reloadFresh(store, palette.isDark) },
                        colors = ButtonDefaults.buttonColors(containerColor = palette.ok),
                    ) {
                        Text("立即刷新", style = MaterialTheme.typography.labelMedium)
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
