package org.lin0.relay

data class SummonOpenPrompt(
    val messageId: String,
    val kind: String? = null,
    val title: String? = null,
    val preview: String? = null,
    val taskId: String? = null,
    val senderId: String? = null,
    val senderName: String? = null,
    val uiHint: SummonJson? = null,
) {
    val reinviteName: String?
        get() {
            val hint = uiHint ?: return null
            if (kind != "confirm" || hint["kind"].string != "reinvite") return null
            return hint["name"].string?.takeIf(String::isNotBlank)
        }

    companion object {
        fun parse(json: SummonJson): SummonOpenPrompt? {
            val messageId = json["message_id"].string ?: return null
            return SummonOpenPrompt(
                messageId = messageId,
                kind = json["kind"].string,
                title = json["title"].string,
                preview = json["preview"].string,
                taskId = json["task_id"].string,
                senderId = json["sender_id"].string,
                senderName = json["sender_name"].string,
                uiHint = json["ui_hint"].takeIf { it.obj != null },
            )
        }
    }
}

data class SummonRoomWorkWakeup(
    val id: String,
    val botId: String,
    val botName: String? = null,
    val taskId: String? = null,
    val note: String? = null,
    val intervalMs: Long? = null,
    val nextDue: Long? = null,
    val revision: Int? = null,
) {
    companion object {
        fun parse(json: SummonJson): SummonRoomWorkWakeup? {
            val id = json["id"].string ?: return null
            val botId = json["bot_id"].string ?: return null
            return SummonRoomWorkWakeup(
                id = id,
                botId = botId,
                botName = json["bot_name"].string,
                taskId = json["task_id"].string,
                note = json["note"].string,
                intervalMs = json["interval_ms"].long,
                nextDue = json["next_due"].long,
                revision = json["revision"].int,
            )
        }
    }
}

data class SummonRoomWorkSummary(
    val visible: Boolean = false,
    val tone: String = "idle",
    val live: Boolean = false,
    val title: String = "",
    val progress: String? = null,
    val detail: String? = null,
    val startedAt: Long? = null,
    val silentMs: Long? = null,
    val railPct: Double? = null,
    val uiHint: SummonJson? = null,
) {
    val isWarn: Boolean get() = tone == "warn"

    companion object {
        fun parse(json: SummonJson): SummonRoomWorkSummary? {
            if (json.obj == null) return null
            return SummonRoomWorkSummary(
                visible = json["visible"].bool == true,
                tone = json["tone"].string ?: "idle",
                live = json["live"].bool == true,
                title = json["title"].string.orEmpty(),
                progress = json["progress"].string,
                detail = json["detail"].string,
                startedAt = json["started_at"].long,
                silentMs = json["silent_ms"].long,
                railPct = json["rail_pct"].double,
                uiHint = json["ui_hint"].takeIf { it.obj != null },
            )
        }
    }
}

data class SummonRoomWorkState(
    val stopEpoch: Int = 0,
    val tasks: List<SummonRoomTask>? = null,
    val liveExecutions: List<SummonJson> = emptyList(),
    val activeWakeups: List<SummonRoomWorkWakeup> = emptyList(),
    val openPrompts: List<SummonOpenPrompt> = emptyList(),
    val summary: SummonRoomWorkSummary? = null,
) {
    companion object {
        fun parse(json: SummonJson): SummonRoomWorkState? {
            if (json.obj == null) return null
            return SummonRoomWorkState(
                stopEpoch = json["stop_epoch"].int ?: 0,
                tasks = json["tasks"].array?.mapNotNull(SummonRoomTask::parse),
                liveExecutions = json["live_executions"].array.orEmpty(),
                activeWakeups = json["active_wakeups"].array.orEmpty().mapNotNull(SummonRoomWorkWakeup::parse),
                openPrompts = json["open_prompts"].array.orEmpty().mapNotNull(SummonOpenPrompt::parse),
                summary = SummonRoomWorkSummary.parse(json["summary"]),
            )
        }
    }
}

