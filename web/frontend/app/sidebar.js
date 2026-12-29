import { avatar, groupAvatar } from './avatars.js';
import {
  buildHomeEntries, hubCardSpeech, renderContactTime, renderFocusNoteCard, renderHomeEntryRow,
  renderHomePinnedTile, roomUnreadInfo, unreadRoomBadge,
} from './conversation-list.js';
import { $, esc, icon } from './dom.js';
import { currentLocale, i18nStamp, t } from './i18n.js';
import { ownerIdentity } from './identity.js';
import { renderCollapsedSpeedCount, renderSidebarSpeedBolt } from './inference-speed.js';
import { parseSingleElement, reconcileKeyedChildren } from './reconcile.js';
import { DEFAULT_FOLDER_ID, homeOrg, isFolderCollapsed } from './session.js';
import { state, ui } from './state.js';

let topbarRenderFrame = 0;
function scheduleRenderTopbar() {
  if (topbarRenderFrame) return;
  topbarRenderFrame = requestAnimationFrame(() => { topbarRenderFrame = 0; renderTopbar(); });
}

export function renderTopbar() {
  if (topbarRenderFrame) { cancelAnimationFrame(topbarRenderFrame); topbarRenderFrame = 0; }
  const sidebar = $('#contact-sidebar');
  if (!sidebar) return;
  mountSidebar(sidebar);
  const entries = collectSidebarEntries();
  const creatingActive = ui.view === 'chat' && ui.creatingRoom;
  const claimListActions = createListActions(creatingActive);
  updateNodeStrip(sidebar, entries.hub);
  const sections = buildSidebarSections(entries, creatingActive, claimListActions);
  reconcileSidebar(sidebar._scroll, sections);
  updateSidebarControls(sidebar, creatingActive);

  $('.app-shell').classList.toggle('mobile-room', ui.view === 'chat' && ui.mobileRoom);
  $('.app-shell').classList.toggle('management-open', ui.view !== 'chat');
}

function mountSidebar(sidebar) {
  // Mount persistent sidebar skeleton once so <summon-wordmark> and scroll containers never get destroyed.
  if (!sidebar._persistentMounted) {
    sidebar._persistentMounted = true;
    sidebar.innerHTML = `<div class="sidebar-toolbar"><summon-wordmark></summon-wordmark>
        <button type="button" class="sidebar-toggle-btn sidebar-toolbar-toggle" data-action="toggle-sidebar" title="${esc(t('web.sidebar.collapse_a11y'))}" aria-label="${esc(t('web.sidebar.collapse_a11y'))}">${icon('panel', 18)}</button></div>
      <div class="sidebar-node-strip"></div>
      <div class="contacts-scroll"></div>
      <div class="sidebar-controls"></div>`;
    sidebar._toolbarToggle = $('.sidebar-toolbar-toggle', sidebar);
    sidebar._nodeStrip = $('.sidebar-node-strip', sidebar);
    sidebar._scroll = $('.contacts-scroll', sidebar);
    sidebar._controls = $('.sidebar-controls', sidebar);
  }
  const stamp = i18nStamp();
  if (sidebar._i18nSig !== stamp) {
    sidebar._i18nSig = stamp;
    sidebar.setAttribute('aria-label', t('room.groups'));
    if (sidebar._toolbarToggle) {
      sidebar._toolbarToggle.setAttribute('title', t('web.sidebar.collapse_a11y'));
      sidebar._toolbarToggle.setAttribute('aria-label', t('web.sidebar.collapse_a11y'));
    }
  }
}

function sortFocusEntries(entries) {
  const sortLocale = currentLocale() || 'en';
  return [...entries].sort((a, b) =>
    String(b.sortDate).localeCompare(String(a.sortDate)) || a.title.localeCompare(b.title, sortLocale),
  );
}

