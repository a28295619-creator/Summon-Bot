import { discoverSpeedCapabilities, isAcceleratedSpeed, readLocalCodexAccountId, speedDisplayLabel } from '../models/inference-speed.mjs';
import { summonHubRoomId } from '../bot-management/roles.mjs';
import { LIVE_SESSION_STATUSES, speedSettingId } from './speed-records.mjs';
import { bindingApplies, inheritedCodexTargets, inheritedFast } from './speed-resolution.mjs';
import { projectTankQuota } from './speed-quota.mjs';
import { connectionMatchesLocalCodex } from './speed-targets.mjs';

function makeLocalAccountReader() {
  let account;
  return () => {
    if (account === undefined) account = readLocalCodexAccountId();
    return account;
  };
}

function hostConfigurableEngines(service, { catalog = null, getAccount = makeLocalAccountReader(), rawEngines = null } = {}) {
  const rawList = Array.isArray(rawEngines) ? rawEngines : (service.engines?.list?.({ fresh: false }) || service.engines?.available?.() || []);
  const out = [];
  for (const eng of rawList) {
    if (!eng?.id || !eng.available) continue;
    const tiers = (catalog && service.models?.engineTiersFor
      ? service.models.engineTiersFor(catalog, eng.id)
      : service.models?.engineTiers?.(eng.id)) || {};
    const modelId = String(tiers.standard?.model || Object.values(tiers)[0]?.model || '').trim() || null;
    const discoveredModels = service.engines?.cachedModels?.(eng.id)?.models || [];
    const caps = discoverSpeedCapabilities({ engineId: eng.id, modelId, discoveredModels });
    const fastTier = caps?.tiers?.fast || null;
    if (!fastTier || fastTier.status === 'unsupported') continue;
    const hasHostApiKey = eng.id === 'codex' && Boolean(process.env.CODEX_API_KEY || process.env.OPENAI_API_KEY);
    out.push({
      engine_id: eng.id,
      name: eng.short_label || eng.name || eng.id,
      model_id: modelId,
      caps,
      billing: caps.billing || null,
      defaultInheritedFast: eng.id === 'codex' && !hasHostApiKey ? inheritedFast(caps, getAccount) : null,
    });
  }
  return out;
}

function unsupportedReason(modelId) {
  return { kind: 'unsupported', ...(modelId ? { target: modelId } : {}) };
}

function pausedReason(setting) {
  // A provider rejection can carry the same eligibility code as a local pause.
  // Preserve its original detail instead of replacing it with a generic label.
  return setting.eligibility_reason ? null : { kind: 'paused' };
}

