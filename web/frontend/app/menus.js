import { groupAvatar } from './avatars.js';
import { act, render, renderTopbar, toast } from './commands.js';
import { buildHomeEntries, focusNotePreview, roomUnreadInfo } from './conversation-list.js';
import { $, esc, icon } from './dom.js';
import { closeDigest, digestMessage } from './hub-digest.js';
import { currentLocale, t } from './i18n.js';
import { navigate } from './navigation.js';
import { folderIdForEntry, homeOrg } from './session.js';
import { isArchivedRoom, mergedRoomMessages, roomById, state, ui } from './state.js';

export function closeFloatingMenus() {
  const hadMenu = Boolean(ui.menu);
  ui.menu = null;
  if (hadMenu) {
    const sidebar = $('#contact-sidebar');
    if (sidebar) sidebar._lastControlsHtml = null;
    const layout = $('#main-content')?.firstElementChild;
    if (layout?._refs) {
      layout._refs._toolsSig = null;
      layout._refs._headerSig = null;
      layout._refs._wsSig = null;
      layout._refs._attachMenuSig = null;
      layout._refs._speedPopoverSig = null;
    }
  }
  for (const menu of document.querySelectorAll('.context-menu,.floating-context-menu,.speed-popover,.speed-sheet-backdrop')) menu.remove();
  for (const button of document.querySelectorAll('[data-action="owner-click"],[data-action="toggle-apps"],[data-action="toggle-chat-menu"],[data-action="toggle-draft-workspace"],[data-action="toggle-attach-menu"],[data-action="hub-filter-toggle"],[data-action="toggle-speed-popover"],[data-action="canvas-menu-toggle"]')) button.setAttribute('aria-expanded', 'false');
}
function openFloatingContextMenu(x, y, html, extraClass = '') {
  closeFloatingMenus();
  const menu = document.createElement('div');
  menu.className = extraClass ? `floating-context-menu ${extraClass}` : 'floating-context-menu';
  menu.innerHTML = html;
  document.body.append(menu);
  const rect = menu.getBoundingClientRect();
  const left = Math.max(10, Math.min(x, window.innerWidth - rect.width - 10));
  const top = Math.max(10, Math.min(y, window.innerHeight - rect.height - 10));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
}
export function openMessageContextMenu(messageId, x, y) {
  const room = roomById(ui.roomId);
  if (!room || isArchivedRoom(room) || !messageId || messageId.startsWith('local-')) return;
  const message = digestMessage(messageId) || mergedRoomMessages(room.id, ui.messages).find(item => item.id === messageId);
  if (!message || message._delivery) return;
  const card = message.card;
  const isRelay = card?.kind === 'relay';
  const canJumpSource = Boolean(isRelay && card.source_room_id && card.source_room_id !== room.id && roomById(card.source_room_id));
  const extraItems = [
    canJumpSource ? `<button type="button" class="floating-menu-item" data-action="jump-card-source" data-room="${esc(card.source_room_id)}" data-msg-id="${esc(card.source_message_id || '')}">${icon('link', 15)}<span>${esc(t('chat.jump_source'))}</span></button>` : '',
    isRelay && (card.status || 'open') === 'open'
      ? `<button type="button" class="floating-menu-item" data-action="hub-card-action" data-id="${esc(message.id)}" data-card-action="less_like_this">${icon('close', 15)}<span>${esc(t('web.menus.less_like_this'))}</span></button>`
      : '',
  ].filter(Boolean).join('');
  openFloatingContextMenu(x, y, `
    <button type="button" class="floating-menu-item" data-action="reply-message" data-id="${esc(message.id)}" data-room="${esc(room.id)}">${icon('back', 15)}<span>${esc(t('chat.reply'))}</span></button>
    ${extraItems}
  `, 'is-compact');
}
export function openFocusRailMenu(anchorEl) {
  const hub = window.SummonHub;
  const useMixed = Boolean(hub?.state?.initialized && hub.onlineNodes().length);
  const sourceVisible = useMixed ? hub.mixedRooms(state.rooms) : state.rooms;
  const visibleEntries = buildHomeEntries(sourceVisible);
  const activeNodeId = hub?.state?.activeNodeId || '';
  const hubEntry = visibleEntries.find(entry => entry.isHub && (!activeNodeId || entry.nodeId === activeNodeId))
    || visibleEntries.find(entry => entry.isHub)
    || null;
  const sortLocale = currentLocale() || 'en';
  const focusEntries = visibleEntries
    .filter(entry => entry.isFocus && (!hubEntry?.nodeId || !entry.nodeId || entry.nodeId === hubEntry.nodeId))
    .sort((a, b) => String(b.sortDate).localeCompare(String(a.sortDate)) || a.title.localeCompare(b.title, sortLocale));
  if (!focusEntries.length) return;
  const rect = anchorEl?.getBoundingClientRect?.() || { right: 78, top: 84 };
  const itemsHtml = focusEntries.map(entry => {
    const pp = entry.room?.pending_prompt;
    const isConfirm = Boolean(pp && ['confirm', 'permission', 'secret'].includes(pp.kind));
    const isPending = Boolean(pp || entry.hasWaitingInput);
    const unread = roomUnreadInfo(entry.room);
    const dotClass = isConfirm ? 'is-confirm' : isPending ? 'is-pending' : entry.running ? 'is-running' : unread.hasUnread ? 'is-unread' : 'is-idle';
    const pendingTag = pp
      ? (isConfirm ? `<span class="contact-pending-tag is-confirm">${esc(t('room.pending_confirm'))}</span>` : `<span class="contact-pending-tag is-reply">${esc(t('room.pending_reply'))}</span>`)
      : (entry.hasWaitingInput ? `<span class="contact-pending-tag is-reply">${esc(t('room.pending_reply'))}</span>` : '');
    const unreadHtml = unread.html
      ? (isConfirm ? unread.html.replace('class="unread-count"', 'class="unread-count is-confirm"') : unread.html)
      : '';
    return `<button type="button" class="focus-rail-item ${entry.selected ? 'selected' : ''}" data-action="select-room" data-id="${esc(entry.id)}" data-node-id="${esc(entry.nodeId || '')}" data-home-key="${esc(entry.key)}">
      <span class="focus-note-top">
        <i class="focus-note-dot ${dotClass}" aria-hidden="true"></i>
        <strong class="focus-note-title">${esc(entry.title)}</strong>
        ${pendingTag}${unreadHtml}
      </span>
      <span class="focus-rail-preview ${entry.running ? 'is-working' : ''}">${esc(focusNotePreview(entry))}</span>
    </button>`;
  }).join('');
  openFloatingContextMenu(rect.right + 8, rect.top, `
    <div class="focus-rail-menu-head"><strong>${esc(t('room.focus_talks'))}</strong><span>${focusEntries.length}</span></div>
    <div class="focus-rail-menu-list">${itemsHtml}</div>
  `, 'focus-rail-popover');
}
export function openHomeEntryContextMenu(key, x, y) {
  const hub = window.SummonHub;
  const useMixed = Boolean(hub?.state?.initialized && hub.onlineNodes().length);
  const sourceVisible = useMixed ? hub.mixedRooms(state.rooms) : state.rooms;
  const sourceShelved = useMixed
    ? hub.mixedRooms(state.shelvedRooms || [], { includeShelved: true, activeShelved: state.shelvedRooms || [] })
    : (state.shelvedRooms || []);
  const sourceArchived = useMixed
    ? hub.mixedRooms(state.archivedRooms || [], { includeArchived: true, activeArchived: state.archivedRooms || [] })
    : (state.archivedRooms || []);
  const allEntries = [
    ...buildHomeEntries(sourceVisible),
    ...buildHomeEntries(sourceShelved),
    ...buildHomeEntries(sourceArchived),
  ];
  const entry = allEntries.find(item => item.key === key);
  if (!entry) return;
  const nodeAttr = entry.nodeId ? ` data-node-id="${esc(entry.nodeId)}"` : '';
  const avatarHtml = groupAvatar(entry.room, 28, `ctx:group:${entry.nodeId || ''}:${entry.id}`);
  if (entry.isHub) {
    openFloatingContextMenu(x, y, `
      <div class="floating-menu-preview">
        <div class="floating-menu-preview-head">${avatarHtml}<strong>${esc(entry.title)}</strong></div>
        <div class="floating-menu-preview-bubble">${esc(entry.fullPreview)}</div>
      </div>
      <button type="button" class="floating-menu-item" data-action="home-details" data-room="${esc(entry.roomId)}"${nodeAttr}>${icon('info', 16)}<span>${esc(t('web.menus.hub_reminders_prefs'))}</span></button>
      <button type="button" class="floating-menu-item" data-action="open-settings" data-tab="wakeups">${icon('settings', 16)}<span>${esc(t('web.menus.quiet_proactive_settings'))}</span></button>
    `);
    return;
  }
  if (entry.archived) {
    openFloatingContextMenu(x, y, `
      <div class="floating-menu-preview">
        <div class="floating-menu-preview-head">${avatarHtml}<strong>${esc(entry.title)}</strong></div>
        <div class="floating-menu-preview-bubble">${esc(entry.fullPreview)}</div>
      </div>
      <button type="button" class="floating-menu-item" data-action="restore-room" data-id="${esc(entry.roomId)}"${nodeAttr}>${icon('archiveRestore', 16)}<span>${esc(t('room.restore'))}</span></button>
      <button type="button" class="floating-menu-item" data-action="open-room-chat-only" data-room="${esc(entry.roomId)}"${nodeAttr}>${icon('chat', 16)}<span>${esc(t('web.menus.open_chat_only'))}</span></button>
    <button type="button" class="floating-menu-item" data-action="home-details" data-room="${esc(entry.roomId)}"${nodeAttr}>${icon('info', 16)}<span>${esc(t('web.menus.group_details'))}</span></button>
    `);
    return;
  }
  if (entry.isFocus) {
    const promoteAccent = entry.room?.attention?.promote_suggested ? 'accent' : '';
    openFloatingContextMenu(x, y, `
      <div class="floating-menu-preview">
        <div class="floating-menu-preview-head">${avatarHtml}<strong>${esc(entry.title)}</strong></div>
        <div class="floating-menu-preview-bubble">${esc(entry.fullPreview)}</div>
      </div>
      <button type="button" class="floating-menu-item ${promoteAccent}" data-action="promote-room" data-id="${esc(entry.roomId)}"${nodeAttr}>${icon('spark', 16)}<span>${esc(t('room.promote'))}</span></button>
      ${entry.shelved
        ? `<button type="button" class="floating-menu-item" data-action="unshelve-room" data-id="${esc(entry.roomId)}"${nodeAttr}>${icon('archiveRestore', 16)}<span>${esc(t('room.unshelve_focus'))}</span></button>`
        : `<button type="button" class="floating-menu-item" data-action="shelve-room" data-id="${esc(entry.roomId)}"${nodeAttr}>${icon('archive', 16)}<span>${esc(t('web.menus.shelve_focus'))}</span></button>`}
      <button type="button" class="floating-menu-item" data-action="open-room-chat-only" data-room="${esc(entry.roomId)}"${nodeAttr}>${icon('chat', 16)}<span>${esc(t('web.menus.open_chat_only'))}</span></button>
      <button type="button" class="floating-menu-item" data-action="home-details" data-room="${esc(entry.roomId)}"${nodeAttr}>${icon('info', 16)}<span>${esc(t('web.menus.topic_details'))}</span></button>
      ${entry.room.archivable ? `<div class="floating-menu-sep"></div>
      <button type="button" class="floating-menu-item" data-action="archive-room" data-id="${esc(entry.roomId)}"${nodeAttr}>${icon('pause', 16)}<span>${esc(t('protect.room.archive.trigger'))}</span></button>` : ''}
    `);
    return;
  }
  if (entry.shelved) {
    openFloatingContextMenu(x, y, `
      <div class="floating-menu-preview">
        <div class="floating-menu-preview-head">${avatarHtml}<strong>${esc(entry.title)}</strong></div>
        <div class="floating-menu-preview-bubble">${esc(entry.fullPreview)}</div>
      </div>
      <button type="button" class="floating-menu-item" data-action="unshelve-room" data-id="${esc(entry.roomId)}"${nodeAttr}>${icon('archiveRestore', 16)}<span>${esc(t('room.unshelve'))}</span></button>
      <button type="button" class="floating-menu-item" data-action="home-pin" data-key="${esc(key)}" data-id="${esc(entry.roomId)}"${nodeAttr}>${icon('pin', 16)}<span>${esc(t('room.pin_always'))}</span></button>
      <button type="button" class="floating-menu-item" data-action="open-room-chat-only" data-room="${esc(entry.roomId)}"${nodeAttr}>${icon('chat', 16)}<span>${esc(t('web.menus.open_chat_only'))}</span></button>
    <button type="button" class="floating-menu-item" data-action="home-details" data-room="${esc(entry.roomId)}"${nodeAttr}>${icon('info', 16)}<span>${esc(t('web.menus.group_details'))}</span></button>
      ${entry.room.archivable ? `<div class="floating-menu-sep"></div>
      <button type="button" class="floating-menu-item" data-action="archive-room" data-id="${esc(entry.roomId)}"${nodeAttr}>${icon('pause', 16)}<span>${esc(t('protect.room.archive.trigger'))}</span></button>` : ''}
    `);
    return;
  }
  const pinned = entry.shelfPolicy === 'pinned';
  const currentFolder = folderIdForEntry(key);
  const folderOptions = `
    <button type="button" class="floating-menu-sub-item" data-action="home-move" data-key="${esc(key)}" data-folder="">
      ${icon('folder', 15)}<span>${esc(t('room.groups'))}</span>${currentFolder === null ? icon('check', 15) : ''}
    </button>
    ${homeOrg.folders.map(f => `<button type="button" class="floating-menu-sub-item" data-action="home-move" data-key="${esc(key)}" data-folder="${esc(f.id)}">
      ${icon('folder', 15)}<span>${esc(f.name)}</span>${currentFolder === f.id ? icon('check', 15) : ''}
    </button>`).join('')}
    <button type="button" class="floating-menu-sub-item accent" data-action="home-new-folder" data-key="${esc(key)}">
      ${icon('folderPlus', 15)}<span>${esc(t('room.new_folder'))}</span>
    </button>`;
  openFloatingContextMenu(x, y, `
    <div class="floating-menu-preview">
      <div class="floating-menu-preview-head">${avatarHtml}<strong>${esc(entry.title)}</strong></div>
      <div class="floating-menu-preview-bubble">${esc(entry.fullPreview)}</div>
    </div>
    <button type="button" class="floating-menu-item" data-action="home-pin" data-key="${esc(key)}" data-id="${esc(entry.roomId)}"${nodeAttr}>${icon('pin', 16)}<span>${esc(pinned ? t('room.unpin') : t('room.pinned'))}</span></button>
    <button type="button" class="floating-menu-item" data-action="home-toggle-move">${icon('folder', 16)}<span>${esc(t('room.move_to'))}</span>${icon('chevronDown', 15)}</button>
    <div class="floating-menu-sub" hidden>${folderOptions}</div>
    <button type="button" class="floating-menu-item" data-action="open-room-chat-only" data-room="${esc(entry.roomId)}"${nodeAttr}>${icon('chat', 16)}<span>${esc(t('web.menus.open_chat_only'))}</span></button>
    <button type="button" class="floating-menu-item" data-action="home-details" data-room="${esc(entry.roomId)}"${nodeAttr}>${icon('info', 16)}<span>${esc(t('web.menus.group_details'))}</span></button>
    ${entry.room.archivable ? `<div class="floating-menu-sep"></div>
    ${!pinned ? `<button type="button" class="floating-menu-item" data-action="shelve-room" data-id="${esc(entry.roomId)}"${nodeAttr}>${icon('archive', 16)}<span>${esc(t('room.shelve'))}</span></button>` : ''}
    <button type="button" class="floating-menu-item" data-action="archive-room" data-id="${esc(entry.roomId)}"${nodeAttr}>${icon('pause', 16)}<span>${esc(t('protect.room.archive.trigger'))}</span></button>` : ''}
  `);
}
function openHomeFolderContextMenu(folderId, x, y) {
  const folder = homeOrg.folders.find(f => f.id === folderId);
  if (!folder) return;
  openFloatingContextMenu(x, y, `
    <button type="button" class="floating-menu-item" data-action="folder-rename" data-id="${esc(folder.id)}">${icon('edit', 16)}<span>${esc(t('room.rename_folder'))}</span></button>
    <button type="button" class="floating-menu-item danger" data-action="folder-delete" data-id="${esc(folder.id)}">${icon('close', 16)}<span>${esc(t('protect.folder.delete.trigger'))}</span></button>
  `);
}

