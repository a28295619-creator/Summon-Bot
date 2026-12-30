package org.lin0.relay

internal const val SUMMON_LEAD_ID = "bot-lead-room-default-bot-maintenance"

data class SummonAvatar(
    val shape: String,
    val color: String,
    val secondary: String? = null,
    val ink: String? = null,
    val paper: String? = null,
) {
    constructor() : this("nuage", "#68BBEB", secondary = "#E1E5E9", ink = "#414955", paper = "#F7F8FA")

    fun toJson(): SummonJson = SummonJson.Obj(buildMap {
        put("shape", SummonJson.Str(shape))
        put("color", SummonJson.Str(color))
        secondary?.let { put("secondary", SummonJson.Str(it)) }
        ink?.let { put("ink", SummonJson.Str(it)) }
        paper?.let { put("paper", SummonJson.Str(it)) }
    })

    companion object {
        private const val MIST = "#597C91"
        val summon = SummonAvatar()
        val creationPreview = SummonAvatar("nuage", MIST, secondary = "#E6DDC8", ink = "#414A3C", paper = "#FFFBF0")
        val colorFields = setOf("color", "secondary", "ink", "paper")
        val allFields = colorFields + "shape"
        val shapes get() = PaperLibrary.ids.zip(PaperLibrary.names)

        fun parse(json: SummonJson, id: String = ""): SummonAvatar {
            val shape = json["shape"].string
            val color = json["color"].string
            val secondary = json["secondary"].string
            val ink = json["ink"].string
            val paper = json["paper"].string
            if (shape != null && color != null && secondary != null && ink != null && paper != null) {
                return SummonAvatar(shape, color, secondary, ink, paper)
            }
            val base = defaultFor(id)
            val result = SummonAvatar(shape ?: base.shape, color ?: base.color,
                secondary ?: base.secondary, ink ?: base.ink, paper ?: base.paper)
            if (id.isNotEmpty() && id != SUMMON_LEAD_ID && result.shape == summon.shape && result.color.equals(summon.color, true)) {
                if (shape == null) return result.copy(shape = "cercle")
                if (color == null) return result.copy(color = MIST)
            }
            return result
        }

        fun defaultFor(id: String): SummonAvatar {
            if (id.isEmpty() || id == SUMMON_LEAD_ID) return summon
            var value = 5381L
            for (character in id.codePoints().toArray()) value = ((value * 33) xor character.toLong()) and 0xFFFFFFFFL
            val colors = PaperLibrary.defaultColors
            val ids = PaperLibrary.ids
            val (shape, index) = when (id) {
                "bot-engineer" -> "squircle" to 5
                "bot-components" -> "hexagone" to 0
                "bot-qa" -> "nuage" to 6
                "lumi", "bot-lumi", "bot-entry" -> "cercle" to 0
                "bot-chatroom" -> "capsule" to 1
                "bot-manager" -> "hexagone" to 8
                "bot-memory" -> "galet" to 1
                else -> ids[(value % ids.size).toInt()] to (value % colors.size).toInt()
            }
            val color = if (shape == summon.shape && colors[index].equals(summon.color, true)) MIST else colors[index]
            return SummonAvatar(shape = shape, color = color, secondary = "#E6DDC8", ink = "#414A3C", paper = "#FFFBF0")
        }
    }
}

data class SummonReference(
    val kind: String,
    val id: String,
    val workspaceId: String? = null,
    val filePath: String? = null,
) {
    val path: String?
        get() {
            if (kind == "workspace_file" && !workspaceId.isNullOrBlank() && !filePath.isNullOrBlank()) {
                return "/api/workspaces/${SummonApiClient.component(workspaceId)}/file?path=${SummonApiClient.component(filePath)}"
            }
            val part = SummonApiClient.component(id)
            return when (kind) {
                "session", "conversation" -> "/api/executions/$kind/$part"
                "file" -> "/api/files/$part"
                "room" -> "/api/rooms/$part"
                "bot" -> "/api/bots/$part"
                "call" -> "/api/calls/$part"
                "workspace" -> "/api/workspaces/$part"
                else -> null
            }
        }

    fun toJson(): SummonJson = if (kind == "workspace_file" && !workspaceId.isNullOrBlank() && !filePath.isNullOrBlank()) {
        SummonJson.obj("kind" to SummonJson.Str(kind), "workspace_id" to SummonJson.Str(workspaceId), "path" to SummonJson.Str(filePath))
    } else {
        SummonJson.obj("kind" to SummonJson.Str(kind), "id" to SummonJson.Str(id))
    }

    companion object {
        fun parse(json: SummonJson): SummonReference? {
            val kind = json["kind"].string ?: return null
            if (kind == "workspace_file") {
                val wsId = json["workspace_id"].string?.takeIf { it.isNotEmpty() } ?: return null
                val relPath = json["path"].string?.takeIf { it.isNotEmpty() } ?: return null
                return SummonReference(kind = kind, id = "$wsId:$relPath", workspaceId = wsId, filePath = relPath)
            }
            val id = json["id"].string?.takeIf { it.isNotEmpty() } ?: return null
            return SummonReference(kind, id)
        }
    }
}

