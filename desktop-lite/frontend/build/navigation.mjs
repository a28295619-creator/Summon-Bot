import { replaceExactOnce, replaceSection } from './transform.mjs';

const consumePendingCrossNodeJumpAndGuardIntervalLite = [
  '  await restoreCachedState();',
  '  const pendingJump = window.SummonLiteScope?.consumePendingRoomJump?.(',
  '    window.SummonHub?.state?.user?.id,',
  '    window.SummonHub?.state?.activeNodeId,',
  '  );',
  '  if (pendingJump?.roomId) {',
  '    ui.creatingRoom = false;',
  '    ui.roomId = pendingJump.roomId;',
  "    ui.view = 'chat';",
  '    ui.mobileRoom = true;',
  '  }',
  '  await refresh();',
  '  if (pendingJump?.roomId && roomById(pendingJump.roomId)) {',
  '    await selectRoom(pendingJump.roomId, null, { highlightMessageId: pendingJump.highlightMessageId });',
  '  }',
  '  if (isPresenceWindowFocused()) handleWindowPresenceChange(true);',
  '}',
  '',
  'void startApp();',
  'setInterval(() => { if (!ui.streamConnected && navigator.onLine && !document.hidden && window.SummonHub?.activeNodeOnline?.()) syncActiveView(); }, 3000);',
].join('\n');

// App lifecycle hooks: session flush exposure, offline node waiting & recovery, pending room jump after reload.
export function wireLifecycle(code, label) {
  let out = code;
  out = replaceExactOnce(
    out,
    label,
    'expose-flush-session',
    'window.SummonOpenSettings = openSettingsModal;',
    `import { clientSessionSnapshot } from './app/session.js';
import { commitSession } from './lite-session.js';
window.SummonOpenSettings = openSettingsModal;
window.SummonLiteFlushSession = persistClientSession;
window.SummonLiteCommitSession = () => commitSession(clientSessionSnapshot, persistClientSession);`,
  );
  out = replaceExactOnce(
    out,
    label,
    'hub-callbacks-offline-and-update',
    [
      '  onNodesUpdated: () => {',
      '    ui.lastSidebarHtml = null;',
      '    closeFloatingMenus();',
      '    renderTopbar();',
      '    refreshOpenSettingsBody();',
      '    if (!window.SummonHub.onlineNodes().length) render();',
      '  },',
    ].join('\n'),
    [
      '  onNodesUpdated: () => {',
      '    ui.lastSidebarHtml = null;',
      '    closeFloatingMenus();',
      '    renderTopbar();',
      '    refreshOpenSettingsBody();',
      '    render();',
      '  },',
      '  onActiveNodeAvailability: online => {',
      '    if (!online) {',
      "      setProtocol(false, () => window.SummonHub.offlineNotice?.() || t('web.lite.offline'));",
      '      void persistClientSession();',
      '    } else {',
      '      void refresh(true);',
      '    }',
      '  },',
    ].join('\n'),
  );
  out = replaceExactOnce(
    out,
    label,
    'consume-pending-cross-node-jump-and-guard-interval',
    [
      '  await restoreCachedState();',
      '  await refresh();',
      '  if (isPresenceWindowFocused()) handleWindowPresenceChange(true);',
      "  if (new URLSearchParams(location.search).get('onboarding') === 'preview') {",
      '    window.SummonOnboarding?.startPreview?.();',
      '  }',
      '}',
      '',
      'void startApp();',
      'setInterval(() => { if (!ui.streamConnected && navigator.onLine && !document.hidden) syncActiveView(); }, 3000);',
    ].join('\n'),
    consumePendingCrossNodeJumpAndGuardIntervalLite,
  );
  return out;
}

