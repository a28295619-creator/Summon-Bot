package org.lin0.relay

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

private class FieldActions {
    var loading by mutableStateOf(false)
    var busyId by mutableStateOf<String?>(null)
    var error by mutableStateOf<String?>(null)
}

private class FieldOverview(
    val store: SummonStore,
    val scope: CoroutineScope,
    val palette: SummonPalette,
    val form: FieldActions,
    val onOpenRoom: (String) -> Unit,
    val onBack: () -> Unit,
) {
    fun reload() {
        with(form) {
            scope.launch {
                loading = true
                try {
                    store.loadFieldOverview()
                    error = null
                } catch (failure: Exception) {
                    error = failure.localizedMessage ?: tr("mobile.field.load_failed")
                } finally {
                    loading = false
                }
            }
        }
    }

    fun tensionTypeLabel(type: String): String = when (type) {
        "cognitive" -> tr("mobile.field.kind_cognitive")
        "action" -> tr("mobile.field.kind_action")
        "interaction" -> tr("mobile.field.kind_interaction")
        else -> ""
    }

    fun mandateStatusLabel(status: String): String = when (status) {
        "draft" -> tr("mobile.field.status_draft")
        "active" -> tr("mobile.field.status_active")
        "paused" -> tr("mobile.field.status_paused")
        "revoked" -> tr("mobile.field.status_revoked")
        "expired" -> tr("mobile.field.status_expired")
        "superseded" -> tr("mobile.field.status_superseded")
        else -> status.ifBlank { tr("mobile.field.status_unknown") }
    }

    fun domainLabel(domain: String): String = when (domain) {
        "external.watch" -> tr("mobile.field.domain_watch")
        "capability" -> tr("mobile.field.domain_capability")
        "team.reflect" -> tr("mobile.field.domain_reflect")
        "personal.rhythm" -> tr("mobile.field.domain_rhythm")
        "host.onboarding" -> tr("mobile.field.domain_onboarding")
        "room.work" -> tr("mobile.field.domain_room_work")
        else -> domain.ifBlank { tr("mobile.field.domain_fallback") }
    }
}

@Composable
internal fun FieldOverviewScreen(
    store: SummonStore,
    onOpenRoom: (String) -> Unit,
    onBack: () -> Unit,
    embedded: Boolean = true,
) {
    val palette = LocalSummonPalette.current
    val scope = rememberCoroutineScope()
    val form = remember { FieldActions() }
    with(FieldOverview(store, scope, palette, form, onOpenRoom, onBack)) {
        LaunchedEffect(store.activeNodeID, store.protocolReady) {
            if (store.protocolReady) reload()
        }

        val overview = store.fieldOverview
        val tensions = overview["tensions"].array.orEmpty()
        val mandates = overview["mandates"].array.orEmpty()
        val ideas = overview["ideas"].array.orEmpty()
        val followUpActions = overview["follow_up_actions"].array.orEmpty()
        val activeExperiments = overview["active_experiments"].array.orEmpty()
        val subscriptions = overview["subscriptions"].array.orEmpty()
        val recentDecisions = overview["recent_decisions"].array.orEmpty()
        val cogSummary = overview["cognition_summary"]
        val budgetLedger = overview["budget_ledger"]
        val pulse = overview["recent_pulse"].array.orEmpty()
        val wakeStats = overview["wake_stats"]
        val proactive = if (overview["proactive_settings"].obj != null) overview["proactive_settings"] else store.proactiveSettings
        SummonDetailsPage(tr("mobile.settings.diagnostics_entry"), onBack, embedded = embedded) {
            form.error?.let { SummonError(it) }
            Preferences(wakeStats, cogSummary, budgetLedger, proactive)
            Experiments(activeExperiments)
            FollowUpActions(followUpActions)
            Mandates(mandates)
            Tensions(tensions)
            Ideas(ideas)
            Subscriptions(subscriptions)
            RecentDecisions(recentDecisions)
            if (pulse.isNotEmpty()) {
                Text(tr("mobile.field.cross_room_signals"), style = MaterialTheme.typography.titleMedium)
                pulse.forEach { item ->
                    Text(
                        item["summary"].string ?: item["tag"].string.orEmpty(),
                        style = MaterialTheme.typography.bodySmall,
                        color = palette.textSecondary,
                    )
                }
            }
        }
    }
}

