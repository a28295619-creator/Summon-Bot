package org.lin0.relay

import android.content.Context
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

internal const val DEFAULT_FOLDER_ID = "__default__"

internal data class HomeFolder(val id: String, val name: String, val keys: List<String>)

internal data class HomeOrg(
    val pinnedKeys: List<String> = emptyList(),
    val hiddenKeys: List<String> = emptyList(),
    val folders: List<HomeFolder> = emptyList(),
    val collapsedIds: Set<String> = emptySet(),
) {
    fun isPinned(key: String) = key in pinnedKeys
    fun togglePin(key: String): HomeOrg = copy(
        pinnedKeys = if (key in pinnedKeys) pinnedKeys - key else pinnedKeys + key,
        hiddenKeys = if (key in pinnedKeys) hiddenKeys else hiddenKeys - key,
    )
    fun setHidden(key: String, hidden: Boolean): HomeOrg = if (hidden) {
        copy(
            pinnedKeys = pinnedKeys - key,
            hiddenKeys = if (key in hiddenKeys) hiddenKeys else hiddenKeys + key,
        )
    } else {
        copy(hiddenKeys = hiddenKeys - key)
    }
    fun folderIdFor(key: String): String? = folders.firstOrNull { key in it.keys }?.id
    fun move(key: String, folderId: String?): HomeOrg = copy(
        folders = folders.map { folder ->
            val stripped = folder.keys.filterNot { it == key }
            if (folder.id == folderId) folder.copy(keys = stripped + key) else folder.copy(keys = stripped)
        },
    )
    fun toggleCollapsed(id: String): HomeOrg = copy(
        collapsedIds = if (id in collapsedIds) collapsedIds - id else collapsedIds + id,
    )
    fun createFolder(rawName: String): Pair<HomeOrg, HomeFolder?> {
        val name = rawName.trim()
        if (name.isEmpty()) return this to null
        val folder = HomeFolder(UUID.randomUUID().toString().lowercase(), name, emptyList())
        return copy(folders = folders + folder) to folder
    }
    fun renameFolder(id: String, rawName: String): HomeOrg {
        val name = rawName.trim()
        if (name.isEmpty()) return this
        return copy(folders = folders.map { if (it.id == id) it.copy(name = name) else it })
    }
    fun deleteFolder(id: String): HomeOrg = copy(
        folders = folders.filterNot { it.id == id },
        collapsedIds = collapsedIds - id,
    )

    fun save(context: Context, endpoint: String) {
        val prefs = context.getSharedPreferences("SummonNative.homeOrg", Context.MODE_PRIVATE)
        val obj = JSONObject()
        obj.put("pinnedKeys", JSONArray(pinnedKeys))
        obj.put("hiddenKeys", JSONArray(hiddenKeys))
        obj.put("collapsedIds", JSONArray(collapsedIds.filterNot { it == DEFAULT_FOLDER_ID }))
        val arr = JSONArray()
        folders.forEach { f ->
            arr.put(JSONObject().put("id", f.id).put("name", f.name).put("keys", JSONArray(f.keys)))
        }
        obj.put("folders", arr)
        prefs.edit().putString("v1:" + endpoint.ifEmpty { "default" }, obj.toString()).apply()
    }

    companion object {
        fun load(context: Context, endpoint: String): HomeOrg {
            val prefs = context.getSharedPreferences("SummonNative.homeOrg", Context.MODE_PRIVATE)
            val raw = prefs.getString("v1:" + endpoint.ifEmpty { "default" }, null) ?: return HomeOrg()
            return runCatching {
                val obj = JSONObject(raw)
                val pinned = obj.optJSONArray("pinnedKeys")?.let { a -> (0 until a.length()).map { a.getString(it) } }.orEmpty()
                val hidden = obj.optJSONArray("hiddenKeys")?.let { a -> (0 until a.length()).map { a.getString(it) } }.orEmpty()
                val collapsed = obj.optJSONArray("collapsedIds")?.let { a -> (0 until a.length()).map { a.getString(it) }.filterNot { it == DEFAULT_FOLDER_ID }.toSet() }.orEmpty()
                val folders = obj.optJSONArray("folders")?.let { a ->
                    (0 until a.length()).map { idx ->
                        val f = a.getJSONObject(idx)
                        val keys = f.optJSONArray("keys")?.let { k -> (0 until k.length()).map { k.getString(it) } }.orEmpty()
                        HomeFolder(f.getString("id"), f.getString("name"), keys)
                    }
                }.orEmpty()
                HomeOrg(pinned, hidden, folders, collapsed)
            }.getOrDefault(HomeOrg())
        }
    }
}

