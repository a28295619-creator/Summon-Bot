import { api, renderTopbar, syncActiveView } from './commands.js';
import { $, $$ } from './dom.js';
import { persistClientSession } from './session.js';
import { SUMMON_HUB_ROOM_ID, activeNodeId, isArchivedRoom, roomPath, state, ui } from './state.js';
import { displayMedia } from './viewport.js';
import { tickLiveWorkTimers } from './work-band.js';

// --- Client Presence Transition Reporter (Nerve B & Active-Room APNs Suppression) ---
const PRESENCE_DEVICE_KEY = 'summon:presence-device-id:v1';
const PRESENCE_HIDDEN_KEY = 'summon:presence-last-hidden:v1';
const PRESENCE_ROOM_OPENED_KEY = 'summon:presence-room-opened:v1';
const PRESENCE_AWAY_RETURN_MS = 15 * 60 * 1000;
const PRESENCE_IDLE_GAP_MS = 150 * 1000;
const PRESENCE_USER_IDLE_MS = 5 * 60 * 1000;
const PRESENCE_ROOM_REENTRY_MS = 12 * 3600 * 1000;
const COMPOSING_RENEW_MS = 5_000;
const VISIBILITY_QUEUE_KEY = 'summon:pending-visibility:v1';
const VISIBILITY_SCHEMA_VERSION = 2;
const VISIBILITY_DEBOUNCE_MS = 450;
const VISIBILITY_RETRY_DELAYS_MS = [2_000, 5_000, 12_000, 30_000];
const CATCHUP_COALESCE_MS = 120;
const MAX_CONFIRMED_SEQ_CACHE = 256;
const CLIENT_PROJECTED_SYM = Symbol('summonClientProjectedAttention');

let presenceIdleTimer = null;
let presenceLastFocusReturnAt = 0;
let desktopWindowActive = true;
let desktopWindowOccluded = false;
let lastWindowOccluded = false;
let presenceLastInteractionAt = Date.now();
let presenceReportedIdle = false;
let composingActiveRoomId = null;
let composingLastSentAt = 0;
let composingStopTimer = null;

// --- Scoped Dual-Axis Attention Tracker & Visibility Queue ---
// Scope = [accountKey, nodeKey, epochKey]
const knownEpochByNode = new Map(); // nodeBaseKey -> normEpoch
const retiredEpochsByNode = new Map(); // nodeBaseKey -> Set<normEpoch>
const trackerByScope = new Map(); // scopeKey -> Map<roomId, RoomTrackerEntry>
const catchupByScopeRoom = new Map(); // srKey -> { timer, inFlight, targetSig, attempts }
const roomVisibilityTimers = new Map(); // srKey -> timerId
const roomVisibilityFrames = new Map(); // srKey -> rafId
const inFlightVisibility = new Map(); // srKey -> Promise
const visibilityRetries = new Map(); // srKey -> { attempts, timer }
const confirmedSentSeqByScopeRoom = new Map(); // srKey -> number
const confirmedSentResultsByScopeRoom = new Map(); // srKey -> Set<resultKey>
let lastActiveSampleRef = null; // { scopeKey, nodeKey, roomId }

function isLiteFreezing() {
  return Boolean(window.SummonLiteScope?.isFreezing?.());
}

function currentAccountKey() {
  const liteUser = window.SummonLiteScope?.getScope?.()?.userId;
  if (liteUser) return `user:${liteUser}`;
  const hubState = window.SummonHub?.state;
  if (hubState?.authenticated && hubState?.user?.id) return `user:${hubState.user.id}`;
  if (hubState?.mode === 'hub') return 'hub:unauth';
  return 'local';
}

function currentNodeKey(explicitNodeId = undefined) {
  if (typeof explicitNodeId === 'string' && explicitNodeId) return explicitNodeId;
  return activeNodeId() || window.SummonHub?.state?.activeNodeId || window.SummonHub?.state?.localNodeId || 'local';
}

function normalizeEpochValue(epoch) {
  return epoch === null ? '__null__' : String(epoch);
}

function makeNodeBaseKey(accountKey, nodeKey) {
  return JSON.stringify([accountKey, nodeKey]);
}

function makeScopeKey(accountKey, nodeKey, epochKey) {
  return JSON.stringify([accountKey, nodeKey, epochKey]);
}

function makeScopeRoomKey(scopeKey, roomId) {
  return `${scopeKey}|${roomId}`;
}

function readPendingVisibilityStore() {
  try {
    const raw = JSON.parse(localStorage.getItem(VISIBILITY_QUEUE_KEY) || 'null');
    if (raw && typeof raw === 'object' && raw.schema === VISIBILITY_SCHEMA_VERSION && raw.scopes && typeof raw.scopes === 'object' && !Array.isArray(raw.scopes)) {
      return { schema: VISIBILITY_SCHEMA_VERSION, scopes: raw.scopes };
    }
  } catch {}
  return { schema: VISIBILITY_SCHEMA_VERSION, scopes: {} };
}

function savePendingVisibilityStore(store) {
  if (isLiteFreezing()) return;
  try {
    const cleanScopes = {};
    for (const [sk, rooms] of Object.entries(store?.scopes || {})) {
      if (!rooms || typeof rooms !== 'object') continue;
      const cleanRooms = {};
      for (const [rid, bucket] of Object.entries(rooms)) {
        if (!bucket || typeof bucket !== 'object') continue;
        const seq = Number.isSafeInteger(bucket.last_read_seq) && bucket.last_read_seq > 0 ? bucket.last_read_seq : 0;
        const results = bucket.results && typeof bucket.results === 'object' ? bucket.results : {};
        if (seq > 0 || Object.keys(results).length > 0) {
          cleanRooms[rid] = { last_read_seq: seq, results };
        }
      }
      if (Object.keys(cleanRooms).length > 0) cleanScopes[sk] = cleanRooms;
    }
    if (Object.keys(cleanScopes).length > 0) {
      localStorage.setItem(VISIBILITY_QUEUE_KEY, JSON.stringify({ schema: VISIBILITY_SCHEMA_VERSION, scopes: cleanScopes }));
    } else {
      localStorage.removeItem(VISIBILITY_QUEUE_KEY);
    }
  } catch {}
}

function clearTimersForScopePrefix(scopeKey) {
  const prefix = `${scopeKey}|`;
  for (const [k, t] of roomVisibilityTimers) {
    if (k.startsWith(prefix)) {
      clearTimeout(t);
      roomVisibilityTimers.delete(k);
    }
  }
  for (const [k, id] of roomVisibilityFrames) {
    if (k.startsWith(prefix)) {
      cancelAnimationFrame(id);
      roomVisibilityFrames.delete(k);
    }
  }
  for (const [k, entry] of visibilityRetries) {
    if (k.startsWith(prefix)) {
      if (entry.timer) clearTimeout(entry.timer);
      visibilityRetries.delete(k);
    }
  }
  for (const [k, entry] of catchupByScopeRoom) {
    if (k.startsWith(prefix)) {
      if (entry.timer) clearTimeout(entry.timer);
      catchupByScopeRoom.delete(k);
    }
  }
  for (const k of [...confirmedSentSeqByScopeRoom.keys()]) {
    if (k.startsWith(prefix)) confirmedSentSeqByScopeRoom.delete(k);
  }
  for (const k of [...confirmedSentResultsByScopeRoom.keys()]) {
    if (k.startsWith(prefix)) confirmedSentResultsByScopeRoom.delete(k);
  }
}

