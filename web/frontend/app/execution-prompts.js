import { approvalQuestion, reinviteView } from './ui-hints.js';
import { avatar } from './avatars.js';
import { api, refresh, render, toast } from './commands.js';
import { esc, icon } from './dom.js';
import { t } from './i18n.js';
import { nameOf } from './identity.js';
import { isInstantSingleChoicePrompt, isPromptReady } from './prompt-card.js';
import { isArchivedRoom, mergedRoomMessages, newClientId, ui } from './state.js';
import { findPromptAnswer } from './timeline.js';

export function activeRoomPendingRequests() {
  const items = [];
  for (const exec of ui.roomExecutions || []) {
    if (!exec?.pending_requests?.length) continue;
    for (const req of exec.pending_requests) {
      const key = JSON.stringify([exec.execution_ref, exec.control_version, req.request_id]);
      items.push({ exec, req, key });
    }
  }
  return items;
}

function execSkipChoiceId(choices = []) {
  return choices.find(c => ['cancel', 'decline', 'deny'].includes(c.id))?.id || null;
}

export function isExecPromptSecret(key, req = null) {
  if (ui.execPromptMasked.has(key)) return ui.execPromptMasked.get(key);
  if (req && typeof req === 'object') {
    return Boolean(req.secret || req.masked || req.kind === 'secret' || req.input_type === 'password');
  }
  return false;
}

export function renderRoomPendingPrompts() {
  const items = activeRoomPendingRequests();
  if (!items.length) return '';
  return `<div class="chat-pending-prompts">${items.map(({ exec, req, key }) => {
    const isApproval = req.kind === 'approval';
    const busy = ui.execPromptBusy.has(key);
    const currentVal = ui.execPromptDrafts.get(key) ?? '';
    const choices = req.choices || [];
    const isSecretText = !choices.length && isExecPromptSecret(key, req);
    const skipId = isApproval ? null : execSkipChoiceId(choices);
    const question = approvalQuestion(req) ?? req.question;
    const actorLabel = nameOf(exec.execution_actor?.id || exec.bot_id);
    const keySlug = key.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
    const inputId = 'exec-prompt-' + keySlug;
    const body = choices.length
      ? `<div class="prompt-options">${choices.map(choice => {
          const cid = choice.id;
          const selected = currentVal === cid;
          const isAccept = cid === 'accept';
          const isDeny = ['deny', 'decline', 'cancel'].includes(cid);
          const toneClass = isAccept ? 'tone-primary' : isDeny ? 'tone-danger' : '';
          const choiceLabel = isApproval
            ? (isAccept ? t('protect.auth.exec.confirm') : cid === 'cancel' ? t('protect.auth.exec.cancel') : isDeny ? t('protect.auth.exec.decline') : (choice.label || cid))
            : (choice.label || cid);
          return `<button type="button" id="${esc('exec-opt-' + keySlug + '-' + cid)}" class="prompt-option ${selected ? 'selected' : ''} ${toneClass}"
            data-action="exec-prompt-select" data-exec-key="${esc(key)}" data-choice-id="${esc(cid)}" aria-pressed="${selected}" ${!ui.protocolReady || busy ? 'disabled' : ''}>
            <span class="prompt-option-indicator is-radio" aria-hidden="true">${selected ? icon('check', 12) : ''}</span>
            <span class="prompt-option-copy"><span class="prompt-option-label">${esc(choiceLabel)}${busy && selected ? `<em class="prompt-rec-badge">${esc(t('common.submitting'))}</em>` : ''}</span></span>
          </button>`;
        }).join('')}</div>`
      : `<div class="prompt-custom-wrap"><input type="${isSecretText ? 'password' : 'text'}" id="${esc(inputId)}" class="exec-prompt-input prompt-custom-input"
          data-exec-key="${esc(key)}" value="${esc(currentVal)}" placeholder="${esc(isSecretText ? t('web.prompt.exec_secret_placeholder') : t('web.prompt.placeholder_text'))}"
          ${isSecretText ? 'autocomplete="off" spellcheck="false"' : ''} ${busy ? 'disabled' : ''}></div>`;
    const secretToggleBtn = !choices.length
      ? `<button type="button" class="exec-secret-toggle ${isSecretText ? 'active' : ''}" data-action="exec-prompt-toggle-secret" data-exec-key="${esc(key)}" ${busy ? 'disabled' : ''}>${icon('lock', 12)} ${esc(t('web.prompt.exec_secret_toggle'))}</button>`
      : '';
    const submitBtnText = busy
      ? t('common.submitting')
      : isSecretText
        ? t('protect.auth.secret.submit')
        : isApproval
          ? t('protect.auth.exec.confirm')
          : t('prompt.submit_answer');
    const skipBtnText = t('prompt.skip');
    const footHtml = !choices.length
      ? `<div class="prompt-card-foot">
          <span class="prompt-enter-hint">${esc(t('prompt.enter_submit'))}</span>
          <button type="button" class="primary-button prompt-submit-btn ${isSecretText ? 'prompt-secret-open-btn' : ''}" data-action="exec-prompt-submit" data-exec-key="${esc(key)}" ${!ui.protocolReady || busy || !String(currentVal).trim() ? 'disabled' : ''}>${esc(submitBtnText)}</button>
        </div>`
      : skipId
        ? `<div class="prompt-card-foot">
            <button type="button" class="secondary-button prompt-skip-btn" data-action="exec-prompt-skip" data-exec-key="${esc(key)}" ${!ui.protocolReady || busy ? 'disabled' : ''}>${esc(skipBtnText)}</button>
          </div>`
        : '';
    const regionAttr = isSecretText
      ? ` role="region" aria-label="${esc(t('protect.auth.secret.a11y_region'))}"`
      : isApproval
        ? ` role="region" aria-label="${esc(t('protect.auth.exec.a11y_region'))}"`
        : '';
    const badgeHtml = isSecretText
      ? `${icon('shield', 12)} ${esc(t('protect.auth.secret.badge'))}`
      : esc(isApproval ? t('protect.auth.exec.badge') : t('web.prompt.exec_question_badge'));
    return `<div class="prompt-card exec-pending-card ${isSecretText ? 'is-secret' : isApproval ? 'is-permission' : 'is-question'}" data-exec-key="${esc(key)}"${regionAttr}>
      <div class="prompt-card-head">
        <span class="prompt-kind-badge">${badgeHtml}</span>
        <strong class="prompt-title">${esc(actorLabel)}${exec.engine ? ` · ${esc(exec.engine)}` : ''}</strong>
        ${secretToggleBtn}
      </div>
      ${question ? `<p class="exec-pending-question">${esc(question)}</p>` : ''}
      ${body}
      ${footHtml}
    </div>`;
  }).join('')}</div>`;
}