function collectSidebarEntries() {
  const query = ui.roomQuery.trim().toLowerCase();
  const hub = window.SummonHub;
  const useMixed = Boolean(hub?.state?.initialized && hub.onlineNodes().length);
  const sourceVisible = useMixed ? hub.mixedRooms(state.rooms) : state.rooms;
  const sourceShelved = useMixed
    ? hub.mixedRooms(state.shelvedRooms || [], { includeShelved: true, activeShelved: state.shelvedRooms || [] })
    : (state.shelvedRooms || []);
  const sourceArchived = useMixed
    ? hub.mixedRooms(state.archivedRooms || [], { includeArchived: true, activeArchived: state.archivedRooms || [] })
    : (state.archivedRooms || []);
  const visibleEntries = buildHomeEntries(sourceVisible);
  const shelvedEntries = buildHomeEntries(sourceShelved);
  const archivedEntries = buildHomeEntries(sourceArchived);
  const sortLocale = currentLocale() || 'en';
  const assistantEntries = [...shelvedEntries, ...archivedEntries].sort(
    (a, b) => String(b.sortDate).localeCompare(String(a.sortDate)) || a.title.localeCompare(b.title, sortLocale),
  );
  const allSearchEntries = [...visibleEntries, ...shelvedEntries, ...archivedEntries];
  const filteredEntries = query
    ? allSearchEntries.filter(entry => entry.title.toLowerCase().includes(query) || entry.preview.toLowerCase().includes(query))
    : visibleEntries;
  const byKey = new Map(visibleEntries.map(entry => [entry.key, entry]));
  const activeNodeId = hub?.state?.activeNodeId || '';
  const hubEntry = visibleEntries.find(entry => entry.isHub && (!activeNodeId || entry.nodeId === activeNodeId))
    || visibleEntries.find(entry => entry.isHub)
    || null;
  const focusEntries = query
    ? []
    : sortFocusEntries(visibleEntries.filter(entry => entry.isFocus && (!hubEntry?.nodeId || !entry.nodeId || entry.nodeId === hubEntry.nodeId)));
  const nonHubProjectVisible = visibleEntries.filter(entry => !entry.isHub && !entry.isFocus);
  const serverPinnedKeys = new Set(nonHubProjectVisible.filter(entry => entry.shelfPolicy === 'pinned').map(entry => entry.key));
  const pinnedByLocalOrder = query
    ? []
    : homeOrg.pinnedKeys
        .map(key => byKey.get(key))
        .filter(entry => entry && serverPinnedKeys.has(entry.key));
  const pinnedSet = new Set(pinnedByLocalOrder.map(entry => entry.key));
  const serverPinnedExtra = query ? [] : nonHubProjectVisible.filter(entry => entry.shelfPolicy === 'pinned' && !pinnedSet.has(entry.key));
  const pinnedEntries = [...pinnedByLocalOrder, ...serverPinnedExtra];
  for (const extra of serverPinnedExtra) pinnedSet.add(extra.key);
  const unpinnedEntries = query ? filteredEntries : nonHubProjectVisible.filter(entry => !pinnedSet.has(entry.key));
  const assignedKeys = new Set(homeOrg.folders.flatMap(f => f.keys || []));
  const defaultEntries = unpinnedEntries.filter(entry => !assignedKeys.has(entry.key));
  return {
    query, hub, focusEntries, shelvedEntries, archivedEntries, assistantEntries,
    filteredEntries, hubEntry, pinnedEntries, unpinnedEntries, defaultEntries,
  };
}

// Only the first visible folder gets the search and create actions.
function createListActions(creatingActive) {
  const listActionsHtml = ui.searchOpen ? '' : `<div class="folder-header-actions">
    <button type="button" class="folder-action-btn" data-action="toggle-search" title="${esc(t('room.search_placeholder'))}" aria-label="${esc(t('room.search_placeholder'))}">${icon('search', 16)}</button>
    <button type="button" class="folder-action-btn is-create ${creatingActive ? 'selected' : ''}" data-action="new-room" title="${esc(t('room.new_group'))}" aria-label="${esc(t('room.new_group'))}" aria-pressed="${creatingActive}">${icon('plus', 17)}</button>
  </div>`;
  let listActionsRendered = false;
  return () => {
    if (listActionsRendered || !listActionsHtml) return '';
    listActionsRendered = true;
    return listActionsHtml;
  };
}

function updateNodeStrip(sidebar, hub) {
  const nodeStripHtml = hub?.renderNodeFilterBar?.() || '';
  if (sidebar._lastNodeStrip !== nodeStripHtml) {
    sidebar._lastNodeStrip = nodeStripHtml;
    sidebar._nodeStrip.innerHTML = nodeStripHtml;
  }
}

function makeRowItems(entries, opts = {}) {
  return entries.map(entry => {
    const html = renderHomeEntryRow(entry, opts);
    return { key: `row:${entry.key}`, sig: html, renderHtml: () => html };
  });
}