function migrateUnassignedScope(accountKey, nodeKey, assignedEpochKey) {
  const unassignedKey = makeScopeKey(accountKey, nodeKey, '__unassigned__');
  const assignedKey = makeScopeKey(accountKey, nodeKey, assignedEpochKey);
  if (unassignedKey === assignedKey) return;
  const oldTracker = trackerByScope.get(unassignedKey);
  if (oldTracker) {
    trackerByScope.delete(unassignedKey);
    if (!trackerByScope.has(assignedKey)) {
      trackerByScope.set(assignedKey, oldTracker);
    } else {
      const target = trackerByScope.get(assignedKey);
      for (const [rid, entry] of oldTracker) {
        if (!target.has(rid)) target.set(rid, entry);
      }
    }
  }
  clearTimersForScopePrefix(unassignedKey);
  const store = readPendingVisibilityStore();
  const oldPending = store.scopes[unassignedKey];
  if (oldPending && typeof oldPending === 'object') {
    const dest = store.scopes[assignedKey] && typeof store.scopes[assignedKey] === 'object'
      ? store.scopes[assignedKey]
      : {};
    for (const [rid, b] of Object.entries(oldPending)) {
      const cur = dest[rid] || { last_read_seq: 0, results: {} };
      cur.last_read_seq = Math.max(cur.last_read_seq || 0, b?.last_read_seq || 0);
      cur.results = { ...(b?.results || {}), ...(cur.results || {}) };
      dest[rid] = cur;
    }
    store.scopes[assignedKey] = dest;
    delete store.scopes[unassignedKey];
    savePendingVisibilityStore(store);
  }
}

function retireEpochInternal(accountKey, nodeKey, normEpoch) {
  if (!normEpoch || normEpoch === '__unassigned__') return;
  const nodeBaseKey = makeNodeBaseKey(accountKey, nodeKey);
  let retired = retiredEpochsByNode.get(nodeBaseKey);
  if (!retired) {
    retired = new Set();
    retiredEpochsByNode.set(nodeBaseKey, retired);
  }
  retired.add(normEpoch);
  const retiredScopeKey = makeScopeKey(accountKey, nodeKey, normEpoch);
  trackerByScope.delete(retiredScopeKey);
  clearTimersForScopePrefix(retiredScopeKey);
  if (lastActiveSampleRef?.scopeKey === retiredScopeKey) lastActiveSampleRef = null;
  const store = readPendingVisibilityStore();
  if (store.scopes[retiredScopeKey]) {
    delete store.scopes[retiredScopeKey];
    savePendingVisibilityStore(store);
  }
}

export function retireHistoryEpochAttention(retiredEpoch, { nodeId = undefined } = {}) {
  if (retiredEpoch === undefined) return;
  const accountKey = currentAccountKey();
  const nodeKey = currentNodeKey(nodeId);
  const normEpoch = normalizeEpochValue(retiredEpoch);
  retireEpochInternal(accountKey, nodeKey, normEpoch);
  const nodeBaseKey = makeNodeBaseKey(accountKey, nodeKey);
  if (knownEpochByNode.get(nodeBaseKey) === normEpoch) {
    knownEpochByNode.delete(nodeBaseKey);
  }
}

function resolveScopeContext({ accountKey = currentAccountKey(), nodeId = undefined, historyEpoch = undefined } = {}) {
  if (accountKey === 'hub:unauth') {
    return { valid: false, accountKey, nodeKey: 'none', epochKey: '__unauth__', scopeKey: '' };
  }
  const nodeKey = currentNodeKey(nodeId);
  const nodeBaseKey = makeNodeBaseKey(accountKey, nodeKey);
  const implicitEpoch = historyEpoch !== undefined
    ? historyEpoch
    : (nodeKey === currentNodeKey() ? ui.historyEpoch : undefined);
  if (implicitEpoch !== undefined) {
    const normEpoch = normalizeEpochValue(implicitEpoch);
    if (retiredEpochsByNode.get(nodeBaseKey)?.has(normEpoch)) {
      return { valid: false, accountKey, nodeKey, epochKey: normEpoch, scopeKey: makeScopeKey(accountKey, nodeKey, normEpoch) };
    }
    const prevKnown = knownEpochByNode.get(nodeBaseKey);
    if (prevKnown === undefined) {
      knownEpochByNode.set(nodeBaseKey, normEpoch);
      migrateUnassignedScope(accountKey, nodeKey, normEpoch);
    } else if (prevKnown !== normEpoch) {
      retireEpochInternal(accountKey, nodeKey, prevKnown);
      knownEpochByNode.set(nodeBaseKey, normEpoch);
    }
  }
  const epochKey = knownEpochByNode.get(nodeBaseKey) ?? '__unassigned__';
  return {
    valid: true,
    accountKey,
    nodeKey,
    epochKey,
    scopeKey: makeScopeKey(accountKey, nodeKey, epochKey),
  };
}

function isScopeStillActive(ctx) {
  if (!ctx?.valid || isLiteFreezing()) return false;
  if (currentAccountKey() !== ctx.accountKey) return false;
  const nodeBaseKey = makeNodeBaseKey(ctx.accountKey, ctx.nodeKey);
  if (retiredEpochsByNode.get(nodeBaseKey)?.has(ctx.epochKey)) return false;
  const currentEpoch = knownEpochByNode.get(nodeBaseKey) ?? '__unassigned__';
  return currentEpoch === ctx.epochKey;
}

export function parseFourFieldAttention(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw.last_read_seq;
  const u = raw.unread_through_seq;
  const c = raw.unread_count;
  const h = raw.has_unread;
  if (!Number.isSafeInteger(r) || r < 0) return null;
  if (!Number.isSafeInteger(u) || u < 0) return null;
  if (!Number.isSafeInteger(c) || c < 0) return null;
  if (typeof h !== 'boolean') return null;
  const count = Math.min(100, c);
  return {
    last_read_seq: r,
    unread_through_seq: u,
    unread_count: count,
    has_unread: count > 0,
  };
}

function isVisibleMessageObject(msg) {
  if (!msg || typeof msg !== 'object' || msg._delivery) return false;
  if (!Number.isSafeInteger(msg.sequence) || msg.sequence <= 0) return false;
  if (msg.foldedIntoRoomId) return false;
  const text = String(msg.content ?? msg.text ?? '').trim();
  const details = String(msg.details ?? '').trim();
  if (!text && details && !(Array.isArray(msg.attachments) && msg.attachments.length)
      && !msg.prompt && !msg.promptResponse && !msg.prompt_response && !msg.card) {
    return false;
  }
  return true;
}

function isCountableUnreadMessage(roomId, msg) {
  if (!isVisibleMessageObject(msg)) return false;
  if (msg.senderId === 'user') return false;
  if (msg.promptResponse || msg.prompt_response) return false;
  if (msg.card?.kind === 'focus_handoff') return false;
  if (roomId === SUMMON_HUB_ROOM_ID && msg.card) return false;
  return true;
}

function getOrCreateRoomEntry(scopeKey, roomId) {
  let map = trackerByScope.get(scopeKey);
  if (!map) {
    map = new Map();
    trackerByScope.set(scopeKey, map);
  }
  let entry = map.get(roomId);
  if (!entry) {
    entry = {
      hasReading: false,
      serverReadSeq: 0,
      serverThroughSeq: 0,
      serverCount: 0,
      knownVisibleMaxSeq: 0,
      confirmedMessages: new Map(), // sequence -> boolean (countable)
      crossedNeedsCatchup: false,
    };
    map.set(roomId, entry);
  }
  return entry;
}

function recordConfirmedMessageOnEntry(entry, roomId, msg) {
  if (!isVisibleMessageObject(msg)) return false;
  const seq = msg.sequence;
  let changed = false;
  if (seq > entry.knownVisibleMaxSeq) {
    entry.knownVisibleMaxSeq = seq;
    changed = true;
  }
  const countable = isCountableUnreadMessage(roomId, msg);
  if (entry.confirmedMessages.get(seq) !== countable) {
    entry.confirmedMessages.set(seq, countable);
    changed = true;
  }
  if (entry.confirmedMessages.size > MAX_CONFIRMED_SEQ_CACHE) {
    const sorted = [...entry.confirmedMessages.keys()].sort((a, b) => a - b);
    const removeCount = entry.confirmedMessages.size - MAX_CONFIRMED_SEQ_CACHE;
    for (let i = 0; i < removeCount; i++) {
      entry.confirmedMessages.delete(sorted[i]);
    }
  }
  return changed;
}