export async function submitExecPromptCard(key, overrideValue = null) {
  const item = activeRoomPendingRequests().find(entry => entry.key === key);
  if (!item || ui.execPromptBusy.has(key) || !ui.protocolReady) return;
  const val = String(overrideValue ?? ui.execPromptDrafts.get(key) ?? '').trim();
  if (!val) return;
  const isSecretText = !overrideValue && !(item.req.choices || []).length && isExecPromptSecret(key, item.req);
  ui.execPromptBusy.add(key);
  render();
  try {
    if (isSecretText && item.exec.execution_ref?.kind === 'session') {
      await api('/api/secrets/deliver', 'POST', {
        target: {
          kind: 'session_input',
          session_id: item.exec.execution_ref.id,
          control_version: item.exec.control_version,
          request_id: item.req.request_id,
        },
        fields: { input: val },
      }, { clientId: newClientId() });
    } else {
      await api('/api/executions/input', 'POST', {
        target: item.exec.execution_ref,
        kind: 'reply',
        control_version: item.exec.control_version,
        request_id: item.req.request_id,
        input: val,
      }, { clientId: newClientId() });
    }
    ui.execPromptDrafts.delete(key);
    ui.execPromptMasked.delete(key);
    const skipId = item.req.kind === 'approval' ? null : execSkipChoiceId(item.req.choices || []);
    toast(
      overrideValue && overrideValue === skipId
        ? t('web.prompt.exec_skipped_toast')
        : isSecretText
          ? t('protect.auth.secret.done')
          : item.req.kind === 'approval'
            ? t('protect.auth.exec.submitted')
            : t('web.prompt.exec_submitted_toast'),
    );
    await refresh();
  } finally {
    ui.execPromptBusy.delete(key);
    render();
  }
}

export async function skipExecPromptCard(key) {
  const item = activeRoomPendingRequests().find(entry => entry.key === key);
  if (!item) return;
  const skipId = item.req.kind === 'approval' ? null : execSkipChoiceId(item.req.choices || []);
  if (!skipId) return;
  return submitExecPromptCard(key, skipId);
}

