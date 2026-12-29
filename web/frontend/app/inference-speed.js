import { api, render, renderTopbar, scheduleRefresh, toast } from './commands.js';
import { esc, icon } from './dom.js';
import { t } from './i18n.js';
import { activeNodeId, isArchivedRoom, roomById, roomPath, state, ui } from './state.js';

let trackedHistoryEpoch = null;
const knownTargetByKey = new Map(); // `${nodeId}:${roomId}:${targetKey}` -> { revision, target }
const pendingToggleByKey = new Map(); // `${nodeId}:${roomId}:${targetKey}` -> { desired, promise }
const panelReqSeqByRoom = new Map(); // `${nodeId}:${roomId}` -> number
const mutationSeqByRoom = new Map(); // `${nodeId}:${roomId}` -> number

function syncEpoch() {
  if (ui.historyEpoch !== trackedHistoryEpoch) {
    knownTargetByKey.clear();
    trackedHistoryEpoch = ui.historyEpoch;
  }
}

function roomScopeKey(roomId, nodeId = activeNodeId()) {
  return `${nodeId || 'local'}:${roomId}`;
}

function targetKeyOf(kind, engineId = '') {
  return kind === 'chat' ? 'chat' : `engine:${engineId}`;
}

function recordKnownTargets(roomId, summary, nodeId = activeNodeId()) {
  if (!roomId || !summary?.targets || typeof summary.targets !== 'object') return;
  syncEpoch();
  const rKey = roomScopeKey(roomId, nodeId);
  const putTarget = (tKey, target) => {
    if (!target || typeof target !== 'object') return;
    const fullKey = `${rKey}:${tKey}`;
    const prev = knownTargetByKey.get(fullKey);
    const rev = Number.isSafeInteger(target.revision) ? target.revision : 0;
    if (!prev || rev >= prev.revision) {
      knownTargetByKey.set(fullKey, { revision: rev, target });
    }
  };
  if (summary.targets.chat) {
    putTarget('chat', summary.targets.chat);
  }
  for (const eng of (summary.targets.engines || [])) {
    if (eng?.engine_id) putTarget(targetKeyOf('engine', eng.engine_id), eng);
  }
}

export function roomSpeedState(room) {
  if (!room?.id) return null;
  const cachedPanel = ui.speedPanelData?.[room.id];
  if (cachedPanel && typeof cachedPanel === 'object') return cachedPanel;
  return room.inference_speed || null;
}

function resolveEffectiveTargets(room, nodeId = activeNodeId(), { includeOptimistic = true } = {}) {
  syncEpoch();
  const speed = roomSpeedState(room);
  if (!room?.id) return { ready: false, chat: null, engines: [] };
  const rKey = roomScopeKey(room.id, nodeId);
  const rawTargets = speed?.targets && typeof speed.targets === 'object' ? speed.targets : null;

  const mergeWithKnown = (tKey, raw) => {
    if (!raw || typeof raw !== 'object') return null;
    const fullKey = `${rKey}:${tKey}`;
    const known = knownTargetByKey.get(fullKey);
    const rawRev = Number.isSafeInteger(raw.revision) ? raw.revision : 0;
    let base = raw;
    if (known && known.revision > rawRev) {
      base = known.target;
    } else {
      knownTargetByKey.set(fullKey, { revision: rawRev, target: raw });
    }
    if (!includeOptimistic) return base;
    const pending = pendingToggleByKey.get(fullKey);
    if (!pending) return { ...base, effectiveEnabled: Boolean(base.enabled) };
    return {
      ...base,
      effectiveEnabled: Boolean(pending.desired),
      optimistic: true,
    };
  };

  if (rawTargets) {
    const chat = mergeWithKnown('chat', rawTargets.chat);
    const engines = (Array.isArray(rawTargets.engines) ? rawTargets.engines : [])
      .filter(e => e?.engine_id)
      .map(e => mergeWithKnown(targetKeyOf('engine', e.engine_id), e))
      .filter(Boolean);
    return { ready: true, chat, engines };
  }

  // Safe read-only fallback while waiting for initial handshake/panel response on older cached state
  const items = Array.isArray(speed?.items) ? speed.items : [];
  const chatItem = items.find(it => it.scope_kind === 'room_chat' && (!it.eligibility || it.eligibility === 'eligible')) || null;
  const chatCaps = speed?.chat_capabilities || null;
  const hasCaps = Boolean(speed && Object.hasOwn(speed, 'chat_capabilities'));
  const fastTier = chatCaps?.tiers?.fast || null;
  const supported = hasCaps ? Boolean(chatCaps && fastTier && fastTier.status !== 'unsupported') : Boolean(chatItem);
  const fallbackChat = mergeWithKnown('chat', {
    scope: 'room_chat',
    revision: chatItem?.revision ?? 0,
    supported,
    enabled: Boolean(chatItem),
    speed: chatItem?.speed || 'standard',
    label: chatItem?.label || 'Fast',
    model_id: chatCaps?.model_id || chatItem?.model_id || null,
    requires_explicit_cost_auth: Boolean(chatCaps?.billing?.requires_explicit_cost_auth),
    reason_ui: fastTier?.reason_ui,
    reason: !supported && hasCaps ? (fastTier?.reason || (!chatCaps ? t('web.speed.no_chat_model') : t('speed.unsupported_model'))) : null,
  });
  return { ready: false, chat: fallbackChat, engines: [] };
}

