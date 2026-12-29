package org.lin0.relay

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.joinAll
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.lin0.relay.SummonStore.Companion.roomPath

private fun speedTargetMapKey(roomID: String, targetKey: String): String = "$roomID|$targetKey"

internal data class SpeedToggleIntent(
    val seq: Int,
    val connectionId: String?,
    val modelId: String?,
    val billingMode: String?,
    val costAuthorized: Boolean,
)

internal fun SummonStore.mergeRoomSpeed(roomID: String, incoming: SummonRoomSpeed?): SummonRoomSpeed? {
    if (incoming == null) return roomSpeedSnapshots[roomID] ?: room(roomID)?.inferenceSpeed
    if (!incoming.hasTargets) {
        val prev = roomSpeedSnapshots[roomID] ?: room(roomID)?.inferenceSpeed
        val next = if (prev?.hasTargets == true) {
            prev.copy(active = incoming.active, hasActiveTaskSpeed = incoming.hasActiveTaskSpeed)
        } else {
            incoming
        }
        roomSpeedSnapshots = roomSpeedSnapshots + (roomID to next)
        return next
    }

    fun mergeTarget(raw: SummonSpeedTarget): SummonSpeedTarget {
        val mapKey = speedTargetMapKey(roomID, raw.targetKey)
        val known = knownSpeedTargets[mapKey]
        return if (known != null && known.revision > raw.revision) {
            known
        } else {
            knownSpeedTargets[mapKey] = raw
            raw
        }
    }

    val mergedChat = incoming.chat?.let(::mergeTarget)
    val mergedEngines = incoming.engines.map(::mergeTarget)
    val merged = incoming.copy(
        hasTargets = true,
        chat = mergedChat,
        engines = mergedEngines,
    )
    roomSpeedSnapshots = roomSpeedSnapshots + (roomID to merged)
    return merged
}

internal fun SummonStore.applyRoomSpeedSnapshot(roomID: String, incoming: SummonRoomSpeed) {
    val merged = mergeRoomSpeed(roomID, incoming) ?: return
    rooms = rooms.map { if (it.id == roomID) it.copy(inferenceSpeed = merged) else it }
    shelvedRooms = shelvedRooms.map { if (it.id == roomID) it.copy(inferenceSpeed = merged) else it }
    archivedRooms = archivedRooms.map { if (it.id == roomID) it.copy(inferenceSpeed = merged) else it }
}

internal fun SummonStore.effectiveRoomSpeed(
    roomID: String,
    includeOptimistic: Boolean = true,
): SummonRoomSpeed? {
    val base = roomSpeedSnapshots[roomID] ?: room(roomID)?.inferenceSpeed ?: return null
    if (!base.hasTargets) return base

    fun overlay(target: SummonSpeedTarget): SummonSpeedTarget {
        val mapKey = speedTargetMapKey(roomID, target.targetKey)
        val known = knownSpeedTargets[mapKey]
        val resolved = if (known != null && known.revision > target.revision) known else target
        if (!includeOptimistic) return resolved
        val optimistic = optimisticSpeedTargets[mapKey] ?: return resolved
        return resolved.copy(enabled = optimistic)
    }

    return base.copy(
        chat = base.chat?.let(::overlay),
        engines = base.engines.map(::overlay),
    )
}

internal fun SummonStore.isRoomAnySpeedActive(roomID: String): Boolean {
    val speed = effectiveRoomSpeed(roomID, includeOptimistic = true) ?: return false
    if (!speed.hasTargets) return speed.active
    val chatOn = speed.chat?.let { it.supported && it.enabled } == true
    val engineOn = speed.engines.any { it.supported && it.enabled }
    return chatOn || engineOn || speed.hasActiveTaskSpeed
}