function onMenusContextmenu(event) {
  const entryEl = event.target.closest('[data-home-key]');
  if (entryEl) {
    event.preventDefault();
    openHomeEntryContextMenu(entryEl.dataset.homeKey, event.clientX, event.clientY);
    return;
  }
  const folderEl = event.target.closest('.folder-header[data-folder-id]');
  if (folderEl) {
    event.preventDefault();
    openHomeFolderContextMenu(folderEl.dataset.folderId, event.clientX, event.clientY);
    return;
  }
  const bubbleEl = event.target.closest('.chat-message[data-message-id]:not([data-virtual="1"]) .message-bubble');
  if (bubbleEl) {
    const msgEl = bubbleEl.closest('.chat-message[data-message-id]');
    const room = roomById(ui.roomId);
    const msgId = msgEl?.dataset.messageId;
    if (room && !isArchivedRoom(room) && msgId && !msgId.startsWith('local-')) {
      event.preventDefault();
      openMessageContextMenu(msgId, event.clientX, event.clientY);
    }
  }
}

function onMenusClick(event) {
  if (event.target.id === 'lightbox') { event.target.hidden = true; event.target.innerHTML = ''; return; }
  if (event.target.closest('summon-wordmark') && ui.view !== 'chat') { void navigate('chat'); return; }
  const button = event.target.closest('[data-action]');
  if (button?.dataset.action === 'home-toggle-move') {
    const sub = button.nextElementSibling;
    if (sub?.classList.contains('floating-menu-sub')) sub.hidden = !sub.hidden;
    button.classList.toggle('expanded', !sub?.hidden);
    return;
  }
  if (ui.workMenuOpen && !event.target.closest('.work-menu-wrap')) {
    ui.workMenuOpen = false;
    render();
  }
  if (!event.target.closest('.menu-anchor,.context-menu,.floating-context-menu') || button?.closest('.context-menu,.floating-context-menu')) closeFloatingMenus();
  if (button && !button.disabled) act(button.dataset.action, button).catch(error => toast(error.message, true));
}

