package org.lin0.relay

import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.collectIsDraggedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Dashboard
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.MoreHoriz
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.focus.focusProperties
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.sp
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

internal val LocalChatCovered = staticCompositionLocalOf<() -> Boolean> { { false } }

// A room switch clears its dialogs and transient actions. The viewport and picker
// menu keep their original screen lifetime, independent of the selected room.
internal class ChatRoomUi {
    var hubSheet by mutableStateOf("")
    var staging by mutableStateOf(false)
    var localError by mutableStateOf<String?>(null)
    var showDetails by mutableStateOf(false)
    var executionsExpanded by mutableStateOf(false)
    var activityTickerIndex by mutableIntStateOf(0)
    var lastWorkingTickerItem by mutableStateOf<ActiveBotStatus?>(null)
    var showReferences by mutableStateOf(false)
    var showSpeedSheet by mutableStateOf(false)
    var sentRevision by mutableIntStateOf(0)
    var confirmStopRoom by mutableStateOf(false)
    var stopRoomPauseWakeups by mutableStateOf(true)
    var confirmStopTask by mutableStateOf<SummonRoomTask?>(null)
    var collapsedPromptDockKeys by mutableStateOf(setOf<String>())
}

internal class ChatViewport {
    var attachMenu by mutableStateOf(false)
    var nearBottom by mutableStateOf(true)
    var composerHeightPx by mutableIntStateOf(0)
}

internal class ChatRoomContext(
    val store: SummonStore,
    val roomID: String,
    val room: SummonRoom?,
    val scope: CoroutineScope,
    val palette: SummonPalette,
    val ui: ChatRoomUi,
    val viewport: ChatViewport,
) {
    val isHub = room?.isHub == true
    val roomBots = room?.members?.mapNotNull { store.bot(it) }.orEmpty()
    val directBot = room?.takeIf { !it.isGroup }?.members?.firstNotNullOfOrNull { store.bot(it) }
    val title get() = room?.name ?: tr("chat.title")
    val messages = store.messagesForRoom(roomID)
    val roomWorkState = if (room?.isCompanion == true) null else store.workStateForRoom(roomID)
    val roomTasks = if (room?.isCompanion == true) emptyList() else store.tasksForRoom(roomID)
    fun workMotion(botId: String): String = store.botMotion(botId, roomID)
}

