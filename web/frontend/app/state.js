import { SUMMON_LEAD_ID } from '../avatars/appearance.js';
import { t } from './i18n.js';
export { SUMMON_LEAD_ID };

export const UI_BUILD = '2026.11.30';
function defineTranslatedRecord(map) {
  const out = {};
  for (const [k, i18nKey] of Object.entries(map)) {
    Object.defineProperty(out, k, {
      enumerable: true,
      get: () => t(i18nKey),
    });
  }
  return Object.freeze(out);
}
export const labels = defineTranslatedRecord({
  queued: 'web.status.queued',
  pending: 'web.status.pending',
  sending: 'web.status.sending',
  submitted: 'web.status.submitted',
  accepted: 'web.status.accepted',
  received: 'web.status.received',
  processed: 'web.status.processed',
  running: 'web.status.running',
  waiting: 'web.status.waiting',
  needs_input: 'web.status.needs_input',
  completed: 'web.status.completed',
  failed: 'web.status.failed',
  cancelled: 'web.status.cancelled',
  interrupted: 'web.status.interrupted',
  active: 'web.status.active',
  idle: 'web.status.idle',
  paused: 'web.status.paused',
  stopping: 'web.status.stopping',
  stopped: 'web.status.stopped',
  unknown: 'web.status.unknown',
  reception_unknown: 'web.status.reception_unknown',
  unsupported: 'web.status.unsupported',
  limited: 'web.status.limited',
  revoked: 'web.status.revoked',
  access_revoked: 'web.status.revoked',
  retry: 'web.status.retry',
  suspended: 'web.status.suspended',
  not_submitted: 'web.status.not_submitted',
});
export const tabs = [
  { id: 'chat', get title() { return t('web.nav.chat'); }, icon: 'chat' },
  { id: 'overview', get title() { return t('web.nav.overview'); }, icon: 'layers' },
  { id: 'usage', get title() { return t('web.nav.usage'); }, icon: 'layers' },
];
export const protocolVersion = 3;
export const DRAFT_ROOM_ID = '__new_group__';
export const SUMMON_HUB_ROOM_ID = 'room-default-summon';
export const isSummonHubRoom = room => (typeof room === 'string' ? room : room?.id) === SUMMON_HUB_ROOM_ID;
export const NEW_GROUP_SUGGESTIONS = [
  {
    id: 'dev',
    get title() { return t('web.draft_suggestion.dev.title'); },
    get desc() { return t('web.draft_suggestion.dev.desc'); },
    get prompt() { return t('web.draft_suggestion.dev.prompt'); },
  },
  {
    id: 'schedule',
    get title() { return t('web.draft_suggestion.schedule.title'); },
    get desc() { return t('web.draft_suggestion.schedule.desc'); },
    get prompt() { return t('web.draft_suggestion.schedule.prompt'); },
  },
  {
    id: 'ops',
    get title() { return t('web.draft_suggestion.ops.title'); },
    get desc() { return t('web.draft_suggestion.ops.desc'); },
    get prompt() { return t('web.draft_suggestion.ops.prompt'); },
  },
  {
    id: 'research',
    get title() { return t('web.draft_suggestion.research.title'); },
    get desc() { return t('web.draft_suggestion.research.desc'); },
    get prompt() { return t('web.draft_suggestion.research.prompt'); },
  },
];
export const state = { bots: [], archivedBots: [], engines: [], roles: [], rooms: [], shelvedRooms: [], archivedRooms: [], executions: [], files: [], wakeups: [], workspaces: [], hostProfile: { content: '', updated_at: null, loaded: false }, userProfile: null, proactiveSettings: null, openIdeas: [], fieldSummary: { active_tensions: 0, open_ideas: 0 }, fieldOverview: null };
export const ui = {
  view:'chat', lastPanelView:'overview', settingsTab:'general', returnToSettingsTab:null, hostProfileSaving:false, userProfileSaving:false, fieldModalLoading:false, fieldOverviewTab:'all', roomId:null, creatingRoom:false, creatingRoomBusy:false, draftWorkspaceIds:[],
  hubFilter:'all', summonDetail:null, summonDetailLoading:false, hubShowWebhooks:false, focusDropdownOpen:true, focusListExpandedAll:false, lastSentHubMessageId:null, handledFocusDetaches:new Set(),
  exitingHubItems:new Map(), hubIdeaBusy:new Set(), hubCrossReply:null, draftIdeaTweak:null,
  messages:[], roomActivities:[], roomTasks:[], roomWorkState:null, roomStopEpochByRoom:{}, workMenuOpen:false, expandedDoneStagesByTask:{}, workDrawerScrollTopByRoom:{}, selectedTaskIdByRoom:{}, draftTaskByRoom:{}, roomDrawerMode:'plan', optimisticRoomWork:{}, roomWorkEpoch:{}, roomSuspendedRuns:[], activityTickerIndex:0, mobileRoom:false, draftReplies:{}, drafts:{}, draftTargets:{}, draftAttachments:{},
  draftReferences:{}, localMessages:{}, loading:true, refreshing:false, streamConnected:false, connectionNotice:'',
  get protocolNotice() { return typeof this._protocolNotice === 'function' ? this._protocolNotice() : (this._protocolNotice || ''); },
  set protocolNotice(value) { this._protocolNotice = value; },
  detailOpen:false, detailTab:'details', profileBotId:null, avatarDraft:null,
  roomMemory:null, roomMemoryDraft:null, roomMemoryOpen:false, roomMemorySaving:false,
  searchOpen:false, roomQuery:'', archiveDrawerOpen:false, menu:null, sendingRooms:new Set(), navigationSeq:0,
  messageCache:new Map(), roomReads:new Map(),
  dismissingRooms:new Set(), promptDrafts:new Map(), promptSubmitting:new Set(), execPromptDrafts:new Map(), execPromptBusy:new Set(), execPromptMasked:new Map(),
  collapsedPromptDocks:new Set(), expandedPromptDocks:new Set(), expandedMentionMessages:new Set(),
  nodeGeneration:0, historyEpoch:null, historyGeneration:0, retiredHistoryEpochs:new Set(), desktopUpdate:null,
  speedPanelData:{}, speedPanelLoading:false, speedBusy:false, speedPendingSync:{},
  canvasDesignModeByRoom:{}, canvasPrefillByRoom:{}, languagePreviewCovered:false,
};
export const activeNodeId = () => window.SummonHub?.state?.activeNodeId ?? null;
export const composerKey = (roomId, nodeId = activeNodeId()) => JSON.stringify([nodeId, roomId]);

