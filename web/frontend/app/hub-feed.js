import { avatar, groupAvatar } from './avatars.js';
import { esc, formatTime, icon } from './dom.js';
import { t } from './i18n.js';
import { botAvatar, nameOf } from './identity.js';
import { renderSpeedAdviceBubble } from './inference-speed.js';
import { stripMarkdown } from './markdown.js';
import { richText } from './message-parts.js';
import { reinviteView } from './ui-hints.js';
import { renderMessagePrompt } from './prompt-card.js';
import { botById, composerKey, eggBotMember, isArchivedRoom, isSummonHubRoom, roomById, state, ui } from './state.js';

function defineGetterMap(map) {
  const out = {};
  for (const [k, fn] of Object.entries(map)) {
    Object.defineProperty(out, k, { enumerable: true, get: fn });
  }
  return out;
}

export const HUB_FILTER_LABELS = defineGetterMap({
  all: () => t('common.all'),
  question: () => t('web.wakeups.outcome_pending'),
  idea: () => t('chat.idea_fallback'),
  relay: () => t('web.hub_feed.filter_relay'),
  reminder: () => t('chat.reminder_fallback'),
});

export function buildHubQuestionVirtual(room, pending) {
  const senderId = pending.sender_id || room?.lead_bot_id || 'system';
  return {
    _hubVirtual: 'question',
    _hubKey: `q:${room.id}:${pending.message_id || pending.task_id || 'pending'}`,
    id: pending.message_id || `task-${pending.task_id}`,
    roomId: room.id,
    roomName: room.name || t('room.groups'),
    senderId,
    senderName: pending.sender_name || nameOf(senderId) || room.name || t('web.hub_feed.partner_fallback'),
    kind: pending.kind || 'question',
    title: pending.title || '',
    preview: pending.preview || '',
    content: pending.content || pending.preview || pending.title || '',
    taskId: pending.task_id || null,
    prompt: pending.prompt || null,
    createdAt: pending.created_at || room.updatedAt || new Date().toISOString(),
  };
}

export function buildHubIdeaVirtual(idea) {
  const eggId = idea.source_bot_id || eggBotMember()?.id || 'system';
  return {
    _hubVirtual: 'idea',
    _hubKey: `idea:${idea.id}`,
    id: `idea:${idea.id}`,
    ideaId: idea.id,
    idea,
    senderId: eggId,
    senderName: idea.source_bot_name || nameOf(eggId) || 'Summon',
    sourceRoomId: idea.room_id || null,
    sourceRoomName: idea.source_room_name || (idea.room_id ? roomById(idea.room_id)?.name : '') || '',
    createdAt: idea.updated_at || idea.created_at || new Date().toISOString(),
  };
}

export function collectHubLiveItems() {
  const items = [];
  const exitingKeys = new Set(ui.exitingHubItems.keys());
  for (const r of [...(state.rooms || []), ...(state.shelvedRooms || [])]) {
    if (!r?.id || isArchivedRoom(r) || isSummonHubRoom(r)) continue;
    const list = Array.isArray(r.pending_prompts) ? r.pending_prompts : (r.pending_prompt ? [r.pending_prompt] : []);
    for (const pending of list) {
      if (!pending) continue;
      const virtual = buildHubQuestionVirtual(r, pending);
      if (exitingKeys.has(virtual._hubKey)) continue;
      items.push(virtual);
    }
  }
  for (const idea of (state.openIdeas || [])) {
    if (!idea?.id) continue;
    const virtual = buildHubIdeaVirtual(idea);
    if (exitingKeys.has(virtual._hubKey)) continue;
    items.push(virtual);
  }
  for (const exiting of ui.exitingHubItems.values()) {
    if (exiting?.item) items.push({ ...exiting.item, _exiting: exiting });
  }
  return items;
}

export function isLegacySupersededHubCard(message) {
  const card = message?.card;
  if (!card) return false;
  if (card.superseded === true) return true;
  if (card.kind === 'idea') return true;
  return false;
}