data class SummonPendingPrompt(
    val kind: String,
    val messageId: String,
    val sequence: Int? = null,
    val senderId: String? = null,
    val senderName: String? = null,
    val title: String? = null,
    val preview: String? = null,
    val content: String? = null,
    val createdAt: String? = null,
    val taskId: String? = null,
    val prompt: SummonJson? = null,
    val count: Int = 1,
) {
    val isStrongConfirm: Boolean get() = kind in setOf("confirm", "permission", "secret")

    fun toJson(): SummonJson = SummonJson.obj(
        "kind" to SummonJson.Str(kind),
        "message_id" to SummonJson.Str(messageId),
        "sequence" to sequence.numOrNull(),
        "sender_id" to senderId.strOrNull(),
        "sender_name" to senderName.strOrNull(),
        "title" to title.strOrNull(),
        "preview" to preview.strOrNull(),
        "content" to content.strOrNull(),
        "created_at" to createdAt.strOrNull(),
        "task_id" to taskId.strOrNull(),
        "prompt" to (prompt ?: SummonJson.Null),
        "count" to SummonJson.Num(count.toDouble()),
    )

    companion object {
        fun parse(json: SummonJson): SummonPendingPrompt? {
            if (json.obj == null) return null
            val kind = json["kind"].string ?: return null
            val msgId = json["message_id"].string ?: return null
            return SummonPendingPrompt(
                kind = kind,
                messageId = msgId,
                sequence = json["sequence"].int,
                senderId = json["sender_id"].string,
                senderName = json["sender_name"].string,
                title = json["title"].string,
                preview = json["preview"].string,
                content = json["content"].string,
                createdAt = json["created_at"].string,
                taskId = json["task_id"].string,
                prompt = json["prompt"].takeIf { it.obj != null },
                count = json["count"].int ?: 1,
            )
        }
    }
}

data class SummonWorkspaceRef(
    val id: String,
    val name: String,
    val path: String,
    val write: Boolean = true,
    val kind: String = "workspace",
) {
    fun toJson(): SummonJson = SummonJson.obj(
        "kind" to SummonJson.Str(kind),
        "id" to SummonJson.Str(id),
        "name" to SummonJson.Str(name),
        "path" to SummonJson.Str(path),
        "write" to SummonJson.Bool(write),
    )

    companion object {
        fun parse(json: SummonJson): SummonWorkspaceRef? {
            if (json.obj == null) return null
            val id = json["id"].string?.takeIf { it.isNotEmpty() } ?: return null
            val path = json["path"].string.orEmpty()
            val name = json["name"].string?.takeIf { it.isNotBlank() } ?: id
            return SummonWorkspaceRef(
                id = id,
                name = name,
                path = path,
                write = json["write"].bool != false,
                kind = json["kind"].string ?: "workspace",
            )
        }
    }
}

data class SummonRoomAttention(
    val energy: Double = 1.0,
    val lastEvidenceAt: String? = null,
    val keepAliveLocked: Boolean = false,
    val lastReadSeq: Int? = null,
    val unreadThroughSeq: Int? = null,
    val hasUnread: Boolean? = null,
    val unreadCount: Int? = null,
    val promoteSuggested: Boolean = false,
) {
    fun toJson(): SummonJson = SummonJson.obj(
        "energy" to SummonJson.Num(energy),
        "last_evidence_at" to lastEvidenceAt.strOrNull(),
        "keep_alive_locked" to SummonJson.Bool(keepAliveLocked),
        "last_read_seq" to lastReadSeq.numOrNull(),
        "unread_through_seq" to unreadThroughSeq.numOrNull(),
        "has_unread" to (hasUnread?.let { SummonJson.Bool(it) } ?: SummonJson.Null),
        "unread_count" to unreadCount.numOrNull(),
        "promote_suggested" to SummonJson.Bool(promoteSuggested),
    )

    companion object {
        fun parse(json: SummonJson): SummonRoomAttention? {
            if (json.obj == null) return null
            return SummonRoomAttention(
                energy = json["energy"].double ?: 1.0,
                lastEvidenceAt = json["last_evidence_at"].string,
                keepAliveLocked = json["keep_alive_locked"].bool == true,
                lastReadSeq = json["last_read_seq"].int,
                unreadThroughSeq = json["unread_through_seq"].int,
                hasUnread = json["has_unread"].bool,
                unreadCount = json["unread_count"].int,
                promoteSuggested = json["promote_suggested"].bool == true,
            )
        }
    }
}

