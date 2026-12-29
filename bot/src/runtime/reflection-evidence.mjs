import {
  resolveEvidenceGroundTruth,
  validIsoTimestamp,
} from '../../../capabilities/platform/cognition-evidence.mjs';

const REASSESSMENT_REJECTION_CODES = new Set([
  'pre_decision_evidence',
  'prior_formation_evidence',
  'non_independent_evidence',
  'non_user_message',
  'delegated_user_message',
  'non_user_action',
  'readonly_lookup_not_independent_evidence',
  'incomplete_tool_call',
  'incomplete_session',
  'incomplete_task',
  'derived_internal_signal',
  'derived_internal_tension',
  'derived_internal_event',
  'message_not_external_event',
]);

export function buildExecutedToolCallMap(executedToolCalls) {
  if (!executedToolCalls) return null;
  if (executedToolCalls instanceof Map) return executedToolCalls;
  if (Array.isArray(executedToolCalls)) {
    const map = new Map();
    for (const item of executedToolCalls) {
      if (!item || typeof item !== 'object') continue;
      const id = typeof item.id === 'string' ? item.id.trim() : '';
      if (!id) continue;
      map.set(id, {
        canonicalId: item.canonical_id || item.canonicalId || id,
        toolName: item.tool_name || item.toolName || '',
        executedAt: item.executed_at || item.executedAt || null,
      });
    }
    return map;
  }
  return executedToolCalls;
}

function isStrictlyPrivateRoom(store, roomId) {
  if (!roomId || !store) return false;
  const room = store.get('rooms', roomId);
  return Boolean(room && room.mode === 'direct');
}

export function inferPrivateRoomsFromEvidence(platform, evidenceRefs = []) {
  // ONLY flag genuinely private/restricted sources (direct DMs, private_to_user cards, explicit_private, revoked).
  // NEVER treat an ordinary same-user group message/case/claim as private merely because it has a roomId!
  const rooms = new Set();
  if (!Array.isArray(evidenceRefs) || !platform.store) return rooms;
  for (const ref of evidenceRefs) {
    const sid = String(ref?.source_id || ref?.id || '').trim();
    if (!sid) continue;
    const msg = platform.store.get('messages', sid);
    if (msg) {
      if (msg.card?.private_to_user || (msg.roomId && isStrictlyPrivateRoom(platform.store, msg.roomId))) {
        if (msg.roomId) rooms.add(msg.roomId);
      }
      continue;
    }
    const wc = platform.store.get('work-cases', sid);
    if (wc) {
      if (wc.private_to_user || wc.explicit_private || wc.result_access === 'revoked' || isStrictlyPrivateRoom(platform.store, wc.room_id)) {
        if (wc.room_id) rooms.add(wc.room_id);
      }
      continue;
    }
    const t = platform.store.get('attention-field', sid);
    if (t) {
      if (t.private_to_user || t.explicit_private || t.domain === 'personal.rhythm' || isStrictlyPrivateRoom(platform.store, t.room_id)) {
        if (t.room_id) rooms.add(t.room_id);
      }
      continue;
    }
    const oq = platform.store.get('open-questions', sid);
    if (oq) {
      if (oq.private_to_user || oq.explicit_private || isStrictlyPrivateRoom(platform.store, oq.room_id)) {
        if (oq.room_id) rooms.add(oq.room_id);
      }
      continue;
    }
    const cl = platform.store.get('cognition-claims', sid);
    if (cl) {
      const srcRoom = cl.source_room_id || (cl.scope?.kind === 'room' ? cl.scope.id : null);
      if (cl.private_to_user || cl.explicit_private || isStrictlyPrivateRoom(platform.store, srcRoom)) {
        if (srcRoom) rooms.add(srcRoom);
      }
      continue;
    }
    const sig = platform.store.get('discovery-signals', sid);
    if (sig && (sig.private_to_user || sig.explicit_private || isStrictlyPrivateRoom(platform.store, sig.room_id))) {
      if (sig.room_id) rooms.add(sig.room_id);
    }
  }
  return rooms;
}

