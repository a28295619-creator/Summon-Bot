import { avatar, groupAvatar } from './avatars.js';
import { closeComposerMentionPopover, patchChatComposer, setComposerEditorValue } from './composer.js';
import { $, esc, formatDay, icon } from './dom.js';
import { renderRoomPendingPrompts } from './execution-prompts.js';
import { HUB_FILTER_LABELS, collectHubLiveItems, isLegacySupersededHubCard } from './hub-feed.js';
import { desktopHub, isNoticeCard, patchHubDigest } from './hub-digest.js';
import { i18nStamp, refreshLanguageMarkup, t } from './i18n.js';
import { avatarScope, avatarSlotKey, botActivity, botAvatar, currentAccent, face, nameOf, serverUserProfile } from './identity.js';
import { resizeComposer, updateComposerButton } from './input-size.js';
import { renderReference } from './message-parts.js';
import { renderChatMessage } from './messages.js';
import { scheduleVisibilitySnapshot } from './presence.js';
import { parseSingleElement, patchPromptRegion, reconcileKeyedChildren } from './reconcile.js';
import { renderDetailPanel } from './room-details.js';
import { loadOlderMessages } from './room-data.js';
import {
  disposeAllCanvasesExcept, getRoomCanvasCatalog, getRoomCanvasViewState,
  installCanvasSplitResizer, isCanvasChatCollapsed, patchRoomCanvasStage,
  renderRoomCanvasHeaderControls,
} from './room-canvas/sandbox-host.js';
import { captureChatScroll, installChatScrollTracking, restoreChatScroll } from './scroll.js';
import {
  DRAFT_ROOM_ID, NEW_GROUP_SUGGESTIONS, SUMMON_LEAD_ID, botById, composerKey, currentBot, directRoom,
  eggBotMember, isArchivedRoom, isBotPaused, isFocusRoom, isSummonHubRoom, mergedRoomMessages, profileBot, roomBotById,
  roomById, roomPresentation, state, ui,
} from './state.js';
import { buildTimelineCtx, findPromptAnswer, isInternalOnlyMessage, resolveMessageAcks } from './timeline.js';
import {
  collectRoomActivityItems, currentRoomTasks, formatElapsedClock, parseTimestampMs,
  summarizeRoomWork,
} from './work-state.js';

function botAvatarSig(botOrId) {
  const bot = typeof botOrId === 'string' ? botById(botOrId) : botOrId;
  if (!bot) return String(botOrId || '');
  const a = botAvatar(bot);
  const imgTag = a.image ? `${a.image.length}:${a.image.slice(-24)}` : '';
  return `${bot.revision ?? 0}|${isBotPaused(bot)}|${a.shape}|${a.color}|${a.secondary}|${a.ink}|${a.paper}|${imgTag}`;
}

function buildMessageStructuralSig(message, { grouped, isGroup, showReplyQuote, parent, acks, attachedHandoffs, promptAnswer, senderLabel, supersededInfo }) {
  const sender = message.senderId;
  const senderAvatar = sender === 'user'
    ? (serverUserProfile()?.avatar ? `u:${serverUserProfile().avatar.length}` : (serverUserProfile()?.displayName || ''))
    : (grouped ? '' : botAvatarSig(sender));
  const promptPart = message.prompt
    ? `${JSON.stringify(message.prompt)}|${JSON.stringify(promptAnswer || null)}|${ui.promptSubmitting.has(message.id)}|${ui.protocolReady}|${JSON.stringify(Object.entries(ui.promptDrafts.get(message.id) || {}).map(([k, v]) => [k, v.selected]))}`
    : '';
  const attPart = message.attachments?.length
    ? message.attachments.map(a => `${a.id}:${a.name}:${a.size}:${a.revision || ''}:${a.unavailable}:${a.previewUrl || a.url}:${a.ui_pack ? JSON.stringify(a.ui_pack) : ''}`).join('|')
    : '';
  const refPart = message.references?.length ? JSON.stringify(message.references) : '';
  const ackPart = acks.length ? acks.map(a => `${a.botId}:${a.label}`).join(',') : '';
  const handoffPart = attachedHandoffs.length ? attachedHandoffs.map(h => `${h.id}:${h.details?.length || 0}`).join(',') : '';
  const delivPart = message._delivery ? `${JSON.stringify(message._delivery)}:${message._sendError || ''}` : '';
  const cardPart = message.card ? JSON.stringify(message.card) : '';
  const replyPart = showReplyQuote ? `${message.replyTo}:${parent?.senderId || ''}:${(parent?.content || '').slice(0, 80)}` : '';
  const mentionsExpanded = ui.expandedMentionMessages?.has(message.id) ? 1 : 0;
  const metaPart = `${message.presentation || ''}|${message.supersedes || ''}|${message.correctionNote || ''}|${message.compact ? 1 : 0}|${mentionsExpanded}|${supersededInfo ? `${supersededInfo.messageId}:${supersededInfo.note}` : ''}`;
  return `${JSON.stringify(message.ui_hint || null)}|${message.id}|${message.sequence || ''}|${message.clientId || ''}|${sender}|${senderLabel}|${senderAvatar}|${message.createdAt || ''}|${message.updatedAt || ''}|${grouped ? 1 : 0}|${isGroup ? 1 : 0}|${replyPart}|${(message.mentions || []).join(',')}|${message.content || ''}|${message.details || ''}|${attPart}|${refPart}|${ackPart}|${handoffPart}|${delivPart}|${cardPart}|${promptPart}|${metaPart}`;
}