function renderNotificationFold(card, foldedItems, canJumpSource) {
  return foldedItems
    ? `<details class="bubble-fold">
        <summary>${esc(t('web.hub_feed.folded_updates_count', { count: foldedItems.length }))}</summary>
        <ul class="bubble-fold-list">${foldedItems.map(it => {
          const itemMetas = Array.isArray(it.delivery_metas) && it.delivery_metas.length
            ? it.delivery_metas.filter(m => m?.result_id)
            : null;
          const itemAttrs = `${it.delivery_meta?.result_id ? `data-result-id="${esc(it.delivery_meta.result_id)}" data-result-revision="${esc(it.delivery_meta.result_revision || 1)}"` : ''}${itemMetas ? ` data-result-items="${esc(JSON.stringify(itemMetas))}"` : ''}`;
          return `<li ${itemAttrs}>
          <span class="bubble-fold-time">${esc(it.at ? formatTime(it.at) : '')}</span>
          <span class="bubble-fold-text">${esc(stripMarkdown(it.summary || ''))}</span>
          ${canJumpSource && it.source_message_id ? `<button type="button" class="text-button" data-action="jump-card-source" data-room="${esc(card.source_room_id)}" data-msg-id="${esc(it.source_message_id)}">${esc(t('prompt.locate'))}</button>` : ''}
        </li>`;
        }).join('')}</ul>
      </details>`
    : '';
}

function renderNotificationActions(message, { card, kind, canJumpSource, sourceRoom, isActed }) {
  let footHtml = '';
  if (kind === 'relay' && Array.isArray(card.policy_options) && card.policy_options.length) {
    if (!isActed) {
      footHtml += `<div class="bubble-action-row">${card.policy_options.map(opt => `<button type="button" class="bubble-action-btn ${opt.tone === 'primary' ? 'is-primary' : (opt.tone === 'danger' ? 'is-danger' : '')}" data-action="hub-card-action" data-id="${esc(message.id)}" data-card-action="${esc(opt.action)}">${esc(opt.label)}</button>`).join('')}</div>`;
    } else if (card.revocable_policy === true && card.status === 'confirmed' && card.policy_lease_key) {
      footHtml += `<div class="bubble-action-row">
        <span class="bubble-settled-note">${esc(card.status_label || t('web.hub_feed.policy_active'))}</span>
        <button type="button" class="bubble-action-btn" data-action="hub-card-action" data-id="${esc(message.id)}" data-card-action="policy_revoke">${esc(t('web.hub_feed.policy_revoke'))}</button>
      </div>`;
    } else if (card.status_label) {
      footHtml += `<div class="bubble-source-foot"><span class="bubble-settled-note">${esc(card.status_label)}</span></div>`;
    }
  }
  const canAck = !message._digestPanel && kind === 'relay' && window.SummonDesktop && isSummonHubRoom(ui.roomId) && !card.policy_options?.length;
  if (kind === 'relay' && (canJumpSource || canAck)) {
    footHtml += `<div class="bubble-source-foot">
      ${canJumpSource ? `<button type="button" class="bubble-source-link" data-action="jump-card-source" data-room="${esc(card.source_room_id)}" data-msg-id="${esc(card.source_message_id || '')}">${esc(t('web.hub_feed.jump_to_room_arrow', { name: sourceRoom.name }))}</button>` : ''}
      ${!canAck ? '' : isActed ? `<span class="bubble-settled-note">${esc(card.status_label || t('web.hub_feed.handled'))}</span>`
        : `<button type="button" class="bubble-action-btn" data-action="hub-card-action" data-id="${esc(message.id)}" data-card-action="ack">${esc(t('web.hub_feed.got_it'))}</button>`}
    </div>`;
  } else if (kind === 'mandate') {
    if (card.status === 'open') {
      footHtml = `<div class="bubble-action-row">
        <button type="button" class="bubble-action-btn" data-action="hub-card-action" data-id="${esc(message.id)}" data-card-action="revoke_mandate">${esc(t('web.hub_feed.mandate_revoke_or_decline'))}</button>
        <button type="button" class="bubble-action-btn is-primary" data-action="hub-card-action" data-id="${esc(message.id)}" data-card-action="confirm_mandate">${esc(t('web.hub_feed.mandate_confirm_version', { version: card.mandate_version || 1 }))}</button>
      </div>`;
    } else if (card.status === 'confirmed') {
      footHtml = `<div class="bubble-action-row">
        <span class="bubble-settled-note">${esc(card.status_label || t('web.hub_feed.mandate_active'))}</span>
        <button type="button" class="bubble-action-btn" data-action="hub-card-action" data-id="${esc(message.id)}" data-card-action="pause_mandate">${esc(t('web.hub_feed.mandate_pause'))}</button>
        <button type="button" class="bubble-action-btn" data-action="hub-card-action" data-id="${esc(message.id)}" data-card-action="revoke_mandate">${esc(t('web.hub_feed.mandate_revoke'))}</button>
      </div>`;
    } else if (card.status_label) {
      footHtml = `<div class="bubble-source-foot"><span class="bubble-settled-note">${esc(card.status_label)}</span></div>`;
    }
  } else if (kind === 'reminder') {
    if (!isActed) {
      footHtml = `<div class="bubble-action-row">
        <button type="button" class="bubble-action-btn" data-action="hub-card-action" data-id="${esc(message.id)}" data-card-action="snooze_reminder">${esc(t('web.hub_feed.remind_in_1h'))}</button>
        ${message._digestPanel ? '' : `<button type="button" class="bubble-action-btn is-primary" data-action="hub-card-action" data-id="${esc(message.id)}" data-card-action="ack">${esc(t('web.hub_feed.got_it'))}</button>`}
      </div>`;
    } else if (card.status_label) {
      footHtml = `<div class="bubble-source-foot"><span class="bubble-settled-note">${esc(card.status_label)}</span></div>`;
    }
  }
  return footHtml;
}