export function collectRoomPendingActions(room) {
  if (!room?.id || isArchivedRoom(room)) return [];
  const timeline = ui.messagesRoomId === room.id ? mergedRoomMessages(room.id, ui.messages) : [];
  const structured = [];
  const pending = room.pending_prompt;
  const openReply = pending?.kind === 'reply' ? { type: 'reply', kind: 'reply', message: {
    id: pending.message_id,
    senderId: pending.sender_id,
    senderName: pending.sender_name,
    title: pending.title || '',
    content: pending.content || pending.preview || '',
    preview: pending.preview || '',
  } } : null;
  for (let i = timeline.length - 1; i >= 0; i--) {
    const msg = timeline[i];
    if (!msg || msg.senderId === 'user' || msg.senderId === 'system') continue;
    if (msg.prompt?.questions?.length) {
      if (!findPromptAnswer(msg, timeline)) {
        structured.push({ type: 'prompt', kind: msg.prompt.kind || 'question', message: msg });
      }
    }
  }
  const rank = item => (['secret', 'permission', 'confirm'].includes(item.kind) ? 0 : item.kind === 'question' ? 1 : 2);
  structured.sort((a, b) => rank(a) - rank(b));
  const items = openReply ? [...structured, openReply] : structured;
  if (!items.length) {
    const waitingTasks = (ui.roomTasks || []).filter(tk => {
      if (!tk || !['waiting', 'awaiting_user'].includes(tk.status) || tk.gate?.locked || tk.user_replied_at || tk.runtime_status) return false;
      const hasAwaitingStep = Array.isArray(tk.steps) && tk.steps.some(s => s.status === 'awaiting_user');
      return Boolean(tk.awaiting_user || tk.status === 'awaiting_user' || tk.has_prompt || hasAwaitingStep);
    });
    if (waitingTasks.length) {
      items.push({ type: 'task_waiting', kind: 'task_waiting', task: waitingTasks[0] });
    }
  }
  return items;
}