@Composable
fun ChatScreen(
    store: SummonStore,
    roomID: String,
    onBack: () -> Unit,
    onOpenModels: () -> Unit = {},
    onJumpRoom: ((String) -> Unit)? = null,
) {
    val palette = LocalSummonPalette.current
    val scope = rememberCoroutineScope()
    val room = store.room(roomID)
    val lastDetached = store.lastFocusDetached
    LaunchedEffect(lastDetached, roomID) {
        if (room?.isHub != true || lastDetached == null || onJumpRoom == null) return@LaunchedEffect
        val targetId = lastDetached["target_room_id"].string?.takeIf { it.isNotBlank() } ?: return@LaunchedEffect
        if (!store.handledFocusDetachIds.add(targetId)) return@LaunchedEffect
        val triggerId = lastDetached["trigger_message_id"].string?.takeIf { it.isNotBlank() }
        val foldedIds = lastDetached["folded_message_ids"].array?.mapNotNull { it.string?.takeIf(String::isNotBlank) }?.toSet().orEmpty()
        if (triggerId == null && foldedIds.isEmpty()) return@LaunchedEffect
        fun hubComposerClean(): Boolean {
            val sendingOrPending = store.sendingRoomIDs.contains(roomID) || store.pendingMessages.any { it.roomID == roomID }
            return !sendingOrPending
                && store.draft(roomID).isBlank()
                && store.draftAttachments[roomID].isNullOrEmpty()
                && store.draftReplies[roomID].isNullOrBlank()
                && store.draftReferences[roomID].isNullOrEmpty()
        }
        if (!hubComposerClean()) return@LaunchedEffect
        val currentMsgs = store.messagesForRoom(roomID)
        val triggerMsg = triggerId?.let { tid -> currentMsgs.firstOrNull { it.id == tid } }
        val signpostMsg = currentMsgs.firstOrNull { it.card?.get("kind")?.string == "focus_handoff" && it.card["target_room_id"].string == targetId }
        val triggerCreatedAt = lastDetached["trigger_created_at"].string?.takeIf { it.isNotBlank() }
            ?: signpostMsg?.card?.get("trigger_created_at")?.string?.takeIf { it.isNotBlank() }
            ?: triggerMsg?.createdAt?.takeIf { it.isNotBlank() }
            ?: currentMsgs.lastOrNull { it.id in foldedIds }?.createdAt?.takeIf { it.isNotBlank() }
        fun isRemainingOwn(m: SummonMessage): Boolean =
            m.isOwn && m.foldedIntoRoomId.isNullOrBlank() && m.id !in foldedIds && m.id != triggerId
        val hasNewerOwn = when {
            triggerId != null && currentMsgs.any { it.id == triggerId } -> {
                val idx = currentMsgs.indexOfFirst { it.id == triggerId }
                currentMsgs.drop(idx + 1).any(::isRemainingOwn)
            }
            triggerCreatedAt != null -> currentMsgs.any { isRemainingOwn(it) && (it.createdAt ?: "") > triggerCreatedAt }
            signpostMsg != null -> {
                val spIdx = currentMsgs.indexOf(signpostMsg)
                if (spIdx >= 0) currentMsgs.drop(spIdx + 1).any(::isRemainingOwn) else true
            }
            else -> true
        }
        if (hasNewerOwn) return@LaunchedEffect
        if (store.room(targetId) == null) {
            store.refresh(includeRemote = false)
        }
        if (store.room(targetId) != null && hubComposerClean()) {
            store.lastFocusDetached = null
            onJumpRoom(targetId)
        }
    }
    val ui = remember(roomID) { ChatRoomUi() }
    val viewport = remember { ChatViewport() }
    val context = LocalContext.current
    val canvasScope = canvasScopeKey(store, room)
    val canvasSession: RoomCanvasSession = viewModel(key = "canvas:$roomID:$canvasScope")
    val canvas = remember(canvasSession) { RoomCanvasController(roomID, context, scope, canvasSession) }
    val chat = ChatRoomContext(store, roomID, room, scope, palette, ui, viewport)
    val timeline = chat.rememberTimeline()
    val activity = chat.rememberActivity()
    val draft = chat.readDraft()
    val ticker = chat.rememberTicker(activity)
    val editor = chat.rememberMentionEditor(draft.text)
    val listState = rememberLazyListState()
    val dragging by listState.interactionSource.collectIsDraggedAsState()
    val roomWorkState = chat.roomWorkState
    LaunchedEffect(roomWorkState?.summary?.visible) {
        if (roomWorkState?.summary?.visible == false) ui.executionsExpanded = false
    }
    val prompts = chat.rememberPrompts(timeline.visibleMessages, activity.pendingInputExecutions)
    val pickers = chat.rememberPickers()
    chat.ObserveTimeline(listState, dragging, timeline.visibleMessages)

    LaunchedEffect(canvas, store.protocolReady, store.activeRoomID, store.canvasStreamGeneration, store.canvasStreamRevoked) {
        canvas.bootstrap(store, palette.isDark)
    }
    LaunchedEffect(canvas, store.activeRoomID, ui.showDetails) {
        canvas.setDetailsVisible(store, ui.showDetails)
    }
    LaunchedEffect(canvas, palette.isDark, activeStrings) {
        canvas.updateTheme(palette.isDark)
    }
    val canvasEventSeq = store.roomCanvasEvents[roomID] ?: 0
    val initialEvent = remember(canvas) { canvasEventSeq }
    LaunchedEffect(canvas, canvasEventSeq) {
        if (canvasEventSeq != initialEvent) {
            canvas.handleStreamEvent(store, store.roomCanvasLastEventType[roomID] ?: "change")
        }
    }
    val canvasDataTick = store.roomCanvasDataTicks[roomID] ?: 0
    LaunchedEffect(canvasDataTick) {
        if (canvasDataTick > 0) canvas.notifyRoomDataChanged()
    }
    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner, canvas) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                canvas.probe(store, force = false)
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
            canvas.leaveRoom(store)
        }
    }

    val density = LocalDensity.current
    val statusBarTop = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
    val topBarClearance = statusBarTop + 62.dp
    val bottomClearance = with(density) { viewport.composerHeightPx.toDp() }.coerceAtLeast(86.dp) + 12.dp

    val hasCanvas = chat.supportsRoomCanvas() && canvas.hasCanvasFiles && canvas.current(store)
    val showingCanvas = hasCanvas && canvas.isCanvasActive
    val returning = hasCanvas && canvas.returning
    val focusManager = LocalFocusManager.current
    BackHandler(enabled = (showingCanvas || returning) && !ui.showDetails) {
        if (canvas.isCanvasActive) canvas.switchToChat(store)
    }

    fun startCanvasDesign() {
        if (!canvas.canDesign(store)) return
        val targetFile = canvas.resolvedDefaultFile(canvas.activeFile)
        if (!store.startCanvasDesignMode(roomID, targetFile)) {
            ui.localError = store.errorMessage
        } else {
            canvas.switchToChat(store)
        }
    }

    BoxWithConstraints(Modifier.fillMaxSize().clipToBounds().background(palette.background).imePadding()) {
        val totalWidth = maxWidth
        val tablet = maxWidth >= 900.dp
        val canSplit = tablet || (maxWidth >= 600.dp && maxWidth > maxHeight - topBarClearance)
        val splitWidth = when {
            !canSplit || canvas.splitChatCollapsed -> 0.dp
            tablet -> canvas.splitChatWidth.dp.coerceIn(280.dp, maxWidth - 360.dp)
            else -> (maxWidth * 0.42f).coerceIn(260.dp, 340.dp)
        }
        val showSplit = showingCanvas && splitWidth > 0.dp
        val language = LocalSummonLanguage.current
        val covered = language.preview != null || ui.showDetails || (showingCanvas && !showSplit) || (returning && !canSplit)
        val slide = canvas.slide
        val moving = hasCanvas && slide != null && !canSplit && !ui.showDetails
        val target = if (showingCanvas) 1f else 0f
        val position = remember(canvas) { Animatable(target) }
        // Only explicit navigation animates. Reading the float in layer/layout blocks
        // keeps the timeline and AndroidView out of frame-by-frame recomposition.
        val progress = remember(position, moving, target) {
            { if (moving) position.value else target }
        }
        LaunchedEffect(position, slide, moving, target) {
            if (moving) {
                position.animateTo(target, tween(220, easing = CubicBezierEasing(.2f, .72f, .25f, 1f)))
            } else position.snapTo(target)
            if (slide != null) canvas.finishSlide(slide)
        }
        val isCovered = remember(canvas, canSplit, ui, language) {
            { language.preview != null || ui.showDetails || (canvas.returning && !canSplit) || (canvas.isCanvasActive && (!canSplit || canvas.splitChatCollapsed)) }
        }
        LaunchedEffect(covered) {
            if (covered && language.preview == null) focusManager.clearFocus(force = true)
        }

        // One chat list and composer serve both full-width and split layouts.
        CompositionLocalProvider(LocalChatCovered provides isCovered) {
            if (!covered) chat.ReportVisibleMessages(listState, timeline.visibleMessages)
            Column(
                Modifier.align(Alignment.TopEnd)
                    .fillMaxHeight()
                    .width(if (showSplit) splitWidth else totalWidth)
                    .focusProperties { canFocus = !covered }
                    .then(if (covered) Modifier.clearAndSetSemantics { } else Modifier),
            ) {
                if (showSplit) {
                    Box(Modifier.height(statusBarTop + 56.dp))
                    chat.CanvasSplitChatHeader(canvas)
                }
                if (chat.isHub) chat.HubDigest(topBarClearance, onJumpRoom)
                Box(Modifier.fillMaxSize()) {
                    chat.Stream(timeline, listState, if (showSplit || chat.isHub) 8.dp else topBarClearance, bottomClearance, onJumpRoom)
                    if (!showingCanvas && chat.supportsRoomCanvas() && chat.hasAnyCanvasBanner(canvas)) {
                        chat.CanvasNoticeBanners(
                            canvas = canvas,
                            onStartDesign = ::startCanvasDesign,
                            onRevealChat = {},
                            modifier = Modifier.align(Alignment.TopCenter).padding(top = topBarClearance),
                        )
                    }
                    Column(
                        Modifier.fillMaxWidth().align(Alignment.BottomCenter),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        chat.ScrollToBottom(listState)
                        chat.ChatDock(
                            timeline.visibleMessages, listState, activity, ticker, prompts, draft, editor, pickers, onOpenModels,
                        )
                    }
                }
            }
        }
        // Shield the entire underlying chat, including the exposed part during a slide.
        if (covered && !moving) Box(Modifier.fillMaxSize().blockTouches())
        // Keep the AndroidView at a stable composition site. Only mount after the first open.
        if (hasCanvas && (showingCanvas || returning || canvas.mountedHTML != null)) {
            chat.CanvasModeScreen(
                canvas = canvas,
                visible = showingCanvas,
                progress = progress,
                totalWidth = totalWidth,
                splitWidth = splitWidth,
                canSplit = canSplit,
                onStartDesign = ::startCanvasDesign,
            )
        }
        if (moving) Box(Modifier.fillMaxSize().blockTouches())
        ChatHeader(chat, canvas, topBarClearance, activity.workingBotIDs, onBack, hasCanvas, progress)
    }
    chat.ChatDialogs(draft.references, canvas, ::startCanvasDesign)
}

