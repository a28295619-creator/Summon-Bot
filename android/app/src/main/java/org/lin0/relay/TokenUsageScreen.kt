package org.lin0.relay

import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import java.text.NumberFormat
import java.util.Locale
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private fun usageNumber(value: SummonJson): String = (value as? SummonJson.Num)?.value?.let { NumberFormat.getIntegerInstance(activeStrings.locale).format(it) } ?: "—"
private fun usageRate(value: SummonJson): String = (value as? SummonJson.Num)?.value?.let { String.format(activeStrings.locale, "%.1f%%", it * 100) } ?: "—"
private fun usageAmount(value: SummonJson): String = (value as? SummonJson.Num)?.value?.let { String.format(activeStrings.locale, "%.4f", it) } ?: "—"
private fun usageTime(value: SummonJson): String = runCatching { Instant.parse(value.stringValue).atZone(ZoneId.of("Asia/Shanghai")).format(displayDateFormat("MMMdHHmm")) }.getOrDefault("—")
private val usagePurposes get() = mapOf("fast_read" to tr("mobile.usage.purpose_fast_read"), "conversation" to tr("mobile.usage.purpose_conversation"), "pi_session" to tr("mobile.usage.purpose_pi_session"), "task_observer" to tr("mobile.models.role_task_observer"), "room_dream" to tr("mobile.models.role_room_dream"), "compression" to tr("mobile.usage.purpose_compression"), "chat" to tr("chat.title"), "activity" to tr("mobile.usage.purpose_activity"), "work" to tr("mobile.usage.purpose_work"), "routing" to tr("mobile.usage.purpose_routing"), "compress" to tr("mobile.usage.purpose_compact"), "compact" to tr("mobile.usage.purpose_compact"), "organize" to tr("mobile.usage.purpose_organize"), "assemble" to tr("mobile.usage.purpose_assemble"), "other" to tr("mobile.usage.purpose_other"))
private val usageStatuses get() = mapOf("succeeded" to tr("common.done"), "failed" to tr("mobile.status.failed"), "cancelled" to tr("common.cancel"), "pending" to tr("mobile.usage.status_pending"), "unknown" to tr("android.usage.unknown"))

