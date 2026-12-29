import Foundation

struct SummonUIPackMeta: Codable, Equatable, Hashable, Sendable {
    var format: Int
    var version: String
    var locale: String
    var catalog: Int

    var isSupportedV1: Bool {
        format == 1
            && UUID(uuidString: version) != nil
            && SummonLanguageMatcher.normalizeBCP47(locale) != nil
            && catalog >= 1
    }

    var validated: SummonUIPackMeta? {
        guard format >= 1,
              UUID(uuidString: version) != nil,
              SummonLanguageMatcher.normalizeBCP47(locale) != nil,
              catalog >= 1 else {
            return nil
        }
        return self
    }
}

struct SummonAttachment: Codable, Identifiable, Equatable, Sendable {
    var id: String
    var name: String
    var mimeType: String?
    var size: Int?
    var revision: Int?
    var url: String?
    var previewUrl: String?
    var unavailable: Bool?
    var staged: Bool?
    var uiPack: SummonUIPackMeta? = nil

    private enum CodingKeys: String, CodingKey {
        case id, name, mimeType, size, revision, url, previewUrl, unavailable, staged
        case uiPack = "ui_pack"
    }

    init(
        id: String,
        name: String,
        mimeType: String? = nil,
        size: Int? = nil,
        revision: Int? = nil,
        url: String? = nil,
        previewUrl: String? = nil,
        unavailable: Bool? = nil,
        staged: Bool? = nil,
        uiPack: SummonUIPackMeta? = nil
    ) {
        self.id = id
        self.name = name
        self.mimeType = mimeType
        self.size = size
        self.revision = revision
        self.url = url
        self.previewUrl = previewUrl
        self.unavailable = unavailable
        self.staged = staged
        self.uiPack = uiPack
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = try c.decodeIfPresent(String.self, forKey: .name) ?? SummonI18n.active.t("mobile.chat.attachment_default_name")
        mimeType = try c.decodeIfPresent(String.self, forKey: .mimeType)
        size = try c.decodeIfPresent(Int.self, forKey: .size)
        revision = try? c.decodeIfPresent(Int.self, forKey: .revision)
        url = try c.decodeIfPresent(String.self, forKey: .url)
        previewUrl = try c.decodeIfPresent(String.self, forKey: .previewUrl)
        unavailable = try c.decodeIfPresent(Bool.self, forKey: .unavailable)
        staged = try c.decodeIfPresent(Bool.self, forKey: .staged)
        uiPack = (try? c.decodeIfPresent(SummonUIPackMeta.self, forKey: .uiPack))?.validated
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(name, forKey: .name)
        try c.encodeIfPresent(mimeType, forKey: .mimeType)
        try c.encodeIfPresent(size, forKey: .size)
        try c.encodeIfPresent(revision, forKey: .revision)
        try c.encodeIfPresent(url, forKey: .url)
        try c.encodeIfPresent(previewUrl, forKey: .previewUrl)
        try c.encodeIfPresent(unavailable, forKey: .unavailable)
        try c.encodeIfPresent(staged, forKey: .staged)
        try c.encodeIfPresent(uiPack, forKey: .uiPack)
    }

    func uiPackDescriptor(
        accountId: String,
        nodeId: String?,
        roomId: String,
        messageId: String,
        requiresNodeId: Bool
    ) -> (source: SummonLanguagePackSource, meta: SummonUIPackMeta)? {
        guard unavailable != true,
              staged != true,
              let meta = uiPack,
              meta.isSupportedV1,
              let rev = revision,
              rev >= 1 else {
            return nil
        }
        let resolvedNode = (nodeId ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if requiresNodeId && resolvedNode.isEmpty {
            return nil
        }
        let source = SummonLanguagePackSource(
            accountId: accountId,
            nodeId: resolvedNode,
            roomId: roomId,
            messageId: messageId,
            fileId: id,
            revision: rev
        )
        guard source.isStructurallyValid else { return nil }
        return (source, meta)
    }

    var formattedSize: String { size.map { Int64($0).formatted(.byteCount(style: .file).locale(SummonI18n.active.foundationLocale)) } ?? "" }
    var downloadPath: String {
        if let url, url.hasPrefix("/api/files/") { return url }
        return "/api/attachments/\(SummonAPIClient.component(id))"
    }
    static func isImageFileName(_ name: String) -> Bool {
        let lower = name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return lower.hasSuffix(".png") || lower.hasSuffix(".jpg") || lower.hasSuffix(".jpeg")
            || lower.hasSuffix(".webp") || lower.hasSuffix(".gif")
    }
    var isImage: Bool {
        if unavailable == true { return false }
        if let previewUrl, !previewUrl.isEmpty { return true }
        if let mimeType, mimeType.lowercased().hasPrefix("image/") { return true }
        return Self.isImageFileName(name)
    }
    var resolvedPreviewPath: String? {
        guard unavailable != true else { return nil }
        if let previewUrl, !previewUrl.isEmpty { return previewUrl }
        guard isImage else { return nil }
        if let url, url.hasPrefix("/api/files/") {
            return url + (url.contains("?") ? "&" : "?") + "preview=1"
        }
        return "/api/attachments/\(SummonAPIClient.component(id))/preview"
    }
}

struct SummonMessageAck: Codable, Equatable, Sendable, Identifiable {
    var botId: String
    var label: String?
    var at: String?
    var id: String { botId }
}

struct SummonDeliveryMeta: Codable, Equatable, Hashable, Sendable {
    var result_id: String
    var result_revision: Int?

