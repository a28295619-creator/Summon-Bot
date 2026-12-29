export const claimRecords = 'cognition-claims';
export const workCaseRecords = 'work-cases';
export const openQuestionRecords = 'open-questions';
export const decisionRecords = 'cognition-decisions';
export const mandateRecords = 'platform-mandates';
export const deliveryResultRecords = 'delivery-results';
export const subscriptionRecords = 'external-subscriptions';
export const gateVerificationCacheRecords = 'gate-release-cache';
export const followUpActionRecords = 'cognition-actions';
export const cursorRecords = 'cognition-cursors';
export const discoverySignalRecords = 'discovery-signals';
export const experimentRecords = 'autonomous-experiments';

export const CLAIM_TYPES = Object.freeze(['instruction', 'fact', 'preference', 'hypothesis', 'counterexample']);
export const CLAIM_STATUSES = Object.freeze(['active', 'superseded', 'revoked', 'expired']);
export const MANDATE_STATUSES = Object.freeze(['draft', 'active', 'paused', 'revoked', 'expired']);
export const INDEPENDENT_EVIDENCE_KINDS = Object.freeze([
  'user_message',
  'user_action',
  'external_event',
  'tool_result',
  'test_result',
  'engine_receipt',
]);

const SECRET_RE = [
  /\b(?:Bearer|Basic)\s+[^\s,"'\\}]{8,}/gi,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  /\b(?:sk-|xai-|ghp_|gho_|AIza|AKIA|xox[baprs]-)[A-Za-z0-9_-]{12,}\b/g,
  /-----BEGIN\s+(?:RSA\s+|EC\s+|OPENSSH\s+)?PRIVATE\s+KEY-----/gi,
  /(["']?(?:access_token|refresh_token|api_key|apiKey|password|passwd|secret|cookie|private_key|authorization)["']?\s*[:=]\s*["']?)[^\s,"'\\}]{6,}/gi,
];

export function redactText(raw) {
  if (typeof raw !== 'string') return '';
  let text = raw.replace(/\r\n/g, '\n').trim();
  for (const re of SECRET_RE) {
    text = text.replace(re, '$1[redacted]');
  }
  return text;
}

export function cleanShort(raw) {
  return redactText(raw).replace(/\s+/g, ' ').trim();
}

/** Generate space-separated character bigrams for non-space-delimited scripts (Unicode Lo) + whitespace tokens so SQLite FTS5 unicode61 matches all scripts cleanly without language-specific rules. */
export function buildFtsTokens(text) {
  const clean = redactText(String(text || '')).toLowerCase();
  if (!clean) return '';
  const parts = [clean];
  const unspacedRuns = clean.match(/\p{Lo}{2,}/gu) || [];
  const bigrams = new Set();
  for (const run of unspacedRuns) {
    for (let i = 0; i < run.length - 1; i++) {
      bigrams.add(run.slice(i, i + 2));
    }
  }
  if (bigrams.size) parts.push([...bigrams].join(' '));
  return parts.join(' ');
}

export const READONLY_LOOKUP_TOOLS = Object.freeze(['read', 'find']);
export const DERIVED_DISCOVERY_SIGNAL_TYPES = Object.freeze([
  'cognition_claim',
  'counterexample_claim',
  'claim_updated',
  'open_question',
]);

export function validIsoTimestamp(...candidates) {
  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (trimmed && Number.isFinite(Date.parse(trimmed))) return trimmed;
  }
  return null;
}

export function evidenceIdentityKey(item) {
  if (!item || typeof item !== 'object') return null;
  if (typeof item.canonical_ref === 'string' && item.canonical_ref.trim()) return item.canonical_ref.trim();
  const kind = String(item.source_kind || item.kind || '').trim();
  const id = String(item.source_id || item.id || '').trim();
  if (!kind || !id) return null;
  if (kind === 'user_message') return `messages:${id}`;
  return `${kind}:${id}`;
}

function latestWorkCaseObservedAt(wc) {
  let latest = null;
  let latestMs = -Infinity;
  const consider = ts => {
    const valid = validIsoTimestamp(ts);
    if (!valid) return;
    const ms = Date.parse(valid);
    if (ms > latestMs) {
      latestMs = ms;
      latest = valid;
    }
  };
  for (const t of (Array.isArray(wc?.turns) ? wc.turns : [])) consider(t?.recorded_at);
  for (const f of (Array.isArray(wc?.user_feedback) ? wc.user_feedback : [])) consider(f?.observed_at);
  consider(wc?.archived_at);
  if (latest) return latest;
  return validIsoTimestamp(wc?.created_at, wc?.createdAt);
}

function resolveUserMessageRecord(msg, sourceKind) {
  const observedAt = validIsoTimestamp(msg.createdAt, msg.created_at);
  const canonicalRef = `messages:${msg.id}`;
  if (msg.senderId !== 'user') {
    return {
      found: true,
      verified: false,
      independent: false,
      reason: 'non_user_message',
      actual_sender: msg.senderId || 'unknown',
      source_kind: sourceKind,
      source_id: msg.id,
      canonical_ref: canonicalRef,
      observed_at: observedAt,
      room_id: msg.roomId || null,
    };
  }
  if (msg.delegatedBy) {
    return {
      found: true,
      verified: false,
      independent: false,
      reason: 'delegated_user_message',
      actual_sender: msg.senderId,
      delegated_by: msg.delegatedBy,
      source_kind: sourceKind,
      source_id: msg.id,
      canonical_ref: canonicalRef,
      observed_at: observedAt,
      room_id: msg.roomId || null,
    };
  }
  return {
    found: true,
    verified: true,
    independent: true,
    source_kind: sourceKind,
    source_id: msg.id,
    canonical_ref: canonicalRef,
    observed_at: observedAt,
    actor: { kind: 'user', id: 'user' },
    room_id: msg.roomId || null,
  };
}

function resolveExecutedToolEvidence(executedToolCalls, sourceKind, sid, nowIso) {
  if (!executedToolCalls) return null;
  if (executedToolCalls instanceof Map) {
    if (!executedToolCalls.has(sid)) return null;
    const info = executedToolCalls.get(sid) || {};
    const toolName = String(info.toolName || info.tool_name || '').trim();
    const canonicalRef = `aux-tool:${info.canonicalId || info.canonical_id || sid}`;
    const observedAt = validIsoTimestamp(info.executedAt, info.executed_at) || nowIso;
    if (READONLY_LOOKUP_TOOLS.includes(toolName)) {
      return {
        found: true,
        verified: false,
        independent: false,
        reason: 'readonly_lookup_not_independent_evidence',
        tool_name: toolName,
        source_kind: sourceKind,
        source_id: sid,
        canonical_ref: canonicalRef,
        observed_at: observedAt,
      };
    }
    return {
      found: true,
      verified: true,
      independent: true,
      source_kind: sourceKind,
      source_id: sid,
      canonical_ref: canonicalRef,
      observed_at: observedAt,
      ...(toolName ? { tool_name: toolName } : {}),
    };
  }
  if (typeof executedToolCalls.has === 'function' && executedToolCalls.has(sid)) {
    return {
      found: true,
      verified: true,
      independent: true,
      source_kind: sourceKind,
      source_id: sid,
      canonical_ref: `aux-tool:${sid}`,
      observed_at: nowIso,
    };
  }
  return null;
}

function resolveUserActionEvidence(store, sid, nowIso) {
  const ideaPrefix = sid.match(/^idea_(adopt|dismiss|snooze):(.+)$/);
  const idea = store.get('platform-ideas', ideaPrefix ? ideaPrefix[2] : sid);
  if (idea) {
    const isUserAct = idea.status !== 'open'
      && idea.dismiss_source !== 'system_cleanup'
      && (idea.acted_by?.kind === 'user' || (!idea.acted_by && idea.dismiss_source === 'user'));
    const observedAt = validIsoTimestamp(idea.acted_at, idea.updated_at, idea.created_at, idea.createdAt);
    if (!isUserAct) {
      return {
        found: true, verified: false, independent: false, reason: 'non_user_action',
        source_kind: 'user_action', source_id: sid, canonical_ref: `platform-ideas:${idea.id}`,
        observed_at: observedAt, room_id: idea.room_id || null,
      };
    }
    if (idea.status === 'adopted' && idea.dispatched_message_id) {
      const dispatched = store.get('messages', idea.dispatched_message_id);
      if (dispatched) return resolveUserMessageRecord(dispatched, 'user_action');
    }
    return {
      found: true, verified: true, independent: true,
      source_kind: 'user_action', source_id: sid,
      canonical_ref: `platform-ideas:${idea.id}:action:${idea.status}`,
      observed_at: observedAt, actor: idea.acted_by || { kind: 'user', id: 'user' },
      room_id: idea.room_id || null,
    };
  }
  const dr = store.get('delivery-results', sid);
  if (dr) {
    // Displaying a delivery card is NOT a user adoption/rejection action; require explicit user confirmation/state.
    const hasUserConfirmation = Boolean(
      dr.confirmed_at || ['adopted', 'rejected', 'needs_revision'].includes(dr.adopted_state),
    );
    const observedAt = validIsoTimestamp(dr.confirmed_at, dr.generated_at, dr.updated_at, dr.created_at, dr.createdAt);
    if (!hasUserConfirmation) {
      return {
        found: true, verified: false, independent: false, reason: 'non_user_action',
        source_kind: 'user_action', source_id: dr.id, canonical_ref: `delivery-results:${dr.id}:generated`,
        observed_at: observedAt, room_id: dr.room_id || null,
      };
    }
    if (dr.user_message_id) {
      const underlyingMsg = store.get('messages', dr.user_message_id);
      if (underlyingMsg) return resolveUserMessageRecord(underlyingMsg, 'user_action');
    }
    return {
      found: true, verified: true, independent: true,
      source_kind: 'user_action', source_id: dr.id,
      canonical_ref: `delivery-results:${dr.id}:user_action:${dr.adopted_state || 'confirmed'}`,
      observed_at: validIsoTimestamp(dr.confirmed_at, dr.updated_at, dr.created_at, dr.createdAt),
      actor: { kind: 'user', id: dr.user_id || 'user' },
      room_id: dr.room_id || null,
    };
  }
  const mandate = store.get('platform-mandates', sid);
  if (mandate) {
    const isUserAct = mandate.status !== 'draft'
      && (mandate.confirmed_by?.kind === 'user' || mandate.paused_by?.kind === 'user' || mandate.revoked_by?.kind === 'user'
        || Boolean(mandate.confirmed_at || mandate.paused_at || mandate.revoked_at));
    const observedAt = validIsoTimestamp(mandate.revoked_at, mandate.paused_at, mandate.confirmed_at, mandate.updated_at, mandate.created_at, mandate.createdAt);
    if (!isUserAct) {
      return {
        found: true, verified: false, independent: false, reason: 'non_user_action',
        source_kind: 'user_action', source_id: mandate.id, canonical_ref: `platform-mandates:${mandate.id}`,
        observed_at: observedAt, room_id: mandate.room_id || null,
      };
    }
    if (mandate.status === 'active' && mandate.confirmed_message_id) {
      const underlyingMsg = store.get('messages', mandate.confirmed_message_id);
      if (underlyingMsg) return resolveUserMessageRecord(underlyingMsg, 'user_action');
    }
    return {
      found: true, verified: true, independent: true,
      source_kind: 'user_action', source_id: mandate.id,
      canonical_ref: `platform-mandates:${mandate.id}:v${mandate.version || 1}:${mandate.status}`,
      observed_at: observedAt, actor: { kind: 'user', id: 'user' },
      room_id: mandate.room_id || null,
    };
  }
  const msg = store.get('messages', sid);
  if (msg) return resolveUserMessageRecord(msg, 'user_action');
  const tension = store.get('attention-field', sid);
  if (tension) {
    const isUserAct = ['dismissed', 'resolved'].includes(tension.status)
      && (tension.resolved_by?.kind === 'user' || tension.dismiss_source === 'user');
    const observedAt = validIsoTimestamp(tension.resolved_at, tension.last_evidence_at, tension.created_at, tension.createdAt);
    if (!isUserAct) {
      return {
        found: true, verified: false, independent: false, reason: 'non_user_action',
        source_kind: 'user_action', source_id: tension.id, canonical_ref: `attention-field:${tension.id}`,
        observed_at: observedAt, room_id: tension.room_id || null,
      };
    }
    return {
      found: true, verified: true, independent: true,
      source_kind: 'user_action', source_id: tension.id,
      canonical_ref: `attention-field:${tension.id}:action:${tension.status}`,
      observed_at: observedAt, actor: tension.resolved_by || { kind: 'user', id: 'user' },
      room_id: tension.room_id || null,
    };
  }
  const ev = store.get('platform-events', sid);
  if (ev) {
    const isUserEv = ev.author?.kind === 'user' || ev.actor?.kind === 'user' || ev.submitted_by?.kind === 'user';
    const observedAt = validIsoTimestamp(ev.time, ev.created_at, ev.createdAt);
    const roomId = ev.origin_room?.id || (ev.space?.kind === 'room' ? ev.space.id : null);
    if (!isUserEv) {
      return {
        found: true, verified: false, independent: false, reason: 'non_user_action',
        source_kind: 'user_action', source_id: ev.id, canonical_ref: `platform-events:${ev.id}`,
        observed_at: observedAt, room_id: roomId,
      };
    }
    return {
      found: true, verified: true, independent: true,
      source_kind: 'user_action', source_id: ev.id, canonical_ref: `platform-events:${ev.id}`,
      observed_at: observedAt, actor: ev.author || ev.actor || { kind: 'user', id: 'user' },
      room_id: roomId,
    };
  }
  const sig = store.get('discovery-signals', sid);
  if (sig) {
    if (sig.source_kind === 'user_message' && sig.source_id) {
      const underlying = store.get('messages', sig.source_id);
      if (underlying) return resolveUserMessageRecord(underlying, 'user_action');
    }
    const isUserSig = sig.source_kind === 'user_action' || sig.source_kind === 'user_message';
    const observedAt = validIsoTimestamp(sig.observed_at, sig.created_at, sig.createdAt);
    const sigCanon = `discovery-signals:${sig.id}:v${sig.version ?? 1}`;
    if (!isUserSig) {
      return {
        found: true, verified: false, independent: false, reason: 'non_user_action',
        source_kind: 'user_action', source_id: sig.id, canonical_ref: sigCanon,
        observed_at: observedAt, room_id: sig.room_id || null,
      };
    }
    return {
      found: true, verified: true, independent: true,
      source_kind: 'user_action', source_id: sig.id, canonical_ref: sigCanon,
      observed_at: observedAt || nowIso, room_id: sig.room_id || null,
    };
  }
  return null;
}

function resolveCallOrSessionEvidence(store, sourceKind, sid) {
  const call = store.get('platform-calls', sid);
  if (call) {
    const observedAt = validIsoTimestamp(call.finished_at, call.completed_at, call.updated_at, call.updatedAt, call.created_at, call.createdAt);
    const roomId = call.origin?.space?.kind === 'room' ? call.origin.space.id : null;
    if (READONLY_LOOKUP_TOOLS.includes(String(call.tool || '').trim())) {
      return {
        found: true, verified: false, independent: false, reason: 'readonly_lookup_not_independent_evidence',
        tool_name: call.tool, source_kind: sourceKind, source_id: call.id,
        canonical_ref: `platform-calls:${call.id}`, observed_at: observedAt, room_id: roomId,
      };
    }
    if (['prepared', 'submitted'].includes(String(call.status || ''))) {
      return {
        found: true, verified: false, independent: false, reason: 'incomplete_tool_call',
        source_kind: sourceKind, source_id: call.id,
        canonical_ref: `platform-calls:${call.id}`, observed_at: observedAt, room_id: roomId,
      };
    }
    return {
      found: true, verified: true, independent: true,
      source_kind: sourceKind, source_id: call.id, canonical_ref: `platform-calls:${call.id}`,
      observed_at: observedAt, room_id: roomId,
    };
  }
  const sess = store.get('platform-sessions', sid);
  if (sess) {
    const observedAt = validIsoTimestamp(sess.completed_at, sess.finished_at, sess.ended_at, sess.updated_at, sess.created_at, sess.createdAt);
    const roomId = sess.origin_room?.id || (sess.space?.kind === 'room' ? sess.space.id : null);
    if (['prepared', 'submitted', 'starting'].includes(String(sess.status || ''))) {
      return {
        found: true, verified: false, independent: false, reason: 'incomplete_session',
        source_kind: sourceKind, source_id: sess.id, canonical_ref: `platform-sessions:${sess.id}`,
        observed_at: observedAt, room_id: roomId,
      };
    }
    return {
      found: true, verified: true, independent: true,
      source_kind: sourceKind, source_id: sess.id, canonical_ref: `platform-sessions:${sess.id}`,
      observed_at: observedAt, room_id: roomId,
    };
  }
  const dr = store.get('delivery-results', sid);
  if (dr) {
    return {
      found: true, verified: true, independent: true,
      source_kind: sourceKind, source_id: dr.id, canonical_ref: `delivery-results:${dr.id}:generated`,
      observed_at: validIsoTimestamp(dr.generated_at, dr.created_at, dr.createdAt),
      room_id: dr.room_id || null,
    };
  }
  return null;
}

function resolveExternalEventEvidence(store, sid) {
  const sig = store.get('discovery-signals', sid);
  if (sig) {
    const observedAt = validIsoTimestamp(sig.observed_at, sig.created_at, sig.createdAt);
    const sigCanon = `discovery-signals:${sig.id}:v${sig.version ?? 1}`;
    if (DERIVED_DISCOVERY_SIGNAL_TYPES.includes(sig.signal_type)) {
      return {
        found: true, verified: false, independent: false, reason: 'derived_internal_signal',
        source_kind: 'external_event', source_id: sig.id, canonical_ref: sigCanon,
        observed_at: observedAt, room_id: sig.room_id || null,
      };
    }
    if (sig.source_kind === 'user_message' && sig.source_id) {
      const underlying = store.get('messages', sig.source_id);
      if (underlying) return resolveUserMessageRecord(underlying, 'external_event');
    }
    return {
      found: true, verified: true, independent: true,
      source_kind: 'external_event', source_id: sig.id, canonical_ref: sigCanon,
      observed_at: observedAt, room_id: sig.room_id || null,
    };
  }
  const ev = store.get('platform-events', sid);
  if (ev) {
    const observedAt = validIsoTimestamp(ev.time, ev.created_at, ev.createdAt);
    const roomId = ev.origin_room?.id || (ev.space?.kind === 'room' ? ev.space.id : null);
    if (ev.type === 'call.receipt' && ev.call_id) {
      const linked = resolveCallOrSessionEvidence(store, 'external_event', ev.call_id);
      if (linked) return linked;
      return {
        found: true, verified: true, independent: true,
        source_kind: 'external_event', source_id: ev.id, canonical_ref: `platform-calls:${ev.call_id}`,
        observed_at: observedAt, room_id: roomId,
      };
    }
    if (typeof ev.type === 'string' && (ev.type.startsWith('decision.') || ev.type.startsWith('recovery.'))) {
      return {
        found: true, verified: false, independent: false, reason: 'derived_internal_event',
        source_kind: 'external_event', source_id: ev.id, canonical_ref: `platform-events:${ev.id}`,
        observed_at: observedAt, room_id: roomId,
      };
    }
    return {
      found: true, verified: true, independent: true,
      source_kind: 'external_event', source_id: ev.id, canonical_ref: `platform-events:${ev.id}`,
      observed_at: observedAt, room_id: roomId,
    };
  }
  const tension = store.get('attention-field', sid);
  if (tension) {
    const observedAt = validIsoTimestamp(tension.last_evidence_at, tension.created_at, tension.createdAt);
    const isExternalWatch = tension.domain === 'external.watch'
      || Boolean(tension.meta?.webhook_id)
      || Boolean(tension.meta?.subscription_source_id);
    if (!isExternalWatch) {
      return {
        found: true, verified: false, independent: false, reason: 'derived_internal_tension',
        source_kind: 'external_event', source_id: tension.id, canonical_ref: `attention-field:${tension.id}`,
        observed_at: observedAt, room_id: tension.room_id || null,
      };
    }
    return {
      found: true, verified: true, independent: true,
      source_kind: 'external_event', source_id: tension.id, canonical_ref: `attention-field:${tension.id}`,
      observed_at: observedAt, room_id: tension.room_id || null,
    };
  }
  const dr = store.get('delivery-results', sid);
  if (dr) {
    return {
      found: true, verified: true, independent: true,
      source_kind: 'external_event', source_id: dr.id, canonical_ref: `delivery-results:${dr.id}:generated`,
      observed_at: validIsoTimestamp(dr.generated_at, dr.created_at, dr.createdAt),
      room_id: dr.room_id || null,
    };
  }
  const msg = store.get('messages', sid);
  if (msg) {
    return {
      found: true, verified: false, independent: false,
      reason: msg.senderId === 'user' ? 'message_not_external_event' : 'non_user_message',
      actual_sender: msg.senderId || 'unknown',
      source_kind: 'external_event', source_id: msg.id, canonical_ref: `messages:${msg.id}`,
      observed_at: validIsoTimestamp(msg.createdAt, msg.created_at), room_id: msg.roomId || null,
    };
  }
  return null;
}

/**
 * Resolve objective ground-truth metadata (sender, authoritative event timestamp, canonical record key)
 * for an evidence reference from the platform store and optional active auxiliary tool executions.
 * Separates real event occurrence time (`observed_at`) from AI discovery/reflection time.
 */
export function resolveEvidenceGroundTruth(store, rawRef, { executedToolCalls = null, nowIso = new Date().toISOString() } = {}) {
  const sourceKind = String(rawRef?.source_kind || rawRef?.kind || '').trim();
  const sid = String(rawRef?.source_id || rawRef?.id || '').trim();
  if (!sourceKind || !sid) {
    return { found: false, verified: false, independent: false, reason: 'missing_source_ref', source_kind: sourceKind, source_id: sid };
  }
  if (!INDEPENDENT_EVIDENCE_KINDS.includes(sourceKind)) {
    return { found: false, verified: false, independent: false, reason: 'non_independent_evidence_kind', source_kind: sourceKind, source_id: sid };
  }
  if (sourceKind === 'tool_result' || sourceKind === 'test_result') {
    const auxHit = resolveExecutedToolEvidence(executedToolCalls, sourceKind, sid, nowIso);
    if (auxHit) return auxHit;
  }
  if (!store || typeof store.get !== 'function') {
    return { found: false, verified: false, independent: false, reason: 'store_unavailable', source_kind: sourceKind, source_id: sid };
  }
  if (sourceKind === 'user_message') {
    const msg = store.get('messages', sid);
    return msg
      ? resolveUserMessageRecord(msg, 'user_message')
      : { found: false, verified: false, independent: false, reason: 'record_not_found', source_kind: sourceKind, source_id: sid };
  }
  if (sourceKind === 'user_action') {
    return resolveUserActionEvidence(store, sid, nowIso)
      || { found: false, verified: false, independent: false, reason: 'record_not_found', source_kind: sourceKind, source_id: sid };
  }
  if (sourceKind === 'engine_receipt') {
    return resolveCallOrSessionEvidence(store, sourceKind, sid)
      || { found: false, verified: false, independent: false, reason: 'record_not_found', source_kind: sourceKind, source_id: sid };
  }
  if (sourceKind === 'tool_result' || sourceKind === 'test_result') {
    const direct = resolveCallOrSessionEvidence(store, sourceKind, sid);
    if (direct) return direct;
    const exp = store.get('autonomous-experiments', sid);
    if (exp) {
      return {
        found: true, verified: true, independent: true,
        source_kind: sourceKind, source_id: exp.id, canonical_ref: `autonomous-experiments:${exp.id}`,
        observed_at: validIsoTimestamp(exp.finished_at, exp.evaluated_at, exp.updated_at, exp.created_at, exp.createdAt),
        room_id: exp.room_id || null,
      };
    }
    const wc = store.get('work-cases', sid);
    if (wc) {
      return {
        found: true, verified: true, independent: true,
        source_kind: sourceKind, source_id: wc.id, canonical_ref: `work-cases:${wc.id}`,
        observed_at: latestWorkCaseObservedAt(wc),
        room_id: wc.room_id || null,
      };
    }
    const task = store.get('room-tasks', sid);
    if (task) {
      const isSettled = ['completed', 'failed', 'cancelled', 'stopped'].includes(task.status) || Boolean(task.terminal_at);
      const observedAt = validIsoTimestamp(task.terminal_at, task.updated_at, task.created_at, task.createdAt);
      if (!isSettled) {
        return {
          found: true, verified: false, independent: false, reason: 'incomplete_task',
          source_kind: sourceKind, source_id: task.id, canonical_ref: `room-tasks:${task.id}`,
          observed_at: observedAt, room_id: task.room_id || null,
        };
      }
      return {
        found: true, verified: true, independent: true,
        source_kind: sourceKind, source_id: task.id, canonical_ref: `room-tasks:${task.id}`,
        observed_at: observedAt,
        room_id: task.room_id || null,
      };
    }
    return { found: false, verified: false, independent: false, reason: 'record_not_found', source_kind: sourceKind, source_id: sid };
  }
  if (sourceKind === 'external_event') {
    return resolveExternalEventEvidence(store, sid)
      || { found: false, verified: false, independent: false, reason: 'record_not_found', source_kind: sourceKind, source_id: sid };
  }
  return { found: false, verified: false, independent: false, reason: 'record_not_found', source_kind: sourceKind, source_id: sid };
}

export function normalizeIndependentEvidence(rawList, fallbackIso = new Date().toISOString()) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seen = new Set();
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const kind = String(item.source_kind || item.kind || '').trim();
    const id = cleanShort(String(item.source_id || item.id || ''), 200);
    if (!kind || !id) continue;
    const independent = INDEPENDENT_EVIDENCE_KINDS.includes(kind) && item.derived !== true;
    const canonicalRef = typeof item.canonical_ref === 'string' && item.canonical_ref.trim()
      ? item.canonical_ref.trim()
      : null;
    const exactKey = `${kind}:${id}`;
    const canonKey = canonicalRef || (kind === 'user_message' ? `messages:${id}` : null);
    if (seen.has(exactKey) || (canonKey && seen.has(canonKey))) continue;
    seen.add(exactKey);
    if (canonKey) seen.add(canonKey);
    const observedAt = typeof item.observed_at === 'string' && Number.isFinite(Date.parse(item.observed_at))
      ? item.observed_at
      : (typeof item.at === 'string' && Number.isFinite(Date.parse(item.at)) ? item.at : fallbackIso);
    const learnedAt = typeof item.learned_at === 'string' && Number.isFinite(Date.parse(item.learned_at))
      ? item.learned_at
      : fallbackIso;
    out.push({
      source_kind: kind,
      source_id: id,
      ...(canonicalRef ? { canonical_ref: canonicalRef } : {}),
      independent,
      ...(item.room_id ? { room_id: String(item.room_id) } : {}),
      ...(item.weight !== undefined && Number.isFinite(Number(item.weight)) ? { weight: Math.max(0.05, Math.min(5, Number(item.weight))) } : {}),
      ...(item.excerpt ? { excerpt: cleanShort(item.excerpt, 240) } : {}),
      observed_at: observedAt,
      learned_at: learnedAt,
    });
  }
  return out;
}

