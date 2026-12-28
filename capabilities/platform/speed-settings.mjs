import { billingTermsForTarget, isAcceleratedSpeed, normalizeSpeed, readLocalCodexInheritedSpeed, speedDisplayLabel } from '../models/inference-speed.mjs';
import { assertRevision, reject } from './contract.mjs';
import { checkAuthForActor } from './speed-targets.mjs';
import { withdrawAdviceForSetting, settleAdvice, syncTensionsAfterClear } from './speed-advice.mjs';
import { speedSettingId, speedSettingRecords } from './speed-records.mjs';
import { roomHasCodexInheritedActivity } from './speed-panel.mjs';
import { workingRoomId } from './resource-visibility.mjs';

export async function setSpeed(service, args = {}, context = { actor: { kind: 'user', id: 'user' } }) {
  const { speed, scopeKind, roomId } = parseSpeedRequest(args, context, service);

  if (speed === 'standard') {
    // Only an explicit set can create a first chat/engine/task override. A plain clear keeps its existing semantics.
    const engineId = scopeKind === 'room_chat' ? null : String(args.engine_id || 'codex').trim();
    const taskId = scopeKind === 'task_engine' && typeof args.task_id === 'string' ? args.task_id.trim() || null : null;
    const sessionId = scopeKind === 'task_engine' && typeof args.session_id === 'string' ? args.session_id.trim() || null : null;
    const target = scopeKind === 'room_chat'
      ? service.resolveRoomChatTarget(roomId, context?.actor?.kind === 'bot' ? context.actor.id : null)
      : null;
    if (scopeKind === 'room_chat' && target && !checkAuthForActor(service, context?.actor, target.connection.id)) {
      return { ok: false, code: 'connection_forbidden', reason: '当前角色无权使用该模型连接', preserved: true };
    }
    const standardTarget = scopeKind === 'room_engine'
      ? { scopeKind, taskId: null, sessionId: null, engineId, connectionId: null, modelId: null, protocol: null }
      : scopeKind === 'room_chat' && target
        ? { scopeKind, taskId: null, sessionId: null, engineId: null, connectionId: target.connection.id, modelId: target.modelId, protocol: target.capabilities?.protocol || target.connection?.api || null }
        : (engineId === 'codex' || target?.connection?.kind === 'codex'
          ? { scopeKind, taskId, sessionId, engineId, connectionId: target?.connection.id, modelId: target?.modelId, protocol: target?.capabilities?.protocol || null }
          : null);
    return clearSpeed(service, {
      room_id: roomId,
      scope: scopeKind,
      task_id: taskId,
      session_id: sessionId,
      engine_id: engineId,
      expected_revision: args.expected_revision ?? args.revision,
    }, context, standardTarget);
  }

  let targetCaps, connectionId = null, protocol = null, modelId = null, engineId = null, taskId = null, sessionId = null, taskTitle = null;
  if (scopeKind === 'room_chat') {
    const botId = context?.actor?.kind === 'bot' ? context.actor.id : null;
    const target = service.resolveRoomChatTarget(roomId, botId);
    if (!target) {
      return { ok: false, code: 'model_unconfigured', reason: '当前群尚未配置可用的主对话模型连接', preserved: true };
    }
    if (!checkAuthForActor(service, context?.actor, target.connection.id)) {
      return { ok: false, code: 'connection_forbidden', reason: '当前角色无权使用该模型连接', preserved: true };
    }
    const expectedConnId = typeof args.expected_connection_id === 'string' && args.expected_connection_id.trim()
      ? args.expected_connection_id.trim()
      : null;
    if (expectedConnId && target.connection.id !== expectedConnId) {
      return {
        ok: false,
        code: 'target_changed',
        preserved: true,
        reason: `当前群聊天连接已切换至 ${target.connection.name || target.connection.id}，已刷新最新加速设置，请确认后再开启`,
        room_speed: service.roomSpeedSummary(roomId, { includePanel: true }),
      };
    }
    targetCaps = target.capabilities;
    connectionId = target.connection.id;
    protocol = target.capabilities.protocol;
    modelId = target.modelId;
  } else {
    engineId = String(args.engine_id || 'codex').trim();
    if (scopeKind === 'task_engine') {
      taskId = typeof args.task_id === 'string' && args.task_id.trim() ? args.task_id.trim() : null;
      sessionId = typeof args.session_id === 'string' && args.session_id.trim() ? args.session_id.trim() : null;
      if (!taskId && !sessionId) {
        reject('invalid_arguments', '为单次任务开启加速时需提供 task_id 或 session_id');
      }
      const taskRec = taskId ? service.getTasks()?.get?.(taskId) : null;
      if (taskId && (!taskRec || taskRec.room_id !== roomId)) {
        reject('task_not_found', '找不到当前群对应的目标任务', 404);
      }
      if (taskRec && ['completed', 'cancelled'].includes(taskRec.status)) {
        return { ok: false, code: 'task_closed', reason: '该任务已结束或取消，无法开启加速', preserved: true };
      }
      taskTitle = taskRec?.title || null;
    }
    const target = await service.resolveEngineTarget(engineId, { modelId: args.model || null });
    if (!target.engine || !target.engine.available) {
      return { ok: false, code: 'engine_unavailable', reason: `工作引擎 ${engineId} 当前不可用或未启用`, preserved: true };
    }
    targetCaps = target.capabilities;
    protocol = target.capabilities.protocol;
    modelId = target.modelId;
  }

  const expectedModelId = typeof args.expected_model_id === 'string' && args.expected_model_id.trim()
    ? args.expected_model_id.trim()
    : null;
  if (expectedModelId && modelId !== expectedModelId) {
    return {
      ok: false,
      code: 'target_changed',
      preserved: true,
      reason: `当前目标模型已切换至 ${modelId || '未配置'}，已刷新最新加速设置，请确认后再开启`,
      room_speed: service.roomSpeedSummary(roomId, { includePanel: true }),
    };
  }

  const terms = checkSpeedTerms({ targetCaps, speed, engineId, args, context, modelId, connectionId });
  if (terms.ok === false) {
    return {
      ...terms,
      room_speed: service.roomSpeedSummary(roomId, { includePanel: true }),
    };
  }
  const { tierCap, billing } = terms;

  const { id, saved } = saveSpeedSetting({ service, roomId, scopeKind, taskId, sessionId, engineId, args, taskTitle, connectionId, protocol, modelId, speed, tierCap, billing, context });

  withdrawAdviceForSetting(service, id, 'setting_updated');
  service.emit('inference_speed', { roomId, settingId: id, revision: saved.revision });
  service.emit('room', { id: roomId });

  // Hard event: user enabled or changed acceleration -> wake platform Tank QuotaAdvisor asynchronously.
  try {
    const tank = service.resolveTankForTarget({ connectionId, engineId });
    if (tank?.id) service.onSpeedActivated?.(tank.id, { reason: 'speed_activated' });
  } catch {}

  const summary = service.roomSpeedSummary(roomId, { includePanel: true });
  return {
    ok: true,
    setting: saved,
    billing,
    room_speed: summary,
  };
}

