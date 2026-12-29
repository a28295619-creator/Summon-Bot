import Foundation

// One instance per account, source node and history epoch. Switching the selected
// node keeps this instance alive. A history reset replaces it, even for the hub.
@MainActor
final class SummonNodeReads {
    let nodeID: String
    let epoch: String?
    let queueKey: String
    let resetSerial: Int
    var verified = false
    var rooms: [String: SummonRoomRead] = [:]
    var repairs: [String: Task<Void, Never>] = [:]
    var attempted: [String: SummonRoomRead.Bounds] = [:]
    var invalidated: Set<String> = []
    var pending: [String: VisibilityBatch] = [:]
    var flushes: [String: Task<Void, Never>] = [:]
    var sentVisibilityKeys: [String: Set<String>] = [:]
    var sentReadSeqByRoom: [String: Int] = [:]

    struct VisibilityBatch: Codable, Equatable {
        var lastSeq: Int?
        var items: [String: SummonDeliveryMeta] = [:]
    }

    init(settings: SummonConnectionSettings, nodeID: String, epoch: String?, resetSerial: Int, defaults: UserDefaults) {
        self.nodeID = nodeID
        self.epoch = epoch
        self.resetSerial = resetSerial
        let fields: [String?] = [settings.storageKey, settings.hubUsername, nodeID, epoch]
        let key = fields.map { value in value.map { "\($0.utf8.count):\($0)" } ?? "-" }.joined()
        queueKey = "SummonNative.pendingVisibility.v2." + key
        if let data = defaults.data(forKey: queueKey),
           let saved = try? JSONDecoder().decode([String: VisibilityBatch].self, from: data) {
            pending = saved
        }
    }

    func suspend() {
        verified = false
        for task in repairs.values { task.cancel() }
        repairs.removeAll()
        attempted.removeAll()
        invalidated.removeAll()
        for task in flushes.values { task.cancel() }
        flushes.removeAll()
    }
}

struct SummonRoomRead {
    struct Bounds: Codable, Equatable {
        var read: Int
        var through: Int
    }

    // Crossing snapshots raise the two floors independently. Keep the last
    // coherent count until a single server projection covers both floors.
    var read = 0
    var through = 0
    var sample: SummonRoomAttention?
    var provisionalCount: Int?
    var hasProjection = false
    var preview: SummonMessage?
    var bounds: Bounds { Bounds(read: read, through: through) }

    var needsRefresh: Bool {
        hasProjection && (sample?.last_read_seq != read || sample?.unread_through_seq != through)
    }

    mutating func observe(_ message: SummonMessage?) {
        guard let message, !message.isInternalOnly, message.promptResponse == nil, (message.foldedIntoRoomId ?? "").isEmpty,
              let sequence = message.sequence, sequence > 0 else { return }
        through = max(through, sequence)
        // Cards can expire or be withdrawn independently of the chat cursor.
        if sequence >= (preview?.sequence ?? 0) { preview = message.card == nil ? message : nil }
    }

    mutating func merge(_ attention: SummonRoomAttention?) -> Bool {
        guard let attention, let position = attention.last_read_seq, position >= 0,
              let upper = attention.unread_through_seq, upper >= 0,
              let count = attention.unread_count, count >= 0, attention.has_unread == (count > 0) else {
            // A positive count without both sequences is display-only. It cannot
            // establish a cursor, clear a badge or supersede a complete sample.
            if !hasProjection, let count = attention?.unread_count, count > 0 { provisionalCount = count }
            return false
        }
        hasProjection = true
        read = max(read, position)
        through = max(through, upper)
        if position == read, upper == through {
            sample = attention
            provisionalCount = nil
        }
        return true
    }

    func applying(to original: SummonRoom, includePreview: Bool = true) -> SummonRoom {
        var room = original
        if includePreview, let preview, (preview.sequence ?? 0) > (room.lastMessage?.sequence ?? 0) { room.lastMessage = preview }
        if room.attention != nil || sample != nil || provisionalCount != nil {
            var attention = room.attention ?? SummonRoomAttention()
            attention.last_read_seq = sample?.last_read_seq
            attention.unread_through_seq = sample?.unread_through_seq
            attention.unread_count = sample?.unread_count ?? provisionalCount
            attention.has_unread = attention.unread_count.map { $0 > 0 }
            room.attention = attention
        }
        return room
    }
}

extension SummonStore {
    func bindReads(nodeID: String, epoch: String?, cached: Bool = false) {
        if let previous = nodeReads[nodeID], previous.epoch != epoch {
            previous.suspend()
            defaults.removeObject(forKey: previous.queueKey)
            nodeReads[nodeID] = nil
            readResetSerial += 1
        }
        if nodeReads[nodeID] == nil {
            nodeReads[nodeID] = SummonNodeReads(settings: settings, nodeID: nodeID, epoch: epoch,
                                                resetSerial: readResetSerial, defaults: defaults)
        }
        guard !cached, let source = nodeReads[nodeID] else { return }
        let wasVerified = source.verified
        source.verified = true
        if nodeID == activeNodeID {
            // The active node may have been verified by a single room snapshot.
            remoteReadAttempts[nodeID] = nil
            for roomID in deferredRoomReads.removeValue(forKey: nodeID) ?? [] {
                scheduleReadRepair(source, roomID: roomID, invalidate: true)
            }
        } else if wasVerified || remoteReadAttempts[nodeID] == nil {
            // A remote directory covers all earlier hints. Hints received during
            // first verification share a follow-up. Once verified, events merge directly.
            remoteReadAttempts[nodeID] = nil
            deferredRoomReads[nodeID] = nil
        }
        for roomID in source.pending.keys {
            reportVisibilitySnapshot(roomID: roomID, source: source)
        }
    }

