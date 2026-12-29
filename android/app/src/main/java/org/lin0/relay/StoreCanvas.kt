package org.lin0.relay

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.lin0.relay.SummonStore.Companion.newID
import org.lin0.relay.SummonStore.Companion.roomPath

data class SummonCanvasDraftSnapshot(
    val text: String,
    val attachments: List<SummonAttachment>,
    val mentions: List<String>,
    val references: List<SummonReference>,
    val replyId: String?,
    val taskId: String?,
    val taskTitle: String?,
) {
    fun toJson(): SummonJson = SummonJson.obj(
        "text" to SummonJson.Str(text),
        "attachments" to SummonJson.Arr(attachments.map(SummonAttachment::toJson)),
        "mentions" to mentions.toJsonStrings(),
        "references" to SummonJson.Arr(references.map(SummonReference::toJson)),
        "replyId" to replyId.strOrNull(),
        "taskId" to taskId.strOrNull(),
        "taskTitle" to taskTitle.strOrNull(),
    )

    companion object {
        fun parse(json: SummonJson): SummonCanvasDraftSnapshot = SummonCanvasDraftSnapshot(
            text = json["text"].string.orEmpty(),
            attachments = json["attachments"].array.orEmpty().map(SummonAttachment::parse),
            mentions = json["mentions"].array.orEmpty().mapNotNull { it.string },
            references = json["references"].array.orEmpty().mapNotNull(SummonReference::parse),
            replyId = json["replyId"].string,
            taskId = json["taskId"].string,
            taskTitle = json["taskTitle"].string,
        )
    }
}

data class SummonCanvasDesignMode(
    val file: String,
    val leadId: String?,
    val viewportHint: String? = null,
    val savedDraft: SummonCanvasDraftSnapshot,
) {
    fun toJson(): SummonJson = SummonJson.obj(
        "file" to SummonJson.Str(file),
        "leadId" to leadId.strOrNull(),
        "viewportHint" to viewportHint.strOrNull(),
        "savedDraft" to savedDraft.toJson(),
    )

    companion object {
        fun parse(json: SummonJson): SummonCanvasDesignMode? {
            if (json.obj == null) return null
            return SummonCanvasDesignMode(
                file = json["file"].string?.ifBlank { "index.html" } ?: "index.html",
                leadId = json["leadId"].string,
                viewportHint = json["viewportHint"].string,
                savedDraft = SummonCanvasDraftSnapshot.parse(json["savedDraft"]),
            )
        }
    }
}

data class SummonCanvasPrefill(
    val targetBotId: String,
    val targetName: String,
    val directed: Boolean,
    val compact: Boolean,
    val savedDraft: SummonCanvasDraftSnapshot,
) {
    fun toJson(): SummonJson = SummonJson.obj(
        "targetBotId" to SummonJson.Str(targetBotId),
        "targetName" to SummonJson.Str(targetName),
        "directed" to SummonJson.Bool(directed),
        "compact" to SummonJson.Bool(compact),
        "savedDraft" to savedDraft.toJson(),
    )

    companion object {
        fun parse(json: SummonJson): SummonCanvasPrefill? {
            val targetId = json["targetBotId"].string?.takeIf { it.isNotBlank() } ?: return null
            return SummonCanvasPrefill(
                targetBotId = targetId,
                targetName = json["targetName"].string.orEmpty(),
                directed = json["directed"].bool != false,
                compact = json["compact"].bool == true,
                savedDraft = SummonCanvasDraftSnapshot.parse(json["savedDraft"]),
            )
        }
    }
}

data class SummonCanvasReadFileResult(
    val id: String?,
    val path: String?,
    val kind: String?,
    val mimeType: String,
    val size: Int,
    val revision: Long?,
    val bytes: ByteArray,
)

internal val CANVAS_SAFE_DATA_NAME_RE = Regex("^[A-Za-z0-9._-]{1,120}$")
internal const val CANVAS_MAX_READ_BYTES = 32 * 1024 * 1024

fun SummonStore.roomWorkspaceId(room: SummonRoom): String =
    room.roomWorkspace?.id?.takeIf { it.isNotBlank() } ?: "ws-room-${room.id}"

