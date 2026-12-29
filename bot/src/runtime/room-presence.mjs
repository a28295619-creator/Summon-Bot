import { executionRef as conversationRef, now, recordKey, runtimeRecords as R, sessionRef, activeRunStates, liveSessionStatuses } from '../storage/runtime-records.mjs';
import { compactActivityText, ensureDoingText } from './tool-activity.mjs';
import { roomIdForConversation } from './room-activity.mjs';
import { jobSpeedFields, liveSpeedFields } from '../../../capabilities/platform/speed-records.mjs';

export class RoomPresence {
  liveActivities = new Map();
  conversationActivities = new Map();

  constructor({ platform, active, inboxes, emit, fastRead }) {
    this.platform = platform;
    this.active = active;
    this.inboxes = inboxes;
    this.emit = emit;
    this.fastRead = fastRead;
  }

  roomLivePresence(roomId) {
    if (!roomId) return [];
    const nowMs = Date.now();
    const byBot = new Map();
    for (const job of this.active.values()) {
      if (job.conversation?.kind !== 'room' || job.conversation?.space?.id !== roomId || job.conversation?.session_id || job.signal?.aborted) continue;
      const live = this.liveActivities.get(recordKey(roomId, job.botId));
      const convLive = this.conversationActivities.get(job.conversation.id);
      const botRec = this.platform.store.get('platform-bots', job.botId);
      byBot.set(job.botId, {
        bot_id: job.botId,
        bot_name: botRec?.name || job.botId,
        phase: live?.phase || convLive?.phase || 'thinking',
        text: live?.text || convLive?.text || '正在处理中',
        active_main: true,
      });
    }
    for (const entry of this.liveActivities.values()) {
      if (entry.room_id !== roomId || entry.phase === 'fast_read') continue;
      if (entry.phase === 'planned' && nowMs - Date.parse(entry.updated_at || 0) > 30000) continue;
      if (byBot.has(entry.bot_id)) continue;
      const botRec = this.platform.store.get('platform-bots', entry.bot_id);
      byBot.set(entry.bot_id, {
        bot_id: entry.bot_id,
        bot_name: botRec?.name || entry.bot_id,
        phase: entry.phase,
        text: entry.text,
        active_main: entry.phase !== 'planned',
      });
    }
    return [...byBot.values()];
  }

  messageActivity(roomId, messageId) {
    const room = this.platform.store.get('rooms', roomId);
    if (!room) return { inFlight: false, suspended: false };
    let inFlight = false;
    let suspended = false;
    for (const member of room.members) {
      if (member === 'user') continue;
      if (this.fastRead()?.isActive?.(member, roomId)) inFlight = true;
      const inbox = this.inboxes.get(member);
      if (!inbox) continue;
      const routes = inbox.list(R.route, 'event_id', messageId);
      for (const route of routes) {
        // Dispatch processes the original message before the same run handles the
        // session receipt. That run still owns the reply, including during recovery.
        if (route.state !== 'pending' && route.state !== 'processed') continue;
        if (!route.run_id) {
          if (route.state === 'pending') inFlight = true;
          continue;
        }
        const run = inbox.run(route.run_id);
        if (activeRunStates.has(run?.state)) inFlight = true;
        else if (route.state === 'pending' && run?.state === 'suspended') suspended = true;
      }
    }
    return { inFlight, suspended };
  }

  setLiveActivity(botId, roomId, { phase = 'thinking', text, execution_ref = null, conversation_id = null, internal_deep_discuss = false, ui_hint } = {}) {
    const cleaned = ensureDoingText(text, 44);
    if (!cleaned) return;
    const hint = ui_hint?.kind === 'ui_pack' && phase === 'tool' ? ui_hint : undefined;
    const hintChanged = prev => prev.ui_hint?.locale !== hint?.locale || prev.ui_hint?.done !== hint?.done ||
      prev.ui_hint?.total !== hint?.total;
    const timestamp = now();
    let changed = false;
    if (conversation_id) {
      const prevConv = this.conversationActivities.get(conversation_id);
      if (!prevConv || prevConv.text !== cleaned || prevConv.phase !== phase || hintChanged(prevConv)) {
        this.conversationActivities.set(conversation_id, { text: cleaned, phase, updated_at: timestamp, ...(hint ? { ui_hint: hint } : {}) });
        changed = true;
      }
    }
    if (roomId && botId) {
      const key = recordKey(roomId, botId);
      const prev = this.liveActivities.get(key);
      if (!prev || prev.text !== cleaned || prev.phase !== phase || hintChanged(prev) || prev.execution_ref?.id !== execution_ref?.id || Boolean(prev.internal_deep_discuss) !== Boolean(internal_deep_discuss)) {
        this.liveActivities.set(key, {
          bot_id: botId,
          room_id: roomId,
          phase,
          text: cleaned,
          ...(hint ? { ui_hint: hint } : {}),
          execution_ref: execution_ref || prev?.execution_ref || null,
          ...(internal_deep_discuss ? { internal_deep_discuss: true } : {}),
          started_at: prev?.started_at || timestamp,
          updated_at: timestamp,
        });
        changed = true;
      }
    }
    if (changed) this.emit('execution', roomId ? { room_id: roomId } : null);
  }