function renderDockInlinePromptForm(message) {
  const prompt = message?.prompt;
  if (!prompt?.questions?.length) return '';
  const kind = prompt.kind || 'question';
  const isProtectedGrant = kind === 'permission' || kind === 'confirm';
  const draft = ui.promptDrafts.get(message.id) || {};
  const busy = ui.promptSubmitting.has(message.id);
  const ready = isPromptReady(prompt, draft);
  const instantSingle = isInstantSingleChoicePrompt(prompt);
  const instantCustom = instantSingle && Boolean(prompt.questions[0].allow_custom);
  const hasInstantCustomText = instantCustom && Boolean((draft[prompt.questions[0].id]?.custom || '').trim());
  const submitLabel = kind === 'permission'
    ? t('protect.auth.grant.confirm_permission')
    : kind === 'confirm'
      ? t('protect.auth.grant.confirm_action')
      : t('prompt.submit_choice');
  const skipLabel = isProtectedGrant ? t('protect.auth.grant.skip') : t('prompt.skip');
  const questionsHtml = prompt.questions.map((q, qIndex) => {
    const qDraft = draft[q.id] || { selected: [], custom: '' };
    const modeTag = q.mode === 'multi' ? t('prompt.mode_multi') : q.mode === 'text' ? t('prompt.mode_text') : t('prompt.mode_single');
    const optionsHtml = q.mode !== 'text' ? `<div class="prompt-options">${(q.options || []).map(opt => {
      const selected = qDraft.selected.includes(opt.id);
      const toneClass = opt.tone === 'primary' ? 'tone-primary' : opt.tone === 'danger' ? 'tone-danger' : '';
      return `<button type="button" class="prompt-option ${selected ? 'selected' : ''} ${toneClass}"
        data-action="prompt-toggle" data-msg-id="${esc(message.id)}" data-qid="${esc(q.id)}" data-opt-id="${esc(opt.id)}" data-mode="${esc(q.mode)}"${instantSingle ? ' data-instant="1"' : ''}
        aria-pressed="${selected}" ${!ui.protocolReady || busy ? 'disabled' : ''}>
        <span class="prompt-option-indicator ${q.mode === 'multi' ? 'is-checkbox' : 'is-radio'}" aria-hidden="true">${selected ? icon('check', 12) : ''}</span>
        <span class="prompt-option-copy">
          <span class="prompt-option-label">${esc(opt.label)}${busy && selected && instantSingle ? `<em class="prompt-rec-badge">${esc(t('common.submitting'))}</em>` : opt.recommended ? `<em class="prompt-rec-badge">${esc(t('prompt.recommended'))}</em>` : ''}</span>
          ${opt.description ? `<small class="prompt-option-desc">${esc(opt.description)}</small>` : ''}
        </span>
      </button>`;
    }).join('')}</div>` : '';
    const placeholder = q.custom_placeholder || (q.mode === 'text' ? t('web.prompt.placeholder_text') : t('web.prompt.placeholder_single_custom'));
    const customHtml = (q.mode === 'text' || q.allow_custom)
      ? `<div class="prompt-custom-wrap"><input type="text" class="prompt-custom-input"
          data-msg-id="${esc(message.id)}" data-qid="${esc(q.id)}" data-mode="${esc(q.mode)}"
          value="${esc(qDraft.custom || '')}" placeholder="${esc(placeholder)}" ${busy ? 'disabled' : ''}></div>`
      : '';
    const allSelected = q.mode === 'multi' && (q.options || []).length > 0 && (q.options || []).every(opt => qDraft.selected.includes(opt.id));
    const selectAllBtn = q.mode === 'multi' && (q.options || []).length > 1
      ? `<button type="button" class="text-button" style="font-size:12px;padding:0 4px" data-action="prompt-select-all" data-msg-id="${esc(message.id)}" data-qid="${esc(q.id)}" ${busy ? 'disabled' : ''}>${esc(allSelected ? t('prompt.deselect_all') : t('prompt.select_all'))}</button>`
      : '';
    return `<div class="prompt-question" data-qid="${esc(q.id)}">
      <div class="prompt-question-head">
        <span class="prompt-question-label">${prompt.questions.length > 1 ? `${qIndex + 1}. ` : ''}${esc(q.label)}</span>
        <span class="prompt-question-meta">${selectAllBtn}${esc(modeTag)}${q.required === false ? ` · ${esc(t('common.optional'))}` : ''}</span>
      </div>
      ${optionsHtml}${customHtml}
    </div>`;
  }).join('');
  const submitBtnHtml = !instantSingle
    ? `<button type="button" class="primary-button prompt-submit-btn" data-action="prompt-submit" data-msg-id="${esc(message.id)}" ${!ui.protocolReady || busy || !ready ? 'disabled' : ''}>${esc(busy ? t('common.submitting') : submitLabel)}</button>`
    : instantCustom
      ? `<button type="button" class="primary-button prompt-submit-btn" data-action="prompt-submit" data-msg-id="${esc(message.id)}" ${hasInstantCustomText ? '' : 'hidden'} ${!ui.protocolReady || busy || !hasInstantCustomText ? 'disabled' : ''}>${esc(busy ? t('common.submitting') : submitLabel)}</button>`
      : '';
  return `<div class="pending-dock-inline-form">
    <div class="prompt-card is-${esc(kind)}" data-prompt-msg="${esc(message.id)}">
      <div class="prompt-questions">${questionsHtml}</div>
      <div class="prompt-card-foot">
        ${!instantSingle || instantCustom ? `<span class="prompt-enter-hint">${esc(t('prompt.enter_submit'))}</span>` : ''}
        <button type="button" class="secondary-button prompt-skip-btn" data-action="prompt-skip" data-msg-id="${esc(message.id)}" ${!ui.protocolReady || busy ? 'disabled' : ''}>${esc(skipLabel)}</button>
        ${submitBtnHtml}
      </div>
    </div>
  </div>`;
}

