import Foundation

struct SummonAvatar: Codable, Equatable, Sendable {
    private static let cloud = "nuage"
    private static let summonBlue = "#68BBEB"
    private static let mist = "#597C91"
    static let summon = SummonAvatar(shape: cloud, color: summonBlue, secondary: "#E1E5E9", ink: "#414955", paper: "#F7F8FA")
    static let creationPreview = SummonAvatar(shape: cloud, color: mist, secondary: "#E6DDC8", ink: "#414A3C", paper: "#FFFBF0")
    static let colorFields: Set<String> = ["color", "secondary", "ink", "paper"]
    static let allFields = colorFields.union(["shape"])

    // Keep absent keys distinct from an explicitly chosen cloud or blue until the Bot ID is known.
    private enum CodingKeys: String, CodingKey {
        case storedShape = "shape", storedColor = "color", secondary, ink, paper
    }
    private var storedShape: String?
    private var storedColor: String?
    var shape: String {
        get { storedShape ?? Self.cloud }
        set { storedShape = newValue }
    }
    var color: String {
        get { storedColor ?? Self.summonBlue }
        set { storedColor = newValue }
    }
    var secondary: String?
    var ink: String?
    var paper: String?
    init() { self = .summon }
    init(shape: String, color: String, secondary: String? = nil, ink: String? = nil, paper: String? = nil) {
        storedShape = shape; storedColor = color
        self.secondary = secondary; self.ink = ink; self.paper = paper
    }
}

struct SummonReference: Codable, Hashable, Identifiable, Sendable {
    let kind: String
    let id: String
    let workspaceId: String?
    let filePath: String?

    var path: String? {
        if kind == "workspace_file", let ws = workspaceId, let fp = filePath, !ws.isEmpty, !fp.isEmpty {
            return "/api/workspaces/\(SummonAPIClient.component(ws))/file?path=\(SummonAPIClient.component(fp))"
        }
        let part = SummonAPIClient.component(id)
        switch kind {
        case "session", "conversation": return "/api/executions/\(kind)/\(part)"
        case "file": return "/api/files/\(part)"
        case "room": return "/api/rooms/\(part)"
        case "bot": return "/api/bots/\(part)"
        case "call": return "/api/calls/\(part)"
        case "workspace": return "/api/workspaces/\(part)"
        default: return nil
        }
    }

    var json: SummonJSONValue {
        if kind == "workspace_file", let ws = workspaceId, let fp = filePath {
            return .object(["kind": .string(kind), "workspace_id": .string(ws), "path": .string(fp)])
        }
        return .object(["kind": .string(kind), "id": .string(id)])
    }

    private enum CodingKeys: String, CodingKey {
        case kind, id
        case workspaceId = "workspace_id"
        case filePath = "path"
    }

    init(kind: String, id: String, workspaceId: String? = nil, filePath: String? = nil) {
        self.kind = kind
        self.id = id
        self.workspaceId = workspaceId
        self.filePath = filePath
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        kind = try c.decode(String.self, forKey: .kind)
        workspaceId = try c.decodeIfPresent(String.self, forKey: .workspaceId)
        filePath = try c.decodeIfPresent(String.self, forKey: .filePath)
        if let decodedId = try c.decodeIfPresent(String.self, forKey: .id), !decodedId.isEmpty {
            id = decodedId
        } else if kind == "workspace_file", let ws = workspaceId, let fp = filePath {
            id = "\(ws):\(fp)"
        } else {
            id = ""
        }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(kind, forKey: .kind)
        if kind == "workspace_file", let ws = workspaceId, let fp = filePath {
            try c.encode(ws, forKey: .workspaceId)
            try c.encode(fp, forKey: .filePath)
        } else {
            try c.encode(id, forKey: .id)
        }
    }