  touchLiveActivity(botId, roomId, conversation_id = null) {
    const timestamp = now();
    let changed = false;
    if (conversation_id && this.conversationActivities.has(conversation_id)) {
      const entry = this.conversationActivities.get(conversation_id);
      entry.updated_at = timestamp;
      changed = true;
    }
    if (roomId && botId) {
      const key = recordKey(roomId, botId);
      const entry = this.liveActivities.get(key);
      if (entry) {
        entry.updated_at = timestamp;
        changed = true;
      }
    }
    if (changed) this.emit('execution', roomId ? { room_id: roomId } : null);
  }

  clearLiveActivity(botId, roomId, phases = null, conversation_id = null) {
    let changed = false;
    if (conversation_id && this.conversationActivities.has(conversation_id)) {
      const entry = this.conversationActivities.get(conversation_id);
      if (!phases || phases.includes(entry.phase)) {
        this.conversationActivities.delete(conversation_id);
        changed = true;
      }
    }
    if (roomId && botId) {
      const key = recordKey(roomId, botId);
      const entry = this.liveActivities.get(key);
      if (entry && (!phases || phases.includes(entry.phase))) {
        this.liveActivities.delete(key);
        changed = true;
      }
    }
    if (changed) this.emit('execution', roomId ? { room_id: roomId } : null);
  }

  conversationLiveProgress(conversationId) {
    return this.conversationActivities.get(conversationId)?.text || null;
  }

  roomActivities(roomId, sessions) {
    if (!roomId) return [];
    const byBot = new Map();
    const nowMs = Date.now();

    const activeJobsByBot = new Map();
    for (const job of this.active.values()) {
      const jobRoomId = roomIdForConversation(this.platform, job.conversation);
      if (jobRoomId !== roomId) continue;
      const botId = job.inbox?.botId || job.conversation?.bot_id;
      if (!botId) continue;
      if (activeJobsByBot.has(botId)) {
        const ref = this.liveActivities.get(recordKey(roomId, botId))?.execution_ref;
        if (ref && (ref.kind === 'session' ? job.conversation.session_id : job.conversation.id) !== ref.id) continue;
      }
      activeJobsByBot.set(botId, job);
    }
    this.addSessions(byBot, roomId, sessions);
    this.addActiveJobs(byBot, roomId, activeJobsByBot);
    this.addQueuedRuns(byBot, roomId);
    this.addPlannedActivity(byBot, roomId, activeJobsByBot, nowMs);

    return [...byBot.values()].sort((a, b) =>
      String(a.started_at || '').localeCompare(String(b.started_at || '')) || a.bot_id.localeCompare(b.bot_id)
    );
  }