internal fun Modifier.blockTouches() = pointerInput(Unit) {
    awaitPointerEventScope {
        while (true) awaitPointerEvent().changes.forEach { it.consume() }
    }
}

@Composable
private fun ChatRoomContext.ScrollToBottom(listState: LazyListState) {
    AnimatedVisibility(
        visible = !viewport.nearBottom && messages.isNotEmpty(),
        enter = fadeIn(),
        exit = fadeOut(),
    ) {
        Surface(
            shape = CircleShape,
            color = palette.glassPill,
            border = BorderStroke(0.8.dp, palette.bubbleStroke),
            shadowElevation = 2.dp,
            modifier = Modifier.padding(bottom = 8.dp).size(38.dp).clip(CircleShape).clickable {
                viewport.nearBottom = true
                scope.launch { listState.animateScrollToItem((listState.layoutInfo.totalItemsCount - 1).coerceAtLeast(0)) }
            },
        ) {
            Box(contentAlignment = Alignment.Center) {
                Icon(Icons.Filled.ExpandMore, tr("mobile.chat.scroll_latest_a11y"), tint = MaterialTheme.colorScheme.onSurface, modifier = Modifier.size(22.dp))
            }
        }
    }
}

@Composable
private fun BoxScope.ChatHeader(
    chat: ChatRoomContext,
    canvas: RoomCanvasController,
    topBarClearance: Dp,
    workingBotIDs: Set<String>,
    onBack: () -> Unit,
    hasCanvas: Boolean,
    progress: () -> Float,
) = with(chat) {
    val active = hasCanvas && canvas.isCanvasActive
    val leaving = hasCanvas && canvas.returning
    val menuAvailable = active && canvas.slide == null
    var menuOpen by remember(canvas, menuAvailable) { mutableStateOf(false) }
    Box(
        Modifier.fillMaxWidth().height(topBarClearance + 18.dp).align(Alignment.TopCenter)
            .graphicsLayer { alpha = 1f - progress() }
            .background(Brush.verticalGradient(
                0f to palette.background.copy(alpha = 0.92f),
                0.55f to palette.background.copy(alpha = 0.58f),
                1f to Color.Transparent,
            )),
    )
    Box(Modifier.fillMaxWidth().graphicsLayer { alpha = progress() }
        .background(palette.background).statusBarsPadding().height(56.dp))

    val density = LocalDensity.current
    CompositionLocalProvider(LocalDensity provides Density(density.density, density.fontScale.coerceAtMost(1.35f))) {
        RoomHeaderLayout(Modifier.statusBarsPadding()) {
                Box {
                    if (!hasCanvas) {
                        HeaderPill(onBack) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, tr("common.back"), modifier = Modifier.size(20.dp))
                        }
                    } else {
                        HeaderSide(true, progress, if (active || leaving) tr("mobile.chat.back_to_group") else tr("common.back"),
                            if (leaving) null else ({
                                if (canvas.isCanvasActive) canvas.switchToChat(store)
                                else if (!active && !canvas.returning && canvas.current(store)) onBack()
                            }))
                    }
                }
                Box {
                    if (isHub) HeaderPill({ ui.hubSheet = "history" }) {
                        HeaderActionLabel(Icons.Filled.History, tr("mobile.chat.feed_history"), tr("mobile.chat.feed_history"))
                    }
                    else if (hasCanvas) {
                        HeaderSide(false, progress, if (active) tr("mobile.canvas.options_a11y") else tr("mobile.canvas.open_a11y"),
                            when {
                                menuAvailable -> ({ if (canvas.isCanvasActive && canvas.slide == null) menuOpen = true })
                                active -> null
                                else -> ({
                                    if (!canvas.isCanvasActive) canvas.openCanvas(store, isDark = palette.isDark, navigate = true)
                                })
                            })
                        if (menuAvailable) CanvasOptionsDropdown(canvas, menuOpen) { menuOpen = false }
                    }
                }
                HeaderTitle(workingBotIDs, progress, !active && !leaving) {
                    if (!canvas.isCanvasActive && !canvas.returning) ui.showDetails = true
                }
        }
    }
}

