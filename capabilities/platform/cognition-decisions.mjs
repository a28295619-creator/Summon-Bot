import { randomUUID } from 'node:crypto';
import { reject } from './contract.mjs';
import {
  claimRecords, decisionRecords, openQuestionRecords, INDEPENDENT_EVIDENCE_KINDS,
  redactText, cleanShort, normalizeIndependentEvidence, mergeEvidenceLists,
  computeBayesianPreference, resolveEvidenceGroundTruth, evidenceIdentityKey, validIsoTimestamp,
} from './cognition-evidence.mjs';

function addEvidenceKeys(set, item) {
  if (!item || typeof item !== 'object') return;
  const kind = String(item.source_kind || item.kind || '').trim();
  const id = String(item.source_id || item.id || '').trim();
  if (kind && id) set.add(`${kind}:${id}`);
  const canon = evidenceIdentityKey(item);
  if (canon) set.add(canon);
}

function enrichEvidenceListFromStore(store, rawList, nowIso) {
  if (!Array.isArray(rawList) || !rawList.length) return [];
  const enriched = rawList.map(item => {
    if (!item || typeof item !== 'object') return item;
    const truth = resolveEvidenceGroundTruth(store, item, { nowIso });
    if (!truth?.found) return item;
    return {
      ...item,
      source_kind: truth.source_kind || item.source_kind || item.kind,
      source_id: truth.source_id || item.source_id || item.id,
      ...(truth.canonical_ref ? { canonical_ref: truth.canonical_ref } : {}),
      ...(truth.room_id && !item.room_id ? { room_id: truth.room_id } : {}),
      ...(truth.observed_at ? { observed_at: truth.observed_at } : {}),
      ...(!truth.verified ? { derived: true } : {}),
      learned_at: validIsoTimestamp(item.learned_at) || nowIso,
    };
  });
  return normalizeIndependentEvidence(enriched, nowIso);
}

function collectDecisionFormationKeys(cognition, decision, { includeAllLinked = false } = {}) {
  const keys = new Set();
  if (!decision) return keys;
  const hasSnapshot = Array.isArray(decision.formation_evidence_keys);
  if (hasSnapshot) {
    for (const k of decision.formation_evidence_keys) {
      if (typeof k === 'string' && k.trim()) keys.add(k.trim());
    }
  }
  for (const ev of (Array.isArray(decision.evidence_refs) ? decision.evidence_refs : [])) {
    addEvidenceKeys(keys, ev);
  }
  if (hasSnapshot && !includeAllLinked) {
    return keys;
  }
  const decMs = Date.parse(decision.created_at || '');
  const formedByTime = ev => {
    if (includeAllLinked || !Number.isFinite(decMs)) return true;
    const ts = validIsoTimestamp(ev?.observed_at, ev?.at, ev?.learned_at);
    return !ts || Date.parse(ts) <= decMs;
  };
  if (decision.question_id) {
    const q = cognition.store.get(openQuestionRecords, decision.question_id);
    for (const ev of (Array.isArray(q?.evidence_refs) ? q.evidence_refs : [])) {
      if (formedByTime(ev)) addEvidenceKeys(keys, ev);
    }
  }
  if (decision.tension_id) {
    const t = cognition.store.get('attention-field', decision.tension_id);
    for (const ev of (Array.isArray(t?.evidence_refs) ? t.evidence_refs : [])) {
      if (formedByTime(ev)) addEvidenceKeys(keys, ev);
    }
  }
  const claimId = decision.prediction?.claim_id;
  if (claimId) {
    const claim = cognition.store.get(claimRecords, claimId);
    if (claim) {
      for (const ev of [...(claim.positive_evidence || []), ...(claim.negative_evidence || [])]) {
        if (formedByTime(ev)) addEvidenceKeys(keys, ev);
      }
    }
  }
  if (decision.parent_decision_id) {
    const parent = cognition.store.get(decisionRecords, decision.parent_decision_id);
    if (parent) {
      for (const k of (Array.isArray(parent.formation_evidence_keys) ? parent.formation_evidence_keys : [])) {
        if (typeof k === 'string' && k.trim()) keys.add(k.trim());
      }
      for (const ev of (Array.isArray(parent.evidence_refs) ? parent.evidence_refs : [])) {
        if (formedByTime(ev)) addEvidenceKeys(keys, ev);
      }
    }
  }
  return keys;
}

