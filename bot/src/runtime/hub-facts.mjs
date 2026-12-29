import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { summonHubRoomId } from '../../../capabilities/bot-management/roles.mjs';
import { keyOf } from '../../../capabilities/platform/contract.mjs';
import { readHubInbox } from '../../../capabilities/platform/hub-notices.mjs';
import { redactText } from '../../../capabilities/shared/redaction.mjs';

async function runningVersion(root) {
  for (const name of ['release-manifest.json', 'release.json']) {
    try {
      const { version } = JSON.parse(await readFile(join(root, name), 'utf8'));
      if (version) return version;
    } catch { /* A local runtime does not always have a packaged manifest. */ }
  }
  return null;
}

export async function hubFacts(platform, room, actor) {
  const { notices, prompts, ideas } = await readHubInbox(platform, room);
  const version = await runningVersion(platform.releaseRoot);
  const tasks = new Map(), rooms = new Map(), items = [];
  function sourceRoom(id) {
    if (!id) return null;
    if (!rooms.has(id)) {
      if (!platform.canReadRoomHistory(actor, { kind: 'room', id })) return null;
      const entry = platform.store.get('rooms', id);
      const last = room.lastSavedMessage.get(id);
      const msg = last && room.getMessage(last.id);
      const position = platform.store.get('client-read-positions', keyOf('room-read', 'user', id));
      rooms.set(id, {
        id, name: entry.name, archived: Boolean(entry.archivedAt),
        readThrough: position?.last_read_seq, readThroughAt: position?.updated_at,
        ...(!msg || msg.internalOnly || msg.card?.private_to_user || msg.prompt?.kind === 'secret' || msg.promptResponse
          ? {} : { lastEventId: msg.id, lastSequence: msg.sequence, lastAt: msg.createdAt }),
      });
    }
    return rooms.get(id);
  }
  function lookupTask(id, origin) {
    if (!origin || !id) return null;
    if (!tasks.has(id)) {
      const task = platform.tasks.get(id);
      if (task?.room_id !== origin.id) return null;
      tasks.set(id, {
        id, roomId: origin.id, title: redactText(task.title || ''), status: task.status,
        revision: task.goal_revision, updatedAt: task.updated_at, closedAt: task.terminal_at,
        latest: redactText(task.live_summary || ''), summaryAt: task.live_summary_updated_at,
        waiting: task.gate?.locked === true,
      });
    }
    return tasks.get(id).roomId === origin.id ? tasks.get(id) : null;
  }
  for (const { message, activeParts } of notices) {
    const { id, card, createdAt, updatedAt, quota } = message;
    if (card.private_to_user) continue;
    for (const part of activeParts) {
      const origin = sourceRoom(part.roomId);
      const sourceIds = new Set([part.sourceMessageId]);
      for (const entry of part.result?.deliveries || []) {
        if (entry.channel === 'source_room' && entry.status === 'delivered') sourceIds.add(entry.message_id);
      }
      const originals = [];
      if (origin) for (const sourceId of sourceIds) {
        if (!sourceId) continue;
        const msg = room.getMessage(sourceId);
        if (msg?.roomId !== origin.id || msg.card?.private_to_user || msg.internalOnly ||
            msg.prompt?.kind === 'secret' || msg.promptResponse) continue;
        originals.push(msg);
      }
      const [original] = originals;
      const task = lookupTask(part.taskId || original?.taskId, origin);
      const seenAtSource = origin && part.result?.source_displayed_room_id === origin.id
        ? part.result.source_displayed_at : undefined;
      const replies = originals.map(msg => room.replyBy(origin.id, 'user', msg.id)?.createdAt).filter(Boolean);
      items.push({
        key: id, partKey: part.partKey, kind: card.kind, room: origin?.name || card.source_room_name, roomId: origin?.id,
        mergeable: card.kind === 'relay' && !card.policy_options?.length && !card.decision_id,
        title: part.title || task?.title, urgent: card.urgent, decision: card.decision_kind,
        action: card.suggested_action, expiresAt: card.expires_at, quota, taskId: task?.id,
        eventId: original?.id, revision: part.result?.goal_revision ?? card.goal_revision,
        ownerFeedback: part.result?.adopted_state, confirmedAt: part.result?.confirmed_at || undefined,
        sourceSequence: original?.sequence, sourceDisplayedAt: seenAtSource,
        displayedAnywhereAt: part.result?.displayed_at || undefined,
        firstDisplayedInHub: part.result?.first_displayed_room_id === summonHubRoomId || undefined,
        readAt: part.result?.read_at || undefined, repliedAt: replies.sort().at(-1),
        resultRevision: part.result?.result_revision,
        summary: part.summary || (part.bundled ? task?.title || card.summary : undefined),
        ...(part.bundled ? { bundled: true, resultAt: part.result?.generated_at } : {}),
        foldIndex: part.foldIndex,
        note: card.updated_status_note, createdAt: part.at || createdAt, updatedAt: part.at || updatedAt,
      });
    }
  }
  for (const p of prompts) {
    if (p.kind === 'secret') continue;
    const msg = p.kind === 'task_waiting' ? null : room.getMessage(p.message_id);
    if (msg?.card?.private_to_user || msg?.prompt?.kind === 'secret') continue;
    const origin = sourceRoom(p.room_id);
    items.push({
      key: `q:${p.room_id}:${p.message_id || p.task_id || 'pending'}`, kind: p.kind,
      room: p.room_name, roomId: origin?.id, taskId: lookupTask(p.task_id, origin)?.id,
      waiting: true, title: p.title, content: msg?.content || p.content,
      description: p.prompt?.description, createdAt: p.created_at,
    });
  }
  for (const idea of ideas) {
    const origin = sourceRoom(idea.room_id);
    items.push({
      key: 'idea:' + idea.id, kind: 'idea', title: idea.title, summary: idea.summary,
      room: origin?.name, roomId: origin?.id, updatedAt: idea.updated_at,
    });
  }
  return { items, runningVersion: version, tasks: [...tasks.values()], rooms: [...rooms.values()] };
}
