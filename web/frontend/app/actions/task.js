import { api, openModal, refresh, render, scheduleRefresh, toast } from '../commands.js';
import { $, esc } from '../dom.js';
import { buildHubQuestionVirtual } from '../hub-feed.js';
import { t } from '../i18n.js';
import { clearRoomPendingPromptOptimistic, scheduleHubItemExit } from '../prompts.js';
import { openReference } from '../references.js';
import { applyRoomWorkState } from '../room-data.js';
import { composerKey, roomById, roomPath, ui } from '../state.js';
import { currentRoomTasks, selectedRoomTask } from '../work-state.js';

function prevRoomTaskAction({ action }) {
  if (!ui.roomId) return;
  const tasks = currentRoomTasks(roomById(ui.roomId));
  if (tasks.length < 2) return;
  const cur = selectedRoomTask(roomById(ui.roomId));
  const curIdx = Math.max(0, tasks.findIndex(t => t.id === cur?.id));
  const nextIdx = action === 'next-room-task'
    ? (curIdx + 1) % tasks.length
    : (curIdx - 1 + tasks.length) % tasks.length;
  ui.selectedTaskIdByRoom[composerKey(ui.roomId)] = tasks[nextIdx].id;
  return render();
}

function stopRoomTaskAction({ element }) {
  if (!ui.roomId) return;
  const room = roomById(ui.roomId);
  const taskId = element.dataset.taskId || selectedRoomTask(room)?.id;
  if (!taskId) return;
  const targetTask = currentRoomTasks(room).find(t => t.id === taskId);
  const isIdleWaiting = Boolean(targetTask && targetTask.status === 'waiting' && !targetTask.gate?.locked && !(targetTask.liveness?.live_session_count > 0));
  const targetRoomId = ui.roomId;
  const taskTitle = targetTask?.title || t('web.composer.task_badge');
  ui.workMenuOpen = false;
  return openModal(
    isIdleWaiting
      ? t('web.actions.task_close_title', { title: taskTitle })
      : t('web.actions.task_cancel_title', { title: taskTitle }),
    '',
    `<p>${esc(isIdleWaiting ? t('web.actions.task_close_body') : t('web.actions.task_cancel_body'))}</p>`,
    async () => {
      const result = await api(roomPath(targetRoomId) + '/tasks/' + encodeURIComponent(taskId), 'POST', { action: 'cancel' });
      const key = composerKey(targetRoomId);
      if (ui.selectedTaskIdByRoom[key] === taskId) delete ui.selectedTaskIdByRoom[key];
      if (ui.draftTaskByRoom[key]?.id === taskId) delete ui.draftTaskByRoom[key];
      if (result?.work_state) applyRoomWorkState(targetRoomId, result.work_state);
      render();
      toast(isIdleWaiting
        ? t('web.actions.task_closed_toast', { title: taskTitle })
        : t('web.actions.task_cancelled_toast', { title: taskTitle }));
    },
    isIdleWaiting ? t('common.close') : t('protect.room.stop.confirm'),
    isIdleWaiting ? {} : { cancelLabel: t('protect.room.stop.cancel'), danger: true },
  );
}

