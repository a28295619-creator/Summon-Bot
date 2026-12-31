import { approvalQuestion, packProgress, reinviteSummary } from './ui-hints.js';
import { executionLabel } from './bot-editor.js';
import { esc } from './dom.js';
import { t } from './i18n.js';
import { nameOf } from './identity.js';
import { mergedRoomMessages, ui } from './state.js';
import { findPromptAnswer } from './timeline.js';
import {
  LIVE_EXEC_STATUSES, currentRoomTasks, currentRoomWorkState, formatElapsedClock,
  parseTimestampMs,
} from './work-state.js';

function formatCompactNextDue(ms) {
  const diff = Math.max(0, Number(ms || 0) - Date.now());
  if (diff < 60_000) return t('time.soon');
  const min = Math.round(diff / 60_000);
  if (min < 60) return t('time.in_minutes', { count: min });
  const h = Math.floor(min / 60);
  const rem = min % 60;
  return rem ? t('time.in_hours_minutes', { hours: h, minutes: rem }) : t('time.in_hours', { count: h });
}

function formatGoalProgress(task) {
  const steps = Array.isArray(task.steps) ? task.steps : [];
  const total = steps.length > 0 ? steps.length : (task.progress?.total ?? 0);
  if (total > 1) {
    const done = steps.length > 0 ? steps.filter(s => s.status === 'done').length : (task.progress?.done ?? 0);
    const inProgress = steps.length > 0 ? steps.filter(s => s.status === 'in_progress').length : (task.progress?.in_progress ?? 0);
    const blocked = steps.length > 0 ? steps.filter(s => s.status === 'blocked').length : (task.progress?.blocked ?? 0);
    const waiting = steps.length > 0 ? steps.filter(s => s.status === 'waiting').length : (task.progress?.waiting ?? 0);
    const skipped = steps.length > 0 ? steps.filter(s => s.status === 'skipped').length : (task.progress?.skipped ?? 0);
    const parts = [t('work.stage_done_count', { done, total })];
    if (task.status !== 'completed') {
      if (inProgress > 0) parts.push(t('work.stage_in_progress_count', { count: inProgress }));
      if (blocked > 0) parts.push(t('work.stage_blocked_count', { count: blocked }));
      else if (waiting > 0 && inProgress === 0) parts.push(t('work.stage_waiting_count', { count: waiting }));
    }
    if (skipped > 0) parts.push(t('work.stage_skipped_count', { count: skipped }));
    return parts.join(' · ');
  }
  if (task.gate?.total) {
    return `${Math.min(task.gate.total, task.gate.current ?? 0)}/${task.gate.total}`;
  }
  return '';
}

