package org.lin0.relay

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch

internal data class ChatTimeline(
    val visibleMessages: List<SummonMessage>,
    val handoffsByTask: Map<String, List<SummonTaskHandoff>>,
    val lastBotMsgIdByTask: Map<String, String>,
    val lastAvatarBySender: Map<String, String>,
)

@Composable
internal fun ChatRoomContext.rememberTimeline(): ChatTimeline {
    val handoffsByTask = remember(roomTasks, messages) {
        buildMap<String, List<SummonTaskHandoff>> {
            for (task in roomTasks) {
                if (task.handoffs.isNotEmpty()) put(task.id, task.handoffs)
            }
            for (m in messages) {
                val tid = m.taskId
                val det = m.trimmedDetails
                if (m.isInternalOnly && !tid.isNullOrBlank() && det != null) {
                    val existing = this[tid].orEmpty()
                    if (existing.none { it.id == m.id }) {
                        put(tid, existing + SummonTaskHandoff(id = m.id, senderId = m.senderId, details = det, createdAt = m.createdAt))
                    }
                }
            }
        }
    }
    val visibleMessages = remember(messages, isHub) {
        val foldedBySignpost = if (isHub) {
            messages.flatMap { it.card?.takeIf { c -> c["kind"].string == "focus_handoff" }?.get("folded_message_ids")?.array.orEmpty().mapNotNull { id -> id.string } }.toSet()
        } else emptySet()
        messages.filter { msg ->
            if (msg.isInternalOnly) false
            else if (!msg.foldedIntoRoomId.isNullOrBlank() || msg.id in foldedBySignpost) false
            else if (isHub && isLegacySupersededHubCard(msg)) false
            else if (isHub && msg.card?.get("kind")?.string in setOf("relay", "reminder", "mandate", "speed_advice")) false
            else true
        }
    }
    val lastBotMsgIdByTask = remember(visibleMessages) {
        buildMap<String, String> {
            for (m in visibleMessages) {
                val tid = m.taskId
                if (!tid.isNullOrBlank() && !m.isOwn) put(tid, m.id)
            }
        }
    }
    val lastAvatarBySender = remember(visibleMessages) { lastVisibleAvatars(visibleMessages) }
    return ChatTimeline(
        visibleMessages, handoffsByTask, lastBotMsgIdByTask, lastAvatarBySender,
    )
}

private fun lastVisibleAvatars(visibleMessages: List<SummonMessage>): Map<String, String> =
    buildMap<String, String> {
        visibleMessages.forEachIndexed { idx, msg ->
            if (msg.isOwn || msg.card != null) return@forEachIndexed
            val prev = if (idx > 0) visibleMessages[idx - 1] else null
            val curInst = parseSummonDate(msg.createdAt)
            val prevInst = parseSummonDate(prev?.createdAt)
            val gap = if (curInst != null && prevInst != null) curInst.epochSecond - prevInst.epochSecond else null
            val showDivider = idx == 0 || (gap != null && gap >= 300L)
            val isGrouped = !showDivider && prev?.card == null && prev?.senderId == msg.senderId && (gap == null || gap in 0L..120L)
            if (!isGrouped) put(msg.senderId, msg.id)
        }
    }

@Composable
internal fun ChatRoomContext.ObserveTimeline(listState: LazyListState, dragging: Boolean, visibleMessages: List<SummonMessage>) {
    LaunchedEffect(roomID) { store.selectRoom(roomID) }
    DisposableEffect(roomID) {
        onDispose { store.deactivateRoom(roomID) }
    }
    LaunchedEffect(visibleMessages.lastOrNull()?.stableListID, ui.sentRevision) {
        val last = listState.layoutInfo.totalItemsCount - 1
        if (viewport.nearBottom && last >= 0) listState.animateScrollToItem(last)
    }
    LaunchedEffect(dragging, listState.canScrollForward) {
        if (dragging || !listState.canScrollForward) viewport.nearBottom = !listState.canScrollForward
    }
    LaunchedEffect(roomID) {
        snapshotFlow { listState.layoutInfo.let { Triple(it.viewportEndOffset, it.totalItemsCount, it.visibleItemsInfo.lastOrNull()?.size) } }
            .distinctUntilChanged().collect {
                if (viewport.nearBottom && !listState.isScrollInProgress && listState.layoutInfo.totalItemsCount > 0) {
                    listState.scrollToItem(listState.layoutInfo.totalItemsCount - 1)
                }
            }
    }
}

@Composable
internal fun ChatRoomContext.ReportVisibleMessages(listState: LazyListState, visibleMessages: List<SummonMessage>) {
    val context = store.visibilityContext(roomID) ?: return
    key(context) {
        val covered = LocalChatCovered.current
        LaunchedEffect(roomID, visibleMessages, covered) {
            val byKey = visibleMessages.associateBy { it.stableListID }
            snapshotFlow { listState.isScrollInProgress to listState.layoutInfo.visibleItemsInfo.map { it.key } }
                .distinctUntilChanged()
                .collect {
                    delay(600L)
                    if (covered() || listState.isScrollInProgress) return@collect
                    val settledKeys = listState.layoutInfo.visibleItemsInfo.mapNotNull { it.key as? String }
                    if (context != store.visibilityContext(roomID)) return@collect
                    val settledMsgs = settledKeys.mapNotNull { byKey[it] }.filter { msg ->
                        msg.roomId == roomID && (!msg.isOwn || store.room(roomID)?.lastMessage?.id == msg.id ||
                            store.messageHistory[roomID].orEmpty().any { it.id == msg.id })
                    }
                    val metas = settledMsgs
                        .flatMap { it.effectiveDeliveryMetas }
                        .distinctBy { "${it.resultId}:v${it.resultRevision}" }
                    val visibleMsgs = settledMsgs.filterNot { it.card?.get("kind")?.string == "focus_handoff" }
                    val maxSeq = visibleMsgs.mapNotNull { it.sequence }.maxOrNull()
                    if (!covered() && (metas.isNotEmpty() || (maxSeq != null && maxSeq > 0))) {
                        store.reportVisibilitySnapshot(roomID, lastReadSeq = maxSeq, visibleResults = metas)
                    }
                }
        }
    }
}

