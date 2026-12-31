import { randomUUID } from 'node:crypto';
import { reject } from './contract.mjs';
import { openQuestionRecords, decisionRecords, redactText, cleanShort, normalizeIndependentEvidence } from './cognition-evidence.mjs';
import { upsertOpenQuestion } from './cognition-questions.mjs';

// ==================== 5. Proposals, Objections & Execution Entry Boundary (P4) ====================

const IMPACT_SCOPES = new Set(['local_sample', 'broad_engineering', 'architecture', 'scope_expansion']);
const BROAD_IMPACT_SCOPES = new Set(['broad_engineering', 'architecture', 'scope_expansion']);
const PROPOSAL_FEEDBACK_SOURCES = new Set(['peer_bot', 'sample_evidence', 'user_decision', 'tool_result']);

export function recordProposalDecision(cognition, input = {}) {
  const nowIso = new Date().toISOString();
  const choice = cleanShort(input.ai_introduced_choice || input.chosen_option || input.summary || '', 360);
  if (!choice) reject('invalid_proposal', 'ai_introduced_choice is required to record a proposal decision');
  const impactScope = IMPACT_SCOPES.has(input.impact_scope) ? input.impact_scope : 'broad_engineering';
  const rawOrigin = input.original_user_request && typeof input.original_user_request === 'object'
    ? input.original_user_request
    : (typeof input.original_user_request === 'string' && input.original_user_request.trim()
      ? { excerpt: input.original_user_request.trim() }
      : {});
  const originalUserRequest = {
    origin_message_id: rawOrigin.origin_message_id || input.origin_message_id || null,
    excerpt: redactText(rawOrigin.excerpt || '', 500),
    authorization_scope: ['discuss_only', 'partial_sample', 'full_execute'].includes(rawOrigin.authorization_scope)
      ? rawOrigin.authorization_scope
      : (input.authorization_scope && ['discuss_only', 'partial_sample', 'full_execute'].includes(input.authorization_scope)
        ? input.authorization_scope
        : 'partial_sample'),
  };
  const affectedOperations = Array.isArray(input.affected_operations)
    ? input.affected_operations.map(op => cleanShort(String(op || ''))).filter(Boolean)
    : [];
  const alternatives = Array.isArray(input.alternatives)
    ? input.alternatives.map(alt => (typeof alt === 'string'
      ? { summary: cleanShort(alt), by_bot_id: input.proposed_by_bot_id || null }
      : {
          summary: cleanShort(alt?.summary || ''),
          by_bot_id: alt?.by_bot_id || null,
          message_id: alt?.message_id || null,
        })).filter(a => a.summary)
    : [];

  let openQuestionId = input.question_id || null;
  if (!openQuestionId && (BROAD_IMPACT_SCOPES.has(impactScope) || input.unresolved_reason)) {
    try {
      const oq = upsertOpenQuestion(cognition, {
        decision_impact: cleanShort(input.decision_impact || choice, 260),
        unresolved_reason: cleanShort(input.unresolved_reason || `等待独立同伴反例、小样证据或用户取舍：${choice}`, 300),
        room_id: input.room_id || null,
        goal_id: input.goal_id || null,
        visibility: input.visibility || (cognition.store.get('rooms', input.room_id || '')?.mode === 'direct' ? 'domain_private' : 'shared_signal'),
        status: 'open',
      });
      openQuestionId = oq?.id || null;
    } catch {}
  }

  const rec = cognition.store.save(decisionRecords, {
    id: input.id || `prop_${randomUUID().slice(0, 12)}`,
    decision_type: 'proposal',
    shadow: false,
    actor: input.actor || (input.proposed_by_bot_id ? { kind: 'bot', id: input.proposed_by_bot_id } : { kind: 'platform', id: 'platform' }),
    room_id: input.room_id || null,
    goal_id: input.goal_id || null,
    goal_revision: Number.isSafeInteger(Number(input.goal_revision)) ? Number(input.goal_revision) : 1,
    stop_epoch: Number.isSafeInteger(Number(input.stop_epoch)) ? Number(input.stop_epoch) : 0,
    question_id: openQuestionId,
    chosen_option: cleanShort(choice, 160),
    ai_introduced_choice: choice,
    prior_choices: [],
    original_user_request: originalUserRequest,
    impact_scope: impactScope,
    affected_operations: affectedOperations,
    alternatives,
    public_message_id: input.public_message_id || null,
    proposed_by_bot_id: input.proposed_by_bot_id || (input.actor?.kind === 'bot' ? input.actor.id : null),
    proposed_turn_id: input.proposed_turn_id || null,
    proposal_status: 'pending_review',
    objections: [],
    independent_feedback: [],
    rationale: redactText(input.rationale || '', 800),
    evidence_refs: normalizeIndependentEvidence(input.evidence_refs || [], nowIso),
    outcomes: [],
    created_at: nowIso,
    updated_at: nowIso,
  });
  cognition.emit('cognition', { action: 'proposal_recorded', id: rec.id, room_id: rec.room_id, goal_id: rec.goal_id });
  return rec;
}

