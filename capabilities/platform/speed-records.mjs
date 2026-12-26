import { isAcceleratedSpeed, normalizeSpeed } from '../models/inference-speed.mjs';

export const speedSettingRecords = 'inference-speed-settings';
export const speedAdviceRecords = 'inference-speed-advice';
export const speedTankStateRecords = 'inference-speed-tank-state';

export const LIVE_SESSION_STATUSES = new Set(['opening', 'running', 'submitted', 'waiting', 'queued', 'needs_input', 'awaiting_input']);

export function windowKeyOf(w) {
  const limitId = w?.limit_id ?? w?.limitId ?? 'default';
  const durationMinutes = w?.duration_minutes ?? w?.durationMinutes ?? 0;
  return `${limitId || 'default'}:${durationMinutes || 0}`;
}

export function cleanText(value, maxLen = 400) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function speedSettingId({ roomId, scopeKind = 'room_chat', taskId = null, sessionId = null, engineId = null }) {
  if (scopeKind === 'task_engine') {
    const anchor = taskId || sessionId || 'task';
    return `speed:task_engine:${roomId}:${anchor}:${engineId || 'codex'}`;
  }
  if (scopeKind === 'room_engine') {
    return `speed:room_engine:${roomId}:${engineId || 'codex'}`;
  }
  return `speed:room_chat:${roomId}`;
}

export function summarizeResetCredits(resetCredits) {
  if (!resetCredits || resetCredits.status !== 'known') {
    return { status: 'unknown', availableCount: null, credits: [], detailsComplete: false, checkedAt: null };
  }
  const credits = Array.isArray(resetCredits.credits) ? resetCredits.credits : [];
  return {
    status: 'known',
    availableCount: Number.isFinite(Number(resetCredits.availableCount)) ? Number(resetCredits.availableCount) : null,
    credits,
    detailsComplete: Boolean(resetCredits.detailsComplete),
    checkedAt: resetCredits.checkedAt || null,
  };
}

export function effectiveReportedWire(_protocol, _sentWireValue, reportedWireValue) {
  return typeof reportedWireValue === 'string' ? reportedWireValue.trim().toLowerCase() || null : null;
}

export function turnSpeedState(requestedSpeed, sentWireValue, reportedWireValue) {
  if (!isAcceleratedSpeed(requestedSpeed)) return null;
  const sent = normalizeSpeed(sentWireValue);
  const reported = normalizeSpeed(reportedWireValue);
  if (!isAcceleratedSpeed(sent)) return 'configured';
  if (reported === 'standard' || (requestedSpeed === 'ultrafast' && (sent === 'fast' || reported === 'fast'))) return 'downgraded';
  return isAcceleratedSpeed(reported) ? 'confirmed' : 'sent';
}

export function jobSpeedFields(job, roomId) {
  if (!job?.turnSpeed?.state || job.signal?.aborted || job.turnSpeed.roomId !== roomId
      || job.turnSpeed.cycle !== job.currentCycleEventIds) return {};
  return { speed_state: job.turnSpeed.state, speed_scope: job.conversation.session_id ? 'task' : 'chat' };
}

// Only the job/process currently owning this execution can supply its turn evidence.
export function liveSpeedFields(platform, roomId, target, record) {
  if (!roomId || !target?.id || record.authority_revoked || record.control?.state === 'paused') return {};
  const session = target.kind === 'session';
  if (session && (record.work_engine?.id || record.engine) === 'codex') {
    const live = platform.exec?.running?.get(target.id);
    if (!live || live.settled || live.stopping || live.pendingSpeed || live.engineSpeed?.roomId !== roomId) return {};
    if (record.latest_call_id && live.opId !== record.latest_call_id) return {};
    if (live.engineSpeed.taskId && live.engineSpeed.taskId !== record.task_id) return {};
    const state = turnSpeedState(live.engineSpeed.requestedSpeed, live.sentServiceTier, live.reportedServiceTier);
    return state ? { speed_state: state, speed_scope: 'task' } : {};
  }
  if (session && record.engine !== 'pi') return {};
  const job = platform.runtime?.active?.get(session ? record.conversation_id || target.id : target.id);
  if (session && job?.conversation.session_id !== target.id) return {};
  if (session && record.native?.run_id && job.runId !== record.native.run_id) return {};
  if (session && job.turnSpeed?.taskId && record.task_id !== job.turnSpeed.taskId) return {};
  return jobSpeedFields(job, roomId);
}

export function normalizeLastResultStatus(requestedSpeed, reportedSpeed, reportedWireValue, sentWireValue) {
  if (!reportedWireValue && !reportedSpeed) return 'unreported';
  if (isAcceleratedSpeed(requestedSpeed) && reportedSpeed === 'standard') return 'downgraded_standard';
  if (reportedSpeed === requestedSpeed && sentWireValue) return 'matched';
  return 'reported_other';
}