function projectChatSpeedTarget(service, roomId, savedChat, { chatTarget = undefined, getAccount = makeLocalAccountReader() } = {}) {
  const settingId = speedSettingId({ roomId, scopeKind: 'room_chat' });
  const revision = savedChat?.revision ?? 0;
  const resolvedChat = chatTarget !== undefined ? chatTarget : (service.resolveRoomChatTarget?.(roomId) || null);
  if (!resolvedChat) {
    return {
      scope: 'room_chat',
      setting_id: settingId,
      revision,
      supported: false,
      enabled: false,
      speed: 'standard',
      label: '标准',
      source: 'unconfigured',
      inherited: false,
      explicit_standard: false,
      paused: false,
      model_id: null,
      connection_id: null,
      connection_name: null,
      billing_mode: null,
      billing_short_label: null,
      requires_explicit_cost_auth: false,
      reason: '当前群尚未配置主对话模型连接',
      reason_ui: { kind: 'unconfigured' },
    };
  }
  const conn = resolvedChat.connection || null;
  const modelId = resolvedChat.modelId || null;
  const caps = resolvedChat.capabilities || {};
  const fastTier = caps.tiers?.fast || null;
  const billing = caps.billing || null;
  const supported = Boolean(fastTier && fastTier.status !== 'unsupported');
  const activeSetting = bindingApplies(savedChat) ? savedChat : null;

  let enabled = false;
  let speed = 'standard';
  let label = '标准';
  let source = 'default';
  let inherited = false;
  let explicitStandard = false;
  let paused = false;
  let reason = supported ? null : (fastTier?.reason || `当前模型 ${modelId || ''} 不支持加速`.trim());
  let reasonUi = supported ? null : unsupportedReason(modelId);

  if (activeSetting) {
    if (!activeSetting.active || !isAcceleratedSpeed(activeSetting.speed)) {
      source = activeSetting.source || 'user';
      explicitStandard = true;
    } else {
      const connMismatch = Boolean(activeSetting.connection_id && conn?.id && conn.id !== activeSetting.connection_id);
      const billingMismatch = Boolean(billing?.mode && activeSetting.billing_mode && billing.mode !== activeSetting.billing_mode);
      const boundTier = caps.tiers?.[activeSetting.speed];
      const tierUnsupported = !boundTier || boundTier.status === 'unsupported';
      const persistedPaused = Boolean(activeSetting.eligibility && activeSetting.eligibility !== 'eligible');
      if (!connMismatch && !billingMismatch && !tierUnsupported && !persistedPaused) {
        enabled = true;
        speed = activeSetting.speed;
        label = boundTier.label || activeSetting.label || speedDisplayLabel(activeSetting.speed);
        source = activeSetting.source || 'user';
        reason = null;
        reasonUi = null;
      } else {
        source = activeSetting.source || 'user';
        paused = true;
        reason = connMismatch
          ? `模型连接已切换至 ${conn?.name || conn?.id}，需重新开启确认`
          : billingMismatch
            ? `计费方式已变更（${billing?.short_label || billing?.mode}），需重新开启确认`
            : tierUnsupported
              ? (boundTier?.reason || `当前模型 ${modelId || ''} 不支持 ${activeSetting.label || activeSetting.speed}`.trim())
              : (activeSetting.eligibility_reason || '加速已暂停');
        reasonUi = connMismatch
          ? { kind: 'connection_changed', target: conn.name || conn.id }
          : billingMismatch ? { kind: 'billing_changed' }
            : tierUnsupported ? unsupportedReason(modelId) : pausedReason(activeSetting);
      }
    }
  } else {
    const local = Boolean(conn?.kind === 'codex' && service.models && connectionMatchesLocalCodex(service.models, conn, getAccount));
    const inhFast = (local && caps.protocol === 'openai-codex-responses'
      && billing?.mode === 'subscription_allowance' && !billing?.requires_explicit_cost_auth)
      ? inheritedFast(caps, getAccount)
      : null;
    if (inhFast) {
      enabled = true;
      speed = 'fast';
      label = inhFast.label || 'Fast';
      source = 'engine_config';
      inherited = true;
      reason = null;
      reasonUi = null;
    }
  }

  return {
    scope: 'room_chat',
    setting_id: settingId,
    revision,
    supported,
    enabled,
    speed,
    label,
    source,
    inherited,
    explicit_standard: explicitStandard,
    paused,
    model_id: modelId,
    connection_id: conn?.id || null,
    connection_name: conn?.name || null,
    billing_mode: billing?.mode || null,
    billing_short_label: billing?.short_label || null,
    requires_explicit_cost_auth: Boolean(billing?.requires_explicit_cost_auth),
    reason,
    ...(reasonUi ? { reason_ui: reasonUi } : {}),
  };
}

function projectEngineSpeedTargets(roomId, savedSettings, engineDescriptors) {
  const byId = new Map((savedSettings || []).map(s => [s.id, s]));
  return (engineDescriptors || []).map(desc => {
    const settingId = speedSettingId({ roomId, scopeKind: 'room_engine', engineId: desc.engine_id });
    const saved = byId.get(settingId) || null;
    const revision = saved?.revision ?? 0;
    const activeSetting = bindingApplies(saved) ? saved : null;

    let enabled = false;
    let speed = 'standard';
    let label = '标准';
    let source = 'default';
    let inherited = false;
    let explicitStandard = false;
    let paused = false;
    let reason = null;
    let reasonUi = null;

    if (activeSetting) {
      if (activeSetting.active && isAcceleratedSpeed(activeSetting.speed)
          && (!activeSetting.eligibility || activeSetting.eligibility === 'eligible')) {
        const boundTier = desc.caps.tiers?.[activeSetting.speed];
        if (boundTier && boundTier.status !== 'unsupported') {
          enabled = true;
          speed = activeSetting.speed;
          label = boundTier.label || activeSetting.label || speedDisplayLabel(activeSetting.speed);
          source = activeSetting.source || 'user';
        } else {
          source = activeSetting.source || 'user';
          paused = true;
          reason = boundTier?.reason || `当前模型不支持 ${activeSetting.label || activeSetting.speed}`;
          reasonUi = unsupportedReason(desc.model_id);
        }
      } else if (activeSetting.active) {
        source = activeSetting.source || 'user';
        paused = true;
        reason = activeSetting.eligibility_reason || '加速已暂停';
        reasonUi = pausedReason(activeSetting);
      } else {
        source = activeSetting.source || 'user';
        explicitStandard = true;
      }
    } else if (desc.defaultInheritedFast) {
      enabled = true;
      speed = 'fast';
      label = desc.defaultInheritedFast.label || 'Fast';
      source = 'engine_config';
      inherited = true;
    }

    return {
      scope: 'room_engine',
      engine_id: desc.engine_id,
      name: desc.name,
      setting_id: settingId,
      revision,
      supported: true,
      enabled,
      speed,
      label,
      source,
      inherited,
      explicit_standard: explicitStandard,
      paused,
      model_id: desc.model_id,
      billing_mode: desc.billing?.mode || null,
      billing_short_label: desc.billing?.short_label || null,
      requires_explicit_cost_auth: Boolean(desc.billing?.requires_explicit_cost_auth),
      reason,
      ...(reasonUi ? { reason_ui: reasonUi } : {}),
    };
  });
}

