package org.lin0.relay

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

suspend fun SummonStore.refresh(includeRemote: Boolean = true) {
    val api = client ?: return
    if (!foreground) return
    if (isRefreshing) {
        refreshAgain = true
        includeRemoteOnRefresh = includeRemoteOnRefresh || includeRemote
        return
    }
    val connection = connectionGeneration
    var node = nodeGeneration
    isRefreshing = true
    isLoading = bots.isEmpty() && rooms.isEmpty()
    try {
        val nodes = withContext(Dispatchers.IO) { api.hubNodes() }
        if (connection != connectionGeneration || node != nodeGeneration) return
        hubNodes = nodes
        val online = nodes.filter { it.online }
        nodeReads.values.filter { source -> online.none { it.id == source.nodeID } }.forEach { it.pause() }
        if (online.isEmpty()) {
            activateNode(null, api)
            node = nodeGeneration
            clearOfflineNodes()
            return
        }
        if (activeNodeID == null || online.none { it.id == activeNodeID }) {
            activateNode(online.first().id, api)
            node = nodeGeneration
        }
        val activeApi = api.forNode(activeNodeID)
        client = activeApi
        if (!protocolReady || protocolNotice != null) {
            val startup = withContext(Dispatchers.IO) { activeApi.bootstrap() }
            if (connection != connectionGeneration || node != nodeGeneration) return
            acceptStartup(startup)
            if (!startup.ready) return
            activeRoomID?.let { scheduleActiveRoomRefresh(it, 0L) }
        }
        val requestedEpoch = historyEpoch
        val requestedVersions = roomVersions.toMap()
        val state = withContext(Dispatchers.IO) { activeApi.requestJson("/api/state") }
        if (connection != connectionGeneration || node != nodeGeneration) return
        val epoch = state["historyEpoch"].string
        if (requestedEpoch != historyEpoch && epoch != historyEpoch) { scheduleRefresh(); return }
        if (historyEpoch != epoch) {
            resetRoomHistory(epoch)
            activeRoomID?.let { scheduleActiveRoomRefresh(it, 0L) }
        }
        activeNodeID?.let { bindReads(it, epoch) }
        applyServerState(state, requestedVersions)
        val stateProfile = SummonUserProfile.parse(state["userProfile"])
        if (stateProfile != null) {
            applyUserProfile(stateProfile)
        } else if (userProfile == null) {
            val fetched = runCatching {
                SummonUserProfile.parse(withContext(Dispatchers.IO) { activeApi.requestJson("/api/user-profile") })
            }.getOrNull()
            if (connection != connectionGeneration || node != nodeGeneration) return
            if (fetched != null) applyUserProfile(fetched)
        }
        activeNodeID?.let { id ->
            remoteNodeRooms = remoteNodeRooms + (id to rooms)
            remoteNodeShelvedRooms = remoteNodeShelvedRooms + (id to shelvedRooms)
            remoteNodeBots = remoteNodeBots + (id to bots)
        }
        errorMessage = null
        lastSyncAt = System.currentTimeMillis()
        if (connection != connectionGeneration || node != nodeGeneration) return
        if (includeRemote) online.filter { it.id != activeNodeID }.forEach { scheduleRemoteRefresh(it.id) }
        if (connection == connectionGeneration && node == nodeGeneration) schedulePersistence()
    } catch (error: CancellationException) { throw error }
    catch (error: Exception) {
        if (connection != connectionGeneration || node != nodeGeneration) return
        if ((error as? SummonApiException)?.status == 401) {
            logoutHub()
            errorMessage = tr("mobile.error.sign_in_required")
            return
        }
        if (!protocolReady) protocolNotice = startupError(error) else handle(error)
    } finally {
        if (connection == connectionGeneration && node == nodeGeneration) {
            isRefreshing = false; isLoading = false
            if (refreshAgain) { refreshAgain = false; scheduleRefresh(includeRemote = false) }
        }
    }
}