export function isRoomSpeedOverride(item) {
  if (!item?.room_id || item.task_id || item.session_id || (!item.active && item.closed_reason)
      || !['room_chat', 'room_engine'].includes(item.scope_kind)) return false;
  if (item.id !== speedSettingId({ roomId: item.room_id, scopeKind: item.scope_kind, engineId: item.engine_id })) return false;
  return item.active || (item.speed === 'standard' && (item.scope_kind === 'room_chat' || item.override_inherited));
}

function restoreInheritance(service, args, context, roomId) {
  const id = args.setting_id;
  if (!roomId || typeof id !== 'string' || !id.trim() || !Number.isSafeInteger(args.expected_revision)
      || args.expected_revision < 1 || args.clear_all || args.expected_revisions || args.task_id || args.session_id) {
    reject('invalid_arguments', '恢复继承需指定本群单个群级 setting_id 和对应的 expected_revision');
  }
  const current = workingRoomId(context);
  if ((current && roomId !== current) || (!current && context.actor?.kind !== 'user') || context.session) {
    reject('forbidden', '只能从当前群对话恢复本群继承', 403);
  }
  const result = service.store.transaction(() => {
    const room = service.store.get('rooms', roomId);
    if (!room || room.archivedAt) reject('room_not_found', '找不到活跃群聊', 404);
    if (context.actor?.kind === 'bot' && !room.members?.includes(context.actor.id)) {
      reject('forbidden', '只能管理自己所在群聊的加速设置', 403);
    }
    const item = service.store.get(speedSettingRecords, id);
    if (!item) reject('setting_not_found', '找不到指定的加速设置', 404);
    if (item.room_id !== roomId) reject('forbidden', '不能跨群恢复继承', 403);
    assertRevision(item.revision, args.expected_revision);
    if (!isRoomSpeedOverride(item) || (args.scope && args.scope !== item.scope_kind)
        || (args.engine_id && args.engine_id !== item.engine_id)) {
      reject('invalid_arguments', '请选择本群仍在覆盖的 room_chat 或 room_engine 设置');
    }
    const chat = item.scope_kind === 'room_chat';
    const target = chat ? service.resolveRoomChatTarget(roomId, context.actor?.kind === 'bot' ? context.actor.id : null) : null;
    if (chat && !target) reject('model_unconfigured', '当前群尚未配置可用的主对话模型连接');
    if (chat && !checkAuthForActor(service, context.actor, target.connection.id)) {
      reject('connection_forbidden', '当前角色无权使用该模型连接', 403);
    }
    const revision = item.revision + 1;
    service.store.save(speedSettingRecords, {
      ...item, revision, active: false, override_inherited: false, closed_reason: 'inheritance_restored',
      speed: null, label: null, wire_value: null, turn_wire_value: null, last_result: null, keep_on_ack: null,
      eligibility: 'eligible', eligibility_reason: null, updated_by: context.actor, updated_at: new Date().toISOString(),
    });
    // Re-resolve only the room default. The normal resolver applies the live subscription and billing checks.
    const tiers = chat ? null : service.models.engineTiers?.(item.engine_id) || {};
    const effective = chat
      ? service.resolveChatSpeed({ roomId, purpose: 'conversation', connectionId: target.connection.id, modelId: target.modelId })
      : service.resolveEngineSpeed({ roomId, engineId: item.engine_id, modelId: tiers.standard?.model || Object.values(tiers)[0]?.model || null });
    return {
      revision, scope: item.scope_kind, effective_speed: effective?.requestedSpeed || 'standard',
      effective_source: effective?.source || 'default',
    };
  });
  withdrawAdviceForSetting(service, id, 'setting_updated');
  service.emit('inference_speed', { roomId, settingId: id, revision: result.revision });
  service.emit('room', { id: roomId });
  return { ok: true, room_id: roomId, setting_id: id, restored: true, ...result };
}

