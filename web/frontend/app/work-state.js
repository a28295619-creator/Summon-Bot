import { approvalQuestion, packProgress } from './ui-hints.js';
import { t } from './i18n.js';
import { nameOf } from './identity.js';
import { composerKey, isArchivedRoom, isBotPaused, roomBotById, ui } from './state.js';

export const LIVE_EXEC_STATUSES = new Set(['opening', 'running', 'submitted', 'waiting', 'queued', 'needs_input', 'awaiting_input']);

function cleanLiveDetail(raw) {
  const cleaned = String(raw || '').replace(/\s+/g, ' ').trim().replace(/[。！？!?,，；;…\.]+$/u, '');
  return cleaned || null;
}

function formatLiveStatusText(raw) {
  return cleanLiveDetail(raw) || t('activity.processing');
}

export const WORK_QUIET_THRESHOLD_MS = 75000;
export const WORK_PHASE_RANK = { waiting_input: 5, session: 4, tool: 3, thinking: 2, waiting_return: 2, planned: 1, fast_read: 0 };

const ENGINE_SHORT_NAMES = {
  codex: 'Codex',
  'claude-code': 'Claude Code',
  agy: 'AGY',
  opencode: 'OpenCode',
  'grok-build': 'Grok Build',
  pi: 'Pi',
};

export function formatEngineShortName(engine) {
  const key = String(engine || '').trim();
  if (!key) return '';
  return ENGINE_SHORT_NAMES[key.toLowerCase()] || key;
}

export function formatLivePhaseLabel(item, { ellipsis = false } = {}) {
  const phase = item?.phase || 'thinking';
  const suffix = ellipsis ? '…' : '';
  if (phase === 'waiting_input') return `${t('activity.awaiting_reply')}${suffix}`;
  if (phase === 'session') {
    const rawEngine = String(item?.engine || '').trim().toLowerCase();
    if (rawEngine === 'exec') return `${t('activity.running_command')}${suffix}`;
    const eng = formatEngineShortName(item?.engine);
    return `${eng ? t('activity.waiting_engine', { engine: eng }) : t('activity.waiting_engine_generic')}${suffix}`;
  }
  if (phase === 'tool') return `${t('activity.running_tool')}${suffix}`;
  if (phase === 'waiting_return') return `${t('activity.waiting_task')}${suffix}`;
  return `${t('activity.thinking')}${suffix}`;
}

export function formatLivePrimaryText(item, { ellipsis = false } = {}) {
  if (item?.approvalLabel || item?.progressLabel) return item.approvalLabel || item.progressLabel;
  const detail = cleanLiveDetail(item?.detail || item?.workSummary);
  if (detail) return detail;
  return formatLivePhaseLabel(item, { ellipsis });
}

function classifyExecutionItem(exec) {
  const needsInput = ['needs_input', 'awaiting_input'].includes(exec.status);
  if (needsInput) {
    const req = exec.pending_requests?.[0];
    const q = req?.question;
    const approvalLabel = approvalQuestion(req);
    const detail = approvalLabel ?? (q ? t('activity.waiting_input_detail', { detail: q }) : null);
    return {
      phase: 'waiting_input',
      approvalLabel,
      engine: exec.engine || null,
      detail,
      rawProgress: req?.question || '',
      text: detail || t('activity.waiting_input'),
    };
  }
  const isConversation = exec.execution_ref?.kind === 'conversation' || exec.kind === 'conversation';
  if (isConversation) {
    const isWaiting = exec.status === 'waiting';
    const detail = packProgress(exec) || cleanLiveDetail(exec.live_progress);
    return {
      phase: isWaiting ? 'waiting_return' : 'thinking',
      engine: null,
      detail,
      rawProgress: exec.live_progress || '',
      text: detail || (isWaiting ? t('activity.waiting_task') : t('activity.thinking')),
    };
  }
  const detail = packProgress(exec) || cleanLiveDetail(exec.live_progress || exec.work_summary);
  return {
    phase: 'session',
    engine: exec.engine || null,
    detail,
    rawProgress: exec.live_progress || exec.work_summary || '',
    text: detail || t('activity.running_task'),
  };
}

function sortLiveExecutions(execs) {
  return [...(execs || [])].sort((a, b) => {
    const aConv = (a?.execution_ref?.kind === 'conversation' || a?.kind === 'conversation') ? 1 : 0;
    const bConv = (b?.execution_ref?.kind === 'conversation' || b?.kind === 'conversation') ? 1 : 0;
    return aConv - bConv;
  });
}

export function parseTimestampMs(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const parsed = Date.parse(value || '');
  return Number.isFinite(parsed) ? parsed : 0;
}

