package org.lin0.relay

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Info
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

internal fun isLegacySupersededHubCard(message: SummonMessage): Boolean {
    val card = message.card ?: return false
    if (card["superseded"].bool == true) return true
    val kind = card["kind"].string ?: ""
    if (kind == "idea") return true
    return false
}

@Composable
internal fun HubCardRow(
    store: SummonStore,
    roomID: String,
    message: SummonMessage,
    card: SummonJson,
    onReply: () -> Unit,
    onJumpRoom: ((String) -> Unit)? = null,
    inDigest: Boolean = false,
) {
    val palette = LocalSummonPalette.current
    val scope = rememberCoroutineScope()
    var busy by remember(message.id) { mutableStateOf(false) }
    val menuState = remember(message.id) { mutableStateOf(false) }
    val foldState = remember(message.id) { mutableStateOf(false) }

    val kind = card["kind"].string ?: "relay"
    if (kind == "focus_handoff") {
        val targetId = card["target_room_id"].string
        val targetRoom = targetId?.let { store.room(it) }
        val label = targetRoom?.name ?: card["title"].string ?: tr("mobile.hub.focus_topic_fallback")
        val enabled = targetRoom != null && onJumpRoom != null
        val pillText = if (targetRoom == null) tr("mobile.hub.focus_expanded_deleted", "name" to label) else tr("mobile.hub.focus_expanded", "name" to label)
        Box(Modifier.fillMaxWidth().padding(vertical = 4.dp), contentAlignment = Alignment.Center) {
            Surface(
                shape = CircleShape,
                color = palette.surface.copy(alpha = if (enabled) 0.9f else 0.55f),
                border = BorderStroke(0.6.dp, palette.hairline),
                modifier = Modifier
                    .clip(CircleShape)
                    .then(if (enabled) Modifier.clickable { onJumpRoom!!(targetRoom!!.id) } else Modifier),
            ) {
                Row(
                    Modifier.padding(horizontal = 12.dp, vertical = 5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Surface(shape = CircleShape, color = Color(0xFF0A84FF).copy(alpha = if (enabled) 0.85f else 0.35f), modifier = Modifier.size(6.dp)) {}
                    Text(
                        pillText,
                        style = MaterialTheme.typography.labelSmall,
                        color = if (enabled) palette.textSecondary else palette.textTertiary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    if (enabled) {
                        Text("›", style = MaterialTheme.typography.labelSmall, color = palette.textTertiary)
                    }
                }
            }
        }
        return
    }
    val status = card["status"].string ?: "open"
    val isActed = status != "open"
    val isUrgent = card["urgent"].bool == true
    val hubRoom = store.room(roomID)
    val sourceRoom = card["source_room_id"].string?.takeIf { it.isNotBlank() && it != roomID }?.let { store.room(it) }
    val sourceLabel = if (kind == "reminder") {
        hubRoom?.leadBotId?.let { store.bot(it)?.name } ?: "Summon"
    } else {
        card["source_room_name"].string ?: card["title"].string ?: tr("chat.feed_fallback")
    }
    val bodyText = (card["summary"].string ?: message.content).trim().ifEmpty { messageSummary(message) }
    val foldedItems = card["items"].array.orEmpty().takeIf { it.size > 1 }.orEmpty()
    val bubbleShape = RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp, bottomStart = 6.dp, bottomEnd = 20.dp)

    fun runAction(action: String) {
        if (busy) return
        scope.launch {
            busy = true
            try {
                store.actOnMessageCard(message.id, action)
            } finally {
                busy = false
            }
        }
    }

    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
        val leadBot = hubRoom?.leadBotId?.let { store.bot(it) }
        val sourceBot = card["source_bot_id"].string?.let { store.bot(it) }
        when {
            kind == "reminder" && leadBot != null -> MemberAvatar(leadBot, 28.dp)
            sourceRoom != null -> RoomAvatar(sourceRoom, store.bots, 28.dp, showOutline = false)
            sourceBot != null -> MemberAvatar(sourceBot, 28.dp)
            hubRoom != null -> RoomAvatar(hubRoom, store.bots, 28.dp, showOutline = false)
            else -> Icon(Icons.Filled.Info, null, Modifier.size(28.dp), tint = palette.textSecondary)
        }
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            HubCardHeading(
                sourceLabel, kind, isUrgent, message, card, menuState, sourceRoom, isActed,
                onReply, onJumpRoom, ::runAction,
            )
            HubCardBody(
                store, card, bubbleShape, isUrgent, kind, sourceLabel, bodyText, foldedItems, foldState,
                sourceRoom, onJumpRoom, isActed, busy, inDigest, ::runAction,
            )
        }
    }
}

