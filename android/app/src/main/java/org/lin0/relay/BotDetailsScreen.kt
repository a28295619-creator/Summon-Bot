package org.lin0.relay

import androidx.compose.foundation.layout.Row
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

@Composable
fun BotDetailsScreen(store: SummonStore, botID: String, roomID: String? = null, onBack: () -> Unit) {
    val scope = key(botID) { rememberCoroutineScope() }
    val isLead = botID == SUMMON_LEAD_ID
    var current by remember(botID) { mutableStateOf<SummonBot?>(null) }
    var name by remember(botID) { mutableStateOf("") }
    var instructions by remember(botID) { mutableStateOf("") }
    var duty by remember(botID) { mutableStateOf("") }
    var avatar by remember(botID) { mutableStateOf(SummonAvatar()) }
    var avatarFields by remember(botID) { mutableStateOf(emptySet<String>()) }
    var busy by remember(botID) { mutableStateOf(false) }
    var error by remember(botID) { mutableStateOf<String?>(null) }
    var advanced by remember(botID) { mutableStateOf(false) }
    var confirmingKick by remember(botID, roomID) { mutableStateOf(false) }

    fun update(action: suspend () -> Unit) {
        if (busy) return
        busy = true
        error = null
        scope.launch {
            try { action() }
            catch (cancelled: CancellationException) { throw cancelled }
            catch (failure: Exception) { error = failure.localizedMessage }
            finally { busy = false }
        }
    }

    fun populate(bot: SummonBot) {
        current = bot
        name = bot.name
        duty = bot.publicDuty.orEmpty()
        instructions = bot.instructions.orEmpty()
        avatar = bot.resolvedAvatar
        avatarFields = emptySet()
        error = null
    }

    LaunchedEffect(botID, store.protocolReady) {
        if (current != null) return@LaunchedEffect
        try {
            val bot = store.bot(botID)?.takeIf { it.revision != null && (isLead || it.instructions != null) }
                ?: if (store.protocolReady) SummonBot.parse(store.read(SummonReference("bot", botID))) else return@LaunchedEffect
            populate(bot)
        } catch (cancelled: CancellationException) { throw cancelled }
        catch (failure: Exception) { error = failure.localizedMessage }
    }

    val group = roomID?.let { store.room(it) }?.takeIf {
        !isLead && it.isGroup && !it.isArchived && botID in it.members
    }
    val bot = current
    val enabled = !busy && store.protocolReady && bot?.revision != null
    SummonDetailsPage(tr("mobile.bot.edit_title"), onBack) {
        if (bot != null) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                MemberAvatar(bot.copy(avatar = avatar), 80.dp, motion = store.botMotion(botID), animated = true)
                SummonTextField(tr("common.name"), name, { name = it }, enabled = enabled)
            }
            key(botID) {
                AvatarPicker(avatar, showSummonPreset = isLead) { next, fields ->
                    if (enabled) {
                        avatar = next
                        avatarFields += fields
                    }
                }
            }
            TextButton(enabled = enabled, onClick = {
                avatar = SummonAvatar.defaultFor(botID)
                avatarFields = SummonAvatar.allFields
            }) { Text(tr("mobile.bot.reset_avatar")) }
            if (!isLead) {
                TextButton(onClick = { advanced = !advanced }) { Text(if (advanced) tr("mobile.bot.advanced") + " ▴" else tr("mobile.bot.advanced") + " ▾") }
                if (advanced) {
                    SummonTextField(tr("mobile.bot.public_duty"), duty, { duty = it }, multiline = true, enabled = enabled)
                    SummonTextField(tr("mobile.bot.instructions"), instructions, { instructions = it }, multiline = true, enabled = enabled)
                }
            }
            Button(enabled = enabled && name.isNotBlank(), onClick = {
                val changes = buildMap<String, SummonJson> {
                    if (name.trim() != bot.name) put("name", SummonJson.Str(name.trim()))
                    if (isLead) {
                        if (avatarFields == SummonAvatar.allFields || avatar != bot.resolvedAvatar) put("avatar", avatar.toJson())
                    } else {
                        avatar.selectedJson(avatarFields)?.let { put("avatar", it) }
                    }
                    if (!isLead) {
                        if (instructions != bot.instructions.orEmpty()) put("instructions", SummonJson.Str(instructions))
                        if (duty != bot.publicDuty.orEmpty()) put("public_duty", SummonJson.Str(duty))
                    }
                }
                update {
                    if (changes.isNotEmpty()) populate(store.updateBot(bot, *changes.toList().toTypedArray()))
                    onBack()
                }
            }) { Text(tr("common.save")) }
            if (group != null) {
                TextButton(enabled = enabled && group.revision != null, onClick = { confirmingKick = true }) {
                    Text(tr("protect.room.kick_bot.trigger"), color = LocalSummonPalette.current.warn)
                }
            }
        }
        if (busy || (bot == null && error == null && store.protocolReady)) CircularProgressIndicator()
        error?.let { SummonError(it) }
    }
    if (confirmingKick && group != null && bot != null) {
        AlertDialog(
            onDismissRequest = { confirmingKick = false },
            title = { Text(tr("protect.room.kick_bot.question", "bot" to bot.name, "room" to group.name)) },
            text = { Text(tr("protect.room.kick_bot.body")) },
            dismissButton = { TextButton(onClick = { confirmingKick = false }) { Text(tr("protect.room.kick_bot.cancel")) } },
            confirmButton = {
                TextButton(onClick = {
                    confirmingKick = false
                    update {
                        store.kickBot(group, botID)
                        onBack()
                    }
                }) { Text(tr("protect.room.kick_bot.confirm"), color = LocalSummonPalette.current.warn) }
            },
        )
    }
}
