import { groupLeadRole, eggbotRole } from '../../../capabilities/bot-management/roles.mjs';
import { isFormalProjectLead, isSoleMentionTo } from '../../../capabilities/chatroom/message-data.mjs';

export function batchHasImages(batch, msgById, room) {
  if (Array.isArray(room?.pins) && room.pins.some(p => p?.kind === 'file' || p?.kind === 'workspace_file')) return true;
  for (const route of batch) {
    const atts = route.event?.attachments || msgById?.get?.(route.event_id)?.attachments || [];
    if (Array.isArray(atts) && atts.some(a => String(a?.mimeType || a?.mime_type || '').startsWith('image/'))) return true;
  }
  return false;
}

export function buildTaskOwnershipMaps(roomTasks) {
  const list = Array.isArray(roomTasks) ? roomTasks : [];
  const taskOwnerById = new Map(list.map(t => [t.id, t.owner_bot_id]));
  const taskStepOwnersById = new Map(list.map(t => [
    t.id,
    new Set((t.steps || []).filter(s => !['done', 'completed', 'skipped'].includes(s.status) && s.owner).map(s => s.owner)),
  ]));
  return { taskOwnerById, taskStepOwnersById };
}

function classifyBatchTargets(batch, botId, msgById, roomTasks, { isGroupLead = false, isFormalLead = false, hasSpecialistMember = false } = {}) {
  const directMainIds = new Set();
  const needsEvalRoutes = [];
  let directFromUser = false;
  let directFromKickoff = false;
  const { taskOwnerById, taskStepOwnersById } = buildTaskOwnershipMaps(roomTasks);
  for (const route of batch) {
    const ev = route.event;
    const stored = msgById.get(route.event_id);
    const authorKind = ev?.author?.kind || (stored?.senderId === 'user' ? 'user' : stored?.senderId === 'system' ? 'platform' : 'bot');
    const mentions = ev?.mentions || stored?.mentions || [];
    const replyToId = typeof ev?.reply_to === 'string' ? ev.reply_to : (ev?.reply_to?.id || stored?.replyTo || null);
    const repliedAuthor = replyToId ? msgById.get(replyToId)?.senderId : null;
    const promptTargetId = ev?.prompt_response?.prompt_message_id || stored?.promptResponse?.prompt_message_id || null;
    const promptAuthor = promptTargetId ? msgById.get(promptTargetId)?.senderId : null;
    const taskId = ev?.task_id || stored?.taskId || null;
    const taskOwner = taskId ? taskOwnerById.get(taskId) : null;
    const stepOwners = taskId ? taskStepOwnersById.get(taskId) : null;
    const isStepOwner = Boolean(stepOwners?.has(botId));
    const isSelfTask = Boolean((taskOwner && taskOwner === botId) || isStepOwner);
    const isPureDetailsBot = authorKind === 'bot'
      && !(ev?.text || stored?.content || '').trim()
      && Boolean((ev?.details || stored?.details || '').trim());
    const isKickoff = Boolean(ev?.room_kickoff || stored?.roomKickoff);

    const mentionedSelf = mentions.includes(botId);
    const repliedSelf = repliedAuthor === botId || promptAuthor === botId;
    const isUnclaimedLeadKickoff = Boolean(isGroupLead && !hasSpecialistMember && isKickoff && mentions.length === 0);
    const anchoredToSelf = Boolean(isSelfTask && authorKind === 'user');

    if (isFormalLead) {
      // Formal project room Summon lead:
      // - User messages addressing/replying/anchored to lead (and unclaimed kickoffs) go to directMainIds (evaluated through fast_read for user).
      // - Fresh non-reply internal messages mentioning ONLY Summon go straight to main.
      // - Reply-based sole-@Summon internal messages and public specialist posts go through fast_read to decide main vs quiet.
      const isFreshSoleEscalation = Boolean(
        isPureDetailsBot && !replyToId && isSoleMentionTo({ mentions }, botId),
      );
      const isDirectUserAddress = Boolean(authorKind === 'user' && (mentionedSelf || repliedSelf || anchoredToSelf));
      if (isDirectUserAddress || isFreshSoleEscalation || isUnclaimedLeadKickoff) {
        directMainIds.add(route.event_id);
        if (authorKind === 'user') directFromUser = true;
        if (isKickoff) directFromKickoff = true;
      } else {
        needsEvalRoutes.push(route);
      }
      continue;
    }

    const isLeadMultiMentionHandoff = Boolean(
      isGroupLead && isPureDetailsBot && mentionedSelf && mentions.length >= 2 && !repliedSelf,
    );

    if ((mentionedSelf && !isLeadMultiMentionHandoff) || repliedSelf || anchoredToSelf || isUnclaimedLeadKickoff) {
      directMainIds.add(route.event_id);
      if (authorKind === 'user') directFromUser = true;
      if (isKickoff) directFromKickoff = true;
    } else {
      // Never blindly quiet non-mentioned or other-owner task messages in code;
      // let each member's own fast_read model decide whether to stay quiet or chime in.
      needsEvalRoutes.push(route);
    }
  }
  return {
    directMainIds,
    needsEvalRoutes,
    directFromUser,
    directFromKickoff,
  };
}

