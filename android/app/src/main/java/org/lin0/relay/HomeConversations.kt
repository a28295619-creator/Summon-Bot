package org.lin0.relay

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Archive
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.WifiOff
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch

private fun Modifier.listEdgeFade(topClearance: Dp, bottomClearance: Dp): Modifier =
    this
        .fillMaxSize()
        .graphicsLayer(compositingStrategy = CompositingStrategy.Offscreen)
        .drawWithContent {
            drawContent()
            val topFadePx = (topClearance + 18.dp).toPx().coerceAtMost(size.height * 0.30f)
            if (topFadePx > 1f) {
                drawRect(
                    brush = Brush.verticalGradient(
                        0f to Color.Transparent,
                        0.55f to Color.Black.copy(alpha = 0.32f),
                        1f to Color.Black,
                        startY = 0f,
                        endY = topFadePx,
                    ),
                    size = androidx.compose.ui.geometry.Size(size.width, topFadePx),
                    blendMode = BlendMode.DstIn,
                )
            }
            val bottomFadePx = (bottomClearance + 20.dp).toPx().coerceAtMost(size.height * 0.35f)
            if (bottomFadePx > 1f) {
                val startY = (size.height - bottomFadePx).coerceAtLeast(0f)
                drawRect(
                    brush = Brush.verticalGradient(
                        0f to Color.Black,
                        0.38f to Color.Black.copy(alpha = 0.35f),
                        0.74f to Color.Black.copy(alpha = 0.08f),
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
internal fun HomeContext.Conversations(
    sections: HomeSections, topClearance: Dp, bottomClearance: Dp, onOpenNewGroup: () -> Unit,
) {
    val allEntries = sections.allEntries
    val filteredEntries = sections.filteredEntries
    val trimmedQuery = sections.trimmedQuery
    val hubEntry = sections.hubEntry
    val pinnedEntries = sections.pinnedEntries
    LazyColumn(
        modifier = Modifier.listEdgeFade(topClearance, bottomClearance),
        contentPadding = PaddingValues(top = topClearance + 8.dp, bottom = bottomClearance + 14.dp),
    ) {
        if (store.hubNodes.size > 1 || store.offlineNodes.isNotEmpty()) {
            item(key = "hub-nodes") { NodeFilter() }
        }
        item(key = "status") { ConnectionStatus() }
        if (hubEntry != null) {
            item(key = "summon-hub-anchor") { HubAnchor(hubEntry) }
        }
        if (sections.focusEntries.isNotEmpty()) {
            item(key = "summon-focus-section") { FocusNotesSection(sections.focusEntries) }
        }
        if (pinnedEntries.isNotEmpty()) {
            item(key = "pinned-shelf") { PinnedShelf(pinnedEntries) }
        }
        if (trimmedQuery.isNotEmpty()) {
            items(filteredEntries, key = { it.key }) { entry -> Conversation(entry) }
        } else {
            folders(this@Conversations, sections)
        }
        if (allEntries.isEmpty() && sections.assistantRooms.isEmpty() && !store.isLoading && store.protocolReady) {
            item(key = "empty-workspace") {
                Column(Modifier.fillMaxWidth().padding(top = 80.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("你的工作空间", style = MaterialTheme.typography.titleLarge)
                    Text(if (store.errorMessage == null) "点右上角 +，说出你想建的群，立即组建专属团队。" else "暂时无法获取记录，请检查服务连接。", color = palette.textSecondary, modifier = Modifier.padding(16.dp))
                    Button(onClick = onOpenNewGroup) { Text("新建群聊") }
                    TextButton(onClick = { openSheet(HomeSheet.Settings) }) { Text("连接设置") }
                }
            }
        } else if (filteredEntries.isEmpty() && trimmedQuery.isNotEmpty()) {
            item(key = "empty-search") {
                Text("没有与“$trimmedQuery”匹配的结果", modifier = Modifier.padding(24.dp), color = palette.textSecondary)
            }
        }
    }
}

@Composable
private fun HomeContext.NodeFilter() {
    Row(
        Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 6.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        val allSelected = store.filterNodeID == null
        Surface(
            shape = CircleShape,
            color = if (allSelected) MaterialTheme.colorScheme.onSurface else palette.surface,
            modifier = Modifier.clickable { store.filterNodeID = null },
        ) {
            Text(
                "全部 ${store.onlineNodes.size}",
                color = if (allSelected) palette.background else MaterialTheme.colorScheme.onSurface,
                style = MaterialTheme.typography.labelMedium,
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
            )
        }
        for (node in store.onlineNodes) {
            val selected = store.filterNodeID == node.id
            Surface(
                shape = CircleShape,
                color = if (selected) MaterialTheme.colorScheme.onSurface else palette.surface,
                modifier = Modifier.clickable { store.filterNodeID = node.id },
            ) {
                Text(
                    "● ${node.name}",
                    color = if (selected) palette.background else MaterialTheme.colorScheme.onSurface,
                    style = MaterialTheme.typography.labelMedium,
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                )
            }
        }
        for (node in store.offlineNodes) {
            Surface(
                shape = CircleShape,
                color = palette.surface.copy(alpha = 0.55f),
            ) {
                Text(
                    "${node.name} · 离线",
                    color = palette.textSecondary,
                    style = MaterialTheme.typography.labelMedium,
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                )
            }
        }
    }
}

@Composable
private fun HomeContext.ConnectionStatus() {
    if (store.isLoading && store.bots.isEmpty()) {
        Row(Modifier.fillMaxWidth().padding(top = 24.dp), horizontalArrangement = Arrangement.Center) {
            CircularProgressIndicator(); Spacer(Modifier.width(8.dp)); Text("正在打开工作空间…")
        }
    }
    store.protocolNotice?.let { notice ->
        Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp)) {
            Text(notice, color = palette.warn)
            Row {
                TextButton(onClick = { scope.launch { store.refresh() } }) { Text("重新连接") }
                if (store.needsClientUpdate) TextButton(onClick = { openSheet(HomeSheet.Settings) }) { Text("客户端更新") }
            }
        }
    }
    store.errorMessage?.let { error ->
        Row(Modifier.padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(error, color = palette.warn, modifier = Modifier.weight(1f))
            TextButton(onClick = { scope.launch { store.refresh() } }) { Text("重连") }
        }
    } ?: run {
        if (!store.isConnected && store.bots.isNotEmpty()) {
            Row(Modifier.padding(20.dp, 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.WifiOff, null, tint = palette.textSecondary)
                Spacer(Modifier.width(8.dp))
                Text("已显示本机记录，正在连接…", color = palette.textSecondary, style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun HomeContext.HubAnchor(hubEntry: HomeEntry) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = palette.surface,
        border = BorderStroke(0.7.dp, palette.hairline),
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 6.dp)
            .clip(RoundedCornerShape(16.dp))
            .combinedClickable(
                onClick = { openEntry(hubEntry) },
                onLongClick = { ui.detailsTarget = HomeDetailsTarget.Room(hubEntry.roomId) },
            ),
    ) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            HomeEntryAvatar(hubEntry, store.bots, 48.dp)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        hubEntry.title,
                        style = MaterialTheme.typography.titleMedium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    hubEntry.room.pendingPrompt?.takeIf { !hubEntry.room.isArchived }?.let { pending ->
                        Surface(
                            shape = CircleShape,
                            color = if (pending.isStrongConfirm) Color(0xFFEA580C) else Color(0x33F59E0B),
                        ) {
                            Text(
                                if (pending.isStrongConfirm) "待确认" else "等你回复",
                                color = if (pending.isStrongConfirm) Color.White else Color(0xFFD97706),
                                style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Bold),
                                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                                maxLines = 1,
                            )
                        }
                    }
                    if (hubEntry.timestamp.isNotEmpty()) {
                        Text(hubEntry.timestamp, style = MaterialTheme.typography.labelSmall, color = palette.textTertiary)
                    }
                    if (hubEntry.room.hasUnreadMessages) {
                        UnreadCrimsonBadge(count = hubEntry.room.unreadCount)
                    }
                }
                Text(
                    hubEntry.preview,
                    style = MaterialTheme.typography.bodySmall,
                    color = if (hubEntry.isWorking) palette.warn else palette.textSecondary,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

@Composable
private fun HomeContext.FocusNotesSection(focusEntries: List<HomeEntry>) {
    val open = ui.focusDropdownOpen
    val canExpandAll = open && focusEntries.size > 2
    val expandedAll = ui.focusExpandedAll
    val isWindowed = canExpandAll && !expandedAll
    val anyRunning = focusEntries.any { it.isWorking }
    val anyConfirm = focusEntries.any { it.room.pendingPrompt?.isStrongConfirm == true }
    val anyReply = !anyConfirm && focusEntries.any { it.room.pendingPrompt != null }
    val anyUnread = focusEntries.any { it.room.hasUnreadMessages }
    val totalFocusUnread = focusEntries.sumOf { it.room.unreadCount }

    Column(Modifier.fillMaxWidth().padding(top = 4.dp, bottom = 6.dp)) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Row(
                Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .clickable { ui.focusDropdownOpen = !ui.focusDropdownOpen }
                    .padding(vertical = 3.dp, horizontal = 2.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                if (anyRunning) {
                    Box(Modifier.size(6.5.dp).clip(CircleShape).background(palette.ok))
                }
                Text(
                    "轻量对话",
                    style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold),
                    color = palette.textSecondary,
                )
                Surface(
                    shape = CircleShape,
                    color = if (anyRunning) palette.ok.copy(alpha = 0.14f) else palette.surface,
                ) {
                    Text(
                        "${focusEntries.size}",
                        style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold),
                        color = if (anyRunning) palette.ok else palette.textSecondary,
                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 1.dp),
                    )
                }
                Icon(
                    Icons.Filled.ExpandMore,
                    contentDescription = if (open) "收起轻量对话" else "展开轻量对话",
                    tint = palette.textTertiary,
                    modifier = Modifier.size(16.dp).rotate(if (open) 0f else -90f),
                )
            }

            Spacer(Modifier.weight(1f))

            if (!open) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                    if (anyConfirm || anyReply) {
                        Surface(
                            shape = CircleShape,
                            color = if (anyConfirm) Color(0xFFEA580C) else Color(0x33F59E0B),
                        ) {
                            Text(
                                if (anyConfirm) "待确认" else "等你回复",
                                color = if (anyConfirm) Color.White else Color(0xFFD97706),
                                style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Bold),
                                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                            )
                        }
                    }
                    if (anyUnread) {
                        UnreadCrimsonBadge(
                            count = totalFocusUnread,
                            accentColor = if (anyConfirm) Color(0xFFEA580C) else null,
                        )
                    }
                }
            } else if (canExpandAll) {
                Surface(
                    shape = CircleShape,
                    color = if (expandedAll) palette.surface else palette.surfaceElevated.copy(alpha = 0.85f),
                    border = if (expandedAll) null else BorderStroke(0.7.dp, palette.hairline),
                    modifier = Modifier.clip(CircleShape).clickable { ui.focusExpandedAll = !ui.focusExpandedAll },
                ) {
                    Text(
                        if (expandedAll) "收起" else "展开全部",
                        style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Medium),
                        color = if (expandedAll) MaterialTheme.colorScheme.onSurface else palette.textSecondary,
                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp),
                    )
                }
            }
        }

        if (open) {
            if (isWindowed) {
                val scrollState = rememberScrollState()
                val fontScale = LocalDensity.current.fontScale.coerceIn(0.9f, 1.6f)
                val windowHeight = (188f * fontScale).dp
                Box(
                    Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp)
                        .height(windowHeight),
                ) {
                    Column(
                        Modifier
                            .fillMaxSize()
                            .verticalScroll(scrollState)
                            .padding(top = 2.dp, end = 3.dp, bottom = 12.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        focusEntries.forEach { focus -> FocusNoteCard(focus) }
                    }
                    if (scrollState.canScrollBackward) {
                        Box(
                            Modifier
                                .fillMaxWidth()
                                .height(16.dp)
                                .align(Alignment.TopCenter)
                                .background(Brush.verticalGradient(listOf(palette.background, Color.Transparent))),
                        )
                    }
                    if (scrollState.canScrollForward) {
                        Box(
                            Modifier
                                .fillMaxWidth()
                                .height(28.dp)
                                .align(Alignment.BottomCenter)
                                .background(
                                    Brush.verticalGradient(
                                        listOf(Color.Transparent, palette.background.copy(alpha = 0.72f), palette.background),
                                    ),
                                ),
                        )
                    }
                }
            } else {
                Column(
                    Modifier
                        .fillMaxWidth()
                        .padding(start = 16.dp, end = 19.dp, top = 2.dp, bottom = 4.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    focusEntries.forEach { focus -> FocusNoteCard(focus) }
                }
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun HomeContext.FocusNoteCard(focus: HomeEntry) {
    val pending = focus.room.pendingPrompt?.takeIf { !focus.room.isArchived }
    val isConfirm = pending?.isStrongConfirm == true
    val hasPending = pending != null
    val hasUnread = focus.room.hasUnreadMessages
    val isLifted = focus.isWorking || hasPending || hasUnread
    val shape = RoundedCornerShape(13.dp)
    val confirmColor = Color(0xFFEA580C)
    val alertRed = if (palette.isDark) Color(0xFFFF453A) else Color(0xFFE53535)
    val dotColor = when {
        isConfirm -> confirmColor
        hasPending -> Color(0xFFD97706)
        focus.isWorking -> palette.ok
        hasUnread -> alertRed
        else -> palette.textTertiary.copy(alpha = 0.45f)
    }
    val cardColor = when {
        isConfirm -> if (palette.isDark) Color(0xFF281D1A) else Color(0xFFFFFAF6)
        isLifted -> palette.surfaceElevated
        else -> if (palette.isDark) palette.surface.copy(alpha = 0.55f) else palette.surfaceElevated.copy(alpha = 0.56f)
    }
    val cardBorder = when {
        isConfirm -> BorderStroke(0.9.dp, confirmColor.copy(alpha = if (palette.isDark) 0.42f else 0.34f))
        isLifted -> BorderStroke(0.9.dp, if (palette.isDark) Color(0x2EFFFFFF) else Color(0x29000000))
        else -> BorderStroke(0.7.dp, palette.hairline)
    }

    Box(Modifier.fillMaxWidth().heightIn(min = 66.dp)) {
        if (!palette.isDark && isLifted) {
            Box(
                Modifier
                    .matchParentSize()
                    .graphicsLayer {
                        translationX = 2.dp.toPx()
                        translationY = 2.5.dp.toPx()
                        rotationZ = -0.45f
                    }
                    .clip(shape)
                    .background(Color(0xFFE7E1D3))
                    .border(0.8.dp, Color(0xFFD6CEBD), shape),
            )
        }
        Surface(
            shape = shape,
            color = cardColor,
            border = cardBorder,
            shadowElevation = if (isLifted) 2.dp else 0.dp,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 66.dp)
                .clip(shape)
                .combinedClickable(
                    onClick = { openEntry(focus) },
                    onLongClick = { ui.swipedRowKey = null; ui.actionEntry = focus },
                ),
        ) {
            Column(
                Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 9.dp),
                verticalArrangement = Arrangement.Center,
            ) {
                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Box(Modifier.size(7.dp).clip(CircleShape).background(dotColor))
                    Text(
                        focus.title,
                        style = MaterialTheme.typography.bodyMedium.copy(
                            fontWeight = if (isLifted) FontWeight.SemiBold else FontWeight.Medium,
                        ),
                        color = MaterialTheme.colorScheme.onSurface,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    if (pending != null) {
                        Surface(
                            shape = CircleShape,
                            color = if (isConfirm) confirmColor else Color(0x33F59E0B),
                        ) {
                            Text(
                                if (isConfirm) "待确认" else "等你回复",
                                color = if (isConfirm) Color.White else Color(0xFFD97706),
                                style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Bold),
                                modifier = Modifier.padding(horizontal = 6.dp, vertical = 1.5.dp),
                                maxLines = 1,
                            )
                        }
                    }
                    if (hasUnread) {
                        UnreadCrimsonBadge(
                            count = focus.room.unreadCount,
                            accentColor = if (isConfirm) confirmColor else null,
                        )
                    }
                }
                Spacer(Modifier.height(3.dp))
                Row(
                    Modifier.fillMaxWidth().padding(start = 13.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        focus.preview,
                        style = MaterialTheme.typography.bodySmall,
                        color = if (focus.isWorking) palette.ok else palette.textSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    if (focus.timestamp.isNotEmpty()) {
                        Text(
                            focus.timestamp,
                            style = MaterialTheme.typography.labelSmall,
                            color = if (focus.isWorking) palette.ok else palette.textTertiary,
                            maxLines = 1,
                        )
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun HomeContext.PinnedShelf(pinnedEntries: List<HomeEntry>) {
    Column(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        pinnedEntries.chunked(3).forEach { rowItems ->
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.Top,
            ) {
                rowItems.forEach { entry ->
                    PinnedTile(entry, Modifier.weight(1f))
                }
                repeat(3 - rowItems.size) { Spacer(Modifier.weight(1f)) }
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun HomeContext.PinnedTile(entry: HomeEntry, modifier: Modifier = Modifier) {
    val pending = entry.room.pendingPrompt?.takeIf { !entry.room.isArchived }
    val isConfirm = pending?.isStrongConfirm == true
    val isReply = !isConfirm && pending != null
    val hasUnread = entry.room.hasUnreadMessages
    val unreadCount = entry.room.unreadCount
    val isActive = hasUnread || isConfirm || isReply || entry.isWorking
    val hasSticker = isConfirm || isReply || entry.isWorking

    val confirmColor = Color(0xFFEA580C)
    val shape = RoundedCornerShape(17.dp)
    val cutoutColor = palette.background

    Column(
        modifier
            .clip(shape)
            .combinedClickable(
                onClick = { openEntry(entry) },
                onLongClick = { ui.swipedRowKey = null; ui.actionEntry = entry },
            )
            .padding(horizontal = 4.dp, vertical = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        Box(
            Modifier.padding(bottom = if (hasSticker) 4.dp else 0.dp),
            contentAlignment = Alignment.Center,
        ) {
            HomeEntryAvatar(entry, store.bots, 68.dp, background = cutoutColor)
            if (hasUnread) {
                UnreadCrimsonBadge(
                    count = unreadCount,
                    cutoutColor = cutoutColor,
                    large = true,
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .offset(
                            x = if (unreadCount > 0) 6.dp else 2.dp,
                            y = if (unreadCount > 0) (-4).dp else (-1).dp,
                        ),
                )
            }
            if (hasSticker) {
                val stickerFill = when {
                    isConfirm -> confirmColor
                    isReply -> Color(0xFFD97706)
                    else -> palette.ok
                }
                val stickerLabel = when {
                    isConfirm -> "待确认"
                    isReply -> "等你回复"
                    else -> "工作中"
                }
                Row(
                    Modifier
                        .align(Alignment.BottomCenter)
                        .offset(y = 5.dp)
                        .clip(CircleShape)
                        .background(stickerFill)
                        .border(2.dp, cutoutColor, CircleShape)
                        .padding(horizontal = 6.dp, vertical = 1.5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(3.dp),
                ) {
                    if (!isConfirm && !isReply && entry.isWorking) {
                        Box(Modifier.size(5.dp).clip(CircleShape).background(Color.White))
                    }
                    Text(
                        stickerLabel,
                        color = Color.White,
                        fontSize = 9.5.sp,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                    )
                }
            }
        }
        Text(
            entry.title,
            style = MaterialTheme.typography.labelMedium.copy(
                fontWeight = if (isActive) FontWeight.SemiBold else FontWeight.Medium,
            ),
            color = MaterialTheme.colorScheme.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            textAlign = TextAlign.Center,
        )
        if (isActive) {
            Text(
                entry.pinnedPreview,
                fontSize = 11.sp,
                lineHeight = 14.5.sp,
                color = if (entry.isWorking && !isConfirm && !isReply) palette.ok else palette.textSecondary,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.Center,
            )
        }
    }
}

@Composable
private fun HomeContext.Conversation(entry: HomeEntry) {
    val effectivePinned = if (entry.isSystem) org.isPinned(entry.key) else entry.room.isPinnedByPolicy
    HomeConversationRow(
        entry = entry,
        bots = store.bots,
        isPinned = effectivePinned,
        allowPin = !entry.isFocus && !entry.isArchived,
        isSwipedOpen = ui.swipedRowKey == entry.key,
        onSwipeOpenChanged = { open -> ui.swipedRowKey = if (open) entry.key else if (ui.swipedRowKey == entry.key) null else ui.swipedRowKey },
        onClick = { openEntry(entry) },
        onLongClick = { ui.swipedRowKey = null; ui.actionEntry = entry },
        onTogglePin = {
            ui.swipedRowKey = null
            if (entry.isSystem || entry.isFocus || entry.isArchived) {
                updateOrg(org.togglePin(entry.key))
            } else {
                val nextPolicy = if (effectivePinned) "auto" else "pinned"
                updateOrg(if (nextPolicy == "pinned") org.copy(pinnedKeys = (org.pinnedKeys - entry.key) + entry.key) else org.copy(pinnedKeys = org.pinnedKeys - entry.key))
                scope.launch { runCatching { store.setRoomShelfPolicy(entry.room, nextPolicy) } }
            }
        },
        onHide = { ui.swipedRowKey = null; updateOrg(org.setHidden(entry.key, true)) },
    )
}

private fun LazyListScope.folders(home: HomeContext, sections: HomeSections) {
    with(home) {
        val defaultEntries = sections.defaultEntries
        val unpinnedEntries = sections.unpinnedEntries
        val systemEntries = sections.systemEntries
        if (defaultEntries.isNotEmpty() || sections.assistantRooms.isNotEmpty()) {
            val defaultCollapsed = DEFAULT_FOLDER_ID in org.collapsedIds
            item(key = "folder-header-default") {
                FolderSectionHeader(
                    title = "群聊",
                    collapsed = defaultCollapsed,
                    onToggle = { updateOrg(org.toggleCollapsed(DEFAULT_FOLDER_ID)) },
                )
            }
            if (!defaultCollapsed) {
                items(defaultEntries, key = { it.key }) { entry ->
                    Conversation(entry)
                }
                if (sections.assistantRooms.isNotEmpty()) {
                    item(key = "archive-assistant-row") { ArchiveRow(sections.assistantRooms) }
                }
            }
        }
        org.folders.forEach { folder ->
            val folderKeySet = folder.keys.toSet()
            val folderEntries = unpinnedEntries.filter { it.key in folderKeySet }
            val collapsed = folder.id in org.collapsedIds
            item(key = "folder-header-${folder.id}") {
                FolderSectionHeader(
                    title = folder.name,
                    collapsed = collapsed,
                    onToggle = { updateOrg(org.toggleCollapsed(folder.id)) },
                    onLongClick = { ui.folderActionTarget = folder },
                )
            }
            if (!collapsed) {
                if (folderEntries.isEmpty()) {
                    item(key = "folder-empty-${folder.id}") {
                        Text(
                            "长按任意群聊可移动到此分组",
                            style = MaterialTheme.typography.labelSmall,
                            color = palette.textTertiary,
                            modifier = Modifier.padding(horizontal = 22.dp, vertical = 10.dp),
                        )
                    }
                } else {
                    items(folderEntries, key = { "${folder.id}:${it.key}" }) { entry ->
                        Conversation(entry)
                    }
                }
            }
        }
        if (systemEntries.isNotEmpty()) {
            val systemCollapsed = "__system__" in org.collapsedIds
            item(key = "folder-header-system") {
                FolderSectionHeader(
                    title = "系统",
                    collapsed = systemCollapsed,
                    onToggle = { updateOrg(org.toggleCollapsed("__system__")) },
                )
            }
            if (!systemCollapsed) {
                items(systemEntries, key = { "sys:${it.key}" }) { entry ->
                    Conversation(entry)
                }
            }
        }
    }
}

@Composable
private fun HomeContext.ArchiveRow(assistantRooms: List<SummonRoom>) {
    Row(
        Modifier
            .fillMaxWidth()
            .clickable { ui.showArchived = true }
            .padding(horizontal = 20.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(
            Modifier.size(44.dp).clip(CircleShape).background(palette.surface),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.Filled.Archive, null, tint = palette.textSecondary, modifier = Modifier.size(20.dp))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text("群助手", style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium))
                Text("${assistantRooms.size}", style = MaterialTheme.typography.labelSmall, color = palette.textSecondary)
            }
            Text(
                assistantRooms.take(3).joinToString("、") { it.name },
                style = MaterialTheme.typography.bodySmall,
                color = palette.textSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun FolderSectionHeader(
    title: String,
    collapsed: Boolean,
    onToggle: () -> Unit,
    onLongClick: (() -> Unit)? = null,
) {
    val palette = LocalSummonPalette.current
    Row(
        Modifier.fillMaxWidth()
            .combinedClickable(onClick = onToggle, onLongClick = onLongClick)
            .padding(start = 22.dp, end = 22.dp, top = 20.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        Text(title, style = MaterialTheme.typography.labelLarge, color = palette.textSecondary)
        Icon(
            Icons.Filled.ExpandMore,
            null,
            tint = palette.textTertiary,
            modifier = Modifier.size(16.dp).rotate(if (collapsed) -90f else 0f),
        )
    }
}
