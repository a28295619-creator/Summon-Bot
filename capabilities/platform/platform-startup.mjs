import { roleIds } from '../bot-management/roles.mjs';
import { botRecords } from '../bot-management/service.mjs';
import { isVerifiedNativeToolRecord, supportsSearchSource } from '../services/web-search.mjs';
import { discoverLocalTools } from './local-history-scanner.mjs';
import { migrateSharedKnowledgeBase } from './cognition-migration.mjs';
import { conversationRecords, sessionRecords } from './executions.mjs';
import { callRecords, receiptOutcomes, waitRecords } from './calls.mjs';

export class PlatformStartup {
  constructor({
    store, releaseRoot, models, emit, manager, projects, engines, capabilities, knowledge,
    deliveries, nerves, capabilityProfile, cognitionStore = null, attentionScheduler = null,
    getRoom, getSecrets,
  }) {
    this.store = store;
    this.releaseRoot = releaseRoot;
    this.models = models;
    this.emit = emit;
    this.manager = manager;
    this.projects = projects;
    this.engines = engines;
    this.capabilities = capabilities;
    this.knowledge = knowledge;
    this.deliveries = deliveries;
    this.nerves = nerves;
    this.capabilityProfile = capabilityProfile;
    this.cognitionStore = cognitionStore;
    this.attentionScheduler = attentionScheduler;
    this.getRoom = getRoom;
    this.getSecrets = getSecrets;
  }

  rebuildKnowledgeIndex() {
    try {
      const catalog = (() => { try { return this.models?.catalog?.(); } catch { return null; } })();
      const profileConns = this.capabilityProfile?.refreshConnections?.({ write: false })?.connections || {};
      const webDisable = new Set(catalog?.searchRouting?.web_search?.disable || []);
      const xDisable = new Set(catalog?.searchRouting?.x_search?.disable || []);
      const searchConnections = (catalog?.connections || [])
        .filter(c => this.models?.isConfigured?.(c))
        .map(c => {
          const p = profileConns[c.id];
          const webRec = p?.model_tools?.[c.model]?.web_search || p?.native_tools?.web_search;
          const xRec = p?.model_tools?.[c.model]?.x_search || p?.native_tools?.x_search;
          const webOk = !webDisable.has(c.id)
            && supportsSearchSource(c, 'web', c.model, { verifiedSupported: isVerifiedNativeToolRecord(webRec) })
            && webRec?.status !== 'unsupported';
          const xOk = !xDisable.has(c.id)
            && supportsSearchSource(c, 'x', c.model, { verifiedSupported: isVerifiedNativeToolRecord(xRec) })
            && xRec?.status !== 'unsupported';
          return (webOk || xOk) ? { id: c.id, name: c.name, web_search: webOk, x_search: xOk } : null;
        })
        .filter(Boolean);
      return this.knowledge.rebuildIndex({
        bots: this.manager?.list?.() || [],
        capabilities: this.capabilities?.list?.() || [],
        vaultItems: this.getSecrets()?.listVaultCatalog?.().items || [],
        releaseRoot: this.releaseRoot,
        searchConnections,
        knownTools: this.capabilityProfile?.knownHostTools?.() || null,
      });
    } catch {
      return null;
    }
  }