export function roomSpeedSnapshot(service, { roomId = null, activeSessions = null, defaultModelId = null } = {}) {
  const settings = service.listSettings({ roomId });
  const sessions = activeSessions ?? service.activeSessionRecords() ?? [];
  return {
    settings,
    ...inheritedCodexTargets(service, sessions, settings, { roomId, defaultModelId }),
  };
}

// Keep the explicit room-wide clear action's existing presence check separate from advice eligibility.
export function roomHasCodexInheritedActivity(service, roomId, activeSessions = null) {
  const sessions = Array.isArray(activeSessions) ? activeSessions : (service.activeSessionRecords() || []);
  return sessions.some(s => {
    if (!s || s.authority_revoked) return false;
    const eng = s.work_engine?.id || s.engine;
    if (eng !== 'codex') return false;
    if (!LIVE_SESSION_STATUSES.has(s.status)) return false;
    const inRoom = s.origin_room?.id === roomId
      || (s.space?.kind === 'room' && s.space.id === roomId)
      || (s.source_space?.kind === 'room' && s.source_space.id === roomId);
    return inRoom;
  });
}

export function activeItemsForRoom(service, roomId, { activeSessions = null, speedSnapshot = null } = {}) {
  const { settings, inheritedRooms } = speedSnapshot ?? roomSpeedSnapshot(service, { roomId, activeSessions });
  const saved = settings.filter(s => s.room_id === roomId);
  const items = [];
  const liveChat = saved.some(s => s.active && s.scope_kind === 'room_chat') ? service.resolveRoomChatTarget(roomId) : null;
  const tasks = service.getTasks();

  appendSavedSpeedItems({ service, saved, tasks, liveChat, items });

  // Surface inherited machine-wide Codex engine speed if Codex is active in this room and not explicitly overridden
  const inherited = inheritedRooms.get(roomId);
  if (inherited && !items.some(it => it.engine_id === 'codex')) {
    items.push({
      ...inherited,
      scope_kind: 'room_engine',
      scope_label: '本群 Codex 引擎',
      purpose: 'engine',
      task_id: null,
      session_id: null,
      engine_id: 'codex',
      connection_id: null,
      style: 'speed',
      source: 'engine_config',
      eligibility: 'eligible',
      eligibility_reason: null,
      billing_mode: 'subscription_allowance',
      billing_short_label: '可能多用订阅额度',
      billing_notice: '加速请求可能消耗更多订阅额度。关闭仅覆盖本群后续请求，保留机器全局配置。',
      in_flight: true,
      last_result: { status: 'unreported', reason: '来自引擎设置' },
      updated_at: null,
    });
  }

  return items;
}

