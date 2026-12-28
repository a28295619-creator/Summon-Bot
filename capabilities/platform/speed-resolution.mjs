import { discoverSpeedCapabilities, isAcceleratedSpeed, readLocalCodexAccountId, readLocalCodexModelsCache } from '../models/inference-speed.mjs';
import { LIVE_SESSION_STATUSES, speedSettingId, speedSettingRecords } from './speed-records.mjs';
import { connectionMatchesLocalCodex } from './speed-targets.mjs';

export function inheritedFast(caps, getAccount = readLocalCodexAccountId) {
  const fast = caps?.tiers?.fast;
  if (caps?.inherited_default?.speed !== 'fast' || fast?.status !== 'supported'
      || caps?.billing?.mode !== 'subscription_allowance' || caps?.billing?.requires_explicit_cost_auth) return null;
  const cachedAccount = caps.source === 'codex_models_cache' && readLocalCodexModelsCache().accountId;
  if (cachedAccount || caps.target_kind === 'engine') {
    const localAccount = getAccount();
    if (!localAccount || (cachedAccount && cachedAccount !== localAccount)) return null;
  }
  return fast;
}

export function resolveChatSpeed(service, { roomId, purpose, connectionId, modelId, sessionId, taskId }) {
  const pi = purpose === 'pi_session' && Boolean(sessionId);
  if (!roomId || (!pi && !['conversation', 'deep_discuss'].includes(purpose))) return null;
  let conn = null;
  try { conn = service.models.catalog().connections.find(c => c.id === connectionId); } catch {}
  if (!conn) return null;
  const id = speedSettingId({ roomId, scopeKind: 'room_chat' });
  const saved = pi ? null : service.store.get(speedSettingRecords, id);
  const setting = saved?.closed_reason && !saved.active ? null : saved;
  if (!setting && conn.kind !== 'codex') return null;

  if (setting && (!setting.active || !isAcceleratedSpeed(setting.speed))) {
    // Explicit standard return when connection uses Codex/OpenAI Responses
    if (conn.kind === 'codex' || conn.api === 'openai-responses') {
      return {
        settingId: setting.id,
        revision: setting.revision,
        requestedSpeed: 'standard',
        wireParam: 'service_tier',
        wireValue: 'default',
        explicitStandard: true,
        connectionId,
        modelId,
        purpose,
      };
    }
    return null;
  }

  // Re-check eligibility AND connection/billing authorization against current live connection & model!
  const local = connectionMatchesLocalCodex(service.models, conn);
  if (!setting && !local) return null;
  const discoveredModels = service.models.connModelsCache?.get?.(conn.id)?.models || [];
  const advertised = discoveredModels.find(m => (m?.id || m?.model || m?.slug) === modelId);
  const localModels = local && !setting && !Array.isArray(advertised?.serviceTiers) && !Array.isArray(advertised?.additionalSpeedTiers)
    ? service.engines?.cachedModels?.('codex')?.models : null;
  const caps = discoverSpeedCapabilities({
    connection: conn,
    modelId,
    discoveredModels: localModels?.length ? [...localModels, ...discoveredModels] : discoveredModels,
    accountMatchesLocalCodex: local,
  });

  if (!setting) {
    if (caps.protocol !== 'openai-codex-responses' || caps.billing.mode !== 'subscription_allowance'
        || caps.billing.requires_explicit_cost_auth) return null;
    if (pi) {
      const work = resolveCodexTurn(service, { roomId, taskId, sessionId, modelId, caps });
      if (!work) return null;
      const tier = caps.tiers[work.requestedSpeed];
      if (tier?.status !== 'supported') return null;
      return { ...work, wireParam: tier.wireParam, wireValue: tier.wireValue, connectionId, purpose };
    }
    const fast = inheritedFast(caps);
    return fast && {
      settingId: id, revision: 0, requestedSpeed: 'fast', inherited: true, source: 'engine_config',
      wireParam: fast.wireParam, wireValue: fast.wireValue, label: fast.label, connectionId, modelId, purpose,
    };
  }

  // Strict billing & connection boundary: NEVER silently carry an authorization across different connections/accounts/billing modes!
  return resolveEligibleChatSpeed({ service, setting, conn, caps, modelId, purpose, roomId });
}

function codexEngineCaps(service, modelId) {
  const discoveredModels = service.engines?.cachedModels?.('codex')?.models || [];
  return discoverSpeedCapabilities({ engineId: 'codex', modelId, discoveredModels });
}

export function bindingApplies(setting) {
  return Boolean(setting && (setting.active || !setting.closed_reason));
}

function taskSpeedIds({ roomId, taskId, sessionId, engineId }) {
  const candidates = [];
  if (taskId) candidates.push(speedSettingId({ roomId, scopeKind: 'task_engine', taskId, engineId }));
  if (sessionId) candidates.push(speedSettingId({ roomId, scopeKind: 'task_engine', sessionId, engineId }));
  return candidates;
}

