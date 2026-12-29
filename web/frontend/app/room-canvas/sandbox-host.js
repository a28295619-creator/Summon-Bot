import {
  activeNodeId, isSummonHubRoom, isArchivedRoom, roomById, ui, composerKey, newClientId, roomPath,
} from '../state.js';
import {
  installCanvasSplitResizer, isCanvasChatCollapsed, readSplitChatWidth,
  renderCanvasChatFab, setCanvasChatCollapsed, syncAutoCollapseLeftSidebar,
} from './split-pane.js';
import { disposeRoomCanvas, mountRoomCanvas } from './canvas-mount.js';
import {
  builtinWorkbenchHtml, cacheKeyOf, pendingCanvasSendByRoom, activeMounts, collectThemeSnapshot, viewModeByRoom,
  clearPendingCanvasSend,
} from './canvas-state.js';
import {
  getRoomCanvasCatalog, isRoomCanvasActive, probeRoomCanvas, getRoomCanvasViewState, resolveDefaultCanvasFile,
  historyForFile, readHomePref, writeHomePref, writeSessionView,
} from './catalog.js';
import { esc, icon, $ } from '../dom.js';
import { i18nStamp, onI18nChange, t } from '../i18n.js';
import { roomFilesCache, roomWorkspaceIdOf, fetchWorkspaceRaw } from './canvas-files.js';
import { selectRoom, render, api, toast, closeFloatingMenus } from '../commands.js';
import { setComposerEditorValue } from '../composer.js';
import { resizeComposer } from '../input-size.js';
import { resolveCanvasDesignLeadId } from './canvas-rpc.js';

export { roomWorkspaceIdOf } from './canvas-files.js';
export { getRoomCanvasCatalog, getRoomCanvasViewState, isRoomCanvasActive, probeRoomCanvas } from './catalog.js';
export { resolveCanvasDesignLeadId } from './canvas-rpc.js';
export { disposeRoomCanvas, disposeAllCanvasesExcept, mountRoomCanvas } from './canvas-mount.js';
export { installCanvasSplitResizer, isCanvasChatCollapsed, syncAutoCollapseLeftSidebar } from './split-pane.js';

export function isRoomChatVisible(roomId, nodeId = activeNodeId()) {
  if (!isRoomCanvasActive(roomId, nodeId)) return true;
  if (ui.detailOpen) return false;
  return !isCanvasChatCollapsed(roomId, nodeId);
}

const probeTimers = new Map(); // cacheKey -> timeoutId