data class SummonRoom(
    val id: String,
    val name: String,
    val members: List<String>,
    val pins: List<SummonReference>,
    val revision: Int?,
    val lastMessage: SummonMessage?,
    val createdAt: String?,
    val updatedAt: String?,
    val deletable: Boolean = false,
    val archivable: Boolean = false,
    val archivedAt: String? = null,
    val roomLifecycle: String? = null,
    val shelvedAt: String? = null,
    val shelfPolicy: String? = null,
    val attention: SummonRoomAttention? = null,
    val leadBotId: String? = null,
    val roomWorkspace: SummonWorkspaceRef? = null,
    val attachedWorkspaces: List<SummonWorkspaceRef> = emptyList(),
    val initiativePolicy: String? = null,
    val roomPresentation: String? = null,
    val autoTitlePending: Boolean = false,
    val pendingPrompt: SummonPendingPrompt? = null,
    val pendingPrompts: List<SummonPendingPrompt> = emptyList(),
    val mode: String? = null,
    val tasks: List<SummonRoomTask> = emptyList(),
    val workState: SummonRoomWorkState? = null,
    val activities: List<SummonRoomActivity>? = null,
    val inferenceSpeed: SummonRoomSpeed? = null,
) {
    val isHub: Boolean get() = id == SUMMON_HUB_ROOM_ID
    val resolvedRoomLifecycle: String get() = when (roomLifecycle) {
        "hub", "focus", "project" -> roomLifecycle
        else -> if (isHub) "hub" else "project"
    }
    val isFocus: Boolean get() = resolvedRoomLifecycle == "focus"
    val isArchived: Boolean get() = !archivedAt.isNullOrBlank()
    val isShelved: Boolean get() = !shelvedAt.isNullOrBlank() && !isArchived
    val unreadCount: Int get() = (attention?.unreadCount ?: 0).coerceAtLeast(0)
    val hasUnreadMessages: Boolean get() = !isArchived && unreadCount > 0
    val resolvedShelfPolicy: String get() = when {
        isHub -> "pinned"
        shelfPolicy in setOf("auto", "pinned", "quiet_background") -> shelfPolicy!!
        else -> "auto"
    }
    val isPinnedByPolicy: Boolean get() = resolvedShelfPolicy == "pinned" && !isHub
    val isProjectPlaybookRoom: Boolean get() = isGroup && !isHub && !isFocus
    val resolvedInitiativePolicy: String get() = when (initiativePolicy) {
        "important_only", "ambient", "off" -> initiativePolicy
        else -> if (isHub) "ambient" else "important_only"
    }
    val resolvedRoomPresentation: String get() = when (roomPresentation) {
        "work", "companion" -> roomPresentation
        else -> if (isHub) "companion" else "work"
    }
    val isCompanion: Boolean get() = resolvedRoomPresentation == "companion"
    val isGroup: Boolean get() = if (mode != null) mode != "direct" else members.size != 2 || "user" !in members

    fun toJson(): SummonJson = SummonJson.obj(
        "id" to SummonJson.Str(id), "name" to SummonJson.Str(name), "members" to members.toJsonStrings(),
        "mode" to mode.strOrNull(),
        "deletable" to SummonJson.Bool(deletable),
        "archivable" to SummonJson.Bool(archivable),
        "archived_at" to archivedAt.strOrNull(),
        "room_lifecycle" to roomLifecycle.strOrNull(),
        "shelved_at" to shelvedAt.strOrNull(),
        "shelf_policy" to shelfPolicy.strOrNull(),
        "attention" to (attention?.toJson() ?: SummonJson.Null),
        "lead_bot_id" to leadBotId.strOrNull(),
        "room_workspace" to (roomWorkspace?.toJson() ?: SummonJson.Null),
        "attached_workspaces" to SummonJson.Arr(attachedWorkspaces.map(SummonWorkspaceRef::toJson)),
        "initiative_policy" to initiativePolicy.strOrNull(),
        "room_presentation" to roomPresentation.strOrNull(),
        "auto_title_pending" to SummonJson.Bool(autoTitlePending),
        "pending_prompt" to (pendingPrompt?.toJson() ?: SummonJson.Null),
        "pending_prompts" to SummonJson.Arr(pendingPrompts.map(SummonPendingPrompt::toJson)),
        "pins" to SummonJson.Arr(pins.map(SummonReference::toJson)), "revision" to revision.numOrNull(),
        "lastMessage" to (lastMessage?.toJson() ?: SummonJson.Null),
        "tasks" to SummonJson.Arr(tasks.map(SummonRoomTask::toJson)),
        "createdAt" to createdAt.strOrNull(), "updatedAt" to updatedAt.strOrNull(),
    )

    companion object {
        const val SUMMON_HUB_ROOM_ID = "room-default-summon"

        fun parse(json: SummonJson, stored: Boolean = false): SummonRoom = SummonRoom(
            deletable = json["deletable"].bool == true,
            archivable = json["archivable"].bool == true,
            archivedAt = json["archived_at"].string,
            roomLifecycle = json["room_lifecycle"].string,
            shelvedAt = json["shelved_at"].string,
            shelfPolicy = json["shelf_policy"].string,
            attention = SummonRoomAttention.parse(json["attention"]),
            id = json["id"].string ?: throw SummonApiException.invalidResponse,
            name = json["name"].string ?: tr("mobile.usage.dim_rooms"),
            members = json["members"].array.orEmpty().mapNotNull { it.string },
            pins = json["pins"].array.orEmpty().mapNotNull(SummonReference::parse),
            revision = json["revision"].int,
            lastMessage = json["lastMessage"].takeIf { it.obj != null }?.let { SummonMessage.parse(it, stored) },
            createdAt = json["createdAt"].string,
            updatedAt = json["updatedAt"].string,
            leadBotId = json["lead_bot_id"].string,
            roomWorkspace = SummonWorkspaceRef.parse(json["room_workspace"]),
            attachedWorkspaces = json["attached_workspaces"].array.orEmpty().mapNotNull(SummonWorkspaceRef::parse),
            initiativePolicy = json["initiative_policy"].string,
            roomPresentation = json["room_presentation"].string,
            autoTitlePending = json["auto_title_pending"].bool == true,
            pendingPrompt = SummonPendingPrompt.parse(json["pending_prompt"]),
            pendingPrompts = json["pending_prompts"].array.orEmpty().mapNotNull(SummonPendingPrompt::parse),
            mode = json["mode"].string,
            tasks = json["tasks"].array.orEmpty().mapNotNull(SummonRoomTask::parse),
            workState = SummonRoomWorkState.parse(json["work_state"]),
            activities = json["activities"].array?.let { SummonRoomActivity.list(json["activities"]) },
            inferenceSpeed = SummonRoomSpeed.parse(json["inference_speed"]),
        )
    }
}