export const taskActions = {
  'select-room-task'({ element }) {
    if (!ui.roomId) return;
    const taskId = element.dataset.taskId;
    if (taskId) ui.selectedTaskIdByRoom[composerKey(ui.roomId)] = taskId;
    return render();
  },
  'prev-room-task': prevRoomTaskAction,
  'next-room-task': prevRoomTaskAction,
  async 'retry-suspended'({ element }) {
    const conversationId = element.dataset.conversation, runId = element.dataset.run;
    await api('/api/executions/retry', 'POST', { target: { kind: 'conversation', id: conversationId }, run_id: runId });
    toast(t('web.actions.suspended_retried'));
    return refresh();
  },
  async 'dismiss-suspended'({ element }) {
    if (!ui.roomId) return;
    const runId = element.dataset.run || undefined, botId = element.dataset.bot || undefined;
    await api(roomPath(ui.roomId) + '/suspended/dismiss', 'POST', { ...(runId ? { run_id: runId } : {}), ...(botId ? { bot_id: botId } : {}) });
    toast(t('web.actions.suspended_dismissed'));
    return refresh();
  },
  'open-execution'({ ref }) { return openReference(ref); },
  'toggle-room-executions'() {
    if (!ui.roomId) return;
    ui.openRoomExecution = ui.openRoomExecution === ui.roomId ? null : ui.roomId;
    ui.workMenuOpen = false;
    return render();
  },
  'close-room-executions'() {
    ui.openRoomExecution = null;
    ui.workMenuOpen = false;
    return render();
  },
  'toggle-work-menu'() {
    ui.workMenuOpen = !ui.workMenuOpen;
    return render();
  },
  'toggle-done-stages'({ element }) {
    const taskId = element.dataset.taskId;
    if (!taskId) return;
    ui.expandedDoneStagesByTask[taskId] = !ui.expandedDoneStagesByTask[taskId];
    return render();
  },
  'jump-open-prompt'({ element }) {
    const msgId = element.dataset.msgId;
    if (msgId) {
      const anchor = $('.messages [data-message-id="' + CSS.escape(msgId) + '"]');
      if (anchor) anchor.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    return;
  },
  async 'approve-room-gate'({ element }) {
    if (!ui.roomId) return;
    const taskId = element.dataset.taskId || null;
    const gateId = element.dataset.gateId || null;
    const goalRev = element.dataset.goalRevision ? Number(element.dataset.goalRevision) : null;
    const taskRev = element.dataset.taskRevision ? Number(element.dataset.taskRevision) : null;
    const targetRoomId = ui.roomId;
    const result = await api(roomPath(targetRoomId) + '/tasks' + (taskId ? '/' + encodeURIComponent(taskId) : ''), 'POST', {
      action: 'approve_gate',
      ...(gateId ? { gate_id: gateId } : {}),
      ...(goalRev != null ? { goal_revision: goalRev } : {}),
      ...(taskRev != null ? { revision: taskRev } : {}),
    });
    if (result?.work_state) applyRoomWorkState(targetRoomId, result.work_state);
    ui.workMenuOpen = false;
    toast(t('web.actions.gate_approved'));
    return render();
  },
  async 'pause-room-wakeup'({ element }) {
    const wakeupId = element.dataset.wakeupId;
    const botId = element.dataset.botId;
    const revision = Number(element.dataset.revision || 1);
    const targetRoomId = ui.roomId;
    if (!wakeupId || !botId || !targetRoomId) return;
    await api('/api/wakeups', 'POST', { bot: botId, id: wakeupId, revision, enabled: false });
    if (ui.roomWorkState && ui.roomWorkState._roomId === targetRoomId) {
      ui.roomWorkState = {
        ...ui.roomWorkState,
        active_wakeups: (ui.roomWorkState.active_wakeups || []).filter(w => w.id !== wakeupId),
      };
    }
    toast(t('web.actions.wakeup_paused'));
    render();
    return refresh();
  },
  async 'resume-room-task'({ element }) {
    if (!ui.roomId) return;
    const targetRoomId = ui.roomId;
    const taskObj = element.dataset.taskId
      ? (roomById(targetRoomId)?.tasks || []).find(tk => tk.id === element.dataset.taskId)
      : selectedRoomTask(roomById(targetRoomId));
    const taskId = element.dataset.taskId || taskObj?.id;
    if (!taskId) return;
    const result = await api(roomPath(targetRoomId) + '/tasks/' + encodeURIComponent(taskId), 'POST', {
      action: 'resume',
      ...(taskObj?.goal_revision ? { goal_revision: taskObj.goal_revision } : {}),
      ...(taskObj?.revision != null ? { revision: taskObj.revision } : {}),
    });
    if (result?.work_state) applyRoomWorkState(targetRoomId, result.work_state);
    ui.workMenuOpen = false;
    toast(t('web.actions.task_resumed'));
    return render();
  },
  'stop-room-task': stopRoomTaskAction,
  'cancel-room-task': stopRoomTaskAction,
  async 'dismiss-task-alert'({ element }) {
    if (!ui.roomId) return;
    const taskId = element.dataset.taskId || selectedRoomTask(roomById(ui.roomId))?.id;
    if (!taskId) return;
    await api(roomPath(ui.roomId) + '/tasks/' + encodeURIComponent(taskId), 'POST', { action: 'dismiss_alert' });
    return refresh();
  },
  async 'dismiss-awaiting-reply'({ element }) {
    const targetRoomId = element.dataset.targetRoom || ui.roomId;
    if (!targetRoomId) return;
    const isCrossRoom = targetRoomId !== ui.roomId;
    const key = composerKey(targetRoomId);
    if (ui.dismissingRooms.has(key)) return;
    ui.dismissingRooms.add(key);
    const taskId = element.dataset.taskId || null;
    const msgId = element.dataset.msgId || null;
    const hubKey = element.dataset.hubKey || (isCrossRoom ? `q:${targetRoomId}:${msgId || taskId || 'pending'}` : null);
    const targetRoom = roomById(targetRoomId);
    const prevHit = isCrossRoom && targetRoom
      ? (Array.isArray(targetRoom.pending_prompts) ? targetRoom.pending_prompts : (targetRoom.pending_prompt ? [targetRoom.pending_prompt] : []))
          .find(p => (msgId && p.message_id === msgId) || (taskId && p.task_id === taskId))
      : null;
    render();
    try {
      await api(roomPath(targetRoomId) + '/dismiss-awaiting-reply', 'POST', {
        ...(taskId ? { task_id: taskId } : {}), ...(msgId ? { message_id: msgId } : {}),
      });
      if (isCrossRoom) {
        clearRoomPendingPromptOptimistic(targetRoomId, msgId, taskId);
        if (ui.hubCrossReply?.roomId === targetRoomId && (!msgId || ui.hubCrossReply.messageId === msgId)) {
          ui.hubCrossReply = null;
        }
        if (hubKey && targetRoom && prevHit) {
          scheduleHubItemExit(hubKey, {
            kind: 'question',
            item: buildHubQuestionVirtual(targetRoom, prevHit),
            statusText: t('web.actions.dismissed_wait_room', { room: targetRoom.name || t('room.groups') }),
            tone: 'muted',
            holdMs: 900,
          });
        }
        scheduleRefresh(180);
      }
    } finally {
      if (!isCrossRoom && key === composerKey(ui.roomId)) await refresh();
      ui.dismissingRooms.delete(key);
      render();
    }
    return;
  },
  async 'clear-room-task'({ element }) {
    const roomId = ui.roomId;
    if (!roomId) return;
    const key = composerKey(roomId);
    const taskId = element.dataset.taskId || selectedRoomTask(roomById(roomId))?.id;
    const url = taskId ? roomPath(roomId) + '/tasks/' + encodeURIComponent(taskId) : roomPath(roomId) + '/tasks';
    await api(url, 'POST', { action: 'clear' });
    if (taskId && ui.selectedTaskIdByRoom[key] === taskId) delete ui.selectedTaskIdByRoom[key];
    if (taskId && ui.draftTaskByRoom[key]?.id === taskId) delete ui.draftTaskByRoom[key];
    return refresh();
  },
  'scroll-to-work'() {
    const messages = $('.messages');
    if (messages?._summonChatScroll?.toBottom) messages._summonChatScroll.toBottom(true);
    else if (messages) messages.scrollTo({ top: messages.scrollHeight, behavior: 'smooth' });
    return;
  },
};