export function mountOrPatchChat(main, activeChatKey, languageOnly = false) {
  if (window.SummonHub?.state?.initialized && !window.SummonHub.onlineNodes().length) {
    disposeAllCanvasesExcept(null);
    const key = 'chat:no-nodes';
    const html = window.SummonHub.renderNoOnlineNodesEmpty();
    if (main.dataset.viewKey !== key || main._usageSig !== html) {
      $('.messages', main)?._summonChatScroll?.stop();
      main.innerHTML = html;
      main._usageSig = html;
      main.dataset.viewKey = key;
    }
    return;
  }
  const room = ui.creatingRoom ? null : roomById(ui.roomId);
  if (!room) {
    disposeAllCanvasesExcept(null);
    mountOrPatchDraftChat(main, languageOnly);
    return;
  }
  const view = chatView(room);
  const { layout, samePersistentRoom, wasReady } = ensureChatLayout(main, view);
  const refs = layout._refs;
  const savedLanguageScroll = languageOnly && samePersistentRoom ? captureChatScroll(refs.messages) : null;
  const activeHubFilter = view.isHub && !desktopHub() ? (ui.hubFilter || 'all') : 'all';
  patchChatHeader(refs, view, activeHubFilter);
  patchExecutionPrompts(refs, view.archived, languageOnly);
  if (!view.archived) patchChatComposer(refs, room, view.members, view.liveWorkItems, view.liveWork, languageOnly);
  patchChatDetails(layout, room);
  if (view.isHub && desktopHub()) patchHubDigest(refs, view);
  try { patchMessageStream(refs, view, { activeHubFilter, samePersistentRoom, wasReady, languageOnly }); } catch (err) { console.error(err); }
  try { patchRoomCanvasStage(refs, room); } catch (err) { console.error(err); }
  if (savedLanguageScroll) {
    restoreChatScroll(refs.messages, savedLanguageScroll);
    refs.messages._languageScrollTop = refs.messages.scrollTop;
    requestAnimationFrame(() => { delete refs.messages._languageScrollTop; });
  }
}

function chatView(room) {
  const viewKey = 'chat:' + room.id;
  const bot = currentBot(), isGroup = !directRoom(room), isHub = isSummonHubRoom(room);
  const members = (room?.members || []).filter(id => id !== 'user').map(botById).filter(Boolean);
  const title = room?.name || t('chat.message_fallback');
  const archived = isArchivedRoom(room);
  const liveWorkItems = archived ? [] : collectRoomActivityItems(room, members);
  const liveWork = archived ? null : summarizeRoomWork(room, liveWorkItems);
  const workingBotIds = new Set(liveWorkItems.map(item => item.botId));
  const timeline = mergedRoomMessages(ui.roomId, ui.messages);
  const timelineCtx = buildTimelineCtx(timeline);
  const isCompanion = isHub || roomPresentation(room) === 'companion';
  const accent = currentAccent();
  const isReady = ui.messagesRoomId === room.id;
  return {
    room, viewKey, bot, isGroup, isHub, members, title, archived, liveWorkItems, liveWork,
    workingBotIds, timeline, timelineCtx, isCompanion, accent, isReady,
  };
}

function chatComposerHtml(room, archived) {
  return archived
      ? `<div class="composer-wrap"><div class="archived-room-bar" role="status">
          <div class="archived-room-bar-copy">${icon('archive', 18)}<span data-archived-copy>${esc(t('web.chat.archived_banner'))}</span></div>
          <button type="button" class="primary-button small-button" data-action="restore-room" data-id="${esc(room.id)}" data-archived-restore>${esc(t('room.restore_continue'))}</button>
        </div></div>`
      : `<div class="composer-wrap">
          <div class="composer-banners"></div>
          <div class="composer-shell-wrap">
            <div class="composer-mention-popover-host"></div>
            <div class="composer-speed-popover-host menu-anchor"></div>
            <div class="composer-glow-fx" aria-hidden="true"><div class="composer-glow-halo"></div><div class="composer-glow-ring"></div></div>
            <div class="composer-shell" data-composer-shell aria-live="polite">
              <div class="composer-top-slot"></div>
              <form id="message-form" class="composer" data-room-id="${esc(room.id)}">
                <div class="composer-plus-anchor menu-anchor">
                  <button class="composer-plus" type="button" data-action="toggle-attach-menu" aria-label="${esc(t('composer.attach'))}" aria-expanded="false">${icon('plus', 22)}</button>
                  <div class="composer-attach-menu-host"></div>
                </div>
                <div id="message-input" class="composer-editor" contenteditable="true" role="textbox" aria-multiline="true" aria-label="${esc(t('composer.input_label'))}" spellcheck="true" data-placeholder=""></div>
                <div class="composer-tools"></div>
                <button type="submit" class="composer-send" aria-label="${esc(t('composer.send'))}"><span class="send-speed-halo" aria-hidden="true"></span><span class="send-speed-ring" aria-hidden="true"></span><span class="send-speed-core" aria-hidden="true"></span><span class="composer-send-icon" aria-hidden="true">${icon('send', 22)}</span></button>
              </form>
            </div>
          </div>
        </div>`;
}