function computeCrossedInterimCount(entry, lowR, highR, highU, countAtLowR) {
  let maxEliminated = highR - lowR;
  if (lowR > 0 && (highR - lowR) <= 128) {
    let possible = 0;
    for (let s = lowR + 1; s <= highR; s++) {
      if (!entry.confirmedMessages.has(s) || entry.confirmedMessages.get(s) === true) {
        possible++;
      }
    }
    maxEliminated = possible;
  }
  const lowerBound = lowR > 0 ? Math.max(0, countAtLowR - maxEliminated) : 0;
  let confirmedInGap = 0;
  let knownInGap = 0;
  for (const [seq, countable] of entry.confirmedMessages) {
    if (seq > highR && seq <= highU) {
      knownInGap++;
      if (countable) confirmedInGap++;
    }
  }
  const hasUnknownInGap = (highU - highR) > knownInGap;
  const preserveFloor = (countAtLowR > 0 && hasUnknownInGap) ? 1 : 0;
  return Math.min(100, Math.max(lowerBound, confirmedInGap, preserveFloor));
}

function mergeIncomingIntoEntry(entry, incoming) {
  const r2 = incoming.last_read_seq;
  const u2 = incoming.unread_through_seq;
  const c2 = incoming.unread_count;

  if (!entry.hasReading) {
    entry.hasReading = true;
    entry.serverReadSeq = r2;
    entry.serverThroughSeq = u2;
    entry.serverCount = c2;
    entry.crossedNeedsCatchup = false;
    return;
  }

  const r1 = entry.serverReadSeq;
  const u1 = entry.serverThroughSeq;
  const c1 = entry.serverCount;

  // Both axes non-decreasing: replace with incoming authoritative reading.
  if (r2 >= r1 && u2 >= u1) {
    entry.serverReadSeq = r2;
    entry.serverThroughSeq = u2;
    entry.serverCount = c2;
    entry.crossedNeedsCatchup = false;
    return;
  }

  // Both axes non-increasing (duplicate or stale snapshot/cache/event): keep current reading.
  if (r2 <= r1 && u2 <= u1) {
    return;
  }

  // Crossed axes: retain highest read cursor and highest known through-seq without swallowing unread messages.
  if (r2 > r1 && u2 < u1) {
    const interim = computeCrossedInterimCount(entry, r1, r2, u1, c1);
    entry.serverReadSeq = r2;
    entry.serverThroughSeq = u1;
    entry.serverCount = Math.min(100, Math.max(c2, interim));
    entry.crossedNeedsCatchup = true;
    return;
  }

  if (r2 < r1 && u2 > u1) {
    const interim = computeCrossedInterimCount(entry, r2, r1, u2, c2);
    entry.serverReadSeq = r1;
    entry.serverThroughSeq = u2;
    entry.serverCount = Math.min(100, Math.max(c1, interim));
    entry.crossedNeedsCatchup = true;
  }
}

function computeEffectiveFourFields(entry, { archived = false } = {}) {
  const r = entry.serverReadSeq;
  const baseU = entry.serverThroughSeq;
  const floorSeq = Math.max(r, baseU);
  let extraAbove = 0;
  for (const [seq, countable] of entry.confirmedMessages) {
    if (seq > floorSeq && countable) extraAbove++;
  }
  let effectiveThrough = baseU;
  if (entry.knownVisibleMaxSeq > baseU && (entry.knownVisibleMaxSeq - baseU) <= 128) {
    let contiguous = baseU;
    while (contiguous < entry.knownVisibleMaxSeq && entry.confirmedMessages.has(contiguous + 1)) {
      contiguous++;
    }
    effectiveThrough = contiguous;
  }
  const count = archived ? 0 : Math.min(100, entry.serverCount + extraAbove);
  return {
    last_read_seq: r,
    unread_through_seq: effectiveThrough,
    has_unread: count > 0,
    unread_count: count,
  };
}

function buildProjectedRoomAttention(existingAttention, fourFields) {
  const next = {
    ...(existingAttention && typeof existingAttention === 'object' ? existingAttention : {}),
    last_read_seq: fourFields.last_read_seq,
    unread_through_seq: fourFields.unread_through_seq,
    has_unread: fourFields.has_unread,
    unread_count: fourFields.unread_count,
  };
  Object.defineProperty(next, CLIENT_PROJECTED_SYM, { value: true, enumerable: false, configurable: true });
  return next;
}

function patchRoomListFourFields(list, roomId, fourFields) {
  if (!Array.isArray(list)) return false;
  const idx = list.findIndex(item => item && item.id === roomId);
  if (idx < 0) return false;
  const current = list[idx];
  const nextFour = isArchivedRoom(current)
    ? { ...fourFields, has_unread: false, unread_count: 0 }
    : fourFields;
  const curAtt = current.attention;
  if (curAtt
      && curAtt.last_read_seq === nextFour.last_read_seq
      && curAtt.unread_through_seq === nextFour.unread_through_seq
      && curAtt.has_unread === nextFour.has_unread
      && curAtt.unread_count === nextFour.unread_count) {
    return false;
  }
  list[idx] = {
    ...current,
    attention: buildProjectedRoomAttention(curAtt, nextFour),
  };
  return true;
}

function propagateFourFieldsToRoomContainers(ctx, roomId, fourFields) {
  let changed = false;
  if (ctx.nodeKey === currentNodeKey()) {
    changed = patchRoomListFourFields(state.rooms, roomId, fourFields) || changed;
    changed = patchRoomListFourFields(state.shelvedRooms, roomId, fourFields) || changed;
    changed = patchRoomListFourFields(state.archivedRooms, roomId, fourFields) || changed;
    const cachedMsg = ui.messageCache.get(roomId);
    if (cachedMsg?.snapshot?.room) {
      const r = cachedMsg.snapshot.room;
      const nextFour = isArchivedRoom(r) ? { ...fourFields, has_unread: false, unread_count: 0 } : fourFields;
      cachedMsg.snapshot = {
        ...cachedMsg.snapshot,
        room: { ...r, attention: buildProjectedRoomAttention(r.attention, nextFour) },
      };
    }
    if (changed) {
      window.SummonHub?.syncActiveSnapshot?.(state);
    }
  } else {
    const snap = window.SummonHub?.state?.nodeSnapshots?.get?.(ctx.nodeKey);
    if (snap) {
      changed = patchRoomListFourFields(snap.rooms, roomId, fourFields) || changed;
      changed = patchRoomListFourFields(snap.shelvedRooms, roomId, fourFields) || changed;
      changed = patchRoomListFourFields(snap.archivedRooms, roomId, fourFields) || changed;
    }
  }
  if (changed) {
    ui.lastSidebarHtml = null;
    renderTopbar?.();
  }
  return changed;
}

function scheduleRoomAttentionCatchup(ctx, roomId, entry) {
  if (!ctx?.valid || !roomId || !entry?.hasReading) return;
  if (navigator.onLine === false || isLiteFreezing()) return;
  if (ctx.nodeKey === currentNodeKey() && !ui.protocolReady) return;
  const needCatchup = entry.crossedNeedsCatchup || entry.knownVisibleMaxSeq > entry.serverThroughSeq;
  if (!needCatchup) return;

  const srKey = makeScopeRoomKey(ctx.scopeKey, roomId);
  const targetSig = `${entry.serverReadSeq}:${Math.max(entry.serverThroughSeq, entry.knownVisibleMaxSeq)}`;
  let rec = catchupByScopeRoom.get(srKey);
  if (rec) {
    if (rec.targetSig === targetSig && (rec.inFlight || rec.timer || rec.attempts >= 2)) return;
    if (rec.targetSig !== targetSig) {
      rec.targetSig = targetSig;
      rec.attempts = 0;
    }
    if (rec.inFlight || rec.timer) return;
  } else {
    rec = { timer: null, inFlight: false, targetSig, attempts: 0 };
    catchupByScopeRoom.set(srKey, rec);
  }

  rec.timer = setTimeout(async () => {
    rec.timer = null;
    if (!isScopeStillActive(ctx) || navigator.onLine === false) return;
    const liveEntry = trackerByScope.get(ctx.scopeKey)?.get(roomId);
    if (!liveEntry?.hasReading) return;
    if (!liveEntry.crossedNeedsCatchup && liveEntry.knownVisibleMaxSeq <= liveEntry.serverThroughSeq) return;
    rec.inFlight = true;
    rec.attempts += 1;
    try {
      const res = await api(roomPath(roomId) + '?limit=1', 'GET', undefined, { nodeId: ctx.nodeKey });
      if (!isScopeStillActive(ctx) || !res?.room) return;
      const reconciled = reconcileSingleRoomAttention(res.room, Array.isArray(res.messages) ? res.messages : null, {
        nodeId: ctx.nodeKey,
        historyEpoch: Object.hasOwn(res, 'historyEpoch') ? res.historyEpoch : undefined,
        allowCatchup: false,
      });
      const parsed = parseFourFieldAttention(reconciled?.attention);
      if (parsed) {
        propagateFourFieldsToRoomContainers(ctx, roomId, parsed);
      }
    } catch {
      // Bounded single-room catchup: never escalate into full-directory polling.
    } finally {
      rec.inFlight = false;
      const afterEntry = trackerByScope.get(ctx.scopeKey)?.get(roomId);
      if (afterEntry?.hasReading && isScopeStillActive(ctx)) {
        const nextSig = `${afterEntry.serverReadSeq}:${Math.max(afterEntry.serverThroughSeq, afterEntry.knownVisibleMaxSeq)}`;
        if ((afterEntry.crossedNeedsCatchup || afterEntry.knownVisibleMaxSeq > afterEntry.serverThroughSeq)
            && (nextSig !== rec.targetSig || rec.attempts < 2)) {
          scheduleRoomAttentionCatchup(ctx, roomId, afterEntry);
        }
      }
    }
  }, CATCHUP_COALESCE_MS);
}

