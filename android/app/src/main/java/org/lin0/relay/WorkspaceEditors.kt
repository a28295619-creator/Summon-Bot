package org.lin0.relay

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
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
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import java.time.Instant

@Composable
internal fun SummonChoice(label: String, value: String, choices: List<Pair<String, String>>, update: (String) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    Column {
        val selected = choices.firstOrNull { it.first == value }?.second ?: value.ifEmpty { tr("mobile.resources.choose_placeholder") }
        TextButton(onClick = { expanded = true }, modifier = Modifier.fillMaxWidth()) { Text("$label · $selected") }
        DropdownMenu(expanded, { expanded = false }, modifier = Modifier.heightIn(max = 320.dp)) {
            choices.forEach { (id, text) ->
                DropdownMenuItem(text = { Text(text) }, onClick = { update(id); expanded = false })
            }
        }
    }
}

@Composable
private fun SummonEditDialog(
    store: SummonStore, title: String, close: () -> Unit, valid: Boolean = true,
    load: (suspend () -> Unit)? = null, workspaceAuthorization: Boolean = false, save: suspend () -> Unit,
    fields: @Composable () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(load != null) }
    var loaded by remember { mutableStateOf(load == null) }
    var retry by remember { mutableStateOf(0) }
    var error by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(retry, store.protocolReady) {
        if (load == null || !store.protocolReady) { busy = false; return@LaunchedEffect }
        busy = true; error = null
        try { load(); loaded = true }
        catch (cancelled: CancellationException) { throw cancelled }
        catch (failure: Exception) { error = failure.localizedMessage }
        finally { busy = false }
    }
    AlertDialog(onDismissRequest = { if (!busy) close() }, title = { Text(title) }, text = {
        Column(Modifier.heightIn(max = 500.dp).verticalScroll(rememberScrollState())) {
            fields()
            if (busy) CircularProgressIndicator()
            error?.let { SummonError(it) }
        }
    }, confirmButton = {
        TextButton(enabled = !busy && store.protocolReady && (valid || !loaded), onClick = {
            if (!loaded) { retry++; return@TextButton }
            busy = true; error = null
            scope.launch {
                try { save(); close() }
                catch (cancelled: CancellationException) { throw cancelled }
                catch (failure: Exception) { error = failure.localizedMessage }
                finally { busy = false }
            }
        }) { Text(if (!loaded) tr("update.reload_web") else tr(if (workspaceAuthorization) "mobile.protect.oauth.save" else "common.save")) }
    }, dismissButton = { TextButton(enabled = !busy, onClick = close) { Text(tr(if (workspaceAuthorization) "protect.auth.oauth.cancel" else "common.cancel")) } })
}

@Composable
internal fun ExecutionEditor(store: SummonStore, close: () -> Unit) {
    var directories by remember { mutableStateOf<List<SummonJson>>(emptyList()) }
    var workspace by remember { mutableStateOf("") }
    var input by remember { mutableStateOf("") }
    val requestID = remember(workspace, input) { SummonStore.newID() }
    SummonEditDialog(store, tr("mobile.resources.open_local_exec_title"), close, valid = input.isNotBlank(), load = {
        directories = store.list("/api/workspaces")
    }, save = {
        val payload = SummonJson.Obj(buildMap {
            put("engine", SummonJson.Str("exec"))
            put("input", SummonJson.obj("shell" to SummonJson.Str(input)))
            if (workspace.isNotEmpty()) put("workspace", SummonReference("workspace", workspace).toJson())
        })
        store.request("/api/executions", "POST", payload, requestID)
    }) {
        SummonChoice(tr("mobile.resources.exec_dir_section"), workspace, listOf("" to tr("mobile.resources.default_dir")) + directories.choices()) { workspace = it }
        SummonTextField(tr("mobile.resources.shell_command"), input, { input = it }, multiline = true)
    }
}

@Composable
internal fun FileEditor(store: SummonStore, space: SummonReference? = null, before: SummonJson = SummonJson.Null,
                        original: String = "", close: () -> Unit) {
    var selection by remember(before, space) { mutableStateOf(space ?: SummonReference.parse(before["space"])) }
    var path by remember(before) { mutableStateOf(before["path"].string.orEmpty()) }
    var text by remember(before, original) { mutableStateOf(original) }
    val spaces = store.rooms.map { SummonReference("room", it.id) to it.name } +
        store.bots.map { SummonReference("bot", it.id) to (tr("mobile.resources.bot_private_files", "name" to it.name)) }
    SummonEditDialog(store, if (before == SummonJson.Null) tr("mobile.resources.add_file") else tr("mobile.resources.edit_file"), close,
        valid = path.isNotBlank() && selection != null, save = {
            val target = selection ?: return@SummonEditDialog
            val body = SummonJson.Obj(buildMap {
                put("space", target.toJson())
                put("path", SummonJson.Str(path.trim()))
                put("content_or_source", SummonJson.Str(text))
                before["revision"].int?.let {
                    put("revision", it.numOrNull())
                    if (before["sources"].array != null) put("sources", before["sources"])
                }
            })
            store.request("/api/files", "POST", body, SummonStore.newID())
        }) {
        if (before == SummonJson.Null && space == null) {
            val key = selection?.let { it.kind + ":" + it.id }.orEmpty()
            SummonChoice(tr("mobile.resources.file_space"), key, spaces.map { (ref, name) -> (ref.kind + ":" + ref.id) to name }) { chosen ->
                selection = spaces.firstOrNull { (ref, _) -> ref.kind + ":" + ref.id == chosen }?.first
            }
        }
        SummonTextField(tr("mobile.resources.file_path"), path, { path = it }, enabled = before == SummonJson.Null)
        SummonTextField(tr("mobile.resources.body_text"), text, { text = it }, multiline = true)
    }
}