export function addDecisionObjection(cognition, decisionIdOrInput, maybeInput = {}) {
  const isObj = decisionIdOrInput && typeof decisionIdOrInput === 'object';
  const decisionId = isObj ? (decisionIdOrInput.decision_id || decisionIdOrInput.id || null) : decisionIdOrInput;
  const input = isObj ? decisionIdOrInput : maybeInput;
  const impact = cleanShort(input.impact || input.summary || input.reason || '', 360);
  if (!impact) reject('invalid_objection', 'Objection impact/reason is required');
  const alternative = cleanShort(input.alternative || '', 360);
  const botId = input.bot_id || (input.actor?.kind === 'bot' ? input.actor.id : null);
  const nowIso = new Date().toISOString();

  return cognition.store.transaction(() => {
    const current = proposalForObjection({ decisionId, cognition, input, botId, impact, nowIso });

    const objections = Array.isArray(current.objections) ? [...current.objections] : [];
    const objEntry = {
      id: `obj_${randomUUID().slice(0, 8)}`,
      bot_id: botId,
      actor_kind: input.actor?.kind || (botId ? 'bot' : 'user'),
      message_id: input.message_id || null,
      turn_id: input.turn_id || null,
      impact,
      ...(alternative ? { alternative } : {}),
      resolved: false,
      created_at: nowIso,
    };
    objections.push(objEntry);

    const alternatives = Array.isArray(current.alternatives) ? [...current.alternatives] : [];
    if (alternative) {
      alternatives.push({ by_bot_id: botId, summary: alternative, message_id: input.message_id || null });
    }

    let openQuestionId = current.question_id || null;
    try {
      const oq = upsertOpenQuestion(cognition, {
        ...(openQuestionId ? { id: openQuestionId } : {}),
        decision_impact: cleanShort(current.ai_introduced_choice || current.chosen_option || impact, 260),
        unresolved_reason: cleanShort(`存在独立异议：${impact}${alternative ? `；替代方案：${alternative}` : ''}`, 300),
        room_id: current.room_id || input.room_id || null,
        goal_id: current.goal_id || input.goal_id || null,
        status: 'open',
        explicit_correction: true,
        bump_evidence: Boolean(openQuestionId),
      });
      openQuestionId = oq?.id || openQuestionId;
    } catch {}

    const nextStatus = current.proposal_status === 'rejected' ? 'rejected' : 'contested';
    const saved = cognition.store.save(decisionRecords, {
      id: current.id,
      question_id: openQuestionId,
      proposal_status: nextStatus,
      ...(objEntry.actor_kind === 'user' ? { user_approved_execution: false } : {}),
      objections,
      alternatives,
      updated_at: nowIso,
    });
    cognition.emit('cognition', { action: 'proposal_objected', id: saved.id, room_id: saved.room_id, goal_id: saved.goal_id });
    return saved;
  });
}