export function reconcileSingleRoomAttention(room, messages = null, {
  nodeId = undefined,
  historyEpoch = undefined,
  allowCatchup = true,
  propagate = false,
} = {}) {
  if (!room || typeof room !== 'object' || !room.id) return room;
  const resolvedNodeId = nodeId || room._nodeId || undefined;
  const ctx = resolveScopeContext({ nodeId: resolvedNodeId, historyEpoch });
  if (!ctx.valid) return room;

  const entry = getOrCreateRoomEntry(ctx.scopeKey, room.id);
  if (room.lastMessage) recordConfirmedMessageOnEntry(entry, room.id, room.lastMessage);
  if (Array.isArray(messages)) {
    for (const msg of messages) recordConfirmedMessageOnEntry(entry, room.id, msg);
  }

  const rawAtt = room.attention;
  if (!rawAtt?.[CLIENT_PROJECTED_SYM]) {
    const incoming = parseFourFieldAttention(rawAtt);
    if (incoming) {
      mergeIncomingIntoEntry(entry, incoming);
    }
  }

  if (!entry.hasReading) {
    return room;
  }

  const effective = computeEffectiveFourFields(entry, { archived: isArchivedRoom(room) });
  const nextRoom = {
    ...room,
    attention: buildProjectedRoomAttention(rawAtt, effective),
  };
  if (propagate) {
    propagateFourFieldsToRoomContainers(ctx, room.id, effective);
  }
  if (allowCatchup) {
    scheduleRoomAttentionCatchup(ctx, room.id, entry);
  }
  return nextRoom;
}

export function reconcileStateRoomsAttention(targetState = state, {
  nodeId = undefined,
  historyEpoch = undefined,
  allowCatchup = true,
} = {}) {
  if (!targetState || typeof targetState !== 'object') return targetState;
  const opts = { nodeId, historyEpoch, allowCatchup, propagate: false };
  const mapList = (list, includeCache) => Array.isArray(list)
    ? list.map(room => {
        const cachedMsgs = includeCache ? (ui.messageCache.get(room?.id)?.messages || null) : null;
        return reconcileSingleRoomAttention(room, cachedMsgs, opts);
      })
    : [];
  const includeCache = !nodeId || nodeId === currentNodeKey();
  if (Array.isArray(targetState.rooms)) targetState.rooms = mapList(targetState.rooms, includeCache);
  if (Array.isArray(targetState.shelvedRooms)) targetState.shelvedRooms = mapList(targetState.shelvedRooms, includeCache);
  if (Array.isArray(targetState.archivedRooms)) targetState.archivedRooms = mapList(targetState.archivedRooms, false);
  return targetState;
}

export function applyRoomAttentionFourFields(roomId, attention, {
  nodeId = undefined,
  historyEpoch = undefined,
  scopeKey: expectedScopeKey = undefined,
  allowCatchup = true,
} = {}) {
  if (!roomId) return null;
  const incoming = parseFourFieldAttention(attention);
  if (!incoming) return null;
  const ctx = resolveScopeContext({ nodeId, historyEpoch });
  if (!ctx.valid) return null;
  if (expectedScopeKey && ctx.scopeKey !== expectedScopeKey) return null;

  const entry = getOrCreateRoomEntry(ctx.scopeKey, roomId);
  mergeIncomingIntoEntry(entry, incoming);
  const effective = computeEffectiveFourFields(entry, { archived: false });
  propagateFourFieldsToRoomContainers(ctx, roomId, effective);
  if (allowCatchup) {
    scheduleRoomAttentionCatchup(ctx, roomId, entry);
  }
  return effective;
}

export function noteConfirmedVisibleMessage(roomId, message, {
  nodeId = undefined,
  historyEpoch = undefined,
  allowCatchup = false,
} = {}) {
  if (!roomId || !isVisibleMessageObject(message)) return;
  const ctx = resolveScopeContext({ nodeId, historyEpoch });
  if (!ctx.valid) return;
  const entry = getOrCreateRoomEntry(ctx.scopeKey, roomId);
  const changed = recordConfirmedMessageOnEntry(entry, roomId, message);
  if (!changed || !entry.hasReading) return;
  const effective = computeEffectiveFourFields(entry, { archived: false });
  propagateFourFieldsToRoomContainers(ctx, roomId, effective);
  if (allowCatchup) {
    scheduleRoomAttentionCatchup(ctx, roomId, entry);
  }
}

export function handleRemoteNodeEvent(nodeId, change) {
  if (!nodeId || change?.type !== 'room_read' || !change.roomId || !change.attention) return;
  const snap = window.SummonHub?.state?.nodeSnapshots?.get?.(nodeId);
  applyRoomAttentionFourFields(change.roomId, change.attention, {
    nodeId,
    historyEpoch: snap && Object.hasOwn(snap, 'historyEpoch') ? snap.historyEpoch : undefined,
    allowCatchup: true,
  });
}

export function resolveRoomUnreadState(room) {
  if (!room || isArchivedRoom(room)) return { count: 0, hasUnread: false };
  const ctx = resolveScopeContext({ nodeId: room._nodeId || undefined });
  if (ctx.valid) {
    const entry = trackerByScope.get(ctx.scopeKey)?.get(room.id);
    if (entry?.hasReading) {
      const effective = computeEffectiveFourFields(entry, { archived: false });
      return { count: effective.unread_count, hasUnread: effective.has_unread };
    }
  }
  const parsed = parseFourFieldAttention(room.attention);
  if (parsed) {
    return { count: parsed.unread_count, hasUnread: parsed.has_unread };
  }
  // When the new 2 sequence fields are absent (pre-upgrade cache / un-upgraded peer),
  // display only an exact positive count temporarily without overwriting authoritative readings or storming catchup.
  const directPositive = Number(room.unreadCount);
  if (Number.isFinite(directPositive) && directPositive > 0) {
    return { count: Math.min(100, Math.floor(directPositive)), hasUnread: true };
  }
  const legacyPositive = Number(room.attention?.unread_count);
  if (Number.isFinite(legacyPositive) && legacyPositive > 0) {
    return { count: Math.min(100, Math.floor(legacyPositive)), hasUnread: true };
  }
  return { count: 0, hasUnread: false };
}

window.SummonReconcileNodeSnapshot = (nodeId, snapshot) => {
  if (!nodeId || !snapshot || typeof snapshot !== 'object') return snapshot;
  return reconcileStateRoomsAttention(snapshot, {
    nodeId,
    historyEpoch: Object.hasOwn(snapshot, 'historyEpoch') ? snapshot.historyEpoch : undefined,
    allowCatchup: true,
  });
};

