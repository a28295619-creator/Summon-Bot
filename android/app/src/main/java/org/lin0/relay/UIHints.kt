package org.lin0.relay

import java.time.Instant
import kotlin.math.ceil
import kotlin.math.roundToInt

// Display projections only. Submission, storage and copy actions retain original text and IDs.
internal class ReinviteLabels(name: String) {
    val body = tr("protect.auth.grant.reinvite_body", "name" to name)
    val title = tr("protect.auth.grant.reinvite_title")
    val question = tr("protect.auth.grant.reinvite_question", "name" to name)
    fun option(id: String) = when (id) {
        "invite" -> tr("protect.auth.grant.reinvite_invite")
        "decline" -> tr("protect.auth.grant.reinvite_decline")
        else -> null
    }
}

internal fun SummonJson.reinviteLabels(): ReinviteLabels? {
    val hint = this["ui_hint"]
    if (hint["kind"].string != "reinvite" || this["kind"].string != "confirm") return null
    val name = hint["name"].string?.takeIf { it.isNotEmpty() } ?: return null
    val q = this["questions"].array?.singleOrNull() ?: return null
    val options = q["options"].array ?: return null
    if (q["id"].string != "reinvite" || options.size != 2 ||
        options.mapNotNull { it["id"].string }.toSet() != setOf("invite", "decline")) return null
    return ReinviteLabels(name)
}

internal fun SummonJson.approvalText(): String? {
    if (this["kind"].string != "approval") return null
    val hint = this["ui_hint"]
    val detail = hint["detail"].string ?: return null
    val title = when (hint["kind"].string) {
        "codex_command" -> tr("protect.auth.exec.codex_command")
        "codex_files" -> tr("protect.auth.exec.codex_files")
        else -> return null
    }
    return "$title\n$detail"
}

internal fun SummonJson.pendingApprovalText() = this["pending_requests"].array?.firstOrNull()?.approvalText()

internal fun SummonSpeedTarget.displayReason(): String? {
    val hint = reasonUi ?: return reason
    return when (hint["kind"].string) {
        "unconfigured" -> tr("protect.billing.speed.reason_unconfigured")
        "unsupported", "connection_changed" -> {
            val target = hint["target"].string?.takeIf { it.isNotEmpty() } ?: return reason
            tr(if (hint["kind"].string == "unsupported") "protect.billing.speed.reason_unsupported"
                else "protect.billing.speed.reason_connection_changed", "target" to target)
        }
        "billing_changed" -> tr("protect.billing.speed.reason_billing_changed")
        "paused" -> tr("protect.billing.speed.reason_paused")
        else -> reason
    }
}

internal fun SummonJson.staminaLabel(): String {
    val original = this["stamina"]["text"].string?.takeIf { it.isNotEmpty() } ?: tr("models.stamina.ready")
    val hint = this["stamina_ui"]
    val label = when (hint["kind"].string) {
        "ready" -> tr("models.stamina.ready")
        "unavailable" -> tr("models.stamina.unavailable")
        "balance" -> tr("models.stamina.balance", "amount" to (hint["balanceLabel"].string?.takeIf { it.isNotEmpty() } ?: return original))
        "windows" -> {
            val windows = hint["windows"].array?.takeIf { it.isNotEmpty() } ?: return original
            val now = Instant.now()
            windows.take(2).map { window ->
                val percent = window["remainingPercent"].double?.coerceIn(0.0, 100.0)?.roundToInt() ?: return original
                val key = when (window["durationMinutes"].double) {
                    300.0 -> "models.stamina.five_hours"
                    10080.0 -> "models.stamina.weekly"
                    43200.0 -> "models.stamina.monthly"
                    else -> "models.stamina.remaining"
                }
                var text = tr(key, "percent" to percent)
                val reset = parseSummonDate(window["resetsAt"].string)
                if (percent <= 20 && reset != null && reset > now) {
                    val minutes = ceil(java.time.Duration.between(now, reset).toMillis() / 60000.0).toLong()
                    val hours = Math.round(minutes / 60.0)
                    val time = when {
                        minutes < 60 -> uiNumber(minutes) + "m"
                        hours < 48 -> uiNumber(hours) + "h"
                        else -> uiNumber(Math.round(hours / 24.0)) + "d"
                    }
                    text += " · " + tr("models.stamina.reset", "time" to time)
                }
                text
            }.joinToString(" / ")
        }
        else -> return original
    }
    return if (hint["stale"].bool == true) label + " · " + tr("models.stamina.cached") else label
}

internal fun SummonJson?.packProgress(): String? {
    val hint = this ?: return null
    if (hint["kind"].string != "ui_pack") return null
    val locale = hint["locale"].string?.takeIf { it.isNotEmpty() } ?: return null
    val done = hint["done"].double ?: return null
    val total = hint["total"].double ?: return null
    if (done < 0 || total < done || total > 9007199254740991.0 || done % 1.0 != 0.0 || total % 1.0 != 0.0) return null
    return tr("activity.ui_pack_progress", "locale" to locale, "done" to done.toLong(), "total" to total.toLong())
}

internal fun SummonMessage.platformBody(): String? =
    if (isOwn) null else prompt?.reinviteLabels()?.body ?: uiHint.packProgress()