@Composable
private fun FieldOverview.Preferences(
    wakeStats: SummonJson,
    cogSummary: SummonJson,
    budgetLedger: SummonJson,
    proactive: SummonJson,
) {
    with(form) {
        val implicitEnabled = proactive["implicit_proactive_enabled"].bool != false
        val l4ShadowEnabled = proactive["l4_shadow_enabled"].bool == true
        val quietEnabled = proactive["quiet_hours"]["enabled"].bool != false
        val quietStart = proactive["quiet_hours"]["start"].string ?: "23:00"
        val quietEnd = proactive["quiet_hours"]["end"].string ?: "08:00"
        val todayCalls = budgetLedger["today"]["calls"].int ?: 0
        val todayTokens = (budgetLedger["today"]["measured_tokens"].int ?: 0) + (budgetLedger["today"]["estimated_tokens"].int ?: 0)
        val activeRes = budgetLedger["active_autonomous_reservations"].int ?: 0
        Surface(
            shape = RoundedCornerShape(16.dp),
            color = palette.surfaceElevated,
            border = BorderStroke(0.8.dp, palette.bubbleStroke),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(tr("mobile.field.autonomy_section"), style = MaterialTheme.typography.titleSmall)
                Text(
                    tr("mobile.field.wake_summary_line", "glances" to (wakeStats["glances_last_hour"].int ?: 0), "privateRuns" to (wakeStats["private_mains_last_hour"].int ?: 0), "breaker" to (if (wakeStats["tripped"].bool == true) tr("mobile.field.breaker_cooling") else tr("mobile.field.breaker_normal"))),
                    style = MaterialTheme.typography.bodySmall,
                    color = palette.textSecondary,
                )
                Text(
                    tr("mobile.field.category_line", "ext" to (cogSummary["external_event_tensions"].int ?: 0), "followup" to (cogSummary["followup_tensions"].int ?: 0), "disc" to (cogSummary["autonomous_discoveries"].int ?: 0), "shadow" to (cogSummary["shadow_decisions"].int ?: 0)),
                    style = MaterialTheme.typography.labelSmall,
                    color = palette.textSecondary,
                )
                Text(
                    tr("mobile.field.today_budget_line", "calls" to todayCalls, "tokens" to todayTokens, "reserved" to activeRes),
                    style = MaterialTheme.typography.labelSmall,
                    color = palette.textSecondary,
                )
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(tr("mobile.field.allow_discovery_full"), style = MaterialTheme.typography.bodyMedium)
                    Switch(checked = implicitEnabled, onCheckedChange = { checked ->
                        scope.launch {
                            runCatching {
                                store.updateProactiveSettings(mapOf("implicit_proactive_enabled" to SummonJson.Bool(checked)))
                            }.onFailure { error = it.localizedMessage }
                        }
                    })
                }
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(tr("mobile.field.l4_shadow_toggle"), style = MaterialTheme.typography.bodyMedium)
                    Switch(checked = l4ShadowEnabled, onCheckedChange = { checked ->
                        scope.launch {
                            runCatching {
                                store.updateProactiveSettings(mapOf("l4_shadow_enabled" to SummonJson.Bool(checked)))
                            }.onFailure { error = it.localizedMessage }
                        }
                    })
                }
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(tr("mobile.settings.quiet_hours", "start" to quietStart, "end" to quietEnd), style = MaterialTheme.typography.bodyMedium)
                    Switch(checked = quietEnabled, onCheckedChange = { checked ->
                        scope.launch {
                            runCatching {
                                store.updateProactiveSettings(mapOf(
                                    "quiet_hours" to SummonJson.obj(
                                        "enabled" to SummonJson.Bool(checked),
                                        "start" to SummonJson.Str(quietStart),
                                        "end" to SummonJson.Str(quietEnd),
                                    ),
                                ))
                            }.onFailure { error = it.localizedMessage }
                        }
                    })
                }
            }
        }
    }
}