function renderLiveExecRow(ex, compact = true) {
  const botId = ex.execution_actor?.id || ex.bot_id;
  const actorName = botId ? nameOf(botId) : executionLabel(ex);
  const isWait = ['needs_input', 'awaiting_input'].includes(ex.status);
  const quietMs = Number(ex.silent_ms || 0);
  const isQuiet = !isWait && quietMs >= 120_000;
  const tone = (isWait || isQuiet) ? 'warn' : 'ok';
  const isLive = !isWait && !isQuiet;
  // Prioritize Bot's clean work_summary over raw truncated live_progress!
  const primaryText = isWait
    ? (approvalQuestion(ex.pending_requests?.[0]) || ex.waiting_reason || ex.pending_requests?.[0]?.question || t('web.exec_drawer.waiting_action'))
    : (packProgress(ex) || ex.work_summary || ex.live_progress || executionLabel(ex));
  const startedMs = parseTimestampMs(ex.created_at) || 0;
  const elapsed = isLive && startedMs ? formatElapsedClock(Date.now() - startedMs) : '';
  const openAttrs = ex.execution_ref
    ? `data-action="open-execution" data-kind="${esc(ex.execution_ref.kind)}" data-id="${esc(ex.execution_ref.id)}"`
    : '';
  const logsLabel = esc(t('work.logs'));
  if (compact) {
    return `
        <div class="work-live-item ${ex.execution_ref ? 'is-clickable' : ''}" ${openAttrs}>
          <div class="work-live-left">
            <span class="work-dot is-sm is-${esc(tone)} ${isLive ? 'is-live' : ''}"></span>
            <span class="work-live-actor">${esc(actorName)}</span>
            <span class="work-live-sep">·</span>
            <span class="work-live-text is-${esc(tone)} ${isLive ? 'shimmer-status' : ''}">${esc(primaryText)}</span>
          </div>
          <div class="work-live-right">
            ${elapsed ? `<span class="work-row-time" ${startedMs ? `data-live-timer data-started-at="${startedMs}"` : ''}>${esc(elapsed)}</span>` : ''}
            ${ex.execution_ref ? `<span class="work-row-log-hint">${logsLabel}</span>` : ''}
          </div>
        </div>
      `;
  }
  return `
      <div class="work-row ${ex.execution_ref ? 'is-clickable' : ''}" ${openAttrs}>
        <div class="work-row-top">
          <div class="work-row-left">
            <span class="work-dot is-${esc(tone)} ${isLive ? 'is-live' : ''}"></span>
            <span class="work-row-title">${esc(primaryText)}</span>
            <span class="work-row-owner">${esc(actorName)}</span>
          </div>
          <div class="work-row-right">
            ${elapsed ? `<span class="work-row-time" ${startedMs ? `data-live-timer data-started-at="${startedMs}"` : ''}>${esc(elapsed)}</span>` : ''}
            ${ex.execution_ref ? `<span class="work-row-log-hint">${logsLabel}</span>` : ''}
          </div>
        </div>
      </div>
    `;
}

function groupDrawerSessions(tasks, liveExecutions) {
  const sessionExecs = liveExecutions.filter(e => e.execution_ref?.kind === 'session');
  const boundSessionIds = new Set();

  // Match live sessions to each top-level goal
  const goalModels = tasks.map(task => {
    const taskSessionSet = new Set(task.session_ids || []);
    const matched = sessionExecs.filter(e =>
      e.task_id === task.id
      || taskSessionSet.has(e.execution_ref?.id)
      || (tasks.length === 1 && !e.task_id),
    );
    for (const ex of matched) {
      if (ex.execution_ref?.id) boundSessionIds.add(ex.execution_ref.id);
    }
    // Prefer heavy sessions (agy/codex/opencode/pi & long exec); hide 1s read-only exec noise
    const heavy = matched.filter(e => e.is_heavy !== false);
    const displayExecs = heavy.length ? heavy : matched.slice(0, 1);
    return { task, matched, displayExecs };
  });

  // Loose ad-hoc live sessions not bound to any formal goal
  const looseExecs = sessionExecs
    .filter(e => !boundSessionIds.has(e.execution_ref?.id))
    .filter((e, _i, arr) => e.is_heavy !== false || !arr.some(x => x.is_heavy !== false));
  return { goalModels, looseExecs };
}

function renderWorkMenu(goalModels, looseExecs, wakeups, lockedTask) {
  const multiGoal = goalModels.length > 1;
  const hasMultipleThings = multiGoal || (goalModels.length + looseExecs.length) > 1 || wakeups.length > 0;
  const singleGoal = goalModels.length === 1 ? goalModels[0].task : null;
  const singleGoalIdle = Boolean(singleGoal && singleGoal.status === 'waiting' && !singleGoal.gate?.locked && !goalModels[0].matched.length);
  const stopTriggerLabel = lockedTask
    ? t('protect.room.stop.trigger_end')
    : (hasMultipleThings || singleGoalIdle)
      ? t('protect.room.stop.trigger_all')
      : t('protect.room.stop.trigger');

  return `
    <div class="work-menu-wrap">
      <button type="button" class="work-menu-trigger" data-action="toggle-work-menu" aria-label="${esc(t('common.more_actions'))}" aria-expanded="${Boolean(ui.workMenuOpen)}">⋯</button>
      ${ui.workMenuOpen ? `<div class="work-menu-pop" role="menu">
        ${singleGoal && (singleGoalIdle || hasMultipleThings) ? `<button type="button" class="work-menu-item is-danger" data-action="cancel-room-task" data-task-id="${esc(singleGoal.id)}">${esc(singleGoalIdle ? (hasMultipleThings ? t('web.exec_drawer.close_this_item') : t('web.exec_drawer.close_task')) : t('web.exec_drawer.cancel_current_item'))}</button>` : ''}
        <button type="button" class="work-menu-item is-danger" data-action="stop-room">${esc(stopTriggerLabel)}</button>
      </div>` : ''}
    </div>
  `;
}

