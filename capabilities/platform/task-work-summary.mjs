import { cleanDisplayText, cleanText, formatShortQuiet, quantizeSilentMs, WORK_QUIET_THRESHOLD_MS } from './task-display.mjs';

export function emptyWorkSummary() {
  return { visible: false, tone: 'idle', live: false, title: '', progress: '', detail: '', started_at: null, silent_ms: 0, rail_pct: null };
}

function visibleSummary({ title, detail, ui_hint, tone = 'warn', live = false, startedAt = null, silentMs = 0, progress = '', railPct = null }) {
  return {
    visible: true,
    tone,
    live,
    title: cleanText(title, 60),
    progress,
    detail: cleanDisplayText(detail, 90),
    ...(ui_hint ? { ui_hint } : {}),
    started_at: startedAt,
    silent_ms: quantizeSilentMs(silentMs),
    rail_pct: railPct,
  };
}

function goalProgressOf(goal) {
  if (!goal) return { progress: '', railPct: null };
  const steps = Array.isArray(goal.steps) ? goal.steps : [];
  const total = steps.length > 0 ? steps.length : (goal.progress?.total ?? 0);
  if (total > 1) {
    const done = steps.length > 0
      ? steps.filter(s => s.status === 'done').length
      : (goal.progress?.done ?? 0);
    const inProgress = steps.length > 0
      ? steps.filter(s => s.status === 'in_progress').length
      : (goal.progress?.in_progress ?? 0);
    const blocked = steps.length > 0
      ? steps.filter(s => s.status === 'blocked').length
      : (goal.progress?.blocked ?? 0);
    const waiting = steps.length > 0
      ? steps.filter(s => s.status === 'waiting').length
      : (goal.progress?.waiting ?? 0);
    const skipped = steps.length > 0
      ? steps.filter(s => s.status === 'skipped').length
      : (goal.progress?.skipped ?? 0);
    const parts = [`已完成 ${done}/${total}`];
    if (goal.status !== 'completed') {
      if (inProgress > 0) parts.push(`进行中 ${inProgress}`);
      if (blocked > 0) parts.push(`阻断 ${blocked}`);
      else if (waiting > 0 && inProgress === 0) parts.push(`等待 ${waiting}`);
    }
    if (skipped > 0) parts.push(`跳过 ${skipped}`);
    return {
      progress: parts.join(' · '),
      railPct: Math.round((done / total) * 100),
    };
  }
  if (goal.gate?.total) {
    const cur = Math.min(goal.gate.total, goal.gate.current ?? 0);
    return {
      progress: `${cur}/${goal.gate.total}`,
      railPct: Math.round((cur / goal.gate.total) * 100),
    };
  }
  return { progress: '', railPct: goal.status === 'completed' ? 100 : null };
}

function waitingForInput(execution) {
  return ['needs_input', 'awaiting_input'].includes(execution.status);
}

function untrackedSummary(displayed, liveExecutions, activities, actorLabel, liveSilenceInfo) {
  const execution = displayed[0] || liveExecutions[0] || null;
  const activity = activities[0] || null;
  const botId = execution?.execution_actor?.id || execution?.bot_id || activity?.bot_id || null;
  const botName = botId ? (actorLabel(botId) || botId) : '执行中';
  const silence = execution?.execution_ref?.id ? liveSilenceInfo(execution.execution_ref.id) : null;
  const silentMs = silence?.silentMs ?? 0;
  const quiet = execution && silentMs >= WORK_QUIET_THRESHOLD_MS && !activities.length;
  const waiting = execution && waitingForInput(execution);
  const live = !waiting && !quiet;
  const detail = waiting
    ? (execution.waiting_reason || '等待处理')
    : quiet
      ? formatShortQuiet(silentMs)
      : (execution?.work_summary || execution?.live_progress || activity?.text || '处理中');
  const startedAt = Date.parse(execution?.created_at || activity?.started_at || 0) || Date.now();
  return visibleSummary({
    title: displayed.length > 1 ? `${displayed.length} 项进行中` : botName,
    detail,
    ui_hint: live && !execution?.work_summary && (execution?.live_progress ? execution.ui_hint : activity?.ui_hint),
    tone: live ? 'ok' : 'warn',
    live,
    startedAt: live ? startedAt : null,
    silentMs,
  });
}

function actorDetail(actorLabel, botId, text) {
  const name = botId ? actorLabel(botId) : '';
  return name && !text.startsWith(name) ? `${name} · ${text}` : text;
}