private fun Modifier.chatEdgeFade(topBarClearance: Dp, bottomClearance: Dp): Modifier =
    this
        .graphicsLayer(compositingStrategy = CompositingStrategy.Offscreen)
        .drawWithContent {
            drawContent()
            val topFadePx = (topBarClearance + 22.dp).toPx().coerceAtMost(size.height * 0.35f)
            if (topFadePx > 1f) {
                drawRect(
                    brush = Brush.verticalGradient(
                        0f to Color.Transparent,
                        0.55f to Color.Black.copy(alpha = 0.28f),
                        1f to Color.Black,
                        startY = 0f,
                        endY = topFadePx,
                    ),
                    size = androidx.compose.ui.geometry.Size(size.width, topFadePx),
                    blendMode = BlendMode.DstIn,
                )
            }
            val bottomFadePx = (bottomClearance + 26.dp).toPx().coerceAtMost(size.height * 0.42f)
            if (bottomFadePx > 1f) {
                val startY = (size.height - bottomFadePx).coerceAtLeast(0f)
                drawRect(
                    brush = Brush.verticalGradient(
                        0f to Color.Black,
                        0.38f to Color.Black.copy(alpha = 0.35f),
                        0.72f to Color.Black.copy(alpha = 0.08f),
                        1f to Color.Transparent,
                        startY = startY,
                        endY = size.height,
                    ),
                    topLeft = androidx.compose.ui.geometry.Offset(0f, startY),
                    size = androidx.compose.ui.geometry.Size(size.width, size.height - startY),
                    blendMode = BlendMode.DstIn,
                )
            }
        }

@Composable
internal fun ChatRoomContext.Stream(
    timeline: ChatTimeline,
    listState: LazyListState,
    topBarClearance: Dp,
    bottomClearance: Dp,
    onJumpRoom: ((String) -> Unit)?,
) {
    val visibleMessages = timeline.visibleMessages
    LazyColumn(
        state = listState,
        modifier = Modifier.fillMaxSize().chatEdgeFade(topBarClearance, bottomClearance),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = topBarClearance + 8.dp, bottom = bottomClearance),
    ) {
        if (visibleMessages.isEmpty() && !store.isLoading) {
            item {
                Text(
                if (isHub) "Summon\n" + tr("composer.placeholder_hub") else tr("room.start_chat") + "\n" + tr("mobile.chat.empty_send_to", "name" to title),
                    color = palette.textSecondary,
                    modifier = Modifier.padding(top = 70.dp, start = 4.dp),
                )
            }
        }
        if (store.canLoadOlder(roomID)) {
            item {
                TextButton(onClick = { scope.launch { store.loadRoom(roomID, older = true) } }, enabled = store.protocolReady) {
                    Text(tr("chat.older_messages"))
                }
            }
        }
        itemsIndexed(visibleMessages, key = { _, it -> it.stableListID }) { index, message ->
            StreamRow(timeline, index, message, onJumpRoom)
        }
    }
}

@Composable
private fun ChatRoomContext.StreamRow(
    timeline: ChatTimeline,
    index: Int,
    message: SummonMessage,
    onJumpRoom: ((String) -> Unit)?,
) {
    val visibleMessages = timeline.visibleMessages
    val handoffsByTask = timeline.handoffsByTask
    val lastBotMsgIdByTask = timeline.lastBotMsgIdByTask
    val lastAvatarBySender = timeline.lastAvatarBySender
    val previous = if (index > 0) visibleMessages[index - 1] else null
    val currentInstant = parseSummonDate(message.createdAt)
    val prevInstant = parseSummonDate(previous?.createdAt)
    val gapSeconds = if (currentInstant != null && prevInstant != null) currentInstant.epochSecond - prevInstant.epochSecond else null
    val showTimeDivider = index == 0 || (gapSeconds != null && gapSeconds >= 300L)
    val grouped = !showTimeDivider && message.card == null && previous?.card == null && previous?.senderId == message.senderId && (gapSeconds == null || gapSeconds in 0L..120L)
    if (showTimeDivider) {
        val label = formatSummonDividerTime(message.createdAt)
        if (label.isNotEmpty()) {
            Box(
                Modifier.fillMaxWidth().padding(top = if (index == 0) 4.dp else 18.dp, bottom = 12.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(label, style = MaterialTheme.typography.labelSmall, color = palette.textTertiary)
            }
        }
    } else {
        Spacer(Modifier.height(if (grouped) 6.dp else 14.dp))
    }
    val msgTaskId = message.taskId
    val attachedHandoffs = if (!msgTaskId.isNullOrBlank() && lastBotMsgIdByTask[msgTaskId] == message.id) {
        handoffsByTask[msgTaskId].orEmpty()
    } else emptyList()
    val card = message.card
    if (card != null) {
        HubCardRow(
            store = store,
            roomID = roomID,
            message = message,
            card = card,
            onReply = { store.setDraftReply(message.id, roomID) },
            onJumpRoom = onJumpRoom,
        )
    } else {
        MessageRow(
            store = store,
            roomID = roomID,
            message = message,
            previousId = previous?.id,
            grouped = grouped,
            attachedHandoffs = attachedHandoffs,
            isLatestAvatarForSender = lastAvatarBySender[message.senderId] == message.id,
            onReply = { store.setDraftReply(message.id, roomID) },
        )
    }
}