function renderPromptBanner(openPrompts) {
  const first = openPrompts[0];
  if (!first) return '';
  const title = reinviteSummary(first)?.question || first.title || first.preview || t('web.exec_drawer.click_to_view');
  return `
    <button type="button" class="work-prompt-banner" data-action="jump-open-prompt" data-msg-id="${esc(first.message_id)}">
      <span class="work-dot is-warn"></span>
      <span class="work-prompt-text">${esc(t('web.exec_drawer.pending_confirm_banner', { title }))}</span>
      <span class="work-prompt-go">${esc(t('web.exec_drawer.view_arrow'))}</span>
    </button>
  `;
}

function renderStageStatus({ task, displayExecs, livenessState, isGoalLive }, flat) {
  if (displayExecs.length) {
    return `<div class="work-stage-live-list${flat ? ' is-flat' : ''}">${displayExecs.map(ex => renderLiveExecRow(ex, true)).join('')}</div>`;
  }
  if (task.gate?.locked) {
    const fallback = flat ? t('room.pending_confirm') : t('web.exec_drawer.stage_done_awaiting_confirm');
    return `<div class="work-stage-note is-warn">● ${esc(task.gate.reason || fallback)}</div>`;
  }
  if (task.stalled || livenessState === 'stalled' || livenessState === 'quiet') {
    const min = Math.max(1, Math.floor((task.liveness?.silent_ms || 120_000) / 60_000));
    return `<div class="work-stage-note is-warn">${esc(t('work.no_process_quiet', { minutes: min }))}</div>`;
  }
  if (task.status === 'waiting') {
    return `<div class="work-stage-note is-warn">${esc(task.waiting_reason || t('work.waiting'))}</div>`;
  }
  if (task.live_summary) {
    return `<div class="work-stage-note ${isGoalLive ? 'shimmer-status' : ''}">${esc(task.live_summary)}</div>`;
  }
  return '';
}

function renderRoadmap(model, steps) {
  const { task, isGoalLive, goalTone } = model;
  const doneStages = steps.filter(s => s.status === 'done');
  const skippedStages = steps.filter(s => s.status === 'skipped');
  const inProgressStages = steps.filter(s => s.status === 'in_progress');
  const blockedOrWaitingStages = steps.filter(s => s.status === 'waiting' || s.status === 'blocked');
  const activeStages = [...inProgressStages, ...blockedOrWaitingStages];
  const pendingStages = steps.filter(s => s.status === 'pending');
  const doneExpanded = Boolean(ui.expandedDoneStagesByTask[task.id]);

  const activeInnerHtml = renderStageStatus(model, false);
  const activeHtml = activeStages.length ? `
        <div class="work-stage-active">
          ${activeStages.map(stage => {
            const stageLive = stage.status === 'in_progress' && isGoalLive;
            const stageTone = stage.status === 'in_progress' ? goalTone : 'warn';
            return `
              <div class="work-stage-active-head">
                <div class="work-stage-active-left">
                  <span class="work-dot is-sm is-${esc(stageTone)} ${stageLive ? 'is-live' : ''}"></span>
                  <span class="work-stage-active-title">${esc(stage.title)}</span>
                </div>
                ${stage.gate_hint ? `<span class="work-stage-hint">${esc(stage.gate_hint)}</span>` : ''}
              </div>
            `;
          }).join('')}
          ${activeInnerHtml}
        </div>
      ` : (activeInnerHtml || '');

  const pendingHtml = pendingStages.length ? `
        <div class="work-stage-pending-list">
          ${pendingStages.map(s => `
            <div class="work-stage-pending">
              <div class="work-stage-pending-left">
                <span class="work-stage-circle">○</span>
                <span class="work-stage-pending-title">${esc(s.title)}</span>
              </div>
              ${s.gate_hint ? `<span class="work-stage-hint is-faint">${esc(s.gate_hint)}</span>` : ''}
            </div>
          `).join('')}
        </div>
      ` : '';

  const doneHtml = doneStages.length ? (
    doneStages.length === 1 && !doneExpanded
      ? `<div class="work-stage-done-one"><span class="work-stage-check">✓</span><span class="work-stage-done-title">${esc(doneStages[0].title)}</span></div>`
      : `<div class="work-stage-done-group">
               <button type="button" class="work-stage-done-toggle" data-action="toggle-done-stages" data-task-id="${esc(task.id)}" aria-expanded="${doneExpanded}">
                 <span class="work-stage-check">✓</span>
                 <span>${esc(t('work.done_stages', { count: doneStages.length }))}</span>
                 <span class="work-stage-caret">${doneExpanded ? '▾' : '▸'}</span>
               </button>
               ${doneExpanded ? `<div class="work-stage-done-list">
                 ${doneStages.map(s => `<div class="work-stage-done-item">✓ ${esc(s.title)}</div>`).join('')}
               </div>` : ''}
             </div>`
  ) : '';

  const skippedHtml = skippedStages.length
    ? `<div class="work-stage-pending-list">
        ${skippedStages.map(s => `<div class="work-stage-pending"><div class="work-stage-pending-left"><span class="work-stage-circle">⊘</span><span class="work-stage-pending-title">${esc(t('web.exec_drawer.stage_skipped_title', { title: s.title }))}</span></div></div>`).join('')}
      </div>`
    : '';

  return `${activeHtml}${pendingHtml}${skippedHtml}${doneHtml}`;
}

