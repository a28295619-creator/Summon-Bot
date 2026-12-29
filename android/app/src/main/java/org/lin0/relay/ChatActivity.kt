package org.lin0.relay

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

internal data class WorkSpeed(val label: String, val state: String, val scope: String) {
    companion object {
        fun parse(scope: String?, state: String?): WorkSpeed? {
            val source = when (scope) {
                "chat" -> tr("chat.title")
                "task" -> tr("mobile.work.speed_scope_task")
                else -> return null
            }
            val status = when (state) {
                "configured" -> tr("mobile.work.speed_configured")
                "sent" -> tr("mobile.work.speed_sent")
                "confirmed" -> tr("mobile.work.speed_confirmed")
                "downgraded" -> tr("mobile.work.speed_downgraded")
                else -> return null
            }
            return WorkSpeed("$source·$status", state, scope)
        }

        fun fromExecution(execution: SummonJson?, fallback: WorkSpeed? = null): WorkSpeed? {
            if (execution == null) return null
            if (execution["speed_scope"] == SummonJson.Null && execution["speed_state"] == SummonJson.Null) return fallback
            return parse(execution["speed_scope"].string, execution["speed_state"].string)
        }
    }
}

internal data class ActiveBotStatus(
    val key: String,
    val bot: SummonBot?,
    val name: String,
    val status: String,
    val ref: SummonReference?,
    val speed: WorkSpeed? = null,
    val executionSpeed: WorkSpeed? = null,
    val startedAtMs: Long? = null,
    val waiting: Boolean = false,
) {
    val rowId: String get() = ref?.let { "${it.kind}:${it.id}" } ?: "bot:$key:${speed?.scope.orEmpty()}"
}

private fun formatLiveProgress(raw: String?): String {
    return raw?.takeIf { it.isNotBlank() } ?: tr("activity.processing")
}

internal data class ChatActivity(
    val roomExecutions: List<SummonJson>,
    val workingBotIDs: Set<String>,
    val activeBotItems: List<ActiveBotStatus>,
    val pendingInputExecutions: List<SummonJson>,
)