@Composable
private fun HubCardHeading(
    sourceLabel: String, kind: String, isUrgent: Boolean, message: SummonMessage, card: SummonJson,
    menuState: MutableState<Boolean>, sourceRoom: SummonRoom?, isActed: Boolean,
    onReply: () -> Unit, onJumpRoom: ((String) -> Unit)?, runAction: (String) -> Unit,
) {
    val palette = LocalSummonPalette.current
    var menuOpen by menuState
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(sourceLabel, style = MaterialTheme.typography.labelMedium, color = palette.textSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (kind == "reminder") {
            Surface(shape = CircleShape, color = Color(0xFFB67D2E).copy(alpha = 0.14f)) {
                Text(tr("chat.reminder_fallback"), style = MaterialTheme.typography.labelSmall, color = Color(0xFFB67D2E), modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp))
            }
        } else if (kind == "mandate") {
            Surface(shape = CircleShape, color = MaterialTheme.colorScheme.primary.copy(alpha = 0.14f)) {
                Text(tr("mobile.hub.badge_mandate_draft"), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp))
            }
        } else if (isUrgent) {
            Surface(shape = CircleShape, color = Color(0xFFD96B38).copy(alpha = 0.15f)) {
                Text(card["badge"].string ?: tr("mobile.hub.badge_alert"), style = MaterialTheme.typography.labelSmall, color = Color(0xFFD96B38), modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp))
            }
        }
        val timeText = formatSummonTime(message.createdAt)
        if (timeText.isNotEmpty()) {
            Text(timeText, style = MaterialTheme.typography.labelSmall, color = palette.textTertiary)
        }
        Spacer(Modifier.weight(1f))
        Box {
            Text(
                "⋯",
                style = MaterialTheme.typography.titleSmall,
                color = palette.textTertiary,
                modifier = Modifier.clip(RoundedCornerShape(6.dp)).clickable { menuOpen = true }.padding(horizontal = 6.dp, vertical = 2.dp),
            )
            DropdownMenu(menuOpen, { menuOpen = false }) {
                DropdownMenuItem(text = { Text(tr("mobile.hub.quote_reply")) }, onClick = { menuOpen = false; onReply() })
                if (kind == "relay" && !isActed) {
                    DropdownMenuItem(text = { Text(tr("mobile.hub.less_like_this")) }, onClick = { menuOpen = false; runAction("less_like_this") })
                }
                if (sourceRoom != null && onJumpRoom != null) {
                    DropdownMenuItem(text = { Text(tr("chat.jump_source")) }, onClick = { menuOpen = false; onJumpRoom(sourceRoom.id) })
                }
            }
        }
    }
}

