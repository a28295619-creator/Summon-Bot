import { openSettingsModal, refresh, renderTopbar, toast } from './commands.js';
import { $, esc, icon } from './dom.js';
import { t } from './i18n.js';
import { state, ui } from './state.js';

export function captureMotion(root) { return window.SummonMotion?.capture(root) || (window.SummonAvatars?.capture?.(root), null); }
export function hydrateMotion(root, before) { if (window.SummonMotion) window.SummonMotion.hydrate(root, before || undefined); else window.SummonAvatars?.hydrate?.(root); }
export function showModal(modal) { if (window.SummonMotion) window.SummonMotion.openDialog(modal); else { if (!modal.open) modal.showModal(); window.SummonAvatars?.hydrate?.(modal); } }
export async function closeModal(modal = $('#modal'), { suppressReturn = false } = {}) {
  if (modal.classList.contains('lang-preview-modal')) {
    if (window.SummonI18n?.languageCommitLocked()) return;
    window.SummonLanguageUI?.cancelLanguagePreview({ closeDialog: false });
  }
  const returnTab = !suppressReturn && !modal.classList.contains('settings-modal') ? ui.returnToSettingsTab : null;
  if (returnTab) ui.returnToSettingsTab = null;
  if (window.SummonMotion) await window.SummonMotion.closeDialog(modal); else modal.close();
  if (returnTab) openSettingsModal(returnTab);
}
export function field(label, name, value = '', options = {}) {
  const { type = 'text', placeholder = '', help = '', required = false, rows, min, list, step } = options;
  const control = type === 'textarea' ? `<textarea id="field-${name}" name="${name}" ${required ? 'required' : ''} ${rows ? `rows="${rows}"` : ''} placeholder="${esc(placeholder)}">${esc(value)}</textarea>` : `<input id="field-${name}" name="${name}" type="${type}" value="${esc(value)}" ${required ? 'required' : ''} ${min != null ? `min="${min}"` : ''} ${list ? `list="${esc(list)}"` : ''} ${step ? `step="${step}"` : ''} placeholder="${esc(placeholder)}">`;
  return `<div class="form-field"><label for="field-${name}">${esc(label)}</label>${control}${help ? `<small>${esc(help)}</small>` : ''}</div>`;
}
export function selectField(label, name, options, value, help = '') { return `<div class="form-field"><label for="field-${name}">${esc(label)}</label><select id="field-${name}" name="${name}">${options.map(option => `<option value="${esc(option.value)}" ${option.value === value ? 'selected' : ''}>${esc(option.label)}</option>`).join('')}</select>${help ? `<small>${esc(help)}</small>` : ''}</div>`; }
export function botOptions() { return state.bots.map(bot => ({ value: bot.id, label: bot.name })); }
export function openModal(title, description, content, save, submitLabel = null, { cancelLabel = null, danger = false, dialogAriaLabel = '' } = {}) {
  const modal = $('#modal');
  if (modal.open && modal.classList.contains('settings-modal')) ui.returnToSettingsTab = ui.settingsTab;
  captureMotion($('#modal-content'));
  modal.classList.remove('create-bot-modal', 'settings-modal', 'field-modal', 'lang-preview-modal'); ui.menu = null; renderTopbar();
  if (dialogAriaLabel) modal.setAttribute?.('aria-label', dialogAriaLabel);
  else modal.removeAttribute?.('aria-label');
  const resolvedSubmit = submitLabel ?? t('common.save');
  const resolvedCancel = cancelLabel ?? t('common.cancel');
  const submitClass = danger ? 'danger-button' : 'primary-button';
  const header = `<div class="modal-header"><div><h2>${esc(title)}</h2>${description ? `<p>${esc(description)}</p>` : ''}</div><button class="icon-button" data-action="close-modal" aria-label="${esc(dialogAriaLabel && cancelLabel ? resolvedCancel : t('common.close'))}">${icon('close',17)}</button></div>`;
  $('#modal-content').innerHTML = header + (save ? `<form id="modal-form" class="modal-form">${content}<div class="form-error" role="alert"></div><div class="modal-footer"><button class="secondary-button" type="button" data-action="close-modal">${esc(resolvedCancel)}</button><button class="${submitClass}" type="submit">${esc(resolvedSubmit)}</button></div></form>`
    : `<div class="modal-form read-modal">${content}</div>`);
  if (save) $('#modal-form').onsubmit = async event => {
    event.preventDefault(); const form = event.target; const button = $('button[type=submit]', form); const error = $('.form-error', form); error.textContent = ''; button.disabled = true;
    try { await save(new FormData(form), form); if (modal.open && $('#modal-form') === form) await closeModal(modal); await refresh(); } catch (cause) { if (form.isConnected) error.textContent = cause.message; else toast(cause.message, true); } finally { button.disabled = false; }
  };
  showModal(modal);
}