export const newClientId = () => globalThis.crypto?.randomUUID?.() || `web-${Date.now()}-${Math.random().toString(36).slice(2)}`;
export const roomPath = id => '/api/rooms/' + encodeURIComponent(id);
export const workspaceById = id => {
  if (!id) return null;
  const host = (state.workspaces || []).find(item => item.id === id);
  if (host) return host;
  for (const r of [...(state.rooms || []), ...(state.shelvedRooms || []), ...(state.archivedRooms || [])]) {
    if (r?.room_workspace?.id === id) return r.room_workspace;
    const att = (r?.attached_workspaces || []).find(item => item?.id === id);
    if (att) return att;
  }
  return null;
};
export const refKey = ref => ref && JSON.stringify([ref.kind, ref.id]);
export const sameRef = (left, right) => !!left && !!right && left.kind === right.kind &&
  (left.kind === 'workspace_file' ? left.workspace_id === right.workspace_id && left.path === right.path : left.id === right.id);
export const executionPath = ref => '/api/executions/' + encodeURIComponent(ref.kind) + '/' + encodeURIComponent(ref.id);
export const filePath = id => '/api/files/' + encodeURIComponent(id);

export const ROOM_INITIATIVE_LABELS = defineTranslatedRecord({
  important_only: 'web.room_policy.initiative_important',
  ambient: 'web.room_policy.initiative_ambient',
  off: 'web.room_policy.initiative_off',
});
export const ROOM_PRESENTATION_LABELS = defineTranslatedRecord({
  work: 'web.room_policy.presentation_work',
  companion: 'web.room_policy.presentation_companion',
});
export const ROOM_SHELF_POLICY_LABELS = defineTranslatedRecord({
  auto: 'web.room_policy.shelf_auto',
  pinned: 'web.room_policy.shelf_pinned',
  quiet_background: 'web.room_policy.shelf_quiet',
});
export function roomShelfPolicy(room) {
  const p = room?.shelf_policy;
  if (['auto', 'pinned', 'quiet_background'].includes(p)) return p;
  return isSummonHubRoom(room) ? 'pinned' : 'auto';
}
export function roomInitiativePolicy(room) {
  const p = room?.initiative_policy;
  if (['important_only', 'ambient', 'off'].includes(p)) return p;
  return isSummonHubRoom(room) ? 'ambient' : 'important_only';
}
export function roomPresentation(room) {
  const p = room?.room_presentation;
  if (['work', 'companion'].includes(p)) return p;
  return isSummonHubRoom(room) ? 'companion' : 'work';
}