    init?(_ json: SummonJSONValue) {
        guard let kind = json["kind"].string else { return nil }
        if kind == "workspace_file" {
            guard let ws = json["workspace_id"].string, !ws.isEmpty,
                  let fp = json["path"].string, !fp.isEmpty else { return nil }
            self.init(kind: kind, id: "\(ws):\(fp)", workspaceId: ws, filePath: fp)
            return
        }
        guard let id = json["id"].string, !id.isEmpty else { return nil }
        self.init(kind: kind, id: id)
    }
}

struct SummonBot: Codable, Identifiable, Equatable, Sendable {
    static let summonLeadID = "bot-lead-room-default-bot-maintenance"
    var id: String
    var name: String
    var role_id: String?
    var public_duty: String? = nil
    var home_room_id: String?
    var instructions: String?
    var model: SummonJSONValue?
    var revision: Int?
    var enabled: Bool?
    var control: SummonJSONValue?
    var memory_items: [SummonJSONValue]?
    var activity: String?
    var avatar: SummonAvatar?

    var isPaused: Bool { enabled == false || control?["state"].string == "paused" || activity == "paused" }
    var resolvedAvatar: SummonAvatar { avatar?.resolved(for: id) ?? SummonAvatar.defaultAvatar(for: id) }
}

struct SummonVaultHttpPolicy: Codable, Equatable, Sendable {
    var allowed_hosts: [String]?
    var base_url: String?
}

struct SummonVaultProtection: Codable, Equatable, Sendable {
    var backend: String
    var label: String
}

struct SummonVaultField: Codable, Identifiable, Equatable, Sendable {
    var key: String
    var label: String?
    var value: String?
    var secret: Bool?
    var env_name: String?
    var placeholder: String?
    var has_value: Bool? = nil
    var masked: Bool? = nil
    var keep_existing: Bool? = nil
    var original_key: String? = nil

    var id: String { key }
    var isSecret: Bool { secret != false }
    var displayLabel: String {
        let trimmed = (label ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? key : trimmed
    }
}

struct SummonVaultItem: Codable, Identifiable, Equatable, Sendable {
    var id: String
    var name: String
    var category: String?
    var note: String?
    var fields: [SummonVaultField]
    var created_at: String?
    var updated_at: String?
    var http_policy: SummonVaultHttpPolicy? = nil
}

struct SummonRoomWebhook: Codable, Identifiable, Equatable, Sendable {
    var id: String
    var short_id: String?
    var room_id: String
    var name: String
    var mode: String
    var bot_id: String?
    var push_apns: Bool?
    var enabled: Bool
    var instructions: String?
    var token_preview: String?
    var ingest_path: String
    var short_path: String?
    var hub_url: String?
    var trigger_count: Int?
    var last_triggered_at: String?
    var last_status: String?

    func preferredURL(fallbackBase: String) -> String {
        if let hub = hub_url, !hub.isEmpty { return hub }
        let base = fallbackBase.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        if let short = short_path, !short.isEmpty {
            return base.isEmpty ? short : base + short
        }
        return base.isEmpty ? ingest_path : base + ingest_path
    }
}

struct SummonWebhookLog: Codable, Identifiable, Equatable, Sendable {
    var id: String
    var at: String?
    var source: String?
    var status: String?
    var http_status: Int?
    var error_code: String?
    var error_message: String?
    var queued_at: String?
    var preview: String?
}

struct SummonPendingPrompt: Codable, Equatable, Sendable {
    var kind: String
    var message_id: String
    var sequence: Int?
    var sender_id: String?
    var sender_name: String?
    var title: String?
    var preview: String?
    var content: String? = nil
    var created_at: String? = nil
    var task_id: String? = nil
    var prompt: SummonJSONValue? = nil
    var count: Int?