function pinDraftComputer(code, label) {
  let out = code;
  out = replaceExactOnce(
    out,
    label,
    'import-activeNodeId-in-navigation',
    'import { DRAFT_ROOM_ID, botById, composerKey, isFocusRoom, roomById, state, ui } from \'./state.js\';',
    'import { DRAFT_ROOM_ID, activeNodeId, botById, composerKey, isFocusRoom, roomById, state, ui } from \'./state.js\';',
  );
  out = replaceExactOnce(
    out,
    label,
    'pin-draft-group-node',
    [
      '  const generation = ui.nodeGeneration;',
      '  const attachedWorkspaces = Array.isArray(ui.draftWorkspaceIds) ? ui.draftWorkspaceIds.filter(Boolean) : [];',
      '  try {',
      "    const room = await api('/api/rooms', 'POST', {",
      '      members: [],',
      "      mode: 'group',",
      '      auto_title: true,',
      '      skip_welcome: true,',
      '      ...(attachedWorkspaces.length ? { attached_workspaces: attachedWorkspaces } : {}),',
      '    });',
    ].join('\n'),
    [
      '  const generation = ui.nodeGeneration, pinnedNodeId = activeNodeId();',
      '  const attachedWorkspaces = Array.isArray(ui.draftWorkspaceIds) ? ui.draftWorkspaceIds.filter(Boolean) : [];',
      '  try {',
      "    const room = await api('/api/rooms', 'POST', {",
      '      members: [],',
      "      mode: 'group',",
      '      auto_title: true,',
      '      skip_welcome: true,',
      '      ...(attachedWorkspaces.length ? { attached_workspaces: attachedWorkspaces } : {}),',
      '    }, { nodeId: pinnedNodeId });',
    ].join('\n'),
  );
  out = replaceExactOnce(
    out,
    label,
    'pin-draft-group-queue-node',
    '    const entry = queueLocalMessage(room.id, { text, mentions, references: [], attachments: [] }, []);',
    '    const entry = queueLocalMessage(room.id, { text, mentions, references: [], attachments: [] }, [], pinnedNodeId);',
  );
  return out;
}

// Full-page reload on cross-node selectRoom & keep room-scoped hubCrossReply intact on same-node room switch.
export function switchComputer(code, label) {
  let out = pinDraftComputer(code, label);
  out = replaceExactOnce(
    out,
    label,
    'cross-node-reload-and-preserve-cross-reply',
    [
      '  if (nodeId && hub && nodeId !== hub.state.activeNodeId) {',
      '    const switched = await hub.switchNode(nodeId, { refresh: false });',
      '    if (!switched || nodeId !== hub.state.activeNodeId) return;',
      '    resetNodeView(nodeId);',
      "    ui.navigationSeq++; ui.creatingRoom = false; ui.roomId = id; ui.view = 'chat'; ui.mobileRoom = true;",
      '  if (isFocusRoom(roomById(id))) ui.focusDropdownOpen = true;',
      '    ui.menu = null; ui.hubCrossReply = null; ui.draftIdeaTweak = null; ui.detailOpen = false; ui.profileBotId = null;',
      "    ui.roomSuspendedRuns = []; ui.roomActivities = []; ui.roomTasks = []; ui.roomWorkState = null; ui.workMenuOpen = false; ui.roomDrawerMode = 'plan'; ui.openRoomExecution = null; ui.activityTickerIndex = 0;",
      "    location.hash = 'chat';",
      '    render();',
      '    await refresh(true);',
      '    recordRoomOpenedPresence(id);',
      '    focusHighlightedMessage();',
      '    return;',
      '  }',
      "  ui.navigationSeq++; ui.creatingRoom = false; ui.roomId = id; ui.view = 'chat'; ui.mobileRoom = true;",
      '  if (isFocusRoom(roomById(id))) ui.focusDropdownOpen = true;',
      '  ui.menu = null; ui.hubCrossReply = null; ui.draftIdeaTweak = null; ui.detailOpen = false; ui.profileBotId = null;',
    ].join('\n'),
    [
      '  if (nodeId && hub && nodeId !== hub.state.activeNodeId) {',
      '    await hub.switchNodeAndSelectRoom(nodeId, id, { highlightMessageId });',
      '    return;',
      '  }',
      "  ui.navigationSeq++; ui.creatingRoom = false; ui.roomId = id; ui.view = 'chat'; ui.mobileRoom = true;",
      '  if (isFocusRoom(roomById(id))) ui.focusDropdownOpen = true;',
      '  ui.menu = null; ui.draftIdeaTweak = null; ui.detailOpen = false; ui.profileBotId = null;',
    ].join('\n'),
  );
  return out;
}