private const val SUMMON_HUB_ROOM_ID = SummonRoom.SUMMON_HUB_ROOM_ID

internal data class HomeEntry(
    val key: String,
    val nodeId: String = "",
    val nodeName: String = "",
    val room: SummonRoom,
    val title: String,
    val preview: String,
    val fullPreview: String,
    val timestamp: String,
    val sortDate: String,
    val isHub: Boolean,
    val isFocus: Boolean,
    val isShelved: Boolean,
    val isArchived: Boolean,
    val isWorking: Boolean,
) {
    val roomId: String get() = room.id
    val pinnedPreview: String
        get() {
            if (isWorking) {
                val liveExecs = room.workState?.liveExecutions.orEmpty().filter {
                    it["status"].stringValue in liveExecStatuses
                }
                val liveExec = liveExecs.firstOrNull {
                    it["execution_ref"]["kind"].string != "conversation" && it["kind"].string != "conversation"
                } ?: liveExecs.firstOrNull()
                (liveExec?.pendingApprovalText() ?: liveExec?.get("ui_hint").packProgress())?.let { return it }
                val execText = SummonMarkdown.stripMarkdown(
                    liveExec?.get("live_progress")?.string ?: liveExec?.get("work_summary")?.string.orEmpty(),
                    singleLine = true,
                )
                if (execText.isNotEmpty()) return execText
                room.workState?.summary?.uiHint.packProgress()?.let { return it }
                val summaryText = SummonMarkdown.stripMarkdown(
                    room.workState?.summary?.detail ?: room.workState?.summary?.title.orEmpty(),
                    singleLine = true,
                )
                if (summaryText.isNotEmpty()) return summaryText
                return preview
            }
            val pending = room.pendingPrompt?.takeIf { !room.isArchived }
            if (pending != null) {
                pending.prompt?.reinviteLabels()?.let { return it.question }
                val text = SummonMarkdown.stripMarkdown(pending.preview ?: pending.title.orEmpty(), singleLine = true)
                if (text.isNotEmpty()) return text
            }
            val last = room.lastMessage
            if (last != null) {
                val body = messageSummary(last)
                if (body.isNotEmpty()) return if (last.senderId == "user") tr("chat.me_prefix", "text" to body) else body
            }
            return preview
        }
}

private data class LivePhaseItem(
    val botId: String?,
    val name: String,
    val phase: String,
    val engine: String?,
    val detail: String?,
)

private val liveExecStatuses = setOf("opening", "running", "submitted", "waiting", "queued", "needs_input", "awaiting_input")

private fun cleanLiveDetail(raw: String?): String? {
    val value = raw ?: return null
    val cleaned = SummonMarkdown.stripMarkdown(value, singleLine = true)
        .trimEnd('。', '！', '？', '!', '?', ',', '，', '；', ';', '…', '.', ' ')
        .trim()
    return cleaned.ifEmpty { null }
}

private fun engineShortName(raw: String?): String {
    val trimmed = raw?.trim().orEmpty()
    if (trimmed.isEmpty()) return ""
    return when (trimmed.lowercase()) {
        "codex" -> "Codex"
        "claude-code" -> "Claude Code"
        "agy" -> "AGY"
        "opencode" -> "OpenCode"
        "grok-build" -> "Grok Build"
        "pi" -> "Pi"
        else -> trimmed
    }
}

private fun livePhaseRank(phase: String): Int = when (phase) {
    "waiting_input" -> 5
    "session" -> 4
    "tool" -> 3
    "thinking", "waiting_return" -> 2
    "planned" -> 1
    else -> 0
}