export function roomSpeedSummary(service, roomId, { includePanel = false, catalog = null, tanks = null, activeSessions = null, speedSnapshot = null } = {}) {
  const snap = speedSnapshot ?? roomSpeedSnapshot(service, { roomId, activeSessions });
  const items = activeItemsForRoom(service, roomId, { activeSessions, speedSnapshot: snap });

  let openAdvice = [];
  if (roomId === summonHubRoomId) {
    const roomScopedAdvice = service.listAdvice({ roomId, status: 'open' }).filter(adv => {
      if (adv.scope === 'tank') return false;
      const match = items.find(it => it.id === adv.setting_id && it.revision === adv.settings_revision);
      return Boolean(match);
    });
    const tankScopedAdvice = service.listAdvice({ scope: 'tank', status: 'open' }).filter(adv => Boolean(adv.tank_id));
    openAdvice = [...tankScopedAdvice, ...roomScopedAdvice];
  }
  const base = speedBadge(items, openAdvice);

  if (!includePanel) return base;

  const cat = catalog || (() => { try { return service.models?.catalog?.() || null; } catch { return null; } })();
  const getAccount = makeLocalAccountReader();
  const rawEngines = service.engines?.list?.({ fresh: false }) || [];
  const engineDescriptors = hostConfigurableEngines(service, { catalog: cat, getAccount, rawEngines });
  const roomSaved = snap.settings.filter(s => s.room_id === roomId);
  const savedChat = roomSaved.find(s => s.scope_kind === 'room_chat' && s.id === speedSettingId({ roomId, scopeKind: 'room_chat' })) || null;
  const chatTarget = service.resolveRoomChatTarget?.(roomId, null, { catalog: cat, getAccount }) || null;
  const targets = {
    chat: projectChatSpeedTarget(service, roomId, savedChat, { chatTarget, getAccount }),
    engines: projectEngineSpeedTargets(roomId, roomSaved, engineDescriptors),
  };

  const liveTanks = Array.isArray(tanks)
    ? tanks
    : (cat ? (service.models?.buildQuotaTanks?.(cat, rawEngines.filter(e => e?.available)) || []) : []);
  const quotaTanks = [];
  const seenTankIds = new Set();
  const addTank = tank => {
    if (!tank || seenTankIds.has(tank.id)) return;
    seenTankIds.add(tank.id);
    quotaTanks.push(projectTankQuota(service.windowSamples, tank));
  };
  for (const it of items) {
    addTank(service.resolveTankForTarget({ connectionId: it.connection_id, engineId: it.engine_id, catalog: cat, tanks: liveTanks }));
  }
  if (!quotaTanks.length && chatTarget) {
    addTank(service.resolveTankForTarget({ connectionId: chatTarget.connection.id, catalog: cat, tanks: liveTanks }));
  }
  const projectTier = (tier, fallbackLabel) => tier
    ? {
        status: tier.status || 'unknown',
        label: tier.label || fallbackLabel,
        ...(tier.reason ? { reason: tier.reason } : {}),
        ...(tier.status === 'unsupported' ? { reason_ui: unsupportedReason(chatTarget.modelId) } : {}),
      }
    : { status: 'unsupported', label: fallbackLabel, reason_ui: unsupportedReason(chatTarget.modelId) };
  const chatCapabilities = chatTarget ? {
    connection_id: chatTarget.connection.id,
    connection_name: chatTarget.connection.name,
    model_id: chatTarget.modelId,
    protocol: chatTarget.capabilities?.protocol || null,
    billing: chatTarget.capabilities?.billing || null,
    tiers: {
      standard: projectTier(chatTarget.capabilities?.tiers?.standard, '标准'),
      fast: projectTier(chatTarget.capabilities?.tiers?.fast, 'Fast'),
      ultrafast: projectTier(chatTarget.capabilities?.tiers?.ultrafast, 'Ultra'),
    },
  } : null;
  return {
    ...base,
    targets,
    room_id: roomId,
    quotas: quotaTanks,
    chat_capabilities: chatCapabilities,
  };
}

