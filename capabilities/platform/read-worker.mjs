import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { DatabaseSync } from 'node:sqlite';
import { rowMessage } from '../chatroom/message-data.mjs';
import { beforeCutoff } from './cognition-cutoff.mjs';
import {
  buildFtsTokens,
  claimRecords,
  decisionRecords,
  openQuestionRecords,
  workCaseRecords,
} from './cognition-evidence.mjs';
import { resolveGoalOrigins } from './cognition-origin.mjs';
import { backlinkRefKey, findCandidateVisualShelves } from './visual-shelf.mjs';

function buildFtsMatchExpr(query) {
  const tokens = [...new Set(
    buildFtsTokens(query)
      .split(/\s+/)
      .map(t => t.replace(/["'*():^]/g, '').trim())
      .filter(t => t.length >= 2),
  )];
  if (!tokens.length) return '';
  return tokens.map(t => `"${t}"`).join(' OR ');
}

function collectFtsRanksFromDb(db, query) {
  const ranks = [];
  if (!query || !db) return { ranks, ftsError: null };
  const matchExpr = buildFtsMatchExpr(query);
  if (!matchExpr) return { ranks, ftsError: null };
  try {
    const stmt = db.prepare(
      `SELECT record_id, record_kind, bm25(cognition_fts) AS rank
       FROM cognition_fts
       WHERE cognition_fts MATCH ? AND record_kind IN (?, ?)
       ORDER BY rank LIMIT ? OFFSET ?`,
    );
    const seen = new Set();
    const batchSize = 100;
    const maxBatches = 15;
    let globalIdx = 0;
    for (let b = 0; b < maxBatches; b++) {
      const hits = stmt.all(matchExpr, claimRecords, workCaseRecords, batchSize, b * batchSize);
      if (!hits.length) break;
      for (const hit of hits) {
        const k = `${hit.record_kind}:${hit.record_id}`;
        if (!seen.has(k)) {
          seen.add(k);
          ranks.push([k, Math.max(0.15, 1 - globalIdx * 0.008)]);
        }
        globalIdx++;
      }
      if (hits.length < batchSize) break;
    }
    return { ranks, ftsError: null };
  } catch (error) {
    const msg = String(error?.message || error || 'fts_query_error');
    if (/no such table:\s*cognition_fts/i.test(msg)) return { ranks, ftsError: null };
    return { ranks, ftsError: msg };
  }
}

/**
 * Lossless data-only prefilter for claims and work cases (ZERO permission decisions).
 * Returns a strict superset of every claim/workCase (and optionally preferences) that
 * resolveForQuery, resolveEffectiveInstructions, resolvePreferences, and findResourceBacklinks
 * can possibly keep, keeping IPC payloads and main-thread loops O(candidates).
 */
function scanSearchCandidatesFromDb(db, {
  roomId = null,
  goalId = null,
  query = '',
  capabilityTags = [],
  asOfMs = null,
  exactKeys = null,
  includePreferences = false,
} = {}) {
  const nowMs = asOfMs ?? Date.now();
  const queryLower = String(query || '').toLowerCase();
  const tagSet = new Set((Array.isArray(capabilityTags) ? capabilityTags : []).map(t => String(t || '').toLowerCase()).filter(Boolean));
  const { ranks: ftsRanks, ftsError } = collectFtsRanksFromDb(db, query);
  const ftsKeySet = new Set(ftsRanks.map(([k]) => k));

  const claims = [];
  const preferenceClaims = includePreferences ? [] : null;
  const claimRows = db.prepare(
    `SELECT data FROM records WHERE kind=? AND json_extract(data,'$.status')='active' ORDER BY created_at, rowid`,
  ).all(claimRecords);
  for (const row of claimRows) {
    const c = JSON.parse(row.data);
    if (!c || c.status !== 'active') continue;
    if (!beforeCutoff(c.learned_at || c.created_at, asOfMs)) continue;
    if (c.valid_until && Date.parse(c.valid_until) <= nowMs) continue;
    if (includePreferences && c.claim_type === 'preference' && (!c.valid_from || Date.parse(c.valid_from) <= nowMs)) {
      preferenceClaims.push(c);
    }
    const srcRoom = c.source_room_id || (c.scope?.kind === 'room' ? c.scope.id : null);
    const sameRoom = Boolean(roomId && srcRoom === roomId);
    const sameGoal = Boolean(goalId && c.scope?.kind === 'goal' && c.scope.id === goalId);
    const isRelevantInstruction = c.claim_type === 'instruction' && (
      c.scope?.kind === 'global'
      || c.scope?.kind === 'project'
      || (c.scope?.kind === 'room' && Boolean(roomId && c.scope.id === roomId))
      || sameGoal
    );
    const ftsHit = ftsKeySet.has(`${claimRecords}:${c.id}`);
    const tagHit = tagSet.size > 0 && Array.isArray(c.capability_tags)
      && c.capability_tags.some(t => tagSet.has(String(t || '').toLowerCase()));
    const subjHit = Boolean(queryLower && c.subject && queryLower.includes(c.subject.toLowerCase()));
    const sameRoomCounter = sameRoom && c.claim_type === 'counterexample';
    if (isRelevantInstruction || ftsHit || tagHit || subjHit || sameRoomCounter) {
      claims.push(c);
    }
  }

  const hasExactKeys = exactKeys instanceof Set && exactKeys.size > 0;
  const workCases = [];
  const caseRows = db.prepare(
    `SELECT data FROM records WHERE kind=? ORDER BY created_at, rowid`,
  ).all(workCaseRecords);
  for (const row of caseRows) {
    const wc = JSON.parse(row.data);
    if (!wc || wc.deleted) continue;
    let backlinkHit = false;
    if (hasExactKeys) {
      outer: for (const t of (wc.turns || [])) {
        for (const art of (t.artifacts || [])) {
          if (art && typeof art === 'object') {
            const k = art.kind === 'workspace_file' && art.workspace_id && art.path
              ? `workspace_file:${art.workspace_id}:${String(art.path).replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase()}`
              : (art.id ? `${art.kind || 'file'}:${art.id}` : '');
            if (k && exactKeys.has(k)) {
              backlinkHit = true;
              break outer;
            }
          }
        }
      }
    }
    if (backlinkHit) {
      workCases.push(wc);
      continue;
    }
    if (!beforeCutoff(wc.created_at, asOfMs)) continue;
    const sameGoal = Boolean(goalId && wc.goal_id === goalId);
    const ftsHit = ftsKeySet.has(`${workCaseRecords}:${wc.id}`);
    const tagHit = tagSet.size > 0 && Array.isArray(wc.capability_tags)
      && wc.capability_tags.some(t => tagSet.has(String(t || '').toLowerCase()));
    const titleHit = Boolean(queryLower && wc.title && wc.title.toLowerCase().includes(queryLower));
    if (sameGoal || ftsHit || tagHit || titleHit) {
      workCases.push(wc);
    }
  }

  return { ftsRanks, ftsError, claims, preferenceClaims, workCases };
}

/**
 * Pure read-only SQLite data collection for worker packet assembly and origin pagination.
 * Performs ZERO permission checks and ZERO mutations; the main thread applies the single
 * authoritative visibility/access checks on the returned candidate set.
 */
export function collectPacketDbDataSync(db, params = {}) {
  const {
    roomId = null,
    canReadRoom = false,
    actorIsUser = true,
    userName = '用户',
    task = null,
    session = null,
    asOfMs = null,
    includeSearch = true,
    includeDecisions = true,
    includeBacklinks = true,
  } = params;

  let originResolution = null;
  if (canReadRoom && roomId) {
    const rows = db.prepare(
      `SELECT rowid AS sequence, data FROM records
       WHERE kind='messages' AND json_extract(data,'$.roomId')=?
       ORDER BY created_at, rowid`,
    ).all(roomId);
    const messages = [];
    for (const row of rows) {
      const msg = rowMessage(row, userName);
      if (!msg) continue;
      if (!actorIsUser && msg.card?.private_to_user) continue;
      messages.push(msg);
    }
    originResolution = resolveGoalOrigins(null, {
      roomId,
      originMessageId: task?.origin_message_id || session?.origin_message_id || null,
      triggerMessageId: session?.trigger_message_id || task?.trigger_message_id || session?.origin_message_id || null,
      task,
      session,
      asOfMs,
      messages,
    });
  }

  let ftsRanks = null;
  let ftsError = null;
  let claims = null;
  let workCases = null;
  let roomDecisions = null;
  let roomOpenQuestions = null;
  let candidateVisualShelves = null;

  if (includeSearch || includeBacklinks) {
    const windowMsgs = originResolution?.window_messages || [];
    const exactKeys = new Set();
    for (const ref of (Array.isArray(session?.resource_refs) ? session.resource_refs : [])) {
      const k = backlinkRefKey(ref);
      if (k) exactKeys.add(k);
    }
    for (const m of windowMsgs) {
      if (!Array.isArray(m?.attachments)) continue;
      for (const att of m.attachments) {
        if (att?.id) exactKeys.add(`file:${att.id}`);
      }
    }

    if (includeSearch) {
      let lastUserText = '';
      for (let i = windowMsgs.length - 1; i >= 0; i--) {
        const m = windowMsgs[i];
        if (m?.senderId === 'user') {
          lastUserText = m.content && m.details ? `${m.content}\n\n${m.details}` : (m.content || m.details || '');
          break;
        }
      }
      const queryText = [task?.title, task?.done_criteria, session?.work_summary, lastUserText].filter(Boolean).join(' ');
      const scanned = scanSearchCandidatesFromDb(db, {
        roomId,
        goalId: task?.id || null,
        query: queryText,
        capabilityTags: Array.isArray(task?.capability_tags) ? task.capability_tags : [],
        asOfMs,
        exactKeys: includeBacklinks ? exactKeys : null,
      });
      ftsRanks = scanned.ftsRanks;
      ftsError = scanned.ftsError;
      claims = scanned.claims;
      workCases = scanned.workCases;
    } else if (includeBacklinks && exactKeys.size > 0) {
      const scanned = scanSearchCandidatesFromDb(db, { roomId, goalId: null, query: '', asOfMs, exactKeys });
      workCases = scanned.workCases;
    } else {
      workCases = [];
    }

    if (includeBacklinks && exactKeys.size > 0) {
      const allShelves = db.prepare(
        `SELECT data FROM records WHERE kind='visual-shelf' ORDER BY created_at, rowid`,
      ).all().map(r => JSON.parse(r.data));
      candidateVisualShelves = findCandidateVisualShelves(db, allShelves, exactKeys);
    } else if (includeBacklinks) {
      candidateVisualShelves = [];
    }
  }

  if (includeDecisions && roomId) {
    roomDecisions = db.prepare(
      `SELECT data FROM records WHERE kind=? AND json_extract(data,'$.room_id')=? ORDER BY created_at DESC`,
    ).all(decisionRecords, roomId).map(r => JSON.parse(r.data));
    roomOpenQuestions = db.prepare(
      `SELECT data FROM records WHERE kind=? AND json_extract(data,'$.room_id')=? AND json_extract(data,'$.status') IN ('open','waiting')`,
    ).all(openQuestionRecords, roomId).map(r => JSON.parse(r.data));
  }

  return {
    originResolution,
    ftsRanks,
    ftsError,
    claims,
    workCases,
    roomDecisions,
    roomOpenQuestions,
    candidateVisualShelves,
  };
}

export function collectSearchDbDataSync(db, params = {}) {
  return scanSearchCandidatesFromDb(db, {
    roomId: params.roomId || null,
    goalId: params.goalId || null,
    query: params.query || '',
    capabilityTags: Array.isArray(params.capabilityTags) ? params.capabilityTags : [],
    asOfMs: params.asOfMs ?? null,
    exactKeys: null,
    includePreferences: Boolean(params.includePreferences),
  });
}

if (!isMainThread && parentPort) {
  let db = null;
  const openDb = () => {
    if (db) return db;
    const next = new DatabaseSync(workerData.dbPath, { readOnly: true });
    next.exec('PRAGMA busy_timeout=5000; PRAGMA query_only=ON; PRAGMA cache_size=-16000; PRAGMA temp_store=MEMORY;');
    db = next;
    return db;
  };
  parentPort.on('message', msg => {
    if (!msg || typeof msg.id !== 'number') return;
    if (msg.op === 'close') {
      try { db?.close(); } catch {}
      db = null;
      parentPort.postMessage({ id: msg.id, ok: true });
      return;
    }
    try {
      const handle = openDb();
      if (msg.op === 'packet_db_data') {
        const result = collectPacketDbDataSync(handle, msg.params || {});
        parentPort.postMessage({ id: msg.id, ok: true, result });
        return;
      }
      if (msg.op === 'search_db_data') {
        const result = collectSearchDbDataSync(handle, msg.params || {});
        parentPort.postMessage({ id: msg.id, ok: true, result });
        return;
      }
      parentPort.postMessage({ id: msg.id, ok: false, error: `Unknown read-worker op: ${msg.op}` });
    } catch (error) {
      parentPort.postMessage({ id: msg.id, ok: false, error: String(error?.message || error) });
    }
  });
}

/**
 * Single stateless read-only SQLite worker with isolated per-request execution:
 * - Dispatches one active query at a time while holding waiting callers in a local FIFO queue.
 * - Cancelling a queued request removes it cleanly before it ever touches SQLite.
 * - Timing out the active query terminates & recycles the worker ONLY for that active request,
 *   then immediately resumes queued callers on a fresh worker (zero collateral blast).
 */
export class PlatformReadWorker {
  constructor({ dbPath } = {}) {
    this.dbPath = typeof dbPath === 'string' && dbPath && dbPath !== ':memory:' ? dbPath : null;
    this.worker = null;
    this.nextId = 1;
    this.active = null;
    this.queue = [];
    this.closed = false;
  }

  #clearActiveTimers(req) {
    if (!req) return;
    if (req.timer) {
      clearTimeout(req.timer);
      req.timer = null;
    }
    if (req.signal && req.onAbort) {
      req.signal.removeEventListener('abort', req.onAbort);
      req.onAbort = null;
    }
  }

  #terminateWorker() {
    const stale = this.worker;
    this.worker = null;
    if (stale) {
      try { void stale.terminate(); } catch {}
    }
  }

  #ensureWorker() {
    if (this.closed || !this.dbPath) return null;
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('./read-worker.mjs', import.meta.url), {
      workerData: { dbPath: this.dbPath },
    });
    worker.unref();
    worker.on('message', msg => {
      if (this.worker !== worker) return;
      const req = this.active;
      if (!req || msg?.id !== req.id) return;
      this.active = null;
      this.#clearActiveTimers(req);
      if (!req.settled) {
        req.settled = true;
        if (msg.ok) req.resolve(msg.result);
        else req.reject(Object.assign(new Error(msg.error || 'Read worker query failed'), { code: 'read_worker_query_error' }));
      }
      this.#drain();
    });
    worker.on('error', err => {
      if (this.worker !== worker) return;
      this.worker = null;
      const req = this.active;
      this.active = null;
      this.#clearActiveTimers(req);
      if (req && !req.settled) {
        req.settled = true;
        req.reject(Object.assign(err || new Error('Read worker error'), { code: 'read_worker_crashed' }));
      }
      this.#drain();
    });
    worker.on('exit', code => {
      if (this.worker !== worker) return;
      this.worker = null;
      const req = this.active;
      this.active = null;
      this.#clearActiveTimers(req);
      if (req && !req.settled) {
        req.settled = true;
        req.reject(Object.assign(new Error(`Read worker exited (${code})`), { code: 'read_worker_exited' }));
      }
      this.#drain();
    });
    this.worker = worker;
    return worker;
  }

  #drain() {
    if (this.closed || this.active) return;
    while (this.queue.length) {
      const next = this.queue.shift();
      if (!next || next.settled) continue;
      if (next.signal?.aborted) {
        next.settled = true;
        this.#clearActiveTimers(next);
        next.reject(next.signal.reason || Object.assign(new Error('Aborted'), { code: 'execution_interrupted', status: 409 }));
        continue;
      }
      const worker = this.#ensureWorker();
      if (!worker) {
        next.settled = true;
        this.#clearActiveTimers(next);
        next.resolve(null);
        continue;
      }
      this.active = next;
      next.timer = setTimeout(() => {
        if (this.active !== next) return;
        this.active = null;
        this.#clearActiveTimers(next);
        // Terminate the stuck worker so the runaway scan stops immediately,
        // reject ONLY this timed-out request, and resume remaining queued callers on a fresh worker!
        this.#terminateWorker();
        if (!next.settled) {
          next.settled = true;
          next.reject(Object.assign(new Error('Read worker timed out'), { code: 'read_worker_timeout', status: 504 }));
        }
        this.#drain();
      }, next.timeoutMs);
      next.timer.unref?.();
      try {
        worker.postMessage({ id: next.id, op: next.op, params: next.params });
      } catch (error) {
        this.active = null;
        this.#clearActiveTimers(next);
        if (!next.settled) {
          next.settled = true;
          next.reject(Object.assign(error, { code: 'read_worker_crashed' }));
        }
        this.#terminateWorker();
        continue;
      }
      return;
    }
  }

  #enqueue(op, params, { signal = null, timeoutMs = 60_000 } = {}) {
    if (this.closed) return Promise.reject(Object.assign(new Error('Read worker closed'), { code: 'read_worker_closed', status: 503 }));
    if (!this.dbPath) return Promise.resolve(null);
    if (signal?.aborted) {
      return Promise.reject(signal.reason || Object.assign(new Error('Aborted'), { code: 'execution_interrupted', status: 409 }));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const req = { id, op, params, signal, timeoutMs, resolve, reject, timer: null, onAbort: null, settled: false };
      if (signal) {
        req.onAbort = () => {
          if (req.settled) return;
          req.settled = true;
          this.#clearActiveTimers(req);
          if (this.active === req) {
            // Active request cancelled: terminate the worker so the cancelled SQL scan stops immediately,
            // then continue draining queued callers cleanly.
            this.active = null;
            this.#terminateWorker();
            this.#drain();
          } else {
            const idx = this.queue.indexOf(req);
            if (idx >= 0) this.queue.splice(idx, 1);
          }
          reject(signal.reason || Object.assign(new Error('Aborted'), { code: 'execution_interrupted', status: 409 }));
        };
        signal.addEventListener('abort', req.onAbort, { once: true });
      }
      this.queue.push(req);
      this.#drain();
    });
  }

  async #runWithRecovery(op, params, options = {}) {
    try {
      return await this.#enqueue(op, params, options);
    } catch (error) {
      if (options.signal?.aborted || this.closed) throw error;
      if (['read_worker_crashed', 'read_worker_exited'].includes(error?.code)) {
        return await this.#enqueue(op, params, options);
      }
      throw error;
    }
  }

  collectPacketDbData(params, options = {}) {
    return this.#runWithRecovery('packet_db_data', params, options);
  }

  collectSearchDbData(params, options = {}) {
    return this.#runWithRecovery('search_db_data', params, options);
  }

  async close() {
    this.closed = true;
    const err = Object.assign(new Error('Read worker closed'), { code: 'read_worker_closed', status: 503 });
    const active = this.active;
    this.active = null;
    if (active) {
      this.#clearActiveTimers(active);
      if (!active.settled) {
        active.settled = true;
        active.reject(err);
      }
    }
    const waiting = this.queue.splice(0, this.queue.length);
    for (const req of waiting) {
      this.#clearActiveTimers(req);
      if (!req.settled) {
        req.settled = true;
        req.reject(err);
      }
    }
    this.#terminateWorker();
  }
}