data class SummonSpeedTarget(
    val scope: String,
    val engineId: String? = null,
    val name: String? = null,
    val settingId: String? = null,
    val revision: Int = 0,
    val supported: Boolean = false,
    val enabled: Boolean = false,
    val speed: String = "standard",
    val label: String = "标准",
    val source: String = "default",
    val inherited: Boolean = false,
    val explicitStandard: Boolean = false,
    val paused: Boolean = false,
    val modelId: String? = null,
    val connectionId: String? = null,
    val connectionName: String? = null,
    val billingMode: String? = null,
    val billingShortLabel: String? = null,
    val requiresExplicitCostAuth: Boolean = false,
    val reason: String? = null,
    val reasonUi: SummonJson? = null,
) {
    val targetKey: String
        get() = if (scope == "room_chat") "chat" else "engine:${engineId.orEmpty()}"

    companion object {
        fun parse(json: SummonJson, defaultScope: String): SummonSpeedTarget? {
            if (json.obj == null) return null
            val scope = json["scope"].string ?: defaultScope
            val engineId = json["engine_id"].string
            if (scope == "room_engine" && engineId.isNullOrBlank()) return null
            return SummonSpeedTarget(
                scope = scope,
                engineId = engineId,
                name = json["name"].string,
                settingId = json["setting_id"].string,
                revision = json["revision"].int ?: 0,
                supported = json["supported"].bool != false,
                enabled = json["enabled"].bool == true,
                speed = json["speed"].string ?: "standard",
                label = json["label"].string ?: "标准",
                source = json["source"].string ?: "default",
                inherited = json["inherited"].bool == true,
                explicitStandard = json["explicit_standard"].bool == true,
                paused = json["paused"].bool == true,
                modelId = json["model_id"].string,
                connectionId = json["connection_id"].string,
                connectionName = json["connection_name"].string,
                billingMode = json["billing_mode"].string,
                billingShortLabel = json["billing_short_label"].string,
                requiresExplicitCostAuth = json["requires_explicit_cost_auth"].bool == true,
                reason = json["reason"].string,
                reasonUi = json["reason_ui"].takeIf { it.obj != null },
            )
        }
    }
}