  addSessions(byBot, roomId, sessions) {

    // 1. Live active sessions in this room (Codex, CLI, MCP, Pi)
    for (const session of sessions || this.platform.executions.liveSessions()) {
      if (session.authority_revoked || session.control?.state !== 'active') continue;
      if (session.internal_deep_discuss === true) continue;
      if (!liveSessionStatuses.has(session.status)) continue;
      const matchRoom = session.origin_room?.id === roomId
        || (session.source_space?.kind === 'room' && session.source_space.id === roomId)
        || (session.space?.kind === 'room' && session.space.id === roomId);
      if (!matchRoom) continue;
      const botId = session.execution_actor?.id || session.bot_id || session.owner?.id;
      if (!botId) continue;
      const needsInput = ['needs_input', 'awaiting_input'].includes(session.status);
      const piLive = session.engine === 'pi' ? this.conversationLiveProgress(session.conversation_id || session.id) : null;
      const detail = needsInput
        ? (session.pending_input?.[0]?.question ? `等待输入：${compactActivityText(session.pending_input[0].question, 30)}` : null)
        : (piLive || ensureDoingText(session.live_progress || session.work_summary, 44) || null);
      const text = detail || (needsInput ? '等待你的输入' : '正在执行任务');
      const existing = byBot.get(botId);
      const updatedAt = session.updated_at || session.created_at || now();
      if (!existing || (needsInput && existing.phase !== 'waiting_input') || updatedAt > existing.updated_at) {
        byBot.set(botId, {
          bot_id: botId,
          phase: needsInput ? 'waiting_input' : 'session',
          text,
          detail,
          engine: session.engine || null,
          work_summary: session.work_summary || null,
          execution_ref: sessionRef(session.id),
          ...liveSpeedFields(this.platform, roomId, sessionRef(session.id), session),
          started_at: session.created_at || updatedAt,
          updated_at: updatedAt,
        });
      }
    }
  }

  addActiveJobs(byBot, roomId, activeJobsByBot) {
    // 2. Active conversation runs & fast-read / planned handoffs
    for (const [botId, job] of activeJobsByBot.entries()) {
      const convLive = this.conversationActivities.get(job.conversation.id);
      const executionRef = job.conversation.session_id ? sessionRef(job.conversation.session_id) : conversationRef(job.conversation.id);
      const activity = this.liveActivities.get(recordKey(roomId, botId));
      const otherExecution = activity?.execution_ref
        && (activity.execution_ref.kind !== executionRef.kind || activity.execution_ref.id !== executionRef.id);
      const live = otherExecution || (job.turnSpeed?.state && ['fast_read', 'planned'].includes(activity?.phase)) ? null : activity;
      const existing = byBot.get(botId);
      if (existing?.phase === 'waiting_input') continue;
      const sameSession = executionRef.kind === 'session' && existing?.execution_ref?.id === executionRef.id;
      const speed = sameSession ? existing : jobSpeedFields(job, roomId);
      const detail = live?.text || convLive?.text || (sameSession ? (existing.detail || existing.work_summary || null) : null);
      const hint = (live?.text ? live : convLive)?.ui_hint;
      byBot.set(botId, {
        bot_id: botId,
        phase: live?.phase || convLive?.phase || 'thinking',
        text: detail || '正在处理中',
        detail,
        ...(hint ? { ui_hint: hint } : {}),
        ...(sameSession && existing?.engine ? { engine: existing.engine } : {}),
        work_summary: sameSession ? existing.work_summary : null,
        execution_ref: executionRef,
        ...(speed.speed_state ? { speed_state: speed.speed_state, speed_scope: speed.speed_scope } : {}),
        started_at: live?.started_at || (sameSession && existing.started_at) || job.startedAt,
        updated_at: live?.updated_at || convLive?.updated_at || job.startedAt,
      });
    }
  }

  addQueuedRuns(byBot, roomId) {
    // 2b. Queued / backing-off runs in this room (avoid brief false-idle flicker between exec receipt and model response/retry)
    const room = this.platform.store.get('rooms', roomId);
    for (const member of room?.members || []) {
      if (!member || member === 'user' || byBot.has(member)) continue;
      const inbox = this.inboxes.get(member);
      if (!inbox) continue;
      const conversations = inbox.list(R.conversation, 'space.id', roomId).filter(c => c.kind === 'room' && !c.session_id);
      for (const conversation of conversations) {
        const queuedRun = inbox.runsInStates(['retry', 'pending', 'running'], conversation.id)[0];
        if (!queuedRun) continue;
        const queuedText = queuedRun.state === 'retry' ? '模型繁忙，正在自动重试' : '正在处理回执';
        byBot.set(member, {
          bot_id: member,
          phase: 'thinking',
          text: queuedText,
          detail: queuedText,
          work_summary: null,
          execution_ref: conversationRef(conversation.id),
          started_at: queuedRun.created_at || queuedRun.updated_at || now(),
          updated_at: queuedRun.updated_at || now(),
        });
        break;
      }
    }
  }

