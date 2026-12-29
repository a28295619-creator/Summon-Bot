import {
  botById, ui, mergedRoomMessages, state, activeNodeId, roomById, isSummonHubRoom, isArchivedRoom,
  newClientId,
} from '../state.js';
import { nameOf } from '../identity.js';
import { currentRoomTasks, currentRoomWorkState } from '../work-state.js';
import { collectRoomPendingActions, activeRoomPendingRequests } from '../execution-prompts.js';
import {
  roomWorkspaceIdOf, ensureRoomFilesLoaded, resolveAllowedWorkspace, listAllWorkspaceDir,
  fetchRoomFileOrAttachmentRaw, fetchWorkspaceRaw,
} from './canvas-files.js';
import {
  collectThemeSnapshot, cacheKeyOf, activeMounts, clearPendingCanvasSend, pendingCanvasSendByRoom,
} from './canvas-state.js';
import { api, render } from '../commands.js';
import { t } from '../i18n.js';
import { isRoomCanvasActive } from './catalog.js';

const SAFE_DATA_NAME_RE = /^[A-Za-z0-9._-]{1,120}$/;

export function resolveCanvasDesignLeadId(room) {
  if (!room) return null;
  const members = (room.members || []).filter(id => id !== 'user');
  if (room.lead_bot_id && members.includes(room.lead_bot_id)) return room.lead_bot_id;
  const bots = members.map(botById).filter(Boolean);
  const lead = bots.find(b => b.role_id === 'group-lead') || bots.find(b => b.role_id === 'eggbot');
  if (lead) return lead.id;
  if (members.length === 1) return members[0];
  return null;
}

function buildRoomSnapshotForCanvas(room, loadedRoomFiles, mount) {
  const members = (room.members || []).filter(id => id !== 'user').map(id => {
    const bot = botById(id);
    return { id, name: bot?.name || nameOf(id), role_id: bot?.role_id || null, duty: bot?.public_duty || '' };
  });
  const tasks = currentRoomTasks(room);
  const workState = currentRoomWorkState(room);
  const pending = collectRoomPendingActions(room).map(it => ({
    type: it.type,
    title: it.message?.prompt?.title || it.message?.title || (it.type === 'reply' ? t('web.canvas.member_awaiting_reply', { name: it.message?.senderName || t('web.hub_feed.partner_fallback') }) : (it.task?.title || t('web.wakeups.outcome_pending'))),
    text: it.message?.content || it.message?.preview || it.task?.waiting_reason || '',
    messageId: it.message?.id || null,
    taskId: it.task?.id || null,
  }));
  const roomRemoteMessages = ui.messagesRoomId === room.id
    ? (ui.messages || [])
    : (ui.messageCache.get(room.id)?.messages || []);
  const recentMessages = mergedRoomMessages(room.id, roomRemoteMessages)
    .filter(m => !m.internalOnly && !m.promptResponse)
    .slice(-40)
    .map(m => ({
      id: m.id,
      sequence: m.sequence,
      senderId: m.senderId,
      senderName: m.senderName || nameOf(m.senderId),
      content: m.content || '',
      createdAt: m.createdAt,
      presentation: m.presentation || null,
      supersedes: m.supersedes || null,
      correctionNote: m.correctionNote || null,
      compact: Boolean(m.compact),
      attachments: (m.attachments || []).map(a => ({
        id: a.id,
        kind: a.url?.startsWith('/api/files/') ? 'file' : 'attachment',
        revision: a.revision ?? null,
        name: a.name,
        mimeType: a.mimeType,
        size: a.size,
      })),
    }));
  const roomFiles = Array.isArray(loadedRoomFiles)
    ? loadedRoomFiles
    : (ui.roomId === room.id && Array.isArray(ui.roomFiles) && ui.roomFiles.length
      ? ui.roomFiles
      : (state.files || []).filter(f => f?.space?.kind === 'room' && f.space.id === room.id));
  return {
    room: {
      id: room.id,
      name: room.name,
      room_workspace: room.room_workspace || { id: roomWorkspaceIdOf(room) },
      attached_workspaces: room.attached_workspaces || [],
      pins: room.pins || [],
    },
    members,
    tasks,
    workState,
    openPrompts: pending,
    pendingRequests: ui.roomId === room.id ? activeRoomPendingRequests().length : 0,
    recentMessages,
    files: roomFiles,
    workspaces: [
      { id: roomWorkspaceIdOf(room), role: 'room', name: room.room_workspace?.name || t('web.canvas.default_room_ws') },
      ...(room.attached_workspaces || []).map(w => ({ id: w.id, role: 'attached', name: w.name || w.id })),
    ],
    theme: collectThemeSnapshot(mount),
  };
}

