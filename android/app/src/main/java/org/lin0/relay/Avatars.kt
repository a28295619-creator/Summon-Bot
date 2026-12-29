package org.lin0.relay

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.Alignment
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.animation.core.*

fun summonColor(hex: String): Color {
    val digits = hex.trim().removePrefix("#")
    val rgb = digits.toLongOrNull(16)?.takeIf { digits.length == 6 } ?: 0x8F59F9
    return Color(
        red = ((rgb shr 16) and 0xFF) / 255f,
        green = ((rgb shr 8) and 0xFF) / 255f,
        blue = (rgb and 0xFF) / 255f,
    )
}

@Composable
fun MemberAvatar(
    bot: SummonBot?,
    size: Dp = 48.dp,
    modifier: Modifier = Modifier,
    motion: String? = null,
    animated: Boolean = false,
    groupOutline: Color? = null,
    onIdleSettled: (() -> Unit)? = null,
) {
    val store = LocalSummonStore.current
    val a = bot?.resolvedAvatar ?: SummonAvatar()
    val resolvedMotion = motion ?: bot?.let { b ->
        store?.botMotion(b.id) ?: if (b.isPaused) "asleep" else "idle"
    }
    BotAvatar(
        a.shape, a.color, size, modifier, a.secondary, a.ink, a.paper,
        motion = resolvedMotion,
        animated = animated,
        groupOutline = groupOutline,
        identity = bot?.id.orEmpty(),
        onIdleSettled = onIdleSettled,
    )
}



val LocalSummonStore = staticCompositionLocalOf<SummonStore?> { null }

@Composable
fun OwnerAvatar(
    name: String,
    signedIn: Boolean,
    size: Dp,
    modifier: Modifier = Modifier,
    avatarPath: String? = null,
) {
    val palette = LocalSummonPalette.current
    val store = LocalSummonStore.current
    val resolvedPath = avatarPath?.trim()?.takeIf { it.isNotEmpty() }
        ?: store?.userProfile?.normalizedAvatarPath
    val bitmap = store?.cachedUserAvatarBitmap(resolvedPath)
    LaunchedEffect(resolvedPath, store?.protocolReady, store?.settings?.baseURL, store?.activeNodeID) {
        if (resolvedPath != null) {
            store?.loadUserAvatarBitmap(resolvedPath)
        }
    }
    Box(
        modifier = modifier
            .size(size)
            .clip(CircleShape)
            .background(if (signedIn) palette.ok.copy(alpha = 0.16f) else palette.surface),
        contentAlignment = Alignment.Center,
    ) {
        if (bitmap != null) {
            Image(
                bitmap = bitmap.asImageBitmap(),
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize().clip(CircleShape),
            )
        } else {
            MemberAvatar(bot = null, size = size * 0.84f, modifier = Modifier.semantics { contentDescription = name })
        }
    }
}

