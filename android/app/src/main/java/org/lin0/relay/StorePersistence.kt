package org.lin0.relay

import android.util.AtomicFile
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.io.File

private fun SummonStore.snapshotFile(): File? {
    if (settings.baseURL.isEmpty()) return null
    val key = android.util.Base64.encodeToString(settings.storageKey.toByteArray(), android.util.Base64.NO_WRAP or android.util.Base64.URL_SAFE)
    val directory = key.chunked(120).fold(File(storageDirectory, "instances")) { root, part -> File(root, part) }
    return File(directory, "snapshot.json")
}

internal fun SummonStore.restoreSnapshot() {
    val current = snapshotFile() ?: return
    val composerFile = File(current.parentFile, "composer.json")
    readLocal(current)?.takeIf {
        it["nodeId"].string == activeNodeID && it["account"].string == settings.hubUsername
    }?.let(::loadSnapshot)
    readLocal(composerFile)?.let { saved ->
        otherComposers = saved["nodes"].obj.orEmpty().toMutableMap()
        val owner = saved["nodeId"].string ?: activeNodeID
        if (owner == activeNodeID) loadComposer(saved)
        else if (owner != null) {
            otherComposers[owner] = SummonJson.Obj(saved.obj.orEmpty() - "nodes")
            activeNodeID?.let { otherComposers.remove(it) }?.let(::loadComposer)
        }
    }
}

private fun SummonStore.loadSnapshot(snapshot: SummonJson) {
    val node = activeNodeID ?: return
    historyEpoch = snapshot["historyEpoch"].string
    bindReads(node, historyEpoch, cached = true)
    snapshot["unresolvedReads"].obj.orEmpty().forEach { (id, bounds) ->
        val read = bounds["read"].int ?: return@forEach
        val through = bounds["through"].int ?: return@forEach
        nodeReads[node]?.rooms?.put(id, RoomRead(read, through, hasProjection = true))
    }
    bots = (bots + snapshot["bots"].array.orEmpty().map(SummonBot::parse)).associateBy { it.id }.values.toList()
    messageHistory = messageHistory + snapshot["messageHistory"].obj.orEmpty().mapValues { (_, list) ->
        list.array.orEmpty().map { SummonMessage.parse(it, stored = true) }
    }
    fun restore(raw: SummonJson): SummonRoom {
        val room = SummonRoom.parse(raw, stored = true)
        // Unresolved bounds can be newer than the last displayed count.
        nodeReads[node]?.rooms?.get(room.id)?.restoreProvisionalCount(room.attention?.unreadCount)
        return mergingReads(room, node, messageHistory[room.id].orEmpty())
    }
    rooms = (rooms + snapshot["rooms"].array.orEmpty().map(::restore)).associateBy { it.id }.values.toList()
    shelvedRooms = (shelvedRooms + snapshot["shelvedRooms"].array.orEmpty().map(::restore)).associateBy { it.id }.values.toList()
    messageSummaries = messageSummaries + snapshot["summaries"].obj.orEmpty().mapValues { SummonMessageSummary.list(it.value) }
    lastSyncAt = (snapshot["savedAt"] as? SummonJson.Num)?.value?.toLong()
}

internal fun SummonStore.loadComposer(saved: SummonJson) {
    val messages = saved["pendingMessages"].array.orEmpty().map(SummonPendingMessage::parse).map {
        if (it.status in listOf("sending", "queued")) it.copy(status = "failed", error = null, localErrorKey = "android.store.previous") else it
    }
    pendingMessages = (pendingMessages + messages).associateBy { it.roomID to it.clientID }.values.toList()
    draftTaskIds = saved["taskIds"].obj.orEmpty().mapValues { it.value.stringValue }
    draftTaskTitles = saved["taskTitles"].obj.orEmpty().mapValues { it.value.stringValue }
    drafts = drafts + saved["drafts"].obj.orEmpty().mapValues { it.value.stringValue }
    draftAttachments = draftAttachments + saved["draftAttachments"].obj.orEmpty().mapValues { it.value.array.orEmpty().map(SummonAttachment::parse) }
    val mentions = saved["draftMentions"].obj.orEmpty().mapValues { it.value.array.orEmpty().mapNotNull { entry -> entry.string } }
    draftMentions = draftMentions + mentions
    draftReferences = draftReferences + saved["draftReferences"].obj.orEmpty().mapValues { it.value.array.orEmpty().mapNotNull(SummonReference::parse) }
    draftReplies = draftReplies + saved["draftReplies"].obj.orEmpty().mapValues { it.value.stringValue }
    val loadedDesign = saved["canvasDesignModes"].obj.orEmpty().mapNotNull { (k, v) -> SummonCanvasDesignMode.parse(v)?.let { k to it } }.toMap()
    val loadedPrefill = saved["canvasPrefills"].obj.orEmpty().mapNotNull { (k, v) -> SummonCanvasPrefill.parse(v)?.let { k to it } }.toMap()
    canvasDesignModes = canvasDesignModes + loadedDesign
    canvasPrefills = canvasPrefills + loadedPrefill
}