function folderSection(key, sectionClass, headerHtml, rowItems, emptyHtml) {
  return { key, sectionClass, headerHtml, rowItems, emptyHtml, kind: 'folder' };
}

function hubSection(hubEntry) {
  const speech = hubCardSpeech(hubEntry);
  const pp = hubEntry.room?.pending_prompt;
  const pendingTag = pp
    ? (['confirm', 'permission', 'secret'].includes(pp.kind)
        ? `<span class="contact-pending-tag is-confirm">${esc(t('room.pending_confirm'))}</span>`
        : `<span class="contact-pending-tag is-reply">${esc(t('room.pending_reply'))}</span>`)
    : '';
  const hubBolt = renderSidebarSpeedBolt(hubEntry.room);
  const hubHtml = `<section class="sidebar-section summon-hub-anchor-section">
        <div class="summon-hub-card-wrap ${hubEntry.selected ? 'selected' : ''}">
          <button class="contact-row summon-hub-row ${hubEntry.selected ? 'selected' : ''} ${hubEntry.running ? 'is-working' : ''} ${pp ? 'has-pending-action' : ''}" data-action="select-room" data-id="${esc(hubEntry.id)}" data-node-id="${esc(hubEntry.nodeId || '')}" data-home-key="${esc(hubEntry.key)}" ${hubEntry.selected ? 'aria-current="page"' : ''} title="${esc(hubEntry.title)}">
            <span class="contact-avatar-wrap summon-hub-avatar-wrap">${groupAvatar(hubEntry.room, 48, `sidebar:hub:${hubEntry.nodeId || ''}:${hubEntry.id}`)}${hubEntry.running ? '<i class="presence-dot running" aria-hidden="true"></i>' : ''}</span>
            <span class="contact-copy summon-hub-copy"><span class="contact-heading"><strong>${esc(hubEntry.title)}</strong>${hubBolt}${pendingTag}${renderContactTime(hubEntry.room)}</span><span class="contact-preview ${hubEntry.running ? 'is-working' : ''}">${esc(speech.text)}</span></span>
            ${unreadRoomBadge(hubEntry.room)}
          </button>
        </div>
      </section>`;
  const sig = hubHtml.replace(/(data-live-timer[^>]*>)[^<]*/g, '$1');
  return { key: 'sec:hub', kind: 'static', sig, renderHtml: () => hubHtml };
}