  initializeDefaults() {
    this.projects.ensureDefault();
    this.engines.ensureDefaults();
    this.capabilities.ensureDefaults();
    this.knowledge.ensureRoot();
    const { changed } = this.store.transaction(() => this.manager.ensureDefaults());
    this.getRoom().ensureRoomsMigrated?.();
    migrateSharedKnowledgeBase({ store: this.store, cognitionStore: this.cognitionStore });
    this.getRoom().ensureSummonHubRoom();
    this.store.transaction(() => {
      this.deliveries.syncObserverMemberships();
    });
    try {
      const discoveredTools = discoverLocalTools({ registeredEngines: this.engines.list({ fresh: false }) });
      this.capabilityProfile.probeAll({ write: true, discoveredTools });
      this.nerves?.setupDeclarationWatchers?.();
      this.nerves?.platform?.inferenceSpeed?.resolveLegacySpeedQuotaTensions?.();
    } catch {}
    // Ensure default zero-token capability subscriptions exist (without overriding user-disabled ones) and establish baseline
    try {
      if (this.cognitionStore?.upsertSubscription) {
        const existingSubs = this.cognitionStore.listSubscriptions?.() || [];
        const hasSource = sourceId => existingSubs.some(s => s.source_id === sourceId);
        if (!hasSource('host:model_catalog')) {
          this.cognitionStore.upsertSubscription({
            source_id: 'host:model_catalog',
            source_type: 'model_catalog',
            description: '本机已配置的模型连接与默认模型目录变化监测',
            watch_tags: ['model_catalog', 'models', 'capability'],
            interval_minutes: 60,
            enabled: true,
          });
        }
        if (!hasSource('host:account_availability')) {
          this.cognitionStore.upsertSubscription({
            source_id: 'host:account_availability',
            source_type: 'account_availability',
            description: '本机已接入工作引擎可用性、登录与能力变动监测',
            watch_tags: ['account_availability', 'engines', 'capability'],
            interval_minutes: 60,
            enabled: true,
          });
        }
        this.attentionScheduler?.pollDueSubscriptions?.(Date.now(), { baselineOnly: true });
      }
    } catch {}
    this.rebuildKnowledgeIndex();
    if (changed) this.emit('bot');
  }

  checkWorkEngine(engineId, { wake = true, background = false, userRequested = false } = {}) {
    this.initializeDefaults();
    this.engines.clearRuntimeFault(engineId);
    this.nerves?.suppressSelfWrite?.(`engine:${engineId}`, 60_000);
    const engine = this.engines.get(engineId, { fresh: true });
    const probed = this.capabilityProfile.probeEngine(engineId, { write: true });
    if (engine.available) {
      void this.capabilityProfile.probeEngineVisionCanary(engineId).catch(() => {});
    }
    const catalog = this.models.catalog();
    const hasActiveModel = Boolean(catalog.activeId && this.models.isConfigured(
      catalog.connections.find(item => item.id === catalog.activeId),
    ));
    let queued = false;
    if (hasActiveModel && background) {
      queued = Boolean(this.nerves?.onEngineChanged?.(engine.id, { reason: 'onboarding_check', enabled: true }));
    } else if (hasActiveModel && wake) {
      queued = Boolean(this.nerves?.onEngineCheckRequested?.(engine, { userRequested }));
    }
    return { engine, capability_profile: probed, background: queued };
  }
}

