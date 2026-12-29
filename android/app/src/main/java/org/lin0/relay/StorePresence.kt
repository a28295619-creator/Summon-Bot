package org.lin0.relay

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.lin0.relay.SummonStore.Companion.newID

internal fun SummonStore.presenceDeviceId(): String {
    val key = "presence_device_id_v1"
    val existing = prefs.getString(key, null)
    if (!existing.isNullOrBlank()) return existing
    val created = "android-${newID()}"
    prefs.edit().putString(key, created).apply()
    return created
}

internal fun SummonStore.startPresenceLoop() {
    presenceJob?.cancel()
    val connection = connectionGeneration
    val hiddenAt = prefs.getLong("presence_hidden_at_v1", 0L)
    val awayMs = if (hiddenAt > 0L) System.currentTimeMillis() - hiddenAt else 0L
    if (awayMs >= 15L * 60L * 1000L) {
        reportPresenceTransition("focus_return", activeRoomID)
    } else {
        reportPresenceTransition("heartbeat", activeRoomID)
    }
    presenceJob = scope.launch {
        while (isActive) {
            delay(30_000L)
            if (!foreground || connection != connectionGeneration) return@launch
            reportPresenceTransition("heartbeat", activeRoomID)
        }
    }
}

internal fun SummonStore.recordRoomOpenedPresence(roomId: String) {
    composingRoomId?.takeIf { it != roomId }?.let { prevRoom ->
        composingRoomId = null
        reportPresenceTransition("heartbeat", prevRoom, composing = false)
    }
    val key = "presence_room_opened_v1_$roomId"
    val now = System.currentTimeMillis()
    val prev = prefs.getLong(key, 0L)
    prefs.edit().putLong(key, now).apply()
    if (prev > 0L && now - prev >= 12L * 3600L * 1000L) {
        reportPresenceTransition("room_entered", roomId)
    } else {
        reportPresenceTransition("heartbeat", roomId)
    }
    // Only flush previously queued offline visibility items; never mark preloaded messages as displayed on room open!
    activeReads?.let { flushVisibility(it, roomId) }
}

fun SummonStore.reportPresenceTransition(type: String, roomId: String? = null, composing: Boolean? = null) {
    val api = client ?: return
    if (!protocolReady) return
    val devId = presenceDeviceId()
    val activeId = if (type == "hidden") null else (roomId ?: activeRoomID)
    val body = SummonJson.Obj(buildMap {
        put("type", SummonJson.Str(type))
        put("device_id", SummonJson.Str(devId))
        put("active_room_id", activeId.strOrNull())
        (roomId ?: activeId)?.let { put("room_id", SummonJson.Str(it)) }
        if (composing != null) put("composing", SummonJson.Bool(composing))
    })
    scope.launch(Dispatchers.IO) {
        runCatching { api.requestJson("/api/presence/transition", "POST", body) }
    }
}

fun SummonStore.reportComposing(roomId: String, active: Boolean) {
    val now = System.currentTimeMillis()
    if (active) {
        if (composingRoomId != roomId || now - composingLastSentAtMs >= 5_000L) {
            composingRoomId = roomId
            composingLastSentAtMs = now
            reportPresenceTransition("heartbeat", roomId, composing = true)
        }
    } else if (composingRoomId == roomId) {
        composingRoomId = null
        reportPresenceTransition("heartbeat", roomId, composing = false)
    }
}

internal data class VisibilityBatch(val lastSeq: Int?, val items: Set<SummonDeliveryMeta>)

internal data class VisibilityContext(val connection: Int, val node: Int, val epoch: String?)

internal fun SummonStore.visibilityContext(roomId: String): VisibilityContext? {
    if (!foreground || activeRoomID != roomId || activeReads == null) return null
    return VisibilityContext(connectionGeneration, nodeGeneration, historyEpoch)
}