export async function handleCanvasRpc(roomId, nodeId, mount, method, params = {}) {
  const key = cacheKeyOf(roomId, nodeId);
  if (activeMounts.get(key) !== mount || ui.nodeGeneration !== mount.nodeGen || activeNodeId() !== nodeId) {
    throw new Error(t('web.canvas.err_instance_expired'));
  }
  const room = roomById(roomId);
  if (!room || isSummonHubRoom(room) || isArchivedRoom(room)) {
    throw new Error(t('web.canvas.err_room_unavailable'));
  }
  const roomWsId = roomWorkspaceIdOf(room);

  if (method === 'getRoomState') {
    const files = await ensureRoomFilesLoaded(room, nodeId);
    return { result: buildRoomSnapshotForCanvas(room, files, mount) };
  }
  if (method === 'listFiles') {
    const wsId = resolveAllowedWorkspace(room, params.ws || 'room');
    const dir = String(params.dir || '').replace(/^\/+|\/+$/g, '') || '.';
    if (params.all === true) {
      const data = await listAllWorkspaceDir(wsId, dir, nodeId);
      return { result: data };
    }
    const qs = `?directory=${encodeURIComponent(dir)}${params.cursor ? `&cursor=${encodeURIComponent(params.cursor)}` : ''}`;
    const data = await api(`/api/workspaces/${encodeURIComponent(wsId)}${qs}`, 'GET', undefined, { nodeId });
    return { result: data };
  }
  if (method === 'readFile') {
    if (params.kind === 'file' || params.kind === 'attachment' || params.ws === 'file' || params.ws === 'attachment') {
      const loaded = await fetchRoomFileOrAttachmentRaw(room, params, nodeId);
      return { result: loaded, transfer: [loaded.bytes] };
    }
    const wsId = resolveAllowedWorkspace(room, params.ws || 'room');
    const relPath = String(params.path || '').trim();
    if (!relPath) throw new Error(t('web.canvas.err_missing_file_path'));
    const { bytes, mimeType, size, revision } = await fetchWorkspaceRaw(wsId, relPath, nodeId, { preview: true });
    return { result: { path: relPath, mimeType, size, revision, bytes }, transfer: [bytes] };
  }
  if (method === 'readData') return readCanvasData(roomWsId, params, nodeId);
  if (method === 'writeData') return writeCanvasData(roomWsId, params, nodeId);
  if (method === 'sendToBot') return requestCanvasSend(room, key, params, nodeId);
  throw new Error(t('web.canvas.err_unsupported_method', { method }));
}

async function readCanvasData(roomWsId, params, nodeId) {
  const name = String(params.name || '').trim();
  if (!SAFE_DATA_NAME_RE.test(name)) throw new Error(t('web.canvas.err_invalid_data_name'));
  try {
    const { bytes, revision } = await fetchWorkspaceRaw(roomWsId, `canvas/data/${name}`, nodeId);
    const text = new TextDecoder().decode(bytes);
    const parsed = /\.json$/i.test(name) ? JSON.parse(text) : text;
    // Web-only envelope metadata. The public readData result is still the file body.
    return { result: parsed, dataRevision: Number.isSafeInteger(revision) && revision >= 0 ? revision : undefined };
  } catch (err) {
    if (err?.status === 404) {
      return { result: null, dataRevision: null };
    }
    throw err;
  }
}

async function writeCanvasData(roomWsId, params, nodeId) {
  const name = String(params.name || '').trim();
  if (!SAFE_DATA_NAME_RE.test(name)) throw new Error(t('web.canvas.err_invalid_data_name_path'));
  const content = typeof params.data === 'string' ? params.data : JSON.stringify(params.data ?? {}, null, 2);
  // null is a conditional create. No read, a failed delivery or an invalid
  // revision must never turn an implicit save into an unconditional overwrite.
  const expectedRev = params.revision;
  if (expectedRev !== null && (!Number.isSafeInteger(expectedRev) || expectedRev < 0)) {
    throw new Error(t('web.canvas.err_data_revision'));
  }
  const saved = await api('/api/files', 'POST', {
    space: { kind: 'workspace', id: roomWsId },
    path: `canvas/data/${name}`,
    content_or_source: content,
    revision: expectedRev,
  }, { nodeId, clientId: newClientId() });
  return {
    result: { ok: true, path: `canvas/data/${name}`, revision: saved?.revision ?? null, saved },
    dataRevision: Number.isSafeInteger(saved?.revision) && saved.revision >= 0 ? saved.revision : undefined,
  };
}

async function requestCanvasSend(room, key, params, nodeId) {
  if (document.hidden || ui.roomId !== room.id || activeNodeId() !== nodeId || !isRoomCanvasActive(room.id, nodeId)) {
    throw new Error(t('web.canvas.err_not_foreground'));
  }
  if (params.userActivated === false) {
    throw new Error(t('web.canvas.err_user_gesture_required'));
  }
  const text = String(params.text || '').trim();
  if (!text) throw new Error(t('web.canvas.err_empty_message'));
  const tasks = currentRoomTasks(room).filter(t => ['active', 'waiting'].includes(t.status));
  let targetBotId = null;
  if (params.targetBot && params.targetBot !== 'auto') {
    if (!(room.members || []).includes(params.targetBot) || params.targetBot === 'user') {
      throw new Error(t('web.canvas.err_target_bot_not_in_room'));
    }
    targetBotId = params.targetBot;
  } else if (tasks.length === 1 && tasks[0].owner_bot_id && (room.members || []).includes(tasks[0].owner_bot_id)) {
    targetBotId = tasks[0].owner_bot_id;
  } else {
    targetBotId = resolveCanvasDesignLeadId(room);
  }
  if (!targetBotId) {
    throw new Error(t('web.canvas.err_no_lead_bot_for_send'));
  }
  const targetName = nameOf(targetBotId);
  // Require a lightweight host-side confirmation click (or prefill into composer) so canvas scripts never silently speak as the user.
  clearPendingCanvasSend(key, t('web.canvas.err_send_replaced'));
  return await new Promise((resolve, reject) => {
    pendingCanvasSendByRoom.set(key, {
      id: newClientId(),
      roomId: room.id,
      nodeId,
      text,
      targetBotId,
      targetName,
      compact: Boolean(params.compact),
      resolve: payload => resolve({ result: payload }),
      reject,
    });
    render();
  });
}