export function isRoomAccelerated(room) {
  const s = roomSpeedState(room);
  return Boolean(s?.active && (s.count || s.items?.length));
}

export function roomSendSpeedState(room) {
  const { ready, chat } = resolveEffectiveTargets(room);
  if (ready && chat) {
    const active = Boolean(chat.supported && chat.effectiveEnabled);
    const tier = active ? (chat.speed === 'ultrafast' ? 'ultrafast' : 'fast') : null;
    return {
      active,
      paused: !active && Boolean(chat.paused),
      speed: tier,
      label: active ? (chat.label || (tier === 'ultrafast' ? 'Ultra' : 'Fast')) : '',
      hasAdvice: false,
    };
  }
  const speed = roomSpeedState(room);
  if (!speed?.active) return { active: false, paused: false, speed: null, label: '', hasAdvice: false };
  const items = Array.isArray(speed.items) ? speed.items : [];
  const chatItem = items.find(it => it.scope_kind === 'room_chat' && (!it.eligibility || it.eligibility === 'eligible')) || null;
  return {
    active: Boolean(chatItem),
    paused: false,
    speed: chatItem?.speed || null,
    label: chatItem?.label || 'Fast',
    hasAdvice: false,
  };
}

function roomAnyTargetActive(room) {
  const speed = roomSpeedState(room);
  const { ready, chat, engines } = resolveEffectiveTargets(room);
  const chatOn = Boolean(chat?.supported && chat.effectiveEnabled);
  const engineOn = engines.some(e => e.supported !== false && e.effectiveEnabled);
  const taskOn = (Array.isArray(speed?.items) ? speed.items : []).some(
    it => it.scope_kind === 'task_engine' && (!it.eligibility || it.eligibility === 'eligible'),
  );
  if (ready) {
    const isUltra = (chatOn && chat?.speed === 'ultrafast')
      || engines.some(e => e.effectiveEnabled && e.speed === 'ultrafast');
    return { active: chatOn || engineOn || taskOn, isUltra };
  }
  return {
    active: chatOn || Boolean(speed?.active),
    isUltra: (chatOn && chat?.speed === 'ultrafast') || speed?.primary_speed === 'ultrafast',
  };
}