function focusSection(focusEntries) {
  const open = ui.focusDropdownOpen !== false;
  const anyRunning = focusEntries.some(e => e.running);
  const canExpandAll = open && focusEntries.length > 2;
  const expandedAll = Boolean(ui.focusListExpandedAll);
  const windowed = canExpandAll && !expandedAll;
  const anyConfirm = focusEntries.some(e => ['confirm', 'permission', 'secret'].includes(e.room?.pending_prompt?.kind));
  const anyReply = !anyConfirm && focusEntries.some(e => Boolean(e.room?.pending_prompt || e.hasWaitingInput));
  const anySelected = focusEntries.some(e => e.selected);
  const selectedId = focusEntries.find(e => e.selected)?.id || null;
  let totalUnread = 0;
  let anyUnread = false;
  let anyUnknownUnread = false;
  for (const entry of focusEntries) {
    const info = roomUnreadInfo(entry.room);
    if (info.hasUnread) {
      anyUnread = true;
      if (info.count > 0) totalUnread += info.count;
      else anyUnknownUnread = true;
    }
  }
  const collapsedSpeed = !open ? renderCollapsedSpeedCount(focusEntries, true) : '';
  const collapsedPending = !open
    ? (anyConfirm ? `<span class="contact-pending-tag is-confirm">${esc(t('room.pending_confirm'))}</span>` : anyReply ? `<span class="contact-pending-tag is-reply">${esc(t('room.pending_reply'))}</span>` : '')
    : '';
  const unreadLabel = totalUnread > 0
    ? (totalUnread > 99 ? '99+' : `${totalUnread}${anyUnknownUnread ? '+' : ''}`)
    : '';
  const collapsedUnread = !open && anyUnread
    ? (unreadLabel
        ? `<span class="unread-count ${anyConfirm ? 'is-confirm' : ''}" aria-label="${esc(t('room.unread_count', { count: unreadLabel }))}">${unreadLabel}</span>`
        : `<i class="unread-dot" aria-label="${esc(t('room.new_messages'))}"></i>`)
    : '';
  const rightHtml = !open
    ? `<div class="focus-section-summary">${collapsedSpeed}${collapsedPending}${collapsedUnread}</div>`
    : canExpandAll
      ? `<button type="button" class="focus-expand-btn ${expandedAll ? 'is-expanded' : ''}" data-action="toggle-focus-expand-all" aria-expanded="${expandedAll}">${esc(expandedAll ? t('common.collapse') : t('common.expand_all'))}</button>`
      : '';
  const headerHtml = `<div class="focus-section-head">
    <button type="button" class="focus-section-toggle ${open ? '' : 'collapsed'}" data-action="toggle-focus-dropdown" aria-expanded="${open}" title="${esc(open ? t('web.sidebar.focus_collapse_title') : t('web.sidebar.focus_expand_title'))}">
      ${anyRunning ? '<i class="focus-section-pulse" aria-hidden="true"></i>' : ''}
      <span>${esc(t('room.focus_talks'))}</span>
      <span class="focus-section-count ${anyRunning ? 'is-live' : ''}">${focusEntries.length}</span>
      ${icon('chevronDown', 13)}
    </button>
    ${rightHtml}
  </div>`;
  const railStatusDot = anyConfirm
    ? '<i class="focus-rail-status is-confirm" aria-hidden="true"></i>'
    : anyReply
      ? '<i class="focus-rail-status is-pending" aria-hidden="true"></i>'
      : anyRunning
        ? '<i class="focus-rail-status is-running" aria-hidden="true"></i>'
        : anyUnread
          ? '<i class="focus-rail-status is-unread" aria-hidden="true"></i>'
          : '';
  const railTitle = t('web.sidebar.focus_rail_title', { count: focusEntries.length });
  const railHtml = `<button type="button" class="focus-rail-trigger ${anySelected ? 'selected' : ''} ${anyConfirm ? 'has-confirm' : ''}" data-action="open-focus-rail-menu" title="${esc(railTitle)}" aria-label="${esc(railTitle)}">
    ${icon('spark', 19)}
    <span class="focus-rail-count">${focusEntries.length > 99 ? '99+' : focusEntries.length}</span>
    ${railStatusDot}
  </button>`;
  const rowItems = open ? focusEntries.map(entry => {
    const html = renderFocusNoteCard(entry);
    const sig = html.replace(/(data-live-timer[^>]*>)[^<]*/g, '$1');
    return { key: `focus:${entry.key}`, sig, renderHtml: () => html };
  }) : [];
  return { key: 'sec:focus', kind: 'focus', open, windowed, selectedId, headerHtml, railHtml, rowItems };
}

function archiveRow(assistantEntries) {
  const shortNames = assistantEntries.slice(0, 3).map(e => e.title).join(', ');
  const previewNames = assistantEntries.length > 3
    ? t('web.sidebar.archive_more_count', { names: shortNames, count: assistantEntries.length })
    : shortNames;
  const hasSelected = assistantEntries.some(e => e.selected);
  const hasRunning = assistantEntries.some(e => !e.archived && e.running);
  const speedBadge = renderCollapsedSpeedCount(assistantEntries);
  const archHtml = `<button type="button" class="contact-row archive-assistant-row ${hasSelected ? 'selected' : ''}" data-action="open-archive-assistant" title="${esc(t('web.sidebar.archive_row_title', { count: assistantEntries.length }))}">
            <span class="contact-avatar-wrap"><span class="archive-assistant-avatar" aria-hidden="true">${icon('archive', 20)}</span>${hasRunning ? '<i class="presence-dot running" aria-hidden="true"></i>' : ''}</span>
            <span class="contact-copy"><span class="contact-heading"><strong>${esc(t('room.assistant'))}</strong><span class="archive-assistant-count">${assistantEntries.length}</span>${speedBadge}</span><span class="contact-preview">${esc(previewNames)}</span></span>
          </button>`;
  return { key: 'row:__archive_assistant__', sig: archHtml, renderHtml: () => archHtml };
}

