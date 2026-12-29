import Foundation

struct SpeedToggleIntent: Sendable {
    let seq: Int
    let connectionID: String?
    let modelID: String?
    let billingMode: String?
    let costAuthorized: Bool
}

extension SummonStore {
    private func speedTargetMapKey(roomID: String, targetKey: String) -> String {
        "\(roomID)|\(targetKey)"
    }

    @discardableResult
    func mergeRoomSpeed(_ incoming: SummonRoomSpeed?, for roomID: String) -> SummonRoomSpeed? {
        guard let incoming else {
            return roomSpeedSnapshots[roomID] ?? room(id: roomID)?.inference_speed
        }
        guard let rawTargets = incoming.targets else {
            let prev = roomSpeedSnapshots[roomID] ?? room(id: roomID)?.inference_speed
            let next: SummonRoomSpeed
            if var prev, prev.hasTargets {
                prev.active = incoming.active
                prev.items = incoming.items
                next = prev
            } else {
                next = incoming
            }
            roomSpeedSnapshots[roomID] = next
            return next
        }

        func mergeTarget(_ raw: SummonSpeedTarget) -> SummonSpeedTarget {
            let key = speedTargetMapKey(roomID: roomID, targetKey: raw.targetKey)
            if let known = knownSpeedTargets[key], known.resolvedRevision > raw.resolvedRevision {
                return known
            }
            knownSpeedTargets[key] = raw
            return raw
        }

        let mergedTargets = SummonRoomSpeed.Targets(
            chat: rawTargets.chat.map(mergeTarget),
            engines: (rawTargets.engines ?? []).filter { !($0.engine_id ?? "").isEmpty }.map(mergeTarget)
        )
        var merged = incoming
        merged.targets = mergedTargets
        roomSpeedSnapshots[roomID] = merged
        return merged
    }

    func applyRoomSpeedSnapshot(_ incoming: SummonRoomSpeed, for roomID: String) {
        guard let merged = mergeRoomSpeed(incoming, for: roomID) else { return }
        setRoomInferenceSpeed(merged, for: roomID)
    }

    func effectiveRoomSpeed(for roomID: String, includeOptimistic: Bool = true) -> SummonRoomSpeed? {
        guard var base = roomSpeedSnapshots[roomID] ?? room(id: roomID)?.inference_speed else { return nil }
        guard let rawTargets = base.targets else { return base }

        func overlay(_ target: SummonSpeedTarget) -> SummonSpeedTarget {
            let key = speedTargetMapKey(roomID: roomID, targetKey: target.targetKey)
            var resolved = target
            if let known = knownSpeedTargets[key], known.resolvedRevision > target.resolvedRevision {
                resolved = known
            }
            if includeOptimistic, let desired = optimisticSpeedTargets[key] {
                resolved.enabled = desired
            }
            return resolved
        }

        base.targets = SummonRoomSpeed.Targets(
            chat: rawTargets.chat.map(overlay),
            engines: (rawTargets.engines ?? []).map(overlay)
        )
        return base
    }

    func isRoomAnySpeedActive(_ roomID: String) -> Bool {
        guard let speed = effectiveRoomSpeed(for: roomID, includeOptimistic: true) else { return false }
        guard let targets = speed.targets else { return speed.active == true }
        let chatOn = targets.chat.map { $0.isSupported && $0.isEnabled } ?? false
        let engineOn = (targets.engines ?? []).contains { $0.isSupported && $0.isEnabled }
        return chatOn || engineOn || speed.hasActiveTaskSpeed
    }