private fun livePhaseLabel(phase: String, engine: String?, ellipsis: Boolean): String {
    val suffix = if (ellipsis) "…" else ""
    return when (phase) {
        "waiting_input" -> tr("activity.awaiting_reply") + suffix
        "session" -> {
            val normalized = engine?.trim()?.lowercase().orEmpty()
            if (normalized == "exec") {
                tr("activity.running_command") + suffix
            } else {
                val eng = engineShortName(engine)
                if (eng.isEmpty()) tr("activity.waiting_engine_generic") + suffix else tr("activity.waiting_engine", "engine" to eng) + suffix
            }
        }
        "tool" -> tr("activity.running_tool") + suffix
        "waiting_return" -> tr("activity.waiting_task") + suffix
        else -> tr("activity.thinking") + suffix
    }
}

private fun livePrimaryText(item: LivePhaseItem, ellipsis: Boolean): String =
    cleanLiveDetail(item.detail) ?: livePhaseLabel(item.phase, item.engine, ellipsis)

private fun resolveRoomLiveStatus(store: SummonStore, room: SummonRoom, sameNode: Boolean): Pair<Boolean, String?> {
    if (room.isArchived || !store.isConnected) return false to null
    val activities = if (sameNode) store.activitiesForRoom(room.id) else room.activities.orEmpty()
    val rawExecs = (if (sameNode) (store.workStateForRoom(room.id)?.liveExecutions ?: store.activeExecutionsForRoom(room.id)) else room.workState?.liveExecutions.orEmpty())
        .filter { it["status"].stringValue in liveExecStatuses }
        .sortedBy { if (it["execution_ref"]["kind"].string == "conversation" || it["kind"].string == "conversation") 1 else 0 }
    val engineByRefId = buildMap {
        for (exec in rawExecs) {
            val refId = exec["execution_ref"]["id"].string ?: exec["id"].string
            val eng = exec["engine"].string
            if (!refId.isNullOrBlank() && !eng.isNullOrBlank()) put(refId, eng)
        }
    }
    val seen = mutableSetOf<String>()
    val items = mutableListOf<LivePhaseItem>()
    for (act in activities) {
        val phase = act.phase ?: "thinking"
        if (phase == "planned") continue
        if (store.bot(act.botId)?.isPaused == true) continue
        if (!seen.add(act.botId)) continue
        val name = store.bot(act.botId)?.name ?: act.botId
        val engine = act.engine ?: act.executionRef?.id?.let { engineByRefId[it] }
        val detail = act.uiHint.packProgress() ?: cleanLiveDetail(act.detail) ?: cleanLiveDetail(act.workSummary)
        items.add(LivePhaseItem(act.botId, name, phase, engine, detail))
    }
    for (exec in rawExecs) {
        val rawBotId = exec["execution_actor"]["id"].string ?: exec["bot_id"].string.orEmpty()
        if (rawBotId.isNotEmpty() && store.bot(rawBotId)?.isPaused == true) continue
        val key = rawBotId.ifEmpty { exec["execution_ref"]["id"].string ?: exec["id"].string.orEmpty() }
        if (key.isEmpty() || !seen.add(key)) continue
        val status = exec["status"].stringValue
        val isConv = exec["execution_ref"]["kind"].string == "conversation" || exec["kind"].string == "conversation"
        val phase: String
        val engine: String?
        val detail: String?
        if (status == "needs_input" || status == "awaiting_input") {
            phase = "waiting_input"
            engine = exec["engine"].string
            val q = cleanLiveDetail(exec["pending_requests"].array?.firstOrNull()?.get("question")?.string)
            detail = exec.pendingApprovalText() ?: q?.let { tr("activity.waiting_input_detail", "detail" to it) }
        } else if (isConv) {
            phase = if (status == "waiting") "waiting_return" else "thinking"
            engine = null
            detail = exec["ui_hint"].packProgress() ?: cleanLiveDetail(exec["live_progress"].string)
        } else {
            phase = "session"
            engine = exec["engine"].string
            detail = exec["ui_hint"].packProgress() ?: cleanLiveDetail(exec["live_progress"].string) ?: cleanLiveDetail(exec["work_summary"].string)
        }
        val bot = rawBotId.takeIf { it.isNotEmpty() }?.let { store.bot(it) }
        val actorName = bot?.name ?: exec["execution_actor"]["name"].string ?: engineShortName(engine).ifEmpty { tr("protect.billing.speed.target_engines") }
        items.add(LivePhaseItem(bot?.id, actorName, phase, engine, detail))
    }
    if (items.isEmpty() && room.workState?.summary?.live == true) {
        val summary = room.workState?.summary
        val detail = summary?.uiHint.packProgress() ?: cleanLiveDetail(summary?.detail) ?: cleanLiveDetail(summary?.progress) ?: cleanLiveDetail(summary?.title)
        items.add(LivePhaseItem(null, summary?.title.orEmpty().ifEmpty { tr("activity.working") }, "session", null, detail))
    }
    if (items.isEmpty() && sameNode) {
        val opt = store.optimisticWorkForRoom(room.id)
        if (opt != null && store.bot(opt.botId)?.isPaused != true) {
            items.add(LivePhaseItem(opt.botId, store.bot(opt.botId)?.name ?: "Summon", "thinking", null, null))
        }
    }
    if (items.isEmpty()) return false to null
    val ranked = items.sortedByDescending { livePhaseRank(it.phase) }
    val substantive = ranked.filter { it.phase != "fast_read" }
    val display = substantive.ifEmpty { ranked }
    val primary = display.first()
    val hasWaitingInput = display.any { it.phase == "waiting_input" }
    val hasRunning = display.any { it.phase != "waiting_input" }
    val isLead = primary.botId == null || primary.botId == room.leadBotId || primary.name == "Summon"
    val isFocusOrHub = room.isFocus || room.id == SUMMON_HUB_ROOM_ID
    val text = if (isFocusOrHub) {
        when {
            hasWaitingInput -> if (isLead) livePrimaryText(primary, ellipsis = true) else "${primary.name} · ${livePrimaryText(primary, ellipsis = false)}"
            display.size > 1 -> tr("activity.members_working", "count" to display.size)
            isLead -> livePrimaryText(primary, ellipsis = true)
            else -> "${primary.name} · ${livePrimaryText(primary, ellipsis = false)}"
        }
    } else {
        when {
            hasWaitingInput -> if (primary.botId != null) "${primary.name} · ${livePrimaryText(primary, ellipsis = false)}" else livePrimaryText(primary, ellipsis = true)
            display.size > 1 -> tr("activity.members_working", "count" to display.size)
            primary.botId != null -> "${primary.name} · ${livePrimaryText(primary, ellipsis = false)}"
            else -> livePrimaryText(primary, ellipsis = true)
        }
    }
    return (hasRunning || hasWaitingInput) to text
}