function mountChatLayout(main, { room, viewKey, archived, isReady, isCompanion, isHub, isGroup, accent }) {
  $('.messages', main)?._summonChatScroll?.stop();
  disposeAllCanvasesExcept(room.id);
  const composerHtml = chatComposerHtml(room, archived);
  main.innerHTML = `<div data-persistent-chat="1" data-room-id="${esc(room.id)}" data-archived="${archived}" data-ready="${isReady}" class="chat-layout ${ui.detailOpen ? 'detail-open' : ''} ${isCompanion ? 'is-companion' : ''} ${isHub ? 'is-summon-hub' : ''}" style="--accent:${esc(accent)}">
      <section class="conversation">
        <div class="floating-header"></div>
        ${isHub && desktopHub() ? '<div class="hub-digest-host" hidden></div>' : ''}
        <div class="room-canvas-notice-host"></div>
        <div class="conversation-split">
          <div class="room-canvas-stage" hidden></div>
          <div class="canvas-split-resizer" role="separator" aria-orientation="vertical" aria-label="${esc(t('web.chat.split_resizer_a11y'))}" title="${esc(t('web.chat.split_resizer_title'))}" hidden></div>
          <div class="chat-pane">
            <div class="chat-pane-head" hidden>
              <span class="chat-pane-title">${icon('chat', 14)}<span data-pane-title>${esc(t('web.chat.pane_title'))}</span></span>
              <div class="chat-pane-head-actions">
                <button type="button" class="icon-button chat-pane-design-btn" data-action="canvas-design-start" title="${esc(t('web.chat.pane_design_btn'))}" aria-label="${esc(t('web.chat.pane_design_btn'))}">${icon('edit', 14)}</button>
                <button type="button" class="icon-button chat-pane-collapse-btn" data-action="canvas-chat-collapse" title="${esc(t('web.chat.pane_collapse_title'))}" aria-label="${esc(t('web.chat.pane_collapse_a11y'))}">${icon('chevronRight', 15)}</button>
              </div>
            </div>
            <div class="messages ${isGroup ? 'group-messages' : ''} ${isHub ? 'is-hub-messages' : ''}" role="log" aria-label="${esc(t('chat.messages_label'))}"></div>
            <div class="prompts-host" style="display:contents"></div>
            ${composerHtml}
          </div>
        </div>
        <div class="canvas-chat-fab-host"></div>
      </section>
    </div>`;
  main.dataset.viewKey = viewKey;
  main._usageSig = null;
  const layout = main.firstElementChild;
  layout._i18nSig = i18nStamp();
  layout._refs = {
    layout,
    conversation: $('.conversation', layout),
    split: $('.conversation-split', layout),
    header: $('.floating-header', layout),
    canvasNotice: $('.room-canvas-notice-host', layout),
    canvasStage: $('.room-canvas-stage', layout),
    canvasResizer: $('.canvas-split-resizer', layout),
    chatPane: $('.chat-pane', layout),
    chatPaneHead: $('.chat-pane-head', layout),
    canvasChatFab: $('.canvas-chat-fab-host', layout),
    messages: $('.messages', layout),
    promptsHost: $('.prompts-host', layout),
    banners: $('.composer-banners', layout),
    shellWrap: $('.composer-shell-wrap', layout),
    shell: $('.composer-shell', layout),
    speedPopoverHost: $('.composer-speed-popover-host', layout),
    composerTop: $('.composer-top-slot', layout),
    plusBtn: $('.composer-plus', layout),
    attachMenuHost: $('.composer-attach-menu-host', layout),
    input: $('#message-input', layout),
    tools: $('.composer-tools', layout),
    sendBtn: $('.composer-send', layout),
  };
  installCanvasSplitResizer(layout._refs);
  if (layout._refs.input) {
    closeComposerMentionPopover();
    setComposerEditorValue(layout._refs.input, ui.drafts[composerKey(room.id)] || '', room);
    resizeComposer(layout._refs.input);
  }
  installChatScrollTracking(layout._refs.messages, true);
  layout._refs.messages.addEventListener('scroll', () => {
    const { messages } = layout._refs;
    if (ui.roomId === room.id && messages._languageScrollTop !== messages.scrollTop) scheduleVisibilitySnapshot(room.id);
    delete messages._languageScrollTop;
  }, { passive: true });
  return layout;
}

function syncPersistentChatStaticLabels(layout) {
  const stamp = i18nStamp();
  if (layout._i18nSig === stamp) return;
  layout._i18nSig = stamp;
  const refs = layout._refs;
  if (!refs) return;
  refs.messages?.setAttribute('aria-label', t('chat.messages_label'));
  refs.plusBtn?.setAttribute('aria-label', t('composer.attach'));
  refs.input?.setAttribute('aria-label', t('composer.input_label'));
  refs.sendBtn?.setAttribute('aria-label', t('composer.send'));
  if (refs.canvasResizer) {
    refs.canvasResizer.setAttribute('aria-label', t('web.chat.split_resizer_a11y'));
    refs.canvasResizer.setAttribute('title', t('web.chat.split_resizer_title'));
  }
  if (refs.chatPaneHead) {
    const titleSpan = $('[data-pane-title]', refs.chatPaneHead);
    if (titleSpan) titleSpan.textContent = t('web.chat.pane_title');
    const designBtn = $('.chat-pane-design-btn', refs.chatPaneHead);
    if (designBtn) {
      designBtn.setAttribute('title', t('web.chat.pane_design_btn'));
      designBtn.setAttribute('aria-label', t('web.chat.pane_design_btn'));
    }
    const collapseBtn = $('.chat-pane-collapse-btn', refs.chatPaneHead);
    if (collapseBtn) {
      collapseBtn.setAttribute('title', t('web.chat.pane_collapse_title'));
      collapseBtn.setAttribute('aria-label', t('web.chat.pane_collapse_a11y'));
    }
  }
  const archivedCopy = $('[data-archived-copy]', layout);
  if (archivedCopy) archivedCopy.textContent = t('web.chat.archived_banner');
  const archivedRestore = $('[data-archived-restore]', layout);
  if (archivedRestore) archivedRestore.textContent = t('room.restore_continue');
}

function ensureChatLayout(main, view) {
  const { room, archived, viewKey, isReady, isCompanion, isHub, accent } = view;
  let layout = main.firstElementChild;
  const samePersistentRoom = Boolean(
    layout?.dataset?.persistentChat === '1' &&
    layout.dataset.roomId === room.id &&
    layout.dataset.archived === String(archived) &&
    main.dataset.viewKey === viewKey
  );
  const wasReady = samePersistentRoom && layout.dataset.ready === 'true';

  if (!samePersistentRoom) {
    layout = mountChatLayout(main, view);
  } else {
    layout.dataset.ready = String(isReady);
    layout.classList.toggle('detail-open', Boolean(ui.detailOpen));
    layout.classList.toggle('is-companion', isCompanion);
    layout.classList.toggle('is-summon-hub', isHub);
    if (layout.style.getPropertyValue('--accent') !== accent) layout.style.setProperty('--accent', accent);
    syncPersistentChatStaticLabels(layout);
  }
  return { layout, samePersistentRoom, wasReady };
}