export function recordDecision(cognition, input = {}) {
  const nowIso = new Date().toISOString();
  const prediction = input.prediction && typeof input.prediction === 'object' ? {
    applicable_when: cleanShort(input.prediction.applicable_when || ''),
    expected_observable: cleanShort(input.prediction.expected_observable || ''),
    falsifier: cleanShort(input.prediction.falsifier || ''),
    review_at: input.prediction.review_at || null,
    confidence: Number.isFinite(Number(input.prediction.confidence))
      ? Math.max(0.05, Math.min(0.99, Number(input.prediction.confidence)))
      : 0.6,
    claim_id: input.prediction.claim_id || null,
  } : null;

  const evidenceRefs = enrichEvidenceListFromStore(cognition.store, input.evidence_refs || [], nowIso);
  const formationKeys = collectDecisionFormationKeys(cognition, {
    evidence_refs: evidenceRefs,
    question_id: input.question_id || null,
    tension_id: input.tension_id || null,
    parent_decision_id: input.parent_decision_id || null,
    prediction,
    created_at: nowIso,
  }, { includeAllLinked: true });
  for (const extraRef of enrichEvidenceListFromStore(cognition.store, input.formation_evidence_refs || [], nowIso)) {
    addEvidenceKeys(formationKeys, extraRef);
  }

  const rec = cognition.store.save(decisionRecords, {
    id: input.id || `dec_${randomUUID().slice(0, 12)}`,
    decision_type: input.decision_type || 'action', // cognition | discovery | investigation | action | interaction | l4_shadow
    shadow: Boolean(input.shadow || input.decision_type === 'l4_shadow'),
    actor: input.actor || { kind: 'platform', id: 'platform' },
    room_id: input.room_id || null,
    goal_id: input.goal_id || null,
    goal_revision: input.goal_revision ?? null,
    mandate_id: input.mandate_id || null,
    mandate_version: Number.isSafeInteger(Number(input.mandate_version)) ? Number(input.mandate_version) : null,
    question_id: input.question_id || null,
    tension_id: input.tension_id || null,
    parent_decision_id: input.parent_decision_id || null,
    batch_id: input.batch_id || null,
    evidence_version: Number.isSafeInteger(Number(input.evidence_version)) ? Number(input.evidence_version) : null,
    target_version: Number.isSafeInteger(Number(input.target_version)) ? Number(input.target_version) : null,
    allowed_options: Array.isArray(input.allowed_options) ? input.allowed_options : [],
    chosen_option: cleanShort(input.chosen_option || 'wait'),
    chosen_actions: Array.isArray(input.chosen_actions) ? input.chosen_actions : [],
    action_ids: Array.isArray(input.action_ids) ? input.action_ids : [],
    required_authority: input.required_authority ? cleanShort(String(input.required_authority)) : null,
    expected_gain: input.expected_gain ? redactText(String(input.expected_gain)) : null,
    abandon_reason: input.abandon_reason ? redactText(String(input.abandon_reason)) : null,
    stop_reason: input.stop_reason ? cleanShort(input.stop_reason) : null,
    rationale: redactText(input.rationale || ''),
    evidence_refs: evidenceRefs,
    formation_evidence_keys: [...formationKeys],
    budget_reserved: input.budget_reserved || null,
    actual_cost: input.actual_cost || null,
    prediction, // Immutable after creation!
    behavioral_facts: [], // Pure behavioral observations (e.g. adopt/snooze/dismiss clicks), separated from calibrated outcomes
    outcomes: [],
    reassessments: [], // Historical reinterpretations or non-independent re-evaluations, separated from calibrated outcomes
    calibrated_confidence: prediction?.confidence ?? null,
    outcome_ref: input.outcome_ref || null,
    created_at: nowIso,
    updated_at: nowIso,
  });
  cognition.emit('cognition', { action: 'decision_recorded', id: rec.id, decision_type: rec.decision_type });
  return rec;
}