@Composable
private fun HubCardBody(
    store: SummonStore, card: SummonJson, bubbleShape: RoundedCornerShape, isUrgent: Boolean,
    kind: String, sourceLabel: String, bodyText: String, foldedItems: List<SummonJson>,
    foldState: MutableState<Boolean>, sourceRoom: SummonRoom?, onJumpRoom: ((String) -> Unit)?,
    isActed: Boolean, busy: Boolean, inDigest: Boolean, runAction: (String) -> Unit,
) {
    val palette = LocalSummonPalette.current
    val openLink = rememberSummonLinkOpener(store)
    var foldOpen by foldState
    Surface(
        shape = bubbleShape,
        color = palette.botBubble,
        border = BorderStroke(0.7.dp, if (isUrgent) Color(0xFFD96B38).copy(alpha = 0.42f) else palette.bubbleStroke),
    ) {
        Column(Modifier.padding(horizontal = 14.dp, vertical = 11.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (kind == "relay" || kind == "mandate") {
                card["title"].string?.takeIf { it.isNotBlank() && it != sourceLabel }?.let {
                    Text(it, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold))
                }
            }
            MarkdownMessageContent(
                text = bodyText,
                color = MaterialTheme.colorScheme.onSurface,
                linkColor = MaterialTheme.colorScheme.primary,
                isOwn = false,
                onOpenLink = openLink,
            )
            if (foldedItems.isNotEmpty()) {
                Text(
                    (if (foldOpen) "▾ " else "▸ ") + tr("mobile.hub.folded_recent", "count" to foldedItems.size),
                    style = MaterialTheme.typography.labelSmall,
                    color = palette.textSecondary,
                    modifier = Modifier.clickable { foldOpen = !foldOpen }.padding(vertical = 2.dp),
                )
                if (foldOpen) {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        foldedItems.forEach { it ->
                            Text(
                                "${formatSummonTime(it["at"].string)}  ${SummonMarkdown.stripMarkdown(it["summary"].string.orEmpty(), singleLine = true)}",
                                style = MaterialTheme.typography.labelSmall,
                                color = palette.textSecondary,
                            )
                        }
                    }
                }
            }
            if (kind == "relay" && !isActed) {
                card["policy_options"].array.orEmpty().forEach { option ->
                    val action = option["action"].string
                    val title = option["label"].string
                    if (action != null && title != null) {
                        OutlinedButton(enabled = !busy, onClick = { runAction(action) }) { Text(title) }
                    }
                }
            }
            if (kind == "relay" && sourceRoom != null && onJumpRoom != null) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                    Text(
                        tr("mobile.hub.go_to_room", "name" to sourceRoom.name),
                        style = MaterialTheme.typography.labelSmall,
                        color = palette.textSecondary,
                        modifier = Modifier.clip(RoundedCornerShape(6.dp)).clickable { onJumpRoom(sourceRoom.id) }.padding(horizontal = 4.dp, vertical = 2.dp),
                    )
                }
            } else if (kind == "reminder") {
                if (!isActed) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
                        OutlinedButton(enabled = !busy, onClick = { runAction("snooze_reminder") }, contentPadding = PaddingValues(horizontal = 10.dp, vertical = 2.dp)) { Text(tr("mobile.hub.snooze_1h")) }
                        if (!inDigest) Button(enabled = !busy, onClick = { runAction("ack") }, contentPadding = PaddingValues(horizontal = 12.dp, vertical = 2.dp)) { Text(tr("mobile.hub.got_it")) }
                    }
                } else {
                    card["status_label"].string?.takeIf { it.isNotBlank() }?.let { label ->
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                            Text(label, style = MaterialTheme.typography.labelSmall, color = palette.textTertiary)
                        }
                    }
                }
            } else if (kind == "mandate") {
                if (!isActed) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
                        TextButton(enabled = !busy, onClick = { runAction("revoke_mandate") }, contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)) { Text(tr("mobile.protect.mandate.revoke")) }
                        OutlinedButton(enabled = !busy, onClick = { runAction("pause_mandate") }, contentPadding = PaddingValues(horizontal = 10.dp, vertical = 2.dp)) { Text(tr("mobile.protect.mandate.pause")) }
                        Button(enabled = !busy, onClick = { runAction("confirm_mandate") }, contentPadding = PaddingValues(horizontal = 12.dp, vertical = 2.dp)) { Text(tr("mobile.protect.mandate.confirm")) }
                    }
                } else {
                    card["status_label"].string?.takeIf { it.isNotBlank() }?.let { label ->
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                            Text(label, style = MaterialTheme.typography.labelSmall, color = palette.textTertiary)
                        }
                    }
                }
            } else if (kind == "speed_advice") {
                if (!isActed) {
                    val isViewResets = card["speed_action_kind"].string == "view_resets"
                    val offLabel =
                        if (card["speed_tier"].string == "ultrafast") tr("protect.billing.speed.turn_off_ultra") else tr("protect.billing.speed.turn_off")
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
                        OutlinedButton(enabled = !busy, onClick = { runAction("speed_keep_on") }, contentPadding = PaddingValues(horizontal = 10.dp, vertical = 2.dp)) { Text(tr("protect.billing.speed.keep_on")) }
                        if (isViewResets && !inDigest) {
                            Button(enabled = !busy, onClick = { runAction("speed_dismiss") }, contentPadding = PaddingValues(horizontal = 12.dp, vertical = 2.dp)) { Text(tr("mobile.protect.speed.dismiss")) }
                        } else if (!isViewResets) {
                            Button(enabled = !busy, onClick = { runAction("speed_turn_off") }, contentPadding = PaddingValues(horizontal = 12.dp, vertical = 2.dp)) { Text(offLabel) }
                        }
                    }
                } else {
                    card["status_label"].string?.takeIf { it.isNotBlank() }?.let { label ->
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                            Text(label, style = MaterialTheme.typography.labelSmall, color = palette.textTertiary)
                        }
                    }
                }
            }
        }
    }
}