@Composable
private fun FieldOverview.Tensions(tensions: List<SummonJson>) {
    with(form) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text(tr("mobile.field.tensions_section", "count" to tensions.size), style = MaterialTheme.typography.titleMedium)
            TextButton(enabled = !loading, onClick = { reload() }) { Text(if (loading) tr("mobile.models.refreshing") else tr("common.refresh")) }
        }
        if (tensions.isEmpty()) {
            Text(
                if (loading) tr("common.loading") else tr("mobile.field.tensions_empty"),
                style = MaterialTheme.typography.bodySmall,
                color = palette.textSecondary,
            )
        } else {
            tensions.forEach { item ->
                val id = item["id"].string.orEmpty()
                val rev = item["revision"].int
                val domain = item["domain"].string.orEmpty()
                val typeTag = tensionTypeLabel(item["tension_type"].string.orEmpty())
                val subject = item["subject"].string.orEmpty()
                val summary = item["summary"].string.orEmpty()
                val roomId = item["room_id"].string
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = palette.surfaceElevated,
                    border = BorderStroke(0.8.dp, palette.bubbleStroke),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("${domainLabel(domain)}${if (typeTag.isNotBlank()) " · $typeTag" else ""}${if (subject.isNotBlank()) " · $subject" else ""}", style = MaterialTheme.typography.labelMedium, color = palette.textSecondary, modifier = Modifier.weight(1f))
                            TextButton(enabled = busyId != id, onClick = {
                                busyId = id
                                scope.launch {
                                    runCatching { store.dismissFieldTension(id, rev) }
                                        .onFailure { error = it.localizedMessage }
                                    busyId = null
                                }
                            }) { Text(tr("mobile.field.stop_watching")) }
                        }
                        Text(summary, style = MaterialTheme.typography.bodyMedium)
                        item["wait_reason"].string?.takeIf { it.isNotBlank() }?.let { waitReason ->
                            Text(tr("mobile.field.wait_condition", "reason" to waitReason), style = MaterialTheme.typography.labelSmall, color = palette.textSecondary)
                        }
                        roomId?.let { rid -> store.room(rid) }?.let { targetRoom ->
                            TextButton(onClick = { onBack(); onOpenRoom(targetRoom.id) }) {
                                Text(tr("mobile.field.room_button", "name" to targetRoom.name))
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun FieldOverview.Mandates(mandates: List<SummonJson>) {
    Text(tr("mobile.field.mandates_section", "count" to mandates.size), style = MaterialTheme.typography.titleMedium)
    if (mandates.isEmpty()) {
        Text(tr("mobile.field.mandates_empty"), style = MaterialTheme.typography.bodySmall, color = palette.textSecondary)
    } else {
        mandates.forEach { item ->
            val id = item["id"].string.orEmpty()
            val version = item["version"].int
            val status = item["status"].string.orEmpty()
            val title = item["title"].string ?: id
            val summary = item["summary"].string ?: item["goal_summary"].string ?: item["scope_summary"].string.orEmpty()
            val runs = item["usage_ledger"]["total_runs"].int ?: 0
            val minutes = item["usage_ledger"]["total_minutes"].double?.toInt() ?: 0
            val freqMax = item["frequency_limit"]["max_per_period"].int
            val freqHrs = item["frequency_limit"]["period_hours"].int
            val freqLabel = if (freqMax != null && freqHrs != null) tr("mobile.field.freq_limit", "hours" to freqHrs, "max" to freqMax) else tr("mobile.field.freq_unlimited")
            val durLimit = item["duration_limit_minutes"].int
            val durLabel = durLimit?.let { tr("mobile.field.dur_limit", "minutes" to it) } ?: tr("mobile.field.dur_unlimited")
            val validUntil = item["valid_until"].string ?: item["expires_at"].string.orEmpty()
            val expiryLabel = if (validUntil.isBlank()) tr("mobile.field.valid_long_term") else {
                val day = runCatching {
                    java.time.LocalDate.parse(validUntil.substringBefore('T')).format(displayDateFormat("yMMMd"))
                }.getOrDefault(validUntil)
                tr("mobile.field.valid_until", "date" to day)
            }
            val maxCost = item["resources"]["max_cost_usd"].double ?: 0.0
            val allowedList = item["allowed_actions"].array.orEmpty().mapNotNull { it.string }
            val forbiddenList = item["forbidden_actions"].array.orEmpty().mapNotNull { it.string }
            val deliveryTarget = item["delivery_target"].string.orEmpty()
            val termsSummary = listOf(
                if (allowedList.isNotEmpty()) tr("mobile.field.allowed_list", "items" to (allowedList.joinToString("、"))) else "",
                if (forbiddenList.isNotEmpty()) tr("mobile.field.forbidden_list", "items" to (forbiddenList.joinToString("、"))) else "",
                if (deliveryTarget.isNotBlank()) tr("mobile.field.deliver_to", "target" to deliveryTarget) else "",
            ).filter { it.isNotBlank() }.joinToString(" · ")
            Surface(
                shape = RoundedCornerShape(14.dp),
                color = palette.surfaceElevated,
                border = BorderStroke(0.8.dp, palette.bubbleStroke),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text(title, style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
                        Text("${mandateStatusLabel(status)} · v${version ?: 1}", style = MaterialTheme.typography.labelSmall, color = palette.textSecondary)
                    }
                    if (summary.isNotBlank()) Text(summary, style = MaterialTheme.typography.bodySmall, color = palette.textSecondary)
                    if (termsSummary.isNotBlank()) Text(termsSummary, style = MaterialTheme.typography.labelSmall, color = palette.textSecondary)
                    Text(
                        tr("mobile.field.mandate_stats_line", "runs" to runs, "minutes" to minutes, "freq" to freqLabel, "dur" to durLabel, "expiry" to expiryLabel, "cost" to (if (maxCost > 0.0) tr("mobile.field.budget_cap", "amount" to String.format(activeStrings.locale, "%.2f", maxCost)) else tr("mobile.field.no_extra_paid"))),
                        style = MaterialTheme.typography.labelSmall,
                        color = palette.textSecondary,
                    )
                    MandateActions(id, version, status)
                }
            }
        }
    }
}

@Composable
private fun FieldOverview.MandateActions(id: String, version: Int?, status: String) {
    with(form) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (status == "draft") {
                Button(enabled = busyId != id, onClick = {
                    busyId = id
                    scope.launch {
                        runCatching {
                            store.actOnMandate(id, "confirm", version)
                            store.loadFieldOverview()
                        }.onFailure { error = it.localizedMessage }
                        busyId = null
                    }
                }) { Text(tr("mobile.protect.mandate.confirm")) }
            }
            if (status == "active") {
                TextButton(enabled = busyId != id, onClick = {
                    busyId = id
                    scope.launch {
                        runCatching {
                            store.actOnMandate(id, "pause", version)
                            store.loadFieldOverview()
                        }.onFailure { error = it.localizedMessage }
                        busyId = null
                    }
                }) { Text(tr("mobile.protect.mandate.pause")) }
            }
            if (status == "paused") {
                Button(enabled = busyId != id, onClick = {
                    busyId = id
                    scope.launch {
                        runCatching {
                            store.actOnMandate(id, "resume", version)
                            store.loadFieldOverview()
                        }.onFailure { error = it.localizedMessage }
                        busyId = null
                    }
                }) { Text(tr("mobile.protect.mandate.resume")) }
            }
            if (status == "draft" || status == "active" || status == "paused") {
                TextButton(enabled = busyId != id, onClick = {
                    busyId = id
                    scope.launch {
                        runCatching {
                            store.actOnMandate(id, "revoke", version)
                            store.loadFieldOverview()
                        }.onFailure { error = it.localizedMessage }
                        busyId = null
                    }
                }) { Text(tr("mobile.protect.mandate.revoke")) }
            }
        }
    }
}