export function renderHubNotificationBubble(message, roomId) {
  const card = message.card;
  const kind = card.kind || 'relay';
  if (kind === 'focus_handoff') {
    const targetRoom = card.target_room_id ? roomById(card.target_room_id) : null;
    const label = targetRoom?.name || card.title || t('web.conv.focus_topic_fallback');
    const disabled = !targetRoom;
    const text = disabled
      ? t('web.hub_feed.focus_expanded_deleted', { title: label })
      : t('web.hub_feed.focus_expanded_live', { title: label });
    return `<div data-message-id="${esc(message.id)}" data-motion-key="message:${esc(message.clientId || message.id)}" class="focus-handoff-divider">
      <button type="button" class="focus-handoff-pill ${disabled ? 'is-deleted' : ''}" ${disabled ? 'disabled' : `data-action="jump-card-source" data-room="${esc(card.target_room_id)}"`} title="${disabled ? esc(text) : esc(t('web.hub_feed.enter_topic_title', { title: label }))}">
        <span class="focus-handoff-dot" aria-hidden="true"></span>
        <span>${esc(text)}</span>
        ${disabled ? '' : '<span class="focus-handoff-arrow" aria-hidden="true">›</span>'}
      </button>
    </div>`;
  }
  const seqAttr = !message._delivery && !message._digestPanel && Number.isSafeInteger(message.sequence) && message.sequence > 0
    ? ` data-message-seq="${message.sequence}"`
    : '';
  if (kind === 'speed_advice') {
    return renderSpeedAdviceBubble(message, roomId);
  }
  const status = card.status || 'open';
  const isActed = status !== 'open';
  const includeDate = window.SummonDesktop && isSummonHubRoom(roomId)
    && new Date(message.createdAt).toDateString() !== new Date().toDateString();
  const hubRoom = roomById(roomId);
  const sourceRoom = card.source_room_id ? roomById(card.source_room_id) : null;
  const canJumpSource = Boolean(card.source_room_id && card.source_room_id !== roomId && sourceRoom);

  const senderLabel = kind === 'reminder'
    ? (nameOf(hubRoom?.lead_bot_id) || 'Summon')
    : (card.source_room_name || card.title || t('chat.feed_fallback'));
  const avatarSlot = kind === 'reminder'
    ? (hubRoom?.lead_bot_id && botById(hubRoom.lead_bot_id)
        ? `<button class="message-avatar-button" data-action="open-bot-details" data-id="${esc(hubRoom.lead_bot_id)}" aria-label="${esc(t('web.hub_feed.view_bot_a11y', { name: senderLabel }))}">${avatar(hubRoom.lead_bot_id, 36, '')}</button>`
        : `<span class="message-avatar">${groupAvatar(hubRoom, 36, '')}</span>`)
    : sourceRoom
      ? `<button class="message-avatar-button" data-action="jump-card-source" data-room="${esc(sourceRoom.id)}" data-msg-id="${esc(card.source_message_id || '')}" aria-label="${esc(t('web.hub_feed.open_room_a11y', { name: sourceRoom.name }))}">${groupAvatar(sourceRoom, 36, '')}</button>`
      : (card.source_bot_id && botById(card.source_bot_id)
          ? `<button class="message-avatar-button" data-action="open-bot-details" data-id="${esc(card.source_bot_id)}" aria-label="${esc(t('web.hub_feed.view_bot_a11y', { name: nameOf(card.source_bot_id) }))}">${avatar(card.source_bot_id, 36, '')}</button>`
          : `<span class="message-avatar">${groupAvatar(hubRoom, 36, '')}</span>`);

  const tagHtml = kind === 'reminder'
    ? `<span class="bubble-inline-tag is-reminder">${esc(t('chat.reminder_fallback'))}</span>`
    : kind === 'mandate'
      ? `<span class="bubble-inline-tag is-reminder">${esc(card.badge || t('web.hub_feed.mandate_draft_badge'))}</span>`
      : card.urgent
        ? `<span class="bubble-inline-tag is-urgent">${esc(card.badge || t('web.hub_feed.alert_badge'))}</span>`
        : '';
  const createdHint = kind === 'reminder' && card.created_from_at
    ? `<span class="bubble-submeta">${esc(t('web.hub_feed.set_at', { time: formatTime(card.created_from_at, true) }))}</span>`
    : '';
  const moreBtn = `<button type="button" class="bubble-hover-more" data-action="open-bubble-menu" data-id="${esc(message.id)}" title="${esc(t('common.more_actions'))}" aria-label="${esc(t('common.more_actions'))}">⋯</button>`;

  const quota = !isActed && message.quota;
  const bodyText = quota ? (quota.state === 'current'
    ? `${t('web.hub_feed.quota_checked_at', { time: formatTime(quota.checkedAt, true) })}\n${quota.windows.map(w => `${w.minutes ? t('web.hub_feed.quota_minutes_window', { minutes: w.minutes }) : t('web.hub_feed.quota_sub_window')} · ${Number.isFinite(w.remaining) ? t('web.hub_feed.quota_remaining_pct', { pct: w.remaining }) : t('web.hub_feed.quota_remaining_unknown')} · ${t('web.hub_feed.quota_resets_at', { time: formatTime(w.resetsAt, true) })}`).join('\n')}`
    : t('web.hub_feed.quota_unverified_hint')) : card.summary || message.content || '';
  const foldedItems = Array.isArray(card.items) && card.items.length > 1 ? card.items : null;
  const titleLine = quota ? `<div class="bubble-card-title">${esc(card.badge || t('web.hub_feed.model_policy_notice'))}</div>`
    : (kind === 'relay' || kind === 'mandate') && card.title && card.title !== senderLabel
    ? `<div class="bubble-card-title">${esc(card.title)}</div>`
    : '';
  const foldHtml = renderNotificationFold(card, foldedItems, canJumpSource);
  const statusNoteHtml = card.updated_status_note
    ? `<div class="bubble-source-foot"><span class="bubble-settled-note">${esc(card.updated_status_note)}</span></div>`
    : '';
  const footHtml = `${statusNoteHtml}${renderNotificationActions(message, { card, kind, canJumpSource, sourceRoom, isActed })}`;

  const cardResultMeta = card.delivery_meta || message.delivery_meta || null;
  const cardResultItems = Array.isArray(card.delivery_metas) && card.delivery_metas.length
    ? card.delivery_metas.filter(m => m?.result_id)
    : (Array.isArray(message.delivery_metas) && message.delivery_metas.length ? message.delivery_metas.filter(m => m?.result_id) : null);
  const resultAttrs = `${cardResultMeta?.result_id ? `data-result-id="${esc(cardResultMeta.result_id)}" data-result-revision="${esc(cardResultMeta.result_revision || 1)}"` : ''}${cardResultItems ? ` data-result-items="${esc(JSON.stringify(cardResultItems))}"` : ''}`;
  return `<article data-message-id="${esc(message.id)}"${seqAttr} ${resultAttrs} data-motion-key="message:${esc(message.clientId || message.id)}"
      class="chat-message incoming in-group hub-bubble is-${esc(kind)} ${card.urgent ? 'is-urgent' : ''}">
    ${avatarSlot}
    <div class="bubble-column">
      <div class="message-identity">
        <strong>${esc(senderLabel)}</strong>
        ${tagHtml}
        ${createdHint}
        <time datetime="${esc(message.createdAt)}" title="${esc(formatTime(message.createdAt, true))}">${esc(formatTime(message.createdAt, includeDate))}</time>
        ${moreBtn}
      </div>
      <div class="message-bubble" tabindex="0">
        ${titleLine}
        <div class="message-content">${richText(bodyText)}</div>
        ${quota ? `<details class="bubble-fold"><summary>${esc(t('web.hub_feed.original_notice_at', { time: formatTime(message.createdAt, true) }))}</summary><div>${esc(card.summary || message.content || '')}</div></details>` : ''}
        ${foldHtml}
        ${footHtml}
      </div>
    </div>
  </article>`;
}