function onMenusKeydown(event) {
  if (event.key === 'Escape') {
    if (window.SummonSecretInput?.isOpen?.()) return;
    if (!$('#modal')?.open && !$('.floating-context-menu') && closeDigest()) {
      $('.digest-toggle')?.focus({ preventScroll: true });
      return;
    }
    if (ui.searchOpen && event.target?.id === 'room-search') { ui.searchOpen = false; ui.roomQuery = ''; renderTopbar(); return; }
    if (ui.workMenuOpen) { ui.workMenuOpen = false; render(); return; }
    closeFloatingMenus();
    const lb = $('#lightbox'); if (lb && !lb.hidden) { lb.hidden = true; lb.innerHTML = ''; }
    if (ui.view === 'overview' && !$('#modal')?.open && globalThis.SummonCanvasOverview?.closeInspectorIfOpen()) return;
    if (ui.detailOpen && !$('#modal')?.open) { ui.detailOpen = false; ui.profileBotId = null; render(); }
  }
}

export function installMenus() {
  document.addEventListener('pointerdown', event => {
    if (!event.target.closest('.hub-digest-host,[data-action="digest-history"],.floating-context-menu,dialog')) closeDigest();
  });
  document.addEventListener('contextmenu', onMenusContextmenu);
  document.addEventListener('wheel', event => {
    if (document.querySelector('.floating-context-menu') && !event.target.closest?.('.floating-context-menu')) closeFloatingMenus();
  }, { passive: true });
  document.addEventListener('click', onMenusClick);
  document.addEventListener('keydown', onMenusKeydown);
  document.addEventListener('summon-selection-warning', event => toast(event.detail, true));
}