    func loadRoomSpeed(_ roomID: String, silent: Bool = true) async {
        guard protocolReady, client != nil, !roomID.isEmpty else { return }
        let startConn = connectionGeneration
        let startNode = nodeGeneration
        let startMut = speedMutationSeq[roomID] ?? 0
        let reqSeq = (speedPanelLoadSeq[roomID] ?? 0) + 1
        speedPanelLoadSeq[roomID] = reqSeq
        speedLoadingRooms.insert(roomID)
        defer {
            if startConn == connectionGeneration, startNode == nodeGeneration, speedPanelLoadSeq[roomID] == reqSeq {
                speedLoadingRooms.remove(roomID)
            }
        }
        do {
            let json = try await request(path: Self.roomPath(roomID) + "/speed")
            guard !Task.isCancelled else { return }
            let superseded = startConn != connectionGeneration
                || startNode != nodeGeneration
                || speedPanelLoadSeq[roomID] != reqSeq
                || (speedMutationSeq[roomID] ?? 0) != startMut
            if !superseded, let parsed = SummonRoomSpeed.fromJSON(json) {
                applyRoomSpeedSnapshot(parsed, for: roomID)
                speedErrors.removeValue(forKey: roomID)
            }
        } catch {
            guard !Task.isCancelled else { return }
            if !silent, startConn == connectionGeneration, startNode == nodeGeneration {
                speedErrors[roomID] = error.localizedDescription
            }
        }
    }

    func toggleRoomSpeedTarget(roomID: String, targetKind: String, engineID: String? = nil) {
        guard protocolReady, let liveRoom = room(id: roomID), !liveRoom.isArchived else { return }
        guard let current = effectiveRoomSpeed(for: roomID, includeOptimistic: true),
              let targets = current.targets else { return }
        let target: SummonSpeedTarget? = targetKind == "chat"
            ? targets.chat
            : (targets.engines ?? []).first(where: { $0.engine_id == engineID })
        guard let target, target.isSupported else { return }

        let tKey = targetKind == "chat" ? "chat" : "engine:\(engineID ?? "")"
        let mapKey = speedTargetMapKey(roomID: roomID, targetKey: tKey)
        let nextDesired = !target.isEnabled
        let prevSeq = speedToggleIntents[mapKey]?.seq ?? 0
        speedErrors.removeValue(forKey: roomID)
        speedMutationSeq[roomID, default: 0] += 1
        speedToggleIntents[mapKey] = SpeedToggleIntent(
            seq: prevSeq + 1,
            connectionID: targetKind == "chat" ? target.connection_id : nil,
            modelID: target.model_id,
            billingMode: target.billing_mode,
            costAuthorized: target.requiresExplicitCostAuth
        )
        optimisticSpeedTargets[mapKey] = nextDesired

        if speedToggleTasks[mapKey] != nil {
            return
        }

        let startConn = connectionGeneration
        let startNode = nodeGeneration
        let taskID = UUID()
        speedToggleTaskIDs[mapKey] = taskID
        speedToggleTasks[mapKey] = Task { [weak self] in
            defer {
                if let self {
                    if self.speedToggleTaskIDs[mapKey] == taskID {
                        self.speedToggleTasks.removeValue(forKey: mapKey)
                        self.speedToggleTaskIDs.removeValue(forKey: mapKey)
                        self.speedToggleIntents.removeValue(forKey: mapKey)
                    }
                    self.resumeRoomSpeedWaiters(for: roomID)
                }
            }
            guard let self else { return }
            do {
                while !Task.isCancelled {
                    guard self.startMatches(conn: startConn, node: startNode) else { return }
                    guard let intent = self.speedToggleIntents[mapKey] else { break }
                    let sentSeq = intent.seq
                    guard let desired = self.optimisticSpeedTargets[mapKey] else { break }
                    guard let latestRoom = self.room(id: roomID), !latestRoom.isArchived else { break }
                    let serverTargets = self.effectiveRoomSpeed(for: roomID, includeOptimistic: false)?.targets
                    let serverTarget: SummonSpeedTarget? = targetKind == "chat"
                        ? serverTargets?.chat
                        : (serverTargets?.engines ?? []).first(where: { $0.engine_id == engineID })
                    guard let serverTarget, serverTarget.isSupported else {
                        break
                    }
                    if serverTarget.isEnabled == desired {
                        break
                    }
                    if desired {
                        let connChanged = targetKind == "chat"
                            && (intent.connectionID ?? "") != (serverTarget.connection_id ?? "")
                        let modelChanged = (intent.modelID ?? "") != (serverTarget.model_id ?? "")
                        let billingChanged = (intent.billingMode ?? "") != (serverTarget.billing_mode ?? "")
                            || (serverTarget.requiresExplicitCostAuth != intent.costAuthorized)
                        if connChanged || modelChanged || billingChanged {
                            throw SummonAPIError.http(
                                0,
                                SummonI18n.active.t("protect.billing.speed.target_changed"),
                                code: "target_changed"
                            )
                        }
                    }
                    var payload: [String: SummonJSONValue] = [
                        "speed": .string(desired ? "fast" : "standard"),
                    ]
                    if targetKind == "chat" {
                        payload["scope"] = .string("room_chat")
                        if desired, let cid = intent.connectionID, !cid.isEmpty {
                            payload["expected_connection_id"] = .string(cid)
                        }
                    } else {
                        payload["scope"] = .string("room_engine")
                        if let engineID, !engineID.isEmpty {
                            payload["engine_id"] = .string(engineID)
                        }
                    }
                    if let rev = serverTarget.revision {
                        payload["expected_revision"] = .number(Double(rev))
                    }
                    if desired {
                        if let mid = intent.modelID, !mid.isEmpty {
                            payload["expected_model_id"] = .string(mid)
                        }
                        if let bmode = intent.billingMode, !bmode.isEmpty {
                            payload["expected_billing_mode"] = .string(bmode)
                        }
                        payload["cost_authorized"] = .bool(intent.costAuthorized)
                    }
                    self.speedMutationSeq[roomID, default: 0] += 1
                    let res = try await self.request(
                        path: Self.roomPath(roomID) + "/speed/set",
                        method: "POST",
                        body: .object(payload)
                    )
                    guard self.startMatches(conn: startConn, node: startNode) else { return }
                    if let parsed = SummonRoomSpeed.fromJSON(res["room_speed"]) {
                        self.applyRoomSpeedSnapshot(parsed, for: roomID)
                    }
                    if res["ok"].bool == false {
                        let reason = res["reason"].string ?? SummonI18n.active.t("mobile.error.speed_update_failed")
                        throw SummonAPIError.http(0, reason, code: res["code"].string)
                    }
                    if (self.speedToggleIntents[mapKey]?.seq ?? 0) == sentSeq {
                        break
                    }
                }
                if self.startMatches(conn: startConn, node: startNode) {
                    self.optimisticSpeedTargets.removeValue(forKey: mapKey)
                    self.scheduleRefresh(includeRemote: false, delayMs: 200)
                }
            } catch {
                guard !Task.isCancelled, self.startMatches(conn: startConn, node: startNode) else { return }
                self.optimisticSpeedTargets.removeValue(forKey: mapKey)
                self.speedErrors[roomID] = error.localizedDescription
                Task { [weak self] in
                    await self?.loadRoomSpeed(roomID, silent: true)
                }
            }
        }
    }