function renderDrawerGoal({ task, displayExecs }, gIdx, multiGoal, menuHtml) {
  const steps = Array.isArray(task.steps) ? task.steps : [];
  const livenessState = task.liveness?.state || (displayExecs.length ? 'working' : (task.status === 'waiting' ? 'waiting' : 'idle'));
  const isGoalLive = livenessState === 'working' && !task.gate?.locked && task.status !== 'completed';
  const goalTone = task.status === 'completed' ? 'ok' : (isGoalLive ? 'ok' : 'warn');
  const progText = formatGoalProgress(task);
  const isIdleWaiting = task.status === 'waiting' && !task.gate?.locked && !displayExecs.length;
  const model = { task, displayExecs, livenessState, isGoalLive, goalTone };
  const hasIncompleteSteps = steps.some(s => s.status !== 'done');
  const bodyHtml = task.status === 'completed'
    ? (steps.length >= 1 && hasIncompleteSteps
      ? `<div class="work-stage-note is-ok">✓ ${esc(t('web.exec_drawer.closed_preserving_steps'))}</div>${renderRoadmap(model, steps)}`
      : `<div class="work-stage-note is-ok">✓ ${esc(t('work.completed'))}</div>`)
    : steps.length > 1 ? renderRoadmap(model, steps) : renderStageStatus(model, true);

  return `
      <div class="work-goal-block ${gIdx > 0 ? 'has-sep' : ''}">
        <div class="work-goal-head">
          <div class="work-goal-left">
            <span class="work-dot is-${esc(goalTone)} ${isGoalLive ? 'is-live' : ''}"></span>
            <span class="work-goal-title">${esc(task.title)}</span>
            ${progText ? `<span class="work-goal-prog">${esc(progText)}</span>` : ''}
          </div>
          <div class="work-goal-right">
            ${multiGoal ? `<button type="button" class="work-row-cancel" data-action="cancel-room-task" data-task-id="${esc(task.id)}">${esc(isIdleWaiting ? t('common.close') : t('common.cancel'))}</button>` : ''}
            ${gIdx === 0 ? menuHtml : ''}
          </div>
        </div>
        ${bodyHtml}
      </div>
    `;
}

