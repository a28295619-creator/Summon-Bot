import Foundation

extension SummonStore {
    func start() async {
        guard client != nil, !foreground else { return }
        foreground = true
        let connection = connectionGeneration
        startStream()
        startRecovery()
        await refresh()
        guard foreground, connection == connectionGeneration else { return }
        startPresenceLoop()
    }

    func reconnect() async { await start() }

    func startupError(_ error: Error) -> Error {
        if case SummonAPIError.http(404, _, nil) = error {
            return SummonAPIError.protocolUnavailable(SummonI18n.active.t("mobile.error.protocol_waiting_service"))
        }
        if case SummonAPIError.http(503, _, "updating") = error {
            return SummonAPIError.protocolUnavailable(SummonI18n.active.t("mobile.error.protocol_updating"))
        }
        return error
    }

    private func startStream() {
        guard streamTask == nil, client != nil else { return }
        let connection = connectionGeneration
        streamTask = Task { [weak self] in
            var delay: UInt64 = 1
            while !Task.isCancelled, let self, self.foreground, connection == self.connectionGeneration {
                let started = ContinuousClock.now
                guard let client = self.client else { return }
                let serial = self.readResetSerial
                let streamNode = self.onlineNodes.first(where: { $0.isLocal == true })?.id ?? client.nodeID
                do {
                    try await SummonEventStream(client: client, path: "/hub/events").consume { [weak self] event in
                        await self?.receiveStream(event, connection: connection, streamNode: streamNode, streamSerial: serial)
                    }
                } catch {
                    guard !Task.isCancelled, connection == self.connectionGeneration else { return }
                    guard self.handleStreamFailure(error) else { return }
                    if started.duration(to: ContinuousClock.now) >= .seconds(30) { delay = 1 }
                }
                do { try await Task.sleep(for: .seconds(delay)) } catch { return }
                delay = min(delay * 2, 30)
            }
        }
    }

    func scheduleActiveRoomRefresh(_ roomID: String, delayMs: Int = 120) {
        guard foreground, protocolReady, activeRoomID == roomID else { return }
        if activeRoomRefreshTask != nil && scheduledRoomID == roomID { return }
        activeRoomRefreshTask?.cancel()
        scheduledRoomID = roomID
        let connection = connectionGeneration, node = nodeGeneration
        activeRoomRefreshTask = Task { [weak self] in
            if delayMs > 0 {
                do { try await Task.sleep(for: .milliseconds(delayMs)) } catch { return }
            }
            guard let self, self.foreground, connection == self.connectionGeneration else { return }
            guard node == self.nodeGeneration else { return }
            self.activeRoomRefreshTask = nil
            guard self.activeRoomID == roomID else { return }
            await self.loadRoom(roomID)
        }
    }

    private func startRecovery() {
        guard recoveryTask == nil else { return }
        let connection = connectionGeneration
        recoveryTask = Task { [weak self] in
            while !Task.isCancelled {
                do { try await Task.sleep(for: .seconds(15)) } catch { return }
                guard let self, self.foreground, connection == self.connectionGeneration else { return }
                for source in self.nodeReads.values where !source.pending.isEmpty && self.canSyncReads(source) {
                    for roomID in source.pending.keys {
                        self.reportVisibilitySnapshot(roomID: roomID, source: source)
                    }
                }
                if let id = self.activeRoomID, self.protocolReady { await self.loadRoom(id) }
            }
        }
    }

    func scheduleRemoteRefresh(_ id: String, forDeferredReads: Bool = false) {
        guard foreground, id != activeNodeID, let client else { return }
        if forDeferredReads { remoteReadAttempts[id] = 2 }
        else { remotePending.insert(id) }
        guard remoteRefreshTask == nil else { return }
        let connection = connectionGeneration
        remoteRefreshTask = Task {
            defer { if connection == connectionGeneration { remoteRefreshTask = nil } }
            while !Task.isCancelled, connection == connectionGeneration, !remotePending.isEmpty || !remoteReadAttempts.isEmpty {
                do { try await Task.sleep(for: .milliseconds(remotePending.isEmpty ? 600 : 180)) } catch { return }
                guard !Task.isCancelled, connection == connectionGeneration else { return }
                let regular = remotePending
                remotePending.removeAll()
                for id in regular.union(remoteReadAttempts.keys) {
                    // Consume only the wakeup that preceded this request. An event
                    // during the await can arm another round, even for the same room.
                    let attempts = remoteReadAttempts.removeValue(forKey: id) ?? 0
                    guard regular.contains(id) || attempts > 0, id != activeNodeID,
                          onlineNodes.contains(where: { $0.id == id }) else { continue }
                    let requested = nodeReads[id]
                    let stream = canvasStreamGeneration
                    let connected = isConnected
                    let snapshot = try? await client.forNode(id).request(SummonState.self, path: "/api/state")
                    guard connection == connectionGeneration, !Task.isCancelled else { return }
                    guard requested === nodeReads[id], id != activeNodeID,
                          onlineNodes.contains(where: { $0.id == id }) else { continue }
                    if let snapshot, stream == canvasStreamGeneration, !connected || isConnected {
                        cacheRemoteState(snapshot, for: id)
                    } else if attempts > 1, remoteReadAttempts[id] == nil, deferredRoomReads[id] != nil {
                        remoteReadAttempts[id] = attempts - 1
                    }
                }
            }
        }
    }

    func scheduleRefresh(includeRemote: Bool = true, delayMs: Int = 180) {
        includeRemoteOnRefresh = includeRemoteOnRefresh || includeRemote
        guard foreground, refreshTask == nil else { return }
        let connection = connectionGeneration
        refreshTask = Task { [weak self] in
            do { try await Task.sleep(for: .milliseconds(delayMs)) } catch { return }
            guard let self, connection == self.connectionGeneration else { return }
            self.refreshTask = nil
            let includeRemote = self.includeRemoteOnRefresh
            self.includeRemoteOnRefresh = false
            await self.refresh(includeRemote: includeRemote)
        }
    }
}