export function clearSpeed(service, args = {}, context = { actor: { kind: 'user', id: 'user' } }, standardTarget = null) {
  const roomId = typeof args.room_id === 'string' && args.room_id.trim()
    ? args.room_id.trim()
    : (context?.conversation?.space?.kind === 'room' ? context.conversation.space.id : null);
  if (!roomId && !args.setting_id) reject('invalid_arguments', '请提供 room_id 或 setting_id');
  if (args.restore_inheritance != null && typeof args.restore_inheritance !== 'boolean') reject('invalid_arguments', 'restore_inheritance 必须为布尔值');
  if (args.restore_inheritance === true) return restoreInheritance(service, args, context, roomId);

  const clearAll = args.clear_all === true;
  const expectedRev = args.expected_revision ?? args.revision;
  const expectedRevs = args.expected_revisions && typeof args.expected_revisions === 'object' && !Array.isArray(args.expected_revisions)
    ? args.expected_revisions
    : null;
  const nowIso = new Date().toISOString();
  const clearedIds = [];
  const skippedStaleIds = [];
  let totalInFlight = 0;
  let targetRoomId = roomId;

  const inheritedCodex = readLocalCodexInheritedSpeed();
  const inheritedCodexAccelerated = Boolean(inheritedCodex && isAcceleratedSpeed(inheritedCodex.speed));

  service.store.transaction(() => {
    if (clearAll && roomId) {
      totalInFlight = clearRoomSpeeds({ service, roomId, expectedRevs, inheritedCodexAccelerated, totalInFlight, context, nowIso, clearedIds, skippedStaleIds });
      return;
    }

    const scopeKind = args.scope
      || (args.setting_id?.startsWith('speed:task_engine:') ? 'task_engine'
        : args.setting_id?.startsWith('speed:room_engine:') ? 'room_engine'
          : (args.task_id || args.session_id ? 'task_engine' : (args.engine_id ? 'room_engine' : 'room_chat')));

    const id = args.setting_id || speedSettingId({
      roomId,
      scopeKind,
      taskId: args.task_id || null,
      sessionId: args.session_id || null,
      engineId: args.engine_id || null,
    });

    const existing = service.store.get(speedSettingRecords, id);
    if (existing) {
      ({ targetRoomId, totalInFlight } = clearSavedSpeed({
        service, roomId, existing, context, targetRoomId, expectedRev, totalInFlight,
        standardTarget, nowIso, clearedIds,
      }));
    } else if (standardTarget) {
      const { taskId, sessionId, connectionId } = standardTarget;
      if (scopeKind === 'task_engine' && !taskId && !sessionId) reject('invalid_arguments', '请提供 task_id 或 session_id');
      if (taskId && service.getTasks()?.get?.(taskId)?.room_id !== roomId) reject('task_not_found', '找不到当前群对应的目标任务', 404);
      if (connectionId && !checkAuthForActor(service, context?.actor, connectionId)) reject('connection_forbidden', '当前角色无权使用该模型连接', 403);
      if (expectedRev != null) assertRevision(0, Number(expectedRev));
      totalInFlight = overrideInheritedSpeed({ service, totalInFlight, id, roomId, context, nowIso, clearedIds, ...standardTarget });
    } else if (scopeKind === 'room_engine' && roomId && (args.engine_id || 'codex') === 'codex' && inheritedCodexAccelerated) {
      if (expectedRev != null) assertRevision(0, Number(expectedRev));
      totalInFlight = overrideInheritedSpeed({ service, totalInFlight, id, roomId, context, nowIso, clearedIds });
    } else if (scopeKind === 'room_chat' && roomId && (args.scope === 'room_chat' || args.setting_id === id) && inheritedCodexAccelerated) {
      const chatTarget = service.resolveRoomChatTarget(roomId, context?.actor?.kind === 'bot' ? context.actor.id : null);
      if (chatTarget?.connection?.kind === 'codex') {
        if (!checkAuthForActor(service, context?.actor, chatTarget.connection.id)) reject('connection_forbidden', '当前角色无权使用该模型连接', 403);
        if (expectedRev != null) assertRevision(0, Number(expectedRev));
        totalInFlight = overrideInheritedSpeed({
          service, totalInFlight, id, roomId, context, nowIso, clearedIds,
          scopeKind: 'room_chat', engineId: null,
          connectionId: chatTarget.connection.id, modelId: chatTarget.modelId,
          protocol: chatTarget.capabilities?.protocol || chatTarget.connection.api || null,
        });
      }
    } else if (roomId && !args.setting_id && !args.scope && !args.task_id && !args.engine_id) {
      totalInFlight = clearRemainingSettings({ service, roomId, totalInFlight, context, nowIso, clearedIds });
    }
  });

  withdrawClearedAdvice({ clearAll, targetRoomId, clearedIds, service });
  // Reconcile any Tank-level advice whose active scopes have now all been cleared
  try {
    const touchedTanks = new Set();
    for (const cid of clearedIds) {
      const rec = service.store.get(speedSettingRecords, cid);
      const t = rec ? service.resolveTankForTarget({ connectionId: rec.connection_id, engineId: rec.engine_id }) : null;
      if (t?.id) touchedTanks.add(t.id);
    }
    for (const tankId of touchedTanks) service.reconcileTankAdviceAfterClear?.(tankId);
  } catch {}
  // Check live in-flight room runs/sessions as well
  if (targetRoomId && totalInFlight === 0) {
    const activeRoomActs = service.getRuntime()?.roomActivities?.(targetRoomId) || [];
    if (activeRoomActs.length > 0 && clearedIds.some(id => id.startsWith('speed:room_chat:'))) {
      totalInFlight = activeRoomActs.length;
    }
  }

  if (targetRoomId) {
    syncTensionsAfterClear(service, targetRoomId);
    service.emit('inference_speed', { roomId: targetRoomId, clearedIds });
    service.emit('room', { id: targetRoomId });
  }

  const inFlight = totalInFlight > 0;
  return {
    ok: true,
    room_id: targetRoomId,
    cleared_ids: clearedIds,
    in_flight: inFlight,
    ...(inFlight ? { notice: '后续加速已关闭，进行中的请求仍可能按原档计费。' } : {}),
    ...(targetRoomId ? { room_speed: service.roomSpeedSummary(targetRoomId, { includePanel: true }) } : {}),
  };
}