export function applyOutcomeUpdates(platform, outcomeUpdates, nowIso, executedToolCalls = null) {
  if (!Array.isArray(outcomeUpdates) || !outcomeUpdates.length || !platform.cognitionStore?.recordDecisionOutcome) return;
  const toolMap = buildExecutedToolCallMap(executedToolCalls);
  for (const ou of outcomeUpdates) {
    if (!ou?.decision_id || !ou?.source_kind || !ou?.source_id) continue;
    const truth = resolveEvidenceGroundTruth(platform.store, ou, { executedToolCalls: toolMap, nowIso });
    if (!truth.found) continue;
    if (!truth.verified) {
      try {
        platform.cognitionStore.recordDecisionReassessment?.(ou.decision_id, {
          verdict: ou.verdict || 'unknown',
          aspect: ou.aspect || 'general',
          reason: truth.reason || 'non_independent_evidence',
          source_kind: truth.source_kind || ou.source_kind,
          source_id: truth.source_id || String(ou.source_id).trim(),
          canonical_ref: truth.canonical_ref || null,
          summary: ou.summary || '',
          observed_at: truth.observed_at || null,
          discovered_at: nowIso,
        });
      } catch {}
      continue;
    }
    try {
      platform.cognitionStore.recordDecisionOutcome(ou.decision_id, {
        verdict: ou.verdict || 'unknown',
        aspect: ou.aspect || 'general',
        source_kind: truth.source_kind,
        source_id: truth.source_id,
        canonical_ref: truth.canonical_ref || null,
        summary: ou.summary || '',
        observed_at: truth.observed_at || nowIso,
        discovered_at: nowIso,
        verify_store: true,
        allow_verified_aux_tool: Boolean(truth.canonical_ref?.startsWith('aux-tool:')),
      });
    } catch (err) {
      if (REASSESSMENT_REJECTION_CODES.has(err?.code)) {
        try {
          platform.cognitionStore.recordDecisionReassessment?.(ou.decision_id, {
            verdict: ou.verdict || 'unknown',
            aspect: ou.aspect || 'general',
            reason: err.code,
            source_kind: truth.source_kind,
            source_id: truth.source_id,
            canonical_ref: truth.canonical_ref || null,
            summary: ou.summary || '',
            observed_at: truth.observed_at || null,
            discovered_at: nowIso,
          });
        } catch {}
      }
    }
  }
}

