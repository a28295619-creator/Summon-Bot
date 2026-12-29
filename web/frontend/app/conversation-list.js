import { reinviteView } from './ui-hints.js';
import { groupAvatar } from './avatars.js';
import { contactTime, esc, formatTime } from './dom.js';
import { collectHubLiveItems, isLegacySupersededHubCard } from './hub-feed.js';
import { currentLocale, t } from './i18n.js';
import { messagePreview, nameOf } from './identity.js';
import { renderSidebarSpeedBolt } from './inference-speed.js';
import { stripMarkdown } from './markdown.js';
import { isWindowOccluded, resolveRoomUnreadState, scheduleVisibilitySnapshot } from './presence.js';
import {
  SUMMON_HUB_ROOM_ID, directRoom, groupRooms, isArchivedRoom,
  isFocusRoom, isShelvedRoom, isSummonHubRoom, roomShelfPolicy, state, ui,
} from './state.js';
import { displayMedia } from './viewport.js';
import { WORK_PHASE_RANK, formatElapsedClock, formatLivePrimaryText, parseTimestampMs, roomLiveActivities } from './work-state.js';

export function markCurrentRoomRead() {
  if (ui.view !== 'chat' || ui.creatingRoom || isWindowOccluded() || (displayMedia.matches && !ui.mobileRoom) || ui.messagesRoomId !== ui.roomId) return;
  scheduleVisibilitySnapshot(ui.roomId);
}
export function roomUnreadInfo(room) {
  if (!room || isArchivedRoom(room)) return { count: 0, hasUnread: false, html: '' };
  const resolved = resolveRoomUnreadState(room);
  if (!resolved.hasUnread) return { count: 0, hasUnread: false, html: '' };
  if (resolved.count > 0) {
    const displayCount = resolved.count > 99 ? '99+' : resolved.count;
    return {
      count: resolved.count,
      hasUnread: true,
      html: `<span class="unread-count" aria-label="${esc(t('room.unread_count', { count: resolved.count }))}">${displayCount}</span>`,
    };
  }
  return { count: 0, hasUnread: true, html: `<i class="unread-dot" aria-label="${esc(t('room.new_messages'))}"></i>` };
}
export function unreadRoomBadge(room) {
  return roomUnreadInfo(room).html;
}
function conversationUpdatedAt(room) { return room?.lastMessage?.createdAt || room?.updatedAt || room?.createdAt || ''; }
function recentConversations(a, b) { return String(conversationUpdatedAt(b)).localeCompare(String(conversationUpdatedAt(a))); }
export function renderContactTime(room) {
  const time = room?.lastMessage?.createdAt;
  return time ? `<time class="contact-time" datetime="${esc(time)}" title="${esc(formatTime(time, true))}">${esc(contactTime(time))}</time>` : '';
}

function roomLivePreview(room) {
  const items = roomLiveActivities(room);
  if (!items.length) return null;
  const ranked = [...items].sort((a, b) => (WORK_PHASE_RANK[b.phase] ?? 1) - (WORK_PHASE_RANK[a.phase] ?? 1));
  const substantive = ranked.filter(it => it.phase !== 'fast_read');
  const displayItems = substantive.length ? substantive : ranked;
  const primary = displayItems[0];
  const hasWaitingInput = displayItems.some(it => it.phase === 'waiting_input');
  const hasRunning = displayItems.some(it => it.phase !== 'waiting_input');
  const preview = hasWaitingInput
    ? (primary.botId ? `${primary.name} · ${formatLivePrimaryText(primary)}` : formatLivePrimaryText(primary, { ellipsis: true }))
    : displayItems.length > 1
      ? t('activity.members_working', { count: displayItems.length })
      : (primary.botId ? `${primary.name} · ${formatLivePrimaryText(primary)}` : formatLivePrimaryText(primary, { ellipsis: true }));
  return { primary, items: displayItems, hasWaitingInput, hasRunning, preview };
}