function patchCanvasNotice(refs, key, showCanvas, catalog, viewState) {
  if (refs.canvasNotice) {
    const pendingSend = showCanvas ? pendingCanvasSendByRoom.get(key) : null;
    const fileHist = historyForFile(catalog, viewState.file || 'index.html');
    const parts = [];
    if (viewState.crashNotice) {
      parts.push(`<div class="canvas-recovery-banner" role="alert">
        <span>${esc(viewState.crashNotice)}</span>
        <div class="canvas-recovery-actions">
          <button type="button" class="secondary-button small-button" data-action="canvas-retry">${esc(t('common.retry'))}</button>
          ${fileHist.length ? `<button type="button" class="secondary-button small-button" data-action="canvas-rollback">${esc(t('web.canvas.rollback_prev'))}</button>` : ''}
          <button type="button" class="secondary-button small-button" data-action="canvas-design-start">${esc(t('web.canvas.edit_page_short'))}</button>
          <button type="button" class="icon-button" data-action="canvas-dismiss-notice" aria-label="${esc(t('web.canvas.dismiss_notice_a11y'))}">${icon('close', 14)}</button>
        </div>
      </div>`);
    }
    if (showCanvas && viewState.updateAvailable && viewState.updateAvailable.file === viewState.file) {
      parts.push(`<div class="canvas-update-banner" role="status">
        <span>${esc(t('web.canvas.update_available'))}</span>
        <div class="canvas-recovery-actions">
          <button type="button" class="primary-button small-button" data-action="canvas-reload">${esc(t('web.canvas.reload_now'))}</button>
          <button type="button" class="icon-button" data-action="canvas-dismiss-update" aria-label="${esc(t('web.canvas.dismiss_update_a11y'))}">${icon('close', 14)}</button>
        </div>
      </div>`);
    }
    if (pendingSend) {
      const compact = pendingSend.text.replace(/\s+/g, ' ');
      const previewHtml = compact.length > 120
        ? `<details class="canvas-send-confirm-details"><summary>${esc(compact.slice(0, 120))}… (${esc(t('common.expand_all'))})</summary><pre class="canvas-send-confirm-full">${esc(pendingSend.text)}</pre></details>`
        : `<small>${esc(compact)}</small>`;
      parts.push(`<div class="canvas-send-confirm-banner" role="region" aria-label="${esc(t('web.canvas.send_confirm_a11y'))}">
        <div class="canvas-send-confirm-copy">
          <strong>${esc(t('web.canvas.send_confirm_heading', { target: pendingSend.targetName }))}</strong>
          ${previewHtml}
        </div>
        <div class="canvas-recovery-actions">
          <button type="button" class="primary-button small-button" data-action="canvas-confirm-send">${esc(t('web.canvas.send_confirm_btn'))}</button>
          <button type="button" class="secondary-button small-button" data-action="canvas-prefill-send">${esc(t('web.canvas.send_prefill_btn'))}</button>
          <button type="button" class="secondary-button small-button" data-action="canvas-cancel-send">${esc(t('web.canvas.send_cancel_btn'))}</button>
        </div>
      </div>`);
    }
    const noticeHtml = parts.join('');
    const noticeSig = `${i18nStamp()}:${noticeHtml}`;
    if (refs._canvasNoticeSig !== noticeSig) {
      refs._canvasNoticeSig = noticeSig;
      refs.canvasNotice.innerHTML = noticeHtml;
    }
  }
}

export function patchRoomCanvasStage(refs, room) {
  if (!refs?.canvasStage || !refs?.messages || !room) return;
  const nodeId = activeNodeId();
  if (isSummonHubRoom(room) || isArchivedRoom(room)) {
    disposeRoomCanvas(room.id, nodeId);
    syncAutoCollapseLeftSidebar(false);
    refs.layout?.classList.remove('has-canvas-split');
    refs.conversation?.classList.remove('is-canvas-split', 'is-canvas-chat-collapsed');
    refs.canvasStage.hidden = true;
    if (refs.canvasResizer) refs.canvasResizer.hidden = true;
    if (refs.chatPaneHead) refs.chatPaneHead.hidden = true;
    refs.messages.hidden = false;
    if (refs.canvasNotice && refs._canvasNoticeSig !== '') {
      refs._canvasNoticeSig = '';
      refs.canvasNotice.innerHTML = '';
    }
    if (refs.canvasChatFab && refs._canvasChatFabSig !== '') {
      refs._canvasChatFabSig = '';
      refs.canvasChatFab.innerHTML = '';
    }
    return;
  }
  const key = cacheKeyOf(room.id, nodeId);
  const catalog = getRoomCanvasCatalog(room.id, nodeId);
  if (ui.protocolReady && ((!catalog.checkedAt && !catalog.failedAt) || refs._probedCanvasKey !== key) && !catalog.loading) {
    refs._probedCanvasKey = key;
    void probeRoomCanvas(room, { force: false, nodeId });
  }
  const viewState = getRoomCanvasViewState(room.id, nodeId);
  const activeFile = resolveDefaultCanvasFile(catalog, viewState.file);
  if (catalog.files.length && viewState.file !== activeFile) {
    viewState.file = activeFile;
  }
  const showCanvas = viewState.mode === 'canvas';
  const chatCollapsed = showCanvas && isCanvasChatCollapsed(room.id, nodeId);
  const detailCoversChat = showCanvas && Boolean(ui.detailOpen);
  const showRightChatPane = showCanvas && !chatCollapsed && !detailCoversChat;

  syncAutoCollapseLeftSidebar(showRightChatPane);
  refs.layout?.classList.toggle('has-canvas-split', showCanvas);
  refs.conversation?.classList.toggle('is-canvas-split', showCanvas);
  refs.conversation?.classList.toggle('is-canvas-chat-collapsed', showCanvas && (chatCollapsed || detailCoversChat));
  refs.canvasStage.hidden = !showCanvas;
  if (refs.canvasResizer) refs.canvasResizer.hidden = !showRightChatPane;
  if (refs.chatPaneHead) refs.chatPaneHead.hidden = !showRightChatPane;
  refs.messages.hidden = false;
  if (showCanvas && refs.split && !refs.split.style.getPropertyValue('--canvas-chat-width')) {
    refs.split.style.setProperty('--canvas-chat-width', `${readSplitChatWidth()}px`);
  }

  patchCanvasNotice(refs, key, showCanvas, catalog, viewState);

  if (refs.canvasChatFab) {
    const fabHtml = showCanvas && chatCollapsed && !detailCoversChat ? renderCanvasChatFab(room) : '';
    const fabSig = `${i18nStamp()}:${fabHtml}`;
    if (refs._canvasChatFabSig !== fabSig) {
      refs._canvasChatFabSig = fabSig;
      refs.canvasChatFab.innerHTML = fabHtml;
    }
  }

  if (showCanvas) {
    const fresh = Boolean(viewState.fresh);
    delete viewState.fresh;
    void mountRoomCanvas(refs.canvasStage, room, { file: viewState.file || 'index.html', nodeId, fresh });
  }
}