/**
 * Append an objective user/system behavioral fact (e.g. idea adopted/snoozed/dismissed, delivery shown)
 * WITHOUT prematurely mutating prediction calibration or conflating silence/dismissal with failure.
 */
export function recordDecisionBehavioralFact(cognition, decisionId, {
  fact_kind = 'user_action',
  aspect = 'general',
  actor_kind = 'user',
  actor_id = 'user',
  source_kind = 'user_action',
  source_id = null,
  summary = '',
  reason = null,
  observed_at = new Date().toISOString(),
} = {}) {
  if (!decisionId) return null;
  const nowIso = new Date().toISOString();
  return cognition.store.transaction(() => {
    const current = cognition.store.get(decisionRecords, decisionId);
    if (!current) return null;
    const facts = Array.isArray(current.behavioral_facts) ? [...current.behavioral_facts] : [];
    if (source_id && facts.some(f => f.fact_kind === fact_kind && f.source_id === source_id)) {
      return current;
    }
    facts.push({
      id: `bf_${randomUUID().slice(0, 8)}`,
      fact_kind: cleanShort(String(fact_kind || 'user_action')),
      aspect: cleanShort(String(aspect || 'general')),
      actor_kind: cleanShort(String(actor_kind || 'user')),
      actor_id: actor_id ? cleanShort(String(actor_id)) : null,
      source_kind: cleanShort(String(source_kind || 'user_action')),
      source_id: source_id || null,
      summary: redactText(String(summary || '')),
      ...(reason ? { reason: redactText(String(reason)) } : {}),
      observed_at,
      recorded_at: nowIso,
    });
    return cognition.store.save(decisionRecords, {
      id: current.id,
      behavioral_facts: facts,
      updated_at: nowIso,
    });
  });
}

/**
 * Record a historical re-evaluation or reinterpretation of an existing decision (e.g., AI re-reading
 * pre-decision / formation evidence or citing a non-independent source).
 * Preserves AI's analytical note with separated `observed_at` vs `discovered_at`, WITHOUT mutating
 * `outcomes`, `calibrated_confidence`, or linked claim confidence.
 */
export function recordDecisionReassessment(cognition, decisionId, {
  verdict = 'unknown',
  aspect = 'general',
  reason = 'historical_reinterpretation',
  source_kind = 'reflection',
  source_id = null,
  canonical_ref = null,
  summary = '',
  observed_at = null,
  discovered_at = undefined,
} = {}) {
  if (!decisionId) return null;
  const nowIso = new Date().toISOString();
  const sid = typeof source_id === 'string' ? source_id.trim() : (source_id != null ? String(source_id).trim() : '');
  const cleanVerdict = ['hit', 'miss', 'partial', 'unknown'].includes(verdict) ? verdict : 'unknown';
  const cleanReason = cleanShort(String(reason || 'historical_reinterpretation'), 64);
  const cleanKind = cleanShort(String(source_kind || 'reflection'), 48);
  const cleanCanon = typeof canonical_ref === 'string' && canonical_ref.trim() ? canonical_ref.trim() : null;
  const cleanObservedAt = validIsoTimestamp(observed_at);
  const cleanDiscoveredAt = validIsoTimestamp(discovered_at) || nowIso;

  return cognition.store.transaction(() => {
    const current = cognition.store.get(decisionRecords, decisionId);
    if (!current) return null;
    const list = Array.isArray(current.reassessments) ? [...current.reassessments] : [];
    const duplicate = list.some(r => {
      if (r.reason !== cleanReason || r.verdict !== cleanVerdict) return false;
      if (cleanCanon && r.canonical_ref && r.canonical_ref === cleanCanon) return true;
      return Boolean(sid && r.source_kind === cleanKind && r.source_id === sid);
    });
    if (duplicate) return current;
    list.push({
      id: `re_${randomUUID().slice(0, 8)}`,
      verdict: cleanVerdict,
      aspect: cleanShort(aspect, 48),
      reason: cleanReason,
      source_kind: cleanKind,
      source_id: sid || null,
      ...(cleanCanon ? { canonical_ref: cleanCanon } : {}),
      summary: cleanShort(summary, 300),
      observed_at: cleanObservedAt,
      discovered_at: cleanDiscoveredAt,
      recorded_at: nowIso,
    });
    return cognition.store.save(decisionRecords, {
      id: current.id,
      reassessments: list,
      updated_at: nowIso,
    });
  });
}

