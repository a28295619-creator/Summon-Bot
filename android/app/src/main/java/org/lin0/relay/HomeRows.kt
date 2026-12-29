package org.lin0.relay

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.PushPin
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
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
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.roundToInt

@Composable
internal fun HomeEntryAvatar(
    entry: HomeEntry,
    bots: List<SummonBot>,
    size: Dp,
    background: Color = LocalSummonPalette.current.background,
) {
    val store = LocalSummonStore.current
    val sameNode = entry.nodeId.isEmpty() || entry.nodeId == store?.activeNodeID
    val workingIDs = if (sameNode && store?.isConnected == true && !entry.room.isArchived) {
        store.workingBotIDsForRoom(entry.room.id)
    } else emptySet()
    RoomAvatar(
        entry.room,
        bots,
        size,
        background = background,
        workingBotIDs = workingIDs,
        animated = sameNode && !entry.room.isArchived,
    )
}

@Composable
internal fun UnreadCrimsonBadge(
    count: Int,
    modifier: Modifier = Modifier,
    accentColor: Color? = null,
    cutoutColor: Color? = null,
    large: Boolean = false,
) {
    val palette = LocalSummonPalette.current
    val fillColor = accentColor ?: if (palette.isDark) Color(0xFFFF453A) else Color(0xFFE53535)
    if (count > 0) {
        val cutout = if (cutoutColor != null) (if (large) 2.5.dp else 2.dp) else 0.dp
        val height = (if (large) 21.dp else 18.dp) + cutout * 2
        val borderMod = if (cutoutColor != null) Modifier.border(cutout, cutoutColor, CircleShape) else Modifier
        Box(
            modifier
                .defaultMinSize(minWidth = height, minHeight = height)
                .clip(CircleShape)
                .background(fillColor)
                .then(borderMod)
                .padding(horizontal = (if (large) 6.dp else 5.dp) + cutout),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                if (count > 99) uiNumber(99) + "+" else uiNumber(count),
                color = Color.White,
                fontSize = if (large) 11.sp else 10.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
            )
        }
    } else {
        val cutout = if (cutoutColor != null) (if (large) 2.5.dp else 1.5.dp) else 0.dp
        val size = (if (large) 11.5.dp else 8.5.dp) + cutout * 2
        val borderMod = if (cutoutColor != null) Modifier.border(cutout, cutoutColor, CircleShape) else Modifier
        Box(
            modifier
                .size(size)
                .clip(CircleShape)
                .background(fillColor)
                .then(borderMod),
        )
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun HomeConversationRow(
    entry: HomeEntry,
    bots: List<SummonBot>,
    isPinned: Boolean,
    allowPin: Boolean = true,
    isSwipedOpen: Boolean,
    onSwipeOpenChanged: (Boolean) -> Unit,
    onClick: () -> Unit,
    onLongClick: () -> Unit,
    onTogglePin: () -> Unit,
    onHide: () -> Unit,
    sampleOnly: Boolean = false,
) {
    val palette = LocalSummonPalette.current
    val isDark = LocalSummonIsDark.current
    val density = LocalDensity.current
    val revealWidthPx = with(density) { (if (allowPin) 124.dp else 68.dp).toPx() }
    var dragOffset by remember(entry.key) { mutableFloatStateOf(0f) }
    var isDragging by remember(entry.key) { mutableStateOf(false) }

    LaunchedEffect(isSwipedOpen) {
        if (!isDragging) {
            dragOffset = if (isSwipedOpen) -revealWidthPx else 0f
        }
    }

    val animatedOffset by animateFloatAsState(
        targetValue = dragOffset,
        animationSpec = spring(dampingRatio = 0.85f, stiffness = 420f),
        label = "rowSwipeOffset",
    )
    val currentOffset = if (isDragging) dragOffset else animatedOffset

    Box(Modifier.fillMaxWidth()) {
        if (currentOffset < -1f) {
            SwipeButtons(isDark, isPinned, allowPin, onTogglePin, onHide)
        }

        Row(
            Modifier
                .fillMaxWidth()
                .offset { IntOffset(currentOffset.roundToInt(), 0) }
                .background(palette.background)
                .pointerInput(entry.key, revealWidthPx, sampleOnly) {
                    if (sampleOnly) return@pointerInput
                    fun settleDrag() {
                        isDragging = false
                        val shouldOpen = dragOffset < -revealWidthPx * 0.42f
                        dragOffset = if (shouldOpen) -revealWidthPx else 0f
                        onSwipeOpenChanged(shouldOpen)
                    }
                    detectHorizontalDragGestures(
                        onDragStart = { isDragging = true },
                        onHorizontalDrag = { _, dragAmount ->
                            dragOffset = (dragOffset + dragAmount).coerceIn(-revealWidthPx, 0f)
                        },
                        onDragEnd = ::settleDrag,
                        onDragCancel = ::settleDrag,
                    )
                }
                .combinedClickable(
                    enabled = !sampleOnly,
                    onClick = {
                        if (isSwipedOpen || dragOffset < -8f) {
                            dragOffset = 0f
                            onSwipeOpenChanged(false)
                        } else {
                            onClick()
                        }
                    },
                    onLongClick = {
                        dragOffset = 0f
                        onSwipeOpenChanged(false)
                        onLongClick()
                    },
                )
                .padding(horizontal = 20.dp, vertical = 15.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            ConversationSummary(entry, bots)
        }
    }
}

@Composable
private fun BoxScope.SwipeButtons(
    isDark: Boolean, isPinned: Boolean, allowPin: Boolean, onTogglePin: () -> Unit, onHide: () -> Unit,
) {
    Row(
        Modifier.align(Alignment.CenterEnd).padding(end = 20.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        if (allowPin) {
            Surface(
                shape = CircleShape,
                color = if (isDark) Color(0xFF565A63) else Color(0xFFA6AAB3),
                modifier = Modifier.size(46.dp).clip(CircleShape).clickable(onClick = onTogglePin),
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        Icons.Filled.PushPin,
                        if (isPinned) tr("room.unpin") else tr("room.pinned"),
                        tint = Color.White,
                        modifier = Modifier.size(20.dp),
                    )
                }
            }
        }
        Surface(
            shape = CircleShape,
            color = Color(0xFFE53935),
            modifier = Modifier.size(46.dp).clip(CircleShape).clickable(onClick = onHide),
        ) {
            Box(contentAlignment = Alignment.Center) {
                Icon(
                    Icons.Filled.VisibilityOff,
                    tr("mobile.home.hide"),
                    tint = Color.White,
                    modifier = Modifier.size(20.dp),
                )
            }
        }
    }
}

@Composable
private fun RowScope.ConversationSummary(entry: HomeEntry, bots: List<SummonBot>) {
    val palette = LocalSummonPalette.current
    Box {
        HomeEntryAvatar(entry, bots, 52.dp)
        if (entry.isWorking) {
            Box(
                Modifier.align(Alignment.BottomEnd)
                    .size(11.dp)
                    .clip(CircleShape)
                    .background(palette.warn)
                    .border(2.dp, palette.background, CircleShape),
            )
        }
    }
    Spacer(Modifier.width(15.dp))
    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(
                entry.title,
                style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.SemiBold),
                modifier = Modifier.weight(1f),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            entry.room.pendingPrompt?.takeIf { !entry.room.isArchived }?.let { pending ->
                Spacer(Modifier.width(6.dp))
                Surface(
                    shape = CircleShape,
                    color = if (pending.isStrongConfirm) Color(0xFFEA580C) else Color(0x33F59E0B),
                ) {
                    Text(
                        if (pending.isStrongConfirm) tr("room.pending_confirm") else tr("activity.awaiting_reply"),
                        color = if (pending.isStrongConfirm) Color.White else Color(0xFFD97706),
                        style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Bold),
                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                        maxLines = 1,
                    )
                }
            }
            if (entry.timestamp.isNotEmpty()) {
                Spacer(Modifier.width(8.dp))
                Text(entry.timestamp, color = palette.textTertiary, style = MaterialTheme.typography.labelSmall)
            }
        }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                entry.preview,
                color = if (entry.isWorking) palette.warn else palette.textSecondary,
                style = MaterialTheme.typography.bodySmall,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            if (entry.room.hasUnreadMessages) {
                UnreadCrimsonBadge(count = entry.room.unreadCount)
            }
        }
    }
}