export function recoverCalls({
  store, calls, manager, deliveries, getExec,
  cognitionStore = null, resources = null, attentionScheduler = null,
  activeSessionRecords = null, isRoomArchived = null,
}) {
  store.transaction(() => {
    for (const row of store.db.prepare(`SELECT data FROM records INDEXED BY platform_unfinished_calls WHERE kind='platform-calls'
      AND json_extract(data,'$.status') IN ('prepared','submitted','unknown') AND (json_extract(data,'$.status')='prepared'
        OR (json_extract(data,'$.status')='submitted' AND json_extract(data,'$.tool')='stop_session')) ORDER BY created_at,rowid`).all()) {
      const call = JSON.parse(row.data);
      if (call.tool === 'stop_session' && call.status === 'submitted') {
        if (call.result?.targets) calls.finish(call.id, 'completed', call.result);
        continue;
      }
      if (call.status !== 'prepared' || call.tool === 'upload_attachment') continue;
      const bot = call.tool === 'create_bot' && store.get(botRecords, `bot-${call.id}`);
      if (bot) {
        calls.bind(call.id, { target: { kind: 'bot', id: bot.id } });
        calls.finish(call.id, 'completed', manager.view(bot, call.submitted_by));
      } else calls.finish(call.id, 'not_submitted', { status: 'not_submitted' });
    }
    const recoveringSessions = store.db.prepare(`SELECT data FROM records WHERE kind='platform-sessions'
      AND (json_extract(data,'$.status')='opening' OR json_extract(data,'$.control.stop_status')='pending') ORDER BY created_at,rowid`).all();
    for (const row of recoveringSessions) {
      const session = JSON.parse(row.data);
      const call = store.get('platform-calls', session.latest_call_id);
      const op = session.latest_call_id ? store.get('session-operations', session.latest_call_id) : null;
      if (session.status === 'opening') {
        if (op || session.native?.session_id) {
          store.save(sessionRecords, {
            id: session.id,
            status: 'unknown',
            recovery_status: 'reconcile_needed',
            waiting_reason: '重启前检测到可能已启动的原生执行记录，恢复后需先核对状态避免重复启动。',
          });
        } else if (call?.status === 'not_submitted') {
          store.save(sessionRecords, { id: session.id, status: 'not_submitted', recovery_status: 'confirmed_not_submitted' });
        }
      }
      if (session.control?.stop_status === 'pending') {
        const { affected_targets: _ignored, ...restControl } = session.control;
        store.save(sessionRecords, { id: session.id, control: { ...restControl, state: 'active', stop_status: 'stopped' } });
      }
    }
    // Heal legacy platform-waits left in 'processed' after non-terminal progress receipts.
    for (const row of store.db.prepare(`SELECT data FROM records WHERE kind='platform-waits' AND json_extract(data,'$.status')='processed'`).all()) {
      const wait = JSON.parse(row.data);
      const call = wait.call_id ? store.get(callRecords, wait.call_id) : null;
      if (!call || receiptOutcomes.has(call.status)) {
        calls.recordSettledWait?.(wait, 'processed', wait.result_position || null, wait.availability);
        store.remove(waitRecords, wait.id);
      } else {
        store.save(waitRecords, { id: wait.id, status: 'waiting', updated_at: new Date().toISOString() });
      }
    }
    // Reconcile dispatch blocks recorded during update drain / restart window (P0.5)
    for (const block of store.list('dispatch-blocks')) {
      if (!block || block.status !== 'blocked_by_update') continue;
      const room = block.room_id ? store.get('rooms', block.room_id) : null;
      const bot = block.bot_id ? store.get(botRecords, block.bot_id) : null;
      const liveEpoch = block.room_id ? (deliveries.roomStopEpoch?.(block.room_id) ?? 0) : 0;
      const task = block.task_id ? store.get('room-tasks', block.task_id) : null;
      const taskInvalid = task && (['completed', 'cancelled', 'stopped'].includes(task.status) || (task.goal_revision || 1) > (block.goal_revision || 1));
      const authInvalid = !room || room.archivedAt || !bot || bot.archivedAt || bot.enabled === false || !room.members?.includes(bot.id);
      if (liveEpoch > (block.stop_epoch ?? 0) || taskInvalid || authInvalid) {
        store.save('dispatch-blocks', {
          id: block.id,
          status: 'cancelled_stale',
          resolved_at: new Date().toISOString(),
          resolution_reason: liveEpoch > (block.stop_epoch ?? 0)
            ? '更新期间该群已收到停止指令，取消旧派工安排'
            : taskInvalid
              ? '原目标已结束或版本已变更，取消旧派工安排'
              : '原群或成员权限已变化，取消旧派工安排',
        });
        continue;
      }
      const existingCall = store.get('platform-calls', block.id);
      if (existingCall?.session_id && store.get(sessionRecords, existingCall.session_id)) {
        store.save('dispatch-blocks', {
          id: block.id,
          status: 'reattached',
          session_id: existingCall.session_id,
          resolved_at: new Date().toISOString(),
        });
        continue;
      }
      const nowIso = new Date().toISOString();
      store.save('dispatch-blocks', {
        id: block.id,
        status: 'ready_to_resume',
        resolved_at: nowIso,
      });
      const recoveryEvent = store.save('platform-events', {
        id: `dispatch.recovery:${block.id}`,
        kind: 'event',
        type: 'dispatch.recovery',
        author: { kind: 'platform', id: 'platform' },
        bot_id: bot.id,
        space: { kind: 'room', id: room.id },
        roomId: room.id,
        time: nowIso,
        blocked_call_id: block.id,
        task_id: block.task_id || null,
        engine: block.engine || null,
        work_summary: block.work_summary || null,
        last_confirmed_state: 'not_submitted',
        guidance: `更新重启已完成。重启前被排空拦下的派工（${block.engine || 'session'}${block.work_summary ? `: ${block.work_summary}` : ''}）经核对确认尚未启动且原授权与目标版本仍有效；请先核对当前群内最新消息，确认仍需推进后再补交一次，不要重复创建。`,
      });
      deliveries.enqueue(bot.id, recoveryEvent, [{ id: `dispatch_recovery:${block.id}`, revision: 1, kind: 'dispatch_recovery' }], []);
    }
    const recoveringConvs = store.db.prepare(`SELECT data FROM records WHERE kind='platform-conversations'
      AND (json_extract(data,'$.control.stop_status')='pending' OR json_extract(data,'$.control.state')='paused') ORDER BY created_at,rowid`).all();
    for (const row of recoveringConvs) {
      const conv = JSON.parse(row.data);
      const { affected_targets: _ignored, ...restControl } = conv.control;
      store.save(conversationRecords, { id: conv.id, control: { ...restControl, state: 'active', stop_status: 'stopped' } });
    }
    for (const bot of store.list(botRecords)) {
      if (bot.built_in_role?.id && !roleIds.includes(bot.built_in_role.id)) {
        store.save(botRecords, { id: bot.id, built_in_role: null });
      }
    }
  });
  for (const bot of manager.list()) {
    if (bot.control.state === 'paused' && bot.control.stop_status === 'pending') manager.settleStop(bot.id, bot.control.stop_id, 'stopped');
  }
  getExec()?.recoverInterrupted?.();
  // Reconcile any orphaned non-terminal session-operations left behind by an unclean restart (distinguishing confirmed restart interruption).
  try {
    const runningOpIds = new Set([...(getExec()?.running?.values?.() || [])].map(r => r?.opId).filter(Boolean));
    const orphanNow = new Date().toISOString();
    for (const op of (store.list('session-operations') || [])) {
      if (!op?.id || runningOpIds.has(op.id)) continue;
      if (['opening', 'running', 'submitted', 'queued'].includes(op.status)) {
        const savedOp = store.save('session-operations', {
          id: op.id,
          status: 'failed',
          interrupted_by_restart: true,
          error: op.error || 'interrupted_by_restart: 进程重启后原执行句柄已退出，实际输出以磁盘现存产物为准',
          finished_at: op.finished_at || orphanNow,
        });
        try { getExec()?.onOperationSettled?.(savedOp); } catch {}
      }
    }
  } catch {}
  deliveries.purgePausedDeliveries();
  // Startup reconciliation for persistent budget reservations, durable follow-up actions, and L5 autonomous experiments
  try {
    const liveSessions = typeof activeSessionRecords === 'function' ? activeSessionRecords() : [];
    resources?.reconcileReservationsOnStartup?.(liveSessions);
    cognitionStore?.recoverFollowUpActionsOnStartup?.({
      liveStopEpochForRoom: roomId => deliveries.roomStopEpoch?.(roomId) ?? 0,
      isRoomArchived: typeof isRoomArchived === 'function' ? isRoomArchived : (roomId => Boolean(store.get('rooms', roomId)?.archivedAt)),
    });
    attentionScheduler?.reconcileExperimentsOnStartup?.(liveSessions);
  } catch {}
}