export function formatElapsedClock(ms) {
  const totalSec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatQuietDuration(ms) {
  const totalSec = Math.max(1, Math.floor((Number(ms) || 0) / 1000));
  if (totalSec < 60) return t('time.seconds', { count: totalSec });
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return secs ? t('time.minutes_seconds', { minutes: mins, seconds: secs }) : t('time.minutes', { count: mins });
}

export function collectRoomActivityItems(room, members) {
  const seen = new Set(), items = [];
  const execs = sortLiveExecutions(ui.roomExecutions || []);
  const engineByRefId = new Map();
  for (const exec of execs) {
    const refId = exec?.execution_ref?.id || exec?.id;
    if (refId && exec?.engine) engineByRefId.set(refId, exec.engine);
  }
  for (const act of ui.roomActivities || []) {
    const botId = act.bot_id;
    if (!botId || !roomBotById(room, botId) || seen.has(botId)) continue;
    seen.add(botId);
    const refId = act.execution_ref?.id;
    const progress = packProgress(act);
    const detail = progress || cleanLiveDetail(act.detail) || cleanLiveDetail(act.work_summary) || (!('detail' in act) ? cleanLiveDetail(act.text) : null);
    items.push({
      botId,
      name: roomBotById(room, botId)?.name || botId,
      text: progress || formatLiveStatusText(act.text),
      rawProgress: act.text || act.detail || '',
      detail,
      progressLabel: progress,
      workSummary: act.work_summary || null,
      phase: act.phase || 'thinking',
      engine: act.engine || (refId ? engineByRefId.get(refId) || null : null),
      ref: act.execution_ref || null,
      startedAt: parseTimestampMs(act.started_at),
      updatedAt: parseTimestampMs(act.updated_at || act.started_at),
    });
  }
  for (const exec of execs) {
    if (!LIVE_EXEC_STATUSES.has(exec.status)) continue;
    const botId = exec.execution_actor?.id || exec.bot_id;
    if (!botId || !roomBotById(room, botId) || seen.has(botId)) continue;
    seen.add(botId);
    const meta = classifyExecutionItem(exec);
    items.push({
      botId,
      name: roomBotById(room, botId)?.name || botId,
      text: meta.text,
      rawProgress: meta.rawProgress || '',
      detail: meta.detail,
      approvalLabel: meta.approvalLabel,
      progressLabel: packProgress(exec),
      workSummary: exec.work_summary || null,
      phase: meta.phase,
      engine: meta.engine,
      ref: exec.execution_ref,
      startedAt: parseTimestampMs(exec.created_at),
      updatedAt: parseTimestampMs(exec.updated_at || exec.created_at),
    });
  }
  if (!items.length && room?.id) {
    const opt = ui.optimisticRoomWork?.[room.id];
    if (opt && Date.now() - opt.startedAt <= 12000 && roomBotById(room, opt.botId)) {
      const namingText = t('activity.naming_room');
      items.push({
        botId: opt.botId,
        name: nameOf(opt.botId),
        text: room.auto_title_pending ? namingText : t('web.work_state.working_now'),
        rawProgress: room.auto_title_pending ? 'auto_title_pending' : 'optimistic_work',
        detail: room.auto_title_pending ? namingText : null,
        workSummary: null,
        phase: 'thinking',
        engine: null,
        ref: null,
        startedAt: opt.startedAt,
        updatedAt: opt.startedAt,
      });
    }
  }
  return items;
}

function workBatchCounts(executions, startedAt) {
  const burstExecs = executions.filter(e => {
    if (LIVE_EXEC_STATUSES.has(e.status)) return true;
    const created = parseTimestampMs(e.created_at);
    const updated = parseTimestampMs(e.updated_at || e.created_at);
    return (created >= startedAt - 10000) || (updated >= startedAt);
  });
  const liveCount = burstExecs.filter(e => LIVE_EXEC_STATUSES.has(e.status)).length;
  const doneCount = burstExecs.filter(e => ['completed', 'failed', 'cancelled', 'stopped'].includes(e.status)).length;
  const totalCount = liveCount + doneCount;
  return { liveCount, doneCount, totalCount };
}

function updateRoomWorkEpoch(roomId, items) {
  const nowMs = Date.now();
  const prev = ui.roomWorkEpoch[roomId];
  const liveExecutions = (ui.roomExecutions || []).filter(e => LIVE_EXEC_STATUSES.has(e.status));
  const candidateStarts = [
    prev?.startedAt || 0,
    ...items.map(it => it.startedAt),
    ...liveExecutions.map(e => parseTimestampMs(e.created_at)),
  ].filter(ts => ts > 0 && ts <= nowMs + 60000);
  const startedAt = candidateStarts.length ? Math.min(...candidateStarts) : nowMs;

  const signatureText = items.map(it => `${it.botId}:${it.phase}:${it.engine || ''}:${it.rawProgress || ''}:${it.workSummary || ''}`).join('|');
  const candidateUpdates = [
    prev?.lastUpdateAt || 0,
    ...items.map(it => it.updatedAt),
    ...liveExecutions.map(e => parseTimestampMs(e.updated_at || e.created_at)),
  ].filter(ts => ts > 0 && ts <= nowMs + 60000);
  let lastUpdateAt = candidateUpdates.length ? Math.max(...candidateUpdates) : startedAt;
  if (!prev || prev.signatureText !== signatureText) {
    lastUpdateAt = Math.max(lastUpdateAt, nowMs);
  }

  const { liveCount, doneCount, totalCount } = workBatchCounts(ui.roomExecutions || [], startedAt);
  const prevTotal = prev?.totalCount || 0;
  const prevDone = prev?.doneCount || 0;
  if (totalCount !== prevTotal || doneCount !== prevDone) {
    lastUpdateAt = Math.max(lastUpdateAt, nowMs);
  }

  const hasWaitingInput = items.some(it => it.phase === 'waiting_input');
  const elapsedMs = Math.max(0, nowMs - startedAt);
  const quietMs = Math.max(0, nowMs - lastUpdateAt);
  const isQuiet = !hasWaitingInput && quietMs >= WORK_QUIET_THRESHOLD_MS;

  ui.roomWorkEpoch[roomId] = {
    startedAt,
    lastUpdateAt,
    signatureText,
    totalCount,
    doneCount,
    wasQuiet: isQuiet,
  };
  return { startedAt, lastUpdateAt, elapsedMs, quietMs, hasWaitingInput, isQuiet, liveCount, doneCount, totalCount };
}

export function summarizeRoomWork(room, items) {
  if (!room?.id) return null;
  if (!items.length) {
    delete ui.roomWorkEpoch[room.id];
    return null;
  }
  const { startedAt, lastUpdateAt, elapsedMs, quietMs, hasWaitingInput, isQuiet, liveCount, doneCount, totalCount } =
    updateRoomWorkEpoch(room.id, items);
  const ranked = [...items].sort((a, b) => (WORK_PHASE_RANK[b.phase] ?? 1) - (WORK_PHASE_RANK[a.phase] ?? 1));
  const primary = ranked[0];
  const substantive = ranked.filter(it => it.phase !== 'fast_read');
  const displayItems = substantive.length ? substantive : ranked;
  const actorLabel = displayItems.length > 1
    ? t('activity.actor_group', { name: primary.name, count: displayItems.length })
    : primary.name;
  const headerText = hasWaitingInput
    ? t('activity.waiting_input')
    : isQuiet
      ? t('activity.member_waiting_response', { name: primary.name })
      : displayItems.length > 1
        ? t('activity.members_working', { count: displayItems.length })
        : t('activity.member_working', { name: primary.name });
  const batchText = totalCount >= 2
    ? (doneCount > 0 ? `${doneCount} / ${totalCount}` : t('activity.parallel_count', { count: liveCount }))
    : '';
  const progressPct = totalCount >= 3 && doneCount > 0
    ? Math.max(6, Math.min(96, Math.round((doneCount / totalCount) * 100)))
    : null;

  return {
    primary,
    items: displayItems,
    startedAt,
    lastUpdateAt,
    elapsedMs,
    quietMs,
    hasWaitingInput,
    isQuiet,
    actorLabel,
    headerText,
    batchText,
    progressPct,
    liveCount,
    doneCount,
    totalCount,
  };
}

export function currentRoomWorkState(room) {
  if (!room?.id) return null;
  if (ui.roomId === room.id && ui.roomWorkState && ui.roomWorkState._roomId === room.id) return ui.roomWorkState;
  return room.work_state || null;
}

export function currentRoomTasks(room) {
  if (!room?.id) return [];
  const ws = currentRoomWorkState(room);
  if (ws && Array.isArray(ws.tasks)) {
    return ws.tasks.filter(task => task && task.status !== 'cancelled');
  }
  const raw = (ui.roomId === room.id && Array.isArray(ui.roomTasks))
    ? ui.roomTasks
    : (Array.isArray(room.tasks) ? room.tasks : []);
  return raw.filter(task => task && task.status !== 'cancelled');
}

export function selectedRoomTask(room) {
  const tasks = currentRoomTasks(room);
  if (!tasks.length) return null;
  const preferredId = ui.selectedTaskIdByRoom[composerKey(room.id)];
  if (preferredId) {
    const found = tasks.find(t => t.id === preferredId);
    if (found) return found;
  }
  return tasks[0];
}

export function roomLiveActivities(room) {
  if (!room?.id || isArchivedRoom(room)) return [];
  const hub = window.SummonHub;
  const activeNodeId = hub?.state?.activeNodeId || '';
  const sameNode = !room._nodeId || room._nodeId === activeNodeId;
  if (sameNode && room.id === ui.roomId && ui.view === 'chat' && !ui.creatingRoom) {
    const members = (room.members || []).filter(id => id !== 'user').map(id => roomBotById(room, id)).filter(Boolean);
    return collectRoomActivityItems(room, members);
  }
  const seen = new Set(), items = [];
  const execs = sortLiveExecutions(room.work_state?.live_executions || []);
  const engineByRefId = new Map();
  for (const exec of execs) {
    const refId = exec?.execution_ref?.id || exec?.id;
    if (refId && exec?.engine) engineByRefId.set(refId, exec.engine);
  }
  for (const act of room.activities || []) {
    const botId = act.bot_id;
    if (!botId || !roomBotById(room, botId)) continue;
    if (seen.has(botId)) continue;
    seen.add(botId);
    const refId = act.execution_ref?.id;
    const progress = packProgress(act);
    const detail = progress || cleanLiveDetail(act.detail) || cleanLiveDetail(act.work_summary) || (!('detail' in act) ? cleanLiveDetail(act.text) : null);
    items.push({
      botId,
      name: roomBotById(room, botId)?.name || botId,
      text: progress || formatLiveStatusText(act.text),
      rawProgress: act.text || act.detail || '',
      detail,
      progressLabel: progress,
      workSummary: act.work_summary || null,
      phase: act.phase || 'thinking',
      engine: act.engine || (refId ? engineByRefId.get(refId) || null : null),
      ref: act.execution_ref || null,
      startedAt: parseTimestampMs(act.started_at),
      updatedAt: parseTimestampMs(act.updated_at || act.started_at),
    });
  }
  for (const exec of execs) {
    if (!LIVE_EXEC_STATUSES.has(exec.status)) continue;
    const rawBotId = exec.execution_actor?.id || exec.bot_id || '';
    const key = rawBotId || exec.id || exec.execution_ref?.id;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const knownBot = Boolean(rawBotId && roomBotById(room, rawBotId));
    const meta = classifyExecutionItem(exec);
    items.push({
      botId: knownBot ? rawBotId : null,
      name: knownBot ? (roomBotById(room, rawBotId).name || rawBotId) : (exec.execution_actor?.name || formatEngineShortName(exec.engine) || t('web.work_state.engine_fallback')),
      text: meta.text,
      rawProgress: meta.rawProgress || '',
      detail: meta.detail,
      approvalLabel: meta.approvalLabel,
      progressLabel: packProgress(exec),
      workSummary: exec.work_summary || null,
      phase: meta.phase,
      engine: meta.engine,
      ref: exec.execution_ref || null,
      startedAt: parseTimestampMs(exec.created_at),
      updatedAt: parseTimestampMs(exec.updated_at || exec.created_at),
    });
  }
  if (!items.length && room.work_state?.summary?.live) {
    const summary = room.work_state.summary;
    const summaryDetail = packProgress(summary) || cleanLiveDetail(summary.detail || summary.progress || summary.title);
    items.push({
      botId: null,
      name: summary.title || t('activity.working'),
      text: summaryDetail || t('activity.running_task'),
      rawProgress: summary.detail || summary.progress || summary.title || '',
      detail: summaryDetail,
      progressLabel: packProgress(summary),
      workSummary: summary.detail || summary.title || null,
      phase: 'session',
      engine: null,
      ref: null,
      startedAt: parseTimestampMs(summary.started_at),
      updatedAt: parseTimestampMs(summary.started_at),
    });
  }
  if (!items.length && sameNode) {
    const opt = ui.optimisticRoomWork?.[room.id];
    if (opt && Date.now() - opt.startedAt <= 12000 && roomBotById(room, opt.botId)) {
      const namingText = t('activity.naming_room');
      items.push({
        botId: opt.botId,
        name: nameOf(opt.botId),
        text: room.auto_title_pending ? namingText : t('web.work_state.working_now'),
        rawProgress: room.auto_title_pending ? 'auto_title_pending' : 'optimistic_work',
        detail: room.auto_title_pending ? namingText : null,
        workSummary: null,
        phase: 'thinking',
        engine: null,
        ref: null,
        startedAt: opt.startedAt,
        updatedAt: opt.startedAt,
      });
    }
  }
  return items;
}

export function roomWorkingBotIds(room) {
  const live = ui.streamConnected && !ui.connectionNotice;
  if (!live || !room?.id || isArchivedRoom(room)) return new Set();
  return new Set(roomLiveActivities(room).map(item => item.botId)
    .filter(id => id && !isBotPaused(roomBotById(room, id))));
}