function workingDetail(task, execution, activity, actorLabel) {
  const updated = Date.parse(task.live_summary_updated_at || 0) || 0;
  const latestSession = task.liveness?.latest_session_started_ms || 0;
  const fresh = task.live_summary_scope === 'task' && updated >= latestSession;
  const multipleSessions = (task.liveness?.live_sessions || []).filter(s => s.is_heavy).length > 1;

  // A task-wide synthesis must never be attributed to a single actor.
  if ((fresh || multipleSessions) && task.live_summary) return { detail: task.live_summary };
  if (task.liveness?.active_bot_id && task.liveness?.activity_text) {
    const { active_bot_id, activity_text } = task.liveness;
    return {
      detail: active_bot_id === 'user' ? activity_text : actorDetail(actorLabel, active_bot_id, activity_text),
      ui_hint: task.liveness.ui_hint,
    };
  }
  if (execution) {
    const text = cleanDisplayText(execution.work_summary || execution.live_progress || '运行中', 80);
    return {
      detail: actorDetail(actorLabel, execution.execution_actor?.id || execution.bot_id, text),
      ui_hint: !execution.work_summary && execution.live_progress && execution.ui_hint,
    };
  }
  if (task.live_summary) return { detail: task.live_summary };
  if (activity) return {
    detail: actorDetail(actorLabel, activity.bot_id, cleanDisplayText(activity.text || '处理中', 80)),
    ui_hint: activity.ui_hint,
  };
  return { detail: task.progress?.current_step_title || '推进中' };
}

function workingSummary(primary, activeCount, execution, activity, actorLabel) {
  const progress = activeCount > 1 ? {} : goalProgressOf(primary);
  const { detail, ui_hint } = workingDetail(primary, execution, activity, actorLabel);
  const startedAt = Date.parse(
    execution?.created_at || primary.liveness?.live_sessions?.[0]?.started_at || primary.created_at || 0,
  ) || null;
  return visibleSummary({
    title: activeCount > 1 ? `${activeCount} 条主线并行` : primary.title,
    detail, ui_hint, tone: 'ok', live: true, startedAt, ...progress,
  });
}

function idleTaskSummary(primary, activeCount) {
  const progress = activeCount > 1 ? {} : goalProgressOf(primary);
  const title = primary.title;
  if (primary.status === 'completed') {
    return visibleSummary({ title, detail: '已完成', tone: 'ok', ...progress });
  }
  if (primary.status === 'waiting') {
    return visibleSummary({ title, detail: primary.waiting_reason || '等待中', ...progress });
  }
  const silentMs = primary.liveness?.silent_ms || WORK_QUIET_THRESHOLD_MS;
  const quietText = formatShortQuiet(silentMs);
  const detail = primary.audit_count > 0 ? `${quietText} · 核实中` : quietText;
  return visibleSummary({ title, detail, silentMs, ...progress });
}

export function summarizeRoomWork({ tasks, liveExecutions, activities, openPrompts, actorLabel, liveSilenceInfo }) {
  const visibleTasks = tasks.filter(t => t && t.status !== 'cancelled');
  const substantiveActs = (activities || []).filter(a => a.phase !== 'fast_read');
  const sessions = (liveExecutions || []).filter(e => e.execution_ref?.kind === 'session');
  const heavy = sessions.filter(e => e.is_heavy);
  const displayed = heavy.length ? heavy : sessions;

  if (!visibleTasks.length && !sessions.length && !substantiveActs.length && !openPrompts.length) {
    return emptyWorkSummary();
  }

  const activeGoals = visibleTasks.filter(t => t.status === 'active');
  const locked = visibleTasks.find(t => t.gate?.locked);
  if (locked) {
    return visibleSummary({
      title: locked.title,
      detail: locked.gate.reason || locked.waiting_reason || '已完成当前阶段，等你确认',
      ...goalProgressOf(locked),
    });
  }
  if (openPrompts.length) {
    const primary = activeGoals[0] || visibleTasks[0];
    const prompt = openPrompts[0];
    const multiple = activeGoals.length > 1;
    return visibleSummary({
      title: multiple ? `${activeGoals.length} 条主线进行中` : (primary?.title || prompt.sender_name || '等你确认'),
      detail: prompt.title || prompt.preview || '等你确认',
      ...goalProgressOf(multiple ? null : primary),
    });
  }
  if (!visibleTasks.length) {
    return untrackedSummary(displayed, liveExecutions, substantiveActs, actorLabel, liveSilenceInfo);
  }

  const primaryDisplayed = displayed.filter(e => !e.internal_deep_discuss);
  const primaryActs = substantiveActs.filter(a => !a.internal_deep_discuss);
  const workingExecs = primaryDisplayed.filter(execution => {
    if (waitingForInput(execution)) return false;
    const silence = liveSilenceInfo(execution.execution_ref?.id);
    return !silence || silence.silentMs < WORK_QUIET_THRESHOLD_MS;
  });
  const workingTask = visibleTasks.find(t => t.liveness?.state === 'working');
  if (workingTask || workingExecs.length || primaryActs.length) {
    const primary = workingTask || activeGoals[0] || visibleTasks[0];
    return workingSummary(primary, activeGoals.length, workingExecs[0], primaryActs[0], actorLabel);
  }
  return idleTaskSummary(visibleTasks[0], activeGoals.length);
}