@Composable
fun RoomAvatar(
    room: SummonRoom,
    bots: List<SummonBot>,
    size: Dp = 86.dp,
    background: Color = androidx.compose.material3.MaterialTheme.colorScheme.background,
    showOutline: Boolean = true,
    workingBotIDs: Set<String>? = null,
    animated: Boolean = false,
) {
    val palette = LocalSummonPalette.current
    val store = LocalSummonStore.current
    val resolvedWorking = workingBotIDs ?: if (room.isArchived) emptySet() else store?.workingBotIDsForRoom(room.id).orEmpty()
    val botsOnly = room.members.filter { id -> bots.any { it.id == id } }
    val projected = run {
        if (room.isHub) {
            val specialists = botsOnly.filter { id -> bots.firstOrNull { it.id == id }?.roleId != "eggbot" }
            if (specialists.size == 1) return@run specialists
        }
        if (botsOnly.isNotEmpty()) {
            val visible = botsOnly.take(4).toMutableList()
            if (botsOnly.size > 4 && resolvedWorking.isNotEmpty()) {
                val extraWorking = botsOnly.drop(4).filter { it in resolvedWorking }
                var slot = visible.lastIndex
                for (wid in extraWorking) {
                    while (slot >= 0 && visible[slot] in resolvedWorking) slot--
                    if (slot < 0) break
                    visible[slot--] = wid
                }
            }
            visible
        } else {
            room.members.filter { it == "user" }.take(1)
        }
    }
    // Keep only the visible workers and their unfinished transitions, keyed by Bot.
    var shown by remember(room.id, store?.nodeGeneration, botsOnly) { mutableStateOf(emptyMap<String, Int>()) }
    val slots = mutableMapOf<String, Int>()
    val members = projected.toMutableList()
    if (!room.isArchived && projected.size == 4 && botsOnly.size > 4 && paperAnimationEnabled()) {
        val front = botsOnly.take(4)
        fun paused(id: String) = bots.any { it.id == id && it.isPaused }
        // Keep the projection's working set. Pin continuing overflow workers unless
        // the slot belongs to a paused Bot or a working member of the front four.
        for (id in projected) {
            val old = shown[id] ?: continue
            if (id in front || id !in resolvedWorking) continue
            val occupant = members[old]
            if (occupant == id || paused(occupant) || (occupant in front && occupant in resolvedWorking)) continue
            members[members.indexOf(id)] = occupant
            members[old] = id
        }
        val free = members.indices.filter { index ->
            val id = members[index]
            id !in resolvedWorking && id !in shown && !paused(id)
        }.toMutableList()
        val displaced = mutableListOf<String>()
        for ((id, old) in shown) {
            if (id in members || id in resolvedWorking || paused(id)) continue
            if (free.remove(old)) members[old] = id else displaced.add(id)
        }
        // Reserve everyone's old position before borrowing another idle slot.
        for ((id, index) in displaced.zip(free.asReversed())) members[index] = id
        members.forEachIndexed { index, id ->
            if (id in resolvedWorking || (id in shown && !paused(id))) slots[id] = index
        }
    }
    SideEffect { if (shown != slots) shown = slots }
    val allowIdleMotion = animated && !room.isArchived
    Box(Modifier.size(size), contentAlignment = androidx.compose.ui.Alignment.Center) {
        if (members.isEmpty()) {
            Box(Modifier.size(size * 0.55f).clip(androidx.compose.foundation.shape.CircleShape).background(palette.surface))
        } else {
            members.forEachIndexed { index, id ->
                val child = if (members.size == 1) size else size * (if (members.size == 2) 0.66f else 0.58f)
                val outlineWidth = minOf(4.dp, child * 0.08f)
                val x = when {
                    members.size == 1 || (members.size == 3 && index == 0) -> 0.dp
                    members.size == 2 -> size * (if (index == 0) -0.17f else 0.17f)
                    else -> size * (if (index % 2 == 0) -0.21f else 0.21f)
                }
                val y = when (members.size) {
                    1 -> 0.dp
                    2 -> size * (if (index == 0) -0.17f else 0.17f)
                    else -> size * (if (index < (if (members.size == 4) 2 else 1)) -0.21f else 0.21f)
                }
                key(room.id, store?.nodeGeneration, id) {
                    Box(Modifier.offset(x, y).size(child), contentAlignment = androidx.compose.ui.Alignment.Center) {
                        if (id == "user") {
                            OwnerAvatar(
                                name = store?.userAvatarFallbackName.orEmpty(),
                                signedIn = store?.hasOwnerIdentity == true,
                                size = child * 0.86f,
                                modifier = if (showOutline) Modifier.border(outlineWidth, background, CircleShape) else Modifier,
                                avatarPath = store?.userProfile?.normalizedAvatarPath,
                            )
                        } else {
                            val memberBot = bots.first { it.id == id }
                            val memberMotion = when {
                                id in resolvedWorking -> "work"
                                memberBot.isPaused -> "asleep"
                                else -> "idle"
                            }
                            MemberAvatar(
                                memberBot,
                                child,
                                motion = memberMotion,
                                animated = allowIdleMotion,
                                groupOutline = if (showOutline) background else null,
                                onIdleSettled = if (memberMotion == "idle" && id in slots) {
                                    { shown = shown - id }
                                } else null,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun BotWorkingIndicator(bot: SummonBot?, name: String?, status: String, motion: String? = null) {
    val palette = LocalSummonPalette.current
    val baseColor = palette.textSecondary
    val shineColor = androidx.compose.material3.MaterialTheme.colorScheme.onBackground
    val label = listOfNotNull(name?.takeIf { it.isNotBlank() } ?: bot?.name, status.takeIf { it.isNotBlank() }).joinToString(" · ")
    val labelStyle = androidx.compose.material3.MaterialTheme.typography.bodySmall
    val style = if (motion == "work" && paperAnimationEnabled()) {
        val transition = rememberInfiniteTransition(label = "bot-shimmer")
        val offset by transition.animateFloat(
            initialValue = -180f,
            targetValue = 540f,
            animationSpec = infiniteRepeatable(
                animation = tween(durationMillis = 2100, easing = LinearEasing),
                repeatMode = RepeatMode.Restart,
            ),
            label = "shimmer-x",
        )
        labelStyle.copy(brush = androidx.compose.ui.graphics.Brush.linearGradient(
            colors = listOf(baseColor, shineColor, baseColor),
            start = androidx.compose.ui.geometry.Offset(offset - 120f, 0f),
            end = androidx.compose.ui.geometry.Offset(offset + 120f, 0f),
        ))
    } else labelStyle.copy(color = baseColor)
    Row(
        verticalAlignment = androidx.compose.ui.Alignment.CenterVertically,
        modifier = Modifier.padding(vertical = 2.dp),
    ) {
        Box(Modifier.size(36.dp), contentAlignment = androidx.compose.ui.Alignment.Center) {
            if (bot != null) {
                MemberAvatar(bot, 24.dp, motion = motion)
            } else {
                androidx.compose.material3.CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = palette.ok)
            }
        }
        Spacer(Modifier.size(8.dp))
        androidx.compose.material3.Text(
            text = label,
            maxLines = 1,
            style = style,
        )
    }
}