function buildSidebarSections(entries, creatingActive, claimListActions) {
  const { query, focusEntries, assistantEntries, hubEntry, filteredEntries, pinnedEntries } = entries;
  if (ui.archiveDrawerOpen && assistantEntries.length) {
    const filteredAssistant = query
      ? assistantEntries.filter(entry => entry.title.toLowerCase().includes(query) || entry.preview.toLowerCase().includes(query))
      : assistantEntries;
    const headerHtml = `<div class="archive-assistant-header">
        <button type="button" class="archive-assistant-back" data-action="close-archive-assistant" aria-label="${esc(t('web.chat.back_to_list'))}">${icon('chevronBack', 16)}<span>${esc(t('common.back'))}</span></button>
        <strong>${esc(t('room.assistant'))}</strong>
        <span class="archive-assistant-count">${assistantEntries.length}</span>
      </div>`;
    return [
      folderSection('sec:archive-head', 'sidebar-section archive-assistant-head', headerHtml, [], ''),
      { key: 'sec:archive-search', kind: 'search', creatingActive, placeholder: t('web.sidebar.archive_search_placeholder'), hideCreate: true, hideClose: !query },
      folderSection('sec:archive-panel', 'sidebar-section archive-assistant-panel', '', makeRowItems(filteredAssistant, { showArchivedBadge: true }), `<p class="sidebar-empty">${esc(t('web.sidebar.archive_empty'))}</p>`),
    ];
  }
  const sections = [];
  if (hubEntry) sections.push(hubSection(hubEntry));
  if (!query && focusEntries.length) sections.push(focusSection(focusEntries));
  if (ui.searchOpen) {
    sections.push({ key: 'sec:search', kind: 'search', creatingActive });
  }
  if (query) {
    sections.push(folderSection('sec:query', 'sidebar-section', '', makeRowItems(filteredEntries, { showArchivedBadge: true, showShelfBadge: true }), `<p class="sidebar-empty">${esc(t('web.sidebar.search_empty'))}</p>`));
    return sections;
  }

  if (pinnedEntries.length) {
    const pinnedItems = pinnedEntries.map(entry => {
      const html = renderHomePinnedTile(entry);
      return { key: `pin:${entry.key}`, sig: html, renderHtml: () => html };
    });
    sections.push({ key: 'sec:pinned', kind: 'pinned', items: pinnedItems });
  }
  sections.push(...buildFolderSections(entries, claimListActions));
  return sections;
}

function buildFolderSections(entries, claimListActions) {
  const { defaultEntries, assistantEntries, unpinnedEntries } = entries;
  const sections = [];
  if (defaultEntries.length || assistantEntries.length || !homeOrg.folders.length) {
    const collapsed = isFolderCollapsed(DEFAULT_FOLDER_ID);
    const rows = makeRowItems(defaultEntries);
    if (assistantEntries.length) rows.push(archiveRow(assistantEntries));
    const speedCount = collapsed ? renderCollapsedSpeedCount([...defaultEntries, ...assistantEntries]) : '';
    const headerHtml = `<div class="folder-header-row"><button type="button" class="folder-header ${collapsed ? 'collapsed' : ''}" data-action="toggle-folder" data-id="${DEFAULT_FOLDER_ID}"><span class="folder-header-label"><span>${esc(t('room.groups'))}</span>${icon('chevronDown', 13)}</span><span class="folder-count">${defaultEntries.length + assistantEntries.length}</span>${speedCount}</button>${claimListActions()}</div>`;
    sections.push(folderSection('sec:default', `sidebar-section folder-section ${collapsed ? 'is-collapsed' : ''}`, headerHtml, rows, `<p class="sidebar-empty">${esc(t('web.sidebar.default_empty'))}</p>`));
  }
  for (const folder of homeOrg.folders) {
    const folderKeys = new Set(folder.keys || []);
    const folderEntries = unpinnedEntries.filter(entry => folderKeys.has(entry.key));
    const collapsed = isFolderCollapsed(folder.id);
    const speedCount = collapsed ? renderCollapsedSpeedCount(folderEntries) : '';
    const headerHtml = `<div class="folder-header-row"><button type="button" class="folder-header ${collapsed ? 'collapsed' : ''}" data-action="toggle-folder" data-id="${esc(folder.id)}" data-folder-id="${esc(folder.id)}"><span class="folder-header-label"><span>${esc(folder.name)}</span>${icon('chevronDown', 13)}</span><span class="folder-count">${folderEntries.length}</span>${speedCount}</button>${claimListActions()}</div>`;
    sections.push(folderSection(`sec:folder:${folder.id}`, `sidebar-section folder-section ${collapsed ? 'is-collapsed' : ''}`, headerHtml, makeRowItems(folderEntries), `<p class="sidebar-empty">${esc(t('web.sidebar.folder_empty'))}</p>`));
  }
  return sections;
}

