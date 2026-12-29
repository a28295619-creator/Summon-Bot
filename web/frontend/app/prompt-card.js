import { reinviteView } from './ui-hints.js';
import { esc, icon } from './dom.js';
import { t } from './i18n.js';
import { ui } from './state.js';
import { findPromptAnswer } from './timeline.js';

function renderAnsweredPrompt(message, prompt, kind, descHtml, answered) {
  const isProtectedGrant = kind === 'permission' || kind === 'confirm';
  const regionAttr = kind === 'secret'
    ? ` role="region" aria-label="${esc(t('protect.auth.secret.a11y_region'))}"`
    : isProtectedGrant
      ? ` role="region" aria-label="${esc(t('protect.auth.grant.a11y_region'))}"`
      : '';
  if (answered.closed) {
    return `<div class="prompt-card is-${esc(kind)} is-answered is-closed" data-prompt-msg="${esc(message.id)}"${regionAttr}>
        <div class="prompt-card-head"><span class="prompt-kind-badge is-closed">${esc(t('prompt.closed'))}</span><span class="prompt-closed-reason">${esc(answered.reason || t('prompt.closed_default_reason'))}</span></div>
      </div>`;
  }
  if (answered.skipped) {
    const skippedBadge = kind === 'secret'
      ? t('protect.auth.secret.cancelled')
      : isProtectedGrant
        ? t('protect.auth.grant.skipped')
        : t('prompt.skipped');
    const skippedDetail = kind === 'secret'
      ? t('protect.auth.secret.cancelled_detail')
      : t('prompt.skipped_choice_note');
    return `<div class="prompt-card is-${esc(kind)} is-answered is-skipped" data-prompt-msg="${esc(message.id)}"${regionAttr}>
        <div class="prompt-card-head"><span class="prompt-kind-badge is-skipped">${esc(skippedBadge)}</span>${prompt.title ? `<strong class="prompt-title">${esc(prompt.title)}</strong>` : ''}</div>
        ${descHtml}
        <div class="prompt-answer-row"><span class="prompt-answer-q">${esc(skippedDetail)}</span></div>
      </div>`;
  }
  const doneLabel = kind === 'secret'
    ? t('protect.auth.secret.done')
    : kind === 'permission'
      ? t('protect.auth.grant.done_permission')
      : kind === 'confirm'
        ? t('protect.auth.grant.done_confirm')
        : t('prompt.submitted_choice');
  const rows = answered.answers.map(ans => {
    if (ans.redacted) {
      return `<div class="prompt-answer-row"><span class="prompt-answer-q">${esc(ans.label || ans.question_id)}</span><span class="prompt-answer-redacted">••••••</span></div>`;
    }
    const question = prompt.ui_hint?.kind === 'reinvite' && prompt.questions.find(q => q.id === ans.question_id);
    const parts = question && ans.selected_ids?.length
      ? ans.selected_ids.map((id, i) => question.options?.find(o => o.id === id)?.label ?? ans.selected_labels?.[i] ?? id)
      : [...(ans.selected_labels || [])];
    if (ans.custom_text) parts.push(ans.custom_text);
    return `<div class="prompt-answer-row"><span class="prompt-answer-q">${esc(question?.label || ans.label || ans.question_id)}</span><span class="prompt-answer-v">${esc(parts.join(' · ') || '—')}</span></div>`;
  }).join('');
  return `<div class="prompt-card is-${esc(kind)} is-answered" data-prompt-msg="${esc(message.id)}"${regionAttr}>
      <div class="prompt-card-head"><span class="prompt-kind-badge is-done">${icon('check', 13)} ${esc(doneLabel)}</span>${prompt.title ? `<strong class="prompt-title">${esc(prompt.title)}</strong>` : ''}</div>
      ${descHtml}
      <div class="prompt-answer-list">${rows}</div>
    </div>`;
}