export function addDecisionFeedback(cognition, decisionId, {
  source_kind = 'peer_bot',
  actor_kind = 'bot',
  actor_id = null,
  room_id = null,
  message_id = null,
  turn_id = null,
  verdict = 'note', // approve | revise | reject | object | note
  summary = '',
  revised_choice = null,
  artifact_version = null,
  authorization_scope = null, // optional: partial_sample | full_execute on user_decision
  verified_user_message = null,
  verified_evidence_ref = null,
} = {}) {
  if (!decisionId) reject('invalid_arguments', 'decision_id is required');
  if (!PROPOSAL_FEEDBACK_SOURCES.has(source_kind)) {
    reject('invalid_feedback_source', `Unsupported feedback source_kind: ${source_kind}`, 400);
  }
  const cleanVerdict = ['approve', 'revise', 'reject', 'object', 'note'].includes(verdict) ? verdict : 'note';
  const nowIso = new Date().toISOString();

  return cognition.store.transaction(() => {
    const current = validateFeedback({ cognition, decisionId, room_id, source_kind, actor_kind, cleanVerdict, revised_choice, verified_user_message, turn_id, verified_evidence_ref, actor_id, message_id });

    const feedbackList = Array.isArray(current.independent_feedback) ? [...current.independent_feedback] : [];
    const entry = {
      id: `fb_${randomUUID().slice(0, 8)}`,
      source_kind,
      actor_id: actor_id || null,
      message_id: verified_user_message?.id || message_id || null,
      turn_id: turn_id || null,
      verdict: cleanVerdict,
      summary: cleanShort(summary || '', 360),
      ...(artifact_version ? { artifact_version: cleanShort(String(artifact_version), 64) } : {}),
      ...(verified_evidence_ref ? { evidence_ref: verified_evidence_ref } : {}),
      created_at: nowIso,
    };
    feedbackList.push(entry);

    const { nextChoice, priorChoices, nextStatus, userApprovedExecution, nextOriginalUserReq, objections } = feedbackState({ current, authorization_scope, cleanVerdict, source_kind, actor_id, verified_user_message, message_id, turn_id, summary, nowIso, revised_choice });
    // Note: cleanVerdict === 'note' preserves current proposal_status — receiving a reply alone does not resolve a dispute!

    const saved = cognition.store.save(decisionRecords, {
      id: current.id,
      chosen_option: cleanShort(nextChoice),
      ai_introduced_choice: nextChoice,
      prior_choices: priorChoices,
      proposal_status: nextStatus,
      user_approved_execution: userApprovedExecution,
      ...(nextOriginalUserReq ? { original_user_request: nextOriginalUserReq } : {}),
      objections,
      independent_feedback: feedbackList,
      updated_at: nowIso,
    });

    if (current.question_id && ['approved', 'revised', 'rejected'].includes(nextStatus)) {
      try {
        const oq = cognition.store.get(openQuestionRecords, current.question_id);
        if (oq && ['open', 'waiting'].includes(oq.status)) {
          cognition.store.save(openQuestionRecords, { id: oq.id, status: 'resolved', updated_at: nowIso });
        }
      } catch {}
    }

    cognition.emit('cognition', { action: 'proposal_feedback', id: saved.id, status: saved.proposal_status });
    return saved;
  });
}

export function reopenDecisionsForGoal(cognition, {
  roomId = null,
  goalId = null,
  reason = '',
  artifactVersion = null,
  userMessageId = null,
  actor = null,
  rejectDirection = false,
} = {}) {
  if (!roomId && !goalId) return [];
  const nowIso = new Date().toISOString();
  const verifiedUserMsg = userMessageId
    ? (() => {
        const msg = cognition.store.get('messages', userMessageId);
        return (msg && msg.senderId === 'user' && !msg.delegatedBy && (!roomId || msg.roomId === roomId)) ? msg : null;
      })()
    : null;
  const isVerifiedUser = Boolean(verifiedUserMsg);
  const actualActorId = isVerifiedUser ? 'user' : (actor?.id || 'bot');
  const cleanReason = cleanShort(
    reason || (isVerifiedUser ? '作品或方向被用户否决，需重开受影响选择' : '任务重开迭代，复核关联选择'),
    320,
  );
  // #11: When goalId is specified, reopen ONLY proposals bound to that goalId (do not sweep unrelated room-wide proposals).
  const matching = cognition.store.list(decisionRecords).filter(d =>
    d && d.decision_type === 'proposal'
    && (!roomId || d.room_id === roomId)
    && (goalId ? d.goal_id === goalId : true)
    && ['approved', 'revised', 'pending_review'].includes(d.proposal_status),
  );
  const reopened = [];
  cognition.store.transaction(() => {
    for (const dec of matching) {
      const fb = Array.isArray(dec.independent_feedback) ? [...dec.independent_feedback] : [];
      fb.push({
        id: `fb_${randomUUID().slice(0, 8)}`,
        source_kind: isVerifiedUser ? 'user_decision' : 'reopen',
        actor_id: actualActorId,
        message_id: verifiedUserMsg?.id || null,
        verdict: isVerifiedUser ? (rejectDirection ? 'reject' : 'object') : 'note',
        summary: cleanReason,
        ...(artifactVersion ? { artifact_version: cleanShort(String(artifactVersion), 64) } : {}),
        created_at: nowIso,
      });
      const nextStatus = isVerifiedUser
        ? (rejectDirection ? 'rejected' : 'contested')
        : dec.proposal_status;
      const saved = cognition.store.save(decisionRecords, {
        id: dec.id,
        proposal_status: nextStatus,
        independent_feedback: fb,
        updated_at: nowIso,
      });
      reopened.push(saved);
      if (isVerifiedUser && dec.question_id) {
        const oq = cognition.store.get(openQuestionRecords, dec.question_id);
        if (oq) {
          cognition.store.save(openQuestionRecords, {
            id: oq.id,
            ...(dec.goal_id && !oq.goal_id ? { goal_id: dec.goal_id } : {}),
            status: 'open',
            unresolved_reason: cleanReason,
            explicit_correction: true,
            evidence_version: (oq.evidence_version || 1) + 1,
            updated_at: nowIso,
          });
        }
      }
    }
    if (isVerifiedUser && !reopened.length && roomId) {
      upsertOpenQuestion(cognition, {
        decision_impact: cleanShort(`重开方向选择（${artifactVersion || '交付版本'}被否决）`, 260),
        unresolved_reason: cleanReason,
        room_id: roomId,
        goal_id: goalId || null,
        status: 'open',
        explicit_correction: true,
        bump_evidence: true,
      });
    }
  });
  return reopened;
}