fun SummonStore.resolveCanvasDesignLeadId(room: SummonRoom): String? {
    val members = room.members.filter { it != "user" }
    val leadId = room.leadBotId
    if (!leadId.isNullOrBlank() && leadId in members) return leadId
    val memberBots = members.mapNotNull(::bot)
    val lead = memberBots.firstOrNull { it.roleId == "group-lead" }
        ?: memberBots.firstOrNull { it.roleId == "eggbot" }
    if (lead != null) return lead.id
    if (members.size == 1) return members.first()
    return null
}

fun SummonStore.resolveAllowedWorkspace(room: SummonRoom, handle: String?): String {
    val roomWsId = roomWorkspaceId(room)
    val trimmed = handle?.trim().orEmpty()
    if (trimmed.isEmpty() || trimmed == "room" || trimmed == roomWsId) return roomWsId
    val attached = room.attachedWorkspaces.firstOrNull { it.id == trimmed || it.name == trimmed }
    if (attached != null) return attached.id
    throw SummonApiException(tr("mobile.canvas.rpc_ws_foreign", "id" to trimmed), 403)
}

fun SummonStore.captureNormalDraftForCanvas(roomId: String): SummonCanvasDraftSnapshot {
    canvasDesignModes[roomId]?.let { return it.savedDraft }
    canvasPrefills[roomId]?.let { return it.savedDraft }
    return SummonCanvasDraftSnapshot(
        text = draft(roomId),
        attachments = draftAttachments[roomId].orEmpty(),
        mentions = draftMentions[roomId].orEmpty(),
        references = draftReferences[roomId].orEmpty(),
        replyId = draftReplies[roomId],
        taskId = draftTaskIds[roomId],
        taskTitle = draftTaskTitles[roomId],
    )
}

private fun SummonStore.applyCanvasDraftSnapshot(snapshot: SummonCanvasDraftSnapshot, roomId: String) {
    setDraft(snapshot.text, roomId)
    setDraftAttachments(snapshot.attachments, roomId)
    setDraftMentions(snapshot.mentions, roomId)
    setDraftReferences(snapshot.references, roomId)
    setDraftReply(snapshot.replyId, roomId)
    setDraftTask(snapshot.taskId, snapshot.taskTitle, roomId)
}

private fun SummonStore.clearTransientCanvasDraft(roomId: String) {
    drafts = drafts + (roomId to "")
    draftAttachments = draftAttachments - roomId
    draftMentions = draftMentions - roomId
    draftReplies = draftReplies - roomId
    draftReferences = draftReferences - roomId
    draftTaskIds = draftTaskIds - roomId
    draftTaskTitles = draftTaskTitles - roomId
}

fun SummonStore.startCanvasDesignMode(roomId: String, file: String, viewportHint: String? = null): Boolean {
    val room = room(roomId) ?: return false
    if (room.isArchived || room.isHub) return false
    val leadId = resolveCanvasDesignLeadId(room)
    if (leadId == null) {
        errorMessage = tr("mobile.canvas.err_no_lead_for_design")
        return false
    }
    val targetFile = file.ifBlank { "index.html" }
    val existing = canvasDesignModes[roomId]
    if (existing != null) {
        canvasDesignModes = canvasDesignModes + (roomId to existing.copy(file = targetFile, leadId = leadId, viewportHint = viewportHint))
    } else {
        val saved = captureNormalDraftForCanvas(roomId)
        canvasPrefills = canvasPrefills - roomId
        clearTransientCanvasDraft(roomId)
        canvasDesignModes = canvasDesignModes + (roomId to SummonCanvasDesignMode(targetFile, leadId, viewportHint, saved))
    }
    persistNow()
    return true
}

fun SummonStore.restoreCanvasDesignDraft(roomId: String) {
    val mode = canvasDesignModes[roomId] ?: return
    canvasDesignModes = canvasDesignModes - roomId
    applyCanvasDraftSnapshot(mode.savedDraft, roomId)
    persistNow()
}

fun SummonStore.startCanvasPrefill(roomId: String, targetBotId: String, targetName: String, text: String, compact: Boolean) {
    val saved = captureNormalDraftForCanvas(roomId)
    canvasDesignModes = canvasDesignModes - roomId
    clearTransientCanvasDraft(roomId)
    canvasPrefills = canvasPrefills + (roomId to SummonCanvasPrefill(targetBotId, targetName, true, compact, saved))
    setDraft(text, roomId)
    persistNow()
}

fun SummonStore.restoreCanvasPrefillDraft(roomId: String) {
    val prefill = canvasPrefills[roomId] ?: return
    canvasPrefills = canvasPrefills - roomId
    applyCanvasDraftSnapshot(prefill.savedDraft, roomId)
    persistNow()
}