export function syncComposerSendSpeed(button, room) {
  if (!button) return;
  const info = roomSendSpeedState(room);
  const isActive = Boolean(info.active);
  const isUltra = isActive && info.speed === 'ultrafast';
  button.classList.toggle('is-speed-active', isActive);
  button.classList.toggle('is-speed-ultra', isUltra);
  const desiredIcon = isActive ? 'sendFast' : 'send';
  const desiredLabel = isActive ? (info.label || (isUltra ? 'Ultra' : 'Fast')) : '';
  if (button.dataset.speedLabel !== desiredLabel) button.dataset.speedLabel = desiredLabel;
  if (button.dataset.sendIcon !== desiredIcon) {
    button.dataset.sendIcon = desiredIcon;
    const iconSlot = button.querySelector('.composer-send-icon');
    if (iconSlot) iconSlot.innerHTML = icon(desiredIcon, 22);
  }
}

export function renderComposerSpeedButton(room) {
  if (!room?.id || isArchivedRoom(room)) return '';
  const boltState = roomAnyTargetActive(room);
  const open = ui.menu === 'composer-speed' && ui.roomId === room.id;
  const classes = [
    'icon-button',
    'composer-speed-btn',
    'menu-anchor',
    boltState.active ? 'is-active' : '',
    boltState.active && boltState.isUltra ? 'is-ultra' : '',
    open ? 'is-open' : '',
  ].filter(Boolean).join(' ');
  const title = boltState.active ? t('protect.billing.speed.title_active') : t('protect.billing.speed.title');
  return `<button class="${classes}" type="button" data-action="toggle-speed-popover" data-source="composer" data-room-id="${esc(room.id)}" aria-expanded="${open}" aria-haspopup="dialog" title="${esc(title)}" aria-label="${esc(title)}">${icon('bolt', 18)}</button>`;
}

export function renderComposerSpeedPopover(room) {
  if (!room?.id || isArchivedRoom(room)) return '';
  if (ui.menu !== 'composer-speed' || ui.roomId !== room.id) return '';
  return renderSpeedPopover(room);
}

export function countAcceleratedRooms(entries) {
  const seen = new Set();
  for (const entry of entries || []) {
    const room = entry?.room || entry;
    if (!room?.id) continue;
    if (isRoomAccelerated(room)) seen.add(room.id);
  }
  return seen.size;
}

export function renderSidebarSpeedBolt(room) {
  if (!isRoomAccelerated(room)) return '';
  const speed = roomSpeedState(room);
  const label = t('web.speed.badge_enabled');
  const extra = speed?.paused ? t('web.speed.badge_paused_suffix') : speed?.downgraded ? t('web.speed.badge_downgraded_suffix') : '';
  const title = t('web.speed.sidebar_bolt_title', { label, extra });
  return `<span class="speed-sidebar-bolt${speed?.paused ? ' is-paused' : ''}" title="${esc(title)}" aria-label="${esc(title)}">${icon('bolt', 13)}</span>`;
}

export function renderCollapsedSpeedCount(entries, compact = false) {
  const count = countAcceleratedRooms(entries);
  if (!count) return '';
  const fullLabel = t('speed.rooms_count', { count });
  return `<span class="speed-collapsed-badge${compact ? ' is-compact' : ''}" title="${esc(fullLabel)}" aria-label="${esc(fullLabel)}">${icon('bolt', 11)}<span>${esc(compact ? String(count) : t('web.speed.collapsed_count_short', { count }))}</span></span>`;
}

function renderSwitchRow({ roomId, title, subtitle = '', paidTag = false, on = false, disabled = false, targetKind, engineId = '' }) {
  const classes = [
    'speed-switch-row',
    on ? 'is-on' : '',
    disabled ? 'is-disabled' : '',
  ].filter(Boolean).join(' ');
  const engineAttr = engineId ? ` data-engine-id="${esc(engineId)}"` : '';
  return `<button type="button" role="switch" aria-checked="${on}" class="${classes}" data-action="toggle-speed-target" data-room-id="${esc(roomId)}" data-target-kind="${esc(targetKind)}"${engineAttr} ${disabled ? 'disabled' : ''}>
    <span class="speed-switch-copy">
      <span class="speed-switch-title-line">
        <span class="speed-switch-title">${esc(title)}</span>
        ${paidTag ? `<span class="speed-source-tag">${esc(t('protect.billing.speed.paid_badge'))}</span>` : ''}
      </span>
      ${subtitle ? `<span class="speed-switch-sub">${esc(subtitle)}</span>` : ''}
      ${paidTag && !on ? `<span class="speed-switch-sub">${esc(t('protect.billing.speed.cost_notice'))}</span>` : ''}
    </span>
    <span class="speed-switch-track" aria-hidden="true"><span class="speed-switch-thumb"></span></span>
  </button>`;
}