@Composable
internal fun WakeupEditor(store: SummonStore, item: SummonJson, space: SummonReference?, close: () -> Unit) {
    val rule = item["rule"]
    val room = space?.takeIf { it.kind == "room" }?.let { store.room(it.id) }
    var kind by remember(item) { mutableStateOf(rule["kind"].string ?: "event") }
    var roomID by remember(item) { mutableStateOf(rule["room"].string ?: rule["room"]["id"].string
        ?: rule["scope"]["id"].string.takeIf { rule["scope"]["kind"].string == "room" }
        ?: room?.id.orEmpty().takeIf { item == SummonJson.Null }.orEmpty()) }
    val selectedRoom = store.room(roomID)
    val bots = if (selectedRoom != null) store.bots.filter { it.id in selectedRoom.members } else store.bots
    var botID by remember(item) { mutableStateOf(item["bot_id"].string
        ?: space?.takeIf { it.kind == "bot" }?.id ?: bots.firstOrNull()?.id.orEmpty()) }
    var mode by remember(item) { mutableStateOf(rule["mode"].string ?: "all") }
    var eventType by remember(item) { mutableStateOf(rule["type"].string ?: "message") }
    var author by remember(item) { mutableStateOf(rule["author"]["id"].string.orEmpty()) }
    var referenceKind by remember(item) { mutableStateOf(rule["ref"]["kind"].string.orEmpty()) }
    var referenceID by remember(item) { mutableStateOf(rule["ref"]["id"].string.orEmpty()) }
    var at by remember(item) { mutableStateOf(initialWakeupTime(rule["at"].string)) }
    val storedInterval = (rule["interval_ms"] as? SummonJson.Num)?.value
    val initialInterval = storedInterval?.let { (it / 60_000.0).toString() }.orEmpty()
    var interval by remember(item) { mutableStateOf(initialInterval) }
    var enabled by remember(item) { mutableStateOf(item["enabled"].bool ?: true) }

    SummonEditDialog(store, if (item == SummonJson.Null) tr("mobile.resources.add_wakeup") else tr("mobile.resources.edit_wakeup"), close, valid = botID.isNotEmpty(), save = {
        val settings = SummonJson.Obj(buildMap {
            put("kind", SummonJson.Str(kind))
            when (kind) {
                "room_base" -> { put("room", SummonJson.Str(roomID)); put("mode", SummonJson.Str(mode)) }
                "time" -> {
                    val purpose = try { parseWakeupTime(at) }
                    catch (_: Exception) { throw SummonApiException(tr("mobile.resources.err_invalid_time")) }
                    put("at", SummonJson.Str(purpose.toString()))
                    if (interval.isNotBlank()) {
                        val milliseconds = if (interval == initialInterval) storedInterval
                            else interval.toDoubleOrNull()?.let { kotlin.math.round(it * 60_000) }
                        if (milliseconds == null || !milliseconds.isFinite() || milliseconds !in 1000.0..9_007_199_254_740_991.0) {
                            throw SummonApiException(tr("mobile.resources.err_min_interval"))
                        }
                        put("interval_ms", SummonJson.Num(milliseconds))
                    }
                    if (roomID.isNotEmpty()) put("scope", SummonReference("room", roomID).toJson())
                    else if (rule["scope"].obj != null && rule["scope"]["kind"].string != "room") put("scope", rule["scope"])
                }
                else -> {
                    put("type", SummonJson.Str(eventType.trim()))
                    if (roomID.isNotEmpty()) put("room", SummonJson.Str(roomID))
                    if (author.isNotEmpty()) put("author", if (author == rule["author"]["id"].string) rule["author"]
                        else SummonReference(if (author == "user") "user" else "bot", author).toJson())
                    val type = referenceKind.trim()
                    val id = referenceID.trim()
                    if (type.isEmpty() != id.isEmpty()) throw SummonApiException(tr("mobile.resources.err_ref_pair"))
                    if (type.isNotEmpty()) put("ref", SummonReference(type, id).toJson())
                }
            }
        })
        val body = SummonJson.Obj(buildMap {
            put("bot", SummonJson.Str(botID)); put("event_or_time", settings); put("enabled", SummonJson.Bool(enabled))
            item["id"].string?.let { put("id", SummonJson.Str(it)); put("revision", item["revision"]) }
        })
        store.request("/api/wakeups", "POST", body, SummonStore.newID())
    }) {
        if (item == SummonJson.Null) {
            SummonChoice(tr("mobile.resources.target_bot"), botID, bots.map { it.id to it.name }) { botID = it }
            SummonChoice(tr("mobile.resources.rule_type"), kind, listOf("event" to tr("mobile.resources.type_event"), "time" to tr("mobile.work.scheduled_reminder_plain"))) { kind = it }
        }
        if (kind == "room_base") {
            SummonChoice(tr("mobile.resources.watch_mode"), mode, listOf("all" to tr("mobile.resources.mode_all_messages"), "mentions" to tr("mobile.resources.mode_mentions"))) { mode = it }
        } else {
            SummonChoice(tr("mobile.resources.room_scope"), roomID, listOf("" to tr("mobile.resources.all_accessible_spaces")) + store.rooms
                .filter { item == SummonJson.Null || botID in it.members || it.id == roomID }.map { it.id to it.name }) { id ->
                roomID = id
                val nextRoom = store.room(id)
                if (item == SummonJson.Null && nextRoom != null && botID !in nextRoom.members) botID = ""
            }
            if (kind == "time") {
                SummonTextField(tr("android.resources.reminder_time"), at, { at = it })
                SummonTextField(tr("mobile.resources.repeat_minutes_optional"), interval, { interval = it })
            } else {
                SummonTextField(tr("mobile.resources.event_type"), eventType, { eventType = it })
                val authors = listOf("" to tr("mobile.resources.any_author"), "user" to store.userDisplayName) + bots.map { it.id to it.name }
                val saved = rule["author"]["id"].string
                val choices = if (saved != null && authors.none { it.first == saved }) authors + (saved to tr("mobile.resources.current_author", "id" to saved)) else authors
                SummonChoice(tr("mobile.resources.author_label"), author, choices) { author = it }
                SummonTextField(tr("mobile.resources.ref_kind_optional"), referenceKind, { referenceKind = it })
                SummonTextField(tr("mobile.resources.ref_id_optional"), referenceID, { referenceID = it })
            }
        }
        SummonToggle(tr("common.enable"), enabled) { enabled = it }
    }
}