@Composable
private fun FieldOverview.Ideas(ideas: List<SummonJson>) {
    with(form) {
        Text(tr("mobile.field.ideas_section", "count" to ideas.size), style = MaterialTheme.typography.titleMedium)
        if (ideas.isEmpty()) {
            Text(tr("mobile.field.ideas_empty"), style = MaterialTheme.typography.bodySmall, color = palette.textSecondary)
        } else {
            ideas.forEach { item ->
                val id = item["id"].string.orEmpty()
                val title = item["title"].string ?: tr("mobile.field.idea_fallback")
                val summary = item["summary"].string.orEmpty()
                val suggested = item["suggested_action"].string.orEmpty()
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = palette.surfaceElevated,
                    border = BorderStroke(0.8.dp, palette.bubbleStroke),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(title, style = MaterialTheme.typography.titleSmall)
                        if (summary.isNotBlank()) Text(summary, style = MaterialTheme.typography.bodySmall, color = palette.textSecondary)
                        if (suggested.isNotBlank()) Text(tr("mobile.field.suggested_action", "action" to suggested), style = MaterialTheme.typography.labelMedium, color = palette.textSecondary)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(enabled = busyId != id, onClick = {
                                busyId = id
                                scope.launch {
                                    runCatching {
                                        val dispatchedRoom = store.actOnFieldIdea(id, "adopt")
                                        if (!dispatchedRoom.isNullOrBlank()) {
                                            onBack()
                                            onOpenRoom(dispatchedRoom)
                                        }
                                    }.onFailure { error = it.localizedMessage }
                                    busyId = null
                                }
                            }) { Text(tr("mobile.field.adopt_and_run")) }
                            TextButton(enabled = busyId != id, onClick = {
                                busyId = id
                                scope.launch {
                                    runCatching { store.actOnFieldIdea(id, "snooze") }
                                        .onFailure { error = it.localizedMessage }
                                    busyId = null
                                }
                            }) { Text(tr("mobile.hub.later")) }
                            TextButton(enabled = busyId != id, onClick = {
                                busyId = id
                                scope.launch {
                                    runCatching { store.actOnFieldIdea(id, "dismiss") }
                                        .onFailure { error = it.localizedMessage }
                                    busyId = null
                                }
                            }) { Text(tr("mobile.failure.ignore")) }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun FieldOverview.Experiments(experiments: List<SummonJson>) {
    if (experiments.isEmpty()) return
    Text(tr("mobile.field.experiments_section", "count" to experiments.size), style = MaterialTheme.typography.titleMedium)
    experiments.forEach { item ->
        val title = item["title"].string ?: item["experiment_id"].string.orEmpty()
        val status = item["status"].string.orEmpty()
        val verdict = item["evaluation_verdict"].string.orEmpty()
        val objective = item["objective"].string.orEmpty()
        val observed = item["observed_result"].string.orEmpty()
        Surface(
            shape = RoundedCornerShape(14.dp),
            color = palette.surfaceElevated,
            border = BorderStroke(0.8.dp, palette.bubbleStroke),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(title, style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
                    Text(if (verdict.isNotBlank()) "$status · $verdict" else status, style = MaterialTheme.typography.labelSmall, color = palette.textSecondary)
                }
                if (objective.isNotBlank()) Text(objective, style = MaterialTheme.typography.bodySmall, color = palette.textSecondary)
                if (observed.isNotBlank()) Text(tr("mobile.field.observed_line", "text" to observed), style = MaterialTheme.typography.labelSmall, color = palette.textSecondary)
            }
        }
    }
}

@Composable
private fun FieldOverview.FollowUpActions(actions: List<SummonJson>) {
    if (actions.isEmpty()) return
    with(form) {
        Text(tr("mobile.field.followups_section", "count" to actions.size), style = MaterialTheme.typography.titleMedium)
        actions.forEach { item ->
            val id = item["id"].string.orEmpty()
            val kind = item["action_kind"].string ?: "action"
            val status = item["status"].string.orEmpty()
            val summary = item["summary"].string ?: item["target_id"].string.orEmpty()
            val retryReason = item["retry_reason"].string.orEmpty()
            Surface(
                shape = RoundedCornerShape(14.dp),
                color = palette.surfaceElevated,
                border = BorderStroke(0.8.dp, palette.bubbleStroke),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("$kind · $status", style = MaterialTheme.typography.labelMedium, modifier = Modifier.weight(1f))
                        if (id.isNotBlank()) {
                            TextButton(enabled = busyId != id, onClick = {
                                busyId = id
                                scope.launch {
                                    runCatching { store.cancelFieldAction(id) }
                                        .onFailure { error = it.localizedMessage }
                                    busyId = null
                                }
                            }) { Text(tr("common.cancel")) }
                        }
                    }
                    if (summary.isNotBlank()) Text(summary, style = MaterialTheme.typography.bodySmall, color = palette.textSecondary)
                    if (retryReason.isNotBlank()) Text(tr("mobile.field.note_line", "text" to retryReason), style = MaterialTheme.typography.labelSmall, color = palette.textSecondary)
                }
            }
        }
    }
}

@Composable
private fun FieldOverview.Subscriptions(subscriptions: List<SummonJson>) {
    if (subscriptions.isEmpty()) return
    Text(tr("mobile.field.subscriptions_section", "count" to subscriptions.size), style = MaterialTheme.typography.titleMedium)
    subscriptions.forEach { item ->
        val sourceId = item["source_id"].string.orEmpty()
        val sourceType = item["source_type"].string.orEmpty()
        val desc = item["description"].string.orEmpty()
        Surface(
            shape = RoundedCornerShape(14.dp),
            color = palette.surfaceElevated,
            border = BorderStroke(0.8.dp, palette.bubbleStroke),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(sourceId, style = MaterialTheme.typography.titleSmall)
                    Text(if (item["enabled"].bool == false) tr("common.disabled") else sourceType, style = MaterialTheme.typography.labelSmall, color = palette.textSecondary)
                }
                if (desc.isNotBlank()) Text(desc, style = MaterialTheme.typography.bodySmall, color = palette.textSecondary)
            }
        }
    }
}