function checkSpeedTerms({ targetCaps, speed, engineId, args, context, modelId, connectionId }) {
  const tierCap = targetCaps?.tiers?.[speed];
  if (!tierCap || tierCap.status === 'unsupported') {
    return {
      ok: false,
      code: 'speed_unsupported',
      preserved: true,
      reason: tierCap?.reason || `当前模型（${modelId || '未知'}）不支持 ${speedDisplayLabel(speed)} 加速`,
      model_id: modelId,
      capabilities: targetCaps,
      alternatives: targetCaps?.alternatives?.[speed] || [],
      note: '原有设置已保留。未经用户明确授权，不会擅自切换连接、模型、思考强度或付费档。',
    };
  }

  const billing = targetCaps.billing || billingTermsForTarget({ engineId });
  const expectedBillingMode = typeof args.expected_billing_mode === 'string' && args.expected_billing_mode.trim()
    ? args.expected_billing_mode.trim()
    : null;
  if (expectedBillingMode && billing.mode && billing.mode !== expectedBillingMode) {
    return {
      ok: false,
      code: 'target_changed',
      preserved: true,
      reason: `当前目标计费方式已变更（${billing.short_label || billing.mode}），已刷新最新加速设置，请确认后再开启`,
    };
  }
  const unapprovedPaidTarget = billing.requires_explicit_cost_auth && (
    (context?.actor?.kind === 'bot' && args.cost_authorized !== true)
    || args.cost_authorized === false
  );
  if (unapprovedPaidTarget) {
    return {
      ok: false,
      code: 'cost_authorization_required',
      requires_authorization: true,
      preserved: true,
      speed,
      label: tierCap.label || speedDisplayLabel(speed),
      model_id: modelId,
      billing,
      reason: context?.actor?.kind === 'bot'
        ? `当前连接（${connectionId || engineId} / ${modelId}）开启 ${tierCap.label || speed} 可能${billing.short_label}，请在首次请求前向用户说明费用影响并取得明确授权后再传 cost_authorized: true。`
        : `当前目标（${modelId || connectionId || engineId}）开启加速将${billing.short_label}，设置已刷新，请确认后再开启`,
    };
  }
  return { billing, tierCap };
}