function renderLooseExecutions(looseExecs, fallbackLive, hasGoals, menuHtml) {
  return looseExecs.length ? `
    <div class="work-loose-list ${hasGoals ? 'has-sep' : ''}">
      ${looseExecs.map((ex, idx) => `
        <div class="work-loose-wrap">
          ${renderLiveExecRow(ex, false)}
          ${!hasGoals && idx === 0 ? `<div class="work-loose-menu">${menuHtml}</div>` : ''}
        </div>
      `).join('')}
    </div>
  ` : (fallbackLive.length ? `
    <div class="work-loose-list">
      ${fallbackLive.map((it, idx) => `
        <div class="work-row">
          <div class="work-row-top">
            <div class="work-row-left">
              <span class="work-dot is-ok is-live"></span>
              <span class="work-row-title">${esc(it.text || t('activity.processing'))}</span>
              <span class="work-row-owner">${esc(it.name || '')}</span>
            </div>
            <div class="work-row-right">${idx === 0 ? menuHtml : ''}</div>
          </div>
        </div>
      `).join('')}
    </div>
  ` : '');
}

function renderActiveWakeups(wakeups) {
  return wakeups.length ? `
    <div class="work-wakeups-list">
      ${wakeups.map(w => {
        const label = w.note || (w.bot_name ? t('web.exec_drawer.bot_scheduled_reminder', { bot: w.bot_name }) : t('web.exec_drawer.scheduled_reminder'));
        return `
        <div class="work-wakeup-row">
          <span class="work-wakeup-text">⏰ ${esc(label)} · <span class="work-wakeup-due">${esc(formatCompactNextDue(w.next_due))}</span></span>
          <button type="button" class="work-wakeup-close" data-action="pause-room-wakeup" data-wakeup-id="${esc(w.id)}" data-bot-id="${esc(w.bot_id)}" data-revision="${esc(w.revision || 1)}">${esc(t('common.close'))}</button>
        </div>
      `;
      }).join('')}
    </div>
  ` : '';
}

function renderGateAction(lockedTask, stalledTask) {
  return lockedTask ? `
    <div class="work-gate-action">
      <button type="button" class="work-gate-approve-btn" data-action="approve-room-gate" data-task-id="${esc(lockedTask.id)}" ${lockedTask.gate?.gate_id ? `data-gate-id="${esc(lockedTask.gate.gate_id)}"` : ''} data-goal-revision="${esc(lockedTask.goal_revision || 1)}" data-task-revision="${esc(lockedTask.revision ?? 0)}">${esc(t('work.continue_next_stage'))}</button>
    </div>
  ` : stalledTask ? `
    <div class="work-gate-action">
      <button type="button" class="work-gate-approve-btn" data-action="resume-room-task" data-task-id="${esc(stalledTask.id)}">${esc(t('work.resume_task'))}</button>
    </div>
  ` : '';
}

export function renderRoomExecutionDrawer(room, liveItems) {
  if (ui.openRoomExecution !== room.id) return '';
  const ws = currentRoomWorkState(room);
  const tasks = currentRoomTasks(room);
  const openPrompts = Array.isArray(ws?.open_prompts) ? ws.open_prompts : [];
  const liveExecutions = (Array.isArray(ws?.live_executions) ? ws.live_executions : (ui.roomExecutions || []))
    .filter(e => LIVE_EXEC_STATUSES.has(e.status))
    .sort((a, b) => String(b.updated_at || b.created_at || '').localeCompare(String(a.updated_at || a.created_at || '')));
  const wakeups = Array.isArray(ws?.active_wakeups) ? ws.active_wakeups : [];

  const lockedTask = tasks.find(t => t.gate?.locked) || null;
  const stalledTask = !lockedTask ? tasks.find(t => t.stalled) : null;
  const { goalModels, looseExecs } = groupDrawerSessions(tasks, liveExecutions);
  // Fallback synthetic live items if a bot is thinking with no goal & no session yet
  const fallbackLive = (!goalModels.length && !looseExecs.length && Array.isArray(liveItems)) ? liveItems : [];

  if (!goalModels.length && !looseExecs.length && !fallbackLive.length && !openPrompts.length && !wakeups.length) {
    return '';
  }

  const menuHtml = renderWorkMenu(goalModels, looseExecs, wakeups, lockedTask);
  const promptBannerHtml = renderPromptBanner(openPrompts);
  const goalsHtml = goalModels.map((goal, index) => renderDrawerGoal(goal, index, goalModels.length > 1, menuHtml)).join('');
  const looseHtml = renderLooseExecutions(looseExecs, fallbackLive, goalModels.length > 0, menuHtml);
  const wakeupsHtml = renderActiveWakeups(wakeups);
  const gateActionHtml = renderGateAction(lockedTask, stalledTask);

  return `<section class="bot-execution-drawer work-panel-drawer" role="region" aria-label="${esc(t('web.exec_drawer.region_a11y'))}">
    ${promptBannerHtml}
    <div class="work-goals-scroll">${goalsHtml}${looseHtml}</div>
    ${wakeupsHtml}
    ${gateActionHtml}
  </section>`;
}