// Project eligibility for a subsequent turn. Do not resolve a task here: that can pause a binding.
export function inheritedCodexTargets(service, sessions, settings, { roomId = null, defaultModelId = null } = {}) {
  const running = service.getExecutions()?.platform?.exec?.running;
  const byId = new Map(settings.map(s => [s.id, s]));
  const inheritedRooms = new Map();
  const byModel = new Map();
  let account;
  const getAccount = () => {
    if (account === undefined) account = readLocalCodexAccountId();
    return account;
  };
  const eligible = modelId => {
    if (!modelId) return null;
    if (!byModel.has(modelId)) byModel.set(modelId, inheritedFast(codexEngineCaps(service, modelId), getAccount));
    return byModel.get(modelId);
  };
  for (const s of sessions) {
    if (!s || s.authority_revoked || s.control?.state === 'paused' || !LIVE_SESSION_STATUSES.has(s.status)
        || (s.work_engine?.id || s.engine) !== 'codex') continue;
    const rid = s.origin_room?.id || (s.space?.kind === 'room' ? s.space.id : null);
    if (!rid || (roomId && rid !== roomId) || inheritedRooms.has(rid)) continue;
    const live = running?.get(s.id);
    const target = live?.engineSpeed;
    if (target?.localSubscription !== true || target.roomId !== rid || target.sessionId !== s.id
        || (target.taskId && target.taskId !== s.task_id)
        || live.settled || live.stopping || live.pendingSpeed || (s.latest_call_id && live.opId !== s.latest_call_id)) continue;
    const id = speedSettingId({ roomId: rid, scopeKind: 'room_engine', engineId: 'codex' });
    const saved = byId.get(id);
    if (bindingApplies(saved) && (saved.active || saved.override_inherited)) continue;
    const taskIds = taskSpeedIds({ roomId: rid, taskId: s.task_id, sessionId: s.id, engineId: 'codex' });
    if (taskIds.some(cid => bindingApplies(byId.get(cid)))) continue;
    const modelId = live.reportedModel || target.modelId;
    const fast = eligible(modelId);
    if (fast) inheritedRooms.set(rid, { id, room_id: rid, revision: saved?.revision ?? 0, model_id: modelId, speed: 'fast', label: fast.label });
  }
  return { inheritedRooms, defaultFast: eligible(defaultModelId) };
}

export function resolveEngineSpeed(service, { roomId, taskId = null, sessionId = null, engineId = 'codex', modelId = null, localSubscription = true }) {
  if (!roomId || engineId !== 'codex') return null;
  const caps = codexEngineCaps(service, modelId);
  return resolveCodexTurn(service, { roomId, taskId, sessionId, modelId, caps, localSubscription });
}

function resolveCodexTurn(service, { roomId, taskId, sessionId, modelId, caps, localSubscription = true }) {
  const engineId = 'codex';
  // 1. Task-scoped binding takes precedence
  const scoped = resolveTaskSpeed({ service, taskId, roomId, engineId, sessionId, modelId, caps });
  if (scoped !== undefined) return scoped;

  // 2. Room-level engine setting (either active acceleration OR explicit standard override of inherited config)
  const roomEngId = speedSettingId({ roomId, scopeKind: 'room_engine', engineId });
  const roomEng = service.store.get(speedSettingRecords, roomEngId);
  if (bindingApplies(roomEng)) {
    if (roomEng.active && isAcceleratedSpeed(roomEng.speed) && roomEng.eligibility === 'eligible') {
      const tierCap = caps.tiers?.[roomEng.speed];
      if (tierCap && tierCap.status !== 'unsupported') {
        return {
          settingId: roomEng.id,
          revision: roomEng.revision,
          scopeKind: 'room_engine',
          requestedSpeed: roomEng.speed,
          serviceTierForTurn: tierCap.turnWireValue || roomEng.turn_wire_value || (roomEng.speed === 'ultrafast' ? 'ultrafast' : 'priority'),
          label: tierCap.label || roomEng.label,
          source: 'user',
          modelId,
        };
      }
    }
    if (roomEng.active || roomEng.override_inherited) {
      return {
        settingId: roomEng.id,
        revision: roomEng.revision,
        scopeKind: 'room_engine',
        requestedSpeed: 'standard',
        serviceTierForTurn: 'default',
        explicitStandard: !roomEng.active,
        overrideInherited: true,
        source: 'user',
        modelId,
      };
    }
  }

  // 3. Apply the supported local preference to this turn only.
  const fast = localSubscription && inheritedFast(caps);
  if (fast) {
    return {
      settingId: roomEngId,
      revision: 0,
      scopeKind: 'room_engine',
      requestedSpeed: 'fast',
      serviceTierForTurn: fast.turnWireValue,
      inherited: true,
      label: fast.label,
      source: 'engine_config',
      modelId,
    };
  }

  return null;
}