private class HubReplyState {
    var replying by mutableStateOf(false)
    var replyText by mutableStateOf("")
    var busy by mutableStateOf(false)
    var feedback by mutableStateOf<String?>(null)
}

@Composable
internal fun HubQuestionBubbleRow(
    store: SummonStore,
    sourceRoom: SummonRoom,
    pending: SummonPendingPrompt,
    onJumpRoom: ((String) -> Unit)? = null,
) {
    val palette = LocalSummonPalette.current
    val scope = rememberCoroutineScope()
    val reply = remember(sourceRoom.id, pending.messageId) { HubReplyState() }

    val senderBot = (pending.senderId ?: sourceRoom.leadBotId)?.let { store.bot(it) }
    val senderName = pending.senderName ?: senderBot?.name ?: sourceRoom.name
    val bubbleShape = RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp, bottomStart = 6.dp, bottomEnd = 20.dp)

    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
        if (senderBot != null) MemberAvatar(senderBot, 28.dp)
        else RoomAvatar(sourceRoom, store.bots, 28.dp, showOutline = false)
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(senderName, style = MaterialTheme.typography.labelMedium, color = palette.textSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(
                    tr("mobile.hub.from_room", "name" to sourceRoom.name),
                    style = MaterialTheme.typography.labelSmall,
                    color = palette.textTertiary,
                    modifier = Modifier.clip(RoundedCornerShape(6.dp)).clickable { onJumpRoom?.invoke(sourceRoom.id) }.padding(horizontal = 4.dp, vertical = 1.dp),
                )
                val timeText = formatSummonTime(pending.createdAt)
                if (timeText.isNotEmpty()) {
                    Text(timeText, style = MaterialTheme.typography.labelSmall, color = palette.textTertiary)
                }
            }
            Surface(
                shape = bubbleShape,
                color = if (reply.feedback != null) palette.ok.copy(alpha = 0.08f) else palette.botBubble,
                border = BorderStroke(0.7.dp, if (reply.feedback != null) palette.ok.copy(alpha = 0.30f) else palette.bubbleStroke),
            ) {
                Column(Modifier.padding(horizontal = 14.dp, vertical = 11.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    val fb = reply.feedback
                    val prompt = pending.prompt
                    if (fb != null) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Icon(Icons.Filled.Check, null, tint = palette.ok, modifier = Modifier.size(15.dp))
                            Text(fb, style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.Medium), color = palette.ok)
                        }
                    } else if (prompt != null && !prompt["questions"].array.isNullOrEmpty()) {
                        val virtualMsg = SummonMessage(
                            id = pending.messageId,
                            roomId = sourceRoom.id,
                            senderId = pending.senderId ?: sourceRoom.leadBotId ?: "system",
                            content = pending.content ?: pending.preview.orEmpty(),
                            createdAt = pending.createdAt,
                            prompt = prompt,
                            senderName = senderName,
                        )
                        val ctx = pending.content?.trim().orEmpty()
                        val labels = prompt.reinviteLabels()
                        if (labels != null) {
                            Text(labels.body, style = MaterialTheme.typography.bodyMedium)
                        } else if (ctx.isNotEmpty() && ctx != prompt["title"].string) {
                            val openLink = rememberSummonLinkOpener(store)
                            MarkdownMessageContent(
                                text = ctx,
                                color = MaterialTheme.colorScheme.onSurface,
                                linkColor = MaterialTheme.colorScheme.primary,
                                isOwn = false,
                                onOpenLink = openLink,
                            )
                        }
                        MessagePromptCard(store, sourceRoom.id, virtualMsg, prompt)
                    } else {
                        QuickReply(store, sourceRoom, pending, reply, scope)
                    }
                }
            }
        }
    }
}