@Composable
private fun MovingPill(description: String, onClick: (() -> Unit)?, isTitle: Boolean = false) {
    val palette = LocalSummonPalette.current
    val touch = if (onClick == null) Modifier else Modifier.clip(CircleShape).clickable(role = Role.Button, onClick = onClick)
    Box(
        Modifier.fillMaxWidth().height(48.dp).then(touch).semantics {
            contentDescription = description
            if (isTitle && onClick == null) heading()
        }, contentAlignment = Alignment.Center,
    ) {
        Surface(
            shape = CircleShape, color = palette.glassPill,
            border = BorderStroke(0.8.dp, palette.bubbleStroke), shadowElevation = 2.dp,
            modifier = Modifier.fillMaxWidth().height(44.dp),
        ) {}
    }
}

@Composable
internal fun HeaderSide(
    leading: Boolean, progress: () -> Float, description: String, onClick: (() -> Unit)?,
) {
    Layout(content = {
        MovingPill(description, onClick)
        Icon(if (leading) Icons.AutoMirrored.Filled.ArrowBack else Icons.Filled.Dashboard,
            contentDescription = null, modifier = Modifier.size(20.dp))
        Text(LocalSummonStrings.current.t(if (leading) "room.groups" else "room.canvas"), style = MaterialTheme.typography.labelLarge,
            maxLines = 1, softWrap = false, modifier = Modifier.clearAndSetSemantics { }.drawWithContent {
                val fraction = if (leading) progress() else 1f - progress()
                clipRect(right = size.width * fraction) { this@drawWithContent.drawContent() }
            })
        if (!leading) Icon(Icons.Filled.MoreHoriz, null, modifier = Modifier.size(20.dp))
    }) { children, bounds ->
        val p = progress()
        val h = 48.dp.roundToPx()
        val icon = children[1].measure(bounds)
        val label = children[2].measure(bounds.copy(maxWidth = Constraints.Infinity))
        val dots = children.getOrNull(3)?.measure(bounds)
        val expanded = h + label.width
        val fits = expanded <= bounds.maxWidth
        val slot = if (fits) expanded else h
        val fraction = if (leading) p else 1f - p
        val width = h + ((slot - h) * fraction).roundToInt()
        val pill = children[0].measure(Constraints.fixed(width, h))
        val x = if (leading) 0 else slot - width
        layout(slot, h) {
            pill.placeRelative(x, 0)
            val iconX = x + (h - icon.width) / 2
            icon.placeRelativeWithLayer(iconX, (h - icon.height) / 2) {
                alpha = if (leading) 1f else (1f - p * 2f).coerceIn(0f, 1f)
                if (leading) {
                    scaleX = 1f - 0.1f * p
                    scaleY = scaleX
                }
            }
            if (fits) label.placeRelativeWithLayer(iconX + icon.width + 4.dp.roundToPx(), (h - label.height) / 2) {
                alpha = if (leading) fraction else (1f - p * 2.4f).coerceIn(0f, 1f)
            }
            dots?.placeRelativeWithLayer(slot - (h + dots.width) / 2, (h - dots.height) / 2) {
                alpha = ((p - .42f) / .58f).coerceIn(0f, 1f)
            }
        }
    }
}