function resolveEligibleChatSpeed({ service, setting, conn, caps, modelId, purpose, roomId }) {
  if (setting.connection_id && conn.id !== setting.connection_id) {
    if (purpose === 'deep_discuss') {
      // Deep discussion routed to another connection: do not silently carry room_chat speed onto it, and don't break room_chat.
      return null;
    }
    if (setting.eligibility !== 'paused_reauth_required') {
      service.store.save(speedSettingRecords, {
        ...setting,
        eligibility: 'paused_reauth_required',
        eligibility_reason: `模型连接已切换至 ${conn.name || conn.id}，需重新确认后再开启加速`,
        updated_at: new Date().toISOString(),
      });
      service.emit('inference_speed', { roomId, settingId: setting.id });
      service.emit('room', { id: roomId });
    }
    return null;
  }
  if (caps.billing?.mode && setting.billing_mode && caps.billing.mode !== setting.billing_mode) {
    if (setting.eligibility !== 'paused_reauth_required') {
      service.store.save(speedSettingRecords, {
        ...setting,
        eligibility: 'paused_reauth_required',
        eligibility_reason: `计费方式已变更（${caps.billing.short_label}），需重新确认后再开启加速`,
        updated_at: new Date().toISOString(),
      });
      service.emit('inference_speed', { roomId, settingId: setting.id });
      service.emit('room', { id: roomId });
    }
    return null;
  }

  const tierCap = caps.tiers?.[setting.speed];

  if (!tierCap || tierCap.status === 'unsupported') {
    if (setting.eligibility !== 'paused_unsupported') {
      service.store.save(speedSettingRecords, {
        ...setting,
        eligibility: 'paused_unsupported',
        eligibility_reason: tierCap?.reason || `当前模型 ${modelId} 不支持 ${setting.label}`,
        updated_at: new Date().toISOString(),
      });
      service.emit('inference_speed', { roomId, settingId: setting.id });
      service.emit('room', { id: roomId });
    }
    return null;
  }

  if (setting.eligibility && setting.eligibility !== 'eligible') {
    return null;
  }

  return {
    settingId: setting.id,
    revision: setting.revision,
    requestedSpeed: setting.speed,
    wireParam: tierCap.wireParam || setting.wire_param,
    wireValue: tierCap.wireValue || setting.wire_value,
    label: tierCap.label || setting.label,
    billingNotice: caps.billing?.panel_notice || setting.billing_notice,
    connectionId: conn.id,
    modelId,
    purpose,
  };
}

function resolveTaskSpeed({ service, taskId, roomId, engineId, sessionId, modelId, caps }) {
  for (const cid of taskSpeedIds({ roomId, taskId, sessionId, engineId })) {
    const taskSetting = service.store.get(speedSettingRecords, cid);
    if (bindingApplies(taskSetting)) {
      if (taskSetting.active && isAcceleratedSpeed(taskSetting.speed) && taskSetting.eligibility === 'eligible') {
        const tierCap = caps.tiers?.[taskSetting.speed];
        if (tierCap && tierCap.status !== 'unsupported') {
          return {
            settingId: taskSetting.id,
            revision: taskSetting.revision,
            scopeKind: 'task_engine',
            requestedSpeed: taskSetting.speed,
            serviceTierForTurn: tierCap.turnWireValue || taskSetting.turn_wire_value || (taskSetting.speed === 'ultrafast' ? 'ultrafast' : 'priority'),
            label: tierCap.label || taskSetting.label,
            source: 'user',
            modelId,
          };
        }
        // Model does not support bound tier -> pause eligibility
        service.store.save(speedSettingRecords, {
          ...taskSetting,
          eligibility: 'paused_unsupported',
          eligibility_reason: tierCap?.reason || `当前模型 ${modelId} 不支持 ${taskSetting.label}`,
          updated_at: new Date().toISOString(),
        });
        service.emit('inference_speed', { roomId, settingId: taskSetting.id });
        service.emit('room', { id: roomId });
        return {
          settingId: taskSetting.id,
          revision: taskSetting.revision,
          scopeKind: 'task_engine',
          requestedSpeed: 'standard',
          serviceTierForTurn: 'default',
          source: 'user',
          modelId,
        };
      }
      // Task setting was explicitly cleared -> force standard turn override so shared thread/config never leaks!
      return {
        settingId: taskSetting.id,
        revision: taskSetting.revision,
        scopeKind: 'task_engine',
        requestedSpeed: 'standard',
        serviceTierForTurn: 'default',
        explicitStandard: true,
        source: 'user',
        modelId,
      };
    }
  }
}
