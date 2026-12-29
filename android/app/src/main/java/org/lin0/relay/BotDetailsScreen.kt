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
    val scope = rememberCoroutineScope()
    val isLead = botID == SUMMON_LEAD_ID
    var current by remember(botID) { mutableStateOf<SummonBot?>(null) }
    var name by remember(botID) { mutableStateOf("") }
    var instructions by remember(botID) { mutableStateOf("") }
    var duty by remember(botID) { mutableStateOf("") }
    var avatar by remember(botID) { mutableStateOf(SummonAvatar()) }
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

    LaunchedEffect(botID, store.protocolReady) {
        if (current != null) return@LaunchedEffect
        try {
            val bot = store.bot(botID)?.takeIf { it.revision != null && (isLead || it.instructions != null) }
                ?: if (store.protocolReady) SummonBot.parse(store.read(SummonReference("bot", botID))) else return@LaunchedEffect
            current = bot
            name = bot.name
            duty = bot.publicDuty.orEmpty()
            instructions = bot.instructions.orEmpty()
            avatar = bot.resolvedAvatar
            error = null
        } catch (cancelled: CancellationException) { throw cancelled }
        catch (failure: Exception) { error = failure.localizedMessage }
    }

    val group = roomID?.let { store.room(it) }?.takeIf {
        !isLead && it.isGroup && !it.isArchived && botID in it.members
    }
    val bot = current
    val enabled = !busy && store.protocolReady && bot?.revision != null
    SummonDetailsPage("编辑 Bot", onBack) {
        if (bot != null) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                MemberAvatar(bot.copy(avatar = avatar), 80.dp, motion = store.botMotion(botID), animated = true)
                SummonTextField("名称", name, { name = it }, enabled = enabled)
            }
            AvatarPicker(avatar, showSummonPreset = isLead) { if (enabled) avatar = it }
            TextButton(enabled = enabled, onClick = { avatar = SummonAvatar.defaultFor(botID) }) { Text("恢复默认样式") }
            if (!isLead) {
                TextButton(onClick = { advanced = !advanced }) { Text(if (advanced) "高级 ▴" else "高级 ▾") }
                if (advanced) {
                    SummonTextField("团队公开职责", duty, { duty = it }, multiline = true, enabled = enabled)
                    SummonTextField("行为指令", instructions, { instructions = it }, multiline = true, enabled = enabled)
                }
            }
            Button(enabled = enabled && name.isNotBlank(), onClick = {
                val changes = buildMap<String, SummonJson> {
                    if (name.trim() != bot.name) put("name", SummonJson.Str(name.trim()))
                    if (avatar != bot.resolvedAvatar) put("avatar", avatar.toJson())
                    if (!isLead) {
                        if (instructions != bot.instructions.orEmpty()) put("instructions", SummonJson.Str(instructions))
                        if (duty != bot.publicDuty.orEmpty()) put("public_duty", SummonJson.Str(duty))
                    }
                }
                update {
                    if (changes.isNotEmpty()) current = store.updateBot(bot, *changes.toList().toTypedArray())
                    onBack()
                }
            }) { Text("保存") }
            if (group != null) {
                TextButton(enabled = enabled && group.revision != null, onClick = { confirmingKick = true }) {
                    Text("踢出群聊", color = LocalSummonPalette.current.warn)
                }
            }
        }
        if (busy || (bot == null && error == null && store.protocolReady)) CircularProgressIndicator()
        error?.let { SummonError(it) }
    }
    if (confirmingKick && group != null && bot != null) {
        AlertDialog(
            onDismissRequest = { confirmingKick = false },
            title = { Text("将「${bot.name}」移出「${group.name}」？") },
            text = { Text("其他群不受影响。以后 Summon 想邀请它回来，会先征求你的同意。") },
            dismissButton = { TextButton(onClick = { confirmingKick = false }) { Text("取消") } },
            confirmButton = {
                TextButton(onClick = {
                    confirmingKick = false
                    update {
                        store.kickBot(group, botID)
                        onBack()
                    }
                }) { Text("踢出群聊", color = LocalSummonPalette.current.warn) }
            },
        )
    }
}