export function renderChatHeaderInnerHtml({
  room, title, archived, members, bot, liveWork, isHub, isGroup, workingBotIds,
  headerGroup = null, activeHubFilter = 'all', guide = '', includeCanvasControls = true, sample = false,
}) {
  const subtitleHtml = archived
    ? `<small>${esc(t('room.archived_partner_count', { count: members.length }))}</small>`
    : liveWork
      ? `<small class="chat-title-live ${liveWork.hasWaitingInput ? 'is-waiting' : liveWork.isQuiet ? 'is-quiet' : ''}">
          <i class="chat-title-live-dot" aria-hidden="true"></i>
          <span>${esc(liveWork.headerText)}</span>
          <span class="chat-title-live-timer" data-live-timer data-started-at="${liveWork.startedAt}">${esc(formatElapsedClock(liveWork.elapsedMs))}</span>
        </small>`
      : (isHub
          ? `<small>${esc(t('room.hub_subtitle'))}</small>`
          : isFocusRoom(room)
            ? `<small>${esc(t('room.focus_subtitle'))}</small>`
            : isGroup
              ? `<small>${esc(t('room.partner_count', { count: members.length }))}</small>`
              : bot ? `<small>${esc(botActivity(bot).text)}</small>` : '');
  const hubFilterMenu = isHub && ui.menu === 'hub-filter'
    ? `<div class="context-menu hub-filter-menu" role="menu" aria-label="${esc(t('web.chat.filter_menu_a11y'))}">
        ${Object.entries(HUB_FILTER_LABELS).map(([k, label]) => `<button type="button" data-action="hub-filter-set" data-filter="${k}" class="${activeHubFilter === k ? 'is-active' : ''}"><span>${esc(label)}</span>${activeHubFilter === k ? icon('check', 15) : ''}</button>`).join('')}
      </div>`
    : '';
  const hubHeaderActions = isHub && desktopHub()
    ? `<button type="button" class="hub-filter-pill" data-action="digest-history" data-no-press-scale title="${esc(t('web.chat.digest_history_title'))}">${icon('layers', 14)}${esc(t('web.chat.digest_history'))}</button>`
    : isHub
      ? `<div class="menu-anchor">
          <button type="button" class="hub-filter-pill ${activeHubFilter !== 'all' ? 'is-filtered' : ''}" data-action="hub-filter-toggle" aria-expanded="${ui.menu === 'hub-filter'}" title="${esc(t('web.chat.filter_button_title'))}">
            <span>${esc(HUB_FILTER_LABELS[activeHubFilter] || t('common.all'))}</span>${icon('chevronDown', 13)}
          </button>${hubFilterMenu}
        </div>`
      : '';
  const canvasControls = includeCanvasControls ? renderRoomCanvasHeaderControls(room) : '';
  return `<div class="header-left"><button class="mobile-back icon-button" data-action="room-back" aria-label="${esc(t('web.chat.back_to_list'))}">${icon('chevronBack',23)}</button>
      <button type="button" class="sidebar-toggle-btn" data-action="toggle-sidebar" title="${esc(t('web.chat.toggle_sidebar'))}" aria-label="${esc(t('web.chat.toggle_sidebar'))}">${icon('panel',18)}</button></div>
    <div class="chat-header-center">
      <button type="button" class="chat-title-pill ${liveWork ? 'is-working' : ''}" data-action="toggle-details" aria-expanded="${!sample && !!ui.detailOpen}" title="${esc(isHub ? t('web.chat.hub_details_title') : t('web.chat.room_details_title'))}">${sample ? groupAvatar({ members: [] }, 30) : bot ? avatar(bot.id,30,avatarSlotKey(room, bot.id, 'slot:title'),workingBotIds.has(bot.id) ? 'work' : 'idle') : headerGroup ?? groupAvatar(room,30,`slot:title-group:${room.id}`)}
        <span class="chat-title-copy"><strong>${esc(title)}</strong>${subtitleHtml}</span></button>
    </div>
    <div class="chat-header-actions">${archived
        ? `<button type="button" class="secondary-button small-button" data-action="restore-room" data-id="${esc(room.id)}">${esc(t('room.restore'))}</button>`
        : `${guide ? `<button type="button" class="hub-filter-pill" data-action="preview-onboarding" data-setup="${guide === 'setup'}">${esc(guide === 'setup' ? t('web.settings.onboarding_setup_title') : t('web.chat.guide_button'))}</button>` : ''}${hubHeaderActions}${canvasControls}`}</div>`;
}

// Keep the live timer running when the header content is unchanged.
function patchChatHeader(refs, { room, title, archived, members, bot, liveWork, isHub, isGroup, workingBotIds }, activeHubFilter) {
  const headerGroup = bot ? null : groupAvatar(room, 30, `slot:title-group:${room.id}`);
  const headerAvatarState = bot
    ? `${bot.id}:${botAvatarSig(bot)}:${workingBotIds.has(bot.id) ? 1 : 0}`
    : headerGroup;
  const canvasCatalog = isHub || archived ? null : getRoomCanvasCatalog(room.id);
  const canvasView = isHub || archived ? null : getRoomCanvasViewState(room.id);
  const canvasSig = canvasCatalog
    ? `${canvasCatalog.files.map(f => f.name).join(',')}|${canvasCatalog.history.length}|${canvasView?.mode || 'chat'}|${canvasView?.file || ''}|${isCanvasChatCollapsed(room.id) ? 1 : 0}|${ui.menu === 'canvas-menu' ? 1 : 0}`
    : '';
  const headerSig = `${i18nStamp()}|${room.id}|${title}|${archived}|${room.room_lifecycle || ''}|${members.length}|${liveWork ? `${liveWork.headerText}|${liveWork.startedAt}|${liveWork.hasWaitingInput}|${liveWork.isQuiet}` : ''}|${isHub ? `${activeHubFilter}|${ui.menu === 'hub-filter'}` : ''}|${!!ui.detailOpen}|${bot ? botActivity(bot).text : ''}|${headerAvatarState}|${canvasSig}`;
  const guide = isHub && window.SummonDesktop && window.SummonOnboarding
    ? (state.onboarding?.hasActiveModel === false ? 'setup' : 'guide') : '';
  if (refs._headerSig !== headerSig || refs._guideAction !== guide) {
    refs._guideAction = guide;
    const hadFilterMenu = Boolean($('.hub-filter-menu', refs.header));
    refs._headerSig = headerSig;
    refs.header.innerHTML = renderChatHeaderInnerHtml({
      room, title, archived, members, bot, liveWork, isHub, isGroup, workingBotIds,
      headerGroup, activeHubFilter, guide, includeCanvasControls: true,
    });
    window.SummonAvatars?.hydrate?.(refs.header);
    if (!hadFilterMenu && isHub && ui.menu === 'hub-filter') {
      const m = $('.hub-filter-menu', refs.header);
      if (m) window.SummonMotion?.animateMenuIn?.(m);
    }
  }
}

