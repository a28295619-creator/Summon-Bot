package org.lin0.relay

import android.content.SharedPreferences
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.lin0.relay.SummonStore.Companion.roomPath

// Keep the original node alive on selection changes. Epoch changes replace the
// whole instance so an old job can never mutate the replacement's queue.
internal class NodeReads(
    settings: SummonConnectionSettings, val nodeID: String, val epoch: String?, val resetSerial: Int,
    prefs: SharedPreferences,
) {
    val queueKey = "pending_visibility_v2_" + listOf(settings.storageKey, settings.hubUsername, nodeID, epoch)
        .joinToString("") { field -> field?.let { "${it.length}:$it" } ?: "-" }
    var verified = false
    val rooms = mutableMapOf<String, RoomRead>()
    val repairs = mutableMapOf<String, Job>()
    val attempted = mutableMapOf<String, Pair<Int, Int>>()
    val invalidated = mutableSetOf<String>()
    val flushes = mutableMapOf<String, Job>()
    val sent = mutableMapOf<String, MutableSet<SummonDeliveryMeta>>()
    val sentSeq = mutableMapOf<String, Int>()
    val pending = mutableMapOf<String, VisibilityBatch>()

    init {
        prefs.getString(queueKey, null)?.let { raw ->
            runCatching { SummonJson.parse(raw) }.getOrNull()?.obj?.forEach { (id, value) ->
                pending[id] = VisibilityBatch(value["last_read_seq"].int,
                    value["visible_results"].array.orEmpty().mapNotNull(SummonDeliveryMeta::parse).toSet())
            }
        }
    }

    fun pause() {
        verified = false
        repairs.values.toList().forEach { it.cancel() }
        repairs.clear()
        attempted.clear()
        invalidated.clear()
        flushes.values.toList().forEach { it.cancel() }
        flushes.clear()
    }
}

internal class RoomRead(private var read: Int = 0, private var through: Int = 0, private var hasProjection: Boolean = false) {
    val bounds get() = read to through
    private var sample: SummonRoomAttention? = null
    private var provisionalCount: Int? = null
    private var preview: SummonMessage? = null
    val needsRefresh: Boolean get() = hasProjection && (sample?.lastReadSeq != read || sample?.unreadThroughSeq != through)

    fun restoreProvisionalCount(count: Int?) {
        if (sample == null && count != null && count > 0) provisionalCount = count
    }

    fun observe(message: SummonMessage?) {
        val seq = message?.sequence ?: return
        if (message.isInternalOnly || message.promptResponse != null || !message.foldedIntoRoomId.isNullOrEmpty() || seq <= 0) return
        through = maxOf(through, seq)
        // Cards can expire or be withdrawn independently of the chat cursor.
        if (seq >= (preview?.sequence ?: 0)) preview = message.takeIf { it.card == null }
    }

    fun merge(attention: SummonRoomAttention?): Boolean {
        val count = attention?.unreadCount ?: return false
        val position = attention.lastReadSeq
        val upper = attention.unreadThroughSeq
        if (position == null || upper == null || position < 0 || upper < 0 || count < 0 || attention.hasUnread != (count > 0)) {
            // A count without both sequences is only a provisional badge.
            if (!hasProjection && count > 0) provisionalCount = count
            return false
        }
        // Never pair the maximum of two crossing projections with either count.
        hasProjection = true
        read = maxOf(read, position)
        through = maxOf(through, upper)
        if (position == read && upper == through) {
            sample = attention
            provisionalCount = null
        }
        return true
    }

    fun applyTo(room: SummonRoom, includePreview: Boolean = true): SummonRoom {
        val count = sample?.unreadCount ?: provisionalCount
        val base = room.attention ?: count?.let { SummonRoomAttention() }
        val last = if (includePreview && (preview?.sequence ?: 0) > (room.lastMessage?.sequence ?: 0)) preview else room.lastMessage
        return room.copy(lastMessage = last, attention = base?.copy(
            lastReadSeq = sample?.lastReadSeq, unreadThroughSeq = sample?.unreadThroughSeq,
            unreadCount = count, hasUnread = count?.let { it > 0 },
        ))
    }
}

internal fun SummonStore.bindReads(nodeID: String, epoch: String?, cached: Boolean = false) {
    val previous = nodeReads[nodeID]
    if (previous != null && previous.epoch != epoch) {
        previous.pause()
        prefs.edit().remove(previous.queueKey).apply()
        nodeReads.remove(nodeID)
        readResetSerial++
    }
    val source = nodeReads.getOrPut(nodeID) { NodeReads(settings, nodeID, epoch, readResetSerial, prefs) }
    if (cached) return
    val wasVerified = source.verified
    source.verified = true
    if (nodeID == activeNodeID) {
        // An active node can also be verified by a single room snapshot.
        remoteReadAttempts.remove(nodeID)
        deferredRoomReads.remove(nodeID)?.forEach { scheduleReadRepair(source, it, invalidate = true) }
    } else if (wasVerified || nodeID !in remoteReadAttempts) {
        // Hints during first verification share a follow-up. Once verified,
        // events merge directly and the next directory covers the backlog.
        remoteReadAttempts.remove(nodeID)
        deferredRoomReads.remove(nodeID)
    }
    source.pending.keys.toList().forEach { flushVisibility(source, it) }
}