@Composable
internal fun ChatRoomContext.rememberActivity(): ChatActivity {
    val roomExecutions = store.executionsForRoom(roomID)
    val roomActivities = store.activitiesForRoom(roomID)
    val optimisticWork = store.optimisticWorkForRoom(roomID)
    val workingBotIDs = if (room?.isArchived == true) emptySet() else store.workingBotIDsForRoom(roomID)
    val current = store.liveStatusRoomID == roomID && store.isRoomOpen(roomID) && store.isConnected
    val live = room?.workState?.liveExecutions
    val activeBotItems = remember(activeStrings, roomID, current, roomActivities, room?.activities, live, room?.tasks, roomExecutions,
        store.bots, room?.members, room?.autoTitlePending, optimisticWork) {
        val executions = live?.filter { it["status"].string in LIVE_EXECUTION_STATUSES }
            ?: if (current) emptyList() else store.activeExecutionsForRoom(roomID)
        val finished = room?.tasks.orEmpty().filter { it.status == "completed" || it.status == "cancelled" }.map { it.id }.toSet()
        val byRef = mutableMapOf<SummonReference, SummonJson>()
        val ended = mutableSetOf<SummonReference>()
        if (current) {
            for (exec in live.orEmpty()) {
                val ref = SummonReference.parse(exec["execution_ref"]) ?: continue
                if (ref.kind != "session" && ref.kind != "conversation") continue
                if (exec["status"].string !in LIVE_EXECUTION_STATUSES || exec["task_id"].string in finished) {
                    ended += ref
                } else {
                    byRef[ref] = exec
                }
            }
        }
        val seen = mutableSetOf<SummonReference>()
        val items = mutableListOf<ActiveBotStatus>()
        for (activity in if (current) room?.activities.orEmpty() else roomActivities) {
            val bot = store.bot(activity.botId)
            if (bot?.isPaused == true) continue
            val ref = activity.executionRef?.takeIf { it.kind == "conversation" || it.kind == "session" }
            if (ref != null && !seen.add(ref)) continue
            val matched = ref?.let(byRef::get)
            // An activity can stand alone. Never splice two partial pairs together.
            val speed = when {
                !current || ref in ended -> null
                activity.speedScope != null || activity.speedState != null ->
                    WorkSpeed.parse(activity.speedScope?.string, activity.speedState?.string)
                else -> WorkSpeed.fromExecution(matched)
            }
            val name = bot?.name ?: store.name(activity.botId)
            items += ActiveBotStatus(
                activity.botId, bot, name, activity.uiHint.packProgress() ?: activity.text.ifBlank { tr("activity.processing") }, ref, speed,
                executionSpeed = WorkSpeed.fromExecution(matched, speed),
                startedAtMs = parseWorkIsoMillis(activity.startedAt ?: matched?.get("created_at")?.string),
                waiting = activity.phase == "waiting_input",
            )
        }
        for (exec in executions) {
            val botId = exec["execution_actor"]["id"].string ?: exec["bot_id"].string.orEmpty()
            val bot = botId.takeIf { it.isNotEmpty() }?.let { store.bot(it) }
            if (bot?.isPaused == true) continue
            val ref = SummonReference.parse(exec["execution_ref"])
            val key = botId.ifEmpty { ref?.id ?: exec.pretty }
            if (ref != null && !seen.add(ref)) continue
            val speed = WorkSpeed.fromExecution(ref?.let(byRef::get))
            val name = bot?.name ?: if (botId.isEmpty()) tr("mobile.work.session_fallback") else store.name(botId)
            val rawStatus = exec["status"].stringValue
            val status = when (rawStatus) {
                "needs_input", "awaiting_input" -> {
                    val waiting = exec["waiting_summary"].string?.trim().orEmpty()
                    exec.pendingApprovalText() ?: if (waiting.isEmpty()) tr("activity.waiting_input") else tr("activity.waiting_input_detail", "detail" to waiting)
                }
                else -> exec["ui_hint"].packProgress() ?: formatLiveProgress(exec["live_progress"].string ?: exec["work_summary"].string)
            }
            items += ActiveBotStatus(
                key, bot, name, status, ref, speed,
                executionSpeed = speed,
                startedAtMs = parseWorkIsoMillis(exec["created_at"].string),
                waiting = rawStatus == "needs_input" || rawStatus == "awaiting_input",
            )
        }
        if (items.isEmpty() && optimisticWork != null) {
            val bot = store.bot(optimisticWork.botId)
            val name = bot?.name ?: store.name(optimisticWork.botId)
            val status = if (room?.autoTitlePending == true) tr("mobile.work.waiting_bot_title") else tr("mobile.work.waiting_bot_reply")
            items += ActiveBotStatus(optimisticWork.botId, bot, name, status, null)
        }
        items
    }
    val pendingInputExecutions = roomExecutions.filter { it["status"].stringValue in setOf("needs_input", "awaiting_input") }
    return ChatActivity(roomExecutions, workingBotIDs, activeBotItems, pendingInputExecutions)
}

internal data class ActivityTicker(
    val displayedTickerItem: ActiveBotStatus?,
    val completingTickerItem: ActiveBotStatus?,
    val safeActivityIndex: Int,
)

@Composable
internal fun ChatRoomContext.rememberTicker(activity: ChatActivity): ActivityTicker {
    val activeBotItems = activity.activeBotItems
    val workingBotIDs = activity.workingBotIDs
    val safeActivityIndex = if (activeBotItems.isEmpty()) 0 else ui.activityTickerIndex % activeBotItems.size
    val nextTickerItem = activeBotItems.getOrNull(safeActivityIndex).takeIf { roomTasks.isEmpty() && roomWorkState == null }
    val nextWorkingTickerItem = nextTickerItem?.takeIf { workingBotIDs.contains(it.key) }
    val latestWorkingTickerItem by rememberUpdatedState(nextWorkingTickerItem)
    val finishingCandidate = ui.lastWorkingTickerItem?.takeIf {
        roomTasks.isEmpty() && roomWorkState == null && !workingBotIDs.contains(it.key) && it.bot != null
    }
    val avatarContext = LocalContext.current
    val tickerMotionEnabled = paperAnimationEnabled()
    val tickerCompletionDuration = if (tickerMotionEnabled) {
        finishingCandidate?.bot?.let { PaperLibrary.completionDuration(avatarContext, it.resolvedAvatar.shape) }
    } else null
    val completingTickerItem = finishingCandidate?.takeIf { tickerCompletionDuration != null }
    val displayedTickerItem = completingTickerItem ?: nextTickerItem
    SideEffect {
        if (completingTickerItem == null) ui.lastWorkingTickerItem = nextWorkingTickerItem
    }
    LaunchedEffect(completingTickerItem?.key, tickerCompletionDuration) {
        if (tickerCompletionDuration == null) return@LaunchedEffect
        delay((tickerCompletionDuration * 1000).toLong())
        ui.lastWorkingTickerItem = latestWorkingTickerItem
    }
    return ActivityTicker(displayedTickerItem, completingTickerItem, safeActivityIndex)
}

