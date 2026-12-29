import Foundation

extension SummonStore {
    func recordHiddenPresence() {
        let outgoingClient = client
        let devID = presenceDeviceID()
        defaults.set(Date().timeIntervalSince1970, forKey: "SummonNative.presenceHiddenAt.v1")
        if let outgoingClient, protocolReady {
            Task.detached {
                _ = try? await outgoingClient.request(
                    SummonJSONValue.self,
                    path: "/api/presence/transition",
                    method: "POST",
                    body: .object([
                        "type": .string("hidden"),
                        "device_id": .string(devID),
                        "active_room_id": .null,
                    ])
                )
            }
        }
    }

    private func presenceDeviceID() -> String {
        let key = "SummonNative.presenceDeviceID.v1"
        if let existing = defaults.string(forKey: key), !existing.isEmpty { return existing }
        let created = "ios-\(Self.newID())"
        defaults.set(created, forKey: key)
        return created
    }

    func startPresenceLoop() {
        presenceTask?.cancel()
        let connection = connectionGeneration
        let hiddenAt = defaults.double(forKey: "SummonNative.presenceHiddenAt.v1")
        let awaySec = hiddenAt > 0 ? Date().timeIntervalSince1970 - hiddenAt : 0
        if awaySec >= 15 * 60 {
            reportPresenceTransition("focus_return", roomID: activeRoomID)
        } else {
            reportPresenceTransition("heartbeat", roomID: activeRoomID)
        }
        presenceTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(30))
                guard !Task.isCancelled, let self, self.foreground, connection == self.connectionGeneration else { return }
                self.reportPresenceTransition("heartbeat", roomID: self.activeRoomID)
            }
        }
    }

    func recordRoomOpenedPresence(_ roomID: String) {
        if let prevComposing = composingRoomID, prevComposing != roomID {
            composingRoomID = nil
            reportPresenceTransition("heartbeat", roomID: prevComposing, composing: false)
        }
        let key = "SummonNative.roomOpenedAt.v1.\(roomID)"
        let now = Date().timeIntervalSince1970
        let prev = defaults.double(forKey: key)
        defaults.set(now, forKey: key)
        if prev > 0, now - prev >= 12 * 3600 {
            reportPresenceTransition("room_entered", roomID: roomID)
        } else {
            reportPresenceTransition("heartbeat", roomID: roomID)
        }
        // Only flush already-queued offline visibility items on room open; never fabricate displayed status from preloaded messages!
        if let id = activeNodeID, let source = nodeReads[id] {
            reportVisibilitySnapshot(roomID: roomID, source: source)
        }
    }

    func reportPresenceTransition(_ type: String, roomID: String? = nil, composing: Bool? = nil) {
        guard let client, protocolReady else { return }
        let devID = presenceDeviceID()
        let activeID = type == "hidden" ? nil : (roomID ?? activeRoomID)
        var body: [String: SummonJSONValue] = [
            "type": .string(type),
            "device_id": .string(devID),
            "active_room_id": activeID.map(SummonJSONValue.string) ?? .null,
        ]
        if let targetRoom = roomID ?? activeID {
            body["room_id"] = .string(targetRoom)
        }
        if let composing {
            body["composing"] = .bool(composing)
        }
        Task {
            _ = try? await client.request(SummonJSONValue.self, path: "/api/presence/transition", method: "POST", body: .object(body))
        }
    }

    func reportComposing(roomID: String, active: Bool) {
        let now = Date().timeIntervalSince1970
        if active {
            if composingRoomID != roomID || now - composingLastSentAt >= 5 {
                composingRoomID = roomID
                composingLastSentAt = now
                reportPresenceTransition("heartbeat", roomID: roomID, composing: true)
            }
        } else if composingRoomID == roomID {
            composingRoomID = nil
            reportPresenceTransition("heartbeat", roomID: roomID, composing: false)
        }
    }

    struct VisibilityContext: Hashable {
        let connection: Int
        let node: Int
        let epoch: String?
    }

    func visibilityContext(for roomID: String) -> VisibilityContext? {
        guard foreground, activeRoomID == roomID, let id = activeNodeID, nodeReads[id] != nil else { return nil }
        return VisibilityContext(connection: connectionGeneration, node: nodeGeneration, epoch: historyEpoch)
    }

    func noteVisibleMessage(roomID: String, sequence: Int?, metas: [SummonDeliveryMeta] = []) {
        guard let id = activeNodeID, let source = nodeReads[id] else { return }
        var entry = source.pending[roomID] ?? SummonNodeReads.VisibilityBatch()
        let sentVisibilityKeys = source.sentVisibilityKeys[roomID] ?? []
        for meta in metas {
            let key = "\(meta.result_id):v\(meta.resolvedRevision)"
            if !sentVisibilityKeys.contains(key) { entry.items[key] = meta }
        }
        if let sequence, sequence > (source.sentReadSeqByRoom[roomID] ?? 0), sequence > (entry.lastSeq ?? 0) {
            entry.lastSeq = sequence
        }
        guard entry != source.pending[roomID], entry.lastSeq != nil || !entry.items.isEmpty else { return }
        source.pending[roomID] = entry
        saveVisibility(source)
        guard source.flushes[roomID] == nil else { return }
        source.flushes[roomID] = Task { [weak self, weak source] in
            try? await Task.sleep(for: .milliseconds(600))
            guard !Task.isCancelled, let self, let source else { return }
            source.flushes[roomID] = nil
            self.reportVisibilitySnapshot(roomID: roomID, source: source)
        }
    }

    private func saveVisibility(_ source: SummonNodeReads) {
        if source.pending.isEmpty { defaults.removeObject(forKey: source.queueKey) }
        else if let data = try? JSONEncoder().encode(source.pending) { defaults.set(data, forKey: source.queueKey) }
    }

    // The saved queue is authoritative throughout the request, including failures.
    func reportVisibilitySnapshot(roomID: String, source: SummonNodeReads) {
        guard source.flushes[roomID] == nil, let entry = source.pending[roomID] else { return }
        let batch = Array(entry.items.values)
        guard !batch.isEmpty || entry.lastSeq != nil else { return }
        guard let client, canSyncReads(source) else { return }
        let api = client.forNode(source.nodeID)
        let connection = connectionGeneration
        let chunk = Array(batch.prefix(64))
        var payload: [String: SummonJSONValue] = [
            "device_id": .string(presenceDeviceID()),
            "room_id": .string(roomID),
            "visible_results": .array(chunk.map { item in
                .object([
                    "result_id": .string(item.result_id),
                    "result_revision": .number(Double(item.resolvedRevision)),
                    "room_id": .string(roomID),
                ])
            }),
        ]
        if let sequence = entry.lastSeq { payload["last_read_seq"] = .number(Double(sequence)) }
        source.flushes[roomID] = Task { [weak self, weak source] in
            guard let self, let source, !Task.isCancelled else { return }
            var again = false
            defer {
                if !Task.isCancelled {
                    source.flushes[roomID] = nil
                    if again { self.reportVisibilitySnapshot(roomID: roomID, source: source) }
                }
            }
            guard connection == self.connectionGeneration, self.canSyncReads(source) else { return }
            do {
                let result = try await api.request(SummonJSONValue.self, path: "/api/delivery/visibility",
                                                   method: "POST", body: .object(payload))
                guard !Task.isCancelled, connection == self.connectionGeneration, self.canSyncReads(source),
                      result["ok"].bool == true, result["room_id"].string == roomID,
                      var latest = source.pending[roomID] else { return }
                let attention = result["attention"]
                self.receiveRoomRead(nodeID: source.nodeID, roomID: roomID, attention: attention,
                                     streamSerial: source.resetSerial)
                if let sent = entry.lastSeq, let covered = attention["last_read_seq"].int, covered >= sent {
                    source.sentReadSeqByRoom[roomID] = max(source.sentReadSeqByRoom[roomID] ?? 0, sent)
                    if (latest.lastSeq ?? 0) <= sent { latest.lastSeq = nil }
                }
                for meta in chunk {
                    let key = "\(meta.result_id):v\(meta.resolvedRevision)"
                    source.sentVisibilityKeys[roomID, default: []].insert(key)
                    latest.items.removeValue(forKey: key)
                }
                again = !latest.items.isEmpty || (latest.lastSeq ?? 0) > (entry.lastSeq ?? 0)
                source.pending[roomID] = latest.items.isEmpty && latest.lastSeq == nil ? nil : latest
                self.saveVisibility(source)
            } catch {
                // Never restore a failed batch over observations made during the POST.
                again = source.pending[roomID] != entry
            }
        }
    }
}