export function checkExecutionProposalBoundary(_cognition, {
  expectedGoalRevision = null,
  liveGoalRevision = null,
  stopEpoch = null,
  liveStopEpoch = null,
} = {}) {
  // Enforce hard stop-epoch isolation only; stop generating repetitive historical proposal boilerplate soft notices.
  const stale = staleProposalScope({ stopEpoch, liveStopEpoch, expectedGoalRevision, liveGoalRevision });
  if (stale && stale.code === 'stop_epoch_stale') return stale;
  return { allowed: true };
}

function validateFeedback({ cognition, decisionId, room_id, source_kind, actor_kind, cleanVerdict, revised_choice, verified_user_message }) {
  const current = cognition.store.get(decisionRecords, decisionId);
  if (!current || current.decision_type !== 'proposal') {
    reject('decision_not_found', `Proposal decision not found: ${decisionId}`, 404);
  }
  if (room_id && current.room_id && current.room_id !== room_id) {
    reject('decision_forbidden', 'Cannot record feedback on a decision belonging to another Room', 403);
  }

  // Keep truthful user provenance: bots cannot claim user_decision without a real user message in this room.
  if (source_kind === 'user_decision' && actor_kind !== 'user') {
    if (!verified_user_message || verified_user_message.sender_id !== 'user') {
      reject('unverified_user_decision', 'Bot 代录 user_decision 必须附带本群真实用户消息的 message_id，不能自行把判断登记为用户同意。', 403);
    }
    if (current.room_id && verified_user_message.room_id && verified_user_message.room_id !== current.room_id) {
      reject('unverified_user_decision', '提供的用户消息不属于该提议所在的群聊。', 403);
    }
  }

  if (cleanVerdict === 'revise' && (!revised_choice || !String(revised_choice).trim())) {
    reject('invalid_arguments', 'verdict:"revise" requires a non-empty revised_choice');
  }
  return current;
}

function reviseChoice({ source_kind, isUserRejected, current, objections, priorChoices, nextChoice, nowIso, actor_id, revised_choice, requestedAuthScope, nextStatus, userApprovedExecution, nextOriginalUserReq }) {
  if (source_kind === 'user_decision' || !isUserRejected) {
    priorChoices.push({ choice: nextChoice, replaced_at: nowIso, by: actor_id || source_kind });
    nextChoice = cleanShort(revised_choice);
  }
  if (source_kind === 'user_decision') {
    for (const o of objections) o.resolved = true;
    if (requestedAuthScope === 'discuss_only') {
      nextStatus = 'revised';
      userApprovedExecution = false;
      nextOriginalUserReq = { ...(nextOriginalUserReq || {}), authorization_scope: 'discuss_only' };
    } else if (requestedAuthScope === 'partial_sample') {
      nextStatus = 'revised';
      userApprovedExecution = false;
      nextOriginalUserReq = { ...(nextOriginalUserReq || {}), authorization_scope: 'partial_sample' };
    } else if (requestedAuthScope === 'full_execute') {
      nextStatus = 'approved';
      userApprovedExecution = true;
      nextOriginalUserReq = { ...(nextOriginalUserReq || {}), authorization_scope: 'full_execute' };
    } else {
      // Omitted optional authorization_scope MUST strictly preserve the existing authorization scope without silent escalation!
      const existingScope = nextOriginalUserReq?.authorization_scope || 'partial_sample';
      nextStatus = existingScope === 'full_execute' || userApprovedExecution ? 'approved' : 'revised';
    }
  } else if (!isUserRejected && current.original_user_request?.authorization_scope !== 'discuss_only' && !objections.some(o => !o.resolved && o.actor_kind === 'user')) {
    // Peer or sample-backed revision still needs clean state: resolves bot-only objections if backed by sample evidence, otherwise enters revised (non-broad-escalating) or stays contested if unresolved objections exist
    if (source_kind === 'sample_evidence' || source_kind === 'tool_result') {
      for (const o of objections) {
        if (o.actor_kind !== 'user') o.resolved = true;
      }
      nextStatus = 'revised';
    } else {
      nextStatus = objections.some(o => !o.resolved) ? 'contested' : 'revised';
    }
  }
  return { nextChoice, nextStatus, userApprovedExecution, nextOriginalUserReq };
}