@Composable
internal fun ChatRoomContext.ExecutionDrawer(
    activity: ChatActivity,
    visibleMessages: List<SummonMessage>,
    listState: LazyListState,
    modifier: Modifier,
) {
    val roomExecutions = activity.roomExecutions
    val activeBotItems = activity.activeBotItems
    AnimatedVisibility(
        visible = ui.executionsExpanded,
        modifier = modifier,
        enter = fadeIn() + slideInVertically { it / 2 },
        exit = fadeOut(),
    ) {
        WorkPanelDrawer(
            store = store,
            roomTasks = roomTasks,
            workState = roomWorkState,
            roomExecutions = roomExecutions,
            activeBotItems = activeBotItems,
            onJumpPrompt = { msgId ->
                ui.executionsExpanded = false
                val index = visibleMessages.indexOfFirst { it.id == msgId }
                if (index >= 0) {
                    viewport.nearBottom = false
                    scope.launch { listState.animateScrollToItem(index + if (store.canLoadOlder(roomID)) 1 else 0) }
                }
            },
            onCancelTask = { task -> ui.confirmStopTask = task },
            onStopRoom = {
                ui.stopRoomPauseWakeups = true
                ui.confirmStopRoom = true
            },
            onApproveGate = { task ->
                scope.launch {
                    runCatching {
                        store.approveRoomGate(
                            roomID,
                            task.id,
                            gateId = task.gate?.gateId,
                            goalRevision = task.goalRevision,
                            revision = task.revision,
                            stageId = task.gate?.stageId,
                        )
                    }.onFailure { ui.localError = it.localizedMessage }
                }
            },
            onResumeTask = { task ->
                scope.launch {
                    runCatching {
                        store.resumeRoomTask(
                            roomID,
                            task.id,
                            goalRevision = task.goalRevision,
                            revision = task.revision,
                        )
                    }.onFailure { ui.localError = it.localizedMessage }
                }
            },
            onPauseWakeup = { wakeup ->
                scope.launch {
                    runCatching { store.pauseRoomWakeup(roomID, wakeup) }
                        .onFailure { ui.localError = it.localizedMessage }
                }
            },
        )
    }
}

@Composable
internal fun ChatRoomContext.ActivityBand(activeBotItems: List<ActiveBotStatus>, ticker: ActivityTicker) {
    val (displayedTickerItem, completingTickerItem, safeActivityIndex) = ticker
    val workSummary = roomWorkState?.summary
    val speeds = activeBotItems.filter { it.speed != null }
    // The aggregate summary has no execution identity. Give it its own turn.
    val includeSummary = workSummary?.visible == true && (speeds.isEmpty() || roomTasks.isNotEmpty() ||
        !workSummary.live || speeds.size < activeBotItems.size || speeds.any { it.startedAtMs == null })
    val count = speeds.size + if (includeSummary) 1 else 0
    val rotationCount = if (count > 0) count else activeBotItems.size
    val speedItem = if (count > 0) speeds.getOrNull(ui.activityTickerIndex % count) else null
    // A turn can change without changing the member list. Progress and speed labels can update in place.
    val turns = activeBotItems.map { Triple(it.ref, it.startedAtMs, it.speed?.scope) }
    key(roomID, turns, includeSummary) {
        LaunchedEffect(activeBotItems.map { it.key }) {
            if (ui.activityTickerIndex >= rotationCount) ui.activityTickerIndex = 0
            if (rotationCount > 1) {
                while (true) {
                    delay(3200)
                    ui.activityTickerIndex = (ui.activityTickerIndex + 1) % rotationCount
                }
            }
        }
    }
    AnimatedVisibility(
        visible = count > 0 || (roomWorkState == null && displayedTickerItem != null),
        enter = fadeIn() + slideInVertically { it / 2 },
        exit = fadeOut(),
    ) {
        if (count > 0) {
            WorkStatusBand(
                summary = workSummary.takeIf { speedItem == null },
                item = speedItem,
                expanded = ui.executionsExpanded,
                onToggle = { ui.executionsExpanded = !ui.executionsExpanded },
            )
        } else if (displayedTickerItem != null) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .clickable { ui.executionsExpanded = !ui.executionsExpanded }
                    .padding(horizontal = 4.dp, vertical = 2.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                AnimatedContent(
                    targetState = displayedTickerItem,
                    contentKey = { it.rowId },
                    transitionSpec = {
                        (slideInVertically { it } + fadeIn()) togetherWith (slideOutVertically { -it } + fadeOut())
                    },
                    label = "botActivityTicker",
                    modifier = Modifier.weight(1f),
                ) { item ->
                    BotWorkingIndicator(
                        item.bot,
                        item.name,
                        if (item.key == completingTickerItem?.key) "" else item.status,
                        motion = workMotion(item.key),
                    )
                }
                if (completingTickerItem == null && activeBotItems.size > 1) {
                    Text(
                        "${safeActivityIndex + 1}/${activeBotItems.size}",
                        style = MaterialTheme.typography.labelSmall,
                        color = palette.textSecondary,
                    )
                }
                Icon(
                    if (ui.executionsExpanded) Icons.Filled.ExpandLess else Icons.Filled.ExpandMore,
                    if (ui.executionsExpanded) tr("mobile.work.collapse_executions_a11y") else tr("mobile.work.expand_executions_a11y"),
                    tint = palette.textSecondary,
                    modifier = Modifier.size(16.dp),
                )
            }
        }
    }
}