/**
 * Append strictly post-decision independent evidence to evaluate a pre-decision prediction.
 * Never mutates the original prediction; verifies authoritative store sender/timestamp when present,
 * blocks reuse of formation evidence, deduplicates by canonical record key, and never double-counts
 * the same evidence on a linked claim.
 */
export function recordDecisionOutcome(cognition, decisionId, {
  verdict = 'unknown', // hit | miss | partial | unknown
  aspect = 'general',
  source_kind = 'user_message',
  source_id = null,
  summary = '',
  observed_at = undefined,
  discovered_at = undefined,
  canonical_ref = null,
  verify_store = false,
  allow_verified_aux_tool = false,
} = {}) {
  if (!decisionId) return null;
  if (!INDEPENDENT_EVIDENCE_KINDS.includes(source_kind)) {
    reject('non_independent_evidence', 'Predictions can only be evaluated by independent post-decision evidence', 400);
  }
  const nowIso = new Date().toISOString();
  const sid = typeof source_id === 'string' ? source_id.trim() : (source_id != null ? String(source_id).trim() : '');
  return cognition.store.transaction(() => {
    const current = cognition.store.get(decisionRecords, decisionId);
    if (!current) reject('decision_not_found', `Decision not found: ${decisionId}`, 404);

    const truth = sid ? resolveEvidenceGroundTruth(cognition.store, { source_kind, source_id: sid }, { nowIso }) : null;
    if (truth?.found && !truth.verified) {
      reject(
        truth.reason || 'non_independent_evidence',
        `Evidence source is not valid independent ${source_kind}: ${truth.reason || 'unverified'}`,
        400,
      );
    }
    const isVerifiedAuxTool = Boolean(
      allow_verified_aux_tool
      && ['tool_result', 'test_result'].includes(source_kind)
      && typeof canonical_ref === 'string'
      && canonical_ref.startsWith('aux-tool:'),
    );
    if (verify_store && (!truth || !truth.verified) && !isVerifiedAuxTool) {
      reject(
        truth?.reason || 'evidence_not_found',
        `Outcome evidence record not found or unverified for ${source_kind}:${sid}`,
        400,
      );
    }

    const effectiveSourceId = (truth?.verified && truth.source_id) ? truth.source_id : (sid || null);
    const effectiveCanonicalRef = (typeof canonical_ref === 'string' && canonical_ref.trim())
      ? canonical_ref.trim()
      : (truth?.canonical_ref || (source_kind === 'user_message' && effectiveSourceId ? `messages:${effectiveSourceId}` : null));
    const effectiveObservedAt = (truth?.verified && truth.observed_at)
      ? truth.observed_at
      : (observed_at !== undefined && observed_at !== null ? String(observed_at) : nowIso);
    const effectiveDiscoveredAt = validIsoTimestamp(discovered_at) || nowIso;

    const obsMs = Date.parse(effectiveObservedAt);
    const decMs = Date.parse(current.created_at);
    if (!Number.isFinite(obsMs)) {
      reject('invalid_evidence_timestamp', 'Outcome evidence must have a valid observed_at timestamp', 400);
    }
    if (Number.isFinite(decMs) && obsMs < decMs) {
      reject('pre_decision_evidence', 'Outcome evidence must occur after the decision was made', 400);
    }
    if (!effectiveSourceId) {
      reject('missing_source_id', 'Outcome evidence requires a non-empty source_id', 400);
    }

    const outcomes = Array.isArray(current.outcomes) ? [...current.outcomes] : [];
    const alreadyRecorded = outcomes.some(o => {
      if (effectiveSourceId && o.source_kind === source_kind && o.source_id === effectiveSourceId) return true;
      const existingCanon = evidenceIdentityKey(o);
      return Boolean(effectiveCanonicalRef && existingCanon && existingCanon === effectiveCanonicalRef);
    });
    if (alreadyRecorded) {
      return current;
    }

    const formationKeys = collectDecisionFormationKeys(cognition, current);
    const candidateKeys = [];
    if (effectiveSourceId) candidateKeys.push(`${source_kind}:${effectiveSourceId}`);
    if (effectiveCanonicalRef) candidateKeys.push(effectiveCanonicalRef);
    if (candidateKeys.some(k => formationKeys.has(k))) {
      reject(
        'prior_formation_evidence',
        'Evidence that participated in forming this decision or prediction cannot be reused as independent post-decision outcome evidence',
        400,
      );
    }

    const cleanVerdict = ['hit', 'miss', 'partial', 'unknown'].includes(verdict) ? verdict : 'unknown';
    outcomes.push({
      id: `out_${randomUUID().slice(0, 8)}`,
      verdict: cleanVerdict,
      aspect: cleanShort(aspect, 48),
      source_kind,
      source_id: effectiveSourceId,
      ...(effectiveCanonicalRef ? { canonical_ref: effectiveCanonicalRef } : {}),
      summary: cleanShort(summary, 300),
      observed_at: effectiveObservedAt,
      discovered_at: effectiveDiscoveredAt,
      recorded_at: nowIso,
    });

    let calibrated = current.calibrated_confidence ?? current.prediction?.confidence ?? 0.6;
    if (cleanVerdict === 'hit') calibrated = Math.min(0.95, Number((calibrated + 0.08).toFixed(3)));
    else if (cleanVerdict === 'miss') calibrated = Math.max(0.1, Number((calibrated * 0.65).toFixed(3)));
    else if (cleanVerdict === 'partial') calibrated = Math.max(0.15, Number((calibrated * 0.88).toFixed(3)));

    const saved = cognition.store.save(decisionRecords, {
      id: current.id,
      // Never overwrite current.prediction!
      outcomes,
      calibrated_confidence: calibrated,
      updated_at: nowIso,
    });

    // Calibrate linked claim on genuinely new independent miss/hit (R17) without double-counting across decisions
    const linkedClaimId = current.prediction?.claim_id;
    if (linkedClaimId && (cleanVerdict === 'hit' || cleanVerdict === 'miss')) {
      const claim = cognition.store.get(claimRecords, linkedClaimId);
      if (claim && claim.status === 'active') {
        const ev = normalizeIndependentEvidence([{
          source_kind,
          source_id: effectiveSourceId || saved.id,
          ...(effectiveCanonicalRef ? { canonical_ref: effectiveCanonicalRef } : {}),
          ...(truth?.room_id ? { room_id: truth.room_id } : {}),
          observed_at: effectiveObservedAt,
          learned_at: nowIso,
          excerpt: summary,
        }], nowIso);
        const existingClaimKeys = new Set();
        for (const item of [...(claim.positive_evidence || []), ...(claim.negative_evidence || [])]) {
          addEvidenceKeys(existingClaimKeys, item);
        }
        const evKeySet = new Set();
        if (ev[0]) addEvidenceKeys(evKeySet, ev[0]);
        const alreadyOnEitherSide = [...evKeySet].some(k => existingClaimKeys.has(k));
        const posMerge = !alreadyOnEitherSide && cleanVerdict === 'hit'
          ? mergeEvidenceLists(claim.positive_evidence || [], ev)
          : { merged: claim.positive_evidence || [], addedIndependent: 0 };
        const negMerge = !alreadyOnEitherSide && cleanVerdict === 'miss'
          ? mergeEvidenceLists(claim.negative_evidence || [], ev)
          : { merged: claim.negative_evidence || [], addedIndependent: 0 };
        if (posMerge.addedIndependent > 0 || negMerge.addedIndependent > 0) {
          const misses = cleanVerdict === 'miss' ? ((claim.consecutive_misses || 0) + 1) : 0;
          const bayes = claim.claim_type === 'preference'
            ? computeBayesianPreference(posMerge.merged, negMerge.merged, {
                p0: claim.prior_p0 ?? 0.5,
                kappa: claim.prior_kappa ?? 2,
                halfLifeHours: claim.half_life_hours ?? 336,
              })
            : null;
          const heuristicConf = cleanVerdict === 'miss'
            ? Math.max(0.1, Number(((claim.confidence ?? 0.6) * 0.65).toFixed(3)))
            : Math.min(0.95, Number(((claim.confidence ?? 0.6) + 0.06).toFixed(3)));
          const nextConf = bayes ? (bayes.unknown ? null : bayes.estimate) : heuristicConf;
          const updatedClaim = cognition.store.save(claimRecords, {
            id: claim.id,
            positive_evidence: posMerge.merged,
            negative_evidence: negMerge.merged,
            ...(bayes ? { bayesian: bayes, sample_bias: bayes.sample_bias } : {}),
            confidence: nextConf,
            consecutive_misses: misses,
            auto_apply_paused: misses >= 2 ? true : claim.auto_apply_paused,
            ...(misses >= 2 ? { narrowed_reason: cleanShort(summary || 'consecutive_prediction_misses', 220) } : {}),
            revision: (claim.revision || 1) + 1,
            updated_at: nowIso,
          });
          cognition._indexClaim(updatedClaim);
        }
      }
    }
    return saved;
  });
}