data class SummonRoomSpeed(
    val active: Boolean = false,
    val hasTargets: Boolean = false,
    val chat: SummonSpeedTarget? = null,
    val engines: List<SummonSpeedTarget> = emptyList(),
    val hasActiveTaskSpeed: Boolean = false,
) {
    companion object {
        fun parse(json: SummonJson): SummonRoomSpeed? {
            if (json.obj == null) return null
            val targetsObj = json["targets"].takeIf { it.obj != null }
            val chat = targetsObj?.let { SummonSpeedTarget.parse(it["chat"], "room_chat") }
            val engines = targetsObj?.get("engines")?.array.orEmpty()
                .mapNotNull { SummonSpeedTarget.parse(it, "room_engine") }
            val hasTaskSpeed = json["items"].array.orEmpty().any { item ->
                item["scope_kind"].string == "task_engine" &&
                    (item["eligibility"].string ?: "eligible") == "eligible"
            }
            return SummonRoomSpeed(
                active = json["active"].bool == true,
                hasTargets = targetsObj != null,
                chat = chat,
                engines = engines,
                hasActiveTaskSpeed = hasTaskSpeed,
            )
        }
    }
}

data class SummonOptimisticWork(
    val botId: String,
    val sentMessageId: String,
    val startedAtMs: Long,
)

data class SummonRoomActivity(
    val botId: String,
    val phase: String? = null,
    val text: String,
    val detail: String? = null,
    val engine: String? = null,
    val workSummary: String? = null,
    val executionRef: SummonReference? = null,
    val speedScope: SummonJson? = null,
    val speedState: SummonJson? = null,
    val startedAt: String? = null,
    val updatedAt: String? = null,
    val uiHint: SummonJson? = null,
) {
    val isWorking: Boolean get() = phase != "waiting_input" && phase != "planned"

    companion object {
        fun list(json: SummonJson): List<SummonRoomActivity> = json.array.orEmpty().mapNotNull {
            val id = it["bot_id"].string ?: return@mapNotNull null
            val text = it["text"].string?.takeIf { value -> value.isNotBlank() } ?: return@mapNotNull null
            SummonRoomActivity(
                botId = id,
                phase = it["phase"].string,
                text = text,
                detail = it["detail"].string,
                engine = it["engine"].string,
                workSummary = it["work_summary"].string,
                uiHint = it["ui_hint"].takeIf { hint -> hint.obj != null },
                executionRef = SummonReference.parse(it["execution_ref"]),
                speedScope = it["speed_scope"].takeUnless { value -> value == SummonJson.Null },
                speedState = it["speed_state"].takeUnless { value -> value == SummonJson.Null },
                startedAt = it["started_at"].string,
                updatedAt = it["updated_at"].string,
            )
        }
    }
}