    var isStrongConfirm: Bool { ["confirm", "permission", "secret"].contains(kind) }
}

struct SummonWorkspaceRef: Codable, Identifiable, Equatable, Hashable, Sendable {
    var kind: String? = "workspace"
    var id: String
    var name: String
    var path: String
    var write: Bool? = true
}

struct SummonRoomAttention: Codable, Equatable, Sendable {
    var energy: Double?
    var last_evidence_at: String?
    var keep_alive_locked: Bool?
    var last_read_seq: Int?
    var unread_through_seq: Int?
    var has_unread: Bool? = nil
    var unread_count: Int? = nil
    var promote_suggested: Bool?
}

struct SummonRoom: Codable, Identifiable, Equatable, Sendable {
    var deletable: Bool?
    var archivable: Bool?
    var archived_at: String?
    var room_lifecycle: String? = nil
    var shelved_at: String? = nil
    var shelf_policy: String? = nil
    var attention: SummonRoomAttention? = nil
    var id: String
    var name: String
    var mode: String?
    var members: [String]
    var lead_bot_id: String?
    var room_workspace: SummonWorkspaceRef? = nil
    var attached_workspaces: [SummonWorkspaceRef]? = nil
    var initiative_policy: String? = nil
    var room_presentation: String? = nil
    var auto_title_pending: Bool? = nil
    var pending_prompt: SummonPendingPrompt? = nil
    var pending_prompts: [SummonPendingPrompt]? = nil
    var pins: [SummonReference]?
    var revision: Int?
    var lastMessage: SummonMessage?
    var tasks: [SummonRoomTask]? = nil
    var work_state: SummonRoomWorkState? = nil
    var activities: [SummonRoomActivity]? = nil
    var inference_speed: SummonRoomSpeed? = nil
    var createdAt: String?
    var updatedAt: String?

    static let summonHubRoomID = "room-default-summon"

    var isHub: Bool { id == Self.summonHubRoomID }
    var resolvedRoomLifecycle: String {
        switch room_lifecycle {
        case "hub", "focus", "project": return room_lifecycle ?? "project"
        default: return isHub ? "hub" : "project"
        }
    }
    var isFocus: Bool { resolvedRoomLifecycle == "focus" }
    var isArchived: Bool { !(archived_at ?? "").isEmpty }
    var isShelved: Bool { !(shelved_at ?? "").isEmpty && !isArchived }
    var unreadCount: Int { max(0, attention?.unread_count ?? 0) }
    var hasUnreadMessages: Bool { !isArchived && unreadCount > 0 }
    var resolvedShelfPolicy: String {
        if isHub { return "pinned" }
        switch shelf_policy {
        case "auto", "pinned", "quiet_background": return shelf_policy ?? "auto"
        default: return "auto"
        }
    }
    var isPinnedByPolicy: Bool { resolvedShelfPolicy == "pinned" && !isHub }
    var isProjectPlaybookRoom: Bool { isGroup && !isHub && !isFocus }
    var resolvedInitiativePolicy: String {
        switch initiative_policy {
        case "important_only", "ambient", "off": return initiative_policy ?? "important_only"
        default: return isHub ? "ambient" : "important_only"
        }
    }
    var resolvedRoomPresentation: String {
        switch room_presentation {
        case "work", "companion": return room_presentation ?? "work"
        default: return isHub ? "companion" : "work"
        }
    }
    var isCompanion: Bool { resolvedRoomPresentation == "companion" }
    var isGroup: Bool {
        if let mode { return mode != "direct" }
        return members.count != 2 || !members.contains("user")
    }
}

struct SummonDelivery: Codable, Sendable {
    var bot_id: String
    var status: String
    var fast_read_diagnostic: FastReadDiagnostic?