function taskHandoffs(room, timeline) {
  const handoffsByTask = new Map();
  for (const task of currentRoomTasks(room)) {
    if (task?.id && Array.isArray(task.handoffs) && task.handoffs.length) {
      handoffsByTask.set(task.id, [...task.handoffs]);
    }
  }
  for (const item of timeline) {
    if (isInternalOnlyMessage(item) && item.taskId) {
      const existing = handoffsByTask.get(item.taskId) || [];
      if (!existing.some(h => h.id === item.id)) {
        existing.push(item);
        handoffsByTask.set(item.taskId, existing);
      }
    }
  }
  return handoffsByTask;
}

function visibleChatTimeline(timeline, isHub, activeHubFilter) {
  const foldedIds = new Set();
  if (isHub) {
    for (const msg of timeline) {
      if (msg?.card?.kind === 'focus_handoff' && Array.isArray(msg.card.folded_message_ids)) {
        for (const id of msg.card.folded_message_ids) foldedIds.add(id);
      }
    }
  }
  const baseVisible = timeline
    .filter(message => !message.promptResponse && !isInternalOnlyMessage(message))
    .filter(message => !(isHub && (isLegacySupersededHubCard(message) || message.foldedIntoRoomId || foldedIds.has(message.id))));
  if (isHub && desktopHub()) return baseVisible.filter(message => !isNoticeCard(message));
  const mergedHubStream = isHub
    ? [...baseVisible, ...collectHubLiveItems()].sort((a, b) => (parseTimestampMs(a.createdAt) || 0) - (parseTimestampMs(b.createdAt) || 0))
    : baseVisible;
  return mergedHubStream.filter(message => {
    if (activeHubFilter === 'all') return true;
    if (activeHubFilter === 'question') return message._hubVirtual === 'question';
    if (activeHubFilter === 'idea') return message._hubVirtual === 'idea';
    return message.card?.kind === activeHubFilter;
  });
}

function chatPreamble(room, isHub) {
  const streamItems = [];
  if (ui.protocolReady && state.modelSettings && !state.modelSettings.activeId) {
    const html = `<div class="message-delivery" role="status" style="margin:8px 16px"><span>${esc(t('web.chat.no_active_model'))}</span>
        <button type="button" class="text-button" data-action="open-settings" data-tab="models">${esc(t('web.chat.configure_model'))}</button></div>`;
    streamItems.push({ key: 'preamble:model', sig: html, renderHtml: () => html });
  }
  if (!isHub && room?.pins?.length) {
    const html = `<div class="room-pins"><strong>${esc(t('room.pinned'))}</strong>${room.pins.map(ref => renderReference(ref)).join('')}</div>`;
    streamItems.push({ key: 'preamble:pins', sig: html, renderHtml: () => html });
  }
  if (ui.historyCursor) {
    const html = `<button class="text-button room-history" data-action="older-messages">${esc(t('web.chat.older_messages_short'))}</button>`;
    streamItems.push({ key: 'preamble:history', sig: html, renderHtml: () => html });
  }
  return streamItems;
}

function chatMessageItem(message, previous, grouped, attachedHandoffs, { timeline, isGroup, workingBotIds, room, timelineCtx }) {
  const itemKey = message._hubVirtual ? `hub:${message._hubKey || message.id}` : `msg:${message.id}`;
  const hasUiPack = Array.isArray(message?.attachments) && message.attachments.some(a => Boolean(a?.ui_pack));
  if (message._hubVirtual || (message.card && !hasUiPack)) {
    const html = renderChatMessage(message, timeline, grouped, isGroup, previous, workingBotIds, room.id, attachedHandoffs, timelineCtx);
    return { key: itemKey, sig: html, animatable: true, renderHtml: () => html };
  }
  const sender = message.senderId, own = sender === 'user';
  const senderLabel = own ? (serverUserProfile()?.displayName || nameOf(sender)) : (message.senderName || nameOf(sender));
  const rawParent = message.replyTo ? timelineCtx.byId.get(message.replyTo) : null;
  const showReplyQuote = Boolean(message.replyTo && message.replyTo !== previous?.id && !rawParent?.promptResponse);
  const parent = showReplyQuote ? rawParent : null;
  const acks = resolveMessageAcks(message, timeline, timelineCtx);
  const promptAnswer = message.prompt ? findPromptAnswer(message, timeline, timelineCtx) : null;
  const supersededInfo = timelineCtx.supersededBy?.get(message.id) || null;
  const sig = buildMessageStructuralSig(message, { grouped, isGroup, showReplyQuote, parent, acks, attachedHandoffs, promptAnswer, senderLabel, supersededInfo });
  const senderBot = roomBotById(room, sender);
  const paused = isBotPaused(senderBot);
  const isSenderWorking = !paused && workingBotIds.has(sender);
  const msgAvatarKey = avatarSlotKey(room, sender, `msg:${message.id}`);
  const liveMsgKey = isSenderWorking || window.SummonAvatars?.has?.(msgAvatarKey) ? msgAvatarKey : '';
  const avatarSig = `${paused}|${isSenderWorking ? 1 : 0}|${liveMsgKey}`;
  return {
    key: itemKey,
    sig,
    language: i18nStamp(),
    avatarSig,
    animatable: true,
    renderHtml: () => renderChatMessage(message, timeline, grouped, isGroup, previous, workingBotIds, room.id, attachedHandoffs, timelineCtx),
    onAvatarSync: !own && !grouped && senderBot ? el => {
      const faceEl = el.querySelector('.message-avatar-button [data-paper-avatar]');
      if (faceEl) {
        window.SummonAvatars?.update?.(faceEl, botAvatar(senderBot), {
          key: liveMsgKey,
          static: !liveMsgKey,
          identity: `bot:${sender}`, scope: avatarScope(room, sender),
          state: paused ? 'sleep' : isSenderWorking ? 'work' : 'idle',
        });
      }
    } : null,
  };
}