suspend fun SummonStore.listWorkspaceDirectory(
    workspaceId: String,
    directory: String = ".",
    cursor: String? = null,
    all: Boolean = false,
): SummonJson {
    val cleanDir = directory.trim('/').ifEmpty { "." }
    if (!all) {
        val qs = "?directory=${SummonApiClient.component(cleanDir)}" +
            (cursor?.takeIf { it.isNotEmpty() }?.let { "&cursor=${SummonApiClient.component(it)}" } ?: "")
        return request("/api/workspaces/${SummonApiClient.component(workspaceId)}$qs")
    }
    val collected = mutableListOf<SummonJson>()
    var nextCursor: String? = null
    val visited = mutableSetOf<String>()
    for (pageIdx in 0 until 200) {
        val qs = "?directory=${SummonApiClient.component(cleanDir)}" +
            (nextCursor?.takeIf { it.isNotEmpty() }?.let { "&cursor=${SummonApiClient.component(it)}" } ?: "")
        val page = request("/api/workspaces/${SummonApiClient.component(workspaceId)}$qs")
        val batch = page["items"].array ?: page["entries"].array.orEmpty()
        collected += batch
        val cur = page["next_cursor"].string
        if (cur.isNullOrEmpty() || batch.isEmpty() || !visited.add(cur)) {
            nextCursor = cur
            break
        }
        nextCursor = cur
    }
    return SummonJson.obj(
        "directory" to SummonJson.Str(cleanDir),
        "items" to SummonJson.Arr(collected),
        "next_cursor" to nextCursor.strOrNull(),
    )
}

suspend fun SummonStore.readWorkspaceRaw(workspaceId: String, relPath: String, preview: Boolean = false): SummonRawResponse {
    val connection = connectionGeneration
    val node = nodeGeneration
    val api = apiClient()
    val endpoint = "/api/workspaces/${SummonApiClient.component(workspaceId)}/file?path=${SummonApiClient.component(relPath)}" +
        if (preview) "&preview=1" else ""
    try {
        val result = withContext(Dispatchers.IO) { api.rawBytes(endpoint) }
        if (connection != connectionGeneration || node != nodeGeneration) throw CancellationException()
        return result
    } catch (error: SummonApiException) {
        if (connection == connectionGeneration && node == nodeGeneration && error.interruptsProtocol) handle(error)
        throw error
    }
}

suspend fun SummonStore.writeWorkspaceFile(
    workspaceId: String,
    relPath: String,
    content: String,
    revision: Long? = null,
    createOnly: Boolean = false,
): SummonJson {
    val body = SummonJson.Obj(buildMap {
        put("space", SummonJson.obj("kind" to SummonJson.Str("workspace"), "id" to SummonJson.Str(workspaceId)))
        put("path", SummonJson.Str(relPath))
        put("content_or_source", SummonJson.Str(content))
        if (createOnly) put("revision", SummonJson.Null)
        else if (revision != null) put("revision", SummonJson.Num(revision.toDouble()))
    })
    return request("/api/files", "POST", body, newID())
}

suspend fun SummonStore.loadRoomFilesForCanvas(roomId: String): List<SummonJson> =
    list("/api/files?room=${SummonApiClient.component(roomId)}")