function taskHasAlert(task) {
  return Boolean(task?.alert && !task.alert.resolved);
}

function goalStepSnapshot(task) {
  if (!task) return null;
  const steps = Array.isArray(task.steps) ? task.steps : [];
  const total = steps.length;
  const done = steps.filter(s => s.status === 'done' || s.status === 'skipped').length;
  const active = steps.find(s => s.status === 'in_progress')
    || steps.find(s => s.status === 'waiting' || s.status === 'awaiting_user')
    || steps.find(s => s.status === 'blocked')
    || steps.find(s => s.status === 'pending')
    || steps.at(-1)
    || null;
  const activeIdx = active ? steps.findIndex(s => s.id === active.id) + 1 : total;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return { steps, total, done, active, activeIdx, pct };
}

function goalIntentBadge(task) {
  if (task?.intent === 'execute') {
    return { text: t('web.exec_drawer.intent_execute'), cls: 'is-execute', title: t('web.exec_drawer.intent_execute_title') };
  }
  return { text: t('web.exec_drawer.intent_inquiry'), cls: 'is-inquiry', title: t('web.exec_drawer.intent_inquiry_title') };
}

function renderGoalStepMarker(step, index) {
  if (step.status === 'done') return `<span class="goal-step-marker is-done" aria-label="${esc(t('web.exec_drawer.step_done'))}">✓</span>`;
  if (step.status === 'in_progress') return `<span class="goal-step-marker is-progress" aria-label="${esc(t('web.exec_drawer.step_in_progress'))}"><span class="goal-step-pulse"></span></span>`;
  if (step.status === 'waiting' || step.status === 'awaiting_user') return `<span class="goal-step-marker is-waiting" aria-label="${esc(t('work.waiting'))}">◷</span>`;
  if (step.status === 'blocked') return `<span class="goal-step-marker is-blocked" aria-label="${esc(t('web.exec_drawer.step_blocked'))}">!</span>`;
  if (step.status === 'skipped') return `<span class="goal-step-marker is-skipped" aria-label="${esc(t('prompt.skipped'))}">—</span>`;
  return `<span class="goal-step-marker is-pending" aria-label="${esc(t('web.exec_drawer.step_pending'))}">${index + 1}</span>`;
}

function findUnansweredRoomPrompt(room) {
  if (!room?.id || ui.roomId !== room.id) return null;
  const timeline = mergedRoomMessages(room.id, ui.messages);
  for (let i = timeline.length - 1; i >= 0; i--) {
    const msg = timeline[i];
    if (msg.senderId === 'user' || !msg.prompt?.questions?.length) continue;
    if (!findPromptAnswer(msg, timeline)) return msg;
  }
  return null;
}

function goalAwaitingContext(room, task, snap) {
  const promptMsg = task?.has_prompt ? findUnansweredRoomPrompt(room) : null;
  const promptText = promptMsg?.prompt?.title || promptMsg?.prompt?.questions?.[0]?.label || '';
  const waitReason = task?.waiting_reason || '';
  const stepNote = snap?.active?.note || '';
  const detail = promptText || waitReason || stepNote;
  return {
    hasExplicitQuestion: Boolean(detail),
    detail,
    badgeText: task?.status_label || (promptText ? t('room.pending_confirm') : t('work.waiting')),
    promptMsg,
  };
}