suspend fun SummonStore.loadRoomSpeed(roomID: String, silent: Boolean = true) {
    val api = client ?: return
    if (!protocolReady || roomID.isBlank()) return
    val startConn = connectionGeneration
    val startNode = nodeGeneration
    val startMut = speedMutationSeq[roomID] ?: 0
    val reqSeq = (speedPanelLoadSeq[roomID] ?: 0) + 1
    speedPanelLoadSeq[roomID] = reqSeq
    speedLoadingRooms = speedLoadingRooms + roomID
    try {
        val json = withContext(Dispatchers.IO) { api.requestJson(roomPath(roomID) + "/speed") }
        val superseded = startConn != connectionGeneration ||
            startNode != nodeGeneration ||
            (speedPanelLoadSeq[roomID] ?: 0) != reqSeq ||
            (speedMutationSeq[roomID] ?: 0) != startMut
        if (!superseded) {
            SummonRoomSpeed.parse(json)?.let { parsed ->
                applyRoomSpeedSnapshot(roomID, parsed)
                speedErrors = speedErrors - roomID
            }
        }
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (error: Exception) {
        if (!silent && startConn == connectionGeneration && startNode == nodeGeneration) {
            speedErrors = speedErrors + (roomID to (error.localizedMessage ?: tr("android.speed.load_error")))
        }
    } finally {
        if (startConn == connectionGeneration && startNode == nodeGeneration && (speedPanelLoadSeq[roomID] ?: 0) == reqSeq) {
            speedLoadingRooms = speedLoadingRooms - roomID
        }
    }
}

fun SummonStore.toggleRoomSpeedTarget(roomID: String, targetKind: String, engineId: String? = null) {
    val api = client ?: return
    val liveRoom = room(roomID) ?: return
    if (!protocolReady || liveRoom.isArchived) return
    val current = effectiveRoomSpeed(roomID, includeOptimistic = true) ?: return
    if (!current.hasTargets) return
    val target = if (targetKind == "chat") {
        current.chat
    } else {
        current.engines.firstOrNull { it.engineId == engineId }
    } ?: return
    if (!target.supported) return

    val tKey = if (targetKind == "chat") "chat" else "engine:${engineId.orEmpty()}"
    val mapKey = speedTargetMapKey(roomID, tKey)
    val nextDesired = !target.enabled
    val prevSeq = speedToggleIntents[mapKey]?.seq ?: 0
    speedErrors = speedErrors - roomID
    speedMutationSeq[roomID] = (speedMutationSeq[roomID] ?: 0) + 1
    speedToggleIntents[mapKey] = SpeedToggleIntent(
        seq = prevSeq + 1,
        connectionId = if (targetKind == "chat") target.connectionId else null,
        modelId = target.modelId,
        billingMode = target.billingMode,
        costAuthorized = target.requiresExplicitCostAuth,
    )
    optimisticSpeedTargets = optimisticSpeedTargets + (mapKey to nextDesired)

    if (speedToggleJobs[mapKey]?.isActive == true) {
        return
    }

    val startConn = connectionGeneration
    val startNode = nodeGeneration
    val job = scope.launch {
        try {
            while (true) {
                if (startConn != connectionGeneration || startNode != nodeGeneration) return@launch
                val intent = speedToggleIntents[mapKey] ?: break
                val sentSeq = intent.seq
                val desired = optimisticSpeedTargets[mapKey] ?: break
                val latestRoom = room(roomID)
                if (latestRoom == null || latestRoom.isArchived) break
                val serverSpeed = effectiveRoomSpeed(roomID, includeOptimistic = false)
                val serverTarget = if (targetKind == "chat") {
                    serverSpeed?.chat
                } else {
                    serverSpeed?.engines?.firstOrNull { it.engineId == engineId }
                }
                if (serverTarget == null || !serverTarget.supported) {
                    break
                }
                if (serverTarget.enabled == desired) {
                    break
                }
                if (desired) {
                    val connChanged = targetKind == "chat" &&
                        intent.connectionId.orEmpty() != serverTarget.connectionId.orEmpty()
                    val modelChanged = intent.modelId.orEmpty() != serverTarget.modelId.orEmpty()
                    val billingChanged = intent.billingMode.orEmpty() != serverTarget.billingMode.orEmpty() ||
                        serverTarget.requiresExplicitCostAuth != intent.costAuthorized
                    if (connChanged || modelChanged || billingChanged) {
                        throw SummonApiException(tr("protect.billing.speed.target_changed"))
                    }
                }
                val expectedRevision = serverTarget.revision
                val body = SummonJson.Obj(buildMap {
                    if (targetKind == "chat") {
                        put("scope", SummonJson.Str("room_chat"))
                        if (desired && !intent.connectionId.isNullOrBlank()) {
                            put("expected_connection_id", SummonJson.Str(intent.connectionId))
                        }
                    } else {
                        put("scope", SummonJson.Str("room_engine"))
                        if (!engineId.isNullOrBlank()) put("engine_id", SummonJson.Str(engineId))
                    }
                    put("speed", SummonJson.Str(if (desired) "fast" else "standard"))
                    put("expected_revision", SummonJson.Num(expectedRevision.toDouble()))
                    if (desired) {
                        if (!intent.modelId.isNullOrBlank()) {
                            put("expected_model_id", SummonJson.Str(intent.modelId))
                        }
                        if (!intent.billingMode.isNullOrBlank()) {
                            put("expected_billing_mode", SummonJson.Str(intent.billingMode))
                        }
                        put("cost_authorized", SummonJson.Bool(intent.costAuthorized))
                    }
                })
                speedMutationSeq[roomID] = (speedMutationSeq[roomID] ?: 0) + 1
                val res = withContext(Dispatchers.IO) {
                    api.requestJson(roomPath(roomID) + "/speed/set", "POST", body)
                }
                if (startConn != connectionGeneration || startNode != nodeGeneration) return@launch
                SummonRoomSpeed.parse(res["room_speed"])?.let { parsed ->
                    applyRoomSpeedSnapshot(roomID, parsed)
                }
                if (res["ok"].bool == false) {
                    throw SummonApiException(res["reason"].string ?: tr("mobile.error.speed_update_failed"))
                }
                if ((speedToggleIntents[mapKey]?.seq ?: 0) == sentSeq) {
                    break
                }
            }
            if (startConn == connectionGeneration && startNode == nodeGeneration) {
                optimisticSpeedTargets = optimisticSpeedTargets - mapKey
                scheduleRefresh(includeRemote = false, delayMs = 200L)
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (error: Exception) {
            if (startConn == connectionGeneration && startNode == nodeGeneration) {
                optimisticSpeedTargets = optimisticSpeedTargets - mapKey
                speedErrors = speedErrors + (roomID to (error.localizedMessage ?: tr("android.speed.restore")))
                launch { loadRoomSpeed(roomID, silent = true) }
            }
        } finally {
            if (speedToggleJobs[mapKey] == coroutineContext[kotlinx.coroutines.Job]) {
                speedToggleJobs.remove(mapKey)
                speedToggleIntents.remove(mapKey)
            }
        }
    }
    speedToggleJobs[mapKey] = job
}

suspend fun SummonStore.awaitPendingRoomSpeed(roomID: String) {
    val prefix = "$roomID|"
    val jobs = speedToggleJobs.filterKeys { it.startsWith(prefix) }.values.filter { it.isActive }
    if (jobs.isEmpty()) return
    withTimeoutOrNull(4000L) {
        jobs.joinAll()
    }
}