function chatStreamItems(view, visibleTimeline, handoffsByTask, activeHubFilter) {
  const lastBotMsgIdByTask = new Map();
  for (const item of visibleTimeline) {
    if (item.taskId && item.senderId !== 'user' && !item._hubVirtual) lastBotMsgIdByTask.set(item.taskId, item.id);
  }
  const streamItems = chatPreamble(view.room, view.isHub);
  if (!visibleTimeline.length) {
    streamItems.push(emptyChatItem(view, activeHubFilter));
    return streamItems;
  }

  let previousDay = '';
  for (let index = 0; index < visibleTimeline.length; index++) {
    const message = visibleTimeline[index];
    const previous = visibleTimeline[index - 1];
    const date = new Date(message.createdAt);
    const elapsed = date.getTime() - new Date(previous?.createdAt).getTime();
    const dayKey = Number.isNaN(date.getTime()) ? ''
      : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const dayLabel = formatDay(date);
    if (dayKey !== previousDay) {
      const dayHtml = `<div class="date-divider">${esc(dayLabel)}</div>`;
      streamItems.push({ key: `day:${dayKey}`, sig: dayHtml, renderHtml: () => dayHtml });
    }
    const grouped = !message.card && !previous?.card && !message._hubVirtual && !previous?._hubVirtual && dayKey === previousDay && previous?.senderId === message.senderId && !previous?.prompt && elapsed >= 0 && elapsed <= 120000;
    previousDay = dayKey;
    const attachedHandoffs = (!message._hubVirtual && message.taskId && lastBotMsgIdByTask.get(message.taskId) === message.id)
      ? (handoffsByTask.get(message.taskId) || [])
      : [];
    streamItems.push(chatMessageItem(message, previous, grouped, attachedHandoffs, view));
  }
  return streamItems;
}

function emptyChatItem({ room, isHub, isReady }, activeHubFilter) {
  const emptyHtml = !isReady
      ? `<div class="conversation-empty">${groupAvatar(room,86)}<p>${esc(t('web.chat.loading_messages'))}</p></div>`
      : activeHubFilter !== 'all'
        ? `<div class="conversation-empty"><p>${esc(t('web.chat.empty_filtered', { filter: HUB_FILTER_LABELS[activeHubFilter] || activeHubFilter }))}</p><button type="button" class="secondary-button small-button" data-action="hub-filter-set" data-filter="all">${esc(t('web.chat.view_all'))}</button></div>`
        : isHub
          ? `<div class="conversation-empty">${groupAvatar(room,86)}<p>${esc(t('composer.placeholder_hub'))}</p></div>`
          : `<div class="conversation-empty">${groupAvatar(room,86)}<p>${esc(t('web.chat.empty_messages'))}</p></div>`;
  return { key: 'empty', sig: emptyHtml, renderHtml: () => emptyHtml };
}

// Preserve keyed DOM nodes for unchanged messages, avatars and images.
function patchMessageStream(refs, view, { activeHubFilter, samePersistentRoom, wasReady, languageOnly }) {
  const { room, timeline, isHub, isGroup, isReady } = view;
  refs.messages.classList.toggle('group-messages', isGroup);
  refs.messages.classList.toggle('is-hub-messages', isHub);
  const handoffsByTask = taskHandoffs(room, timeline);
  const visibleTimeline = visibleChatTimeline(timeline, isHub, activeHubFilter);
  // A whole page of notifications can precede the last actual conversation.
  if (!languageOnly && isHub && desktopHub() && isReady && !visibleTimeline.length && ui.historyCursor
      && refs._digestHistoryCursor !== ui.historyCursor && ui.protocolReady) {
    refs._digestHistoryCursor = ui.historyCursor;
    loadOlderMessages().catch(() => { /* The manual history button remains available. */ });
  }
  const streamItems = chatStreamItems(view, visibleTimeline, handoffsByTask, activeHubFilter);

  // Only capture scroll anchor if older history is being prepended above the current viewport!
  const prevFirstMsg = refs._firstMsgId || '';
  const nextFirstMsg = visibleTimeline[0]?.id || '';
  const prependingOlder = samePersistentRoom && wasReady && prevFirstMsg && nextFirstMsg && prevFirstMsg !== nextFirstMsg && !refs.messages._summonChatScroll?.followBottom;
  const savedPrependScroll = prependingOlder ? captureChatScroll(refs.messages) : null;
  refs._firstMsgId = nextFirstMsg;

  reconcileKeyedChildren(refs.messages, streamItems, {
    animateNew: !languageOnly && samePersistentRoom && wasReady && isReady,
    preserveDetails: true,
    refreshLabels: refreshLanguageMarkup,
  });

  if (savedPrependScroll) {
    restoreChatScroll(refs.messages, savedPrependScroll);
  } else if (!samePersistentRoom || (!wasReady && isReady)) {
    refs.messages.scrollTop = refs.messages.scrollHeight;
    installChatScrollTracking(refs.messages, true);
  } else if (refs.messages._summonChatScroll?.followBottom) {
    refs.messages._summonChatScroll.schedule();
  }
}

function patchExecutionPrompts(refs, archived, languageOnly) {
  const promptsHtml = archived ? '' : renderRoomPendingPrompts();
  if (refs._promptsSig !== promptsHtml) {
    patchPromptRegion(refs.promptsHost, promptsHtml, languageOnly ? refreshLanguageMarkup : null);
    refs._promptsSig = promptsHtml;
  }
}