internal fun SummonStore.startStream() {
    if (client == null || streamJob != null) return
    val connection = connectionGeneration
    streamJob = scope.launch {
        var seconds = 1L
        while (isActive && foreground && connection == connectionGeneration) {
            val started = android.os.SystemClock.elapsedRealtime()
            try {
                val api = client ?: return@launch
                val streamSerial = readResetSerial
                val streamNode = onlineNodes.firstOrNull { it.isLocal }?.id ?: api.nodeID
                val current = SummonEventStream(api)
                withContext(Dispatchers.IO) {
                    current.consume { event ->
                        withContext(Dispatchers.Main.immediate) dispatch@ {
                            if (connection == connectionGeneration && foreground) {
                                if (!isConnected) {
                                    canvasStreamRevoked = false
                                    canvasStreamGeneration++
                                    activeRoomID?.let { scheduleActiveRoomRefresh(it) }
                                    scheduleRefresh()
                                }
                                isConnected = true
                                if (event is SummonStreamEvent.NodeChanged && event.eventType == "room_read") {
                                    event.roomID?.let { receiveRoomRead(event.nodeID, it, event.payload?.get("attention"), streamSerial) }
                                    return@dispatch
                                }
                                if (event is SummonStreamEvent.Change && event.eventType == "room_read") {
                                    val source = streamNode ?: onlineNodes.firstOrNull { it.isLocal }?.id
                                    if (source != null && event.roomID != null) {
                                        receiveRoomRead(source, event.roomID, event.payload?.get("attention"), streamSerial)
                                    } else if (event.roomID != null) {
                                        onlineNodes.singleOrNull()?.let { receiveRoomRead(it.id, event.roomID, null, streamSerial) }
                                    }
                                    return@dispatch
                                }
                                val digestEvent = when (event) {
                                    is SummonStreamEvent.NodeChanged -> event.eventType.takeIf { event.nodeID == activeNodeID }
                                    is SummonStreamEvent.Change -> event.eventType
                                    else -> null
                                }
                                if (digestEvent in setOf("hub_notices", "hub_source_seen", "message", "task", "room", "inference_speed", "field")) {
                                    hubDigestRevision++
                                }
                                when (event) {
                                    is SummonStreamEvent.NodeChanged -> if (event.nodeID == activeNodeID) {
                                        when (event.eventType) {
                                            "room_memory" -> {
                                                val key = event.roomID ?: ""
                                                roomMemoryRevisions = roomMemoryRevisions + (key to ((roomMemoryRevisions[key] ?: 0) + 1))
                                            }
                                            "host_experience" -> hostExperienceRevision += 1
                                            "focus_detached" -> {
                                                event.payload?.let { lastFocusDetached = it }
                                                activeRoomID?.let { scheduleActiveRoomRefresh(it, 60L) }
                                                scheduleRefresh(includeRemote = false, delayMs = 60L)
                                            }
                                            else -> {
                                                activeRoomID?.takeIf { event.roomID == null || it == event.roomID }?.let { scheduleActiveRoomRefresh(it) }
                                                val canvasRoom = event.roomID ?: activeRoomID
                                                if (event.eventType == "file" && canvasRoom == activeRoomID) canvasFileGeneration++
                                                if (canvasRoom != null && (event.eventType == null || event.eventType in setOf("message", "execution", "file", "room", "change", "state"))) {
                                                    roomCanvasLastEventType = roomCanvasLastEventType + (canvasRoom to (event.eventType ?: "change"))
                                                    roomCanvasEvents = roomCanvasEvents + (canvasRoom to ((roomCanvasEvents[canvasRoom] ?: 0) + 1))
                                                }
                                                scheduleRefresh(includeRemote = false, delayMs = if (event.roomID == null) 180L else 1500L)
                                            }
                                        }
                                    } else scheduleRemoteRefresh(event.nodeID)
                                    is SummonStreamEvent.Change -> when (event.eventType) {
                                        "room_memory" -> {
                                            val key = event.roomID ?: ""
                                            roomMemoryRevisions = roomMemoryRevisions + (key to ((roomMemoryRevisions[key] ?: 0) + 1))
                                        }
                                        "host_experience" -> hostExperienceRevision += 1
                                        "focus_detached" -> {
                                            event.payload?.let { lastFocusDetached = it }
                                            activeRoomID?.let { scheduleActiveRoomRefresh(it, 60L) }
                                            scheduleRefresh(delayMs = 60L)
                                        }
                                        else -> {
                                            activeRoomID?.takeIf { event.roomID == null || it == event.roomID }?.let { scheduleActiveRoomRefresh(it) }
                                            val canvasRoom = event.roomID ?: activeRoomID
                                            if (event.eventType == "file" && canvasRoom == activeRoomID) canvasFileGeneration++
                                            if (canvasRoom != null && (event.eventType == null || event.eventType in setOf("message", "execution", "file", "room", "change", "state"))) {
                                                roomCanvasLastEventType = roomCanvasLastEventType + (canvasRoom to (event.eventType ?: "change"))
                                                roomCanvasEvents = roomCanvasEvents + (canvasRoom to ((roomCanvasEvents[canvasRoom] ?: 0) + 1))
                                            }
                                            scheduleRefresh(delayMs = if (event.roomID == null) 180L else 1500L)
                                        }
                                    }
                                    SummonStreamEvent.Connected -> Unit
                                    SummonStreamEvent.KeepAlive -> Unit
                                }
                            }
                        }
                    }
                }
            } catch (error: CancellationException) { throw error }
            catch (error: Exception) {
                if (connection != connectionGeneration) return@launch
                liveStatusRoomID = null
                isConnected = false
                nodeReads.values.forEach { it.pause() }
                val status = (error as? SummonApiException)?.status
                if (status == 401 || status == 403) canvasStreamRevoked = true
                if (status == 401) {
                    protocolNotice = tr("mobile.error.session_expired_settings")
                    return@launch
                }
                if ((error as? SummonApiException)?.interruptsProtocol == true) handle(error)
                if (android.os.SystemClock.elapsedRealtime() - started >= 30_000) seconds = 1
            }
            delay(seconds * 1000)
            seconds = (seconds * 2).coerceAtMost(30)
        }
    }
}