export function buildHomeEntries(sourceRooms = state.rooms) {
  const hub = window.SummonHub;
  const activeNodeId = hub?.state?.activeNodeId || '';
  const live = ui.streamConnected && !ui.connectionNotice;
  const entries = [];
  for (const room of sourceRooms || []) {
    if (directRoom(room)) continue;
    const nodeId = room._nodeId || activeNodeId;
    const nodeName = room._nodeName || (nodeId ? hub?.nodeLabel?.(nodeId) : '');
    const sameNode = !nodeId || nodeId === activeNodeId;
    const archived = isArchivedRoom(room);
    const shelved = isShelvedRoom(room);
    const isFocus = isFocusRoom(room);
    const shelfPolicy = roomShelfPolicy(room);
    const last = room.lastMessage;
    const active = !archived && live ? roomLivePreview(room) : null;
    const running = Boolean(active?.hasRunning);
    const runningStartedTimes = active?.hasRunning
      ? active.items.filter(it => it.phase !== 'waiting_input').map(it => it.startedAt).filter(ts => Number.isFinite(ts) && ts > 0)
      : [];
    const fallbackStart = parseTimestampMs(room.work_state?.summary?.started_at);
    const liveStartedAt = running
      ? (runningStartedTimes.length ? Math.min(...runningStartedTimes) : (Number.isFinite(fallbackStart) && fallbackStart > 0 ? fallbackStart : 0))
      : 0;
    const preview = active
      ? active.preview
      : last ? roomPreview(room) : (archived ? t('room.archived_badge') : t('room.start_chat'));
    const fullPreview = reinviteView(last?.prompt)?.body || stripMarkdown(last?.content, { singleLine: false }) || preview;
    entries.push({
      key: nodeId && hub?.onlineNodes?.().length > 1 ? `room:${nodeId}:${room.id}` : `room:${room.id}`,
      kind: 'room',
      id: room.id,
      nodeId,
      nodeName,
      room,
      roomId: room.id,
      botId: null,
      archived,
      shelved,
      isFocus,
      shelfPolicy,
      isHub: room.id === SUMMON_HUB_ROOM_ID,
      title: room.name,
      preview,
      fullPreview,
      sortDate: archived ? (room.archived_at || conversationUpdatedAt(room)) : (conversationUpdatedAt(room) || room.shelved_at || ''),
      running,
      liveStartedAt,
      hasWaitingInput: Boolean(active?.hasWaitingInput),
      paused: false,
      live,
      selected: sameNode && room.id === ui.roomId && ui.view === 'chat' && !ui.creatingRoom,
    });
  }
  const sortLocale = currentLocale() || 'en';
  return entries.sort((a, b) => String(b.sortDate).localeCompare(String(a.sortDate)) || a.title.localeCompare(b.title, sortLocale));
}
function cardFallbackLabel(card) {
  if (card?.kind === 'reminder') return t('chat.reminder_fallback');
  if (card?.kind === 'idea') return t('chat.idea_fallback');
  return t('chat.feed_fallback');
}
function pinnedTilePreview(entry) {
  const room = entry?.room;
  if (!room) return entry?.preview || '';
  if (entry.running || entry.hasWaitingInput) {
    const live = roomLivePreview(room);
    if (live) {
      if (live.primary?.approvalLabel) return live.primary.approvalLabel;
      if (live.hasWaitingInput) return cleanHubSpeech(live.primary?.text || '') || live.preview;
      const detail = cleanHubSpeech(
        live.primary?.progressLabel
        || live.primary?.workSummary
        || live.primary?.text
        || room.work_state?.summary?.detail
        || room.work_state?.summary?.title
        || '',
      );
      return detail || live.preview;
    }
    return entry.preview || t('activity.working_ellipsis');
  }
  const pp = !entry.archived ? room.pending_prompt : null;
  if (pp) {
    const promptBody = reinviteView(pp.prompt)?.body || cleanHubSpeech(pp.preview || pp.title || '');
    if (promptBody) return promptBody;
  }
  const last = room.lastMessage;
  if (!last) return entry.preview || '';
  if (last.card) {
    const label = last.card.source_room_name || last.card.title || cardFallbackLabel(last.card);
    const cardBody = cleanHubSpeech(messagePreview(last));
    return cardBody ? `${label}: ${cardBody}` : label;
  }
  const body = cleanHubSpeech(messagePreview(last));
  if (!body) return entry.preview || '';
  return last.senderId === 'user' ? t('chat.me_prefix', { text: body }) : body;
}