// Active-node offline handshake guard (never call /api/bootstrap on an offline pinned work PC).
export function guardSync(code, label) {
  return replaceExactOnce(
    code,
    label,
    'active-node-online-handshake-check',
    [
      '    if (!hub.onlineNodes().length || !hub.state.activeNodeId) {',
      '      ui.protocolReady = false;',
      "      ui.protocolNotice = '';",
      '      ui.streamConnected = hub.state.sseConnected;',
      '      return false;',
      '    }',
    ].join('\n'),
    [
      '    if (!hub.state.activeNodeId || !hub.activeNodeOnline?.()) {',
      '      ui.protocolReady = false;',
      "      ui.protocolNotice = '';",
      '      ui.streamConnected = hub.state.sseConnected;',
      "      showConnection(() => hub.offlineNotice?.() || '', { skipRender: true });",
      '      return false;',
      '    }',
    ].join('\n'),
  );
}

// Unauthorized / session_changed handling & Lite protocol copy in app/client.js.
export function scopeRequests(code, label) {
  let out = code;
  out = replaceSection(out, label, 'unauthorized-and-session-changed-reload',
    '      if (response.status === 401 && currentNode()) {', '      if (sync) { deadline(',
    `      if (response.status === 401 && currentNode()) {
        void window.SummonHub?.handleUnauthorized?.();
        throw new Error(t('web.client.relogin_account'));
      }
`);
  out = replaceExactOnce(
    out,
    label,
    'handle-409-session-changed',
    '      const code = data.code ?? data.error?.code;',
    [
      '      const code = data.code ?? data.error?.code;',
      "      if (response.status === 409 && code === 'session_changed') {",
      '        void window.SummonHub?.handleUnauthorized?.();',
      "        throw Object.assign(new Error(t('web.lite.session_changed')), { code, status: 409 });",
      '      }',
    ].join('\n'),
  );
  out = replaceExactOnce(
    out,
    label,
    'hide-protocol-download-button',
    "  $('[data-protocol-download]', banner).hidden = !ui.protocolNotice || navigator.onLine === false;",
    "  const dlEl = $('[data-protocol-download]', banner); if (dlEl) dlEl.hidden = true;",
  );
  out = replaceExactOnce(
    out,
    label,
    'lite-protocol-mismatch-copy',
    "  if (expected > protocolVersion) return t('web.client.protocol_page_outdated');",
    "  if (expected > protocolVersion) return t('web.lite.protocol');",
  );
  return out;
}

// Keep cached rooms & drafts mounted when the pinned work PC goes offline in app/chat.js.
export function retainOfflineChat(code, label) {
  let out = code;
  out = replaceExactOnce(
    out,
    label,
    'keep-cached-rooms-when-active-node-offline',
    '  if (window.SummonHub?.state?.initialized && !window.SummonHub.onlineNodes().length) {',
    '  if (window.SummonHub?.state?.initialized && !window.SummonHub.activeNodeOnline?.() && !state.rooms.length) {',
  );
  out = replaceSection(out, label, 'draft-node-picker-with-pinned-offline-node',
    '  const hubOnlineNodes = ', '  return (writableWorkspaces.length || draftNodePicker)', section => {
      let picker = replaceExactOnce(section, label, 'pinned-node-list',
        'const hubOnlineNodes = window.SummonHub?.onlineNodes?.() || [];',
        `const online = window.SummonHub?.onlineNodes?.() || [];
  const pinned = window.SummonHub?.activeNode?.();
  const hubOnlineNodes = pinned && !pinned.online ? [pinned, ...online] : online;`);
      picker = replaceExactOnce(picker, label, 'disable-pinned', 'value="${esc(n.id)}"', 'value="${esc(n.id)}" ${n.online ? "" : "disabled"}');
      return replaceExactOnce(picker, label, 'offline-suffix', "n.isLocal ? esc(t('connection.local_suffix'))",
        "!n.online ? ' · ' + esc(t('web.hub.offline_waiting_to_reconnect'))");
    });
  return out;
}