export function notifyRoomCanvasDataChanged(roomId, reason = 'data.changed', nodeId = activeNodeId()) {
  const key = cacheKeyOf(roomId, nodeId);
  const mount = activeMounts.get(key);
  if (mount?.ready && mount.port) {
    try { mount.port.postMessage({ kind: 'event', type: reason, payload: { roomId } }); } catch {}
  }
}

export function notifyRoomCanvasEvent(roomId, type, payload = null) {
  const nodeId = activeNodeId();
  const room = roomById(roomId);
  if (!room || isSummonHubRoom(room) || isArchivedRoom(room)) return;
  const key = cacheKeyOf(roomId, nodeId);
  if (['file', 'message', 'change', 'state'].includes(type)) {
    roomFilesCache.delete(key);
  }
  if (['message', 'execution', 'file', 'room', 'change', 'state'].includes(type)) {
    clearTimeout(probeTimers.get(key));
    const timer = setTimeout(() => {
      probeTimers.delete(key);
      const liveRoom = roomById(roomId);
      if (liveRoom && activeNodeId() === nodeId && !isArchivedRoom(liveRoom) && !getRoomCanvasCatalog(roomId, nodeId).loading) {
        void probeRoomCanvas(liveRoom, { force: true, nodeId });
      }
    }, type === 'file' ? 250 : 700);
    probeTimers.set(key, timer);
  }
}

export function notifyAllCanvasesThemeChanged() {
  for (const mount of activeMounts.values()) {
    if (mount.ready && mount.port) {
      try { mount.port.postMessage({ kind: 'event', type: 'theme.changed', payload: collectThemeSnapshot(mount) }); } catch {}
    }
  }
}

onI18nChange(notifyAllCanvasesThemeChanged);

function notifyCanvasFabInset(roomId, fabVisible, nodeId = activeNodeId()) {
  const mount = activeMounts.get(cacheKeyOf(roomId, nodeId));
  if (!mount?.ready || !mount.port) return;
  const theme = collectThemeSnapshot(mount);
  const payload = {
    ...theme,
    vars: { ...theme.vars, '--summon-canvas-fab-bottom': fabVisible ? '76px' : '0px' },
  };
  try { mount.port.postMessage({ kind: 'event', type: 'theme.changed', payload }); } catch {}
}