// The detail panel is animated directly as a child of the chat layout.
function patchChatDetails(layout, room) {
  const existingPanel = layout.querySelector(':scope > .detail-panel:not([aria-hidden="true"])');
  if (ui.detailOpen && room) {
    const detailHtml = renderDetailPanel(room, ui.profileBotId ? profileBot() : null);
    if (!existingPanel) {
      const panelEl = parseSingleElement(detailHtml);
      if (panelEl) {
        panelEl._detailSig = detailHtml;
        layout.append(panelEl);
        window.SummonAvatars?.hydrate?.(panelEl);
        window.SummonMotion?.animatePanelIn?.(panelEl);
      }
    } else if (existingPanel._detailSig !== detailHtml) {
      const prevSection = existingPanel.dataset.section;
      const prevScroll = existingPanel.scrollTop;
      const shelvedOpen = existingPanel.querySelector('.bot-rooms-shelved[open]');
      const nextEl = parseSingleElement(detailHtml);
      if (nextEl) {
        existingPanel.className = nextEl.className;
        existingPanel.dataset.section = nextEl.dataset.section || '';
        existingPanel.innerHTML = nextEl.innerHTML;
        existingPanel._detailSig = detailHtml;
        if (prevSection === existingPanel.dataset.section) {
          if (shelvedOpen) existingPanel.querySelector('.bot-rooms-shelved')?.setAttribute('open', '');
          existingPanel.scrollTop = prevScroll;
        } else existingPanel.scrollTop = 0;
        window.SummonAvatars?.hydrate?.(existingPanel);
      }
    }
  } else if (existingPanel) {
    window.SummonMotion?.animatePanelOut?.(existingPanel);
  }
}

function draftWorkspacePicker() {
  const writableWorkspaces = (state.workspaces || []).filter(item => item.write !== false);
  const selectedIds = Array.isArray(ui.draftWorkspaceIds) ? ui.draftWorkspaceIds : [];
  const selectedList = writableWorkspaces.filter(item => selectedIds.includes(item.id));
  const selectedLabel = selectedList.length === 1
    ? t('web.chat.draft_ws_one', { name: selectedList[0].name })
    : selectedList.length > 1
      ? t('web.chat.draft_ws_many', { name: selectedList[0].name, count: selectedList.length })
      : t('web.chat.draft_ws_optional');
  const wsMenu = ui.menu === 'draft-workspace' && writableWorkspaces.length
    ? `<div class="context-menu draft-workspace-menu" aria-label="${esc(t('web.chat.draft_ws_menu_a11y'))}">
        ${writableWorkspaces.map(ws => {
          const picked = selectedIds.includes(ws.id);
          return `<button type="button" class="draft-ws-option ${picked ? 'selected' : ''}" data-action="select-draft-workspace" data-id="${esc(ws.id)}">
          <span class="draft-ws-copy"><strong>${esc(ws.name)}</strong><small>${esc(ws.path)}</small></span>
          ${picked ? icon('check', 15) : ''}
        </button>`;
        }).join('')}
        ${selectedList.length ? `<button type="button" class="draft-ws-option clear" data-action="select-draft-workspace" data-id="">${icon('close', 14)}<span>${esc(t('web.chat.draft_ws_clear'))}</span></button>` : ''}
      </div>`
    : '';
  const hubOnlineNodes = window.SummonHub?.onlineNodes?.() || [];
  const draftNodePicker = hubOnlineNodes.length > 1
    ? `<label class="draft-ws-pill has-value" style="gap:6px"><span>${esc(t('web.chat.draft_node_label'))}</span><select data-hub-select="active-node" aria-label="${esc(t('web.chat.draft_node_a11y'))}" style="border:0;background:transparent;color:inherit;font:inherit;outline:none">${hubOnlineNodes.map(n => `<option value="${esc(n.id)}" ${n.id === window.SummonHub.state.activeNodeId ? 'selected' : ''}>${esc(n.name)}${n.isLocal ? esc(t('connection.local_suffix')) : ''}</option>`).join('')}</select></label>`
    : '';
  return (writableWorkspaces.length || draftNodePicker)
    ? `<div class="draft-composer-bar">${draftNodePicker}${writableWorkspaces.length ? `<div class="menu-anchor">
        <button type="button" class="draft-ws-pill ${selectedList.length ? 'has-value' : ''}" data-action="toggle-draft-workspace" aria-expanded="${ui.menu === 'draft-workspace'}" ${ui.creatingRoomBusy ? 'disabled' : ''}>
          ${icon('folder', 15)}<span>${esc(selectedLabel)}</span>
        </button>${wsMenu}</div>
        ${selectedList.length ? `<button type="button" class="draft-ws-clear" data-action="clear-draft-workspace" aria-label="${esc(t('web.chat.draft_ws_clear'))}" title="${esc(t('web.chat.draft_ws_clear'))}">${icon('close', 14)}</button>` : ''}` : ''}
      </div>`
    : '';
}

function mountDraftLayout(main, viewKey, accent, egg, eggAppearance) {
  $('.messages', main)?._summonChatScroll?.stop();
  main.innerHTML = `<div data-room-id="${DRAFT_ROOM_ID}" data-ready="true" data-persistent-draft="1" class="chat-layout draft-group-layout" style="--accent:${esc(accent)}">
      <section class="conversation">
        <div class="floating-header"><div class="header-left"><button class="mobile-back icon-button" data-action="room-back" aria-label="${esc(t('web.chat.back_to_list'))}">${icon('chevronBack',23)}</button>
          <button type="button" class="sidebar-toggle-btn" data-action="toggle-sidebar" title="${esc(t('web.chat.toggle_sidebar'))}" aria-label="${esc(t('web.chat.toggle_sidebar'))}">${icon('panel',18)}</button></div>
          <div class="chat-header-actions"></div></div>
        <div class="messages draft-group-stage" role="region" aria-label="${esc(t('web.chat.draft_stage_a11y'))}">
          <div class="draft-model-slot" style="display:contents"></div>
          <div class="draft-group-hero">
            <div class="draft-group-avatar" aria-hidden="true">
              ${face(eggAppearance, 116, { key: 'draft-group:eggbot', identity: egg ? `bot:${egg.id}` : 'draft:eggbot', preview: true, intro: true, followPointer: true, state: ui.creatingRoomBusy ? 'work' : 'idle' })}
            </div>
            <div class="draft-group-bubble"></div>
            <div class="draft-group-suggestions" role="group" aria-label="${esc(t('web.chat.draft_suggestions_a11y'))}"></div>
          </div>
        </div>
        <div class="composer-wrap draft-composer-wrap">
          <div class="draft-ws-slot" style="display:contents"></div>
          <form id="message-form" class="composer" data-room-id="${DRAFT_ROOM_ID}">
            <textarea id="message-input" name="content" rows="1" maxlength="16000" aria-label="${esc(t('web.chat.draft_input_a11y'))}" placeholder="${esc(t('web.chat.draft_input_placeholder'))}"></textarea>
            <button type="submit" class="composer-send" aria-label="${esc(t('web.chat.draft_send_a11y'))}">${icon('send',22)}</button>
          </form>
        </div>
      </section>
    </div>`;
  main.dataset.viewKey = viewKey;
  main._usageSig = null;
  const layout = main.firstElementChild;
  layout._i18nSig = i18nStamp();
  layout._refs = {
    backBtn: $('.mobile-back', layout),
    sidebarBtn: $('.sidebar-toggle-btn', layout),
    stage: $('.draft-group-stage', layout),
    modelSlot: $('.draft-model-slot', layout),
    avatarHost: $('.draft-group-avatar', layout),
    bubble: $('.draft-group-bubble', layout),
    suggestions: $('.draft-group-suggestions', layout),
    wsSlot: $('.draft-ws-slot', layout),
    input: $('#message-input', layout),
    sendBtn: $('.composer-send', layout),
  };
  window.SummonAvatars?.hydrate?.(layout._refs.avatarHost);
  return layout;
}