function speedReason(target) {
  const hint = target?.reason_ui;
  switch (hint?.kind) {
    case 'unconfigured': return t('protect.billing.speed.reason_unconfigured');
    case 'unsupported':
    case 'connection_changed':
      if (typeof hint.target !== 'string' || !hint.target) return target.reason;
      return t(hint.kind === 'unsupported' ? 'protect.billing.speed.reason_unsupported'
        : 'protect.billing.speed.reason_connection_changed', { target: hint.target });
    case 'billing_changed': return t('protect.billing.speed.reason_billing_changed');
    case 'paused': return t('protect.billing.speed.reason_paused');
    default: return target?.reason;
  }
}

function speedSubtitle(target, supported, on) {
  if (!supported) return speedReason(target) || t('speed.unsupported_model');
  if (!on && target?.paused) return speedReason(target) || t('web.speed.paused');
  return target?.model_id || '';
}

function renderSpeedPopover(room) {
  const { ready, chat, engines } = resolveEffectiveTargets(room);
  const chatSupported = Boolean(chat?.supported);
  const chatOn = chatSupported && Boolean(chat?.effectiveEnabled);
  const chatSub = !ready && ui.speedPanelLoading
    ? t('web.speed.loading_target')
    : speedSubtitle(chat, chatSupported, chatOn);
  const chatRowHtml = renderSwitchRow({
    roomId: room.id,
    title: t('protect.billing.speed.target_chat'),
    subtitle: chatSub,
    paidTag: Boolean(chatSupported && chat?.requires_explicit_cost_auth),
    on: chatOn,
    disabled: !ready || !chatSupported,
    targetKind: 'chat',
  });

  let enginesSectionHtml = '';
  if (!ready && ui.speedPanelLoading) {
    enginesSectionHtml = renderSwitchRow({
      roomId: room.id,
      title: t('protect.billing.speed.target_engines'),
      subtitle: t('web.speed.loading_target'),
      on: false,
      disabled: true,
      targetKind: 'engine',
    });
  } else if (engines.length > 0) {
    const rows = engines.map(eng => {
      const supported = eng.supported !== false;
      const on = supported && Boolean(eng.effectiveEnabled);
      const sub = speedSubtitle(eng, supported, on);
      return renderSwitchRow({
        roomId: room.id,
        title: eng.name || eng.engine_id,
        subtitle: sub,
        paidTag: Boolean(supported && eng.requires_explicit_cost_auth),
        on,
        disabled: !supported,
        targetKind: 'engine',
        engineId: eng.engine_id,
      });
    }).join('');
    enginesSectionHtml = `<div class="speed-switch-group-label">${esc(t('protect.billing.speed.target_engines'))}</div>${rows}`;
  } else {
    enginesSectionHtml = renderSwitchRow({
      roomId: room.id,
      title: t('protect.billing.speed.target_engines'),
      subtitle: t('speed.no_engines'),
      on: false,
      disabled: true,
      targetKind: 'engine',
    });
  }

  return `<div class="speed-sheet-backdrop" data-action="close-speed-popover" aria-hidden="true"></div>
    <div class="speed-popover is-composer-popover" role="dialog" aria-label="${esc(t('protect.billing.speed.a11y_dialog'))}" data-no-drag>
      <div class="speed-sheet-handle" aria-hidden="true"></div>
      <div class="speed-popover-head">
        <strong>${esc(t('protect.billing.speed.title'))}</strong>
        <button type="button" class="speed-icon-btn" data-action="close-speed-popover" title="${esc(t('protect.billing.speed.close'))}" aria-label="${esc(t('protect.billing.speed.close'))}">${icon('close', 15)}</button>
      </div>
      <div class="speed-switch-list">
        ${chatRowHtml}
        <div class="speed-divider"></div>
        <div class="speed-switch-section">
          ${enginesSectionHtml}
        </div>
      </div>
    </div>`;
}