function renderPromptQuestion(q, qIndex, { message, prompt, draft, instantSingle, targetRoomAttr, busy }) {
  const qDraft = draft[q.id] || { selected: [], custom: '' };
  const modeTag = q.mode === 'multi' ? t('prompt.mode_multi') : q.mode === 'text' ? t('prompt.mode_text') : t('prompt.mode_single');
  const optionsHtml = q.mode !== 'text' ? `<div class="prompt-options">${(q.options || []).map(opt => {
    const selected = qDraft.selected.includes(opt.id);
    const toneClass = opt.tone === 'primary' ? 'tone-primary' : opt.tone === 'danger' ? 'tone-danger' : '';
    const optElId = `prompt-opt-${message.id}-${q.id}-${opt.id}`;
    return `<button type="button" id="${esc(optElId)}" class="prompt-option ${selected ? 'selected' : ''} ${toneClass}"
        data-action="prompt-toggle" data-msg-id="${esc(message.id)}" data-qid="${esc(q.id)}" data-opt-id="${esc(opt.id)}" data-mode="${esc(q.mode)}"${instantSingle ? ' data-instant="1"' : ''}${targetRoomAttr}
        aria-pressed="${selected}" ${!ui.protocolReady || busy ? 'disabled' : ''}>
        <span class="prompt-option-indicator ${q.mode === 'multi' ? 'is-checkbox' : 'is-radio'}" aria-hidden="true">${selected ? icon('check', 12) : ''}</span>
        <span class="prompt-option-copy">
          <span class="prompt-option-label">${esc(opt.label)}${busy && selected && instantSingle ? `<em class="prompt-rec-badge">${esc(t('common.submitting'))}</em>` : opt.recommended ? `<em class="prompt-rec-badge">${esc(t('prompt.recommended'))}</em>` : ''}</span>
          ${opt.description ? `<small class="prompt-option-desc">${esc(opt.description)}</small>` : ''}
        </span>
      </button>`;
  }).join('')}</div>` : '';
  const inputId = `prompt-input-${message.id}-${q.id}`;
  const placeholder = q.custom_placeholder || (q.mode === 'text' ? t('web.prompt.placeholder_text') : q.mode === 'multi' ? t('web.prompt.placeholder_multi_custom') : t('web.prompt.placeholder_single_custom'));
  const customHtml = (q.mode === 'text' || q.allow_custom)
    ? `<div class="prompt-custom-wrap"><input type="text" id="${esc(inputId)}" class="prompt-custom-input"
          data-msg-id="${esc(message.id)}" data-qid="${esc(q.id)}" data-mode="${esc(q.mode)}"${targetRoomAttr}
          value="${esc(qDraft.custom || '')}" placeholder="${esc(placeholder)}" ${busy ? 'disabled' : ''}></div>`
    : '';
  const allSelected = q.mode === 'multi' && (q.options || []).length > 0 && (q.options || []).every(opt => qDraft.selected.includes(opt.id));
  const selectAllBtn = q.mode === 'multi' && (q.options || []).length > 1
    ? `<button type="button" class="text-button" style="font-size:12px;padding:0 4px" data-action="prompt-select-all" data-msg-id="${esc(message.id)}" data-qid="${esc(q.id)}"${targetRoomAttr} ${busy ? 'disabled' : ''}>${esc(allSelected ? t('prompt.deselect_all') : t('prompt.select_all'))}</button>`
    : '';
  return `<div class="prompt-question" data-qid="${esc(q.id)}">
      <div class="prompt-question-head">
        <span class="prompt-question-label">${prompt.questions.length > 1 ? `${qIndex + 1}. ` : ''}${esc(q.label)}</span>
        <span class="prompt-question-meta">${selectAllBtn}${esc(modeTag)}${q.required === false ? ` · ${esc(t('common.optional'))}` : ''}</span>
      </div>
      ${optionsHtml}${customHtml}
    </div>`;
}