export function mergeEvidenceLists(existing = [], incoming = []) {
  const merged = [];
  const seen = new Set();
  const markKeys = item => {
    const exact = `${item.source_kind}:${item.source_id}`;
    const canon = evidenceIdentityKey(item);
    seen.add(exact);
    if (canon) seen.add(canon);
  };
  const hasItem = item => {
    const exact = `${item.source_kind}:${item.source_id}`;
    const canon = evidenceIdentityKey(item);
    return seen.has(exact) || (Boolean(canon) && seen.has(canon));
  };
  for (const item of existing) {
    if (!item?.source_kind || !item?.source_id) continue;
    if (hasItem(item)) continue;
    markKeys(item);
    merged.push(item);
  }
  let addedIndependent = 0;
  let addedTotal = 0;
  for (const item of incoming) {
    if (!item?.source_kind || !item?.source_id) continue;
    if (!hasItem(item)) {
      markKeys(item);
      merged.push(item);
      addedTotal++;
      if (item.independent) addedIndependent++;
    }
  }
  return { merged, addedIndependent, addedTotal };
}

export function decayWeight(evidenceIso, nowMs = Date.now(), halfLifeHours = 168) {
  const ts = Date.parse(evidenceIso || 0);
  if (!Number.isFinite(ts) || ts <= 0) return 1;
  const elapsedHours = Math.max(0, (nowMs - ts) / 3_600_000);
  const hl = Number.isFinite(halfLifeHours) && halfLifeHours > 0 ? halfLifeHours : 168;
  return Math.pow(0.5, elapsedHours / hl);
}