export function renderHomePinnedTile(entry) {
  const avatarHtml = groupAvatar(entry.room, 58, 'pinned:group');
  const pp = !entry.archived ? entry.room?.pending_prompt : null;
  const isConfirm = Boolean(pp && ['confirm', 'permission', 'secret'].includes(pp.kind));
  const isReply = Boolean(!isConfirm && (pp || entry.hasWaitingInput));
  const unread = entry.room ? roomUnreadInfo(entry.room) : { count: 0, hasUnread: false, html: '' };
  const hasAlert = Boolean(unread.hasUnread || isConfirm || isReply || entry.running);
  const stickerHtml = isConfirm
    ? `<span class="pinned-tile-sticker is-confirm">${esc(t('room.pending_confirm'))}</span>`
    : isReply
      ? `<span class="pinned-tile-sticker is-reply">${esc(t('room.pending_reply'))}</span>`
      : entry.running
        ? `<span class="pinned-tile-sticker is-working"><i class="pinned-tile-sticker-dot" aria-hidden="true"></i>${esc(t('activity.working'))}</span>`
        : '';
  const speedBolt = renderSidebarSpeedBolt(entry.room);
  const previewText = hasAlert ? pinnedTilePreview(entry) : '';
  const tooltipParts = [entry.title];
  if (entry.nodeName) tooltipParts.push(entry.nodeName);
  if (entry.preview) tooltipParts.push(entry.preview);
  const cls = [
    'pinned-tile',
    entry.selected ? 'selected' : '',
    hasAlert ? 'has-alert is-lifted' : '',
    unread.hasUnread ? 'has-unread' : '',
    isConfirm ? 'is-confirm' : '',
    isReply ? 'is-reply' : '',
    entry.running ? 'is-working' : '',
    stickerHtml ? 'has-sticker' : '',
  ].filter(Boolean).join(' ');
  return `<button type="button" class="${cls}" data-action="select-room" data-id="${esc(entry.id)}" data-node-id="${esc(entry.nodeId || '')}" data-home-key="${esc(entry.key)}" ${entry.selected ? 'aria-current="page"' : ''} title="${esc(tooltipParts.join(' · '))}">
    <span class="pinned-tile-avatar">${avatarHtml}${unread.html}${stickerHtml}</span>
    <span class="pinned-tile-title-row"><span class="pinned-tile-title">${esc(entry.title)}</span>${speedBolt}</span>
    ${previewText ? `<span class="pinned-tile-preview">${esc(previewText)}</span>` : ''}
  </button>`;
}
export function renderHomeEntryRow(entry, { showArchivedBadge = false, showShelfBadge = false, sample = false } = {}) {
  const showNodeTag = Boolean(entry.nodeName && window.SummonHub?.onlineNodes?.().length > 1);
  const pp = !entry.archived ? entry.room?.pending_prompt : null;
  const pendingTag = pp
    ? (['confirm', 'permission', 'secret'].includes(pp.kind)
        ? `<span class="contact-pending-tag is-confirm">${esc(t('room.pending_confirm'))}</span>`
        : `<span class="contact-pending-tag is-reply">${esc(t('room.pending_reply'))}</span>`)
    : '';
  const statusTag = entry.archived
    ? (showArchivedBadge ? `<span class="contact-archive-tag">${esc(t('room.archived_badge'))}</span>` : '')
    : entry.shelved
      ? (showShelfBadge
          ? `<span class="contact-archive-tag">${esc(t('room.assistant'))}</span>`
          : entry.isFocus
            ? `<span class="contact-archive-tag">${esc(t('room.focus_badge'))}</span>`
            : entry.shelfPolicy === 'quiet_background'
              ? `<span class="contact-archive-tag">${esc(t('room.quiet_badge'))}</span>`
              : '')
      : '';
  const speedBolt = sample ? '' : renderSidebarSpeedBolt(entry.room);
  return `<button class="contact-row ${entry.selected ? 'selected' : ''} ${entry.archived ? 'is-archived' : ''} ${entry.shelved ? 'is-shelved' : ''} ${pp ? 'has-pending-action' : ''}" data-action="select-room" data-id="${esc(entry.id)}" data-node-id="${esc(entry.nodeId || '')}" data-home-key="${esc(entry.key)}" ${entry.selected ? 'aria-current="page"' : ''} title="${esc(entry.title)}${entry.nodeName ? ' · ' + esc(entry.nodeName) : ''}">
    <span class="contact-avatar-wrap">${sample ? groupAvatar({ members: [] }, 44) : groupAvatar(entry.room, 44, 'sidebar:group')}${entry.running ? '<i class="presence-dot running" aria-hidden="true"></i>' : ''}</span>
    <span class="contact-copy"><span class="contact-heading"><strong>${esc(entry.title)}</strong>${speedBolt}${showNodeTag ? `<span class="contact-node-tag">${esc(entry.nodeName)}</span>` : ''}${pendingTag}${statusTag}${sample ? '' : !entry.archived ? renderContactTime(entry.room) : (showArchivedBadge ? '' : renderContactTime(entry.room))}</span><span class="contact-preview ${entry.running ? 'is-working' : ''}">${esc(entry.preview)}</span></span>
    ${sample || entry.archived ? '' : unreadRoomBadge(entry.room)}
  </button>`;
}

