import Foundation

extension SummonStore {
    var attachmentStaging: SummonAttachmentStaging {
        SummonAttachmentStaging(storageDirectory: storageDirectory)
    }

    func attachmentFileURL(_ attachment: SummonAttachment) async throws -> URL {
        guard attachment.unavailable != true else {
            throw SummonAPIError.http(404, SummonI18n.active.t("chat.attachment_unavailable"))
        }
        if attachment.uiPack != nil {
            let account = languageScope
            let node = activeNodeID
            let generation = nodeGeneration
            guard let revision = attachment.revision, revision > 0, !attachment.id.isEmpty,
                  !account.isEmpty, attachment.staged != true,
                  settings.hubUsername == nil || node?.isEmpty == false else {
                throw SummonLanguagePackError.invalidSource
            }
            let path = "/api/files/\(SummonAPIClient.component(attachment.id))/download?revision=\(revision)"
            let file = try await apiClient().forNode(node).download(path: path, name: attachment.name)
            guard account == languageScope, node == activeNodeID, generation == nodeGeneration else { throw CancellationError() }
            return file
        }
        return try await apiClient().download(path: attachment.downloadPath, name: attachment.name)
    }

    func attachmentPreviewData(_ attachment: SummonAttachment) async throws -> Data {
        if let path = attachment.resolvedPreviewPath {
            return try await imageData(path: path, thumb: true)
        }
        return try await apiClient().attachmentData(attachment)
    }

    func imageData(path: String, thumb: Bool = true) async throws -> Data {
        let target: String
        if thumb && !path.contains("thumb=") {
            target = path + (path.contains("?") ? "&" : "?") + "thumb=1"
        } else {
            target = path
        }
        return try await apiClient().data(path: target)
    }

    func downloadMedia(path: String, name: String) async throws -> URL {
        try await apiClient().download(path: path, name: name.isEmpty ? "image.png" : name)
    }

    var languageScope: String {
        settings.languageAccountScope
    }

    func fetchUIPackData(source: SummonLanguagePackSource) async throws -> Data {
        guard source.isStructurallyValid, source.revision >= 1 else {
            throw SummonLanguagePackError.invalidSource
        }
        guard !languageScope.isEmpty, languageScope == source.accountId, (activeNodeID ?? "") == source.nodeId else {
            throw SummonLanguagePackError.staleContext
        }
        if settings.hubUsername != nil && source.nodeId.isEmpty {
            throw SummonLanguagePackError.invalidSource
        }
        guard let baseClient = client else {
            throw SummonAPIError.noConnection
        }
        let expectedConnection = connectionGeneration
        let expectedNodeGen = nodeGeneration
        let nodeClient = baseClient.forNode(source.nodeId.isEmpty ? nil : source.nodeId)
        let path = "/api/files/\(SummonAPIClient.component(source.fileId))/download?revision=\(source.revision)"
            + "&ui_pack_room_id=\(SummonAPIClient.component(source.roomId))"
            + "&ui_pack_message_id=\(SummonAPIClient.component(source.messageId))"
        let response = try await nodeClient.rawData(path: path)
        guard expectedConnection == connectionGeneration,
              expectedNodeGen == nodeGeneration,
              languageScope == source.accountId else {
            throw CancellationError()
        }
        if let headerRevision = response.revision, headerRevision != Int64(source.revision) {
            throw SummonLanguagePackError.headerMismatch
        }
        guard !response.data.isEmpty else {
            throw SummonLanguagePackError.invalidJSON
        }
        return response.data
    }

    func downloadFile(id: String, name: String, revision: Int? = nil) async throws -> URL {
        let query = revision.map { "?revision=\($0)" } ?? ""
        return try await apiClient().download(path: "/api/files/\(SummonAPIClient.component(id))/download\(query)", name: name)
    }

    func downloadWorkspaceFile(workspaceID: String, path filePath: String) async throws -> URL {
        let name = (filePath as NSString).lastPathComponent
        let endpoint = "/api/workspaces/\(SummonAPIClient.component(workspaceID))/file?path=\(SummonAPIClient.component(filePath))"
        return try await apiClient().download(path: endpoint, name: name.isEmpty ? "file" : name)
    }

    func request(path: String, method: String = "GET", body: SummonJSONValue? = nil, clientID: String? = nil) async throws -> SummonJSONValue {
        try await business(SummonJSONValue.self, path, method, body, clientID: clientID)
    }

    func read(_ ref: SummonReference, cursor: String? = nil) async throws -> SummonJSONValue {
        if let path = ref.path {
            return try await request(path: path + (cursor.map { "?cursor=\(SummonAPIClient.component($0))" } ?? ""))
        }
        return try await request(path: "/api/platform/read", method: "POST", body: .object(["arguments": .object(["ref": ref.json])]))["result"]
    }

    func executionPage(_ path: String, cursor: String? = nil) async throws -> SummonJSONValue {
        let endpoint = path + (path.contains("?") ? "&" : "?") + "order=recent"
        return try await request(path: endpoint + (cursor.map { "&cursor=" + SummonAPIClient.component($0) } ?? ""))
    }

    func list(_ path: String) async throws -> [SummonJSONValue] {
        var cursor: String?
        var items: [SummonJSONValue] = []
        var visited = Set<String>()
        repeat {
            if let cursor, !visited.insert(cursor).inserted { break }
            let endpoint = path + (cursor.map { (path.contains("?") ? "&" : "?") + "cursor=" + SummonAPIClient.component($0) } ?? "")
            let page = try await request(path: endpoint)
            items += page["items"].array ?? []
            cursor = page["next_cursor"].string
        } while cursor != nil
        return items
    }

    func apiClient() throws -> SummonAPIClient {
        guard let client else { throw SummonAPIError.noConnection }
        guard protocolReady else {
            throw SummonAPIError.protocolUnavailable(protocolNotice ?? SummonI18n.active.t("mobile.error.connecting_instance"))
        }
        return client
    }

    func business<T: Decodable & Sendable>(_ type: T.Type, _ path: String, _ method: String,
        _ body: SummonJSONValue?, clientID: String? = nil) async throws -> T {
        let connection = connectionGeneration, node = nodeGeneration, epoch = historyEpoch
        do {
            let result = try await apiClient().request(type, path: path, method: method, body: body, clientID: clientID)
            guard connection == connectionGeneration, node == nodeGeneration else { throw CancellationError() }
            guard epoch == historyEpoch else { throw CancellationError() }
            return result
        } catch {
            if connection == connectionGeneration, node == nodeGeneration, (error as? SummonAPIError)?.interruptsProtocol == true {
                handle(error)
            }
            throw error
        }
    }

    nonisolated static func newID() -> String { UUID().uuidString.lowercased() }
    static func roomPath(_ id: String) -> String { "/api/rooms/\(SummonAPIClient.component(id))" }
}
