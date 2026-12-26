import assert from 'node:assert/strict';
import test from 'node:test';
import { InferenceSpeedService, speedSettingId, speedSettingRecords } from '../../capabilities/platform/inference-speed.mjs';
import { memory, room } from './platform-fixture.mjs';

function fixture(t, scope = {}) {
  const { store, emit } = memory(t);
  const service = new InferenceSpeedService({ store, emit });
  service.resolveTankForTarget = () => null;
  const id = speedSettingId({ roomId: room.id, ...scope });
  store.save(speedSettingRecords, { id, room_id: room.id, revision: 2, speed: 'fast' });
  return { service, id, get: () => store.get(speedSettingRecords, id) };
}

test('Codex priority receipts treat a raw default tier as a downgrade and ignore failures from older settings', t => {
  const { service, id, get } = fixture(t);
  const request = { roomId: room.id, settingId: id, settingsRevision: 2, requestedSpeed: 'fast',
    sentWireValue: 'priority', reportedWireValue: 'default', protocol: 'openai-codex-responses' };
  service.recordChatResult(request);
  const saved = get();
  const result = saved.last_result;
  assert.equal(result.sent_wire_value, 'priority');
  assert.deepEqual([result.status, result.reported_speed, result.reported_wire_value, result.raw_reported_wire_value],
    ['downgraded_standard', 'standard', 'default', 'default']);
  service.recordChatResult({ ...request, settingsRevision: 1, httpStatus: 403, errorText: 'service_tier unsupported' });
  assert.deepEqual(get(), saved);
  service.recordChatResult({ ...request, protocol: 'openai-responses' });
  assert.equal(get().last_result.protocol, 'openai-responses');
  assert.equal(get().last_result.status, 'downgraded_standard');
});

test('task engine receipts keep thread tiers separate from explicit turn reports', t => {
  const { service, id, get } = fixture(t, { scopeKind: 'task_engine', taskId: 'task' });
  const request = { roomId: room.id, taskId: 'task', settingId: id, settingsRevision: 2, requestedSpeed: 'fast',
    sentWireValue: 'priority', inheritedWireValue: 'fast' };
  service.recordEngineResult(request);
  const inherited = get().last_result;
  assert.equal(inherited.sent_wire_value, 'priority');
  assert.equal(inherited.inherited_wire_value, 'fast');
  assert.deepEqual([inherited.status, inherited.reported_speed, inherited.reported_wire_value], ['unreported', null, null]);
  service.recordEngineResult({ ...request, inheritedWireValue: 'default' });
  const standardThread = get().last_result;
  assert.equal(standardThread.inherited_wire_value, 'default');
  assert.deepEqual([standardThread.status, standardThread.reported_speed, standardThread.reported_wire_value], ['unreported', null, null]);
  service.recordEngineResult({ ...request, reportedWireValue: 'default' });
  const explicit = get().last_result;
  assert.equal(explicit.inherited_wire_value, 'fast');
  assert.deepEqual([explicit.status, explicit.reported_speed, explicit.reported_wire_value], ['downgraded_standard', 'standard', 'default']);
});