export function focusNotePreview(entry) {
  const room = entry?.room;
  if (!room) return t('web.conv.focus_continue');
  if (entry.running || entry.hasWaitingInput) {
    const live = roomLivePreview(room);
    if (live) {
      const isLead = !live.primary?.botId || live.primary?.botId === room.lead_bot_id || live.primary?.name === 'Summon';
      if (live.hasWaitingInput) return isLead ? formatLivePrimaryText(live.primary, { ellipsis: true }) : `${live.primary.name} · ${formatLivePrimaryText(live.primary)}`;
      if (live.items.length > 1) return t('activity.members_working', { count: live.items.length });
      return isLead ? formatLivePrimaryText(live.primary, { ellipsis: true }) : `${live.primary.name} · ${formatLivePrimaryText(live.primary)}`;
    }
    return entry.preview || t('activity.processing');
  }
  const last = room.lastMessage;
  if (!last) return t('web.conv.focus_continue');
  if (last.card) {
    const label = last.card.source_room_name || last.card.title || cardFallbackLabel(last.card);
    return cleanHubSpeech(`${label} · ${messagePreview(last)}`);
  }
  const body = cleanHubSpeech(messagePreview(last));
  if (!body) return t('web.conv.focus_continue');
  if (last.senderId === 'user') return t('chat.me_prefix', { text: body });
  if (last.senderId === room.lead_bot_id || nameOf(last.senderId) === 'Summon') return body;
  return `${nameOf(last.senderId)}: ${body}`;
}