// --- Presence & Window Focus Helpers ---
export function isWindowOccluded() {
  return Boolean(document.hidden || desktopWindowOccluded);
}
export function isPresenceWindowFocused() {
  return desktopWindowActive && !isWindowOccluded() && (typeof document.hasFocus === 'function' ? document.hasFocus() : true);
}
function isPresenceActivelyViewing() {
  return isPresenceWindowFocused() && (Date.now() - presenceLastInteractionAt < PRESENCE_USER_IDLE_MS);
}
function notePresenceInteraction() {
  const now = Date.now();
  if (now - presenceLastInteractionAt < 5000 && !presenceReportedIdle) return;
  presenceLastInteractionAt = now;
  if (presenceReportedIdle && isPresenceWindowFocused()) {
    presenceReportedIdle = false;
    reportPresenceTransition('heartbeat', { roomId: ui.roomId });
  }
}
function presenceDeviceId() {
  try {
    let id = localStorage.getItem(PRESENCE_DEVICE_KEY);
    if (!id) {
      id = `web-${crypto?.randomUUID?.() || Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem(PRESENCE_DEVICE_KEY, id);
    }
    return id;
  } catch {
    return 'web-ephemeral';
  }
}
function readRoomOpenedMap() {
  try {
    const raw = JSON.parse(localStorage.getItem(PRESENCE_ROOM_OPENED_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}
function saveRoomOpenedAt(roomId, ts = Date.now()) {
  if (!roomId) return;
  try {
    const map = readRoomOpenedMap();
    map[roomId] = ts;
    localStorage.setItem(PRESENCE_ROOM_OPENED_KEY, JSON.stringify(map));
  } catch {}
}

function reportPresenceTransition(type, { roomId = null, composing = undefined } = {}) {
  if (!ui.protocolReady || navigator.onLine === false) return;
  const activeRoomId = type !== 'hidden' && isPresenceActivelyViewing() && ui.view === 'chat' && !ui.creatingRoom
    ? (roomId || ui.roomId || null)
    : null;
  const payload = {
    type,
    device_id: presenceDeviceId(),
    active_room_id: activeRoomId,
    ...(roomId ? { room_id: roomId } : (activeRoomId ? { room_id: activeRoomId } : {})),
    ...(composing !== undefined ? { composing: Boolean(composing) } : {}),
  };
  void api('/api/presence/transition', 'POST', payload).catch(() => {});
}

export function reportComposingSignal(roomId, active) {
  if (!roomId || !ui.protocolReady || navigator.onLine === false) return;
  const now = Date.now();
  if (active) {
    if (composingStopTimer) { clearTimeout(composingStopTimer); composingStopTimer = null; }
    if (composingActiveRoomId !== roomId || now - composingLastSentAt >= COMPOSING_RENEW_MS) {
      composingActiveRoomId = roomId;
      composingLastSentAt = now;
      reportPresenceTransition('heartbeat', { roomId, composing: true });
    }
    composingStopTimer = setTimeout(() => {
      composingStopTimer = null;
      if (composingActiveRoomId === roomId) {
        composingActiveRoomId = null;
        reportPresenceTransition('heartbeat', { roomId, composing: false });
      }
    }, 8_000);
  } else if (composingActiveRoomId === roomId || !roomId) {
    if (composingStopTimer) { clearTimeout(composingStopTimer); composingStopTimer = null; }
    const targetRoom = composingActiveRoomId || roomId;
    composingActiveRoomId = null;
    if (targetRoom) reportPresenceTransition('heartbeat', { roomId: targetRoom, composing: false });
  }
}

export function readPendingVisibilityMap() {
  const ctx = resolveScopeContext();
  if (!ctx.valid) return {};
  const store = readPendingVisibilityStore();
  return store.scopes[ctx.scopeKey] && typeof store.scopes[ctx.scopeKey] === 'object'
    ? store.scopes[ctx.scopeKey]
    : {};
}

function isChatSurfaceBlocked() {
  if (ui.languagePreviewCovered) return true;
  if ($('.app-shell')?.inert) return true;
  if ($('#modal')?.open) return true;
  if ($('#lightbox:not([hidden])')) return true;
  if ($('#summon-hub-auth-overlay') || $('#summon-lite-logout-error')) return true;
  return false;
}

function canSampleLoadedRoomDom(roomId) {
  if (!roomId || isWindowOccluded() || isLiteFreezing() || isChatSurfaceBlocked()) return false;
  if (ui.view !== 'chat' || ui.creatingRoom) return false;
  if (displayMedia.matches && !ui.mobileRoom) return false;
  return ui.roomId === roomId && ui.messagesRoomId === roomId;
}

function resolveVisibleScrollerRect(scroller) {
  if (!scroller) return null;
  const raw = scroller.getBoundingClientRect();
  if (raw.width <= 0 || raw.height <= 0) return null;
  let top = raw.top;
  const { right, bottom, left, width } = raw;
  if (scroller.classList?.contains('messages')) {
    const digestPanel = $('.hub-digest-host.is-open #digest-panel');
    if (digestPanel) {
      const pRect = digestPanel.getBoundingClientRect();
      if (pRect.width > 0 && pRect.height > 0
          && pRect.bottom > top && pRect.top < bottom
          && pRect.right > left && pRect.left < right) {
        top = Math.max(top, pRect.bottom);
      }
    }
  }
  const height = bottom - top;
  if (height <= 0) return null;
  return { top, right, bottom, left, width, height };
}

function isElementSubstantiallyVisible(node, viewRect) {
  const rect = node.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const visiblePx = Math.min(rect.bottom, viewRect.bottom) - Math.max(rect.top, viewRect.top);
  const threshold = Math.min(24, Math.max(4, rect.height * 0.5));
  return visiblePx >= threshold;
}

function collectVisibleMessageMaxSeq(roomId) {
  if (!canSampleLoadedRoomDom(roomId)) return 0;
  // Pause whole-room read-cursor advancement when Web/Lite Hub stream is filtered to a subset (e.g. notices only).
  if (roomId === SUMMON_HUB_ROOM_ID && !window.SummonDesktop && (ui.hubFilter || 'all') !== 'all') return 0;
  if ($('.conversation')?.classList?.contains('is-canvas-chat-collapsed')) return 0;
  const scroller = $('.messages');
  const viewRect = resolveVisibleScrollerRect(scroller);
  if (!viewRect) return 0;
  let maxSeq = 0;
  for (const node of $$('[data-message-seq]', scroller)) {
    if (node.closest('[hidden], .focus-handoff-divider')) continue;
    const seq = Number(node.dataset.messageSeq);
    if (!Number.isSafeInteger(seq) || seq <= maxSeq) continue;
    if (isElementSubstantiallyVisible(node, viewRect)) {
      maxSeq = seq;
    }
  }
  return maxSeq;
}

function collectVisibleDeliveryResults(roomId) {
  const results = [];
  if (!canSampleLoadedRoomDom(roomId)) return results;
  const chatCollapsed = Boolean($('.conversation')?.classList?.contains('is-canvas-chat-collapsed'));
  const scrollers = [
    $('.hub-digest-host.is-open .digest-scroll'),
    !chatCollapsed ? $('.messages') : null,
  ].filter(Boolean);
  const seen = new Set();
  const pushItem = (resultId, resultRevision) => {
    const cleanId = String(resultId || '').trim();
    if (!cleanId) return;
    const rev = Number.isSafeInteger(Number(resultRevision)) && Number(resultRevision) >= 1 ? Number(resultRevision) : 1;
    const key = `${cleanId}:v${rev}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({ result_id: cleanId, result_revision: rev, room_id: roomId });
  };

  for (const scroller of scrollers) {
    const viewRect = resolveVisibleScrollerRect(scroller);
    if (!viewRect) continue;
    for (const node of $$('[data-result-id], [data-result-items]', scroller)) {
      if (node.closest('[hidden], details.bubble-fold:not([open]), details.digest-originals:not([open])')) continue;
      if (!isElementSubstantiallyVisible(node, viewRect)) continue;
      if (node.dataset.resultItems) {
        try {
          const parsed = JSON.parse(node.dataset.resultItems);
          if (Array.isArray(parsed)) {
            for (const it of parsed) {
              if (it?.result_id) pushItem(it.result_id, it.result_revision || 1);
            }
          }
        } catch {}
      }
      if (node.dataset.resultId) {
        pushItem(node.dataset.resultId, node.dataset.resultRevision || 1);
      }
    }
  }
  return results;
}

function stageVisibleDomSample(ctx, roomId) {
  if (!ctx?.valid || !canSampleLoadedRoomDom(roomId)) return false;
  const maxVisibleSeq = collectVisibleMessageMaxSeq(roomId);
  const visibleResults = collectVisibleDeliveryResults(roomId);
  const srKey = makeScopeRoomKey(ctx.scopeKey, roomId);
  const confirmedSeq = confirmedSentSeqByScopeRoom.get(srKey) || 0;
  const knownServerReadSeq = trackerByScope.get(ctx.scopeKey)?.get(roomId)?.serverReadSeq || 0;
  const confirmedResults = confirmedSentResultsByScopeRoom.get(srKey);

  const store = readPendingVisibilityStore();
  const scopeBuckets = store.scopes[ctx.scopeKey] && typeof store.scopes[ctx.scopeKey] === 'object'
    ? store.scopes[ctx.scopeKey]
    : {};
  const prevBucket = scopeBuckets[roomId];
  const bucket = {
    last_read_seq: Number.isSafeInteger(prevBucket?.last_read_seq) && prevBucket.last_read_seq > 0 ? prevBucket.last_read_seq : 0,
    results: prevBucket?.results && typeof prevBucket.results === 'object' ? { ...prevBucket.results } : {},
  };

  let stagedAny = false;
  // Never echo received shared last_read_seq back to the server: only stage actual visible sequences strictly above known server read cursor.
  if (maxVisibleSeq > Math.max(confirmedSeq, knownServerReadSeq, bucket.last_read_seq)) {
    bucket.last_read_seq = maxVisibleSeq;
    stagedAny = true;
  }
  for (const item of visibleResults) {
    const k = `${item.result_id}:v${item.result_revision}`;
    if (!confirmedResults?.has(k) && !bucket.results[k]) {
      bucket.results[k] = item;
      stagedAny = true;
    }
  }

  if (stagedAny) {
    scopeBuckets[roomId] = bucket;
    store.scopes[ctx.scopeKey] = scopeBuckets;
    savePendingVisibilityStore(store);
    clearVisibilityRetry(srKey);
  }
  lastActiveSampleRef = { scopeKey: ctx.scopeKey, nodeKey: ctx.nodeKey, roomId };
  return stagedAny;
}

function clearVisibilityRetry(srKey) {
  const rec = visibilityRetries.get(srKey);
  if (!rec) return;
  if (rec.timer) clearTimeout(rec.timer);
  visibilityRetries.delete(srKey);
}

function scheduleStationaryVisibilityRetry(ctx, roomId) {
  if (!ctx?.valid || !roomId || isLiteFreezing()) return;
  const srKey = makeScopeRoomKey(ctx.scopeKey, roomId);
  let rec = visibilityRetries.get(srKey);
  if (!rec) {
    rec = { attempts: 0, timer: null };
    visibilityRetries.set(srKey, rec);
  }
  if (rec.timer || rec.attempts >= VISIBILITY_RETRY_DELAYS_MS.length) return;
  const delay = VISIBILITY_RETRY_DELAYS_MS[rec.attempts];
  rec.attempts += 1;
  rec.timer = setTimeout(() => {
    rec.timer = null;
    if (!isScopeStillActive(ctx) || navigator.onLine === false) return;
    if (ctx.nodeKey === currentNodeKey() && !ui.protocolReady) return;
    void flushVisibilitySnapshot(roomId, { _ctx: ctx, _fromRetry: true });
  }, delay);
}

function schedulePerRoomVisibilityFlush(ctx, roomId, delayMs = VISIBILITY_DEBOUNCE_MS) {
  if (!ctx?.valid || !roomId || isLiteFreezing()) return;
  const srKey = makeScopeRoomKey(ctx.scopeKey, roomId);
  const prevTimer = roomVisibilityTimers.get(srKey);
  if (prevTimer) clearTimeout(prevTimer);
  const timer = setTimeout(() => {
    roomVisibilityTimers.delete(srKey);
    if (!isScopeStillActive(ctx)) return;
    void flushVisibilitySnapshot(roomId, { _ctx: ctx });
  }, delayMs);
  roomVisibilityTimers.set(srKey, timer);
}

export function scheduleVisibilitySnapshot(roomId = ui.roomId) {
  if (!roomId || ui.view !== 'chat' || isWindowOccluded() || isLiteFreezing()) return;
  const ctx = resolveScopeContext();
  if (!ctx.valid) return;
  const srKey = makeScopeRoomKey(ctx.scopeKey, roomId);
  const stagedNow = stageVisibleDomSample(ctx, roomId);
  if (!roomVisibilityFrames.has(srKey)) {
    const rafId = requestAnimationFrame(() => {
      roomVisibilityFrames.delete(srKey);
      if (!isScopeStillActive(ctx) || isWindowOccluded()) return;
      if (stageVisibleDomSample(ctx, roomId)) {
        schedulePerRoomVisibilityFlush(ctx, roomId, VISIBILITY_DEBOUNCE_MS);
      }
    });
    roomVisibilityFrames.set(srKey, rafId);
  }
  if (stagedNow) {
    schedulePerRoomVisibilityFlush(ctx, roomId, VISIBILITY_DEBOUNCE_MS);
    return;
  }
  if (!visibilityRetries.has(srKey)) {
    const store = readPendingVisibilityStore();
    const bucket = store.scopes[ctx.scopeKey]?.[roomId];
    const coveredSeq = Math.max(
      confirmedSentSeqByScopeRoom.get(srKey) || 0,
      trackerByScope.get(ctx.scopeKey)?.get(roomId)?.serverReadSeq || 0,
    );
    if (bucket && ((bucket.last_read_seq || 0) > coveredSeq || Object.keys(bucket.results || {}).length > 0)) {
      schedulePerRoomVisibilityFlush(ctx, roomId, VISIBILITY_DEBOUNCE_MS);
    }
  }
}

export async function flushVisibilitySnapshot(roomId = ui.roomId, options = {}) {
  if (!roomId || isLiteFreezing()) return;
  const ctx = options?._ctx || resolveScopeContext({
    nodeId: options?.nodeId,
    historyEpoch: options?.historyEpoch,
  });
  if (!ctx?.valid || !isScopeStillActive(ctx)) return;
  const srKey = makeScopeRoomKey(ctx.scopeKey, roomId);
  const pendingTimer = roomVisibilityTimers.get(srKey);
  if (pendingTimer) {
    clearTimeout(pendingTimer);
    roomVisibilityTimers.delete(srKey);
  }

  // Sample live DOM if this room is currently mounted and visible on the active node.
  if (ctx.nodeKey === currentNodeKey() && canSampleLoadedRoomDom(roomId)) {
    stageVisibleDomSample(ctx, roomId);
  }

  const existingFlight = inFlightVisibility.get(srKey);
  if (existingFlight) {
    return existingFlight;
  }

  let flushSucceeded = false;
  const runFlush = (async () => {
    const storeBefore = readPendingVisibilityStore();
    const bucket = storeBefore.scopes[ctx.scopeKey]?.[roomId];
    if (!bucket) return;

    const confirmedSeq = confirmedSentSeqByScopeRoom.get(srKey) || 0;
    const knownServerReadSeq = trackerByScope.get(ctx.scopeKey)?.get(roomId)?.serverReadSeq || 0;
    const confirmedResults = confirmedSentResultsByScopeRoom.get(srKey);

    const rawSeq = Number.isSafeInteger(bucket.last_read_seq) && bucket.last_read_seq > 0 ? bucket.last_read_seq : 0;
    const effectiveAlreadyRead = Math.max(confirmedSeq, knownServerReadSeq);
    const sendSeq = rawSeq > effectiveAlreadyRead ? rawSeq : 0;
    const allResults = Object.entries(bucket.results || {})
      .filter(([k, item]) => item && !confirmedResults?.has(k));

    if (!sendSeq && !allResults.length) {
      // Clean up already-covered entries in storage so queue does not retain stale keys.
      const cleanStore = readPendingVisibilityStore();
      if (cleanStore.scopes[ctx.scopeKey]?.[roomId]) {
        delete cleanStore.scopes[ctx.scopeKey][roomId];
        savePendingVisibilityStore(cleanStore);
      }
      clearVisibilityRetry(srKey);
      return;
    }

    if (navigator.onLine === false || (ctx.nodeKey === currentNodeKey() && !ui.protocolReady)) {
      return;
    }

    const chunkEntries = allResults.slice(0, 64);
    const chunkItems = chunkEntries.map(([, item]) => item);
    const sentResultKeys = new Set(chunkEntries.map(([k]) => k));

    try {
      const res = await api('/api/delivery/visibility', 'POST', {
        device_id: presenceDeviceId(),
        room_id: roomId,
        ...(sendSeq > 0 ? { last_read_seq: sendSeq } : {}),
        visible_results: chunkItems,
      }, { nodeId: ctx.nodeKey });

      flushSucceeded = true;
      if (!isScopeStillActive(ctx)) return;
      clearVisibilityRetry(srKey);

      const nextConfirmedSeq = Math.max(confirmedSentSeqByScopeRoom.get(srKey) || 0, sendSeq);
      if (nextConfirmedSeq > 0) confirmedSentSeqByScopeRoom.set(srKey, nextConfirmedSeq);
      if (sentResultKeys.size > 0) {
        let set = confirmedSentResultsByScopeRoom.get(srKey);
        if (!set) {
          set = new Set();
          confirmedSentResultsByScopeRoom.set(srKey, set);
        }
        for (const k of sentResultKeys) set.add(k);
      }

      if (res?.attention) {
        applyRoomAttentionFourFields(res.room_id || roomId, res.attention, {
          nodeId: ctx.nodeKey,
          scopeKey: ctx.scopeKey,
          allowCatchup: true,
        });
      }

      // Exact-coverage clearing: re-read fresh storage and clear ONLY what this POST actually covered!
      const latestStore = readPendingVisibilityStore();
      const scopeMap = latestStore.scopes[ctx.scopeKey] && typeof latestStore.scopes[ctx.scopeKey] === 'object'
        ? latestStore.scopes[ctx.scopeKey]
        : {};
      const latestBucket = scopeMap[roomId];
      if (latestBucket) {
        const latestServerRead = trackerByScope.get(ctx.scopeKey)?.get(roomId)?.serverReadSeq || 0;
        const coveredFloor = Math.max(nextConfirmedSeq, latestServerRead);
        const remainingSeq = Number.isSafeInteger(latestBucket.last_read_seq) && latestBucket.last_read_seq > coveredFloor
          ? latestBucket.last_read_seq
          : 0;
        const remainingResults = {};
        for (const [k, v] of Object.entries(latestBucket.results || {})) {
          if (!sentResultKeys.has(k)) remainingResults[k] = v;
        }
        if (remainingSeq > 0 || Object.keys(remainingResults).length > 0) {
          scopeMap[roomId] = { last_read_seq: remainingSeq, results: remainingResults };
          latestStore.scopes[ctx.scopeKey] = scopeMap;
          savePendingVisibilityStore(latestStore);
          schedulePerRoomVisibilityFlush(ctx, roomId, 120);
        } else {
          delete scopeMap[roomId];
          latestStore.scopes[ctx.scopeKey] = scopeMap;
          savePendingVisibilityStore(latestStore);
        }
      }
    } catch (error) {
      if (!isScopeStillActive(ctx)) return;
      const status = Number(error?.status) || 0;
      const permanentReject = status === 400 || status === 403 || status === 404 || status === 422;

      // Fresh-read merge on failure: never overwrite newer sequences, unconfirmed revisions, or other rooms!
      const latestStore = readPendingVisibilityStore();
      const scopeMap = latestStore.scopes[ctx.scopeKey] && typeof latestStore.scopes[ctx.scopeKey] === 'object'
        ? latestStore.scopes[ctx.scopeKey]
        : {};
      const latestBucket = scopeMap[roomId] || { last_read_seq: 0, results: {} };
      const curConfirmedSeq = Math.max(
        confirmedSentSeqByScopeRoom.get(srKey) || 0,
        trackerByScope.get(ctx.scopeKey)?.get(roomId)?.serverReadSeq || 0,
      );
      const curConfirmedResults = confirmedSentResultsByScopeRoom.get(srKey);

      if (status === 403 || status === 404) {
        delete scopeMap[roomId];
        latestStore.scopes[ctx.scopeKey] = scopeMap;
        savePendingVisibilityStore(latestStore);
        clearVisibilityRetry(srKey);
        return;
      }

      if (permanentReject) {
        if (sendSeq > 0) {
          confirmedSentSeqByScopeRoom.set(srKey, Math.max(confirmedSentSeqByScopeRoom.get(srKey) || 0, sendSeq));
        }
        if (sentResultKeys.size > 0) {
          let set = confirmedSentResultsByScopeRoom.get(srKey);
          if (!set) {
            set = new Set();
            confirmedSentResultsByScopeRoom.set(srKey, set);
          }
          for (const k of sentResultKeys) set.add(k);
        }
        const nextSeq = (latestBucket.last_read_seq || 0) > Math.max(curConfirmedSeq, sendSeq)
          ? latestBucket.last_read_seq
          : 0;
        const nextResults = {};
        for (const [k, v] of Object.entries(latestBucket.results || {})) {
          if (!sentResultKeys.has(k) && !curConfirmedResults?.has(k)) nextResults[k] = v;
        }
        clearVisibilityRetry(srKey);
        if (nextSeq > 0 || Object.keys(nextResults).length > 0) {
          scopeMap[roomId] = { last_read_seq: nextSeq, results: nextResults };
          latestStore.scopes[ctx.scopeKey] = scopeMap;
          savePendingVisibilityStore(latestStore);
          schedulePerRoomVisibilityFlush(ctx, roomId, VISIBILITY_DEBOUNCE_MS);
        } else {
          delete scopeMap[roomId];
          latestStore.scopes[ctx.scopeKey] = scopeMap;
          savePendingVisibilityStore(latestStore);
        }
        return;
      }

      const candidateSeq = Math.max(latestBucket.last_read_seq || 0, sendSeq);
      const mergedSeq = candidateSeq > curConfirmedSeq ? candidateSeq : 0;
      const mergedResults = { ...(latestBucket.results || {}) };
      for (const [k, item] of chunkEntries) {
        if (!curConfirmedResults?.has(k) && !mergedResults[k]) {
          mergedResults[k] = item;
        }
      }

      if (mergedSeq > 0 || Object.keys(mergedResults).length > 0) {
        scopeMap[roomId] = { last_read_seq: mergedSeq, results: mergedResults };
        latestStore.scopes[ctx.scopeKey] = scopeMap;
        savePendingVisibilityStore(latestStore);
        scheduleStationaryVisibilityRetry(ctx, roomId);
      } else {
        delete scopeMap[roomId];
        latestStore.scopes[ctx.scopeKey] = scopeMap;
        savePendingVisibilityStore(latestStore);
        clearVisibilityRetry(srKey);
      }
    }
  })();

  inFlightVisibility.set(srKey, runFlush);
  try {
    await runFlush;
  } finally {
    if (inFlightVisibility.get(srKey) === runFlush) {
      inFlightVisibility.delete(srKey);
    }
    if (flushSucceeded && isScopeStillActive(ctx) && navigator.onLine !== false && (ctx.nodeKey !== currentNodeKey() || ui.protocolReady)) {
      const afterStore = readPendingVisibilityStore();
      const afterBucket = afterStore.scopes[ctx.scopeKey]?.[roomId];
      const srConfirmed = Math.max(
        confirmedSentSeqByScopeRoom.get(srKey) || 0,
        trackerByScope.get(ctx.scopeKey)?.get(roomId)?.serverReadSeq || 0,
      );
      if (afterBucket && !roomVisibilityTimers.has(srKey)
          && ((afterBucket.last_read_seq || 0) > srConfirmed || Object.keys(afterBucket.results || {}).length > 0)) {
        schedulePerRoomVisibilityFlush(ctx, roomId, 120);
      }
    }
  }
}

export function flushAllPendingVisibility() {
  if (isLiteFreezing() || navigator.onLine === false || !ui.protocolReady) return;
  const ctx = resolveScopeContext();
  if (!ctx.valid) return;
  if (!isWindowOccluded() && ui.view === 'chat' && ui.roomId && canSampleLoadedRoomDom(ui.roomId)) {
    stageVisibleDomSample(ctx, ui.roomId);
  }
  const store = readPendingVisibilityStore();
  const scopeRooms = store.scopes[ctx.scopeKey];
  if (!scopeRooms || typeof scopeRooms !== 'object') return;
  for (const rid of Object.keys(scopeRooms)) {
    clearVisibilityRetry(makeScopeRoomKey(ctx.scopeKey, rid));
    void flushVisibilitySnapshot(rid, { _ctx: ctx });
  }
}

function cancelIdleGapPresence() {
  if (presenceIdleTimer) { clearTimeout(presenceIdleTimer); presenceIdleTimer = null; }
}
export function scheduleIdleGapPresence(roomId) {
  cancelIdleGapPresence();
  if (document.hidden || !ui.protocolReady) return;
  presenceIdleTimer = setTimeout(() => {
    presenceIdleTimer = null;
    if (document.hidden || !ui.protocolReady) return;
    reportPresenceTransition('idle_gap', { roomId: roomId || ui.roomId });
  }, PRESENCE_IDLE_GAP_MS);
}
export function recordRoomOpenedPresence(roomId) {
  if (!roomId) return;
  if (lastActiveSampleRef && (lastActiveSampleRef.roomId !== roomId || lastActiveSampleRef.nodeKey !== currentNodeKey())) {
    const prev = lastActiveSampleRef;
    lastActiveSampleRef = null;
    const prevCtx = resolveScopeContext({ nodeId: prev.nodeKey });
    if (prevCtx.valid && prevCtx.scopeKey === prev.scopeKey) {
      void flushVisibilitySnapshot(prev.roomId, { _ctx: prevCtx });
    }
  }
  if (composingActiveRoomId && composingActiveRoomId !== roomId) {
    reportComposingSignal(composingActiveRoomId, false);
  }
  const now = Date.now();
  const prev = Number(readRoomOpenedMap()[roomId] || 0);
  saveRoomOpenedAt(roomId, now);
  if (prev > 0 && now - prev >= PRESENCE_ROOM_REENTRY_MS) {
    reportPresenceTransition('room_entered', { roomId });
  } else {
    reportPresenceTransition('heartbeat', { roomId });
  }
  scheduleVisibilitySnapshot(roomId);
}
export function handleWindowPresenceChange(visible) {
  const now = Date.now();
  if (!visible) {
    cancelIdleGapPresence();
    reportComposingSignal(composingActiveRoomId, false);
    try { localStorage.setItem(PRESENCE_HIDDEN_KEY, String(now)); } catch {}
    reportPresenceTransition('hidden', { composing: false });
    return;
  }
  let hiddenAt = 0;
  try { hiddenAt = Number(localStorage.getItem(PRESENCE_HIDDEN_KEY) || 0); } catch {}
  if (hiddenAt > 0 && now - hiddenAt >= PRESENCE_AWAY_RETURN_MS && now - presenceLastFocusReturnAt >= 30_000) {
    presenceLastFocusReturnAt = now;
    reportPresenceTransition('focus_return', { roomId: ui.roomId });
  } else {
    reportPresenceTransition('heartbeat', { roomId: ui.roomId });
  }
}

let lastPresenceActive;
function syncWindowActivity() {
  const focusedNow = isPresenceWindowFocused();
  const occludedNow = isWindowOccluded();
  const wasOccluded = lastWindowOccluded;
  lastWindowOccluded = occludedNow;
  document.documentElement.classList.toggle('summon-inactive', !focusedNow);
  document.documentElement.classList.toggle('summon-occluded', occludedNow);
  // Keep avatars 100% animated whenever the window is visible (even unfocused!);
  // pause only when genuinely occluded (minimized to taskbar, hidden in tray, or background browser tab).
  window.SummonAvatars?.setActive?.(!occludedNow);
  if (!wasOccluded && occludedNow && lastActiveSampleRef) {
    const prev = lastActiveSampleRef;
    const prevCtx = resolveScopeContext({ nodeId: prev.nodeKey });
    if (prevCtx.valid && prevCtx.scopeKey === prev.scopeKey) {
      void flushVisibilitySnapshot(prev.roomId, { _ctx: prevCtx });
    }
  }
  if (wasOccluded && !occludedNow && ui.view === 'chat' && ui.roomId) {
    scheduleVisibilitySnapshot(ui.roomId);
  }
  if (focusedNow !== lastPresenceActive) {
    lastPresenceActive = focusedNow;
    if (focusedNow) {
      tickLiveWorkTimers();
      syncActiveView();
      presenceLastInteractionAt = Date.now();
      presenceReportedIdle = false;
    } else {
      presenceReportedIdle = true;
    }
    handleWindowPresenceChange(focusedNow);
  }
}

function onPresenceHeartbeat() {
  if (!ui.protocolReady || navigator.onLine === false) return;
  if (isPresenceActivelyViewing()) {
    presenceReportedIdle = false;
    reportPresenceTransition('heartbeat', { roomId: ui.roomId });
  } else if (!presenceReportedIdle) {
    presenceReportedIdle = true;
    reportPresenceTransition('hidden');
  }
}

export function installPresence() {
  lastPresenceActive = isPresenceWindowFocused();
  setInterval(onPresenceHeartbeat, 30000);
  document.addEventListener('toggle', event => {
    if (event.target?.matches?.('details.bubble-fold, details.digest-originals') && event.target.open && ui.roomId) {
      scheduleVisibilitySnapshot(ui.roomId);
    }
  }, true);
  document.addEventListener('close', () => {
    if (ui.view === 'chat' && ui.roomId && !isChatSurfaceBlocked()) {
      scheduleVisibilitySnapshot(ui.roomId);
    }
  }, true);
  if (typeof MutationObserver === 'function') {
    const lightbox = $('#lightbox');
    if (lightbox) {
      new MutationObserver(() => {
        if (lightbox.hidden && ui.view === 'chat' && ui.roomId && !isChatSurfaceBlocked()) {
          scheduleVisibilitySnapshot(ui.roomId);
        }
      }).observe(lightbox, { attributes: true, attributeFilter: ['hidden'] });
    }
    const appShell = $('.app-shell');
    if (appShell) {
      new MutationObserver(() => {
        if (!appShell.inert && ui.view === 'chat' && ui.roomId && !isChatSurfaceBlocked()) {
          scheduleVisibilitySnapshot(ui.roomId);
        }
      }).observe(appShell, { attributes: true, attributeFilter: ['inert'] });
    }
  }
  document.addEventListener('input', event => {
    notePresenceInteraction();
    if (event.target?.id === 'message-input') cancelIdleGapPresence();
  });
  for (const evt of ['pointerdown', 'keydown', 'wheel', 'touchstart', 'pointermove']) {
    window.addEventListener(evt, notePresenceInteraction, { passive: true });
  }
  window.addEventListener('blur', syncWindowActivity);
  window.addEventListener('focus', syncWindowActivity);
  document.addEventListener('visibilitychange', syncWindowActivity);
  window.SummonDesktop?.onWindowActive?.(active => { desktopWindowActive = Boolean(active); syncWindowActivity(); });
  window.SummonDesktop?.onWindowOccluded?.(occluded => { desktopWindowOccluded = Boolean(occluded); syncWindowActivity(); });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      syncActiveView();
    } else {
      if (lastActiveSampleRef) {
        const prev = lastActiveSampleRef;
        const prevCtx = resolveScopeContext({ nodeId: prev.nodeKey });
        if (prevCtx.valid && prevCtx.scopeKey === prev.scopeKey) {
          void flushVisibilitySnapshot(prev.roomId, { _ctx: prevCtx });
        }
      }
      persistClientSession();
    }
  });
  window.addEventListener('pagehide', () => {
    if (lastActiveSampleRef) {
      const prev = lastActiveSampleRef;
      const prevCtx = resolveScopeContext({ nodeId: prev.nodeKey });
      if (prevCtx.valid && prevCtx.scopeKey === prev.scopeKey) {
        void flushVisibilitySnapshot(prev.roomId, { _ctx: prevCtx });
      }
    }
  });
  syncWindowActivity();
}