    var resolvedRevision: Int { result_revision ?? 1 }
}

struct SummonMessage: Codable, Identifiable, Equatable, Sendable {
    var id: String
    var roomId: String
    var senderId: String
    var senderName: String?
    var content: String
    var details: String?
    var internalOnly: Bool?
    var attachments: [SummonAttachment]
    var references: [SummonReference]
    var mentions: [String]
    var replyTo: String?
    var taskId: String?
    var clientId: String?
    var createdAt: String?
    var sequence: Int?
    var awaitingReply: Bool?
    var acks: [SummonMessageAck]?
    var prompt: SummonJSONValue?
    var promptResponse: SummonJSONValue?
    var promptAnswer: SummonJSONValue?
    var ui_hint: SummonJSONValue? = nil
    var card: SummonJSONValue? = nil
    var delivery_meta: SummonDeliveryMeta? = nil
    var delivery_metas: [SummonDeliveryMeta]? = nil
    var foldedIntoRoomId: String? = nil
    var detachedFromMessageId: String? = nil
    var presentation: String? = nil
    var supersedes: String? = nil
    var correctionNote: String? = nil
    var compact: Bool? = nil
    var directed: Bool? = nil
    var canvasDesign: Bool? = nil

    var effectiveDeliveryMeta: SummonDeliveryMeta? {
        if let cardRid = card?["delivery_meta"]["result_id"].string, !cardRid.isEmpty {
            let rev = card?["delivery_meta"]["result_revision"].int ?? 1
            return SummonDeliveryMeta(result_id: cardRid, result_revision: rev)
        }
        if let delivery_meta { return delivery_meta }
        if let first = delivery_metas?.first { return first }
        return nil
    }

    var effectiveDeliveryMetas: [SummonDeliveryMeta] {
        var out: [SummonDeliveryMeta] = []
        var seen = Set<String>()
        let appendUnique: (SummonDeliveryMeta) -> Void = { item in
            guard !item.result_id.isEmpty else { return }
            let key = "\(item.result_id):v\(item.resolvedRevision)"
            if seen.insert(key).inserted { out.append(item) }
        }
        let appendJsonMeta: (SummonJSONValue) -> Void = { raw in
            if let rid = raw["result_id"].string, !rid.isEmpty {
                let rev = raw["result_revision"].int ?? 1
                appendUnique(SummonDeliveryMeta(result_id: rid, result_revision: rev))
            }
        }
        if let cardList = card?["delivery_metas"].array {
            for raw in cardList { appendJsonMeta(raw) }
        }
        if let cardItems = card?["items"].array {
            for foldItem in cardItems {
                if let subList = foldItem["delivery_metas"].array {
                    for raw in subList { appendJsonMeta(raw) }
                }
                appendJsonMeta(foldItem["delivery_meta"])
            }
        }
        if let list = delivery_metas {
            for item in list { appendUnique(item) }
        }
        if let single = effectiveDeliveryMeta { appendUnique(single) }
        return out
    }

    var isOwn: Bool { senderId == "user" }
    var previewText: String {
        previewText(using: SummonI18n.active)
    }
    func previewText(using i18n: SummonI18n) -> String {
        if let text = platformBody(i18n) { return text }
        if let card {
            let summary = SummonMarkdown.stripMarkdown(card["summary"].string ?? card["title"].string ?? content, singleLine: true)
            if !summary.isEmpty { return summary }
        }
        let text = SummonMarkdown.stripMarkdown(content, singleLine: true)
        if !text.isEmpty { return text }
        if let title = prompt?["title"].string {
            let cleanTitle = SummonMarkdown.stripMarkdown(title, singleLine: true)
            if !cleanTitle.isEmpty { return cleanTitle }
        }
        if let label = prompt?["questions"].array?.first?["label"].string {
            let cleanLabel = SummonMarkdown.stripMarkdown(label, singleLine: true)
            if !cleanLabel.isEmpty { return cleanLabel }
        }
        if !attachments.isEmpty {
            return i18n.t("mobile.chat.attachment_summary_prefix", ["names": attachments.map(\.name).joined(separator: ", ")])
        }
        return references.isEmpty ? i18n.t("chat.message_fallback") : i18n.t("chat.shared_reference")
    }
    var stableListID: String { isOwn ? (clientId ?? id) : id }
    var trimmedDetails: String? {
        guard let raw = details?.trimmingCharacters(in: .whitespacesAndNewlines), !raw.isEmpty else { return nil }
        return raw
    }
    var isInternalOnly: Bool {
        if card != nil { return false }
        if internalOnly == true { return true }
        return content.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && trimmedDetails != nil
            && attachments.isEmpty
            && prompt == nil
            && promptResponse == nil
    }