@Composable
internal fun HomeContext.rememberEntries(): List<HomeEntry> {
    val allEntries = remember(activeStrings, store.rooms, store.bots, store.hubNodes, store.filterNodeID, store.remoteNodeRooms, store.remoteNodeBots, store.isConnected, store.settings.userName, store.roomActivities, store.roomWorkStates, store.roomExecutions, store.optimisticRoomWork, store.activeNodeID) {
        val groupRooms = store.rooms.filter { it.isGroup }
        val multiOnline = store.onlineNodes.size > 1

        val sourceItems = if (store.hubNodes.isEmpty()) {
            groupRooms.map { Triple("", "", it) }
        } else {
            store.mixedGroupRooms
        }
        sourceItems
            .map { (nodeId, nodeName, room) ->
                val last = room.lastMessage
                val sameNode = nodeId.isEmpty() || nodeId == store.activeNodeID
                val (isWorkingRoom, livePreview) = resolveRoomLiveStatus(store, room, sameNode)
                val summary = when {
                    livePreview != null -> livePreview
                    last != null && last.card != null -> {
                        val c = last.card
                        val src = c["source_room_name"].string ?: c["title"].string ?: when (c["kind"].string) {
                            "reminder" -> tr("chat.reminder_fallback")
                            "idea" -> tr("chat.idea_fallback")
                            else -> tr("chat.feed_fallback")
                        }
                        "$src：${messageSummary(last)}"
                    }
                    last != null && room.isFocus -> {
                        val body = messageSummary(last)
                        when {
                            last.senderId == "user" -> tr("chat.me_prefix", "text" to body)
                            last.senderId == room.leadBotId || store.name(last) == "Summon" -> body
                            else -> "${store.name(last)}：$body"
                        }
                    }
                    last != null -> "${store.name(last)}：${messageSummary(last)}"
                    room.isHub -> tr("mobile.home.hub_preview_idle")
                    room.isFocus -> tr("mobile.home.focus_preview_idle")
                    else -> tr("room.start_chat")
                }
                val full = if (last != null) {
                    SummonMarkdown.stripMarkdown(last.content, singleLine = false).ifEmpty { summary }
                } else if (room.isHub) tr("composer.placeholder_hub") else tr("mobile.home.room_empty_full")
                val entryKey = if (multiOnline && nodeId.isNotEmpty()) "room:$nodeId:${room.id}" else "room:${room.id}"
                HomeEntry(
                    key = entryKey,
                    nodeId = nodeId,
                    nodeName = if (multiOnline) nodeName else "",
                    room = room,
                    title = if (multiOnline && nodeName.isNotEmpty()) "${room.name} · $nodeName" else room.name,
                    preview = summary,
                    fullPreview = full,
                    timestamp = formatSummonTime(last?.createdAt),
                    sortDate = last?.createdAt ?: room.updatedAt ?: room.createdAt.orEmpty(),
                    isHub = room.id == SUMMON_HUB_ROOM_ID,
                    isFocus = room.isFocus,
                    isShelved = room.isShelved,
                    isArchived = room.isArchived,
                    isWorking = isWorkingRoom,
                )
            }
            .sortedWith(compareByDescending<HomeEntry> { it.sortDate }.thenBy { it.title })
    }
    return allEntries
}