internal fun SummonStore.reportVisibilitySnapshot(roomId: String, lastReadSeq: Int?, visibleResults: List<SummonDeliveryMeta>) {
    val source = activeReads ?: return
    val previous = source.pending[roomId]
    val sequence = maxOf(previous?.lastSeq ?: 0, lastReadSeq ?: 0).takeIf { it > (source.sentSeq[roomId] ?: 0) }
    val items = previous?.items.orEmpty() + visibleResults.filterNot { it in source.sent[roomId].orEmpty() }
    if (sequence == null && items.isEmpty()) return
    val batch = VisibilityBatch(sequence, items)
    if (previous != batch) {
        source.pending[roomId] = batch
        saveVisibility(source)
    }
    flushVisibility(source, roomId)
}

private fun SummonStore.saveVisibility(source: NodeReads) {
    if (source.pending.isEmpty()) {
        prefs.edit().remove(source.queueKey).apply()
        return
    }
    val saved = SummonJson.Obj(source.pending.mapValues { (_, entry) ->
        SummonJson.obj(
            "last_read_seq" to entry.lastSeq.numOrNull(),
            "visible_results" to SummonJson.Arr(entry.items.map(SummonDeliveryMeta::toJson)),
        )
    })
    prefs.edit().putString(source.queueKey, saved.encode().toString()).apply()
}

internal fun SummonStore.flushVisibility(source: NodeReads, roomId: String) {
    if (!canSyncReads(source) || roomId in source.flushes || roomId !in source.pending) return
    val api = client?.forNode(source.nodeID) ?: return
    val connection = connectionGeneration
    val devId = presenceDeviceId()
    // All queue mutations stay on Main. Save before IO, and subtract only the
    // submitted sequence and exact result versions from the latest entry.
    val job = scope.launch(start = CoroutineStart.LAZY) {
        try {
            while (isActive && connection == connectionGeneration && canSyncReads(source)) {
                val entry = source.pending[roomId] ?: break
                val chunk = entry.items.take(64)
                val body = SummonJson.Obj(buildMap {
                    put("device_id", SummonJson.Str(devId))
                    put("room_id", SummonJson.Str(roomId))
                    entry.lastSeq?.let { put("last_read_seq", SummonJson.Num(it.toDouble())) }
                    put("visible_results", SummonJson.Arr(chunk.map { item ->
                        SummonJson.obj(
                            "result_id" to SummonJson.Str(item.resultId),
                            "result_revision" to SummonJson.Num(item.resultRevision.toDouble()),
                            "room_id" to SummonJson.Str(roomId),
                        )
                    }))
                })
                val result = try {
                    withContext(Dispatchers.IO) {
                        ensureActive()
                        api.requestJson("/api/delivery/visibility", "POST", body)
                    }
                } catch (cancelled: CancellationException) { throw cancelled }
                catch (_: Exception) {
                    if (source.pending[roomId] != entry) continue
                    break
                }
                if (connection != connectionGeneration || !canSyncReads(source) ||
                    result["ok"].bool != true || result["room_id"].string != roomId) break
                val latest = source.pending[roomId] ?: break
                val attention = result["attention"]
                receiveRoomRead(source.nodeID, roomId, attention, source.resetSerial)
                var sequence = latest.lastSeq
                val sent = entry.lastSeq
                if (sent != null && (attention["last_read_seq"].int ?: 0) >= sent) {
                    source.sentSeq[roomId] = maxOf(sent, source.sentSeq[roomId] ?: 0)
                    if ((sequence ?: 0) <= sent) sequence = null
                }
                source.sent.getOrPut(roomId) { mutableSetOf() }.addAll(chunk)
                val remaining = latest.items - chunk.toSet()
                if (remaining.isEmpty() && sequence == null) source.pending.remove(roomId)
                else source.pending[roomId] = VisibilityBatch(sequence, remaining)
                saveVisibility(source)
                if (remaining.isEmpty() && sequence == sent) break
            }
        } finally {
            if (isActive) source.flushes.remove(roomId)
        }
    }
    source.flushes[roomId] = job
    job.start()
}
