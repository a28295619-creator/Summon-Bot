package org.lin0.relay

internal val overviewLiveStatuses = setOf(
    "opening", "running", "submitted", "waiting", "queued", "needs_input", "awaiting_input"
)

private fun cleanSummaryLine(raw: String?, fallback: String = ""): String {
    val trimmed = (raw ?: "").replace('\n', ' ').replace(Regex("\\s+"), " ").trim()
    if (trimmed.isEmpty()) return fallback
    if ((trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
        val parsed = runCatching { SummonJson.parse(trimmed) }.getOrNull()
        if (parsed != null) {
            for (k in listOf("summary", "title", "message", "text", "result")) {
                val extracted = parsed[k].string?.replace('\n', ' ')?.trim()
                if (!extracted.isNullOrEmpty()) {
                    return if (extracted.length > 100) extracted.take(98) + "…" else extracted
                }
            }
            return fallback.ifEmpty { tr("mobile.panel.structured_output_fallback") }
        }
    }
    return if (trimmed.length > 100) trimmed.take(98) + "…" else trimmed
}

internal fun executionReadableSummary(item: SummonJson): String {
    val status = item["status"].stringValue
    if (status == "needs_input" || status == "awaiting_input") {
        item.pendingApprovalText()?.let { return it }
        return cleanSummaryLine(
            item["waiting_summary"].string ?: item["live_progress"].string ?: item["work_summary"].string,
            tr("mobile.panel.awaiting_confirm_or_input"),
        )
    }
    if (status in overviewLiveStatuses) {
        item["ui_hint"].packProgress()?.let { return it }
        return cleanSummaryLine(
            item["live_progress"].string ?: item["work_summary"].string ?: item["waiting_summary"].string,
            tr("mobile.panel.running_task_ellipsis"),
        )
    }
    if (status == "failed") {
        val err = item["last_error"]["message"].string
        if (!err.isNullOrBlank()) return cleanSummaryLine(item["work_summary"].string ?: err)
    }
    val fallback = (if (item["kind"].string == "conversation") tr("mobile.work.internal_chat") else item["engine"].string ?: tr("mobile.work.session_fallback")) +
        " · " + summonStatus(status)
    return cleanSummaryLine(
        item["work_summary"].string ?: item["last_output_summary"].string ?: item["live_progress"].string,
        fallback,
    )
}

internal fun memorySummaryText(item: SummonJson): String {
    item.string?.let { return cleanSummaryLine(it) }
    for (k in listOf("summary", "content", "text", "title", "note", "fact")) {
        val text = item[k].string?.trim()
        if (!text.isNullOrEmpty()) return cleanSummaryLine(text)
    }
    return tr("mobile.panel.memory_item_fallback")
}

internal fun memoryScopeLabel(item: SummonJson, rooms: List<SummonRoom>): String {
    val scopes = item["applies_to"].array.orEmpty()
    if (scopes.isEmpty()) return tr("mobile.panel.scope_default")
    return scopes.joinToString(" · ") { scope ->
        when (scope["kind"].stringValue) {
            "bot" -> tr("mobile.panel.scope_all_groups")
            "room" -> {
                val rid = scope["id"].stringValue
                val name = rooms.firstOrNull { it.id == rid }?.name ?: rid.take(8)
                tr("mobile.panel.scope_room_only", "name" to name)
            }
            else -> scope["kind"].stringValue
        }
    }
}