    func canSyncReads(_ source: SummonNodeReads) -> Bool {
        foreground && (source.nodeID != activeNodeID || protocolReady)
            && nodeReads[source.nodeID] === source && source.verified
            && onlineNodes.contains(where: { $0.id == source.nodeID })
    }

    func mergingReads(_ room: SummonRoom, nodeID: String? = nil, messages: [SummonMessage] = [],
                      fromRepair: Bool = false) -> SummonRoom {
        guard let id = nodeID ?? activeNodeID, let source = nodeReads[id] else { return room }
        var state = source.rooms[room.id] ?? SummonRoomRead()
        let previous = state.bounds
        if room.lastMessage?.roomId == room.id { state.observe(room.lastMessage) }
        for message in messages where message.roomId == room.id { state.observe(message) }
        let complete = state.merge(room.attention)
        source.rooms[room.id] = state
        if complete && room.isGroup && state.needsRefresh {
            if fromRepair { source.attempted[room.id] = state.bounds }
            else { scheduleReadRepair(source, roomID: room.id, invalidate: state.bounds != previous) }
        }
        return state.applying(to: room)
    }

    func receiveRoomRead(nodeID: String, roomID: String, attention: SummonJSONValue?, streamSerial: Int) {
        guard let source = nodeReads[nodeID], source.verified else {
            deferredRoomReads[nodeID, default: []].insert(roomID)
            if nodeID == activeNodeID { scheduleRefresh(includeRemote: false) }
            else { scheduleRemoteRefresh(nodeID, forDeferredReads: true) }
            return
        }
        // The directory that verified this node may predate an in-flight hint.
        // A later signal can wake an exhausted follow-up without delaying its own merge.
        if nodeID != activeNodeID, deferredRoomReads[nodeID] != nil, remoteReadAttempts[nodeID] == nil {
            scheduleRemoteRefresh(nodeID, forDeferredReads: true)
        }
        // Events do not carry an epoch. A stream predating a reset may
        // invalidate the room, but cannot supply a count for the new history.
        guard streamSerial >= source.resetSerial, let attention else {
            scheduleReadRepair(source, roomID: roomID, invalidate: true)
            return
        }
        guard let position = attention["last_read_seq"].int, let upper = attention["unread_through_seq"].int,
              let count = attention["unread_count"].int, let unread = attention["has_unread"].bool else { return }
        var state = source.rooms[roomID] ?? SummonRoomRead()
        guard state.merge(SummonRoomAttention(last_read_seq: position, unread_through_seq: upper,
                                              has_unread: unread, unread_count: count)) else { return }
        source.rooms[roomID] = state
        publishRead(source, roomID: roomID, includePreview: false)
        if state.needsRefresh { scheduleReadRepair(source, roomID: roomID, invalidate: true) }
    }

    private func scheduleReadRepair(_ source: SummonNodeReads, roomID: String, invalidate: Bool) {
        guard canSyncReads(source) else { return }
        if source.repairs[roomID] != nil {
            // Only an external signal, never merging our own reply, can rearm a repair.
            if invalidate { source.invalidated.insert(roomID) }
            return
        }
        let bounds = source.rooms[roomID]?.bounds
        guard invalidate || source.attempted[roomID] != bounds,
              let api = client?.forNode(source.nodeID) else { return }
        let connection = connectionGeneration
        source.repairs[roomID] = Task { [weak self, weak source] in
            guard let self, let source else { return }
            defer {
                if !Task.isCancelled {
                    source.repairs[roomID] = nil
                    if source.invalidated.remove(roomID) != nil, connection == self.connectionGeneration {
                        self.scheduleReadRepair(source, roomID: roomID, invalidate: true)
                    }
                }
            }
            for delay in [120, 600] {
                do { try await Task.sleep(for: .milliseconds(delay)) } catch { return }
                guard connection == self.connectionGeneration, self.canSyncReads(source) else { return }
                source.invalidated.remove(roomID)
                // A failed last attempt must not suppress the next signal at these bounds.
                source.attempted[roomID] = nil
                guard let snapshot = try? await api.request(SummonRoomSnapshot.self, path: Self.roomPath(roomID) + "?limit=1")
                else { continue }
                guard !Task.isCancelled, connection == self.connectionGeneration, self.canSyncReads(source),
                      snapshot.room.id == roomID else { return }
                guard snapshot.historyEpoch == source.epoch else {
                    source.attempted[roomID] = source.rooms[roomID]?.bounds
                    if source.nodeID == self.activeNodeID { self.scheduleRefresh(includeRemote: false) }
                    else { self.scheduleRemoteRefresh(source.nodeID) }
                    return
                }
                _ = self.mergingReads(snapshot.room, nodeID: source.nodeID, messages: snapshot.messages, fromRepair: true)
                self.publishRead(source, roomID: roomID)
                if source.attempted[roomID] == nil, !source.invalidated.contains(roomID) { return }
            }
        }
    }
}