export function renderSpeedAdviceBubble(message, _roomId) {
  const card = message.card || {};
  const status = card.status || 'open';
  const isActed = status !== 'open';
  const bodyText = card.summary || message.content || '';
  const offLabel = card.speed_tier === 'ultrafast'
    ? t('protect.billing.speed.turn_off_ultra')
    : t('protect.billing.speed.turn_off');
  const isViewResets = card.speed_action_kind === 'view_resets';

  const footerHtml = isActed
    ? `<div class="speed-card-settled">${icon('check', 13)}<span>${esc((status === 'turned_off' ? t('web.speed.settled_turned_off') : status === 'kept_on' ? t('web.speed.settled_kept_on') : t('web.speed.settled_dismissed')))}</span></div>`
    : `<div class="speed-card-actions">
        <button type="button" class="speed-btn-secondary" data-action="hub-card-action" data-id="${esc(message.id)}" data-card-action="speed_keep_on">${esc(t('protect.billing.speed.keep_on'))}</button>
        ${isViewResets
          ? `<button type="button" class="speed-btn-warm" data-action="open-settings" data-tab="models">${esc(t('protect.billing.speed.view_quota'))}</button>`
          : `<button type="button" class="speed-btn-warm" data-action="hub-card-action" data-id="${esc(message.id)}" data-card-action="speed_turn_off">${esc(offLabel)}</button>`}
      </div>`;

  const cardTitle = t('web.speed.advice_title');
  return `<article data-message-id="${esc(message.id)}" data-motion-key="message:${esc(message.clientId || message.id)}" class="chat-message incoming in-group speed-advice-entry">
    <div class="speed-advice-card ${isActed ? 'is-settled' : ''}" role="region" aria-label="${esc(cardTitle)}">
      <div class="speed-advice-card-head">
        <span class="speed-advice-card-title">${icon('bolt', 14)}<span>${esc(cardTitle)}</span></span>
        <span class="speed-advice-card-badge">${esc(t('web.speed.advice_only_you'))}</span>
      </div>
      <div class="speed-advice-card-body">${esc(bodyText)}</div>
      ${footerHtml}
    </div>
  </article>`;
}

export function syncRoomSpeedSummary(roomId, summary, nodeId = activeNodeId()) {
  if (!roomId || !summary) return;
  recordKnownTargets(roomId, summary, nodeId);
  if (nodeId !== activeNodeId()) return;
  if (!ui.speedPanelData) ui.speedPanelData = {};
  ui.speedPanelData[roomId] = summary;
  for (const list of [state.rooms, state.shelvedRooms, state.archivedRooms]) {
    if (!Array.isArray(list)) continue;
    const idx = list.findIndex(r => r?.id === roomId);
    if (idx >= 0) {
      list[idx] = { ...list[idx], inference_speed: summary };
    }
  }
  if (!summary.active && ui.speedPendingSync?.[roomId]) {
    delete ui.speedPendingSync[roomId];
  }
}