// Both modes use the room name. Center the avatar and title column as one group
// in chat mode, then return to the centered title in canvas mode.
@Composable
private fun ChatRoomContext.HeaderTitle(
    workingBotIDs: Set<String>, progress: () -> Float, interactive: Boolean, onClick: () -> Unit,
) {
    RoomHeaderTitle(title, room?.isFocus == true && !room.isArchived, directBot != null || room != null, progress, interactive, onClick) {
            if (directBot != null) {
                MemberAvatar(directBot, 24.dp, motion = workMotion(directBot.id), animated = true)
            } else if (room != null) {
                RoomAvatar(room, store.bots, 24.dp, showOutline = false, workingBotIDs = workingBotIDs, animated = !room.isArchived)
            }
    }
}

@Composable
internal fun RoomHeaderTitle(
    title: String, focus: Boolean, hasAvatar: Boolean, progress: () -> Float,
    interactive: Boolean, onClick: () -> Unit, avatarContent: @Composable () -> Unit,
) {
    val palette = LocalSummonPalette.current
    Layout(content = {
        MovingPill(if (interactive) tr("mobile.chat.header_settings_a11y", "title" to title) else title, if (interactive) onClick else null, isTitle = true)
        Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.clearAndSetSemantics { },
            style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold, lineHeight = 17.sp))
        Box(Modifier.clearAndSetSemantics { }) {
            avatarContent()
        }
        if (focus) Text(tr("room.focus_subtitle"), maxLines = 1, color = palette.textTertiary, modifier = Modifier.clearAndSetSemantics { },
            style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp, lineHeight = 12.sp))
    }) { children, bounds ->
        val p = progress()
        val h = 48.dp.roundToPx()
        val gap = 4.dp.roundToPx()
        val fullAvatar = 24.dp.roundToPx()
        val textBounds = bounds.copy(maxWidth = (bounds.maxWidth - 24.dp.roundToPx()).coerceAtLeast(0))
        val name = children[1].measure(textBounds)
        val caption = children.getOrNull(3)?.measure(textBounds)
        val textWidth = maxOf(name.width, caption?.width ?: 0)
        val size = if (hasAvatar) minOf(fullAvatar, textBounds.maxWidth - textWidth - gap) else 0
        val avatar = if (size >= 16.dp.roundToPx()) children[2].measure(Constraints.fixed(fullAvatar, fullAvatar)) else null
        val avatarScale = if (fullAvatar > 0) size.toFloat() / fullAvatar else 1f
        val inset = if (avatar == null) 0 else size + gap
        val chatWidth = textWidth + inset + 24.dp.roundToPx()
        val canvasWidth = name.width + 20.dp.roundToPx()
        val width = (chatWidth + (canvasWidth - chatWidth) * p).roundToInt()
            .coerceAtLeast(h).coerceAtMost(bounds.maxWidth)
        val pill = children[0].measure(Constraints.fixed(width, h))
        layout(width, h) {
            pill.placeRelative(0, 0)
            val textCenter = width / 2f + inset * (1f - p) / 2f
            val captionHeight = caption?.height ?: 0
            val y = (h - name.height - (captionHeight * (1f - p)).roundToInt()) / 2
            name.placeRelative((textCenter - name.width / 2f).roundToInt(), y)
            caption?.placeRelativeWithLayer((textCenter - caption.width / 2f).roundToInt(), y + name.height) { alpha = 1f - p }
            val avatarX = (textCenter - textWidth / 2f - gap - (size + fullAvatar) / 2f).roundToInt()
            avatar?.placeRelativeWithLayer(avatarX, (h - fullAvatar) / 2) {
                alpha = (1f - p * 2.6f).coerceIn(0f, 1f)
                scaleX = avatarScale * (1f - p * .65f)
                scaleY = scaleX
            }
        }
    }
}