export function computeBayesianPreference(positive = [], negative = [], { p0 = 0.5, kappa = 2, halfLifeHours = 336, nowMs = Date.now() } = {}) {
  const posInd = positive.filter(e => e?.independent !== false);
  const negInd = negative.filter(e => e?.independent !== false);
  let sumW = 0;
  let sumWY = 0;
  for (const e of posInd) {
    const w = (Number.isFinite(e.weight) ? e.weight : 1) * decayWeight(e.observed_at || e.learned_at, nowMs, halfLifeHours);
    sumW += w;
    sumWY += w;
  }
  for (const e of negInd) {
    const w = (Number.isFinite(e.weight) ? e.weight : 1) * decayWeight(e.observed_at || e.learned_at, nowMs, halfLifeHours);
    sumW += w;
  }
  const sampleCount = posInd.length + negInd.length;
  const complaintOnlyBias = posInd.length === 0 && negInd.length > 0;
  if (sampleCount === 0 || complaintOnlyBias) {
    return {
      estimate: null,
      unknown: true,
      sample_count: sampleCount,
      positive_count: posInd.length,
      negative_count: negInd.length,
      effective_weight: Number(sumW.toFixed(4)),
      sample_bias: complaintOnlyBias ? 'complaints_only' : 'insufficient_evidence',
    };
  }
  const pHat = (kappa * p0 + sumWY) / (kappa + sumW);
  return {
    estimate: Number(pHat.toFixed(4)),
    unknown: false,
    sample_count: sampleCount,
    positive_count: posInd.length,
    negative_count: negInd.length,
    effective_weight: Number(sumW.toFixed(4)),
    sample_bias: null,
  };
}