function saveSpeedSetting({ service, roomId, scopeKind, taskId, sessionId, engineId, args, taskTitle, connectionId, protocol, modelId, speed, tierCap, billing, context }) {
  const id = speedSettingId({ roomId, scopeKind, taskId, sessionId, engineId });
  const nowIso = new Date().toISOString();
  const expectedRev = args.expected_revision ?? args.revision;

  const saved = service.store.transaction(() => {
    const existing = service.store.get(speedSettingRecords, id);
    if (expectedRev !== undefined && expectedRev !== null && existing) {
      assertRevision(existing.revision || 1, Number(expectedRev));
    }
    const nextRevision = (existing?.revision || 0) + 1;
    return service.store.save(speedSettingRecords, {
      id,
      room_id: roomId,
      scope_kind: scopeKind,
      purpose: scopeKind === 'room_chat' ? 'conversation' : 'engine',
      task_id: taskId,
      session_id: sessionId,
      task_title: taskTitle,
      engine_id: engineId,
      connection_id: connectionId,
      protocol,
      model_id: modelId,
      speed,
      active: true,
      closed_reason: null,
      override_inherited: false,
      wire_param: tierCap.wireParam || null,
      wire_value: tierCap.wireValue || null,
      turn_wire_param: tierCap.turnWireParam || null,
      turn_wire_value: tierCap.turnWireValue || null,
      label: tierCap.label || speedDisplayLabel(speed, { style: tierCap.style }),
      style: tierCap.style || 'speed',
      capability_status: tierCap.status,
      billing_mode: billing.mode,
      billing_short_label: billing.short_label,
      billing_notice: billing.panel_notice,
      source: 'user',
      eligibility: 'eligible',
      eligibility_reason: null,
      revision: nextRevision,
      last_result: null, // Reset per revision so UI shows "等待首次请求" until a request on this revision finishes.
      keep_on_ack: null,
      updated_by: context?.actor || { kind: 'user', id: 'user' },
      created_at: existing?.created_at || nowIso,
      updated_at: nowIso,
    });
  });
  return { id, saved };
}