// Mixed lists can contain the same bot ID on several computers.
export function roomBotById(room, id) {
  const nodeId = room?._nodeId || activeNodeId();
  const bots = nodeId && nodeId !== activeNodeId()
    ? window.SummonHub?.state?.nodeSnapshots?.get(nodeId)?.bots
    : state.bots;
  return bots?.find(bot => bot.id === id);
}

export function botById(id) {
  const local = state.bots.find(bot => bot.id === id);
  if (local || !window.SummonHub?.state?.nodeSnapshots) return local;
  for (const snap of window.SummonHub.state.nodeSnapshots.values()) {
    const found = (snap.bots || []).find(bot => bot.id === id);
    if (found) return found;
  }
  return undefined;
}

export function isArchivedRoom(room) { return Boolean(room?.archived_at); }

export function isShelvedRoom(room) { return Boolean(room?.shelved_at && !room?.archived_at); }

export function isFocusRoom(room) { return room?.room_lifecycle === 'focus'; }

export function roomById(id) {
  return state.rooms.find(room => room.id === id)
    || (state.shelvedRooms || []).find(room => room.id === id)
    || (state.archivedRooms || []).find(room => room.id === id);
}

export function currentBot() {
  const room = roomById(ui.roomId);
  return directRoom(room) ? botById(room.members.find(id => id !== 'user')) : null;
}

export function profileBot() { return ui.profileBotId ? botById(ui.profileBotId) : currentBot(); }

export function directRoom(room) { return room?.mode ? room.mode === 'direct' : room?.members?.length === 2 && room.members.includes('user'); }

export function isBuiltinGroupBot(bot) {
  return bot?.role_id === 'eggbot';
}

export const isProjectPlaybookRoom = room => Boolean(room && !directRoom(room) && !isSummonHubRoom(room) && !isFocusRoom(room));

export const refType = defineTranslatedRecord({
  room: 'web.ref_type.room',
  event: 'web.ref_type.event',
  file: 'web.ref_type.file',
  workspace_file: 'web.ref_type.workspace_file',
  bot: 'web.ref_type.bot',
  session: 'web.ref_type.session',
  conversation: 'web.ref_type.conversation',
  call: 'web.ref_type.call',
  wakeup: 'web.ref_type.wakeup',
});

export const roomRef = id => ({ kind:'room', id });

export const messageRef = id => ({ kind:'event', id });

export function setListPage(kind, page, append = false) {
  const pages = ui.listPages ||= {};
  const current = pages[kind];
  const key = item => item.execution_ref ? refKey(item.execution_ref) : item.id;
  if (append) {
    const unique = new Map([...state[kind], ...page.items].map(item => [key(item), item]));
    state[kind] = [...unique.values()];
    pages[kind] = { ...current, ...page, extended:true,
      next_cursor:page.next_cursor === current.next_cursor ? null : page.next_cursor };
    return;
  }
  const firstItems = new Set(page.items.map(key));
  if (current?.extended && current.firstCursor === page.next_cursor) {
    const retained = state[kind].filter(item => !current.firstItems.has(key(item)) && !firstItems.has(key(item)));
    state[kind] = [...page.items, ...retained];
    pages[kind] = { ...current, firstItems };
  } else {
    state[kind] = page.items;
    pages[kind] = { ...page, firstItems, firstCursor:page.next_cursor };
  }
}

