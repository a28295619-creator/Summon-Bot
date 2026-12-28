import { groupAvatar } from './avatars.js';
import { renderTopbar } from './commands.js';
import { contactTime, esc, formatTime } from './dom.js';
import { collectHubLiveItems, isLegacySupersededHubCard } from './hub-feed.js';
import { messagePreview, nameOf } from './identity.js';
import { renderSidebarSpeedBolt } from './inference-speed.js';
import { stripMarkdown } from './markdown.js';
import { isWindowOccluded, scheduleVisibilitySnapshot } from './presence.js';
import {
  BOT_MAINTENANCE_ROOM_ID, SUMMON_HUB_ROOM_ID, directRoom, groupRooms, isArchivedRoom,
  isFocusRoom, isShelvedRoom, isSummonHubRoom, roomShelfPolicy, state, ui,
} from './state.js';
import { displayMedia } from './viewport.js';
import { WORK_PHASE_RANK, formatElapsedClock, formatLivePrimaryText, parseTimestampMs, roomLiveActivities } from './work-state.js';

function roomReadMarkers() {
  if (ui.readMarkersEpoch !== ui.historyEpoch || !ui.readMarkers) {
    ui.readMarkersEpoch = ui.historyEpoch;
    try { const saved = JSON.parse(localStorage.getItem('summon:room-read-markers:v1')); ui.readMarkers = saved?.historyEpoch === (ui.historyEpoch ?? null) ? saved.rooms || {} : {}; }
    catch { ui.readMarkers = {}; }
  }
  return ui.readMarkers;
}
function saveRoomReadMarkers() { try { localStorage.setItem('summon:room-read-markers:v1', JSON.stringify({ historyEpoch: ui.historyEpoch ?? null, rooms: ui.readMarkers })); } catch {} }
export function markCurrentRoomRead() {
  if (ui.view !== 'chat' || ui.creatingRoom || isWindowOccluded() || displayMedia.matches && !ui.mobileRoom || ui.messagesRoomId !== ui.roomId) return;
  const last = ui.messages.at(-1);
  if (!last?.createdAt) return;
  const markers = roomReadMarkers();
  if (compareMessagePosition(last, markers[ui.roomId]) > 0) {
    markers[ui.roomId] = { createdAt:last.createdAt, sequence:last.sequence }; saveRoomReadMarkers();
    renderTopbar();
  }
  scheduleVisibilitySnapshot(ui.roomId);
}
function compareMessagePosition(message, marker) {
  if (!marker) return 1;
  return String(message.createdAt).localeCompare(marker.createdAt ?? marker) || (message.sequence ?? 0) - (marker.sequence ?? 0);
}
export function roomUnreadInfo(room) {
  if (!room) return { count: 0, hasUnread: false, html: '' };
  const count = Number(room.unreadCount);
  if (Number.isFinite(count) && count > 0) {
    return {
      count,
      hasUnread: true,
      html: `<span class="unread-count" aria-label="${count} 条未读">${count > 99 ? '99+' : count}</span>`,
    };
  }
  const markers = roomReadMarkers(), last = room.lastMessage;
  const serverCount = Number(room.attention?.unread_count);
  const resolvedServerCount = Number.isFinite(serverCount) && serverCount > 0 ? serverCount : 0;
  if (!markers[room.id] && room.attention?.has_unread === false) {
    return { count: 0, hasUnread: false, html: '' };
  }
  if (last?.createdAt && last.senderId !== 'user' && compareMessagePosition(last, markers[room.id]) > 0) {
    const known = ui.messageCache.get(room.id)?.messages?.filter(message => message.senderId !== 'user' && compareMessagePosition(message, markers[room.id]) > 0).length || 0;
    const badgeCount = known > 0 ? known : (room.attention?.has_unread ? resolvedServerCount : 0);
    if (badgeCount > 0) {
      return {
        count: badgeCount,
        hasUnread: true,
        html: `<span class="unread-count" aria-label="${badgeCount} 条未读">${badgeCount > 99 ? '99+' : badgeCount}</span>`,
      };
    }
    return { count: 0, hasUnread: true, html: '<i class="unread-dot" aria-label="有新消息"></i>' };
  }
  if (room.attention?.has_unread && last?.senderId !== 'user' && (!last?.createdAt || !markers[room.id] || compareMessagePosition(last, markers[room.id]) > 0)) {
    if (resolvedServerCount > 0) {
      return {
        count: resolvedServerCount,
        hasUnread: true,
        html: `<span class="unread-count" aria-label="${resolvedServerCount} 条未读">${resolvedServerCount > 99 ? '99+' : resolvedServerCount}</span>`,
      };
    }
    return { count: 0, hasUnread: true, html: '<i class="unread-dot" aria-label="有新消息"></i>' };
  }
  return { count: 0, hasUnread: false, html: '' };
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
      ? `${displayItems.length} 位伙伴工作中`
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
      : last ? roomPreview(room) : (archived ? '已停用' : '开始聊天');
    const fullPreview = stripMarkdown(last?.content, { singleLine: false }) || preview;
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
      isSystem: room.id === BOT_MAINTENANCE_ROOM_ID,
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
  return entries.sort((a, b) => String(b.sortDate).localeCompare(String(a.sortDate)) || a.title.localeCompare(b.title, 'zh-Hans-CN'));
}
function pinnedTilePreview(entry) {
  const room = entry?.room;
  if (!room) return entry?.preview || '';
  if (entry.running || entry.hasWaitingInput) {
    const live = roomLivePreview(room);
    if (live) {
      if (live.hasWaitingInput) return cleanHubSpeech(live.primary?.text || '') || live.preview;
      const detail = cleanHubSpeech(
        live.primary?.workSummary
        || live.primary?.text
        || room.work_state?.summary?.detail
        || room.work_state?.summary?.title
        || '',
      );
      return detail || live.preview;
    }
    return entry.preview || '工作中…';
  }
  const pp = !entry.archived ? room.pending_prompt : null;
  if (pp) {
    const promptBody = cleanHubSpeech(pp.preview || pp.title || '');
    if (promptBody) return promptBody;
  }
  const last = room.lastMessage;
  if (!last) return entry.preview || '';
  if (last.card) {
    const label = last.card.source_room_name || last.card.title || (last.card.kind === 'reminder' ? '提醒' : last.card.kind === 'idea' ? '建议' : '动态');
    const cardBody = cleanHubSpeech(messagePreview(last));
    return cardBody ? `${label}：${cardBody}` : label;
  }
  const body = cleanHubSpeech(messagePreview(last));
  if (!body) return entry.preview || '';
  return last.senderId === 'user' ? `我：${body}` : body;
}