    struct FastReadDiagnostic: Codable, Sendable {
        var message: String
    }
}

struct SummonMessageSummary: Codable, Equatable, Sendable {
    var bot_id: String
    var summary: String
    var updated_at: String?
}

struct SummonRoomActivity: Codable, Equatable, Sendable, Identifiable {
    var bot_id: String
    var phase: String?
    var text: String
    var detail: String?
    var engine: String?
    var work_summary: String?
    var ui_hint: SummonJSONValue? = nil
    var execution_ref: SummonReference?
    var speed_scope: SummonJSONValue?
    var speed_state: SummonJSONValue?
    var started_at: String?
    var updated_at: String?
    var id: String { bot_id }
    var isWorking: Bool { !["waiting_input", "planned"].contains(phase ?? "") }
}

struct SummonOptimisticWork: Equatable, Sendable {
    var botID: String
    var sentMessageID: String
    var startedAt: Date
}

struct SummonReceipt: Decodable, Sendable {
    var message: SummonMessage
    var deliveries: [SummonDelivery]
}

struct SummonUserProfile: Codable, Equatable, Sendable {
    var displayName: String?
    var avatarPath: String?
    var avatarVersion: Int?

    var trimmedDisplayName: String? {
        let trimmed = displayName?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return trimmed.isEmpty ? nil : trimmed
    }

    var normalizedAvatarPath: String? {
        let trimmed = avatarPath?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return trimmed.isEmpty ? nil : trimmed
    }
}

struct SummonSpeedTarget: Codable, Equatable, Sendable, Identifiable {
    var scope: String
    var engine_id: String? = nil
    var name: String? = nil
    var setting_id: String? = nil
    var revision: Int? = 0
    var supported: Bool? = false
    var enabled: Bool? = false
    var speed: String? = "standard"
    var label: String? = "标准"
    var source: String? = "default"
    var inherited: Bool? = false
    var explicit_standard: Bool? = false
    var paused: Bool? = false
    var model_id: String? = nil
    var connection_id: String? = nil
    var connection_name: String? = nil
    var billing_mode: String? = nil
    var billing_short_label: String? = nil
    var requires_explicit_cost_auth: Bool? = false
    var reason: String? = nil
    var reason_ui: SummonJSONValue? = nil

    var id: String { targetKey }
    var targetKey: String { scope == "room_chat" ? "chat" : "engine:\(engine_id ?? "")" }
    var resolvedRevision: Int { revision ?? 0 }
    var isSupported: Bool { supported != false }
    var isEnabled: Bool { enabled == true }
    var isPaused: Bool { paused == true }
    var requiresExplicitCostAuth: Bool { requires_explicit_cost_auth == true }

    static func fromJSON(_ json: SummonJSONValue, defaultScope: String) -> SummonSpeedTarget? {
        guard json.object != nil else { return nil }
        let scope = json["scope"].string ?? defaultScope
        let engineID = json["engine_id"].string
        if scope == "room_engine", (engineID ?? "").isEmpty { return nil }
        return SummonSpeedTarget(
            scope: scope,
            engine_id: engineID,
            name: json["name"].string,
            setting_id: json["setting_id"].string,
            revision: json["revision"].int ?? 0,
            supported: json["supported"].bool != false,
            enabled: json["enabled"].bool == true,
            speed: json["speed"].string ?? "standard",
            label: json["label"].string ?? "标准",
            source: json["source"].string ?? "default",
            inherited: json["inherited"].bool == true,
            explicit_standard: json["explicit_standard"].bool == true,
            paused: json["paused"].bool == true,
            model_id: json["model_id"].string,
            connection_id: json["connection_id"].string,
            connection_name: json["connection_name"].string,
            billing_mode: json["billing_mode"].string,
            billing_short_label: json["billing_short_label"].string,
            requires_explicit_cost_auth: json["requires_explicit_cost_auth"].bool == true,
            reason: json["reason"].string,
            reason_ui: json["reason_ui"].object == nil ? nil : json["reason_ui"]
        )
    }
}

struct SummonRoomSpeed: Codable, Equatable, Sendable {
    struct Targets: Codable, Equatable, Sendable {
        var chat: SummonSpeedTarget? = nil
        var engines: [SummonSpeedTarget]? = nil
    }

    struct ItemStub: Codable, Equatable, Sendable {
        var scope_kind: String? = nil
        var eligibility: String? = nil
    }