export function collectBatchSnapshot(reader, bot, roomId, batch) {
  const room = reader.platform.room.room(roomId, bot.id);
  const liveBot = reader.platform.store.get('platform-bots', bot.id) || bot;
  const isFormalLead = isFormalProjectLead(room, bot.id, liveBot);
  const batchSequences = batch.map(route => route.event?.sequence).filter(Number.isSafeInteger);
  const latestEnd = Math.max(reader.platform.room.observationEnd(roomId, bot.id), ...batchSequences);
  const snapshot = reader.platform.room.publicHistory(roomId, bot.id, latestEnd, isFormalLead
    ? { leadView: true, includeIds: new Set(batch.map(r => r.event_id)) }
    : null);

  const isGroupLead = room.mode === 'group' && (
    room.lead_bot_id === bot.id || liveBot.built_in_role?.id === groupLeadRole
  );
  const needsRoomTitle = isGroupLead && room.auto_title_pending === true;
  const userMessageIds = new Set();
  for (const msg of snapshot.messages) if (msg.senderId === 'user') userMessageIds.add(msg.id);
  for (const route of batch) if (route.event?.author?.kind === 'user') userMessageIds.add(route.event_id);
  const namingContext = needsRoomTitle
    ? { needsRoomTitle, allowDeferNaming: userMessageIds.size <= 1 }
    : null;

  // Deterministic structural fast-paths: rely strictly on unambiguous structured routing fields
  // (direct @mentions, reply_to, prompt_response, task/step owner); never silently swallow
  // unmentioned pure-details internal handoffs, lead multi-mention CCs, or mixed-batch siblings.
  const msgById = new Map(snapshot.messages.map(msg => [msg.id, msg]));
  const roomTasks = reader.platform.tasks?.listForRoom?.(roomId) || [];
  const fallbackContext = { msgById, roomTasks };
  const fallbackRouteForId = reader.makeFallbackRouteResolver(bot.id, roomId, batch, fallbackContext);
  return { room, liveBot, snapshot, isGroupLead, isFormalLead, namingContext, msgById, roomTasks, fallbackContext, fallbackRouteForId };
}

export function planBatchRouting({ reader, bot, roomId, batch, eventIds, room, liveBot, isGroupLead, isFormalLead = false, namingContext, msgById, roomTasks }) {
  const selfMainJobEarly = reader.runtime.activeRoomMainJob?.(bot.id, roomId) || null;
  const selfRoleEarly = liveBot.built_in_role?.id || 'default';
  let preResolvedDecisions = null;
  let evalBatch = batch;
  let evalEventIds = eventIds;
  const forcedMainIds = new Set();

  if (!namingContext) {
    const hasSpecialistMember = (room.members || []).some(memberId => {
      if (memberId === 'user') return false;
      const memberRole = reader.platform.store.get('platform-bots', memberId)?.built_in_role?.id || 'default';
      return memberRole !== groupLeadRole && memberRole !== eggbotRole;
    });
    const {
      directMainIds,
      needsEvalRoutes,
      directFromUser,
      directFromKickoff,
    } = classifyBatchTargets(batch, bot.id, msgById, roomTasks, { isGroupLead, isFormalLead, hasSpecialistMember });

    if (directMainIds.size > 0) {
      if (selfMainJobEarly || (selfRoleEarly !== eggbotRole && directFromUser)) {
        // Always enforce delivery via forcedMainIds even while main is busy (so fast_read chooses hint/interrupt vs queue
        // without ever silently dropping a direct user message or fresh sole-@Summon escalation as quiet!).
        for (const id of directMainIds) forcedMainIds.add(id);
        evalBatch = batch;
        evalEventIds = eventIds;
      } else {
        const activity = directFromUser
          ? '正在查看你的消息'
          : (directFromKickoff ? '正在承接新群开场任务' : '正在承接同伴交接');
        const resolvedMap = new Map();
        for (const id of directMainIds) resolvedMap.set(id, { route: 'main', track: 'normal', activity, fallback: false });
        if (needsEvalRoutes.length === 0) {
          return { direct: resolvedMap };
        }
        preResolvedDecisions = resolvedMap;
        evalBatch = needsEvalRoutes;
        evalEventIds = needsEvalRoutes.map(r => r.event_id);
      }
    }
  }
  return { preResolvedDecisions, evalBatch, evalEventIds, forcedMainIds };
}