export function renderRoomCanvasHeaderControls(room) {
  if (!room || isSummonHubRoom(room) || isArchivedRoom(room)) return '';
  const nodeId = activeNodeId();
  const catalog = getRoomCanvasCatalog(room.id, nodeId);
  const viewState = getRoomCanvasViewState(room.id, nodeId);
  const hasCanvas = catalog.files.length > 0;
  const activeCanvas = viewState.mode === 'canvas';
  const targetFile = resolveDefaultCanvasFile(catalog, viewState.file);
  const fileHist = historyForFile(catalog, targetFile);
  const menuOpen = ui.menu === 'canvas-menu';
  const chatCollapsed = isCanvasChatCollapsed(room.id, nodeId);
  const homePref = readHomePref(room.id, nodeId);
  const isCanvasHome = homePref?.mode === 'canvas' && (homePref.file || 'index.html') === targetFile;

  const menuHtml = menuOpen
    ? `<div class="context-menu canvas-header-menu" role="menu">
        ${catalog.files.length > 1 ? catalog.files.map(f =>
          `<button type="button" role="menuitem" data-action="canvas-switch" data-file="${esc(f.name)}" class="${activeCanvas && viewState.file === f.name ? 'is-active' : ''}">
            <span>${esc(f.name.replace(/\.html?$/i, ''))}</span>${activeCanvas && viewState.file === f.name ? icon('check', 14) : ''}
          </button>`
        ).join('') + '<div class="context-menu-sep"></div>' : ''}
        ${activeCanvas ? `<button type="button" role="menuitem" data-action="canvas-chat-toggle">${icon('panel', 15)}<span>${esc(t(chatCollapsed ? 'web.canvas.menu_expand_chat_pane' : 'web.canvas.menu_collapse_chat_pane'))}</span></button>` : ''}
        <button type="button" role="menuitem" data-action="canvas-design-start">${icon('edit', 15)}<span>${esc(t(hasCanvas ? 'web.canvas.menu_ai_edit_page' : 'web.canvas.menu_ai_custom_canvas'))}</span></button>
        ${!hasCanvas ? `<button type="button" role="menuitem" data-action="canvas-apply-workbench">${icon('layers', 15)}<span>${esc(t('web.canvas.menu_apply_workbench'))}</span></button>` : ''}
        ${hasCanvas ? `<button type="button" role="menuitem" data-action="canvas-set-home">${icon('pin', 15)}<span>${esc(t(isCanvasHome ? 'web.canvas.menu_restore_chat_home' : 'web.canvas.menu_set_canvas_home'))}</span></button>` : ''}
        ${activeCanvas ? `<button type="button" role="menuitem" data-action="canvas-reload">${icon('refresh', 15)}<span>${esc(t('web.canvas.menu_reload_canvas'))}</span></button>` : ''}
        ${fileHist.length ? `<button type="button" role="menuitem" data-action="canvas-rollback">${icon('back', 15)}<span>${esc(t('web.canvas.menu_rollback_count', { count: fileHist.length }))}</span></button>` : ''}
      </div>`
    : '';

  if (hasCanvas || activeCanvas) {
    return `<div class="canvas-mode-group menu-anchor">
      <div class="canvas-mode-switch" role="tablist" aria-label="${esc(t('web.canvas.mode_switch_a11y'))}">
        <button type="button" role="tab" aria-selected="${!activeCanvas}" class="canvas-mode-btn ${!activeCanvas ? 'is-active' : ''}" data-action="canvas-mode-chat">${esc(t('room.groups'))}</button>
        <button type="button" role="tab" aria-selected="${activeCanvas}" class="canvas-mode-btn ${activeCanvas ? 'is-active' : ''}" data-action="canvas-mode-canvas" data-file="${esc(targetFile)}">${esc(t('room.canvas'))}</button>
      </div>
      <button type="button" class="icon-button canvas-more-btn ${menuOpen ? 'is-active' : ''}" data-action="canvas-menu-toggle" aria-expanded="${menuOpen}" title="${esc(t('web.canvas.options_a11y'))}" aria-label="${esc(t('web.canvas.options_a11y'))}">${icon('more', 16)}</button>
      ${menuHtml}
    </div>`;
  }

  return `<div class="canvas-mode-group menu-anchor">
    <button type="button" class="canvas-create-pill ${menuOpen ? 'is-active' : ''}" data-action="canvas-menu-toggle" aria-expanded="${menuOpen}" title="${esc(t('web.canvas.canvas_and_workbench'))}">${icon('layers', 14)}<span>${esc(t('room.canvas'))}</span></button>
    ${menuHtml}
  </div>`;
}