suspend fun SummonStore.readRoomFileOrAttachmentForCanvas(
    room: SummonRoom,
    params: SummonJson,
    knownRoomFiles: List<SummonJson>,
): SummonCanvasReadFileResult {
    val ws = params["ws"].string.orEmpty()
    val kind = params["kind"].string ?: when (ws) {
        "file" -> "file"
        "attachment" -> "attachment"
        else -> null
    }
    val id = (params["id"].string ?: params["path"].string).orEmpty().trim()
    if (id.isEmpty()) throw SummonApiException(tr("mobile.canvas.rpc_missing_file_id"), 400)
    val roomMessages = messagesForRoom(room.id)
    var matchedAtt: SummonAttachment? = null
    for (msg in roomMessages.asReversed()) {
        val found = msg.attachments.firstOrNull { it.id == id }
        if (found != null) {
            matchedAtt = found
            break
        }
    }
    val isBackedByRoomFile = kind == "file" || matchedAtt?.url?.startsWith("/api/files/") == true
    val api = apiClient()
    if (isBackedByRoomFile) {
        val inKnown = knownRoomFiles.any { it["id"].string == id }
        val inMessages = matchedAtt != null || roomMessages.any { m ->
            m.references.any { it.kind == "file" && it.id == id }
        }
        if (!inKnown && !inMessages) {
            val latest = loadRoomFilesForCanvas(room.id)
            if (latest.none { it["id"].string == id }) {
                throw SummonApiException(tr("mobile.canvas.rpc_file_foreign"), 403)
            }
        }
        val revVal = params["revision"].int ?: matchedAtt?.revision
        val revQuery = revVal?.let { "&revision=$it" }.orEmpty()
        val raw = withContext(Dispatchers.IO) {
            api.rawBytes("/api/files/${SummonApiClient.component(id)}/download?preview=1$revQuery")
        }
        if (raw.bytes.size > CANVAS_MAX_READ_BYTES) throw SummonApiException(tr("mobile.canvas.rpc_file_too_large"), 413)
        val mime = inferCanvasMimeType(raw.contentType, matchedAtt?.name.orEmpty(), matchedAtt?.mimeType.orEmpty())
        return SummonCanvasReadFileResult(id, null, "file", mime, raw.bytes.size, raw.revision, raw.bytes)
    }
    if (kind == "attachment") {
        val att = matchedAtt ?: throw SummonApiException(tr("mobile.canvas.rpc_att_foreign"), 403)
        val isImageAtt = !att.previewUrl.isNullOrBlank() || att.mimeType.lowercase().startsWith("image/")
        val primaryPath = if (isImageAtt) {
            "/api/attachments/${SummonApiClient.component(id)}/preview"
        } else {
            "/api/attachments/${SummonApiClient.component(id)}"
        }
        val raw = withContext(Dispatchers.IO) {
            runCatching { api.rawBytes(primaryPath) }.getOrElse { err ->
                if (isImageAtt) api.rawBytes("/api/attachments/${SummonApiClient.component(id)}")
                else throw err
            }
        }
        if (raw.bytes.size > CANVAS_MAX_READ_BYTES) throw SummonApiException(tr("mobile.canvas.rpc_attachment_too_large"), 413)
        val mime = inferCanvasMimeType(raw.contentType, att.name, att.mimeType)
        return SummonCanvasReadFileResult(id, null, "attachment", mime, raw.bytes.size, raw.revision, raw.bytes)
    }
    throw SummonApiException(tr("mobile.canvas.rpc_unsupported_source"), 400)
}

suspend fun SummonStore.sendCanvasDirectedMessage(
    roomId: String,
    text: String,
    targetBotId: String,
    compact: Boolean,
): String? {
    val clientId = newID()
    val payload = SummonJson.obj(
        "text" to SummonJson.Str(text),
        "mentions" to SummonJson.Arr(listOf(SummonJson.Str(targetBotId))),
        "directed" to SummonJson.Bool(true),
        "compact" to SummonJson.Bool(compact),
        "clientId" to SummonJson.Str(clientId),
    )
    val res = request(roomPath(roomId) + "/messages", "POST", payload, clientId)
    scheduleActiveRoomRefresh(roomId, 120L)
    scheduleRefresh(includeRemote = false)
    return res["message"]["id"].string
}