export function renderHubQuestionBubble(item) {
  const exiting = item._exiting || null;
  const senderId = item.senderId;
  const sourceRoom = roomById(item.roomId);
  const avatarSlot = botById(senderId)
    ? `<button class="message-avatar-button" data-action="open-bot-details" data-id="${esc(senderId)}" aria-label="${esc(t('web.hub_feed.view_bot_a11y', { name: item.senderName }))}">${avatar(senderId, 36, '')}</button>`
    : sourceRoom
      ? `<button class="message-avatar-button" data-action="jump-card-source" data-room="${esc(sourceRoom.id)}" data-msg-id="${esc(item.id || '')}" aria-label="${esc(t('web.hub_feed.open_room_a11y', { name: sourceRoom.name }))}">${groupAvatar(sourceRoom, 36, '')}</button>`
      : `<span class="message-avatar">${avatar(senderId, 36, '')}</span>`;

  const originBtn = `<button type="button" class="bubble-origin-pill" data-action="jump-card-source" data-room="${esc(item.roomId)}" data-msg-id="${esc(item.kind !== 'task_waiting' ? item.id : '')}">${esc(t('web.hub_feed.from_room_arrow', { name: item.roomName }))}</button>`;

  if (exiting) {
    return `<article data-message-id="${esc(item._hubKey)}" data-virtual="1" data-motion-key="hub:${esc(item._hubKey)}"
        class="chat-message incoming in-group hub-bubble is-ephemeral-bubble is-settled-feedback is-tone-${esc(exiting.tone || 'ok')} ${exiting.vanishing ? 'is-vanishing' : ''}">
      ${avatarSlot}
      <div class="bubble-column">
        <div class="message-identity">
          <strong>${esc(item.senderName)}</strong>
          ${originBtn}
          <time datetime="${esc(item.createdAt)}" title="${esc(formatTime(item.createdAt, true))}">${formatTime(item.createdAt)}</time>
        </div>
        <div class="message-bubble">
          <div class="bubble-feedback-line">${exiting.tone === 'ok' ? icon('check', 14) : ''}<span>${esc(exiting.statusText)}</span></div>
        </div>
      </div>
    </article>`;
  }

  const hasStructuredPrompt = Boolean(item.prompt?.questions?.length);
  let innerHtml = '';
  if (hasStructuredPrompt) {
    const virtualMsg = {
      id: item.id,
      roomId: item.roomId,
      senderId: item.senderId,
      senderName: item.senderName,
      content: item.content,
      prompt: item.prompt,
      createdAt: item.createdAt,
    };
    const invite = reinviteView(item.prompt);
    const contextText = invite ? `<div class="message-content">${esc(invite.body)}</div>`
      : item.content && item.content !== item.prompt.title ? `<div class="message-content">${richText(item.content)}</div>` : '';
    innerHtml = `${contextText}${renderMessagePrompt(virtualMsg, [], { targetRoomId: item.roomId })}`;
  } else {
    const bodyText = item.content || item.preview || item.title || t('activity.waiting_input');
    const busy = ui.dismissingRooms.has(composerKey(item.roomId));
    const isTargetReplying = ui.hubCrossReply?.roomId === item.roomId && (!item.id || ui.hubCrossReply.messageId === item.id);
    innerHtml = `
      ${item.kind === 'task_waiting' && item.title && item.title !== bodyText ? `<div class="bubble-card-title">${esc(item.title)}</div>` : ''}
      <div class="message-content">${richText(bodyText)}</div>
      <div class="bubble-action-row">
        <button type="button" class="bubble-action-btn" data-action="dismiss-awaiting-reply" data-target-room="${esc(item.roomId)}" data-hub-key="${esc(item._hubKey)}" ${item.taskId ? `data-task-id="${esc(item.taskId)}"` : ''} ${item.kind === 'reply' && item.id ? `data-msg-id="${esc(item.id)}"` : ''} ${busy ? 'disabled' : ''}>${esc(t(busy ? 'web.hub_feed.busy_ellipsis' : 'web.hub_feed.no_need_to_wait'))}</button>
        <button type="button" class="bubble-action-btn is-primary ${isTargetReplying ? 'is-active' : ''}" data-action="hub-cross-reply" data-target-room="${esc(item.roomId)}" data-hub-key="${esc(item._hubKey)}" ${item.taskId ? `data-task-id="${esc(item.taskId)}"` : ''} ${item.kind === 'reply' && item.id ? `data-msg-id="${esc(item.id)}"` : ''}>${esc(t('web.hub_feed.reply_to_source_room'))}</button>
      </div>`;
  }

  return `<article data-message-id="${esc(item._hubKey)}" data-virtual="1" data-motion-key="hub:${esc(item._hubKey)}"
      class="chat-message incoming in-group hub-bubble is-ephemeral-bubble is-hub-question"
      style="--member-color:${esc(botAvatar(senderId).color)}">
    ${avatarSlot}
    <div class="bubble-column">
      <div class="message-identity">
        <strong>${esc(item.senderName)}</strong>
        ${originBtn}
        <time datetime="${esc(item.createdAt)}" title="${esc(formatTime(item.createdAt, true))}">${formatTime(item.createdAt)}</time>
      </div>
      <div class="message-bubble" tabindex="0">
        ${innerHtml}
      </div>
    </div>
  </article>`;
}