@Composable
internal fun ChatRoomContext.HeaderPill(onClick: (() -> Unit)?, content: @Composable () -> Unit) {
    val palette = LocalSummonPalette.current
    val touch = if (onClick != null) Modifier.clip(CircleShape).clickable(onClick = onClick) else Modifier
    Box(Modifier.height(48.dp).widthIn(min = 48.dp).then(touch), contentAlignment = Alignment.Center) {
        Surface(
            shape = CircleShape, color = palette.glassPill,
            border = BorderStroke(0.8.dp, palette.bubbleStroke), shadowElevation = 2.dp,
            modifier = Modifier.height(44.dp).widthIn(min = 44.dp),
        ) {
            Row(
                Modifier.padding(horizontal = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterHorizontally),
            ) { content() }
        }
    }
}

@Composable
internal fun HeaderActionLabel(icon: ImageVector, description: String, text: String) {
    Layout(content = {
        Icon(icon, description, modifier = Modifier.size(20.dp))
        Text(text, style = MaterialTheme.typography.labelLarge, maxLines = 1)
    }) { children, bounds ->
        val symbol = children.first().measure(bounds.copy(minWidth = 0, minHeight = 0))
        val gap = 4.dp.roundToPx()
        val available = bounds.maxWidth - symbol.width - gap
        val label = if (children[1].maxIntrinsicWidth(bounds.maxHeight) <= available) {
            children[1].measure(bounds.copy(minWidth = 0, minHeight = 0, maxWidth = available))
        } else null
        val h = maxOf(symbol.height, label?.height ?: 0)
        layout(symbol.width + (label?.let { gap + it.width } ?: 0), h) {
            symbol.placeRelative(0, (h - symbol.height) / 2)
            label?.placeRelative(symbol.width + gap, (h - label.height) / 2)
        }
    }
}