internal fun SummonStore.startRecovery() {
    if (recoveryJob != null) return
    val connection = connectionGeneration
    recoveryJob = scope.launch {
        while (isActive && foreground) {
            delay(15_000)
            if (!foreground || connection != connectionGeneration) return@launch
            for (source in nodeReads.values) {
                if (source.pending.isEmpty() || !canSyncReads(source)) continue
                source.pending.keys.toList().forEach { flushVisibility(source, it) }
            }
            if (protocolReady) activeRoomID?.let { loadRoom(it) }
        }
    }
}

internal fun SummonStore.scheduleActiveRoomRefresh(roomId: String, delayMs: Long = 120L) {
    if (!foreground || !protocolReady || activeRoomID != roomId) return
    if (activeRoomRefreshJob?.isActive == true && scheduledRoomID == roomId) return
    activeRoomRefreshJob?.cancel()
    scheduledRoomID = roomId
    val connection = connectionGeneration
    val node = nodeGeneration
    activeRoomRefreshJob = scope.launch {
        if (delayMs > 0) delay(delayMs)
        activeRoomRefreshJob = null
        if (foreground && connection == connectionGeneration && node == nodeGeneration && activeRoomID == roomId) loadRoom(roomId)
    }
}

internal fun SummonStore.scheduleRemoteRefresh(id: String, forDeferredReads: Boolean = false) {
    val api = client ?: return
    if (!foreground || id == activeNodeID) return
    if (forDeferredReads) remoteReadAttempts[id] = 2 else remotePending.add(id)
    if (remoteRefreshJob != null) return
    val connection = connectionGeneration
    remoteRefreshJob = scope.launch {
        try {
            while (isActive && connection == connectionGeneration && (remotePending.isNotEmpty() || remoteReadAttempts.isNotEmpty())) {
                delay(if (remotePending.isEmpty()) 600L else 180L)
                val regular = remotePending.toSet()
                remotePending.clear()
                for (node in regular + remoteReadAttempts.keys) {
                    // A new event during IO can rearm this node, even for the same room.
                    val attempts = remoteReadAttempts.remove(node) ?: 0
                    if (node !in regular && attempts == 0) continue
                    if (node == activeNodeID || onlineNodes.none { it.id == node }) continue
                    val requested = nodeReads[node]
                    val stream = canvasStreamGeneration
                    val connected = isConnected
                    val snapshot = try {
                        withContext(Dispatchers.IO) {
                            val state = api.forNode(node).requestJson("/api/state")
                            RemoteDirectory(
                                state["historyEpoch"].string,
                                (state["rooms"].array ?: throw SummonApiException.invalidResponse).map { SummonRoom.parse(it) },
                                state["shelvedRooms"].array.orEmpty().map { SummonRoom.parse(it) },
                                (state["bots"].array ?: throw SummonApiException.invalidResponse).map(SummonBot::parse),
                            )
                        }
                    } catch (cancelled: CancellationException) { throw cancelled }
                    catch (_: Exception) { null }
                    if (connection != connectionGeneration) return@launch
                    if (requested !== nodeReads[node] || node == activeNodeID || onlineNodes.none { it.id == node }) continue
                    if (snapshot == null || stream != canvasStreamGeneration || (connected && !isConnected)) {
                        if (attempts > 1 && node !in remoteReadAttempts && node in deferredRoomReads) {
                            remoteReadAttempts[node] = attempts - 1
                        }
                        continue
                    }
                    bindReads(node, snapshot.epoch)
                    remoteNodeRooms = remoteNodeRooms + (node to snapshot.rooms.map { mergingReads(it, node) })
                    remoteNodeShelvedRooms = remoteNodeShelvedRooms + (node to snapshot.shelvedRooms.map { mergingReads(it, node) })
                    remoteNodeBots = remoteNodeBots + (node to snapshot.bots)
                }
            }
        } finally { if (connection == connectionGeneration) remoteRefreshJob = null }
    }
}