export function renderHubIdeaBubble(item) {
  const exiting = item._exiting || null;
  const idea = item.idea;
  const senderId = item.senderId;
  const avatarSlot = botById(senderId)
    ? `<button class="message-avatar-button" data-action="open-bot-details" data-id="${esc(senderId)}" aria-label="${esc(t('web.hub_feed.view_bot_a11y', { name: item.senderName }))}">${avatar(senderId, 36, '')}</button>`
    : `<span class="message-avatar">${avatar(senderId, 36, '')}</span>`;
  const originBtn = item.sourceRoomId && roomById(item.sourceRoomId)
    ? `<button type="button" class="bubble-origin-pill" data-action="jump-card-source" data-room="${esc(item.sourceRoomId)}">${esc(t('web.hub_feed.linked_room_arrow', { name: item.sourceRoomName || roomById(item.sourceRoomId)?.name }))}</button>`
    : (item.sourceRoomName ? `<span class="bubble-submeta">${esc(t('web.hub_feed.linked_room_plain', { name: item.sourceRoomName }))}</span>` : '');

  if (exiting) {
    return `<article data-message-id="${esc(item._hubKey)}" data-virtual="1" data-motion-key="hub:${esc(item._hubKey)}"
        class="chat-message incoming in-group hub-bubble is-ephemeral-bubble is-settled-feedback is-tone-${esc(exiting.tone || 'ok')} ${exiting.vanishing ? 'is-vanishing' : ''}">
      ${avatarSlot}
      <div class="bubble-column">
        <div class="message-identity">
          <strong>${esc(item.senderName)}</strong>
          <span class="bubble-inline-tag is-idea">${esc(t('chat.idea_fallback'))}</span>
          ${originBtn}
          <time datetime="${esc(item.createdAt)}" title="${esc(formatTime(item.createdAt, true))}">${formatTime(item.createdAt)}</time>
        </div>
        <div class="message-bubble">
          <div class="bubble-feedback-line">${exiting.tone === 'ok' ? icon('check', 14) : ''}<span>${esc(exiting.statusText)}</span></div>
        </div>
      </div>
    </article>`;
  }

  const busy = ui.hubIdeaBusy.has(idea.id);
  const isTweaking = ui.draftIdeaTweak?.id === idea.id;
  return `<article data-message-id="${esc(item._hubKey)}" data-virtual="1" data-motion-key="hub:${esc(item._hubKey)}"
      class="chat-message incoming in-group hub-bubble is-ephemeral-bubble is-hub-idea"
      style="--member-color:${esc(botAvatar(senderId).color)}">
    ${avatarSlot}
    <div class="bubble-column">
      <div class="message-identity">
        <strong>${esc(item.senderName)}</strong>
        <span class="bubble-inline-tag is-idea">${esc(t('chat.idea_fallback'))}</span>
        ${originBtn}
        <time datetime="${esc(item.createdAt)}" title="${esc(formatTime(item.createdAt, true))}">${formatTime(item.createdAt)}</time>
      </div>
      <div class="message-bubble" tabindex="0">
        ${idea.title ? `<div class="bubble-card-title">${esc(idea.title)}</div>` : ''}
        <div class="message-content">${richText(idea.summary || '')}</div>
        ${idea.suggested_action ? `<div class="bubble-action-hint">${esc(t('web.hub_feed.suggested_action_prefix', { action: idea.suggested_action }))}</div>` : ''}
        <div class="bubble-action-row">
          <button type="button" class="bubble-action-btn" data-action="hub-idea-action" data-idea-id="${esc(idea.id)}" data-idea-action="dismiss" ${busy ? 'disabled' : ''}>${esc(t('web.hub_feed.idea_no_thanks'))}</button>
          <button type="button" class="bubble-action-btn" data-action="hub-idea-action" data-idea-id="${esc(idea.id)}" data-idea-action="snooze" ${busy ? 'disabled' : ''}>${esc(t('web.hub_feed.idea_later'))}</button>
          <button type="button" class="bubble-action-btn ${isTweaking ? 'is-active' : ''}" data-action="hub-idea-tweak" data-idea-id="${esc(idea.id)}" ${busy ? 'disabled' : ''}>${esc(t('web.hub_feed.idea_tweak'))}</button>
          <button type="button" class="bubble-action-btn is-primary" data-action="hub-idea-action" data-idea-id="${esc(idea.id)}" data-idea-action="adopt" ${busy ? 'disabled' : ''}>${esc(t(busy ? 'web.hub_feed.busy_ellipsis' : 'web.hub_feed.idea_adopt'))}</button>
        </div>
      </div>
    </div>
  </article>`;
}
