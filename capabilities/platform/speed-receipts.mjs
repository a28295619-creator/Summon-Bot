import { isAcceleratedSpeed, isSpeedEligibilityError, normalizeSpeed, speedDisplayLabel } from '../models/inference-speed.mjs';
import { speedSettingRecords, effectiveReportedWire, cleanText, normalizeLastResultStatus } from './speed-records.mjs';
import { recordTankActivity } from './speed-quota.mjs';
import { withdrawAdviceForSetting } from './speed-advice.mjs';

function noteSpeedRequest(service, target, requestedSpeed, sentWireValue, status) {
  if (!isAcceleratedSpeed(requestedSpeed) || !sentWireValue) return;
  const tank = service.resolveTankForTarget(target);
  if (!tank) return;
  recordTankActivity(service.activitySinceEvalByTank, tank.id, { acceleratedCalls: 1 });
  if (status === 'downgraded_standard') {
    try { service.onDowngradeObserved?.(tank.id); } catch {}
  }
}

export function recordChatResult(service, {
  roomId, settingId, settingsRevision, connectionId, protocol, modelId, purpose,
  requestedSpeed, sentWireValue, reportedWireValue, rawReportedWireValue = null, httpStatus = null, errorText = '',
}) {
  if (!roomId || !settingId || settingsRevision == null) return;
  const resolvedReportedWire = effectiveReportedWire(protocol, sentWireValue, rawReportedWireValue || reportedWireValue);
  const reportedSpeed = normalizeSpeed(resolvedReportedWire);
  const status = normalizeLastResultStatus(requestedSpeed, reportedSpeed, resolvedReportedWire, sentWireValue);
  // Revision zero is a machine preference. It has no persisted room binding.
  if (settingsRevision === 0) return noteSpeedRequest(service, { connectionId }, requestedSpeed, sentWireValue, status);
  const setting = service.store.get(speedSettingRecords, settingId);
  if (!setting || setting.room_id !== roomId || settingsRevision !== setting.revision) return;
  const nowIso = new Date().toISOString();

  if (errorText && isAcceleratedSpeed(requestedSpeed) && isSpeedEligibilityError(httpStatus, errorText)) {
    service.store.save(speedSettingRecords, {
      ...setting,
      eligibility: 'paused_unsupported',
      eligibility_reason: cleanText(errorText, 220),
      last_result: {
        settings_revision: setting.revision,
        connection_id: connectionId || null,
        protocol: protocol || null,
        model_id: modelId || null,
        purpose: purpose || 'conversation',
        requested_speed: requestedSpeed,
        sent_wire_value: sentWireValue || null,
        reported_speed: null,
        reported_wire_value: null,
        status: 'error',
        reason: cleanText(errorText, 220),
        recorded_at: nowIso,
      },
      updated_at: nowIso,
    });
    service.emit('inference_speed', { roomId, settingId });
    service.emit('room', { id: roomId });
    return;
  }

  const reason = status === 'downgraded_standard'
    ? `上次按标准速度处理，下次仍将请求 ${setting.label || speedDisplayLabel(requestedSpeed)}`
    : status === 'unreported'
      ? '实际档位未回报'
      : null;

  service.store.save(speedSettingRecords, {
    ...setting,
    last_result: {
      settings_revision: setting.revision,
      connection_id: connectionId || null,
      protocol: protocol || null,
      model_id: modelId || null,
      purpose: purpose || 'conversation',
      requested_speed: requestedSpeed,
      sent_wire_value: sentWireValue || null,
      reported_speed: reportedSpeed,
      reported_wire_value: resolvedReportedWire || null,
      raw_reported_wire_value: rawReportedWireValue || reportedWireValue || null,
      status,
      reason,
      recorded_at: nowIso,
    },
    updated_at: nowIso,
  });

  noteSpeedRequest(service, { connectionId }, requestedSpeed, sentWireValue, status);
  service.emit('inference_speed', { roomId, settingId });
  service.emit('room', { id: roomId });
}