function captureNormalDraft(ck) {
  const fromDesign = ui.canvasDesignModeByRoom?.[ck]?.savedDraft;
  const fromPrefill = ui.canvasPrefillByRoom?.[ck]?.savedDraft;
  if (fromDesign) return fromDesign;
  if (fromPrefill) return fromPrefill;
  return {
    text: ui.drafts[ck] || '',
    targets: [...(ui.draftTargets[ck] || [])],
    references: [...(ui.draftReferences[ck] || [])],
    attachments: [...(ui.draftAttachments[ck] || [])],
    reply: ui.draftReplies[ck] || null,
    task: ui.draftTaskByRoom[ck] || null,
  };
}

function applySavedDraft(ck, saved) {
  if (!saved) return;
  ui.drafts[ck] = saved.text || '';
  ui.draftTargets[ck] = Array.isArray(saved.targets) ? saved.targets : [];
  ui.draftReferences[ck] = Array.isArray(saved.references) ? saved.references : [];
  ui.draftAttachments[ck] = Array.isArray(saved.attachments) ? saved.attachments : [];
  if (saved.reply) ui.draftReplies[ck] = saved.reply;
  else delete ui.draftReplies[ck];
  if (saved.task) ui.draftTaskByRoom[ck] = saved.task;
  else delete ui.draftTaskByRoom[ck];
}

function clearTransientComposer(ck) {
  ui.drafts[ck] = '';
  ui.draftTargets[ck] = [];
  ui.draftReferences[ck] = [];
  ui.draftAttachments[ck] = [];
  delete ui.draftReplies[ck];
  delete ui.draftTaskByRoom[ck];
}

export function restoreCanvasDesignDraft(roomId) {
  const ck = composerKey(roomId);
  const design = ui.canvasDesignModeByRoom?.[ck];
  if (!design) return;
  const saved = design.savedDraft;
  delete ui.canvasDesignModeByRoom[ck];
  applySavedDraft(ck, saved);
}

export function restoreCanvasPrefillDraft(roomId) {
  const ck = composerKey(roomId);
  const prefill = ui.canvasPrefillByRoom?.[ck];
  if (!prefill) return;
  const saved = prefill.savedDraft;
  delete ui.canvasPrefillByRoom[ck];
  applySavedDraft(ck, saved);
}

export async function openRoomChatOnly(roomId, nodeId = activeNodeId()) {
  const key = cacheKeyOf(roomId, nodeId);
  disposeRoomCanvas(roomId, nodeId);
  const next = { mode: 'chat', file: 'index.html' };
  viewModeByRoom.set(key, next);
  writeSessionView(roomId, next, nodeId);
  await selectRoom(roomId, nodeId);
}