@Composable
internal fun ChatRoomContext.SuspendedRuns(onOpenModels: () -> Unit) {
    val roomSuspendedRuns = store.suspendedRunsForRoom(roomID)
    if (roomSuspendedRuns.isNotEmpty()) {
        val latestByBot = linkedMapOf<String, SummonJson>()
        roomSuspendedRuns.forEach { run -> latestByBot[run["bot_id"].stringValue] = run }
        Column(
            Modifier.fillMaxWidth().padding(horizontal = 14.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            latestByBot.values.forEach { run ->
                val botName = store.name(run["bot_id"].stringValue)
                val errCode = run["error"]["code"].stringValue
                val isAuth = errCode == "auth_expired"
                val isQuota = errCode == "quota_exhausted"
                val isModelConfig = errCode == "connection_unconfigured" || errCode == "connection_forbidden" || errCode == "model_binding_changed"
                val summary = when (errCode) {
                    "auth_expired" -> tr("mobile.failure.auth_expired")
                    "quota_exhausted" -> tr("mobile.failure.quota_exhausted")
                    "connection_unconfigured", "connection_forbidden", "model_binding_changed" -> tr("mobile.failure.config_unavailable")
                    "context_limit" -> tr("mobile.failure.context_limit")
                    "room_summary_incomplete", "session_summary_incomplete" -> tr("mobile.failure.summary_incomplete")
                    "model_transport_interrupted" -> tr("mobile.failure.transport_interrupted")
                    "provider_request_rejected" -> tr("mobile.failure.provider_rejected")
                    "model_response_incomplete" -> tr("mobile.failure.response_incomplete")
                    else -> tr("mobile.failure.default")
                }
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = palette.warn.copy(alpha = 0.1f),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(
                        Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text("$botName · $summary", style = MaterialTheme.typography.labelSmall, color = palette.warn, modifier = Modifier.weight(1f))
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            val convId = run["conversation_id"].string
                            if (isAuth) {
                                TextButton(onClick = onOpenModels) { Text(tr("mobile.failure.relogin")) }
                            } else if (isQuota || isModelConfig) {
                                TextButton(onClick = onOpenModels) { Text(tr("mobile.failure.switch_model")) }
                            } else if (convId != null) {
                                TextButton(onClick = {
                                    scope.launch {
                                        runCatching { store.retrySuspendedRun(convId, run["run_id"].string) }
                                            .onSuccess { ui.localError = null }
                                            .onFailure { ui.localError = it.localizedMessage }
                                    }
                                }) { Text(tr("common.retry")) }
                            }
                            TextButton(onClick = {
                                scope.launch {
                                    runCatching { store.dismissSuspendedRun(roomID, run["bot_id"].string, run["run_id"].string) }
                                        .onSuccess { ui.localError = null }
                                        .onFailure { ui.localError = it.localizedMessage }
                                }
                            }) { Text(tr("mobile.failure.ignore"), color = palette.textSecondary) }
                        }
                    }
                }
            }
        }
    }
}