function mountOrPatchDraftChat(main, languageOnly) {
  const viewKey = 'chat:' + DRAFT_ROOM_ID;
  const egg = eggBotMember();
  const eggAppearance = egg ? botAvatar(egg) : window.SummonAvatars.defaults(SUMMON_LEAD_ID);
  const accent = eggAppearance.color;
  const modelBanner = ui.protocolReady && state.modelSettings && !state.modelSettings.activeId
    ? `<div class="message-delivery" role="status" style="margin:8px 16px"><span>${esc(t('web.chat.no_active_model'))}</span>
        <button type="button" class="text-button" data-action="open-settings" data-tab="models">${esc(t('web.chat.configure_model'))}</button></div>`
    : '';
  const wsPicker = draftWorkspacePicker();
  const draftText = ui.drafts[composerKey(DRAFT_ROOM_ID)] || '';
  const suggestions = NEW_GROUP_SUGGESTIONS.map(item => `
    <button type="button" class="draft-suggestion-card" data-action="draft-suggestion" data-id="${esc(item.id)}" ${!ui.protocolReady || ui.creatingRoomBusy ? 'disabled' : ''}>
      <strong>${esc(item.title)}</strong>
      <small>${esc(item.desc)}</small>
    </button>`).join('');

  let layout = main.firstElementChild;
  if (!layout?.dataset?.persistentDraft || main.dataset.viewKey !== viewKey) {
    layout = mountDraftLayout(main, viewKey, accent, egg, eggAppearance);
  }
  const refs = layout._refs;
  const stamp = i18nStamp();
  if (layout._i18nSig !== stamp) {
    layout._i18nSig = stamp;
    refs.backBtn?.setAttribute('aria-label', t('web.chat.back_to_list'));
    if (refs.sidebarBtn) {
      refs.sidebarBtn.setAttribute('title', t('web.chat.toggle_sidebar'));
      refs.sidebarBtn.setAttribute('aria-label', t('web.chat.toggle_sidebar'));
    }
    refs.stage?.setAttribute('aria-label', t('web.chat.draft_stage_a11y'));
    refs.suggestions?.setAttribute('aria-label', t('web.chat.draft_suggestions_a11y'));
    if (refs.input) {
      refs.input.setAttribute('aria-label', t('web.chat.draft_input_a11y'));
      refs.input.setAttribute('placeholder', t('web.chat.draft_input_placeholder'));
    }
    refs.sendBtn?.setAttribute('aria-label', t('web.chat.draft_send_a11y'));
  }
  if (layout.style.getPropertyValue('--accent') !== accent) layout.style.setProperty('--accent', accent);
  if (refs._modelSig !== modelBanner) { refs._modelSig = modelBanner; refs.modelSlot.innerHTML = modelBanner; }
  const avatarSig = `${JSON.stringify(eggAppearance)}|${ui.creatingRoomBusy ? 'work' : 'idle'}`;
  if (refs._avatarSig !== avatarSig) {
    refs._avatarSig = avatarSig;
    window.SummonAvatars?.update?.(refs.avatarHost, eggAppearance, { state: ui.creatingRoomBusy ? 'work' : 'idle' });
  }
  const bubbleHtml = `<span class="draft-group-sender">${esc(t('web.chat.draft_lead_role', { name: egg?.name || 'Summon' }))}</span>
    <h1>${esc(ui.creatingRoomBusy ? t('web.chat.draft_creating_title') : t('web.chat.draft_idle_title'))}</h1>
    <p>${esc(ui.creatingRoomBusy ? t('web.chat.draft_creating_desc') : t('web.chat.draft_idle_desc'))}</p>`;
  if (refs._bubbleSig !== bubbleHtml) { refs._bubbleSig = bubbleHtml; refs.bubble.innerHTML = bubbleHtml; }
  if (refs._suggSig !== suggestions) { refs._suggSig = suggestions; refs.suggestions.innerHTML = suggestions; }
  if (refs._wsSig !== wsPicker) {
    const hadMenu = Boolean($('.draft-workspace-menu', refs.wsSlot));
    refs._wsSig = wsPicker;
    refs.wsSlot.innerHTML = wsPicker;
    if (!hadMenu && ui.menu === 'draft-workspace') {
      const m = $('.draft-workspace-menu', refs.wsSlot);
      if (m) window.SummonMotion?.animateMenuIn?.(m);
    }
  }
  refs.input.disabled = Boolean(ui.creatingRoomBusy);
  if (!languageOnly && !refs.input._composing && refs.input.value !== draftText) {
    refs.input.value = draftText;
    resizeComposer(refs.input);
  } else {
    updateComposerButton(refs.input);
  }
}