    var active: Bool? = false
    var targets: Targets? = nil
    var items: [ItemStub]? = nil

    var hasTargets: Bool { targets != nil }
    var hasActiveTaskSpeed: Bool {
        (items ?? []).contains { item in
            item.scope_kind == "task_engine" && (item.eligibility ?? "eligible") == "eligible"
        }
    }

    static func fromJSON(_ json: SummonJSONValue) -> SummonRoomSpeed? {
        guard json.object != nil else { return nil }
        let targetsValue = json["targets"]
        let parsedTargets: Targets? = targetsValue.object != nil
            ? Targets(
                chat: SummonSpeedTarget.fromJSON(targetsValue["chat"], defaultScope: "room_chat"),
                engines: (targetsValue["engines"].array ?? []).compactMap {
                    SummonSpeedTarget.fromJSON($0, defaultScope: "room_engine")
                }
            )
            : nil
        let parsedItems: [ItemStub]? = json["items"].array?.map { item in
            ItemStub(scope_kind: item["scope_kind"].string, eligibility: item["eligibility"].string)
        }
        return SummonRoomSpeed(
            active: json["active"].bool == true,
            targets: parsedTargets,
            items: parsedItems
        )
    }
}

struct SummonFieldSummary: Codable, Equatable, Sendable {
    var active_tensions: Int? = 0
    var open_ideas: Int? = 0

    var badgeCount: Int { (active_tensions ?? 0) + (open_ideas ?? 0) }
}

struct SummonState: Decodable, Sendable {
    var historyEpoch: String?
    var bots: [SummonBot]
    var rooms: [SummonRoom]
    var shelvedRooms: [SummonRoom]?
    var archivedRooms: [SummonRoom]?
    var modelSettings: SummonJSONValue?
    var userProfile: SummonUserProfile?
    var proactiveSettings: SummonJSONValue?
    var openIdeas: [SummonJSONValue]?
    var fieldSummary: SummonFieldSummary?
}

struct SummonRoomSnapshot: Decodable, Sendable {
    var activeExecutions: [SummonJSONValue]?
    var historyEpoch: String?
    var room: SummonRoom
    var messages: [SummonMessage]
    var deliveries: [String: [SummonDelivery]]?
    var summaries: [String: [SummonMessageSummary]]?
    var activities: [SummonRoomActivity]?
    var suspendedRuns: [SummonJSONValue]?
    var tasks: [SummonJSONValue]?
    var work_state: SummonRoomWorkState?
    var inference_speed: SummonRoomSpeed?
    var taskCursor: String?
    var taskPatches: [SummonTaskCollectionPatch]?
    var messageStates: [String: SummonJSONValue]?
    var cursor: String?
}

struct SummonTaskCollectionPatch: Decodable, Sendable {
    struct Update: Decodable, Sendable {
        let id: String
        let values: [String: SummonJSONValue]
        let removedKeys: [String]
        let lists: [String: SummonTaskCollectionPatch]
    }
    let upserts: [SummonJSONValue]
    let removed: [String]
    let order: [String]?
    let updates: [Update]?

    func apply(to items: [SummonJSONValue]) throws -> [SummonJSONValue] {
        var records: [String: SummonJSONValue] = [:]
        for item in items { if let id = item["id"].string { records[id] = item } }
        for id in removed { records[id] = nil }
        for item in upserts { if let id = item["id"].string { records[id] = item } }
        for update in updates ?? [] {
            guard var record = records[update.id]?.object else { throw CocoaError(.coderValueNotFound) }
            record.merge(update.values) { _, value in value }
            for key in update.removedKeys { record[key] = nil }
            for (key, change) in update.lists { record[key] = .array(try change.apply(to: record[key]?.array ?? [])) }
            records[update.id] = .object(record)
        }
        let ids = order ?? items.compactMap { $0["id"].string }
        return try ids.map { id in
            guard let item = records[id] else { throw CocoaError(.coderValueNotFound) }
            return item
        }
    }
}

struct SummonBootstrap: Decodable, Equatable, Sendable {
    let protocolVersion: Int
    let updating: Bool
    let version: String?
    let releasesUrl: String?