@Composable
fun TokenUsageScreen(store: SummonStore, embedded: Boolean = false, onBack: () -> Unit) {
    var period by remember { mutableStateOf("today") }
    var dimension by remember { mutableStateOf("bots") }
    var sort by remember { mutableStateOf("totalTokens") }
    var sortMenu by remember { mutableStateOf(false) }
    val endpoint = store.settings.baseURL
    var selectedKind by remember(endpoint) { mutableStateOf<String?>(null) }
    var selectedID by remember(endpoint) { mutableStateOf("") }
    var selectedName by remember(endpoint) { mutableStateOf("") }
    var offset by remember(endpoint) { mutableIntStateOf(0) }
    var revision by remember { mutableIntStateOf(0) }
    var overview by remember(endpoint) { mutableStateOf<SummonJson>(SummonJson.Null) }
    var detail by remember(endpoint) { mutableStateOf<SummonJson>(SummonJson.Null) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(period, selectedKind, selectedID, offset, revision, endpoint, store.protocolReady) {
        if (!store.protocolReady) return@LaunchedEffect
        loading = true; error = null; detail = SummonJson.Null
        try {
            val endpoint = "/api/usage?period=$period&limit=25"
            val all = store.request(endpoint)
            val key = if (selectedKind == "bot") "botId" else "roomId"
            val filter = if (selectedKind != null) "&$key=${SummonApiClient.component(selectedID)}" else ""
            overview = all
            detail = if (selectedKind == null && offset == 0) all else store.request("$endpoint&offset=$offset$filter")
        } catch (failure: Exception) {
            if (failure is CancellationException) throw failure
            error = failure.message ?: tr("mobile.usage.load_failed")
        } finally { loading = false }
    }
    val palette = LocalSummonPalette.current
    val ranking = overview[if (dimension == "bots") "bots" else "rooms"].array.orEmpty()
        .sortedByDescending { (it[sort] as? SummonJson.Num)?.value ?: 0.0 }
    Scaffold(containerColor = palette.background, topBar = {
        if (!embedded) {
            Row(Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, tr("common.back")) }
                Text(tr("mobile.usage.title"), Modifier.weight(1f), style = MaterialTheme.typography.titleLarge)
                TextButton(onClick = { revision++ }, enabled = !loading) { Text(tr("common.refresh")) }
            }
        }
    }) { padding ->
        LazyColumn(Modifier.padding(padding), contentPadding = androidx.compose.foundation.layout.PaddingValues(18.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            item {
                Row(Modifier.horizontalScroll(rememberScrollState())) {
                    listOf("today" to tr("mobile.usage.period_today"), "yesterday" to tr("time.yesterday"), "7d" to tr("mobile.usage.period_7d"), "all" to tr("mobile.usage.period_all")).forEach { (id, title) ->
                        TextButton(onClick = { period = id; selectedKind = null; offset = 0; overview = SummonJson.Null; detail = SummonJson.Null }) { Text(if (period == id) "● $title" else title) }
                    }
                }
            }
            if (loading) item { CircularProgressIndicator() }
            error?.let { item { Text(it, color = palette.warn) } }
            items(overview["providerReports"].array.orEmpty()) { report ->
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(tr("mobile.usage.report_header", "day" to (report["day"].stringValue)), style = MaterialTheme.typography.titleMedium)
                    Text(tr("android.usage.manual_record", "date" to (report["billingLabel"].stringValue)), color = palette.textSecondary, style = MaterialTheme.typography.bodySmall)
                    UsageLine(tr("mobile.usage.report_calls"), "${usageNumber(report["calls"])} / ${usageNumber(report["totalTokens"])}")
                    UsageLine(tr("mobile.usage.report_cny"), "¥${(report["amount"] as? SummonJson.Num)?.value?.let { String.format(activeStrings.locale, "%.2f", it) }.orEmpty()}")
                    UsageLine(tr("mobile.usage.report_local"), "${usageNumber(report["localCalls"])} / ${usageNumber(report["localTokens"])}")
                    UsageLine(tr("mobile.usage.report_diff"), "${usageNumber(report["differenceCalls"])} / ${usageNumber(report["differenceTokens"])}")
                    Text(tr("android.usage.local_coverage", "range" to (usageRate(report["tokenCoverage"]))), style = MaterialTheme.typography.bodySmall, color = palette.textSecondary)
                }
            }
            if (overview["coverage"]["includesUntrackedHistory"].bool == true) item {
                Text(tr("mobile.usage.backfill_notice"), style = MaterialTheme.typography.bodySmall, color = palette.warn)
            }
            item { Text(tr("mobile.usage.recorded_totals"), style = MaterialTheme.typography.titleMedium); UsageTotals(overview["totals"]) }
            item {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    listOf("bots" to "Bot", "rooms" to tr("mobile.usage.dim_rooms")).forEach { (id, title) ->
                        TextButton(onClick = { dimension = id; selectedKind = null; offset = 0 }) { Text(if (dimension == id) "● $title" else title) }
                    }
                    androidx.compose.foundation.layout.Box {
                        TextButton(onClick = { sortMenu = true }) { Text(tr("mobile.usage.sort_label")) }
                        DropdownMenu(expanded = sortMenu, onDismissRequest = { sortMenu = false }) {
                            listOf("totalTokens" to "Token", "costMax" to tr("mobile.usage.sort_cost"), "cacheMissTokens" to tr("mobile.usage.sort_cache_miss"), "calls" to tr("mobile.usage.sort_calls")).forEach { (id, title) ->
                                DropdownMenuItem(text = { Text(title) }, onClick = { sort = id; sortMenu = false })
                            }
                        }
                    }
                }
            }
            items(ranking) { row ->
                Column(Modifier.fillMaxWidth().clickable { selectedKind = if (dimension == "bots") "bot" else "room"; selectedID = row["id"].stringValue; selectedName = row["name"].stringValue; offset = 0 }.padding(vertical = 8.dp)) {
                    UsageLine(row["name"].stringValue, "${usageNumber(row["totalTokens"])} Token")
                    Text(tr("mobile.usage.row_summary", "input" to (usageNumber(row["inputTokens"])), "output" to (usageNumber(row["outputTokens"])), "hit" to (usageRate(row["cacheHitRate"])), "calls" to (usageNumber(row["calls"]))), color = palette.textSecondary, style = MaterialTheme.typography.bodySmall)
                }
            }
            item {
                HorizontalDivider(color = palette.hairline); Text(selectedKind?.let { selectedName } ?: tr("mobile.usage.all_details"), style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 16.dp))
                if (selectedKind != null) { TextButton(onClick = { selectedKind = null; offset = 0 }) { Text(tr("mobile.usage.view_all")) }; UsageTotals(detail["totals"]) }
            }
            if (((detail["totals"]["unreportedCalls"] as? SummonJson.Num)?.value ?: 0.0) > 0.0) item { Text(tr("mobile.usage.unreported_notice"), color = palette.warn, style = MaterialTheme.typography.bodySmall) }
            val unknownCacheInput = ((detail["totals"]["inputTokens"] as? SummonJson.Num)?.value?.toLong() ?: 0L) - ((detail["totals"]["cacheKnownInputTokens"] as? SummonJson.Num)?.value?.toLong() ?: 0L)
            if (unknownCacheInput > 0L) item { Text(tr("mobile.usage.unknown_cache_notice", "tokens" to (NumberFormat.getIntegerInstance(activeStrings.locale).format(unknownCacheInput))), color = palette.textSecondary, style = MaterialTheme.typography.bodySmall) }
            listOf("purposes" to tr("mobile.usage.by_purpose"), "models" to tr("mobile.usage.model_label"), "days" to tr("mobile.usage.by_day")).forEach { (key, title) ->
                item { Text(title, style = MaterialTheme.typography.titleSmall) }
                items(detail[key].array.orEmpty()) { row -> UsageLine(if (key == "purposes") usagePurposes[row["key"].stringValue] ?: row["key"].stringValue else row["key"].stringValue, tr("mobile.usage.tokens_calls", "tokens" to (usageNumber(row["totalTokens"])), "calls" to (usageNumber(row["calls"])))) }
            }
            item { Text(tr("mobile.usage.per_call_section"), style = MaterialTheme.typography.titleMedium) }
            items(detail["requests"].array.orEmpty()) { request ->
                var expanded by remember(request["botId"].stringValue, request["id"].stringValue) { mutableStateOf(false) }
                Column(Modifier.fillMaxWidth().clickable { expanded = !expanded }.padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    UsageLine("${request["botName"].stringValue} · ${usagePurposes[request["purpose"].stringValue] ?: request["purpose"].stringValue}", usageNumber(request["totalTokens"]))
                    Text("${usageTime(request["startedAt"])} · ${usageStatuses[request["status"].stringValue] ?: request["status"].stringValue}", style = MaterialTheme.typography.bodySmall, color = palette.textSecondary)
                    if (expanded) {
                        UsageLine(tr("mobile.usage.model_label"), request["model"].stringValue)
                        UsageLine(tr("mobile.usage.input_output"), "${usageNumber(request["inputTokens"])} / ${usageNumber(request["outputTokens"])}")
                        UsageLine(tr("android.usage.cache"), "${usageNumber(request["cacheHitTokens"])} / ${usageNumber(request["cacheMissTokens"])}")
                        UsageLine(tr("mobile.usage.reasoning_tokens"), usageNumber(request["reasoningTokens"]))
                        if (request["error"].stringValue.isNotBlank()) Text(request["error"].stringValue, color = palette.warn, style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
            item {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    TextButton(onClick = { offset = (offset - 25).coerceAtLeast(0) }, enabled = offset > 0 && !loading) { Text(tr("mobile.usage.prev_page")) }
                    TextButton(onClick = { offset += 25 }, enabled = detail["hasMore"].bool == true && !loading) { Text(tr("mobile.usage.next_page")) }
                }
                Text(tr("mobile.usage.footnote"), color = palette.textSecondary, style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

@Composable
private fun UsageLine(title: String, value: String) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(title, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
        Text(value, style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
private fun UsageTotals(totals: SummonJson) {
    Column(verticalArrangement = Arrangement.spacedBy(7.dp), modifier = Modifier.padding(vertical = 10.dp)) {
        UsageLine(tr("mobile.usage.input_output"), "${usageNumber(totals["inputTokens"])} / ${usageNumber(totals["outputTokens"])}")
        UsageLine(tr("mobile.usage.cache_hit_miss"), "${usageNumber(totals["cacheHitTokens"])} / ${usageNumber(totals["cacheMissTokens"])}")
        UsageLine(tr("mobile.usage.cache_hit_rate"), usageRate(totals["cacheHitRate"]))
        UsageLine(tr("mobile.usage.api_calls"), usageNumber(totals["calls"]))
        UsageLine(tr("mobile.usage.est_cost_usd"), if ((totals["pricedCalls"].int ?: 0) > 0) "${usageAmount(totals["costMin"])}–${usageAmount(totals["costMax"])}" else "—")
    }
}
