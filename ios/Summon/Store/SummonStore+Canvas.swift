import Foundation

struct SummonCanvasDraftSnapshot: Codable, Equatable, Sendable {
    var text: String
    var attachments: [SummonAttachment]
    var mentions: [String]
    var references: [SummonReference]
    var replyID: String?
    var taskID: String?
    var taskTitle: String?
}

struct SummonCanvasDesignMode: Codable, Equatable, Sendable {
    var file: String
    var leadID: String?
    var viewportHint: String? = nil
    var savedDraft: SummonCanvasDraftSnapshot
}

struct SummonCanvasPrefill: Codable, Equatable, Sendable {
    var targetBotID: String
    var targetName: String
    var directed: Bool
    var compact: Bool
    var savedDraft: SummonCanvasDraftSnapshot
}

struct SummonCanvasReadFileResult: Sendable {
    let id: String?
    let path: String?
    let kind: String?
    let mimeType: String
    let size: Int
    let revision: Int64?
    let data: Data
}

extension SummonStore {
    nonisolated static let canvasSafeDataNameRegex = "^[A-Za-z0-9._-]{1,120}$"
    nonisolated static let canvasMaxReadBytes = 32 * 1024 * 1024

    func roomWorkspaceID(for room: SummonRoom) -> String {
        if let wsID = room.room_workspace?.id, !wsID.isEmpty { return wsID }
        return "ws-room-\(room.id)"
    }

    func resolveCanvasDesignLeadID(for room: SummonRoom) -> String? {
        let members = room.members.filter { $0 != "user" }
        if let leadID = room.lead_bot_id, members.contains(leadID) { return leadID }
        let memberBots = members.compactMap { bot(id: $0) }
        if let lead = memberBots.first(where: { $0.role_id == "group-lead" }) ?? memberBots.first(where: { $0.role_id == "eggbot" }) {
            return lead.id
        }
        if members.count == 1 { return members[0] }
        return nil
    }