    private func startMatches(conn: Int, node: Int) -> Bool {
        conn == connectionGeneration && node == nodeGeneration
    }

    private func hasPendingRoomSpeed(_ roomID: String) -> Bool {
        let prefix = "\(roomID)|"
        return speedToggleTasks.keys.contains { $0.hasPrefix(prefix) }
    }

    func resumeRoomSpeedWaiters(for roomID: String? = nil) {
        let keys: [UUID]
        if let roomID {
            guard !hasPendingRoomSpeed(roomID) else { return }
            keys = speedToggleWaiters.compactMap { $0.value.roomID == roomID ? $0.key : nil }
        } else {
            keys = Array(speedToggleWaiters.keys)
        }
        for key in keys {
            speedToggleWaiters.removeValue(forKey: key)?.continuation.resume()
        }
    }

    func awaitPendingRoomSpeed(_ roomID: String) async {
        guard hasPendingRoomSpeed(roomID), !Task.isCancelled else { return }
        let waiterID = UUID()
        let timeoutTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(4000))
            self?.speedToggleWaiters.removeValue(forKey: waiterID)?.continuation.resume()
        }
        defer { timeoutTask.cancel() }
        await withTaskCancellationHandler {
            await withCheckedContinuation { continuation in
                if !hasPendingRoomSpeed(roomID) || Task.isCancelled {
                    continuation.resume()
                } else {
                    speedToggleWaiters[waiterID] = (roomID: roomID, continuation: continuation)
                }
            }
        } onCancel: { [weak store = self] in
            guard let store else { return }
            Task { @MainActor in
                store.speedToggleWaiters.removeValue(forKey: waiterID)?.continuation.resume()
            }
        }
    }
}