@Composable
private fun ChatRoomContext.ChatDialogs(references: List<SummonReference>, canvas: RoomCanvasController, onDesign: () -> Unit) {
    if (ui.showDetails) {
        BackHandler { ui.showDetails = false }
        Surface(Modifier.fillMaxSize(), color = palette.background) {
            RoomDetailsScreen(store, roomID, onBack = { ui.showDetails = false }, canvasActions = {
                if (supportsRoomCanvas()) CanvasSettings(canvas, onDesign)
            })
        }
    }
    if (ui.showReferences) SummonReferencePicker(store, roomID, onSelect = { ref ->
        if (ref !in references) store.setDraftReferences(references + ref, roomID)
        ui.showReferences = false
    }, onDismiss = { ui.showReferences = false })
    if (ui.showSpeedSheet) {
        RoomSpeedSheet(onDismiss = { ui.showSpeedSheet = false })
    }
    if (ui.confirmStopRoom) StopRoomDialog()
    ui.confirmStopTask?.let { taskToStop ->
        val isIdleWaiting = isAndroidIdleWaitingTask(taskToStop)
        AlertDialog(
            onDismissRequest = { ui.confirmStopTask = null },
            title = { Text(if (isIdleWaiting) tr("mobile.protect.task_stop.close_title") else tr("mobile.protect.task_stop.cancel_title")) },
            text = {
                Text(
                    if (isIdleWaiting) tr("mobile.protect.task_stop.close_body", "title" to taskToStop.title)
                    else tr("mobile.protect.task_stop.cancel_body", "title" to taskToStop.title)
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    val target = taskToStop
                    ui.confirmStopTask = null
                    scope.launch {
                        runCatching { store.stopRoomTask(roomID, target.id) }
                            .onFailure { ui.localError = it.localizedMessage }
                    }
                }) { Text(if (isIdleWaiting) tr("mobile.protect.task_stop.close_short") else tr("mobile.protect.task_stop.cancel_item"), color = Color(0xFFE53935)) }
            },
            dismissButton = {
                TextButton(onClick = { ui.confirmStopTask = null }) { Text(tr("mobile.protect.task_stop.back")) }
            },
        )
    }
}