export function renderPendingPromptDock(room) {
  const pending = collectRoomPendingActions(room).filter(item => item.type === 'prompt');
  if (!pending.length) return '';
  const top = pending[0];
  const extraCount = pending.length > 1 ? `<span class="pending-dock-count">+${pending.length - 1}</span>` : '';
  const view = reinviteView(top.message.prompt);
  const msg = view ? { ...top.message, prompt: view.prompt } : top.message;
  const prompt = msg.prompt;
  const kind = top.kind;
  const dockKey = msg.id;
  const collapsed = ui.collapsedPromptDocks.has(dockKey);
  const isStrong = kind === 'confirm' || kind === 'permission' || kind === 'secret';
  const badgeText = kind === 'secret'
    ? t('protect.auth.secret.badge')
    : kind === 'permission'
      ? t('protect.auth.grant.badge_permission')
      : kind === 'confirm'
        ? t('protect.auth.grant.badge_pending')
        : t('prompt.pending_choice');
  const regionLabel = kind === 'secret'
    ? t('protect.auth.secret.a11y_region')
    : (kind === 'permission' || kind === 'confirm')
      ? t('protect.auth.grant.a11y_region')
      : badgeText;
  const skipLabel = kind === 'secret'
    ? t('protect.auth.secret.cancel')
    : (kind === 'permission' || kind === 'confirm')
      ? t('protect.auth.grant.skip')
      : t('prompt.skip');
  const title = prompt.title || prompt.questions?.[0]?.label || badgeText;
  const busy = ui.promptSubmitting.has(msg.id);
  if (collapsed) {
    return `<div class="pending-prompt-dock ${isStrong ? 'is-confirm' : 'is-question'} is-collapsed" role="region" aria-label="${esc(regionLabel)}">
      <div class="pending-dock-main">
        <span class="pending-dock-pulse" aria-hidden="true"></span>
        <span class="pending-dock-badge">${esc(badgeText)}</span>
        <div class="pending-dock-copy"><div class="pending-dock-head"><strong>${esc(title)}</strong>${extraCount}</div></div>
        <div class="pending-dock-actions">
          <button type="button" class="primary-button small-button" data-action="prompt-dock-expand" data-dock-key="${esc(dockKey)}">${esc(t('common.expand'))}</button>
        </div>
      </div>
    </div>`;
  }
  const singleChoiceQ = kind !== 'secret' && prompt.questions?.length === 1 && prompt.questions[0].mode === 'single' && (prompt.questions[0].options?.length || 0) > 0 && prompt.questions[0].options.length <= 5
    ? prompt.questions[0]
    : null;
  const autoExpandForm = kind !== 'secret' && !singleChoiceQ;
  const formExpanded = kind !== 'secret' && (autoExpandForm || ui.expandedPromptDocks.has(dockKey));
  const draft = ui.promptDrafts.get(msg.id) || {};
  const qDraft = singleChoiceQ ? (draft[singleChoiceQ.id] || { selected: [], custom: '' }) : null;
  const quickChoicesHtml = singleChoiceQ && !formExpanded
    ? `<div class="pending-dock-choices">${singleChoiceQ.options.map(opt => {
        const sel = qDraft.selected.includes(opt.id);
        return `<button type="button" class="pending-dock-chip ${sel ? 'is-selected' : ''} ${opt.recommended ? 'is-recommended' : ''}" data-action="prompt-toggle" data-instant="1" data-msg-id="${esc(msg.id)}" data-qid="${esc(singleChoiceQ.id)}" data-opt-id="${esc(opt.id)}" data-mode="single" title="${esc(opt.description || opt.label)}" ${!ui.protocolReady || busy ? 'disabled' : ''}>${esc(opt.label)}${busy && sel ? ` · ${esc(t('common.submitting'))}` : opt.recommended ? ` · ${esc(t('prompt.recommended'))}` : ''}</button>`;
      }).join('')}</div>`
    : '';
  const inlineFormHtml = formExpanded ? renderDockInlinePromptForm(msg) : '';
  const toggleDetailBtn = kind === 'secret'
    ? `<button type="button" class="primary-button small-button" data-action="prompt-secret-open" data-msg-id="${esc(msg.id)}">${esc(t('protect.auth.secret.open_safe'))}</button>`
    : singleChoiceQ
      ? `<button type="button" class="text-button" data-action="prompt-dock-toggle-form" data-dock-key="${esc(dockKey)}">${esc(formExpanded ? t('web.prompt.dock_compact_choices') : (singleChoiceQ.allow_custom ? t('web.prompt.dock_custom_detail') : t('web.prompt.dock_view_detail')))}</button>`
      : '';
  return `<div class="pending-prompt-dock ${isStrong ? 'is-confirm' : 'is-question'}" role="region" aria-label="${esc(regionLabel)}">
    <div class="pending-dock-main">
      <span class="pending-dock-pulse" aria-hidden="true"></span>
      ${avatar(msg.senderId, 24, '')}
      <div class="pending-dock-copy">
        <div class="pending-dock-head">
          <span class="pending-dock-badge">${esc(badgeText)}</span>
          <strong>${esc(title)}</strong>
          ${extraCount}
        </div>
        ${prompt.description ? `<div class="pending-dock-desc">${esc(prompt.description.slice(0, 220))}</div>` : ''}
      </div>
      <div class="pending-dock-actions">
        ${toggleDetailBtn}
        <button type="button" class="text-button" data-action="jump-to-prompt-msg" data-msg-id="${esc(msg.id)}">${esc(t('prompt.locate'))}</button>
        ${!formExpanded ? `<button type="button" class="text-button" data-action="prompt-skip" data-msg-id="${esc(msg.id)}" ${busy ? 'disabled' : ''}>${esc(skipLabel)}</button>` : ''}
        <button type="button" class="text-button" data-action="prompt-dock-collapse" data-dock-key="${esc(dockKey)}">${esc(t('common.collapse'))}</button>
      </div>
    </div>
    ${quickChoicesHtml}
    ${inlineFormHtml}
  </div>`;
}