export function renderMessagePrompt(message, timeline, { targetRoomId = null, ctx = null } = {}) {
  const prompt = reinviteView(message?.prompt)?.prompt || message?.prompt;
  if (!prompt?.questions?.length) return '';
  const kind = prompt.kind || 'question';
  const isProtectedGrant = kind === 'permission' || kind === 'confirm';
  const kindLabel = kind === 'secret'
    ? t('protect.auth.secret.badge')
    : kind === 'permission'
      ? t('protect.auth.grant.badge_permission')
      : kind === 'confirm'
        ? t('protect.auth.grant.badge_confirm')
        : t('prompt.pending_choice');
  const descHtml = prompt.description ? `<p class="prompt-description">${esc(prompt.description)}</p>` : '';
  const targetRoomAttr = targetRoomId ? ` data-target-room="${esc(targetRoomId)}"` : '';
  const answered = findPromptAnswer(message, timeline, ctx);
  if (answered) return renderAnsweredPrompt(message, prompt, kind, descHtml, answered);
  const busy = ui.promptSubmitting.has(message.id);
  if (kind === 'secret') {
    const openLabel = prompt.secret_target?.kind === 'hub_login'
      ? t('protect.auth.secret.open_login')
      : t('protect.auth.secret.open_fill');
    return `<div class="prompt-card is-secret" data-prompt-msg="${esc(message.id)}"${targetRoomAttr} role="region" aria-label="${esc(t('protect.auth.secret.a11y_region'))}">
      <div class="prompt-card-head">
        <span class="prompt-kind-badge">${icon('shield', 13)} ${esc(t('protect.auth.secret.badge'))}</span>
        ${prompt.title ? `<strong class="prompt-title">${esc(prompt.title)}</strong>` : ''}
      </div>
      ${descHtml}
      <div class="prompt-card-foot">
        <button type="button" class="secondary-button prompt-skip-btn" data-action="prompt-skip" data-msg-id="${esc(message.id)}"${targetRoomAttr} ${!ui.protocolReady || busy ? 'disabled' : ''}>${esc(t('protect.auth.secret.cancel'))}</button>
        <button type="button" class="primary-button prompt-submit-btn prompt-secret-open-btn" data-action="prompt-secret-open" data-msg-id="${esc(message.id)}"${targetRoomAttr} ${!ui.protocolReady || busy ? 'disabled' : ''}>${esc(busy ? t('common.submitting') : openLabel)}</button>
      </div>
    </div>`;
  }
  const draft = ui.promptDrafts.get(message.id) || {};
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
  const regionAttr = isProtectedGrant ? ` role="region" aria-label="${esc(t('protect.auth.grant.a11y_region'))}"` : '';
  const form = { message, prompt, draft, instantSingle, targetRoomAttr, busy };
  const questionsHtml = prompt.questions.map((q, index) => renderPromptQuestion(q, index, form)).join('');
  const submitBtnHtml = !instantSingle
    ? `<button type="button" class="primary-button prompt-submit-btn" data-action="prompt-submit" data-msg-id="${esc(message.id)}"${targetRoomAttr} ${!ui.protocolReady || busy || !ready ? 'disabled' : ''}>${esc(busy ? t('common.submitting') : submitLabel)}</button>`
    : instantCustom
      ? `<button type="button" class="primary-button prompt-submit-btn" data-action="prompt-submit" data-msg-id="${esc(message.id)}"${targetRoomAttr} ${hasInstantCustomText ? '' : 'hidden'} ${!ui.protocolReady || busy || !hasInstantCustomText ? 'disabled' : ''}>${esc(busy ? t('common.submitting') : submitLabel)}</button>`
      : '';
  return `<div class="prompt-card is-${esc(kind)}" data-prompt-msg="${esc(message.id)}"${targetRoomAttr}${regionAttr}>
    <div class="prompt-card-head"><span class="prompt-kind-badge">${esc(kindLabel)}</span>${prompt.title ? `<strong class="prompt-title">${esc(prompt.title)}</strong>` : ''}</div>
    ${descHtml}
    <div class="prompt-questions">${questionsHtml}</div>
    <div class="prompt-card-foot">
      ${!instantSingle || instantCustom ? `<span class="prompt-enter-hint">${esc(t('prompt.enter_submit'))}</span>` : ''}
      <button type="button" class="secondary-button prompt-skip-btn" data-action="prompt-skip" data-msg-id="${esc(message.id)}"${targetRoomAttr} ${!ui.protocolReady || busy ? 'disabled' : ''}>${esc(skipLabel)}</button>
      ${submitBtnHtml}
    </div>
  </div>`;
}

export function isPromptReady(prompt, draft) {
  if (!prompt?.questions?.length) return false;
  return prompt.questions.every(q => {
    if (q.required === false) return true;
    const item = draft?.[q.id];
    const hasSelected = Array.isArray(item?.selected) && item.selected.length > 0;
    const hasCustom = typeof item?.custom === 'string' && item.custom.trim().length > 0;
    return q.mode === 'text' ? hasCustom : (hasSelected || hasCustom);
  });
}

export function isInstantSingleChoicePrompt(prompt) {
  return Boolean(
    prompt &&
    (prompt.kind || 'question') !== 'secret' &&
    prompt.questions?.length === 1 &&
    prompt.questions[0].mode === 'single' &&
    (prompt.questions[0].options?.length || 0) > 0
  );
}
