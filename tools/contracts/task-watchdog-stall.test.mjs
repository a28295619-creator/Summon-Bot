import assert from 'node:assert/strict';
import test from 'node:test';
import { taskRecords } from '../../capabilities/platform/tasks.mjs';
import { fixture, lead, worker } from './task-fixture.mjs';

const minute = 60_000;

function watch(t, id, options = {}) {
  const { tasks, platform, session, create, store, log } = fixture(t);
  const task = create();
  session(id, { task_id: task.id, engine: 'codex', ...options });
  let lastSignal = Date.now();
  platform.exec = {
    liveSilenceInfo: sid => sid === id ? { silentMs: Date.now() - lastSignal, lastActivity: 'private detail' } : null,
  };
  // Suppress unrelated idle audits without disabling the heavy-session watchdog.
  platform.room.listOpenPrompts = () => [{}];
  const tick = ms => { t.mock.timers.tick(ms); tasks.tick(); };
  const events = () => log.filter(([kind]) => kind === 'enqueue').map(([, , event]) => event);
  return { tasks, task, session, store, tick, events, resume() { lastSignal = Date.now(); } };
}

test('watchdog reports only full silent minutes to the actual session owner', t => {
  const { tick, events } = watch(t, 'owned', { execution_actor: lead });
  tick(8 * minute - 1);
  assert.equal(events().length, 0);
  tick(minute);
  const [event] = events();
  assert.equal(event.bot_id, worker.id);
  assert.equal(event.target_session_id, 'owned');
  assert.match(event.alert.summary, /8 分钟/);
});

test('one open alert per silence, including after cooldown and a missed recovery tick', t => {
  const { tasks, task, tick, resume, events } = watch(t, 'quiet');
  tick(8 * minute);
  const first = tasks.get(task.id).alert.id;
  tick(11 * minute);
  assert.equal(events().length, 1);
  assert.equal(tasks.get(task.id).alert.id, first);
  resume();
  tick(8 * minute);
  assert.equal(events().length, 2);
  assert.notEqual(tasks.get(task.id).alert.id, first);
  tick(1);
  resume();
  tick(0);
  assert.equal(tasks.get(task.id).alert.resolved, true);
  tick(8 * minute);
  assert.equal(events().length, 3);
});

test('unavailable owner never redirects a stall to a healthy sibling', t => {
  const { session, task, tick, events, store } = watch(t, 'unowned');
  session('healthy', { task_id: task.id, owner: lead, engine: 'codex' });
  store.save('platform-bots', { id: worker.id, enabled: false });
  tick(8 * minute);
  tick(11 * minute);
  assert.equal(events().length, 1);
  const [event] = events();
  assert.equal(event.type, 'task.escalation');
  assert.equal(event.bot_id, lead.id);
  assert.equal(event.target_session_id, undefined);
});

test('a stale task link cannot leak another room’s session activity', t => {
  const { tick, events } = watch(t, 'foreign', { origin_room: { id: 'elsewhere' } });
  tick(8 * minute);
  const [event] = events();
  assert.equal(event.type, 'task.escalation');
  assert.equal(event.bot_id, lead.id);
  assert.doesNotMatch(JSON.stringify(event), /private detail|foreign/);
});

test('conflicting task links do not authorize steering either task', t => {
  const { tasks, task, store, tick, events } = watch(t, 'conflict', { task_id: 'different' });
  store.save(taskRecords, { id: task.id, session_ids: ['conflict'] });
  tick(8 * minute);
  assert.equal(events()[0].type, 'task.escalation');
  assert.equal(tasks.get(task.id).alert, null);
});

test('unavailable steward leaves a readable pending review without foreign details', t => {
  const { tasks, task, store, tick, events } = watch(t, 'elsewhere', { origin_room: { id: 'other' } });
  store.save('platform-bots', { id: lead.id, enabled: false });
  tick(8 * minute);
  tick(11 * minute);
  assert.deepEqual(events(), []);
  const pending = tasks.listPendingGovernanceNotices('r');
  assert.equal(pending.length, 1);
  assert.equal(pending[0].task_id, task.id);
  assert.match(pending[0].summary, /待核查/);
  assert.doesNotMatch(JSON.stringify(pending), /private detail|elsewhere/);
});

test('a persisted silence survives other alerts and resolves independently', t => {
  const { tasks, task, tick, resume, events } = watch(t, 'persisted');
  const stall = tasks.deliverTaskAlert(task.id, {
    kind: 'stall', source: 'watchdog_silence', summary: 'quiet',
  }, { sessionId: 'persisted' });
  const drift = tasks.deliverTaskAlert(task.id, { kind: 'drift', summary: 'drift' }, { sessionId: 'persisted' });
  tick(11 * minute);
  assert.equal(events().length, 2);
  assert.deepEqual(tasks.get(task.id).active_alerts.map(a => a.id), [stall.id, drift.id]);
  resume();
  tick(0);
  assert.deepEqual(tasks.get(task.id).active_alerts.map(a => a.id), [drift.id]);
});

test('missing or ended sessions cannot steer a live sibling; regular drift keeps its fallback', t => {
  const { tasks, task, session, events } = watch(t, 'live');
  session('ended', { task_id: task.id, status: 'completed' });
  for (const sessionId of [null, 'ended']) {
    tasks.deliverTaskAlert(task.id, { kind: 'stall', summary: 'private detail' }, { sessionId });
    const review = events().at(-1);
    assert.equal(review.type, 'task.escalation');
    assert.equal(review.target_session_id, undefined);
    assert.doesNotMatch(JSON.stringify(review), /private detail/);
  }
  tasks.deliverTaskAlert(task.id, { kind: 'drift', summary: 'drift' });
  assert.equal(events().at(-1).target_session_id, 'live');
});