fun SummonStore.buildCanvasRoomSnapshot(
    room: SummonRoom,
    loadedRoomFiles: List<SummonJson>,
    theme: SummonJson,
): SummonJson {
    val members = room.members.filter { it != "user" }.map { memberId ->
        val b = bot(memberId)
        SummonJson.obj(
            "id" to SummonJson.Str(memberId),
            "name" to SummonJson.Str(b?.name ?: name(memberId)),
            "role_id" to b?.roleId.strOrNull(),
            "duty" to SummonJson.Str(b?.publicDuty.orEmpty()),
        )
    }
    val tasks = tasksForRoom(room.id)
    val workState = workStateForRoom(room.id)
    val workStateJson = workState?.let { ws ->
        SummonJson.obj(
            "stop_epoch" to SummonJson.Num(ws.stopEpoch.toDouble()),
            "tasks" to (ws.tasks?.let { list -> SummonJson.Arr(list.map(SummonRoomTask::toJson)) } ?: SummonJson.Null),
            "live_executions" to SummonJson.Arr(ws.liveExecutions),
            "active_wakeups" to SummonJson.Arr(ws.activeWakeups.map { w ->
                SummonJson.obj(
                    "id" to SummonJson.Str(w.id),
                    "bot_id" to SummonJson.Str(w.botId),
                    "bot_name" to w.botName.strOrNull(),
                    "task_id" to w.taskId.strOrNull(),
                    "note" to w.note.strOrNull(),
                    "interval_ms" to (w.intervalMs?.let { SummonJson.Num(it.toDouble()) } ?: SummonJson.Null),
                    "next_due" to (w.nextDue?.let { SummonJson.Num(it.toDouble()) } ?: SummonJson.Null),
                    "revision" to w.revision.numOrNull(),
                )
            }),
            "open_prompts" to SummonJson.Arr(ws.openPrompts.map { p ->
                SummonJson.obj(
                    "message_id" to SummonJson.Str(p.messageId),
                    "kind" to p.kind.strOrNull(),
                    "title" to p.title.strOrNull(),
                    "preview" to p.preview.strOrNull(),
                    "task_id" to p.taskId.strOrNull(),
                    "sender_id" to p.senderId.strOrNull(),
                    "sender_name" to p.senderName.strOrNull(),
                )
            }),
            "summary" to (ws.summary?.let { s ->
                SummonJson.obj(
                    "visible" to SummonJson.Bool(s.visible),
                    "tone" to SummonJson.Str(s.tone),
                    "live" to SummonJson.Bool(s.live),
                    "title" to SummonJson.Str(s.title),
                    "progress" to s.progress.strOrNull(),
                    "detail" to s.detail.strOrNull(),
                    "started_at" to (s.startedAt?.let { SummonJson.Num(it.toDouble()) } ?: SummonJson.Null),
                    "silent_ms" to (s.silentMs?.let { SummonJson.Num(it.toDouble()) } ?: SummonJson.Null),
                    "rail_pct" to (s.railPct?.let { SummonJson.Num(it) } ?: SummonJson.Null),
                )
            } ?: SummonJson.Null),
        )
    } ?: SummonJson.Null

    val allMsgs = messagesForRoom(room.id)
    val answeredIds = buildSet {
        for (m in messagesForRoom(room.id, includePending = false)) {
            if (m.promptAnswer != null) add(m.id)
            m.promptResponse?.get("prompt_message_id")?.string?.takeIf { it.isNotBlank() }?.let(::add)
        }
    }
    val openPrompts = buildList<SummonJson> {
        for (m in allMsgs.asReversed()) {
            if (!m.isOwn && m.senderId != "system" && !m.isInternalOnly &&
                m.prompt?.get("questions")?.array?.isNotEmpty() == true && m.id !in answeredIds
            ) {
                add(
                    SummonJson.obj(
                        "type" to SummonJson.Str("prompt"),
                        "title" to SummonJson.Str(m.prompt["title"].string ?: tr("mobile.hub.tab_question")),
                        "text" to SummonJson.Str(m.content),
                        "messageId" to SummonJson.Str(m.id),
                        "taskId" to m.taskId.strOrNull(),
                    )
                )
            }
        }
        room.pendingPrompt?.takeIf { it.kind == "reply" }?.let { reply ->
            val sender = reply.senderName ?: name(reply.senderId.orEmpty())
            add(
                SummonJson.obj(
                    "type" to SummonJson.Str("reply"),
                    "title" to SummonJson.Str(reply.title ?: tr("android.canvas.reply", "sender" to sender)),
                    "text" to SummonJson.Str(reply.content ?: reply.preview.orEmpty()),
                    "messageId" to SummonJson.Str(reply.messageId),
                    "taskId" to reply.taskId.strOrNull(),
                )
            )
        }
        tasks.firstOrNull { it.isWaiting && !it.isGateLocked && it.effectiveRuntimeStatus == null && it.isAwaitingUser }?.let { t ->
            add(
                SummonJson.obj(
                    "type" to SummonJson.Str("task_waiting"),
                    "title" to SummonJson.Str(t.title),
                    "text" to SummonJson.Str(t.waitingReason.orEmpty()),
                    "messageId" to SummonJson.Null,
                    "taskId" to SummonJson.Str(t.id),
                )
            )
        }
    }

    val recentMessages = allMsgs
        .filter { !it.isInternalOnly && it.promptResponse == null }
        .takeLast(40)
        .map { m ->
            SummonJson.obj(
                "id" to SummonJson.Str(m.id),
                "sequence" to m.sequence.numOrNull(),
                "senderId" to SummonJson.Str(m.senderId),
                "senderName" to SummonJson.Str(m.senderName ?: name(m)),
                "content" to SummonJson.Str(m.content),
                "createdAt" to m.createdAt.strOrNull(),
                "presentation" to m.presentation.strOrNull(),
                "supersedes" to m.supersedes.strOrNull(),
                "correctionNote" to m.correctionNote.strOrNull(),
                "compact" to SummonJson.Bool(m.compact),
                "attachments" to SummonJson.Arr(m.attachments.map { a ->
                    SummonJson.obj(
                        "id" to SummonJson.Str(a.id),
                        "kind" to SummonJson.Str(if (a.url?.startsWith("/api/files/") == true) "file" else "attachment"),
                        "revision" to a.revision.numOrNull(),
                        "name" to SummonJson.Str(a.name),
                        "mimeType" to SummonJson.Str(a.mimeType),
                        "size" to SummonJson.Num(a.size.toDouble()),
                    )
                }),
            )
        }

    val roomWsId = roomWorkspaceId(room)
    val workspaces = buildList {
        add(
            SummonJson.obj(
                "id" to SummonJson.Str(roomWsId),
                "role" to SummonJson.Str("room"),
                "name" to SummonJson.Str(room.roomWorkspace?.name ?: tr("mobile.canvas.default_workspace_name")),
            )
        )
        for (ws in room.attachedWorkspaces) {
            add(
                SummonJson.obj(
                    "id" to SummonJson.Str(ws.id),
                    "role" to SummonJson.Str("attached"),
                    "name" to SummonJson.Str(ws.name.ifBlank { ws.id }),
                )
            )
        }
    }

    val pendingInputCount = executionsForRoom(room.id)
        .filter { it["status"].stringValue in setOf("needs_input", "awaiting_input") }
        .sumOf { exec -> (exec["pending_requests"].array?.size ?: 0).coerceAtLeast(1) }

    return SummonJson.obj(
        "room" to SummonJson.obj(
            "id" to SummonJson.Str(room.id),
            "name" to SummonJson.Str(room.name),
            "room_workspace" to (room.roomWorkspace?.toJson() ?: SummonJson.obj("id" to SummonJson.Str(roomWsId))),
            "attached_workspaces" to SummonJson.Arr(room.attachedWorkspaces.map(SummonWorkspaceRef::toJson)),
            "pins" to SummonJson.Arr(room.pins.map(SummonReference::toJson)),
        ),
        "members" to SummonJson.Arr(members),
        "tasks" to SummonJson.Arr(tasks.map(SummonRoomTask::toJson)),
        "workState" to workStateJson,
        "openPrompts" to SummonJson.Arr(openPrompts),
        "pendingRequests" to SummonJson.Num(pendingInputCount.toDouble()),
        "recentMessages" to SummonJson.Arr(recentMessages),
        "files" to SummonJson.Arr(loadedRoomFiles),
        "workspaces" to SummonJson.Arr(workspaces),
        "theme" to theme,
    )
}