function clearRoomSpeeds({ service, roomId, expectedRevs, inheritedCodexAccelerated, totalInFlight, context, nowIso, clearedIds, skippedStaleIds }) {
  const roomItems = service.listSettings({ roomId });
  for (const item of roomItems) {
    if (!item.active) continue;
    if (expectedRevs) {
      if (!Object.hasOwn(expectedRevs, item.id) || Number(expectedRevs[item.id]) !== (item.revision || 1)) {
        skippedStaleIds.push(item.id);
        continue;
      }
    }
    totalInFlight += service.inFlightCount(item.id);
    service.store.save(speedSettingRecords, {
      ...item,
      speed: 'standard',
      active: false,
      closed_reason: null,
      override_inherited: item.scope_kind === 'room_engine' && item.engine_id === 'codex',
      last_result: null,
      eligibility: 'eligible',
      eligibility_reason: null,
      revision: (item.revision || 1) + 1,
      keep_on_ack: null,
      updated_by: context?.actor || { kind: 'user', id: 'user' },
      updated_at: nowIso,
    });
    clearedIds.push(item.id);
  }
  // Also ensure inherited Codex engine speed is explicitly overridden to standard for this room!
  const engSettingId = speedSettingId({ roomId, scopeKind: 'room_engine', engineId: 'codex' });
  const existingEng = roomItems.find(item => item.id === engSettingId);
  const canOverrideInherited = !existingEng?.active && (!expectedRevs || (Object.hasOwn(expectedRevs, engSettingId)
    && Number(expectedRevs[engSettingId]) === (existingEng?.revision || 0)));
  if (inheritedCodexAccelerated && canOverrideInherited && roomHasCodexInheritedActivity(service, roomId)) {
    totalInFlight = overrideInheritedSpeed({
      service, totalInFlight, id: engSettingId, roomId, context, nowIso, clearedIds,
      modelId: existingEng?.model_id || null, existing: existingEng,
    });
  }
  return totalInFlight;
}

function clearSavedSpeed({ service, roomId, existing, context, targetRoomId, expectedRev, totalInFlight, standardTarget, nowIso, clearedIds }) {
  if (roomId && existing.room_id && existing.room_id !== roomId) {
    reject('forbidden', '不能跨群关闭其他群聊的加速设置', 403);
  }
  if (context?.actor?.kind === 'bot' && existing.room_id) {
    const ownerRoom = service.store.get('rooms', existing.room_id);
    if (!ownerRoom || !Array.isArray(ownerRoom.members) || !ownerRoom.members.includes(context.actor.id)) {
      reject('forbidden', '只能管理自己所在群聊的加速设置', 403);
    }
  }
  targetRoomId = targetRoomId || existing.room_id;
  if (expectedRev !== undefined && expectedRev !== null) {
    assertRevision(existing.revision || 1, Number(expectedRev));
  }
  totalInFlight += service.inFlightCount(existing.id);
  const isChat = existing.scope_kind === 'room_chat';
  const isInheritedOverride = existing.scope_kind === 'room_engine' && existing.engine_id === 'codex';
  service.store.save(speedSettingRecords, {
    ...existing,
    ...(standardTarget?.connectionId ? { connection_id: standardTarget.connectionId } : {}),
    ...(standardTarget?.modelId ? { model_id: standardTarget.modelId } : {}),
    speed: 'standard',
    label: '标准',
    active: false,
    closed_reason: null,
    override_inherited: Boolean(standardTarget) || isInheritedOverride,
    last_result: null,
    wire_value: 'default',
    turn_wire_value: isChat ? null : 'default',
    eligibility: 'eligible',
    eligibility_reason: null,
    revision: (existing.revision || 1) + 1,
    keep_on_ack: null,
    updated_by: context?.actor || { kind: 'user', id: 'user' },
    updated_at: nowIso,
  });
  clearedIds.push(existing.id);
  return { targetRoomId, totalInFlight };
}