function feedbackState({ current, authorization_scope, cleanVerdict, source_kind, actor_id, verified_user_message, message_id, turn_id, summary, nowIso, revised_choice }) {
  let nextStatus = current.proposal_status || 'pending_review';
  let nextChoice = current.ai_introduced_choice || current.chosen_option;
  const priorChoices = Array.isArray(current.prior_choices) ? [...current.prior_choices] : [];
  const objections = Array.isArray(current.objections) ? [...current.objections] : [];
  let userApprovedExecution = Boolean(current.user_approved_execution);
  let nextOriginalUserReq = current.original_user_request ? { ...current.original_user_request } : null;
  const requestedAuthScope = ['discuss_only', 'partial_sample', 'full_execute'].includes(authorization_scope)
    ? authorization_scope
    : null;

  const isUserRejected = current.proposal_status === 'rejected';
  if (cleanVerdict === 'reject') {
    if (source_kind === 'user_decision') {
      nextStatus = 'rejected';
      userApprovedExecution = false;
    } else if (!isUserRejected) {
      nextStatus = 'contested';
    }
  } else if (cleanVerdict === 'object') {
    if (!isUserRejected || source_kind === 'user_decision') {
      nextStatus = isUserRejected ? 'rejected' : 'contested';
    }
    if (source_kind === 'user_decision') userApprovedExecution = false;
    objections.push({
      id: `obj_${randomUUID().slice(0, 8)}`,
      bot_id: source_kind === 'peer_bot' ? actor_id : null,
      actor_kind: source_kind === 'user_decision' ? 'user' : 'bot',
      message_id: verified_user_message?.id || message_id || null,
      turn_id: turn_id || null,
      impact: cleanShort(summary || '提出异议', 360),
      resolved: false,
      created_at: nowIso,
    });
  } else if (cleanVerdict === 'revise') {
    ({ nextChoice, nextStatus, userApprovedExecution, nextOriginalUserReq } = reviseChoice({ source_kind, isUserRejected, current, objections, priorChoices, nextChoice, nowIso, actor_id, revised_choice, requestedAuthScope, nextStatus, userApprovedExecution, nextOriginalUserReq }));
  } else if (cleanVerdict === 'approve') {
    if (source_kind === 'user_decision') {
      nextStatus = 'approved';
      for (const o of objections) o.resolved = true;
      if (requestedAuthScope === 'discuss_only') {
        userApprovedExecution = false;
        nextOriginalUserReq = { ...(nextOriginalUserReq || {}), authorization_scope: 'discuss_only' };
      } else if (requestedAuthScope === 'partial_sample') {
        userApprovedExecution = false;
        nextOriginalUserReq = { ...(nextOriginalUserReq || {}), authorization_scope: 'partial_sample' };
      } else if (requestedAuthScope === 'full_execute') {
        userApprovedExecution = true;
        nextOriginalUserReq = { ...(nextOriginalUserReq || {}), authorization_scope: 'full_execute' };
      } else if (nextOriginalUserReq?.authorization_scope === 'full_execute') {
        userApprovedExecution = true;
      }
    } else if (source_kind === 'sample_evidence' || source_kind === 'tool_result') {
      const hasUnresolvedUserObj = objections.some(o => !o.resolved && o.actor_kind === 'user');
      if (current.proposal_status !== 'rejected' && current.original_user_request?.authorization_scope !== 'discuss_only' && !hasUnresolvedUserObj) {
        nextStatus = 'approved';
        for (const o of objections) {
          if (o.actor_kind !== 'user') o.resolved = true;
        }
      }
    } else if (source_kind === 'peer_bot') {
      // Peer agreement clears pending_review ONLY for already full_execute authorized work (never escalates discuss_only or partial_sample to full engineering!)
      if (nextStatus === 'pending_review' && current.original_user_request?.authorization_scope === 'full_execute') {
        nextStatus = 'approved';
      }
    }
  }
  return { nextChoice, priorChoices, nextStatus, userApprovedExecution, nextOriginalUserReq, objections };
}