export function renderFocusNoteCard(entry) {
  const pp = entry.room?.pending_prompt;
  const isConfirm = Boolean(pp && ['confirm', 'permission', 'secret'].includes(pp.kind));
  const isPending = Boolean(pp || entry.hasWaitingInput);
  const unread = roomUnreadInfo(entry.room);
  const isLifted = Boolean(entry.running || isPending || unread.hasUnread);
  const dotClass = isConfirm
    ? 'is-confirm'
    : isPending
      ? 'is-pending'
      : entry.running
        ? 'is-running'
        : unread.hasUnread
          ? 'is-unread'
          : 'is-idle';
  const stateClass = isConfirm
    ? 'is-confirm'
    : entry.running
      ? 'is-working'
      : isPending
        ? 'is-pending'
        : unread.hasUnread
          ? 'is-unread'
          : 'is-calm';
  const pendingTag = pp
    ? (isConfirm
        ? `<span class="contact-pending-tag is-confirm">${esc(t('room.pending_confirm'))}</span>`
        : `<span class="contact-pending-tag is-reply">${esc(t('room.pending_reply'))}</span>`)
    : '';
  const unreadHtml = unread.html
    ? (isConfirm ? unread.html.replace('class="unread-count"', 'class="unread-count is-confirm"') : unread.html)
    : '';
  const metaHtml = entry.running && Number.isFinite(entry.liveStartedAt) && entry.liveStartedAt > 0
    ? `<span class="focus-note-meta is-live" data-live-timer data-started-at="${entry.liveStartedAt}">${esc(formatElapsedClock(Math.max(0, Date.now() - entry.liveStartedAt)))}</span>`
    : `<span class="focus-note-meta">${renderContactTime(entry.room)}</span>`;
  const previewText = focusNotePreview(entry);
  return `<div class="focus-note-wrap ${isLifted ? 'is-lifted' : ''} ${entry.selected ? 'selected' : ''}" data-home-key="${esc(entry.key)}">
    <button type="button" class="focus-note-card ${stateClass} ${entry.selected ? 'selected' : ''}" data-action="select-room" data-id="${esc(entry.id)}" data-node-id="${esc(entry.nodeId || '')}" data-home-key="${esc(entry.key)}" ${entry.selected ? 'aria-current="page"' : ''} title="${esc(entry.title)}">
      <span class="focus-note-top">
        <i class="focus-note-dot ${dotClass}" aria-hidden="true"></i>
        <strong class="focus-note-title">${esc(entry.title)}</strong>
        ${renderSidebarSpeedBolt(entry.room)}
        ${pendingTag}
        ${unreadHtml}
      </span>
      <span class="focus-note-bottom">
        <span class="focus-note-preview ${entry.running ? 'is-working' : ''}">${esc(previewText)}</span>
        ${metaHtml}
      </span>
    </button>
    <button type="button" class="focus-note-more" data-action="open-focus-menu" data-home-key="${esc(entry.key)}" title="${esc(t('common.more_actions'))}" aria-label="${esc(t('common.more_actions'))}">⋯</button>
  </div>`;
}
function cleanHubSpeech(text) {
  return stripMarkdown(text, { singleLine: true });
}
export function hubCardSpeech(entry) {
  const room = entry?.room;
  if (!room) return { text: t('composer.placeholder_hub'), empty: true };
  if (entry.running || entry.hasWaitingInput) {
    const live = roomLivePreview(room);
    if (live) {
      const isLead = !live.primary?.botId || live.primary?.botId === room.lead_bot_id || live.primary?.name === 'Summon';
      const text = live.hasWaitingInput
        ? (isLead ? formatLivePrimaryText(live.primary, { ellipsis: true }) : `${live.primary.name} · ${formatLivePrimaryText(live.primary)}`)
        : live.items.length > 1
          ? t('activity.members_working', { count: live.items.length })
          : (isLead ? formatLivePrimaryText(live.primary, { ellipsis: true }) : `${live.primary.name} · ${formatLivePrimaryText(live.primary)}`);
      return { text, empty: false };
    }
  }
  const last = room.lastMessage;
  if (!last || isLegacySupersededHubCard(last)) {
    const liveItems = collectHubLiveItems().filter(it => !it._exiting);
    if (liveItems.length) {
      const latest = liveItems.at(-1);
      if (latest._hubVirtual === 'question') {
        return { text: cleanHubSpeech(`${latest.roomName} · ${latest.preview || latest.title}`), empty: false };
      }
      if (latest._hubVirtual === 'idea') {
        return { text: cleanHubSpeech(`${t('chat.idea_fallback')} · ${latest.idea?.title || latest.idea?.summary || ''}`), empty: false };
      }
    }
    return { text: t('composer.placeholder_hub'), empty: true };
  }
  if (last.card) {
    if (last.card.kind === 'focus_handoff') {
      return { text: cleanHubSpeech(t('web.conv.hub_handoff_prefix', { title: last.card.title || t('web.conv.focus_topic_fallback') })), empty: false };
    }
    const label = last.card.source_room_name || last.card.title || cardFallbackLabel(last.card);
    return { text: cleanHubSpeech(`${label} · ${messagePreview(last)}`), empty: false };
  }
  const body = cleanHubSpeech(messagePreview(last));
  if (last.senderId === 'user') return { text: t('chat.me_prefix', { text: body }), empty: false };
  if (last.senderId === room.lead_bot_id || nameOf(last.senderId) === 'Summon') return { text: body, empty: false };
  return { text: `${nameOf(last.senderId)}: ${body}`, empty: false };
}

function roomPreview(room) {
  const message = room.lastMessage;
  if (!message) return isSummonHubRoom(room) ? t('web.conv.hub_empty_preview') : t('web.chat.empty_messages');
  if (message.card) {
    const label = message.card.source_room_name || message.card.title || cardFallbackLabel(message.card);
    return `${label} · ${messagePreview(message)}`;
  }
  return nameOf(message.senderId) + ' · ' + messagePreview(message);
}

export function defaultGroupRoom() {
  const groups = groupRooms().sort(recentConversations);
  return groups.find(room => room.id === SUMMON_HUB_ROOM_ID)
    || groups[0]
    || null;
}