function overrideInheritedSpeed({ service, totalInFlight, id, roomId, context, nowIso, clearedIds, existing,
  scopeKind = 'room_engine', taskId = null, sessionId = null, engineId = 'codex', connectionId = null, modelId = null, protocol = null }) {
  const chat = scopeKind === 'room_chat';
  const resolvedProtocol = protocol || (chat ? 'openai-codex-responses' : (engineId === 'codex' ? 'codex-app-server' : 'bridge'));
  const useServiceTier = ['openai-codex-responses', 'openai-responses', 'codex-app-server'].includes(resolvedProtocol);
  totalInFlight += service.inFlightCount(id);
  service.store.save(speedSettingRecords, {
    id,
    room_id: roomId,
    scope_kind: scopeKind,
    purpose: chat ? 'conversation' : 'engine',
    task_id: taskId,
    session_id: sessionId,
    engine_id: engineId,
    connection_id: connectionId,
    protocol: resolvedProtocol,
    model_id: modelId,
    speed: 'standard',
    active: false,
    closed_reason: null,
    override_inherited: true,
    wire_param: useServiceTier ? 'service_tier' : null,
    wire_value: useServiceTier ? 'default' : null,
    turn_wire_param: chat || !useServiceTier ? null : 'serviceTierForTurn',
    turn_wire_value: chat || !useServiceTier ? null : 'default',
    label: '标准',
    style: 'speed',
    source: 'user',
    eligibility: 'eligible',
    eligibility_reason: null,
    revision: (existing?.revision || 0) + 1,
    last_result: null,
    keep_on_ack: null,
    updated_by: context?.actor || { kind: 'user', id: 'user' },
    created_at: existing?.created_at || nowIso,
    updated_at: nowIso,
  });
  clearedIds.push(id);
  return totalInFlight;
}

function parseSpeedRequest(args, context, service) {
  const rawSpeed = args.speed ?? args.inference_speed;
  const speed = normalizeSpeed(rawSpeed);
  if (!speed) reject('invalid_speed', 'speed 必须是 standard、fast 或 ultrafast');

  const roomId = typeof args.room_id === 'string' && args.room_id.trim()
    ? args.room_id.trim()
    : (context?.conversation?.space?.kind === 'room' ? context.conversation.space.id : null);
  if (!roomId) reject('invalid_room', '请指定要设置加速模式的群聊 room_id');
  const room = service.store.get('rooms', roomId);
  if (!room || room.archivedAt) reject('room_not_found', '找不到目标群聊或该群已停用封存', 404);

  const rawScope = typeof args.scope === 'string' && args.scope.trim() ? args.scope.trim().toLowerCase() : '';
  const scopeKind = ['room_chat', 'task_engine', 'room_engine'].includes(rawScope)
    ? rawScope
    : (args.task_id || args.session_id ? 'task_engine' : (args.engine_id ? 'room_engine' : 'room_chat'));
  return { speed, scopeKind, roomId };
}

function clearRemainingSettings({ service, roomId, totalInFlight, context, nowIso, clearedIds }) {
  // Fallback: if room_chat wasn't active, check if there are any active items in the room
  const activeInRoom = service.listSettings({ roomId, activeOnly: true });
  for (const item of activeInRoom) {
    totalInFlight += service.inFlightCount(item.id);
    service.store.save(speedSettingRecords, {
      ...item,
      speed: 'standard',
      active: false,
      closed_reason: null,
      override_inherited: item.scope_kind === 'room_engine' && item.engine_id === 'codex',
      last_result: null,
      eligibility: 'eligible',
      eligibility_reason: null,
      revision: (item.revision || 1) + 1,
      keep_on_ack: null,
      updated_by: context?.actor || { kind: 'user', id: 'user' },
      updated_at: nowIso,
    });
    clearedIds.push(item.id);
  }
  return totalInFlight;
}

function withdrawClearedAdvice({ clearAll, targetRoomId, clearedIds, service }) {
  for (const cid of clearedIds) {
    withdrawAdviceForSetting(service, cid, 'turned_off');
  }
  if (clearAll && targetRoomId) {
    for (const adv of service.listAdvice({ roomId: targetRoomId, status: 'open' })) {
      settleAdvice(service, adv, 'turned_off', '已关闭加速');
    }
  }
}