internal fun SummonStore.canSyncReads(source: NodeReads): Boolean =
    foreground && (source.nodeID != activeNodeID || protocolReady) &&
        nodeReads[source.nodeID] === source && source.verified &&
        onlineNodes.any { it.id == source.nodeID }

internal fun SummonStore.mergingReads(
    room: SummonRoom, nodeID: String? = activeNodeID, messages: List<SummonMessage> = emptyList(),
    fromRepair: Boolean = false,
): SummonRoom {
    val source = nodeReads[nodeID ?: return room] ?: return room
    val state = source.rooms.getOrPut(room.id) { RoomRead() }
    val previous = state.bounds
    if (room.lastMessage?.roomId == room.id) state.observe(room.lastMessage)
    messages.forEach { if (it.roomId == room.id) state.observe(it) }
    val complete = state.merge(room.attention)
    if (complete && room.isGroup && state.needsRefresh) {
        if (fromRepair) source.attempted[room.id] = state.bounds
        else scheduleReadRepair(source, room.id, invalidate = state.bounds != previous)
    }
    return state.applyTo(room)
}

internal fun SummonStore.receiveRoomRead(nodeID: String, roomId: String, attention: SummonJson?, streamSerial: Int) {
    val source = nodeReads[nodeID]
    if (source == null || !source.verified) {
        deferredRoomReads.getOrPut(nodeID) { mutableSetOf() }.add(roomId)
        if (nodeID == activeNodeID) scheduleRefresh(includeRemote = false)
        else scheduleRemoteRefresh(nodeID, forDeferredReads = true)
        return
    }
    // A later signal can wake an exhausted follow-up without delaying its own merge.
    if (nodeID != activeNodeID && nodeID in deferredRoomReads && nodeID !in remoteReadAttempts) {
        scheduleRemoteRefresh(nodeID, forDeferredReads = true)
    }
    // An event without an epoch from before a reset can only invalidate the room.
    if (streamSerial < source.resetSerial || attention == null) {
        scheduleReadRepair(source, roomId, invalidate = true)
        return
    }
    val projection = SummonRoomAttention.parse(attention) ?: return
    if (projection.lastReadSeq == null || projection.unreadThroughSeq == null) return
    val state = source.rooms.getOrPut(roomId) { RoomRead() }
    if (!state.merge(projection)) return
    publishRead(source, roomId, includePreview = false)
    if (state.needsRefresh) scheduleReadRepair(source, roomId, invalidate = true)
}

internal fun SummonStore.publishRead(source: NodeReads, roomId: String, includePreview: Boolean = true) {
    if (nodeReads[source.nodeID] !== source) return
    val state = source.rooms[roomId] ?: return
    fun patch(list: List<SummonRoom>) = list.map { if (it.id == roomId) state.applyTo(it, includePreview) else it }
    if (source.nodeID == activeNodeID) {
        rooms = patch(rooms)
        shelvedRooms = patch(shelvedRooms)
        archivedRooms = patch(archivedRooms)
        schedulePersistence()
    }
    remoteNodeRooms[source.nodeID]?.let { remoteNodeRooms = remoteNodeRooms + (source.nodeID to patch(it)) }
    remoteNodeShelvedRooms[source.nodeID]?.let {
        remoteNodeShelvedRooms = remoteNodeShelvedRooms + (source.nodeID to patch(it))
    }
}

private fun SummonStore.scheduleReadRepair(source: NodeReads, roomId: String, invalidate: Boolean) {
    if (!canSyncReads(source)) return
    if (roomId in source.repairs) {
        // Merging our own reply is not a new invalidation.
        if (invalidate) source.invalidated.add(roomId)
        return
    }
    val bounds = source.rooms[roomId]?.bounds
    if (!invalidate && source.attempted[roomId] == bounds) return
    val api = client?.forNode(source.nodeID) ?: return
    val connection = connectionGeneration
    source.repairs[roomId] = scope.launch {
        try {
            for (wait in listOf(120L, 600L)) {
                delay(wait)
                if (connection != connectionGeneration || !canSyncReads(source)) return@launch
                source.invalidated.remove(roomId)
                // Remember completed attempts only. Failed requests can be retried at the same bounds.
                source.attempted.remove(roomId)
                try {
                    val snapshot = withContext(Dispatchers.IO) { api.requestJson(roomPath(roomId) + "?limit=1") }
                    if (connection != connectionGeneration || !canSyncReads(source)) return@launch
                    val room = SummonRoom.parse(snapshot["room"])
                    if (room.id != roomId) return@launch
                    if (snapshot["historyEpoch"].string != source.epoch) {
                        source.rooms[roomId]?.bounds?.let { source.attempted[roomId] = it }
                        if (source.nodeID == activeNodeID) scheduleRefresh(includeRemote = false)
                        else scheduleRemoteRefresh(source.nodeID)
                        return@launch
                    }
                    val messages = snapshot["messages"].array.orEmpty().map { SummonMessage.parse(it) }
                    mergingReads(room, source.nodeID, messages, fromRepair = true)
                    publishRead(source, roomId)
                    if (roomId !in source.attempted && roomId !in source.invalidated) return@launch
                } catch (cancelled: CancellationException) { throw cancelled }
                catch (_: Exception) { continue }
            }
        } finally {
            if (isActive) {
                source.repairs.remove(roomId)
                if (source.invalidated.remove(roomId) && connection == connectionGeneration) {
                    scheduleReadRepair(source, roomId, invalidate = true)
                }
            }
        }
    }
}
