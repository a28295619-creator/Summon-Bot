package org.lin0.relay

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import java.util.Locale

internal fun languageName(tag: String): String {
    val locale = Locale.forLanguageTag(tag)
    return locale.getDisplayName(locale).takeIf { it.isNotBlank() && it != locale.language } ?: tag
}

@Composable
internal fun LanguageButton() {
    val language = LocalSummonLanguage.current
    var choosing by remember { mutableStateOf(false) }
    val current = activeStrings.tag
    val name = language.names[current] ?: languageName(current)
    val description = tr("protect.lang.a11y_open")
    TextButton(onClick = { choosing = true }, modifier = Modifier.semantics { contentDescription = description }) {
        Text("🌐 " + tr("protect.lang.title") + " · " + name)
    }
    if (choosing) {
        Dialog(onDismissRequest = { choosing = false }) {
            Surface(shape = MaterialTheme.shapes.large) {
                Column(Modifier.verticalScroll(rememberScrollState()).padding(18.dp)) {
                    Text("🌐 " + tr("protect.lang.title"), style = MaterialTheme.typography.titleLarge)
                    if (language.mode == "personal") {
                        Text(tr("protect.lang.personal_active", "language" to name))
                        TextButton(onClick = { language.choose() }) { Text(tr("protect.lang.remove_pack")) }
                    }
                    TextButton(onClick = { language.choose() }) {
                        Text(if (language.mode == "system")
                            "✓ " + tr("protect.lang.follow_system_active", "language" to language.names[language.matched])
                        else tr("protect.lang.follow_system"))
                    }
                    language.names.forEach { (tag, label) ->
                        TextButton(onClick = { language.choose(tag) }) {
                            Text(if (language.mode == "builtin" && tag == current) "✓ $label" else label)
                        }
                    }
                    Text(tr("mobile.lang.current_desc"), style = MaterialTheme.typography.bodySmall)
                    if (language.saveFailed) Text(tr("mobile.lang.error_storage_failed"), color = MaterialTheme.colorScheme.error)
                    if (language.mode != "system") {
                        TextButton(onClick = { language.choose() }) { Text(tr("protect.lang.reset_default")) }
                    }
                    Button(onClick = { choosing = false }) { Text(tr("mobile.lang.done")) }
                }
            }
        }
    }
}

@Composable
internal fun LanguagePackDialog(language: LanguageController) {
    val preview = language.preview ?: return
    val frozen = preview.frozen
    val description = tr("protect.preview.a11y_dialog")
    Dialog(onDismissRequest = language::cancel) {
        Surface(shape = MaterialTheme.shapes.large, modifier = Modifier.semantics { paneTitle = description }) {
            Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                if (frozen == null) {
                    Text(tr(preview.error ?: "mobile.lang.pack_loading"))
                    if (preview.error == null) CircularProgressIndicator()
                } else {
                    Text("🌐 " + tr("protect.preview.title", "language" to languageName(frozen.strings.tag)), style = MaterialTheme.typography.titleLarge)
                    Text(tr("protect.preview.sample_notice"))
                    Text(tr("protect.preview.all_ready", "count" to frozen.count))
                    if (frozen.fallbackCount > 0) Text(tr("protect.preview.fallback_count", "count" to frozen.fallbackCount))
                    CompositionLocalProvider(LocalSummonStrings provides frozen.strings, LocalSummonStore provides null) {
                        PackSample()
                    }
                    if (language.saveFailed) Text(tr("mobile.lang.error_storage_failed"), color = MaterialTheme.colorScheme.error)
                    Button(onClick = { language.use(preview) }) { Text(tr("protect.preview.use_on_device")) }
                }
                OutlinedButton(onClick = language::cancel) { Text(tr("protect.preview.cancel")) }
            }
        }
    }
}

@Composable
private fun PackSample() {
    val strings = LocalSummonStrings.current
    val bot = SummonBot("sample-bot", "Summon", null, SummonJson.Null, null, true, SummonJson.Null, SummonAvatar())
    val title = strings.t("lang.preview_sample.room_primary")
    val room = SummonRoom("sample-room", title, listOf("user", bot.id), emptyList(), null, null, null, null, mode = "group")
    val message = strings.t("lang.preview_sample.room_primary_msg")
    val sample = HomeEntry("sample", room = room, title = title, preview = message, fullPreview = message,
        timestamp = strings.t("time.yesterday"), sortDate = "", isHub = false, isFocus = false,
        isShelved = false, isArchived = false, isWorking = false)
    Text(strings.t("mobile.lang.preview_section_list"))
    HomeConversationRow(sample, listOf(bot), false, isSwipedOpen = false, onSwipeOpenChanged = {},
        onClick = {}, onLongClick = {}, onTogglePin = {}, onHide = {}, sampleOnly = true)
    Text(strings.t("mobile.lang.preview_section_header"))
    RoomHeaderLayout {
        HeaderSide(true, { 0f }, strings.t("common.back"), null)
        HeaderSide(false, { 0f }, strings.t("room.canvas"), null)
        RoomHeaderTitle(title, false, true, { 0f }, false, {}) { MemberAvatar(bot, 24.dp, animated = false) }
    }
    Text(strings.t("mobile.lang.preview_section_settings"))
    AppearanceControls(SummonAppearance.System, null)
}