internal fun SummonStore.currentComposer() = SummonJson.obj(
    "nodeId" to activeNodeID.strOrNull(),
    "taskIds" to SummonJson.Obj(draftTaskIds.mapValues { SummonJson.Str(it.value) }),
    "taskTitles" to SummonJson.Obj(draftTaskTitles.mapValues { SummonJson.Str(it.value) }),
    "endpoint" to SummonJson.Str(settings.storageKey),
    "pendingMessages" to SummonJson.Arr(pendingMessages.map(SummonPendingMessage::toJson)),
    "drafts" to SummonJson.Obj(drafts.mapValues { SummonJson.Str(it.value) }),
    "draftAttachments" to SummonJson.Obj(draftAttachments.mapValues { SummonJson.Arr(it.value.map(SummonAttachment::toJson)) }),
    "draftMentions" to SummonJson.Obj(draftMentions.mapValues { it.value.toJsonStrings() }),
    "draftReplies" to SummonJson.Obj(draftReplies.mapValues { SummonJson.Str(it.value) }),
    "draftReferences" to SummonJson.Obj(draftReferences.mapValues { SummonJson.Arr(it.value.map(SummonReference::toJson)) }),
    "canvasDesignModes" to SummonJson.Obj(canvasDesignModes.mapValues { it.value.toJson() }),
    "canvasPrefills" to SummonJson.Obj(canvasPrefills.mapValues { it.value.toJson() }),
)

internal fun SummonStore.persistComposer(): Boolean {
    val target = snapshotFile() ?: return false
    val composer = SummonJson.Obj(currentComposer().obj.orEmpty() + ("nodes" to SummonJson.Obj(otherComposers.toMap())))
    return writeLocal(File(target.parentFile, "composer.json"), composer, tr("android.store.drafts"))
}

private fun SummonStore.readLocal(source: File): SummonJson? =
    runCatching { SummonJson.parse(AtomicFile(source).readFully().toString(Charsets.UTF_8)) }.getOrNull()
        ?.takeIf { it["endpoint"].string == settings.storageKey }

internal fun SummonStore.schedulePersistence() {
    persistenceJob?.cancel()
    persistenceJob = scope.launch {
        delay(220)
        persistenceJob = null
        persistNow()
    }
}

internal fun SummonStore.persistNow() {
    persistenceJob?.cancel(); persistenceJob = null
    val target = snapshotFile() ?: return
    if (!persistComposer()) return
    val trimmedHistory = messageHistory.mapValues { it.value.takeLast(100) }
    val keptMessageIDs = trimmedHistory.values.flatten().mapTo(mutableSetOf(), SummonMessage::id)
    val cachedMessages = trimmedHistory.mapValues { SummonJson.Arr(it.value.map(SummonMessage::toJson)) }
    val cachedSummaries = messageSummaries.filterKeys { it in keptMessageIDs }
        .mapValues { SummonJson.Arr(it.value.map(SummonMessageSummary::toJson)) }
    val unresolvedReads = activeReads?.rooms.orEmpty().filterValues { it.needsRefresh }.mapValues {
        val (read, through) = it.value.bounds
        SummonJson.obj("read" to read.numOrNull(), "through" to through.numOrNull())
    }
    val snapshot = SummonJson.obj(
        "unresolvedReads" to SummonJson.Obj(unresolvedReads),
        "account" to settings.hubUsername.strOrNull(),
        "endpoint" to SummonJson.Str(settings.storageKey), "nodeId" to activeNodeID.strOrNull(), "historyEpoch" to historyEpoch.strOrNull(),
        "bots" to SummonJson.Arr(bots.map(SummonBot::toJson)), "rooms" to SummonJson.Arr(rooms.map(SummonRoom::toJson)),
        "shelvedRooms" to SummonJson.Arr(shelvedRooms.map(SummonRoom::toJson)),
        "messageHistory" to SummonJson.Obj(cachedMessages),
        "summaries" to SummonJson.Obj(cachedSummaries),
        "savedAt" to SummonJson.Num((lastSyncAt ?: System.currentTimeMillis()).toDouble()),
    )
    writeLocal(target, snapshot, tr("android.store.history"))
}

private fun SummonStore.writeLocal(target: File, value: SummonJson, errorPrefix: String): Boolean {
    val file = AtomicFile(target)
    return try {
        target.parentFile?.mkdirs()
        val stream = file.startWrite()
        try { stream.write(value.bytes()); file.finishWrite(stream) }
        catch (error: Exception) { file.failWrite(stream); throw error }
        true
    } catch (error: Exception) {
        errorMessage = "$errorPrefix：" + error.localizedMessage
        false
    }
}