  addPlannedActivity(byBot, roomId, activeJobsByBot, nowMs) {
    for (const [key, entry] of this.liveActivities.entries()) {
      if (entry.room_id !== roomId) continue;
      if (entry.phase === 'planned') {
        const ageMs = nowMs - Date.parse(entry.updated_at || 0);
        if (ageMs > 30000 && !activeJobsByBot.has(entry.bot_id)) {
          this.liveActivities.delete(key);
          continue;
        }
      }
      if (byBot.has(entry.bot_id)) continue;
      byBot.set(entry.bot_id, {
        bot_id: entry.bot_id,
        phase: entry.phase,
        text: entry.text,
        detail: entry.text || null,
        ...(entry.ui_hint ? { ui_hint: entry.ui_hint } : {}),
        work_summary: null,
        execution_ref: entry.execution_ref || null,
        ...(entry.internal_deep_discuss ? { internal_deep_discuss: true } : {}),
        started_at: entry.started_at || entry.updated_at,
        updated_at: entry.updated_at,
      });
    }
  }

  botActivityState(bot, sessions) {
    if (!bot || bot.enabled === false) return 'paused';
    const botId = bot.id;
    for (const job of this.active.values()) {
      if (job.inbox?.botId === botId) return 'working';
    }
    if (this.fastRead()?.isActiveBot?.(botId)) return 'working';
    for (const session of sessions || this.platform.activeSessionRecords()) {
      if (session.authority_revoked || session.control?.state !== 'active') continue;
      if ((session.bot_id === botId || session.execution_actor?.id === botId || session.owner?.id === botId) &&
          this.platform.isActiveSession(session)) {
        return 'working';
      }
    }
    const inbox = this.inboxes.get(botId);
    if (inbox) {
      if (inbox.runConversationIDs(['running','waiting','retry']).some(id => inbox.conversation(id))) return 'working';
      if (inbox.runsInStates(['suspended']).some(run => inbox.conversation(run.conversation_id) &&
        !isSupersededSuspendedRun(this.platform, inbox, null, run))) return 'error';
    }
    return 'idle';
  }

  suspendedRunsForRoom(roomId) {
    const room = this.platform.store.get('rooms', roomId);
    if (!room) return [];
    const results = [];
    for (const member of room.members) {
      if (member === 'user') continue;
      const inbox = this.inboxes.get(member);
      if (!inbox) continue;
      const conversations = inbox.list(R.conversation, 'space.id', roomId).filter(c => c.kind === 'room' && !c.session_id);
      for (const conversation of conversations) {
        for (const run of inbox.runsInStates(['suspended'], conversation.id)) {
          if (isSupersededSuspendedRun(this.platform, inbox, null, run)) continue;
          const eventIds = [...new Set([...(run.injected_event_ids || []), ...(run.pending_event_ids || [])])];
          results.push({
            run_id: run.id,
            conversation_id: conversation.id,
            bot_id: member,
            event_ids: eventIds,
            error: run.error || { code: 'runtime_error', message: '运行已挂起' },
            updated_at: run.updated_at || null,
          });
        }
      }
    }
    return results;
  }
}

const STALE_SUSPENDED_AGE_MS = 2 * 60 * 60 * 1000;
const STALE_SUSPENDED_NEWER_COMPLETED = 3;

export function isSupersededSuspendedRun(platform, inbox, runs, run) {
  if (!run || run.state !== 'suspended') return false;
  const runCreatedMs = Date.parse(run.created_at || 0);
  if (!Number.isFinite(runCreatedMs) || runCreatedMs <= 0) return false;
  const newerCompleted = runs ? runs.filter(other =>
    other.id !== run.id && other.state === 'completed' && Date.parse(other.created_at || 0) > runCreatedMs,
  ).length : inbox.newerCompletionCount(run, STALE_SUSPENDED_NEWER_COMPLETED);
  if (!newerCompleted) return false;
  if (!inbox.hasOpenWaits(run.id)) return true;
  const hasLiveSession = inbox.waits(run.id).some(wait => {
    const target = wait.target;
    if (target?.kind !== 'session' || !target.id) return false;
    const sess = platform.executions.record(target);
    return Boolean(sess && platform.isActiveSession(sess));
  });
  if (hasLiveSession) return false;
  return newerCompleted >= STALE_SUSPENDED_NEWER_COMPLETED || (Date.now() - runCreatedMs) >= STALE_SUSPENDED_AGE_MS;
}