data class SummonBot(
    val id: String,
    val name: String,
    val instructions: String?,
    val model: SummonJson,
    val revision: Int?,
    val enabled: Boolean?,
    val control: SummonJson,
    val avatar: SummonAvatar?,
    val memoryItems: List<SummonJson> = emptyList(),
    val activity: String? = null,
    val roleId: String? = null,
    val homeRoomId: String? = null,
    val publicDuty: String? = null,
) {
    val isPaused: Boolean get() = enabled == false || control["state"].string == "paused" || activity == "paused"
    val resolvedAvatar: SummonAvatar get() = avatar ?: SummonAvatar.defaultFor(id)

    fun toJson(): SummonJson = SummonJson.obj(
        "id" to SummonJson.Str(id), "name" to SummonJson.Str(name),
        "instructions" to instructions.strOrNull(), "model" to model,
        "revision" to revision.numOrNull(), "enabled" to (enabled?.let(SummonJson::Bool) ?: SummonJson.Null),
        "control" to control,
        "avatar" to (avatar?.toJson() ?: SummonJson.Null),
        "memory_items" to SummonJson.Arr(memoryItems),
        "activity" to activity.strOrNull(),
        "role_id" to roleId.strOrNull(),
        "home_room_id" to homeRoomId.strOrNull(),
        "public_duty" to publicDuty.strOrNull(),
    )

    companion object {
        fun parse(json: SummonJson): SummonBot {
            val id = json["id"].string ?: throw SummonApiException.invalidResponse
            return SummonBot(id, json["name"].string ?: id, json["instructions"].string, json["model"], json["revision"].int,
                json["enabled"].bool, json["control"],
                json["avatar"].takeIf { it.obj != null }?.let { SummonAvatar.parse(it, id) },
                json["memory_items"].array.orEmpty(),
                json["activity"].string,
                json["role_id"].string,
                json["home_room_id"].string,
                json["public_duty"].string)
        }
    }
}

data class SummonBootstrap(val protocolVersion: Int, val updating: Boolean, val version: String?, val releasesUrl: String?) {
    val ready: Boolean get() = protocolVersion == SummonApiClient.PROTOCOL_VERSION
    val notice: String?
        get() = when {
            updating -> tr("mobile.error.protocol_updating")
            protocolVersion > SummonApiClient.PROTOCOL_VERSION -> tr("android.update.protocol_newer")
            protocolVersion < SummonApiClient.PROTOCOL_VERSION -> tr("mobile.error.protocol_waiting_service")
            else -> null
        }

    companion object {
        fun parse(json: SummonJson): SummonBootstrap = SummonBootstrap(
            json["protocolVersion"].int ?: throw SummonApiException.invalidResponse,
            json["updating"].bool ?: throw SummonApiException.invalidResponse,
            json["version"].string, json["releasesUrl"].string,
        )
    }
}

internal fun String?.strOrNull(): SummonJson = this?.let(SummonJson::Str) ?: SummonJson.Null
internal fun Int?.numOrNull(): SummonJson = this?.let { SummonJson.Num(it.toDouble()) } ?: SummonJson.Null
internal fun List<String>.toJsonStrings(): SummonJson = SummonJson.Arr(map(SummonJson::Str))

data class SummonHubNode(
    val id: String,
    val name: String,
    val platform: String? = null,
    val hostname: String? = null,
    val online: Boolean = false,
    val isLocal: Boolean = false,
) {
    companion object {
        fun parse(json: SummonJson): SummonHubNode = SummonHubNode(
            id = json["id"].string.orEmpty(),
            name = json["name"].string?.ifBlank { "PC" } ?: "PC",
            platform = json["platform"].string,
            hostname = json["hostname"].string,
            online = json["online"].bool == true,
            isLocal = json["isLocal"].bool == true,
        )
    }
}

data class SummonHubAuthResult(
    val username: String,
    val displayName: String,
    val token: String?,
    val mode: String?,
    val localNodeId: String?,
)

data class SummonUserProfile(
    val displayName: String? = null,
    val avatarPath: String? = null,
    val avatarVersion: Int? = null,
) {
    val trimmedDisplayName: String?
        get() = displayName?.trim()?.takeIf { it.isNotEmpty() }

    val normalizedAvatarPath: String?
        get() = avatarPath?.trim()?.takeIf { it.isNotEmpty() }

    companion object {
        fun parse(json: SummonJson): SummonUserProfile? {
            if (json.obj == null) return null
            return SummonUserProfile(
                displayName = json["displayName"].string,
                avatarPath = json["avatarPath"].string,
                avatarVersion = json["avatarVersion"].int,
            )
        }
    }
}

data class SummonConnectionSettings(
    val baseURL: String = "",
    val userName: String = "",
    val hubUsername: String? = null,
    val activeNodeID: String? = null,
    // Keystore and offline data keep their local identifier when the Hub moves.
    val localStorageID: String? = null,
) {
    val storageKey: String get() = localStorageID ?: baseURL

    fun toJson(): SummonJson = SummonJson.obj(
        "baseURL" to SummonJson.Str(baseURL),
        "userName" to SummonJson.Str(userName),
        "hubUsername" to (hubUsername?.let { SummonJson.Str(it) } ?: SummonJson.Null),
        "activeNodeID" to (activeNodeID?.let { SummonJson.Str(it) } ?: SummonJson.Null),
        "localStorageID" to (localStorageID?.let { SummonJson.Str(it) } ?: SummonJson.Null),
    )

    companion object {
        fun parse(json: SummonJson): SummonConnectionSettings = SummonConnectionSettings(
            baseURL = json["baseURL"].string ?: "",
            userName = json["userName"].string.orEmpty(),
            hubUsername = json["hubUsername"].string,
            activeNodeID = json["activeNodeID"].string,
            localStorageID = json["localStorageID"].string,
        )
    }
}