internal class HomeSections(
    val allEntries: List<HomeEntry>,
    val hiddenEntries: List<HomeEntry>,
    val filteredEntries: List<HomeEntry>,
    val trimmedQuery: String,
    val hubEntry: HomeEntry?,
    val focusEntries: List<HomeEntry>,
    val assistantRooms: List<SummonRoom>,
    val pinnedEntries: List<HomeEntry>,
    val unpinnedEntries: List<HomeEntry>,
    val defaultEntries: List<HomeEntry>,
)

@Composable
internal fun HomeContext.rememberSections(allEntries: List<HomeEntry>): HomeSections {
    val hiddenSet = remember(org.hiddenKeys) { org.hiddenKeys.toSet() }
    val visibleEntries = remember(allEntries, hiddenSet) { allEntries.filterNot { it.key in hiddenSet } }
    val hiddenEntries = remember(allEntries, hiddenSet) { allEntries.filter { it.key in hiddenSet } }
    val assistantRooms = remember(activeStrings, store.shelvedRooms, store.archivedRooms) {
        (store.shelvedRooms + store.archivedRooms)
            .filter { it.isGroup }
            .sortedByDescending { it.lastMessage?.createdAt ?: it.updatedAt ?: it.shelvedAt ?: it.archivedAt ?: it.createdAt.orEmpty() }
    }

    val trimmedQuery = ui.query.trim()
    val filteredEntries = remember(activeStrings, visibleEntries, assistantRooms, trimmedQuery, store.bots, store.activeNodeID) {
        if (trimmedQuery.isEmpty()) visibleEntries
        else {
            val extraAssistantEntries = assistantRooms.map { room ->
                val last = room.lastMessage
                val summary = if (last != null) "${store.name(last)}：${messageSummary(last)}" else if (room.isArchived) tr("common.disabled") else tr("mobile.home.shelved_badge")
                HomeEntry(
                    key = "room:${room.id}",
                    room = room,
                    title = room.name,
                    preview = summary,
                    fullPreview = SummonMarkdown.stripMarkdown(last?.content.orEmpty(), singleLine = false).ifEmpty { summary },
                    timestamp = formatSummonTime(last?.createdAt),
                    sortDate = last?.createdAt ?: room.updatedAt ?: room.shelvedAt ?: room.archivedAt ?: room.createdAt.orEmpty(),
                    isHub = false,
                    isFocus = room.isFocus,
                    isShelved = room.isShelved,
                    isArchived = room.isArchived,
                    isWorking = false,
                )
            }
            (visibleEntries + extraAssistantEntries)
                .distinctBy { it.nodeId.ifEmpty { store.activeNodeID.orEmpty() } to it.roomId }
                .filter { it.title.contains(trimmedQuery, ignoreCase = true) || it.preview.contains(trimmedQuery, ignoreCase = true) }
        }
    }
    val entryByKey = remember(visibleEntries) { visibleEntries.associateBy { it.key } }
    val hubEntry = if (trimmedQuery.isEmpty()) {
        visibleEntries.firstOrNull { it.isHub && (store.activeNodeID == null || it.nodeId.isEmpty() || it.nodeId == store.activeNodeID) }
            ?: visibleEntries.firstOrNull { it.isHub }
    } else null
    val focusEntries = if (trimmedQuery.isEmpty()) {
        visibleEntries
            .filter { it.isFocus && (hubEntry?.nodeId.isNullOrEmpty() || it.nodeId.isEmpty() || it.nodeId == hubEntry?.nodeId) }
            .sortedWith(
                compareByDescending<HomeEntry> { it.sortDate }
                    .thenBy { it.title },
            )
    } else emptyList()
    val nonHubProjectVisible = visibleEntries.filterNot { it.isHub || it.isFocus }
    val serverPinnedKeys = nonHubProjectVisible.filter { it.room.isPinnedByPolicy }.map { it.key }.toSet()
    val pinnedByLocalOrder = if (trimmedQuery.isEmpty()) {
        org.pinnedKeys.mapNotNull { entryByKey[it] }.filter { it.key in serverPinnedKeys }
    } else emptyList()
    val pinnedByLocalSet = pinnedByLocalOrder.map { it.key }.toSet()
    val serverPinnedExtra = if (trimmedQuery.isEmpty()) {
        nonHubProjectVisible.filter { it.room.isPinnedByPolicy && it.key !in pinnedByLocalSet }
    } else emptyList()
    val pinnedEntries = pinnedByLocalOrder + serverPinnedExtra
    val pinnedSet = pinnedEntries.map { it.key }.toSet()
    val unpinnedEntries = if (trimmedQuery.isEmpty()) nonHubProjectVisible.filterNot { it.key in pinnedSet } else filteredEntries
    val assignedKeys = org.folders.flatMap { it.keys }.toSet()
    val defaultEntries = unpinnedEntries.filter { it.key !in assignedKeys }
    return HomeSections(
        allEntries, hiddenEntries, filteredEntries, trimmedQuery, hubEntry, focusEntries, assistantRooms, pinnedEntries,
        unpinnedEntries, defaultEntries,
    )
}

internal fun messageSummary(message: SummonMessage): String {
    message.platformBody()?.let { return it }
    message.card?.let { c ->
        val s = SummonMarkdown.stripMarkdown(c["summary"].string ?: c["title"].string ?: message.content, singleLine = true)
        if (s.isNotEmpty()) return s
    }
    val cleaned = SummonMarkdown.stripMarkdown(message.content, singleLine = true)
    if (cleaned.isNotEmpty()) return cleaned
    message.prompt?.get("title")?.string?.let { title ->
        val cleanTitle = SummonMarkdown.stripMarkdown(title, singleLine = true)
        if (cleanTitle.isNotEmpty()) return cleanTitle
    }
    message.prompt?.get("questions")?.array?.firstOrNull()?.get("label")?.string?.let { label ->
        val cleanLabel = SummonMarkdown.stripMarkdown(label, singleLine = true)
        if (cleanLabel.isNotEmpty()) return cleanLabel
    }
    if (message.attachments.isNotEmpty()) return tr("mobile.chat.attachment_summary_prefix", "names" to message.attachments.joinToString("、") { it.name })
    return if (message.references.isEmpty()) tr("chat.message_fallback") else tr("chat.shared_reference")
}