function reconcileSearch(secMap, spec) {
  let rec = secMap.get(spec.key);
  const placeholder = spec.placeholder || t('room.search_placeholder');
  const closeLabel = t('web.sidebar.close_search');
  const newGroupLabel = t('room.new_group');
  if (!rec) {
    const el = parseSingleElement(`<section class="sidebar-section sidebar-search-section">
          <div class="sidebar-search-row">
            <div class="sidebar-search-bar">
              <span class="sidebar-search-icon" aria-hidden="true">${icon('search', 15)}</span>
              <input id="room-search" value="${esc(ui.roomQuery)}" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}">
              <button type="button" class="sidebar-search-close" data-action="toggle-search" title="${esc(closeLabel)}" aria-label="${esc(closeLabel)}" ${spec.hideClose ? 'hidden' : ''}>${icon('close', 14)}</button>
            </div>
            ${spec.hideCreate ? '' : `<button type="button" class="folder-action-btn is-create ${spec.creatingActive ? 'selected' : ''}" data-action="new-room" title="${esc(newGroupLabel)}" aria-label="${esc(newGroupLabel)}" aria-pressed="${spec.creatingActive}">${icon('plus', 17)}</button>`}
          </div>
        </section>`);
    rec = { el };
    secMap.set(spec.key, rec);
  } else {
    const input = $('#room-search', rec.el);
    if (input) {
      if (input !== document.activeElement && input.value !== ui.roomQuery) input.value = ui.roomQuery;
      if (input.placeholder !== placeholder) { input.placeholder = placeholder; input.setAttribute('aria-label', placeholder); }
    }
    const closeBtn = $('.sidebar-search-close', rec.el);
    if (closeBtn) {
      closeBtn.hidden = Boolean(spec.hideClose);
      closeBtn.setAttribute('title', closeLabel);
      closeBtn.setAttribute('aria-label', closeLabel);
    }
    const createBtn = $('.is-create', rec.el);
    if (createBtn) {
      createBtn.classList.toggle('selected', spec.creatingActive);
      createBtn.setAttribute('aria-pressed', String(spec.creatingActive));
      createBtn.setAttribute('title', newGroupLabel);
      createBtn.setAttribute('aria-label', newGroupLabel);
    }
  }
}

function reconcilePinned(secMap, spec) {
  let rec = secMap.get(spec.key);
  if (!rec) {
    const el = document.createElement('section');
    el.className = 'sidebar-section pinned-section';
    const shelf = document.createElement('div');
    shelf.className = 'pinned-shelf';
    el.append(shelf);
    rec = { el, shelf };
    secMap.set(spec.key, rec);
  }
  reconcileKeyedChildren(rec.shelf, spec.items);
}

function reconcileFolder(secMap, spec) {
  let rec = secMap.get(spec.key);
  if (!rec) {
    const el = document.createElement('section');
    el.className = spec.sectionClass;
    const headSlot = document.createElement('div');
    headSlot.style.display = 'contents';
    const list = document.createElement('div');
    list.className = 'bot-contacts';
    el.append(headSlot, list);
    rec = { el, headSlot, list, headSig: '' };
    secMap.set(spec.key, rec);
  }
  if (rec.el.className !== spec.sectionClass) rec.el.className = spec.sectionClass;
  if (rec.headSig !== spec.headerHtml) {
    rec.headSig = spec.headerHtml;
    rec.headSlot.innerHTML = spec.headerHtml;
  }
  const listItems = spec.rowItems.length
    ? spec.rowItems
    : (spec.emptyHtml ? [{ key: '__empty__', sig: spec.emptyHtml, renderHtml: () => spec.emptyHtml }] : []);
  reconcileKeyedChildren(rec.list, listItems);
}

function syncFocusScrollFades(shell, list) {
  if (!shell || !list) return;
  if (!list.classList.contains('is-windowed')) {
    shell.classList.remove('has-top-fade', 'has-bottom-fade');
    return;
  }
  const hasTop = list.scrollTop > 3;
  const hasBottom = (list.scrollTop + list.clientHeight) < (list.scrollHeight - 4);
  shell.classList.toggle('has-top-fade', hasTop);
  shell.classList.toggle('has-bottom-fade', hasBottom);
}