@Composable
private fun QuickReply(
    store: SummonStore, sourceRoom: SummonRoom, pending: SummonPendingPrompt,
    reply: HubReplyState, scope: CoroutineScope,
) {
    val bodyText = pending.content?.takeIf { it.isNotBlank() } ?: pending.preview ?: pending.title ?: tr("mobile.hub.awaiting_your_reply")
    val openLink = rememberSummonLinkOpener(store)
    MarkdownMessageContent(
        text = bodyText,
        color = MaterialTheme.colorScheme.onSurface,
        linkColor = MaterialTheme.colorScheme.primary,
        isOwn = false,
        onOpenLink = openLink,
    )
    if (reply.replying) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                value = reply.replyText,
                onValueChange = { reply.replyText = it },
                singleLine = true,
                placeholder = { Text(tr("mobile.hub.reply_to_room_placeholder", "name" to sourceRoom.name)) },
                modifier = Modifier.weight(1f),
            )
            Button(
                enabled = !reply.busy && reply.replyText.isNotBlank(),
                onClick = {
                    scope.launch {
                        reply.busy = true
                        try {
                            store.sendCrossRoomReply(
                                roomId = sourceRoom.id,
                                text = reply.replyText,
                                replyTo = if (pending.kind == "reply") pending.messageId else null,
                                taskId = pending.taskId,
                                senderId = pending.senderId,
                            )
                            reply.replyText = ""
                            reply.replying = false
                            reply.feedback = tr("mobile.hub.replied_to_room", "name" to sourceRoom.name)
                        } finally {
                            reply.busy = false
                        }
                    }
                },
            ) { Text(tr("mobile.hub.send_short")) }
        }
    } else {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
            OutlinedButton(
                enabled = !reply.busy,
                onClick = {
                    scope.launch {
                        reply.busy = true
                        try {
                            store.dismissAwaitingReply(
                                sourceRoom.id,
                                taskId = pending.taskId,
                                messageId = if (pending.kind == "reply") pending.messageId else null,
                            )
                            reply.feedback = tr("mobile.hub.dismissed_wait_in_room", "name" to sourceRoom.name)
                        } finally {
                            reply.busy = false
                        }
                    }
                },
                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 2.dp),
            ) { Text(tr("mobile.hub.no_need_wait")) }
            Button(
                enabled = !reply.busy,
                onClick = { reply.replying = true },
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 2.dp),
            ) { Text(tr("mobile.hub.reply_to_source")) }
        }
    }
}