    init(id: String, roomId: String, senderId: String, content: String, details: String? = nil, internalOnly: Bool? = nil,
         attachments: [SummonAttachment] = [],
         references: [SummonReference] = [], mentions: [String] = [], replyTo: String? = nil, taskId: String? = nil,
         clientId: String? = nil, createdAt: String? = nil, prompt: SummonJSONValue? = nil,
         promptResponse: SummonJSONValue? = nil, promptAnswer: SummonJSONValue? = nil, card: SummonJSONValue? = nil,
         compact: Bool? = nil, directed: Bool? = nil, canvasDesign: Bool? = nil) {
        self.id = id
        self.roomId = roomId
        self.senderId = senderId
        self.content = content
        self.details = details
        self.internalOnly = internalOnly
        self.attachments = attachments
        self.references = references
        self.mentions = mentions
        self.replyTo = replyTo
        self.taskId = taskId
        self.clientId = clientId
        self.createdAt = createdAt
        self.prompt = prompt
        self.promptResponse = promptResponse
        self.promptAnswer = promptAnswer
        self.card = card
        self.compact = compact
        self.directed = directed
        self.canvasDesign = canvasDesign
    }

    // The previous on-device snapshot stored a single target. Import it as a mention.
    private enum StoredFields: String, CodingKey { case toBotId, internal_only, awaiting_reply, canvas_design }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        roomId = try c.decode(String.self, forKey: .roomId)
        senderId = try c.decodeIfPresent(String.self, forKey: .senderId) ?? "platform"
        senderName = try c.decodeIfPresent(String.self, forKey: .senderName)
        content = try c.decodeIfPresent(String.self, forKey: .content) ?? ""
        details = try c.decodeIfPresent(String.self, forKey: .details)
        let stored = try decoder.container(keyedBy: StoredFields.self)
        internalOnly = try c.decodeIfPresent(Bool.self, forKey: .internalOnly)
            ?? stored.decodeIfPresent(Bool.self, forKey: .internal_only)
        attachments = try c.decodeIfPresent([SummonAttachment].self, forKey: .attachments) ?? []
        references = try c.decodeIfPresent([SummonReference].self, forKey: .references) ?? []
        if let values = try c.decodeIfPresent([String].self, forKey: .mentions) { mentions = values }
        else {
            mentions = try stored.decodeIfPresent(String.self, forKey: .toBotId).map { [$0] } ?? []
        }
        replyTo = try c.decodeIfPresent(String.self, forKey: .replyTo)
        taskId = try c.decodeIfPresent(String.self, forKey: .taskId)
        clientId = try c.decodeIfPresent(String.self, forKey: .clientId)
        createdAt = try c.decodeIfPresent(String.self, forKey: .createdAt)
        sequence = try c.decodeIfPresent(Int.self, forKey: .sequence)
        awaitingReply = try c.decodeIfPresent(Bool.self, forKey: .awaitingReply)
            ?? stored.decodeIfPresent(Bool.self, forKey: .awaiting_reply)
        acks = try c.decodeIfPresent([SummonMessageAck].self, forKey: .acks)
        prompt = try c.decodeIfPresent(SummonJSONValue.self, forKey: .prompt)
        ui_hint = try c.decodeIfPresent(SummonJSONValue.self, forKey: .ui_hint)
        promptResponse = try c.decodeIfPresent(SummonJSONValue.self, forKey: .promptResponse)
        promptAnswer = try c.decodeIfPresent(SummonJSONValue.self, forKey: .promptAnswer)
        card = try c.decodeIfPresent(SummonJSONValue.self, forKey: .card)
        delivery_meta = try c.decodeIfPresent(SummonDeliveryMeta.self, forKey: .delivery_meta)
        delivery_metas = try c.decodeIfPresent([SummonDeliveryMeta].self, forKey: .delivery_metas)
        foldedIntoRoomId = try c.decodeIfPresent(String.self, forKey: .foldedIntoRoomId)
        detachedFromMessageId = try c.decodeIfPresent(String.self, forKey: .detachedFromMessageId)
        presentation = try c.decodeIfPresent(String.self, forKey: .presentation)
        supersedes = try c.decodeIfPresent(String.self, forKey: .supersedes)
        correctionNote = try c.decodeIfPresent(String.self, forKey: .correctionNote)
        compact = try c.decodeIfPresent(Bool.self, forKey: .compact)
        directed = try c.decodeIfPresent(Bool.self, forKey: .directed)
        canvasDesign = try c.decodeIfPresent(Bool.self, forKey: .canvasDesign)
            ?? stored.decodeIfPresent(Bool.self, forKey: .canvas_design)
    }
}