export async function loadRoomSpeedPanel(roomId, { refresh = false, silent = false, nodeId = activeNodeId() } = {}) {
  if (!roomId) return null;
  const startGen = ui.nodeGeneration;
  const rKey = roomScopeKey(roomId, nodeId);
  const startMutSeq = mutationSeqByRoom.get(rKey) || 0;
  const reqSeq = (panelReqSeqByRoom.get(rKey) || 0) + 1;
  panelReqSeqByRoom.set(rKey, reqSeq);
  const isCurrentViewRoom = () => startGen === ui.nodeGeneration && nodeId === activeNodeId() && ui.roomId === roomId;

  if (isCurrentViewRoom()) {
    ui.speedPanelLoading = true;
    if (!silent) render();
  }
  try {
    const query = refresh ? '?refresh=1' : '';
    const data = await api(`${roomPath(roomId)}/speed${query}`, 'GET', undefined, { nodeId });
    const superseded = startGen !== ui.nodeGeneration
      || (panelReqSeqByRoom.get(rKey) || 0) !== reqSeq
      || (mutationSeqByRoom.get(rKey) || 0) !== startMutSeq;
    if (!superseded && data && typeof data === 'object') {
      syncRoomSpeedSummary(roomId, data, nodeId);
    }
    return data;
  } catch (error) {
    if (!silent && isCurrentViewRoom()) toast(error?.message || t('web.speed.load_failed'), true);
    return null;
  } finally {
    if (startGen === ui.nodeGeneration && (panelReqSeqByRoom.get(rKey) || 0) === reqSeq) {
      ui.speedPanelLoading = false;
      if (nodeId === activeNodeId()) {
        render();
        renderTopbar();
      }
    }
  }
}