@Composable
private fun FieldOverview.RecentDecisions(decisions: List<SummonJson>) {
    if (decisions.isEmpty()) return
    Text(tr("mobile.field.decisions_section", "count" to (minOf(decisions.size, 10))), style = MaterialTheme.typography.titleMedium)
    decisions.take(10).forEach { item ->
        val isShadow = item["shadow"].bool == true
        val dType = item["decision_type"].string ?: "reflection"
        val rationale = item["rationale"].string ?: item["abandon_reason"].string ?: item["ai_introduced_choice"].string.orEmpty()
        val outcomes = item["outcomes"].array?.size ?: 0
        Surface(
            shape = RoundedCornerShape(14.dp),
            color = palette.surfaceElevated,
            border = BorderStroke(0.8.dp, palette.bubbleStroke),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("${if (isShadow) tr("mobile.field.mode_shadow") else tr("mobile.field.mode_live")} · $dType", style = MaterialTheme.typography.labelMedium)
                    if (outcomes > 0) Text(tr("mobile.field.calibrated_count", "count" to outcomes), style = MaterialTheme.typography.labelSmall, color = palette.textSecondary)
                }
                if (rationale.isNotBlank()) Text(rationale, style = MaterialTheme.typography.bodySmall, color = palette.textSecondary)
            }
        }
    }
}