export function recordEngineResult(service, {
  roomId, engineId = 'codex', settingId, settingsRevision,
  modelId = null, requestedSpeed = null, sentWireValue = null, reportedWireValue = null, inheritedWireValue = null, errorText = '',
}) {
  if (!roomId || engineId !== 'codex' || !settingId || settingsRevision == null || !requestedSpeed) return;
  const nowIso = new Date().toISOString();
  const resolvedReportedWire = effectiveReportedWire('codex-app-server', sentWireValue, reportedWireValue);
  const reportedSpeed = normalizeSpeed(resolvedReportedWire);
  const status = errorText && isAcceleratedSpeed(requestedSpeed) && isSpeedEligibilityError(null, errorText)
    ? 'error'
    : normalizeLastResultStatus(requestedSpeed, reportedSpeed, resolvedReportedWire, sentWireValue);
  if (settingsRevision !== 0) {
    const setting = service.store.get(speedSettingRecords, settingId);
    if (!setting || setting.room_id !== roomId || settingsRevision !== setting.revision) return;
    service.store.save(speedSettingRecords, {
      ...setting,
      ...(modelId ? { model_id: modelId } : {}),
      ...(status === 'error' ? { eligibility: 'paused_unsupported', eligibility_reason: cleanText(errorText, 220) } : {}),
      last_result: {
        settings_revision: setting.revision,
        connection_id: null,
        protocol: 'codex-app-server',
        model_id: modelId || setting.model_id || null,
        purpose: 'engine',
        requested_speed: requestedSpeed,
        sent_wire_value: sentWireValue || null,
        reported_speed: reportedSpeed,
        reported_wire_value: resolvedReportedWire,
        inherited_wire_value: inheritedWireValue || null,
        status,
        reason: status === 'downgraded_standard'
          ? `上次按标准速度处理，下次仍将请求 ${setting.label || speedDisplayLabel(requestedSpeed)}`
          : status === 'unreported'
            ? '实际档位未回报'
            : (status === 'error' ? cleanText(errorText, 220) : null),
        recorded_at: nowIso,
      },
      updated_at: nowIso,
    });
    service.emit('inference_speed', { roomId, settingId });
    service.emit('room', { id: roomId });
  }

  noteSpeedRequest(service, { engineId }, requestedSpeed, sentWireValue, status);
}

export function onTaskEnded(service, roomId, taskId, status = 'completed') {
  if (!roomId || !taskId) return;
  const nowIso = new Date().toISOString();
  const matching = service.listSettings({ roomId }).filter(s => s.scope_kind === 'task_engine' && s.task_id === taskId && s.active);
  if (!matching.length) return;
  for (const item of matching) {
    service.store.save(speedSettingRecords, {
      ...item,
      speed: 'standard',
      active: false,
      revision: (item.revision || 1) + 1,
      updated_at: nowIso,
      closed_reason: `task_${status}`,
    });
    withdrawAdviceForSetting(service, item.id, 'task_ended');
    try {
      const tank = service.resolveTankForTarget({ connectionId: item.connection_id, engineId: item.engine_id });
      if (tank?.id) service.reconcileTankAdviceAfterClear?.(tank.id);
    } catch {}
  }
  service.emit('inference_speed', { roomId });
  service.emit('room', { id: roomId });
}

export function onSessionEnded(service, session, binding) {
  if (!session?.id) return;
  const roomId = session.origin_room?.id || (session.space?.kind === 'room' ? session.space.id : null);
  if (!roomId) return;
  // Only auto-clear task_engine bindings tied directly to session_id with NO task_id (task-bound ones survive resumptions until task completes/cancels)
  if (!binding?.settingId || !binding.revision) return;
  const item = service.store.get(speedSettingRecords, binding.settingId);
  if (!item?.active || item.revision !== binding.revision || item.room_id !== roomId
      || item.scope_kind !== 'task_engine' || item.task_id || item.session_id !== session.id) return;
  service.store.save(speedSettingRecords, {
    ...item,
    speed: 'standard',
    active: false,
    revision: item.revision + 1,
    updated_at: new Date().toISOString(),
    closed_reason: 'session_ended',
  });
  withdrawAdviceForSetting(service, item.id, 'session_ended');
  try {
    const tank = service.resolveTankForTarget({ connectionId: item.connection_id, engineId: item.engine_id });
    if (tank?.id) service.reconcileTankAdviceAfterClear?.(tank.id);
  } catch {}
  service.emit('inference_speed', { roomId });
  service.emit('room', { id: roomId });
}