internal fun inferCanvasMimeType(header: String?, nameOrPath: String, explicit: String = ""): String {
    val cleanHeader = header.orEmpty().trim()
    val baseHeader = cleanHeader.substringBefore(';').trim().lowercase()
    if (cleanHeader.isNotEmpty() && baseHeader.isNotEmpty() && baseHeader != "application/octet-stream") {
        return cleanHeader
    }
    val cleanExplicit = explicit.trim()
    if (cleanExplicit.isNotEmpty()) return cleanExplicit
    val ext = nameOrPath.substringAfterLast('.', "").lowercase()
    return when (ext) {
        "svg" -> "image/svg+xml"
        "pdf" -> "application/pdf"
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "webp" -> "image/webp"
        "gif" -> "image/gif"
        "avif" -> "image/avif"
        "bmp" -> "image/bmp"
        "csv" -> "text/csv; charset=utf-8"
        "md" -> "text/markdown; charset=utf-8"
        "txt" -> "text/plain; charset=utf-8"
        "json" -> "application/json; charset=utf-8"
        "html", "htm" -> "text/html; charset=utf-8"
        "mp4" -> "video/mp4"
        "webm" -> "video/webm"
        "mov" -> "video/quicktime"
        "mp3" -> "audio/mpeg"
        "wav" -> "audio/wav"
        "ogg" -> "audio/ogg"
        "m4a" -> "audio/mp4"
        else -> cleanHeader.ifEmpty { "application/octet-stream" }
    }
}