export async function awaitPendingRoomSpeed(roomId, nodeId = activeNodeId()) {
  if (!roomId || !pendingToggleByKey.size) return;
  const prefix = `${roomScopeKey(roomId, nodeId)}:`;
  const inflight = [];
  for (const [key, entry] of pendingToggleByKey.entries()) {
    if (key.startsWith(prefix) && entry?.promise) inflight.push(entry.promise);
  }
  if (!inflight.length) return;
  let timer = 0;
  try {
    await Promise.race([
      Promise.allSettled(inflight),
      new Promise(resolve => { timer = setTimeout(resolve, 4000); }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function toggleSpeedTarget(roomId, targetKind, engineId = '') {
  const nodeId = activeNodeId();
  const startGen = ui.nodeGeneration;
  const room = roomById(roomId);
  if (!room || isArchivedRoom(room)) return;
  const currentTargets = resolveEffectiveTargets(room, nodeId, { includeOptimistic: true });
  if (!currentTargets.ready) return;
  const target = targetKind === 'chat'
    ? currentTargets.chat
    : currentTargets.engines.find(e => e.engine_id === engineId);
  if (!target || target.supported === false) return;

  const nextDesired = !Boolean(target.effectiveEnabled);
  const clickSeen = {
    connectionId: targetKind === 'chat' ? (target.connection_id || null) : null,
    modelId: target.model_id || null,
    billingMode: target.billing_mode || null,
    costAuthorized: Boolean(target.requires_explicit_cost_auth),
  };
  const rKey = roomScopeKey(roomId, nodeId);
  const tKey = targetKeyOf(targetKind, engineId);
  const fullKey = `${rKey}:${tKey}`;
  mutationSeqByRoom.set(rKey, (mutationSeqByRoom.get(rKey) || 0) + 1);

  const existing = pendingToggleByKey.get(fullKey);
  if (existing) {
    existing.desired = nextDesired;
    existing.seq += 1;
    existing.seen = clickSeen;
    render();
    return existing.promise;
  }

  const entry = { desired: nextDesired, seq: 1, seen: clickSeen, promise: null };
  pendingToggleByKey.set(fullKey, entry);
  render();

  entry.promise = (async () => {
    try {
      while (pendingToggleByKey.get(fullKey) === entry) {
        if (startGen !== ui.nodeGeneration || nodeId !== activeNodeId()) break;
        const sentSeq = entry.seq;
        const desired = entry.desired;
        const seen = entry.seen;
        const latestRoom = roomById(roomId);
        if (!latestRoom || isArchivedRoom(latestRoom)) break;
        const serverTargets = resolveEffectiveTargets(latestRoom, nodeId, { includeOptimistic: false });
        const serverTarget = targetKind === 'chat'
          ? serverTargets.chat
          : serverTargets.engines.find(e => e.engine_id === engineId);
        if (!serverTarget || serverTarget.supported === false) {
          break;
        }
        if (Boolean(serverTarget.enabled) === desired) {
          break;
        }
        if (desired) {
          const connChanged = targetKind === 'chat' && (seen.connectionId || null) !== (serverTarget.connection_id || null);
          const modelChanged = (seen.modelId || null) !== (serverTarget.model_id || null);
          const billingChanged = (seen.billingMode || null) !== (serverTarget.billing_mode || null)
            || (Boolean(serverTarget.requires_explicit_cost_auth) !== seen.costAuthorized);
          if (connChanged || modelChanged || billingChanged) {
            throw Object.assign(
              new Error(t('protect.billing.speed.target_changed')),
              { code: 'target_changed' },
            );
          }
        }
        const expectedRev = Number.isSafeInteger(serverTarget.revision) ? serverTarget.revision : undefined;
        const authGuards = desired
          ? {
              ...(seen.modelId ? { expected_model_id: seen.modelId } : {}),
              ...(seen.billingMode ? { expected_billing_mode: seen.billingMode } : {}),
              cost_authorized: seen.costAuthorized,
            }
          : {};
        const payload = targetKind === 'chat'
          ? {
              scope: 'room_chat',
              speed: desired ? 'fast' : 'standard',
              ...(expectedRev !== undefined ? { expected_revision: expectedRev } : {}),
              ...(desired && seen.connectionId ? { expected_connection_id: seen.connectionId } : {}),
              ...authGuards,
            }
          : {
              scope: 'room_engine',
              engine_id: engineId,
              speed: desired ? 'fast' : 'standard',
              ...(expectedRev !== undefined ? { expected_revision: expectedRev } : {}),
              ...authGuards,
            };
        mutationSeqByRoom.set(rKey, (mutationSeqByRoom.get(rKey) || 0) + 1);
        const res = await api(`${roomPath(roomId)}/speed/set`, 'POST', payload, { nodeId });
        if (res?.room_speed) {
          syncRoomSpeedSummary(roomId, res.room_speed, nodeId);
        }
        if (res?.ok === false) {
          throw Object.assign(new Error(speedReason(res) || t('web.speed.update_rejected')), { code: res.code });
        }
        if (entry.seq === sentSeq) {
          break;
        }
      }
    } catch (error) {
      if (pendingToggleByKey.get(fullKey) === entry) {
        pendingToggleByKey.delete(fullKey);
      }
      if (startGen === ui.nodeGeneration && nodeId === activeNodeId()) {
        toast(error?.message || t('web.speed.save_failed'), true);
        render();
        renderTopbar();
        void loadRoomSpeedPanel(roomId, { silent: true, nodeId });
      }
      return;
    }
    if (pendingToggleByKey.get(fullKey) === entry) {
      pendingToggleByKey.delete(fullKey);
    }
    if (startGen === ui.nodeGeneration && nodeId === activeNodeId()) {
      render();
      renderTopbar();
      scheduleRefresh(200);
    }
  })();

  return entry.promise;
}

export const speedActions = {
  async 'toggle-speed-popover'({ element }) {
    const roomId = element?.dataset?.roomId || ui.roomId;
    if (!roomId) return;
    if (ui.menu === 'composer-speed' && ui.roomId === roomId) {
      ui.menu = null;
      return render();
    }
    ui.menu = 'composer-speed';
    render();
    void loadRoomSpeedPanel(roomId, { silent: true });
  },
  async 'open-speed-popover'({ element }) {
    const roomId = element?.dataset?.roomId || ui.roomId;
    if (!roomId) return;
    ui.menu = 'composer-speed';
    render();
    void loadRoomSpeedPanel(roomId, { silent: true });
  },
  'close-speed-popover'() {
    if (ui.menu === 'speed' || ui.menu === 'composer-speed') ui.menu = null;
    return render();
  },
  async 'toggle-speed-target'({ element }) {
    const roomId = element?.dataset?.roomId || ui.roomId;
    const targetKind = element?.dataset?.targetKind;
    const engineId = element?.dataset?.engineId || '';
    if (!roomId || !targetKind) return;
    await toggleSpeedTarget(roomId, targetKind, engineId);
  },
};