    func resolveAllowedWorkspace(in room: SummonRoom, handle: String?) throws -> String {
        let roomWsID = roomWorkspaceID(for: room)
        let trimmed = (handle ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty || trimmed == "room" || trimmed == roomWsID {
            return roomWsID
        }
        if let attached = (room.attached_workspaces ?? []).first(where: { $0.id == trimmed || $0.name == trimmed }) {
            return attached.id
        }
        throw SummonAPIError.http(403, SummonI18n.active.t("mobile.canvas.rpc_ws_foreign", ["id": trimmed]))
    }

    func captureNormalDraftForCanvas(roomID: String) -> SummonCanvasDraftSnapshot {
        if let design = canvasDesignModes[roomID] { return design.savedDraft }
        if let prefill = canvasPrefills[roomID] { return prefill.savedDraft }
        return SummonCanvasDraftSnapshot(
            text: draft(for: roomID),
            attachments: draftAttachments[roomID] ?? [],
            mentions: draftMentions[roomID] ?? [],
            references: draftReferences[roomID] ?? [],
            replyID: draftReplies[roomID],
            taskID: draftTaskIDs[roomID],
            taskTitle: draftTaskTitles[roomID]
        )
    }

    func applyCanvasDraftSnapshot(_ snapshot: SummonCanvasDraftSnapshot, roomID: String) {
        setDraft(snapshot.text, for: roomID)
        setDraftAttachments(snapshot.attachments, for: roomID)
        setDraftMentions(snapshot.mentions, for: roomID)
        setDraftReferences(snapshot.references, for: roomID)
        setDraftReply(snapshot.replyID, for: roomID)
        setDraftTaskRaw(id: snapshot.taskID, title: snapshot.taskTitle, for: roomID)
    }

    @discardableResult
    func startCanvasDesignMode(roomID: String, file: String, viewportHint: String? = nil) -> Bool {
        guard let room = room(id: roomID), !room.isArchived, !room.isHub else { return false }
        guard let leadID = resolveCanvasDesignLeadID(for: room) else {
            errorMessage = SummonI18n.active.t("mobile.canvas.err_no_lead_for_design")
            return false
        }
        let targetFile = file.isEmpty ? "index.html" : file
        if var existing = canvasDesignModes[roomID] {
            existing.file = targetFile
            existing.leadID = leadID
            existing.viewportHint = viewportHint
            canvasDesignModes[roomID] = existing
        } else {
            let saved = captureNormalDraftForCanvas(roomID: roomID)
            canvasPrefills.removeValue(forKey: roomID)
            clearTransientDraft(for: roomID)
            canvasDesignModes[roomID] = SummonCanvasDesignMode(
                file: targetFile,
                leadID: leadID,
                viewportHint: viewportHint,
                savedDraft: saved
            )
        }
        persistNow()
        return true
    }

    func restoreCanvasDesignDraft(roomID: String) {
        guard let mode = canvasDesignModes.removeValue(forKey: roomID) else { return }
        applyCanvasDraftSnapshot(mode.savedDraft, roomID: roomID)
        persistNow()
    }

    func startCanvasPrefill(roomID: String, targetBotID: String, targetName: String, text: String, compact: Bool) {
        let saved = captureNormalDraftForCanvas(roomID: roomID)
        canvasDesignModes.removeValue(forKey: roomID)
        clearTransientDraft(for: roomID)
        canvasPrefills[roomID] = SummonCanvasPrefill(
            targetBotID: targetBotID,
            targetName: targetName,
            directed: true,
            compact: compact,
            savedDraft: saved
        )
        setDraft(text, for: roomID)
        persistNow()
    }

    func restoreCanvasPrefillDraft(roomID: String) {
        guard let prefill = canvasPrefills.removeValue(forKey: roomID) else { return }
        applyCanvasDraftSnapshot(prefill.savedDraft, roomID: roomID)
        persistNow()
    }

    func listWorkspaceDirectory(workspaceID: String, directory: String = ".", cursor: String? = nil, all: Bool = false) async throws -> SummonJSONValue {
        let cleanDir = directory.trimmingCharacters(in: CharacterSet(charactersIn: "/")).isEmpty
            ? "."
            : directory.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        if !all {
            var qs = "?directory=\(SummonAPIClient.component(cleanDir))"
            if let cursor, !cursor.isEmpty {
                qs += "&cursor=\(SummonAPIClient.component(cursor))"
            }
            return try await request(path: "/api/workspaces/\(SummonAPIClient.component(workspaceID))\(qs)")
        }
        var collected: [SummonJSONValue] = []
        var nextCursor: String? = nil
        var visited = Set<String>()
        for _ in 0..<200 {
            var qs = "?directory=\(SummonAPIClient.component(cleanDir))"
            if let cur = nextCursor, !cur.isEmpty {
                qs += "&cursor=\(SummonAPIClient.component(cur))"
            }
            let page = try await request(path: "/api/workspaces/\(SummonAPIClient.component(workspaceID))\(qs)")
            let batch = page["items"].array ?? page["entries"].array ?? []
            collected.append(contentsOf: batch)
            guard let cur = page["next_cursor"].string, !cur.isEmpty, !batch.isEmpty, visited.insert(cur).inserted else {
                nextCursor = page["next_cursor"].string
                break
            }
            nextCursor = cur
        }
        return .object([
            "directory": .string(cleanDir),
            "items": .array(collected),
            "next_cursor": nextCursor.map(SummonJSONValue.string) ?? .null,
        ])
    }

    func readWorkspaceRaw(workspaceID: String, relPath: String, preview: Bool = false) async throws -> SummonRawResponse {
        let endpoint = "/api/workspaces/\(SummonAPIClient.component(workspaceID))/file?path=\(SummonAPIClient.component(relPath))\(preview ? "&preview=1" : "")"
        let connection = connectionGeneration, node = nodeGeneration
        do {
            let result = try await apiClient().rawData(path: endpoint)
            guard connection == connectionGeneration, node == nodeGeneration else { throw CancellationError() }
            return result
        } catch {
            if connection == connectionGeneration, node == nodeGeneration, (error as? SummonAPIError)?.interruptsProtocol == true {
                handle(error)
            }
            throw error
        }
    }

    func writeWorkspaceFile(workspaceID: String, relPath: String, content: String, revision: Int64? = nil, createOnly: Bool = false) async throws -> SummonJSONValue {
        var body: [String: SummonJSONValue] = [
            "space": .object(["kind": .string("workspace"), "id": .string(workspaceID)]),
            "path": .string(relPath),
            "content_or_source": .string(content),
        ]
        if createOnly {
            body["revision"] = .null
        } else if let revision {
            body["revision"] = .number(Double(revision))
        }
        return try await request(path: "/api/files", method: "POST", body: .object(body), clientID: Self.newID())
    }

    func loadRoomFilesForCanvas(roomID: String) async throws -> [SummonJSONValue] {
        try await list("/api/files?room=\(SummonAPIClient.component(roomID))")
    }

    func readRoomFileOrAttachmentForCanvas(room: SummonRoom, params: SummonJSONValue, knownRoomFiles: [SummonJSONValue]) async throws -> SummonCanvasReadFileResult {
        let ws = params["ws"].string ?? ""
        let kind = params["kind"].string ?? (ws == "file" ? "file" : (ws == "attachment" ? "attachment" : nil))
        let id = (params["id"].string ?? params["path"].string ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !id.isEmpty else { throw SummonAPIError.http(400, SummonI18n.active.t("mobile.canvas.rpc_missing_file_id")) }
        let roomMessages = messagesForRoom(room.id)
        var matchedAtt: SummonAttachment? = nil
        for msg in roomMessages.reversed() {
            if let att = msg.attachments.first(where: { $0.id == id }) {
                matchedAtt = att
                break
            }
        }
        let isBackedByRoomFile = kind == "file" || (matchedAtt?.url?.hasPrefix("/api/files/") == true)
        if isBackedByRoomFile {
            let inKnown = knownRoomFiles.contains(where: { $0["id"].string == id })
            let inMessages = matchedAtt != nil || roomMessages.contains { m in
                m.references.contains(where: { $0.kind == "file" && $0.id == id })
            }
            if !inKnown && !inMessages {
                let latest = try await loadRoomFilesForCanvas(roomID: room.id)
                guard latest.contains(where: { $0["id"].string == id }) else {
                    throw SummonAPIError.http(403, SummonI18n.active.t("mobile.canvas.rpc_file_foreign"))
                }
            }
            let revVal: Int? = params["revision"].int ?? matchedAtt?.revision
            let revQuery = revVal.map { "&revision=\($0)" } ?? ""
            let raw = try await apiClient().rawData(path: "/api/files/\(SummonAPIClient.component(id))/download?preview=1\(revQuery)")
            guard raw.data.count <= Self.canvasMaxReadBytes else {
                throw SummonAPIError.http(413, SummonI18n.active.t("mobile.canvas.rpc_file_too_large"))
            }
            let mime = Self.inferCanvasMimeType(header: raw.contentType, nameOrPath: matchedAtt?.name ?? "", explicit: matchedAtt?.mimeType ?? "")
            return SummonCanvasReadFileResult(id: id, path: nil, kind: "file", mimeType: mime, size: raw.data.count, revision: raw.revision, data: raw.data)
        }
        if kind == "attachment" {
            guard let matchedAtt else { throw SummonAPIError.http(403, SummonI18n.active.t("mobile.canvas.rpc_att_foreign")) }
            let isImageAtt = !(matchedAtt.previewUrl ?? "").isEmpty || (matchedAtt.mimeType ?? "").lowercased().hasPrefix("image/")
            let primaryPath = isImageAtt
                ? "/api/attachments/\(SummonAPIClient.component(id))/preview"
                : "/api/attachments/\(SummonAPIClient.component(id))"
            let raw: SummonRawResponse
            do {
                raw = try await apiClient().rawData(path: primaryPath)
            } catch {
                if isImageAtt {
                    raw = try await apiClient().rawData(path: "/api/attachments/\(SummonAPIClient.component(id))")
                } else {
                    throw error
                }
            }
            guard raw.data.count <= Self.canvasMaxReadBytes else {
                throw SummonAPIError.http(413, SummonI18n.active.t("mobile.canvas.rpc_attachment_too_large"))
            }
            let mime = Self.inferCanvasMimeType(header: raw.contentType, nameOrPath: matchedAtt.name, explicit: matchedAtt.mimeType ?? "")
            return SummonCanvasReadFileResult(id: id, path: nil, kind: "attachment", mimeType: mime, size: raw.data.count, revision: raw.revision, data: raw.data)
        }
        throw SummonAPIError.http(400, SummonI18n.active.t("mobile.canvas.rpc_unsupported_source"))
    }

    func sendCanvasDirectedMessage(roomID: String, text: String, targetBotID: String, compact: Bool) async throws -> String? {
        let clientID = Self.newID()
        let payload: [String: SummonJSONValue] = [
            "text": .string(text),
            "mentions": .array([.string(targetBotID)]),
            "directed": .bool(true),
            "compact": .bool(compact),
            "clientId": .string(clientID),
        ]
        let res = try await request(path: Self.roomPath(roomID) + "/messages", method: "POST", body: .object(payload), clientID: clientID)
        scheduleActiveRoomRefresh(roomID, delayMs: 120)
        scheduleRefresh(includeRemote: false)
        return res["message"]["id"].string
    }

    func buildCanvasRoomSnapshot(room: SummonRoom, loadedRoomFiles: [SummonJSONValue], theme: SummonJSONValue) -> SummonJSONValue {
        let memberValues: [SummonJSONValue] = room.members.filter { $0 != "user" }.map { memberID in
            let botObj = bot(id: memberID)
            return .object([
                "id": .string(memberID),
                "name": .string(botObj?.name ?? name(for: memberID)),
                "role_id": botObj?.role_id.map(SummonJSONValue.string) ?? .null,
                "duty": .string(botObj?.public_duty ?? ""),
            ])
        }
        let tasks = tasksForRoom(room.id)
        let encodedTasks: SummonJSONValue = (try? JSONDecoder().decode(SummonJSONValue.self, from: JSONEncoder().encode(tasks))) ?? .array([])
        let workState = workStateForRoom(room.id)
        let encodedWorkState: SummonJSONValue = workState.flatMap { ws in
            try? JSONDecoder().decode(SummonJSONValue.self, from: JSONEncoder().encode(ws))
        } ?? .null

        let i18n = SummonI18n.active
        let chatData = ChatConversationData(store: self, roomID: room.id)
        var openPrompts: [SummonJSONValue] = []
        for msg in chatData.unansweredStructuredPrompts {
            let promptTitle = msg.prompt?["title"].string ?? i18n.t("mobile.hub.tab_question")
            openPrompts.append(.object([
                "type": .string("prompt"),
                "title": .string(promptTitle),
                "text": .string(msg.content),
                "messageId": .string(msg.id),
                "taskId": msg.taskId.map(SummonJSONValue.string) ?? .null,
            ]))
        }
        if let reply = chatData.unansweredOpenReply {
            let sender = reply.sender_name ?? name(for: reply.sender_id ?? "")
            openPrompts.append(.object([
                "type": .string("reply"),
                "title": .string(reply.title ?? "\(sender) · \(i18n.t("activity.awaiting_reply"))"),
                "text": .string(reply.content ?? reply.preview ?? ""),
                "messageId": .string(reply.message_id),
                "taskId": reply.task_id.map(SummonJSONValue.string) ?? .null,
            ]))
        }
        if let waiting = chatData.waitingUserTask {
            openPrompts.append(.object([
                "type": .string("task_waiting"),
                "title": .string(waiting.title),
                "text": .string(waiting.waiting_reason ?? ""),
                "messageId": .null,
                "taskId": .string(waiting.id),
            ]))
        }

        let recentMessages: [SummonJSONValue] = messagesForRoom(room.id)
            .filter { !$0.isInternalOnly && $0.promptResponse == nil }
            .suffix(40)
            .map { msg in
                let attValues: [SummonJSONValue] = msg.attachments.map { att in
                    .object([
                        "id": .string(att.id),
                        "kind": .string(att.url?.hasPrefix("/api/files/") == true ? "file" : "attachment"),
                        "revision": att.revision.map { .number(Double($0)) } ?? .null,
                        "name": .string(att.name),
                        "mimeType": att.mimeType.map(SummonJSONValue.string) ?? .null,
                        "size": att.size.map { .number(Double($0)) } ?? .null,
                    ])
                }
                return .object([
                    "id": .string(msg.id),
                    "sequence": msg.sequence.map { .number(Double($0)) } ?? .null,
                    "senderId": .string(msg.senderId),
                    "senderName": .string(msg.senderName ?? name(for: msg)),
                    "content": .string(msg.content),
                    "createdAt": msg.createdAt.map(SummonJSONValue.string) ?? .null,
                    "presentation": msg.presentation.map(SummonJSONValue.string) ?? .null,
                    "supersedes": msg.supersedes.map(SummonJSONValue.string) ?? .null,
                    "correctionNote": msg.correctionNote.map(SummonJSONValue.string) ?? .null,
                    "compact": .bool(msg.compact == true),
                    "attachments": .array(attValues),
                ])
            }

        let roomWsID = roomWorkspaceID(for: room)
        let roomWsJSON: SummonJSONValue = room.room_workspace.flatMap { ws in
            try? JSONDecoder().decode(SummonJSONValue.self, from: JSONEncoder().encode(ws))
        } ?? .object(["id": .string(roomWsID)])
        let attachedJSON: SummonJSONValue = (try? JSONDecoder().decode(SummonJSONValue.self, from: JSONEncoder().encode(room.attached_workspaces ?? []))) ?? .array([])
        let pinsJSON: SummonJSONValue = .array((room.pins ?? []).map(\.json))

        var workspaces: [SummonJSONValue] = [
            .object([
                "id": .string(roomWsID),
                "role": .string("room"),
                "name": .string(room.room_workspace?.name ?? i18n.t("mobile.canvas.default_workspace_name")),
            ]),
        ]
        for ws in room.attached_workspaces ?? [] {
            workspaces.append(.object([
                "id": .string(ws.id),
                "role": .string("attached"),
                "name": .string(ws.name.isEmpty ? ws.id : ws.name),
            ]))
        }

        let pendingRequestsCount = chatData.pendingInputExecutions.reduce(0) { acc, exec in
            let reqs = exec["pending_requests"].array ?? []
            return acc + max(1, reqs.count)
        }

        return .object([
            "room": .object([
                "id": .string(room.id),
                "name": .string(room.name),
                "room_workspace": roomWsJSON,
                "attached_workspaces": attachedJSON,
                "pins": pinsJSON,
            ]),
            "members": .array(memberValues),
            "tasks": encodedTasks,
            "workState": encodedWorkState,
            "openPrompts": .array(openPrompts),
            "pendingRequests": .number(Double(pendingRequestsCount)),
            "recentMessages": .array(recentMessages),
            "files": .array(loadedRoomFiles),
            "workspaces": .array(workspaces),
            "theme": theme,
        ])
    }

    nonisolated static func inferCanvasMimeType(header: String?, nameOrPath: String, explicit: String = "") -> String {
        let cleanHeader = (header ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let baseHeader = cleanHeader.split(separator: ";").first.map { String($0).trimmingCharacters(in: .whitespacesAndNewlines).lowercased() } ?? ""
        if !cleanHeader.isEmpty && !baseHeader.isEmpty && baseHeader != "application/octet-stream" {
            return cleanHeader
        }
        let cleanExplicit = explicit.trimmingCharacters(in: .whitespacesAndNewlines)
        if !cleanExplicit.isEmpty { return cleanExplicit }
        let ext = ((nameOrPath as NSString).pathExtension).lowercased()
        switch ext {
        case "svg": return "image/svg+xml"
        case "pdf": return "application/pdf"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "webp": return "image/webp"
        case "gif": return "image/gif"
        case "avif": return "image/avif"
        case "bmp": return "image/bmp"
        case "csv": return "text/csv; charset=utf-8"
        case "md": return "text/markdown; charset=utf-8"
        case "txt": return "text/plain; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        case "html", "htm": return "text/html; charset=utf-8"
        case "mp4": return "video/mp4"
        case "webm": return "video/webm"
        case "mov": return "video/quicktime"
        case "mp3": return "audio/mpeg"
        case "wav": return "audio/wav"
        case "ogg": return "audio/ogg"
        case "m4a": return "audio/mp4"
        default: return cleanHeader.isEmpty ? "application/octet-stream" : cleanHeader
        }
    }
}