function appendSavedSpeedItems({ service, saved, tasks, liveChat, items }) {
  for (const s of saved) {
    if (!s.active) continue;
    // Validate task-scoped settings still belong to an open task
    if (s.scope_kind === 'task_engine' && s.task_id && tasks) {
      const taskRec = tasks.get?.(s.task_id);
      if (taskRec && ['completed', 'cancelled'].includes(taskRec.status)) continue;
    }
    let eligibility = s.eligibility || 'eligible';
    let eligibilityReason = s.eligibility_reason || null;
    let modelId = s.model_id;
    let connectionId = s.connection_id;
    let billingMode = s.billing_mode || 'subscription_allowance';
    let billingShortLabel = s.billing_short_label || '可能多用订阅额度';
    let billingNotice = s.billing_notice || '加速请求可能消耗更多订阅额度。';
    if (s.scope_kind === 'room_chat' && liveChat) {
      modelId = liveChat.modelId || modelId;
      const liveConnId = liveChat.connection?.id || connectionId;
      if (s.connection_id && liveConnId && liveConnId !== s.connection_id) {
        connectionId = liveConnId;
        eligibility = 'paused_reauth_required';
        eligibilityReason = `模型连接已切换至 ${liveChat.connection?.name || liveConnId}，需重新确认后再开启加速`;
        if (liveChat.capabilities?.billing) {
          billingMode = liveChat.capabilities.billing.mode;
          billingShortLabel = liveChat.capabilities.billing.short_label;
          billingNotice = liveChat.capabilities.billing.panel_notice;
        }
      } else {
        connectionId = liveConnId;
        const liveTier = liveChat.capabilities?.tiers?.[s.speed];
        if (!liveTier || liveTier.status === 'unsupported') {
          eligibility = 'paused_unsupported';
          eligibilityReason = liveTier?.reason || `当前模型 ${modelId} 不支持 ${s.label}`;
        }
      }
    }
    // Match last_result strictly to same connection, model, purpose, and settings revision!
    const lr = s.last_result;
    const resultMatches = Boolean(
      lr
      && lr.settings_revision === s.revision
      && (!connectionId || !lr.connection_id || lr.connection_id === connectionId)
      && (!modelId || !lr.model_id || lr.model_id === modelId)
      && lr.purpose === s.purpose,
    );
    const lastResult = resultMatches ? lr : { status: 'waiting', reason: '等待首次请求' };
    items.push({
      id: s.id,
      room_id: s.room_id,
      scope_kind: s.scope_kind,
      scope_label: s.scope_kind === 'room_chat'
        ? '本群主对话'
        : (s.scope_kind === 'task_engine'
          ? `任务 · ${s.task_title || (s.engine_id || 'Codex')}`
          : `本群 ${s.engine_id || 'Codex'} 引擎`),
      purpose: s.purpose,
      task_id: s.task_id || null,
      session_id: s.session_id || null,
      engine_id: s.engine_id || null,
      connection_id: connectionId || null,
      model_id: modelId || null,
      speed: s.speed,
      label: s.label || speedDisplayLabel(s.speed, { style: s.style }),
      style: s.style || 'speed',
      source: s.source || 'user',
      revision: s.revision || 1,
      eligibility,
      eligibility_reason: eligibilityReason,
      billing_mode: billingMode,
      billing_short_label: billingShortLabel,
      billing_notice: billingNotice,
      in_flight: service.inFlightCount(s.id) > 0,
      last_result: lastResult,
      updated_at: s.updated_at || null,
    });
  }
}

function speedBadge(items, openAdvice) {
  const active = items.length > 0;
  const primary = items[0] || null;
  const downgraded = items.some(it => it.last_result?.status === 'downgraded_standard');
  const paused = items.some(it => it.eligibility && it.eligibility !== 'eligible');
  const badgeLabel = !active
    ? ''
    : items.length > 1
      ? `${items.length} 项`
      : primary.eligibility !== 'eligible'
        ? '加速暂停'
        : primary.scope_kind === 'task_engine'
          ? `${primary.label} · 任务`
          : primary.label;

  const base = {
    active,
    count: items.length,
    badge_label: badgeLabel,
    primary_speed: primary?.speed || null,
    downgraded,
    paused,
    has_advice: openAdvice.length > 0,
    items: items.map(it => ({
      id: it.id,
      scope_kind: it.scope_kind,
      scope_label: it.scope_label,
      task_id: it.task_id,
      session_id: it.session_id,
      engine_id: it.engine_id,
      connection_id: it.connection_id,
      model_id: it.model_id,
      speed: it.speed,
      label: it.label,
      source: it.source,
      revision: it.revision,
      eligibility: it.eligibility,
      eligibility_reason: it.eligibility_reason,
      billing_short_label: it.billing_short_label,
      billing_notice: it.billing_notice,
      in_flight: it.in_flight,
      last_result: it.last_result,
    })),
    advice: openAdvice.map(a => ({
      id: a.id,
      scope: a.scope || 'room',
      setting_id: a.setting_id,
      settings_revision: a.settings_revision,
      headline: a.headline,
      message: a.message,
      recommended_action: a.recommended_action,
      surface: a.surface,
      created_at: a.created_at,
    })),
  };
  return base;
}