export function groupRooms() {
  return state.rooms.filter(room => !directRoom(room) && room.members.includes('user'));
}

export function eggBotMember() {
  return state.bots.find(bot => bot.id === SUMMON_LEAD_ID && bot.enabled)
    || state.bots.find(bot => bot.role_id === 'group-lead' && bot.enabled)
    || state.bots.find(bot => bot.role_id === 'eggbot' && bot.enabled)
    || state.bots.find(bot => bot.id === SUMMON_LEAD_ID || bot.role_id === 'group-lead' || bot.role_id === 'eggbot')
    || null;
}

function localRoomMessages(roomId) { return Object.values(ui.localMessages[composerKey(roomId)] || {}); }

export function reconcileRoomMessages(roomId, remote) {
  const confirmed = new Set(remote.filter(item => item.senderId === 'user' && item.clientId).map(item => item.clientId));
  for (const entry of localRoomMessages(roomId)) if (confirmed.has(entry.clientId)) delete ui.localMessages[composerKey(roomId)][entry.clientId];
}

export function mergedRoomMessages(roomId, remote = []) {
  const known = new Set(remote.map(item => item.id));
  const pending = localRoomMessages(roomId)
    .filter(entry => !known.has(entry.message.id))
    .map(entry => ({
      ...entry.message,
      _delivery: entry.status === 'saved' ? null : entry.status,
      _retryId: entry.clientId,
      _sendError: entry.error,
    }));
  if (!pending.length) return remote;
  const inFlight = [];
  const chronological = [];
  for (const item of pending) {
    if (item._delivery === 'sending' || item._delivery === 'queued') inFlight.push(item);
    else chronological.push(item);
  }
  if (!chronological.length) return remote.concat(inFlight);
  const tsOf = item => {
    const ms = Date.parse(item?.createdAt || '');
    return Number.isFinite(ms) ? ms : 0;
  };
  const indexed = [
    ...remote.map((item, idx) => ({ item, ts: tsOf(item), isLocal: 0, idx })),
    ...chronological.map((item, idx) => ({ item, ts: tsOf(item), isLocal: 1, idx })),
  ];
  indexed.sort((a, b) => (a.ts - b.ts) || (a.isLocal - b.isLocal) || (a.idx - b.idx));
  return indexed.map(entry => entry.item).concat(inFlight);
}

export function isBotPaused(bot) {
  return !bot || bot.enabled === false || bot.control?.state === 'paused' || bot.activity === 'paused';
}

export function preferredWorkingBotId(roomId, deliveries = [], mentions = []) {
  for (const d of deliveries || []) {
    const bot = botById(d?.bot_id);
    if (bot && !isBotPaused(bot)) return bot.id;
  }
  const room = roomById(roomId);
  if (!room) return null;
  for (const id of mentions || []) {
    if (!room.members?.includes(id)) continue;
    const bot = botById(id);
    if (bot && !isBotPaused(bot)) return bot.id;
  }
  if (room.lead_bot_id) {
    const lead = botById(room.lead_bot_id);
    if (lead && !isBotPaused(lead)) return lead.id;
  }
  const memberBots = (room.members || []).map(botById).filter(b => b && !isBotPaused(b));
  const primary = memberBots.find(b => !isBuiltinGroupBot(b));
  return (primary || memberBots[0])?.id || null;
}

export const attachmentLimit = 8, attachmentMaxBytes = 100 * 1024 * 1024, attachmentStreamThreshold = 5 * 1024 * 1024;

export const attachmentDrafts = (roomId = ui.roomId) => ui.draftAttachments[composerKey(roomId)] || [];

const attachmentBusy = (roomId = ui.roomId) => attachmentDrafts(roomId).some(item => item.status !== 'ready');

export const sendBusy = (roomId = ui.roomId) => !ui.protocolReady || ui.sendingRooms.has(composerKey(roomId)) || attachmentBusy(roomId);