private class RemoteDirectory(
    val epoch: String?, val rooms: List<SummonRoom>, val shelvedRooms: List<SummonRoom>, val bots: List<SummonBot>,
)

internal fun SummonStore.scheduleRefresh(includeRemote: Boolean = true, delayMs: Long = 180) {
    includeRemoteOnRefresh = includeRemoteOnRefresh || includeRemote
    if (!foreground || refreshJob != null) return
    refreshJob = scope.launch {
        delay(delayMs)
        refreshJob = null
        val remote = includeRemoteOnRefresh
        includeRemoteOnRefresh = false
        refresh(includeRemote = remote)
    }
}

private fun SummonStore.applyServerState(state: SummonJson, requestedVersions: Map<String, Int>) {
    val newerRooms = (rooms + shelvedRooms + archivedRooms).filter { requestedVersions[it.id] != roomVersions[it.id] }
    bots = (state["bots"].array ?: throw SummonApiException.invalidResponse).map(SummonBot::parse)
    rooms = (state["rooms"].array ?: throw SummonApiException.invalidResponse).map { mergingReads(SummonRoom.parse(it)) }
    shelvedRooms = state["shelvedRooms"].array.orEmpty().map { mergingReads(SummonRoom.parse(it)) }
    archivedRooms = state["archivedRooms"].array.orEmpty().map { mergingReads(SummonRoom.parse(it)) }
    newerRooms.filter { room(it.id) != null }.forEach(::upsertRoom)
    activeRoomID?.let { id ->
        if (requestedVersions[id] == roomVersions[id]) {
            liveStatusRoomID = room(id)?.takeIf {
                (it.workState?.stopEpoch ?: 0) >= (roomStopEpochs[id] ?: 0)
            }?.id
        }
    }
    val previousRoomTasks = roomTasks
    val updatedWorkStates = roomWorkStates.toMutableMap()
    fun mergeWork(r: SummonRoom): SummonRoom {
        val ws = r.workState ?: return r
        val known = roomStopEpochs[r.id] ?: 0
        return if (ws.stopEpoch >= known) {
            if (ws.stopEpoch > known) taskSnapshots.remove(r.id)
            roomStopEpochs[r.id] = ws.stopEpoch
            updatedWorkStates[r.id] = ws
            val resolvedTasks = ws.tasks
                ?: (if (ws.stopEpoch == known && r.id == activeRoomID && taskSnapshots.containsKey(r.id)) previousRoomTasks[r.id] else null)
                ?: r.tasks
            r.copy(tasks = resolvedTasks)
        } else {
            val kept = updatedWorkStates[r.id]
            if (kept != null) r.copy(workState = kept, tasks = kept.tasks ?: previousRoomTasks[r.id] ?: r.tasks) else r
        }
    }
    rooms = rooms.map(::mergeWork).map { r -> mergeRoomSpeed(r.id, r.inferenceSpeed)?.let { r.copy(inferenceSpeed = it) } ?: r }
    shelvedRooms = shelvedRooms.map(::mergeWork).map { r -> mergeRoomSpeed(r.id, r.inferenceSpeed)?.let { r.copy(inferenceSpeed = it) } ?: r }
    archivedRooms = archivedRooms.map(::mergeWork).map { r -> mergeRoomSpeed(r.id, r.inferenceSpeed)?.let { r.copy(inferenceSpeed = it) } ?: r }
    roomWorkStates = updatedWorkStates
    roomTasks = (rooms + shelvedRooms + archivedRooms).associate { r ->
        r.id to (updatedWorkStates[r.id]?.tasks ?: r.tasks)
    }.filterValues { it.isNotEmpty() }
    if (state["modelSettings"].obj != null) modelSummary = state["modelSettings"]
    if (state["fieldSummary"].obj != null) {
        fieldActiveTensions = state["fieldSummary"]["active_tensions"].int ?: 0
        fieldOpenIdeas = state["fieldSummary"]["open_ideas"].int ?: 0
    }
    openIdeas = state["openIdeas"].array.orEmpty()
    if (state["proactiveSettings"].obj != null) proactiveSettings = state["proactiveSettings"]
}

private fun SummonStore.clearOfflineNodes() {
    rooms = emptyList(); shelvedRooms = emptyList(); archivedRooms = emptyList(); bots = emptyList()
    remoteNodeRooms = emptyMap(); remoteNodeShelvedRooms = emptyMap(); remoteNodeBots = emptyMap()
    protocolReady = false
    protocolNotice = tr("mobile.error.no_online_computers")
    errorMessage = null
}