@Composable
private fun ChatRoomContext.StopRoomDialog() {
    val hasWakeups = roomWorkState?.activeWakeups?.isNotEmpty() == true
    AlertDialog(
        onDismissRequest = { ui.confirmStopRoom = false },
        title = { Text(tr("protect.room.stop.title")) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(tr("mobile.protect.task_stop.room_body"))
                if (hasWakeups) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .clickable { ui.stopRoomPauseWakeups = !ui.stopRoomPauseWakeups }
                            .padding(vertical = 2.dp),
                    ) {
                        Checkbox(
                            checked = ui.stopRoomPauseWakeups,
                            onCheckedChange = { ui.stopRoomPauseWakeups = it },
                        )
                        Text(tr("mobile.protect.task_stop.also_pause_reminders"), style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = {
                val pause = if (hasWakeups) ui.stopRoomPauseWakeups else true
                ui.confirmStopRoom = false
                ui.executionsExpanded = false
                scope.launch {
                    runCatching { store.stopRoom(roomID, pauseWakeups = pause) }
                        .onFailure { ui.localError = it.localizedMessage }
                }
            }) { Text(tr("protect.room.stop.trigger_all"), color = Color(0xFFE53935)) }
        },
        dismissButton = {
            TextButton(onClick = { ui.confirmStopRoom = false }) { Text(tr("protect.room.stop.cancel")) }
        },
    )
}

@Composable
internal fun RoomHeaderLayout(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Layout(content = content, modifier = modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 4.dp)) { children, bounds ->
            val width = bounds.maxWidth
            val h = 48.dp.roundToPx()
            val side = Constraints(maxWidth = maxOf(h, width * 3 / 10), maxHeight = h)
            val start = children[0].measure(side)
            val end = children[1].measure(side)
            // The side slots report their expanded endpoint, independent of progress.
            val margin = maxOf(start.width, end.width) + 6.dp.roundToPx()
            val center = children[2].measure(side.copy(maxWidth = (width - 2 * margin).coerceAtLeast(0)))
            layout(width, h) {
                start.placeRelative(0, (h - start.height) / 2)
                end.placeRelative(width - end.width, (h - end.height) / 2)
                center.placeRelative((width - center.width) / 2, (h - center.height) / 2)
            }
        }
}