function reconcileFocus(secMap, spec) {
  let rec = secMap.get(spec.key);
  if (!rec) {
    const el = document.createElement('section');
    el.className = 'sidebar-section focus-notes-section';
    const railSlot = document.createElement('div');
    railSlot.style.display = 'contents';
    const headSlot = document.createElement('div');
    headSlot.style.display = 'contents';
    const shell = document.createElement('div');
    shell.className = 'focus-viewport-shell';
    const list = document.createElement('div');
    list.className = 'focus-note-list';
    list.setAttribute('role', 'list');
    list.setAttribute('aria-label', t('room.focus_talks'));
    list.addEventListener('scroll', () => syncFocusScrollFades(shell, list), { passive: true });
    shell.append(list);
    el.append(railSlot, headSlot, shell);
    rec = { el, railSlot, headSlot, shell, list, railSig: '', headSig: '', lastSelectedId: null };
    secMap.set(spec.key, rec);
  }
  rec.list.setAttribute('aria-label', t('room.focus_talks'));
  rec.el.classList.toggle('is-collapsed', !spec.open);
  rec.shell.hidden = !spec.open;
  rec.list.classList.toggle('is-windowed', spec.windowed);
  if (rec.railSig !== spec.railHtml) {
    rec.railSig = spec.railHtml;
    rec.railSlot.innerHTML = spec.railHtml;
  }
  if (rec.headSig !== spec.headerHtml) {
    rec.headSig = spec.headerHtml;
    rec.headSlot.innerHTML = spec.headerHtml;
  }
  const selectionChanged = Boolean(spec.selectedId && spec.selectedId !== rec.lastSelectedId);
  rec.lastSelectedId = spec.selectedId || null;
  if (spec.open) {
    reconcileKeyedChildren(rec.list, spec.rowItems);
    requestAnimationFrame(() => {
      if (selectionChanged && spec.windowed) {
        const activeEl = rec.list.querySelector('.focus-note-wrap.selected');
        activeEl?.scrollIntoView({ block: 'nearest' });
      }
      syncFocusScrollFades(rec.shell, rec.list);
    });
  }
}

function reconcileStatic(secMap, spec) {
  let rec = secMap.get(spec.key);
  if (!rec) {
    const el = parseSingleElement(spec.renderHtml());
    rec = { el, sig: spec.sig };
    secMap.set(spec.key, rec);
    if (el) window.SummonAvatars?.hydrate?.(el);
  } else if (rec.sig !== spec.sig) {
    const nextEl = parseSingleElement(spec.renderHtml());
    if (nextEl) {
      rec.el.replaceWith(nextEl);
      rec.el = nextEl;
      rec.sig = spec.sig;
      window.SummonAvatars?.hydrate?.(nextEl);
    }
  }
}

// Preserve the active search input and unchanged contacts across section reorders.
function reconcileSidebar(scrollHost, sectionItems) {
  if (!scrollHost._secMap) scrollHost._secMap = new Map();
  const secMap = scrollHost._secMap;
  const desiredSecs = new Set();
  for (const spec of sectionItems) {
    desiredSecs.add(spec.key);
    if (spec.kind === 'search') reconcileSearch(secMap, spec);
    else if (spec.kind === 'pinned') reconcilePinned(secMap, spec);
    else if (spec.kind === 'folder') reconcileFolder(secMap, spec);
    else if (spec.kind === 'focus') reconcileFocus(secMap, spec);
    else reconcileStatic(secMap, spec);
  }
  for (const [k, rec] of secMap) {
    if (!desiredSecs.has(k)) { rec.el?.remove(); secMap.delete(k); }
  }
  let secCursor = scrollHost.firstElementChild;
  for (const spec of sectionItems) {
    const rec = secMap.get(spec.key);
    if (!rec?.el) continue;
    if (rec.el === secCursor) secCursor = secCursor.nextElementSibling;
    else scrollHost.insertBefore(rec.el, secCursor);
  }
}