@Composable
internal fun HubIdeaBubbleRow(
    store: SummonStore,
    idea: SummonJson,
    onJumpRoom: ((String) -> Unit)? = null,
) {
    val palette = LocalSummonPalette.current
    val scope = rememberCoroutineScope()
    val ideaId = idea["id"].string.orEmpty()
    var busy by remember(ideaId) { mutableStateOf(false) }
    var feedback by remember(ideaId) { mutableStateOf<String?>(null) }

    val senderBot = idea["source_bot_id"].string?.let { store.bot(it) }
        ?: store.bots.firstOrNull { it.id == "bot-lead-room-default-bot-maintenance" || it.roleId == "group-lead" || it.roleId == "eggbot" }
    val senderName = idea["source_bot_name"].string ?: senderBot?.name ?: "Summon"
    val sourceRoomId = idea["room_id"].string?.takeIf { it.isNotBlank() && store.room(it) != null }
    val sourceRoomName = idea["source_room_name"].string ?: sourceRoomId?.let { store.room(it)?.name }
    val bubbleShape = RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp, bottomStart = 6.dp, bottomEnd = 20.dp)

    fun runAction(action: String) {
        if (busy || ideaId.isBlank()) return
        scope.launch {
            busy = true
            try {
                store.actOnFieldIdea(ideaId, action)
                feedback = when (action) {
                    "adopt" -> tr("mobile.hub.idea_adopted")
                    "snooze" -> tr("mobile.hub.idea_snoozed")
                    else -> tr("mobile.hub.idea_dismissed")
                }
            } finally {
                busy = false
            }
        }
    }

    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
        if (senderBot != null) MemberAvatar(senderBot, 28.dp)
        else Icon(Icons.Filled.Info, null, Modifier.size(28.dp), tint = palette.ok)
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            IdeaSource(senderName, sourceRoomName, sourceRoomId, onJumpRoom)
            Surface(
                shape = bubbleShape,
                color = palette.botBubble,
                border = BorderStroke(0.7.dp, palette.bubbleStroke),
            ) {
                Column(Modifier.padding(horizontal = 14.dp, vertical = 11.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    val fb = feedback
                    if (fb != null) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Icon(Icons.Filled.Check, null, tint = palette.ok, modifier = Modifier.size(15.dp))
                            Text(fb, style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.Medium), color = palette.ok)
                        }
                    } else {
                        idea["title"].string?.takeIf { it.isNotBlank() }?.let {
                            Text(it, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold))
                        }
                        idea["summary"].string?.takeIf { it.isNotBlank() }?.let {
                            val openLink = rememberSummonLinkOpener(store)
                            MarkdownMessageContent(
                                text = it,
                                color = MaterialTheme.colorScheme.onSurface,
                                linkColor = MaterialTheme.colorScheme.primary,
                                isOwn = false,
                                onOpenLink = openLink,
                            )
                        }
                        idea["suggested_action"].string?.takeIf { it.isNotBlank() }?.let {
                            Text(tr("mobile.hub.idea_hint", "hint" to it), style = MaterialTheme.typography.labelSmall, color = palette.textSecondary)
                        }
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.End)) {
                            TextButton(enabled = !busy, onClick = { runAction("dismiss") }, contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)) { Text(tr("mobile.hub.no_thanks")) }
                            OutlinedButton(enabled = !busy, onClick = { runAction("snooze") }, contentPadding = PaddingValues(horizontal = 10.dp, vertical = 2.dp)) { Text(tr("mobile.hub.later")) }
                            Button(enabled = !busy, onClick = { runAction("adopt") }, contentPadding = PaddingValues(horizontal = 12.dp, vertical = 2.dp)) { Text(tr("mobile.hub.adopt")) }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun IdeaSource(
    senderName: String, sourceRoomName: String?, sourceRoomId: String?, onJumpRoom: ((String) -> Unit)?,
) {
    val palette = LocalSummonPalette.current
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(senderName, style = MaterialTheme.typography.labelMedium, color = palette.textSecondary)
        Surface(shape = CircleShape, color = palette.ok.copy(alpha = 0.14f)) {
            Text(tr("chat.idea_fallback"), style = MaterialTheme.typography.labelSmall, color = palette.ok, modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp))
        }
        if (!sourceRoomName.isNullOrBlank()) {
            Text(
                tr("mobile.hub.related_room", "name" to sourceRoomName) + if (sourceRoomId != null) "↗" else "",
                style = MaterialTheme.typography.labelSmall,
                color = palette.textTertiary,
                modifier = if (sourceRoomId != null && onJumpRoom != null) {
                    Modifier.clip(RoundedCornerShape(6.dp)).clickable { onJumpRoom(sourceRoomId) }.padding(horizontal = 4.dp, vertical = 1.dp)
                } else Modifier,
            )
        }
    }
}