    var ready: Bool { protocolVersion == SummonAPIClient.protocolVersion }

    var notice: String? {
        let i18n = SummonI18n.active
        if updating { return i18n.t("mobile.error.protocol_updating") }
        if protocolVersion > SummonAPIClient.protocolVersion { return i18n.t("ios.update.protocol_newer") }
        if protocolVersion < SummonAPIClient.protocolVersion { return i18n.t("mobile.error.protocol_waiting_service") }
        return nil
    }
}

struct SummonPendingMessage: Codable, Identifiable, Equatable, Sendable {
    var clientID: String
    var message: SummonMessage
    var status: String
    var error: String?

    var id: String { clientID }
    var roomID: String { message.roomId }
    var content: String { message.content }
    var attachments: [SummonAttachment] { message.attachments }
}

struct SummonHubNode: Codable, Identifiable, Equatable, Sendable {
    var id: String
    var name: String
    var platform: String?
    var hostname: String?
    var online: Bool
    var isLocal: Bool?
    var lastSeenAt: String?
}

struct SummonHubUser: Codable, Equatable, Sendable {
    var id: String
    var username: String
    var displayName: String?
    var role: String?
}

struct SummonHubAuthResponse: Codable, Sendable {
    var user: SummonHubUser
    var token: String?
    var mode: String?
    var localNodeId: String?
}

struct SummonHubNodesResponse: Codable, Sendable {
    var nodes: [SummonHubNode]
}

struct SummonConnectionSettings: Codable, Equatable, Sendable {
    var baseURL: String = ""
    var userName: String = "本地账户"
    var hubUsername: String? = nil
    var activeNodeID: String? = nil
    // The keychain and offline data keep their local identifier when the Hub moves.
    var localStorageID: String? = nil
    var storageKey: String { localStorageID ?? baseURL }
    var languageAccountScope: String {
        let base = baseURL.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !base.isEmpty else { return "" }
        let key = storageKey.trimmingCharacters(in: .whitespacesAndNewlines)
        let account = (hubUsername ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return "\(key.utf8.count):\(key)|\(account.utf8.count):\(account)"
    }
}

enum SummonJSONValue: Codable, Equatable, Sendable {
    case string(String), number(Double), bool(Bool), object([String: SummonJSONValue]), array([SummonJSONValue]), null

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let value = try? c.decode(String.self) { self = .string(value) }
        else if let value = try? c.decode(Bool.self) { self = .bool(value) }
        else if let value = try? c.decode(Double.self) { self = .number(value) }
        else if let value = try? c.decode([String: SummonJSONValue].self) { self = .object(value) }
        else { self = .array(try c.decode([SummonJSONValue].self)) }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .string(let value): try c.encode(value)
        case .number(let value): try c.encode(value)
        case .bool(let value): try c.encode(value)
        case .object(let value): try c.encode(value)
        case .array(let value): try c.encode(value)
        case .null: try c.encodeNil()
        }
    }

    var stringValue: String {
        switch self {
        case .string(let value): return value
        case .number(let value): return String(value)
        case .bool(let value): return String(value)
        case .null: return ""
        case .array(let value): return value.map(\.stringValue).joined(separator: "、")
        case .object(let value):
            for key in ["content", "text", "message", "summary"] {
                if let result = value[key], case .string = result { return result.stringValue }
            }
            guard let data = try? JSONEncoder().encode(self) else { return "" }
            return String(data: data, encoding: .utf8) ?? ""
        }
    }

    subscript(_ key: String) -> SummonJSONValue {
        guard case .object(let value) = self else { return .null }
        return value[key] ?? .null
    }