function updateSidebarControls(sidebar, creatingActive) {
  const identity = ownerIdentity();
  const desktopUpdate = ui.desktopUpdate || window.SummonClients?.getDesktopUpdate?.() || null;
  const updateReady = Boolean(window.SummonDesktop && ['downloaded', 'manual'].includes(desktopUpdate?.status));
  const updateDownloading = Boolean(window.SummonDesktop && desktopUpdate?.status === 'downloading');
  const updateLabel = desktopUpdate?.version
    ? t('update.install_version', { version: desktopUpdate.version })
    : t('update.install');
  const updateMenuItem = updateReady
    ? `<button class="apps-menu-update" data-action="install-desktop-update">${icon('install', 17)}<span>${esc(updateLabel)}</span></button><div class="apps-menu-divider"></div>`
    : updateDownloading
      ? `<div class="apps-menu-update-progress">${icon('install', 15)}<span>${esc(t('update.downloading', { percent: Number(desktopUpdate?.percent) || 0 }))}</span></div><div class="apps-menu-divider"></div>`
      : '';
  const settings = ui.menu === 'apps' ? `<div class="context-menu apps-menu">
    ${updateMenuItem}
    ${identity.signedIn
      ? `<div class="apps-menu-account"><strong>${esc(identity.name)}</strong><small>${esc(t('web.sidebar.cloud_account_sub', { username: identity.username || '' }))}</small></div>`
      : `<button class="apps-menu-login" data-action="open-account-login">${icon('link', 17)}<span>${esc(t('account.sign_in_cloud'))}</span></button>`}
    <div class="apps-menu-divider"></div>
    <button data-action="edit-user-profile">${icon('edit', 17)}<span>${esc(t('account.edit_profile'))}</span></button>
    <button data-action="open-panel">${icon('layers', 18)}<span>${esc(t('room.panel'))}</span></button>
    <button data-action="open-settings">${icon('settings', 18)}<span>${esc(t('settings.title'))}</span></button>
    ${identity.signedIn ? `<div class="apps-menu-divider"></div><button data-hub-action="logout">${icon('close', 16)}<span>${esc(t('protect.account.logout.trigger'))}</span></button>` : ''}
  </div>` : '';
  const connected = ui.streamConnected && ui.protocolReady;
  const modelsSidebarHtml = globalThis.SummonModels.sidebar({ esc, icon, invalidate: scheduleRenderTopbar });
  const ownerTitle = updateReady
    ? t('web.sidebar.owner_update_title', { version: desktopUpdate?.version || '' })
    : (identity.signedIn ? identity.name : t('web.sidebar.owner_guest_title'));
  const ownerAria = updateReady
    ? t('web.sidebar.owner_update_a11y')
    : (identity.signedIn ? identity.name : t('web.sidebar.owner_guest_a11y'));
  const controlsHtml = `<div class="rail-quick-actions">
        <button type="button" class="rail-action-btn ${creatingActive ? 'selected' : ''}" data-action="new-room" title="${esc(t('room.new_group'))}" aria-label="${esc(t('room.new_group'))}" aria-pressed="${creatingActive}">${icon('plus', 20)}</button>
        <button type="button" class="rail-action-btn ${ui.view !== 'chat' ? 'selected' : ''}" data-action="open-panel" title="${esc(t('room.panel'))}" aria-label="${esc(t('room.panel'))}">${icon('layers', 18)}</button>
        <button type="button" class="rail-action-btn" data-action="open-settings" title="${esc(t('settings.title'))}" aria-label="${esc(t('settings.title'))}">${icon('settings', 18)}</button>
      </div>
    <div class="sidebar-footer"><div class="menu-anchor sidebar-owner-anchor">
      <button class="sidebar-owner ${identity.signedIn ? '' : 'is-guest'} ${updateReady ? 'has-update' : ''}" data-action="owner-click" title="${esc(ownerTitle)}" aria-label="${esc(ownerAria)}" aria-expanded="${ui.menu === 'apps'}">
      <span class="sidebar-owner-visual"><span class="contact-avatar-wrap"><img class="sidebar-owner-frame" src="/icons/owner-paper-frame.png" width="100" height="100" alt="">
        ${avatar('user', 48)}<i class="presence-dot ${connected ? (identity.signedIn ? 'idle' : 'local') : 'unknown'}" aria-hidden="true"></i>${updateReady ? '<i class="update-ready-dot" aria-hidden="true"></i>' : ''}</span></span>
      <span class="sidebar-owner-name">${esc(identity.sidebarLabel)}</span></button>${settings}</div>
      ${modelsSidebarHtml}</div>`;
  if (sidebar._lastControlsHtml !== controlsHtml) {
    const hadAppsMenu = Boolean($('.apps-menu', sidebar._controls));
    sidebar._lastControlsHtml = controlsHtml;
    sidebar._controls.innerHTML = controlsHtml;
    window.SummonAvatars?.hydrate?.(sidebar._controls);
    if (!hadAppsMenu && ui.menu === 'apps') {
      const m = $('.apps-menu', sidebar._controls);
      if (m) window.SummonMotion?.animateMenuIn?.(m);
    }
  }
}