export function renderHomePinnedTile(entry) {
  const avatarHtml = groupAvatar(entry.room, 58, `pinned:group:${entry.nodeId || ''}:${entry.id}`);
  const pp = !entry.archived ? entry.room?.pending_prompt : null;
  const isConfirm = Boolean(pp && ['confirm', 'permission', 'secret'].includes(pp.kind));
  const isReply = Boolean(!isConfirm && (pp || entry.hasWaitingInput));
  const unread = entry.room ? roomUnreadInfo(entry.room) : { count: 0, hasUnread: false, html: '' };
  const hasAlert = Boolean(unread.hasUnread || isConfirm || isReply || entry.running);
  const stickerHtml = isConfirm
    ? '<span class="pinned-tile-sticker is-confirm">待确认</span>'
    : isReply
      ? '<span class="pinned-tile-sticker is-reply">等你回复</span>'
      : entry.running
        ? '<span class="pinned-tile-sticker is-working"><i class="pinned-tile-sticker-dot" aria-hidden="true"></i>工作中</span>'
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
export function renderHomeEntryRow(entry, { showArchivedBadge = false, showShelfBadge = false } = {}) {
  const showNodeTag = Boolean(entry.nodeName && window.SummonHub?.onlineNodes?.().length > 1);
  const pp = !entry.archived ? entry.room?.pending_prompt : null;
  const pendingTag = pp
    ? (['confirm', 'permission', 'secret'].includes(pp.kind)
        ? '<span class="contact-pending-tag is-confirm">待确认</span>'
        : '<span class="contact-pending-tag is-reply">等你回复</span>')
    : '';
  const statusTag = entry.archived
    ? (showArchivedBadge ? '<span class="contact-archive-tag">已停用</span>' : '')
    : entry.shelved
      ? (showShelfBadge
          ? '<span class="contact-archive-tag">群助手</span>'
          : entry.isFocus
            ? '<span class="contact-archive-tag">轻量</span>'
            : entry.shelfPolicy === 'quiet_background'
              ? '<span class="contact-archive-tag">静默</span>'
              : '')
      : '';
  const speedBolt = renderSidebarSpeedBolt(entry.room);
  return `<button class="contact-row ${entry.selected ? 'selected' : ''} ${entry.archived ? 'is-archived' : ''} ${entry.shelved ? 'is-shelved' : ''} ${pp ? 'has-pending-action' : ''}" data-action="select-room" data-id="${esc(entry.id)}" data-node-id="${esc(entry.nodeId || '')}" data-home-key="${esc(entry.key)}" ${entry.selected ? 'aria-current="page"' : ''} title="${esc(entry.title)}${entry.nodeName ? ' · ' + esc(entry.nodeName) : ''}">
    <span class="contact-avatar-wrap">${groupAvatar(entry.room, 44, `sidebar:group:${entry.nodeId || ''}:${entry.id}`)}${entry.running ? '<i class="presence-dot running" aria-hidden="true"></i>' : ''}</span>
    <span class="contact-copy"><span class="contact-heading"><strong>${esc(entry.title)}</strong>${speedBolt}${showNodeTag ? `<span class="contact-node-tag">${esc(entry.nodeName)}</span>` : ''}${pendingTag}${statusTag}${!entry.archived ? renderContactTime(entry.room) : (showArchivedBadge ? '' : renderContactTime(entry.room))}</span><span class="contact-preview ${entry.running ? 'is-working' : ''}">${esc(entry.preview)}</span></span>
    ${entry.archived ? '' : unreadRoomBadge(entry.room)}
  </button>`;
}

export function focusNotePreview(entry) {
  const room = entry?.room;
  if (!room) return '随时继续这个话题';
  if (entry.running || entry.hasWaitingInput) {
    const live = roomLivePreview(room);
    if (live) {
      const isLead = !live.primary?.botId || live.primary?.botId === room.lead_bot_id || live.primary?.name === 'Summon';
      if (live.hasWaitingInput) return isLead ? formatLivePrimaryText(live.primary, { ellipsis: true }) : `${live.primary.name} · ${formatLivePrimaryText(live.primary)}`;
      if (live.items.length > 1) return `${live.items.length} 位伙伴工作中…`;
      return isLead ? formatLivePrimaryText(live.primary, { ellipsis: true }) : `${live.primary.name} · ${formatLivePrimaryText(live.primary)}`;
    }
    return entry.preview || '正在处理…';
  }
  const last = room.lastMessage;
  if (!last) return '随时继续这个话题';
  if (last.card) {
    const label = last.card.source_room_name || last.card.title || (last.card.kind === 'reminder' ? '提醒' : last.card.kind === 'idea' ? '建议' : '动态');
    return cleanHubSpeech(`${label} · ${messagePreview(last)}`);
  }
  const body = cleanHubSpeech(messagePreview(last));
  if (!body) return '随时继续这个话题';
  if (last.senderId === 'user') return `我：${body}`;
  if (last.senderId === room.lead_bot_id || nameOf(last.senderId) === 'Summon') return body;
  return `${nameOf(last.senderId)}：${body}`;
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
        ? '<span class="contact-pending-tag is-confirm">待确认</span>'
        : '<span class="contact-pending-tag is-reply">等你回复</span>')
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
    <button type="button" class="focus-note-more" data-action="open-focus-menu" data-home-key="${esc(entry.key)}" title="更多操作" aria-label="更多操作">⋯</button>
  </div>`;
}
function cleanHubSpeech(text) {
  return stripMarkdown(text, { singleLine: true });
}
export function hubCardSpeech(entry) {
  const room = entry?.room;
  if (!room) return { text: '随手问点什么、搜动态，或说“几天后提醒我…”', empty: true };
  if (entry.running || entry.hasWaitingInput) {
    const live = roomLivePreview(room);
    if (live) {
      const isLead = !live.primary?.botId || live.primary?.botId === room.lead_bot_id || live.primary?.name === 'Summon';
      const text = live.hasWaitingInput
        ? (isLead ? formatLivePrimaryText(live.primary, { ellipsis: true }) : `${live.primary.name} · ${formatLivePrimaryText(live.primary)}`)
        : live.items.length > 1
          ? `${live.items.length} 位伙伴正在处理…`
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
        return { text: cleanHubSpeech(`建议 · ${latest.idea?.title || latest.idea?.summary || ''}`), empty: false };
      }
    }
    return { text: '随手问点什么、搜动态，或说“几天后提醒我…”', empty: true };
  }
  if (last.card) {
    if (last.card.kind === 'focus_handoff') {
      return { text: cleanHubSpeech(`已展开 · ${last.card.title || '轻量主题'}`), empty: false };
    }
    const label = last.card.source_room_name || last.card.title || (last.card.kind === 'reminder' ? '提醒' : '动态');
    return { text: cleanHubSpeech(`${label} · ${messagePreview(last)}`), empty: false };
  }
  const body = cleanHubSpeech(messagePreview(last));
  if (last.senderId === 'user') return { text: `我：${body}`, empty: false };
  if (last.senderId === room.lead_bot_id || nameOf(last.senderId) === 'Summon') return { text: body, empty: false };
  return { text: `${nameOf(last.senderId)}：${body}`, empty: false };
}

function roomPreview(room) {
  const message = room.lastMessage;
  if (!message) return isSummonHubRoom(room) ? '随手问 · 通知与提醒' : '还没有消息';
  if (message.card) {
    const label = message.card.source_room_name || message.card.title || (message.card.kind === 'reminder' ? '提醒' : message.card.kind === 'idea' ? '建议' : '动态');
    return `${label} · ${messagePreview(message)}`;
  }
  return nameOf(message.senderId) + ' · ' + messagePreview(message);
}

export function defaultGroupRoom() {
  const groups = groupRooms().sort(recentConversations);
  return groups.find(room => room.id === SUMMON_HUB_ROOM_ID)
    || groups.find(room => room.id !== BOT_MAINTENANCE_ROOM_ID)
    || groups[0]
    || null;
}