    var string: String? { if case .string(let value) = self { return value }; return nil }
    var array: [SummonJSONValue]? { if case .array(let value) = self { return value }; return nil }
    var object: [String: SummonJSONValue]? { if case .object(let value) = self { return value }; return nil }
    var bool: Bool? { if case .bool(let value) = self { return value }; return nil }
    var double: Double? {
        guard case .number(let value) = self, value.isFinite else { return nil }
        return value
    }
    var int: Int? {
        guard case .number(let value) = self, value.isFinite,
              value >= Double(Int.min), value < Double(Int.max) else { return nil }
        return Int(value)
    }
    var int64: Int64? {
        guard case .number(let value) = self, value.isFinite,
              value >= Double(Int64.min), value < Double(Int64.max) else { return nil }
        return Int64(value)
    }

    var prettyPrinted: String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        guard let data = try? encoder.encode(self) else { return stringValue }
        return String(data: data, encoding: .utf8) ?? stringValue
    }
}

extension SummonAvatar {
    private static let defaultShapes = ["cercle", "galet", "squircle", "capsule", "triangle", "hexagone", "nuage", "goutte"]
    private static let presets: [String: (String, Int)] = [
        "bot-engineer": ("squircle", 5), "bot-components": ("hexagone", 0), "bot-qa": ("nuage", 6),
        "lumi": ("cercle", 0), "bot-lumi": ("cercle", 0), "bot-entry": ("cercle", 0),
        "bot-chatroom": ("capsule", 1), "bot-manager": ("hexagone", 8), "bot-memory": ("galet", 1)
    ]

    static func defaultAvatar(for id: String) -> SummonAvatar {
        if id.isEmpty || id == SummonBot.summonLeadID { return .summon }
        let colors = ["#7D824B", "#648468", "#B2634F", "#BC8053", "#A87932", mist,
                      "#867399", "#AF7286", "#4D5C69", "#927057", "#898B80", "#DED1B2"]
        var value: UInt32 = 5381
        for character in id.unicodeScalars { value = (value &* 33) ^ character.value }
        let (shape, index) = presets[id] ?? (
            defaultShapes[Int(value % UInt32(defaultShapes.count))], Int(value % UInt32(colors.count))
        )
        let color = shape == cloud && colors[index].uppercased() == summonBlue ? mist : colors[index]
        return SummonAvatar(shape: shape, color: color, secondary: "#E6DDC8", ink: "#414A3C", paper: "#FFFBF0")
    }

    fileprivate func resolved(for id: String) -> SummonAvatar {
        if storedShape != nil, storedColor != nil, secondary != nil, ink != nil, paper != nil { return self }
        let base = Self.defaultAvatar(for: id)
        var result = SummonAvatar(shape: storedShape ?? base.shape, color: storedColor ?? base.color,
                                  secondary: secondary ?? base.secondary, ink: ink ?? base.ink, paper: paper ?? base.paper)
        if !id.isEmpty, id != SummonBot.summonLeadID,
           result.shape == Self.cloud, result.color.uppercased() == Self.summonBlue {
            if storedShape == nil { result.shape = "cercle" }
            else if storedColor == nil { result.color = Self.mist }
        }
        return result
    }
}

enum SummonDate {
    private final class Cache: @unchecked Sendable {
        private let lock = NSLock()
        private let fractional: ISO8601DateFormatter = {
            let f = ISO8601DateFormatter()
            f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            return f
        }()
        private let plain = ISO8601DateFormatter()
        private var entries: [String: Date?] = [:]

        func parse(_ value: String) -> Date? {
            lock.lock()
            if let cached = entries[value] {
                lock.unlock()
                return cached
            }
            let parsed = fractional.date(from: value) ?? plain.date(from: value)
            if entries.count >= 2048 {
                entries.removeAll(keepingCapacity: true)
            }
            entries[value] = parsed
            lock.unlock()
            return parsed
        }
    }

    private static let cache = Cache()

    static func parse(_ value: String?) -> Date? {
        guard let value, !value.isEmpty else { return nil }
        return cache.parse(value)
    }
}