function proposalForObjection({ decisionId, cognition, input, botId, impact, nowIso }) {
  let current = decisionId ? cognition.store.get(decisionRecords, decisionId) : null;
  if (decisionId) {
    // Explicit decisionId MUST exist, be a proposal, and belong to caller's room (prevent cross-room mutation or silent re-creation!)
    if (!current || current.decision_type !== 'proposal') {
      reject('decision_not_found', `Proposal decision not found: ${decisionId}`, 404);
    }
    if (input.room_id && current.room_id && current.room_id !== input.room_id) {
      reject('decision_forbidden', 'Cannot object to a decision belonging to another Room', 403);
    }
  } else if (input.room_id) {
    // Allow any specialist to attach a newly discovered objection directly onto an in-flight room/goal
    // even when the original assumption slipped past the entry boundary without a pre-existing proposal!
    current = cognition.store.save(decisionRecords, {
      id: `prop_${randomUUID().slice(0, 12)}`,
      decision_type: 'proposal',
      shadow: false,
      actor: input.actor || (botId ? { kind: 'bot', id: botId } : { kind: 'platform', id: 'platform' }),
      room_id: input.room_id,
      goal_id: input.goal_id || null,
      goal_revision: Number.isSafeInteger(Number(input.goal_revision)) ? Number(input.goal_revision) : 1,
      stop_epoch: Number.isSafeInteger(Number(input.stop_epoch)) ? Number(input.stop_epoch) : 0,
      question_id: null,
      chosen_option: cleanShort(input.ai_introduced_choice || impact, 160),
      ai_introduced_choice: cleanShort(input.ai_introduced_choice || impact, 360),
      prior_choices: [],
      original_user_request: {
        origin_message_id: input.origin_message_id || null,
        excerpt: '',
        authorization_scope: 'partial_sample',
      },
      impact_scope: IMPACT_SCOPES.has(input.impact_scope) ? input.impact_scope : 'broad_engineering',
      affected_operations: Array.isArray(input.affected_operations) ? input.affected_operations : [],
      alternatives: [],
      public_message_id: input.message_id || null,
      proposed_by_bot_id: null,
      proposed_turn_id: null,
      proposal_status: 'contested',
      objections: [],
      independent_feedback: [],
      rationale: '',
      evidence_refs: [],
      outcomes: [],
      created_at: nowIso,
      updated_at: nowIso,
    });
  }
  if (!current) reject('decision_not_found', `Decision not found: ${decisionId}`, 404);
  return current;
}

function staleProposalScope({ stopEpoch, liveStopEpoch, expectedGoalRevision, liveGoalRevision }) {
  // 1. Stop epoch fence (highest priority)
  if (Number.isSafeInteger(stopEpoch) && Number.isSafeInteger(liveStopEpoch) && liveStopEpoch > stopEpoch) {
    return {
      allowed: false,
      code: 'stop_epoch_stale',
      reason: '该群已触发更新的停止指令，旧操作不可继续落地。',
      stop_epoch: stopEpoch,
      live_stop_epoch: liveStopEpoch,
    };
  }
  // 2. Explicit goal_revision check: NEVER silently rewrite stale operation's version to latest!
  if (Number.isSafeInteger(expectedGoalRevision) && Number.isSafeInteger(liveGoalRevision) && expectedGoalRevision < liveGoalRevision) {
    return {
      allowed: false,
      code: 'goal_revision_stale',
      reason: `目标范围已更新至 g${liveGoalRevision}（当前操作依据旧版 g${expectedGoalRevision}），请先核对最新目标原话与变更后再决定是否续接。`,
      expected_goal_revision: expectedGoalRevision,
      live_goal_revision: liveGoalRevision,
    };
  }
}
