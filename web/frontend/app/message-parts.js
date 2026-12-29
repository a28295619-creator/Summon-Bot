import { esc, icon } from './dom.js';
import { t } from './i18n.js';
import { botAvatar, messagePreview, nameOf } from './identity.js';
import { richText, safeHref } from './markdown.js';
import { renderSendStatus } from './outbox.js';
import { botById, refType, roomById, state, ui, workspaceById } from './state.js';

export { richText, safeHref };

export function botMention(id, label) {
  const bot = botById(id); if (!bot) return esc(label || nameOf(id));
  return `<button type="button" class="bot-mention" data-action="open-bot-details" data-id="${esc(id)}" style="--member-color:${esc(botAvatar(bot).color)}">@${esc(label || bot.name)}</button>`;
}

export function refLabel(ref) {
  if (ref.kind === 'workspace_file') {
    const ws = workspaceById(ref.workspace_id);
    const name = String(ref.path || '').split('/').pop() || ref.path;
    return ws ? `${ws.name}/${ref.path}` : name;
  }
  if (ref.kind === 'event') return ui.messages.find(item => item.id === ref.id) ? messagePreview(ui.messages.find(item => item.id === ref.id)) : `${t('chat.message_fallback')} ${ref.id}`;
  if (ref.kind === 'file') return [...state.files, ...(ui.roomFiles || [])].find(item => item.id === ref.id)?.name || `${t('composer.attach_file')} ${ref.id}`;
  if (ref.kind === 'room') return roomById(ref.id)?.name || ref.id;
  if (ref.kind === 'bot') return nameOf(ref.id);
  return `${refType[ref.kind] || ref.kind} ${ref.id}`;
}

export function renderReference(ref, action = 'open-reference') {
  if (ref?.access === 'redacted') {
    return `<span class="reference-chip" style="opacity:.65;cursor:default" title="${esc(t('web.msg_parts.redacted_source_title'))}">${icon('link', 14)}<span>${esc(t('web.msg_parts.redacted_source_label', { id: String(ref.id || '').slice(0, 8) }))}</span></span>`;
  }
  if (ref?.kind === 'workspace_file') {
    return `<button type="button" class="reference-chip" data-action="${action}" data-kind="workspace_file" data-workspace-id="${esc(ref.workspace_id)}" data-path="${esc(ref.path)}">${icon('file', 14)}<span>${esc(refLabel(ref))}</span></button>`;
  }
  return `<button type="button" class="reference-chip" data-action="${action}" data-kind="${esc(ref.kind)}" data-id="${esc(ref.id)}">${icon(ref.kind === 'file' ? 'file' : 'link', 14)}<span>${esc(refLabel(ref))}</span></button>`;
}

export function formatMemoryScope(appliesTo = []) {
  if (!Array.isArray(appliesTo) || !appliesTo.length) return t('web.msg_parts.memory_default_scope');
  return appliesTo.map(scope => {
    if (scope.kind === 'bot') return t('web.msg_parts.memory_scope_global');
    if (scope.kind === 'room') return t('web.msg_parts.memory_scope_room', { name: roomById(scope.id)?.name || scope.id.slice(0, 8) });
    return `${refType[scope.kind] || scope.kind} ${scope.id.slice(0, 8)}`;
  }).join(' · ');
}

export function renderDelivery(message) {
  return message._delivery ? renderSendStatus(message) : '';
}

function suspendedErrorSummary(errCode) {
  switch (errCode) {
    case 'auth_expired': return t('web.msg_parts.suspended_auth_expired');
    case 'quota_exhausted': return t('web.msg_parts.suspended_quota_exhausted');
    case 'connection_unconfigured':
    case 'connection_forbidden':
    case 'model_binding_changed': return t('web.msg_parts.suspended_model_unavailable');
    case 'context_limit': return t('web.msg_parts.suspended_context_limit');
    case 'room_summary_incomplete':
    case 'session_summary_incomplete': return t('web.msg_parts.suspended_summary_incomplete');
    case 'model_transport_interrupted': return t('web.msg_parts.suspended_transport_interrupted');
    case 'provider_request_rejected': return t('web.msg_parts.suspended_provider_rejected');
    case 'model_response_incomplete': return t('web.msg_parts.suspended_response_incomplete');
    default: return t('web.msg_parts.suspended_generic');
  }
}

export function renderRoomSuspendedBanner() {
  const runs = ui.roomSuspendedRuns || [];
  if (!runs.length) return '';
  const latestByBot = new Map();
  for (const run of runs) latestByBot.set(run.bot_id, run);
  return `<div class="suspended-runs-banner">${[...latestByBot.values()].map(run => {
    const errCode = run.error?.code;
    const isAuth = errCode === 'auth_expired';
    const isQuota = errCode === 'quota_exhausted';
    const isModelConfig = errCode === 'connection_unconfigured' || errCode === 'connection_forbidden' || errCode === 'model_binding_changed';
    const summary = suspendedErrorSummary(errCode);
    const detail = run.error?.message || '';
    const actionBtn = isAuth
      ? `<button type="button" class="text-button" data-action="navigate" data-view="models">${esc(t('web.msg_parts.relogin'))}</button>`
      : (isQuota || isModelConfig)
        ? `<button type="button" class="text-button" data-action="navigate" data-view="models">${esc(t('web.msg_parts.switch_model'))}</button>`
        : `<button type="button" class="text-button" data-action="retry-suspended" data-conversation="${esc(run.conversation_id)}" data-run="${esc(run.run_id)}">${esc(t('common.retry'))}</button>`;
    const dismissBtn = `<button type="button" class="text-button" data-action="dismiss-suspended" data-bot="${esc(run.bot_id)}" data-run="${esc(run.run_id)}">${esc(t('web.msg_parts.ignore'))}</button>`;
    return `<div class="suspended-run-row" role="status"${detail ? ` title="${esc(detail)}"` : ''}><span>${esc(nameOf(run.bot_id))} · ${esc(summary)}</span><span class="suspended-run-actions">${actionBtn}${dismissBtn}</span></div>`;
  }).join('')}</div>`;
}