private val wakeupTimeFormat = java.time.format.DateTimeFormatter.ofPattern("uuuu-MM-dd HH:mm")
    .withResolverStyle(java.time.format.ResolverStyle.STRICT)

private fun initialWakeupTime(value: String?): String =
    (parseSummonDate(value) ?: Instant.now()).atZone(java.time.ZoneId.systemDefault()).format(wakeupTimeFormat)

private fun parseWakeupTime(value: String): Instant =
    java.time.LocalDateTime.parse(value.trim(), wakeupTimeFormat).atZone(java.time.ZoneId.systemDefault()).toInstant()

@Composable
internal fun DirectoryEditor(store: SummonStore, item: SummonJson, close: () -> Unit) {
    var name by remember(item) { mutableStateOf(item["name"].string.orEmpty()) }
    var path by remember(item) { mutableStateOf(item["path"].string.orEmpty()) }
    var write by remember(item) { mutableStateOf(item["write"].bool ?: false) }
    SummonEditDialog(store, if (item == SummonJson.Null) tr("mobile.resources.register_dir") else tr("mobile.resources.edit_dir"), close, name.isNotBlank() && path.isNotBlank(), workspaceAuthorization = true, save = {
        val id = item["id"].string
        val body = SummonJson.Obj(buildMap {
            put("name", SummonJson.Str(name.trim())); put("path", SummonJson.Str(path.trim())); put("write", SummonJson.Bool(write))
            if (id != null) put("revision", item["revision"])
        })
        store.request(if (id == null) "/api/workspaces" else "/api/workspaces/" + SummonApiClient.component(id), if (id == null) "POST" else "PATCH", body)
    }) {
        SummonTextField(tr("mobile.resources.dir_name"), name, { name = it })
        SummonTextField(tr("mobile.resources.abs_path"), path, { path = it })
        val label = tr("protect.auth.oauth.workspace_write_label")
        Row(Modifier.padding(vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
            Checkbox(write, { write = it }, Modifier.semantics { contentDescription = label })
            Text(label, Modifier.clearAndSetSemantics {})
        }
    }
}

@Composable
internal fun SummonToggle(label: String, enabled: Boolean, update: (Boolean) -> Unit) {
    Row(Modifier.padding(vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
        Checkbox(enabled, update)
        Text(label)
    }
}

private fun List<SummonJson>.choices(): List<Pair<String, String>> =
    mapNotNull { item -> item["id"].string?.let { id -> id to (item["name"].string ?: id) } }