export const canvasActions = {
  'canvas-menu-toggle'() {
    ui.menu = ui.menu === 'canvas-menu' ? null : 'canvas-menu';
    render();
  },
  'canvas-mode-chat'() {
    const room = roomById(ui.roomId);
    if (!room) return;
    const key = cacheKeyOf(room.id);
    if (!activeMounts.get(key)?.ready) disposeRoomCanvas(room.id);
    else clearPendingCanvasSend(key, t('web.canvas.err_switched_back_chat'));
    const prev = getRoomCanvasViewState(room.id);
    const next = { ...prev, mode: 'chat' };
    viewModeByRoom.set(key, next);
    writeSessionView(room.id, next);
    ui.menu = null;
    render();
  },
  'canvas-mode-canvas'({ element }) {
    const room = roomById(ui.roomId);
    if (!room || isArchivedRoom(room)) return;
    const catalog = getRoomCanvasCatalog(room.id);
    const prev = getRoomCanvasViewState(room.id);
    const file = resolveDefaultCanvasFile(catalog, element?.dataset?.file || prev.file);
    const key = cacheKeyOf(room.id);
    const next = {
      mode: 'canvas',
      file,
      ...(prev.updateAvailable && prev.updateAvailable.file === file ? { updateAvailable: prev.updateAvailable } : {}),
    };
    viewModeByRoom.set(key, next);
    writeSessionView(room.id, next);
    ui.menu = null;
    render();
  },
  'canvas-switch'({ element }) {
    const room = roomById(ui.roomId);
    if (!room || isArchivedRoom(room)) return;
    const file = element?.dataset?.file || 'index.html';
    const key = cacheKeyOf(room.id);
    disposeRoomCanvas(room.id);
    const next = { mode: 'canvas', file };
    viewModeByRoom.set(key, next);
    writeSessionView(room.id, next);
    ui.menu = null;
    render();
  },
  'canvas-reload'() {
    const room = roomById(ui.roomId);
    if (!room || isArchivedRoom(room)) return;
    const prev = getRoomCanvasViewState(room.id);
    const file = prev.file || 'index.html';
    disposeRoomCanvas(room.id);
    const next = { mode: 'canvas', file, fresh: true };
    viewModeByRoom.set(cacheKeyOf(room.id), next);
    writeSessionView(room.id, next);
    ui.menu = null;
    render();
  },
  'canvas-dismiss-update'() {
    const room = roomById(ui.roomId);
    if (!room) return;
    const prev = getRoomCanvasViewState(room.id);
    delete prev.updateAvailable;
    render();
  },
  async 'canvas-confirm-send'() {
    const room = roomById(ui.roomId);
    if (!room) return;
    const key = cacheKeyOf(room.id);
    const pending = pendingCanvasSendByRoom.get(key);
    if (!pending) return;
    pendingCanvasSendByRoom.delete(key);
    render();
    try {
      const payload = {
        text: pending.text,
        mentions: [pending.targetBotId],
        directed: true,
        compact: pending.compact,
        clientId: newClientId(),
      };
      const res = await api(roomPath(room.id) + '/messages', 'POST', payload, { nodeId: pending.nodeId, clientId: payload.clientId });
      toast(t('web.canvas.toast_sent_to_bot', { target: pending.targetName }));
      pending.resolve({ ok: true, messageId: res?.message?.id || null });
    } catch (err) {
      toast(err?.message || t('web.canvas.err_send_failed'), true);
      pending.reject(err);
    }
  },
  'canvas-chat-collapse'() {
    const room = roomById(ui.roomId);
    if (!room) return;
    setCanvasChatCollapsed(room.id, true);
    ui.menu = null;
    notifyCanvasFabInset(room.id, true);
    render();
  },
  'canvas-chat-expand'() {
    const room = roomById(ui.roomId);
    if (!room) return;
    setCanvasChatCollapsed(room.id, false);
    if (ui.detailOpen) ui.detailOpen = false;
    ui.menu = null;
    notifyCanvasFabInset(room.id, false);
    render();
    requestAnimationFrame(() => {
      const msgEl = $('.messages');
      if (msgEl) msgEl.scrollTop = msgEl.scrollHeight;
      $('#message-input')?.focus();
    });
  },
  'canvas-chat-toggle'() {
    const room = roomById(ui.roomId);
    if (!room) return;
    const next = !isCanvasChatCollapsed(room.id);
    setCanvasChatCollapsed(room.id, next);
    if (!next && ui.detailOpen) ui.detailOpen = false;
    ui.menu = null;
    notifyCanvasFabInset(room.id, next);
    render();
  },
  'canvas-prefill-send'() {
    const room = roomById(ui.roomId);
    if (!room) return;
    const key = cacheKeyOf(room.id);
    const pending = pendingCanvasSendByRoom.get(key);
    if (!pending) return;
    pendingCanvasSendByRoom.delete(key);
    if (isRoomCanvasActive(room.id)) {
      setCanvasChatCollapsed(room.id, false);
      if (ui.detailOpen) ui.detailOpen = false;
    }
    const ck = composerKey(room.id);
    const savedDraft = captureNormalDraft(ck);
    delete ui.canvasDesignModeByRoom[ck];
    clearTransientComposer(ck);
    ui.canvasPrefillByRoom[ck] = {
      targetBotId: pending.targetBotId,
      targetName: pending.targetName,
      directed: true,
      compact: pending.compact,
      savedDraft,
    };
    ui.drafts[ck] = pending.text;
    pending.reject(new Error(t('web.canvas.err_moved_to_composer')));
    render();
    const input = $('#message-input');
    if (input) {
      setComposerEditorValue(input, pending.text, room);
      resizeComposer(input);
      input.focus();
    }
  },
  'canvas-prefill-cancel'() {
    const room = roomById(ui.roomId);
    if (!room) return;
    restoreCanvasPrefillDraft(room.id);
    render();
  },
  'canvas-cancel-send'() {
    const room = roomById(ui.roomId);
    if (!room) return;
    clearPendingCanvasSend(cacheKeyOf(room.id), t('web.canvas.err_user_cancelled_send'));
    render();
  },
  'canvas-retry'() {
    const room = roomById(ui.roomId);
    if (!room || isArchivedRoom(room)) return;
    const prev = getRoomCanvasViewState(room.id);
    disposeRoomCanvas(room.id);
    const next = { mode: 'canvas', file: prev.file || 'index.html', fresh: true };
    viewModeByRoom.set(cacheKeyOf(room.id), next);
    writeSessionView(room.id, next);
    render();
  },
  'canvas-dismiss-notice'() {
    const room = roomById(ui.roomId);
    if (!room) return;
    const prev = getRoomCanvasViewState(room.id);
    viewModeByRoom.set(cacheKeyOf(room.id), { mode: prev.mode, file: prev.file });
    render();
  },
  'canvas-set-home'() {
    const room = roomById(ui.roomId);
    if (!room || isArchivedRoom(room)) return;
    const catalog = getRoomCanvasCatalog(room.id);
    const prev = getRoomCanvasViewState(room.id);
    const targetFile = resolveDefaultCanvasFile(catalog, prev.file);
    const currentHome = readHomePref(room.id);
    const same = currentHome?.mode === 'canvas' && (currentHome.file || 'index.html') === targetFile;
    if (same) {
      writeHomePref(room.id, { mode: 'chat' });
      toast(t('web.canvas.toast_restored_chat_home'));
    } else {
      writeHomePref(room.id, { mode: 'canvas', file: targetFile });
      toast(t('web.canvas.toast_set_canvas_home'));
    }
    ui.menu = null;
    render();
  },
  'canvas-design-start'() {
    const room = roomById(ui.roomId);
    if (!room || isArchivedRoom(room)) return;
    const leadId = resolveCanvasDesignLeadId(room);
    if (!leadId) {
      toast(t('web.canvas.err_no_room_lead_for_edit'), true);
      return;
    }
    const ck = composerKey(room.id);
    const activeCanvas = isRoomCanvasActive(room.id);
    const wasCollapsed = activeCanvas && isCanvasChatCollapsed(room.id);
    const mount = activeMounts.get(cacheKeyOf(room.id));
    const stageRect = activeCanvas ? mount?.stageEl?.getBoundingClientRect?.() : null;
    const viewportHint = activeCanvas && stageRect && stageRect.width > 0 && stageRect.height > 0
      ? `桌面/Web ${Math.round(stageRect.width)}×${Math.round(stageRect.height)} · ${wasCollapsed ? '全屏画布/右下悬浮对话栏' : '左右分屏'} · ${document.documentElement.classList.contains('dark') ? '深色' : '浅色'}`
      : null;
    if (activeCanvas) {
      setCanvasChatCollapsed(room.id, false);
      if (ui.detailOpen) ui.detailOpen = false;
      notifyCanvasFabInset(room.id, false);
    }
    const catalog = getRoomCanvasCatalog(room.id);
    const prev = getRoomCanvasViewState(room.id);
    const targetFile = (activeCanvas && mount?.file) ? mount.file : resolveDefaultCanvasFile(catalog, prev.file);
    if (!ui.canvasDesignModeByRoom[ck]) {
      const savedDraft = captureNormalDraft(ck);
      delete ui.canvasPrefillByRoom[ck];
      clearTransientComposer(ck);
      ui.canvasDesignModeByRoom[ck] = { file: targetFile, leadId, viewportHint, savedDraft };
    } else {
      ui.canvasDesignModeByRoom[ck].file = targetFile;
      ui.canvasDesignModeByRoom[ck].leadId = leadId;
      ui.canvasDesignModeByRoom[ck].viewportHint = viewportHint;
    }
    ui.menu = null;
    render();
    $('#message-input')?.focus();
  },
  'canvas-design-cancel'() {
    const room = roomById(ui.roomId);
    if (!room) return;
    restoreCanvasDesignDraft(room.id);
    render();
  },
  async 'canvas-apply-workbench'() {
    const room = roomById(ui.roomId);
    if (!room || isArchivedRoom(room)) return;
    const roomId = room.id;
    const nodeId = activeNodeId();
    closeFloatingMenus();
    const roomWsId = roomWorkspaceIdOf(room);
    try {
      // As on mobile, create only. A concurrent editor may already have written index.html.
      await api('/api/files', 'POST', {
        space: { kind: 'workspace', id: roomWsId },
        path: 'canvas/index.html',
        revision: null,
        content_or_source: builtinWorkbenchHtml(),
      }, { nodeId, clientId: newClientId() });
      const liveRoom = roomById(roomId) || room;
      await probeRoomCanvas(liveRoom, { force: true, nodeId });
      disposeRoomCanvas(roomId, nodeId);
      const next = { mode: 'canvas', file: 'index.html', fresh: true };
      viewModeByRoom.set(cacheKeyOf(roomId, nodeId), next);
      writeSessionView(roomId, next, nodeId);
      toast(t('web.canvas.toast_applied_workbench'));
      if (ui.roomId === roomId && activeNodeId() === nodeId) render();
    } catch (err) {
      toast(err?.message || t('web.canvas.err_apply_workbench'), true);
    }
  },
  async 'canvas-rollback'() {
    const room = roomById(ui.roomId);
    if (!room || isArchivedRoom(room)) return;
    const roomId = room.id;
    const nodeId = activeNodeId();
    const prev = getRoomCanvasViewState(roomId, nodeId);
    const initialCatalog = getRoomCanvasCatalog(roomId, nodeId);
    const targetFile = resolveDefaultCanvasFile(initialCatalog, prev.file);
    closeFloatingMenus();
    const catalog = await probeRoomCanvas(room, { force: true, nodeId });
    const latestBackup = historyForFile(catalog, targetFile)[0];
    if (!latestBackup) {
      toast(t('web.canvas.err_no_rollback_history', { file: targetFile }), true);
      return;
    }
    try {
      const roomWsId = roomWorkspaceIdOf(room);
      const { bytes } = await fetchWorkspaceRaw(roomWsId, latestBackup.path, nodeId);
      // Server-side prepareWorkspaceWrite automatically archives the overwritten version before replacing.
      await api('/api/files', 'POST', {
        space: { kind: 'workspace', id: roomWsId },
        path: `canvas/${targetFile}`,
        content_or_source: new TextDecoder().decode(bytes),
      }, { nodeId, clientId: newClientId() });
      const liveRoom = roomById(roomId) || room;
      await probeRoomCanvas(liveRoom, { force: true, nodeId });
      disposeRoomCanvas(roomId, nodeId);
      const next = { mode: 'canvas', file: targetFile, fresh: true };
      viewModeByRoom.set(cacheKeyOf(roomId, nodeId), next);
      writeSessionView(roomId, next, nodeId);
      toast(t('web.canvas.toast_rolled_back', { file: targetFile, snapshot: latestBackup.name }));
      if (ui.roomId === roomId && activeNodeId() === nodeId) render();
    } catch (err) {
      toast(err?.message || t('web.canvas.err_rollback_failed'), true);
    }
  },
  async 'open-room-chat-only'({ element }) {
    const roomId = element?.dataset?.room || element?.dataset?.id;
    const nodeId = element?.dataset?.nodeId || activeNodeId();
    closeFloatingMenus();
    if (roomId) await openRoomChatOnly(roomId, nodeId);
  },
};