export function applyClaimUpdates(platform, claimUpdates, { parsed, roomId, runId, nowIso, executedToolCalls = null }) {
  if (!Array.isArray(claimUpdates) || !claimUpdates.length || !platform.cognitionStore?.upsertClaim) return;
  const toolMap = buildExecutedToolCallMap(executedToolCalls);
  for (const cu of claimUpdates) {
    if (!cu?.subject || !cu?.proposition) continue;
    const rawRefs = Array.isArray(cu.evidence_refs) ? cu.evidence_refs : [];
    const verifiedRefs = [];
    const derivedRefs = [];
    for (const ev of rawRefs) {
      if (!ev || typeof ev !== 'object') continue;
      const truth = resolveEvidenceGroundTruth(platform.store, ev, { executedToolCalls: toolMap, nowIso });
      if (truth.verified) {
        verifiedRefs.push({
          source_kind: truth.source_kind,
          source_id: truth.source_id,
          ...(truth.canonical_ref ? { canonical_ref: truth.canonical_ref } : {}),
          ...(truth.room_id ? { room_id: truth.room_id } : {}),
          observed_at: truth.observed_at || nowIso,
          learned_at: nowIso,
          ...(ev.excerpt ? { excerpt: ev.excerpt } : {}),
        });
      } else if (truth.found) {
        derivedRefs.push({
          source_kind: truth.source_kind || String(ev.source_kind || ev.kind || 'reflection'),
          source_id: truth.source_id || String(ev.source_id || ev.id || ''),
          ...(truth.canonical_ref ? { canonical_ref: truth.canonical_ref } : {}),
          ...(truth.room_id ? { room_id: truth.room_id } : {}),
          derived: true,
          observed_at: truth.observed_at || validIsoTimestamp(ev.observed_at, ev.at) || nowIso,
          learned_at: nowIso,
        });
      }
    }
    const hasIndependent = verifiedRefs.length > 0;
    const cType = cu.claim_type === 'counterexample'
      ? 'counterexample'
      : (cu.claim_type === 'fact' && hasIndependent ? 'fact' : 'hypothesis');
    const evList = hasIndependent
      ? [...verifiedRefs, ...derivedRefs]
      : (derivedRefs.length
        ? derivedRefs
        : [{ source_kind: 'reflection', source_id: `ref:${runId}`, derived: true, observed_at: nowIso, learned_at: nowIso }]);
    const evPrivateRooms = inferPrivateRoomsFromEvidence(platform, cu.evidence_refs || parsed.evidence_refs || []);
    const inferredRoomId = cu.room_id || roomId || (evPrivateRooms.size === 1 ? [...evPrivateRooms][0] : null);
    const isStrictlyPrivate = evPrivateRooms.size > 0 || isStrictlyPrivateRoom(platform.store, inferredRoomId);
    const sourceRefs = [];
    const seenSrc = new Set();
    const pushSrc = (ref) => {
      if (!ref || typeof ref !== 'object' || !ref.kind) return;
      const k = ref.kind === 'workspace_file' ? `wf:${ref.workspace_id}:${ref.path}` : `${ref.kind}:${ref.id || ''}`;
      if (!seenSrc.has(k)) { seenSrc.add(k); sourceRefs.push(ref); }
    };
    for (const sr of (Array.isArray(cu.source_refs) ? cu.source_refs : [])) pushSrc(sr);
    for (const ev of rawRefs) {
      const k = ev?.source_kind || ev?.kind;
      const id = ev?.source_id || ev?.id;
      if (k && id && ['file', 'event', 'session', 'call', 'work_case'].includes(k)) pushSrc({ kind: k, id });
      if (k === 'visual_shelf' && id) {
        const rawId = String(id);
        const sepIdx = rawId.indexOf('::');
        const assetKey = sepIdx >= 0 ? rawId.slice(0, sepIdx) : rawId;
        const wantedInsId = ev?.inspection_id || (sepIdx >= 0 ? rawId.slice(sepIdx + 2) : null);
        const shelf = platform.store.get('visual-shelf', assetKey);
        if (shelf?.ref) pushSrc(shelf.ref);
        if (wantedInsId && Array.isArray(shelf?.inspections)) {
          const matchedIns = shelf.inspections.find(ins => String(ins?.inspection_id || ins?.id || '') === String(wantedInsId));
          for (const tr of (matchedIns?.target_refs || [])) pushSrc(tr);
        }
      }
    }
    try {
      platform.cognitionStore.upsertClaim({
        claim_type: cType,
        subject: cu.subject,
        proposition: cu.proposition,
        scope: (!isStrictlyPrivate && parsed.applicable_scope === 'global')
          ? { kind: 'global', id: null }
          : (inferredRoomId ? { kind: 'room', id: inferredRoomId } : { kind: 'global', id: null }),
        source_room_id: inferredRoomId,
        visibility: isStrictlyPrivate ? 'domain_private' : 'shared_signal',
        ...(isStrictlyPrivate ? { explicit_private: true } : {}),
        ...(sourceRefs.length ? { source_refs: sourceRefs } : {}),
        allowed_reuse: !isStrictlyPrivate,
        capability_tags: Array.isArray(cu.capability_tags) ? cu.capability_tags : [],
        positive_evidence: evList,
        default_confidence: hasIndependent ? 0.65 : 0.45,
      });
    } catch {}
  }
}