const decisionStmtsByDb = new WeakMap();
function getDecisionStmts(db) {
  if (!db) return null;
  let cached = decisionStmtsByDb.get(db);
  if (cached) return cached;
  cached = {
    byRoom: db.prepare(`SELECT data FROM records WHERE kind='${decisionRecords}' AND json_extract(data,'$.room_id')=? ORDER BY created_at DESC`),
    byGoal: db.prepare(`SELECT data FROM records WHERE kind='${decisionRecords}' AND json_extract(data,'$.goal_id')=? ORDER BY created_at DESC`),
  };
  decisionStmtsByDb.set(db, cached);
  return cached;
}

export function listDecisions(cognition, { room_id = null, decision_type = null, goal_id = null, limit = null } = {}) {
  const stmts = getDecisionStmts(cognition.store.db);
  const source = (stmts && room_id)
    ? stmts.byRoom.all(room_id).map(r => JSON.parse(r.data))
    : ((stmts && goal_id)
        ? stmts.byGoal.all(goal_id).map(r => JSON.parse(r.data))
        : cognition.store.list(decisionRecords));
  const sorted = source
    .filter(d => (!room_id || d.room_id === room_id)
      && (!decision_type || d.decision_type === decision_type)
      && (!goal_id || d.goal_id === goal_id))
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  return Number.isFinite(limit) && limit > 0 ? sorted.slice(0, limit) : sorted;
}

export function hasCompletedShadow(cognition, problemId, evidenceVersion = 1) {
  if (!problemId) return false;
  const ev = Number.isSafeInteger(Number(evidenceVersion)) ? Number(evidenceVersion) : 1;
  return cognition.store.list(decisionRecords).some(d =>
    (d.shadow === true || d.decision_type === 'l4_shadow')
    && (d.question_id === problemId || d.tension_id === problemId || d.batch_id === problemId)
    && (d.evidence_version ?? 1) >= ev
    && d.stop_reason !== 'reflection_model_unavailable'
  );
}

export { upsertOpenQuestion, resolveOpenQuestion, listOpenQuestions } from './cognition-questions.mjs';
export { recordProposalDecision, addDecisionObjection, addDecisionFeedback, reopenDecisionsForGoal, checkExecutionProposalBoundary } from './cognition-proposals.mjs';
