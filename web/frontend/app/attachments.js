import { readList } from './client.js';
import { api, render, toast } from './commands.js';
import { esc, icon } from './dom.js';
import { t } from './i18n.js';
import { attachmentSize, attachmentUrl } from './media.js';
import { persistClientSession } from './session.js';
import {
  activeNodeId, attachmentDrafts, attachmentLimit, attachmentMaxBytes, attachmentStreamThreshold,
  composerKey, newClientId, protocolVersion, roomById, sameRef, state, ui,
} from './state.js';

export function renderAttachmentDrafts() {
  const items = attachmentDrafts();
  if (!items.length) return '';
  const sending = ui.sendingRooms.has(composerKey(ui.roomId));
  return `<div class="attachment-drafts" aria-label="${esc(t('web.attachments.drafts_a11y'))}">${items.map(item => {
    const preview = item.preview || attachmentUrl(item.attachment, true);
    const status = {
      uploading: t('web.attachments.uploading'),
      staged: t('web.attachments.staged'),
      error: item.error || t('web.attachments.upload_failed'),
    }[item.status] ?? attachmentSize(item.size);
    const canUpload = item.file && ['error','staged'].includes(item.status);
    if (preview) {
      return `<div class="attachment-draft is-image ${item.status === 'error' ? 'attachment-error' : ''}" title="${esc(item.name)}">
        <img src="${esc(preview)}" alt="${esc(item.name)}" decoding="async">
        ${item.status === 'uploading' ? `<span class="attachment-draft-overlay" aria-label="${esc(t('web.attachments.uploading'))}">…</span>` : ''}
        ${canUpload ? `<button type="button" class="attachment-draft-retry" data-action="retry-attachment" data-id="${esc(item.key)}" aria-label="${esc(t('web.attachments.reupload_a11y', { name: item.name }))}" ${ui.protocolReady ? '' : 'disabled'}>${icon('upload', 14)}</button>` : ''}
        <button type="button" class="attachment-draft-remove" data-action="remove-attachment" data-id="${esc(item.key)}" aria-label="${esc(t('web.attachments.remove_a11y', { name: item.name }))}" ${sending ? 'disabled' : ''}>${icon('close', 12)}</button>
      </div>`;
    }
    return `<div class="attachment-draft is-file ${item.status === 'error' ? 'attachment-error' : ''}">
      <span class="attachment-draft-icon">${icon('file', 20)}</span>
      <span class="attachment-draft-copy"><strong>${esc(item.name)}</strong><small role="status">${esc(status)}</small></span>
      ${canUpload ? `<button type="button" class="icon-button" data-action="retry-attachment" data-id="${esc(item.key)}"
        aria-label="${esc(t('web.attachments.reupload_a11y', { name: item.name }))}" ${ui.protocolReady ? '' : 'disabled'}>${icon('upload', 16)}</button>` : ''}
      <button type="button" class="attachment-draft-remove" data-action="remove-attachment" data-id="${esc(item.key)}"
        aria-label="${esc(t('web.attachments.remove_a11y', { name: item.name }))}" ${sending ? 'disabled' : ''}>${icon('close', 12)}</button></div>`;
  }).join('')}</div>`;
}
export function chooseAttachments(accept = '') {
  const roomId = ui.roomId, nodeId = activeNodeId();
  if (!roomById(roomId) || ui.sendingRooms.has(composerKey(roomId))) return;
  const input = document.createElement('input');
  input.type = 'file'; input.hidden = true; input.multiple = true;
  if (accept) input.accept = accept;
  document.body.append(input);
  input.addEventListener('change', () => { const files = [...(input.files || [])]; input.remove(); if (nodeId === activeNodeId()) void addAttachments(roomId, files); }, { once: true });
  input.addEventListener('cancel', () => input.remove(), { once: true });
  input.click();
  ui.menu = null; render();
}
export function matchAuthorizedWorkspaceFile(localPath) {
  if (!localPath) return null;
  const candidates = [...(state.workspaces || [])];
  const seen = new Set(candidates.map(w => w?.id).filter(Boolean));
  const currentRoom = roomById(ui.roomId);
  const roomsToCheck = [currentRoom, ...(state.rooms || [])].filter(Boolean);
  for (const r of roomsToCheck) {
    if (r.room_workspace?.id && !seen.has(r.room_workspace.id)) {
      seen.add(r.room_workspace.id);
      candidates.push(r.room_workspace);
    }
    for (const att of (r.attached_workspaces || [])) {
      if (att?.id && !seen.has(att.id)) {
        seen.add(att.id);
        candidates.push(att);
      }
    }
  }
  if (!candidates.length) return null;
  const norm = value => String(value || '').replace(/\\/g, '/').replace(/\/+$/, '');
  const target = norm(localPath);
  const lowerTarget = target.toLowerCase();
  let best = null;
  for (const ws of candidates) {
    const root = norm(ws.path);
    if (!root) continue;
    const prefix = root.toLowerCase() + '/';
    if (lowerTarget.startsWith(prefix)) {
      const rel = target.slice(root.length + 1);
      if (rel && !rel.split('/').some(p => !p || p === '.' || p === '..')) {
        if (!best || root.length > best.rootLen) best = { workspace_id: ws.id, path: rel, rootLen: root.length };
      }
    }
  }
  return best ? { kind: 'workspace_file', workspace_id: best.workspace_id, path: best.path } : null;
}
export async function addAttachments(roomId, files) {
  if (!roomById(roomId)) return;
  const nodeId = activeNodeId();
  const items = ui.draftAttachments[composerKey(roomId)] ||= [], added = [];
  const localPaths = files.map(file => window.SummonDesktop?.getPathForFile?.(file) || '');
  if (localPaths.some(Boolean) && (!Array.isArray(state.workspaces) || !state.workspaces.length)) {
    try { const workspaces = await readList('/api/workspaces'); if (nodeId === activeNodeId()) state.workspaces = workspaces; } catch {}
    if (nodeId !== activeNodeId()) return;
  }
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const localPath = localPaths[i];
    const wsRef = localPath ? matchAuthorizedWorkspaceFile(localPath) : null;
    if (wsRef) {
      addDraftReference(roomId, wsRef);
      toast(t('web.attachments.linked_ws_file', { path: wsRef.path }));
      continue;
    }
    if (items.length >= attachmentLimit) { toast(t('web.attachments.limit_exceeded', { limit: attachmentLimit }), true); break; }
    if (file.size > attachmentMaxBytes) { toast(t('web.attachments.size_exceeded_100mb', { name: file.name }), true); continue; }
    const item = { key: newClientId(), file, name: file.name || 'clipboard-file', size: file.size, status: 'staged',
      preview: /^image\/(png|jpeg|gif|webp)$/.test(file.type) ? URL.createObjectURL(file) : '' };
    items.push(item); added.push(item);
  }
  render();
  void persistClientSession();
  for (const item of added) if (ui.protocolReady && attachmentDrafts(roomId).includes(item)) await uploadAttachment(roomId, item);
}
export async function uploadAttachment(roomId, item) {
  const nodeId = activeNodeId();
  item.status = 'uploading'; item.error = ''; render();
  try {
    const mimeType = item.file.type || 'application/octet-stream';
    const useStream = item.file.size > attachmentStreamThreshold || /^(?:video|audio)\//i.test(mimeType);
    let attachment;
    if (useStream) {
      const baseUrl = window.SummonHub?.apiPath?.('/api/attachments', nodeId) || '/api/attachments';
      const sep = baseUrl.includes('?') ? '&' : '?';
      const targetUrl = `${baseUrl}${sep}name=${encodeURIComponent(item.name || 'attachment')}`;
      const response = await fetch(targetUrl, {
        method: 'POST',
        headers: {
          'X-Summon-Protocol': String(protocolVersion),
          'X-Summon-Client-Id': item.key,
          'Content-Type': mimeType,
          'X-Attachment-Name': encodeURIComponent(item.name || 'attachment'),
        },
        body: item.file,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error?.message || data?.error || t('web.attachments.upload_failed_status', { status: response.status }));
      attachment = data;
    } else {
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = () => reject(new Error(t('web.attachments.read_failed'))); reader.readAsDataURL(item.file);
      });
      attachment = await api('/api/attachments', 'POST', { name: item.name, mimeType, data }, { clientId:item.key, nodeId });
    }
    if (!attachmentUrl(attachment)) throw new Error(t('web.attachments.upload_incomplete'));
    item.attachment = attachment; item.status = 'ready'; delete item.file;
  } catch (error) { item.status = 'error'; item.error = error.message; }
  persistClientSession();
  if (ui.roomId === roomId) render();
}
export function removeAttachment(key) {
  if (ui.sendingRooms.has(composerKey(ui.roomId))) return;
  const items = attachmentDrafts(), item = items.find(item => item.key === key);
  if (item?.preview) URL.revokeObjectURL(item.preview);
  ui.draftAttachments[composerKey(ui.roomId)] = items.filter(item => item.key !== key); render();
}

export function addDraftReference(roomId, ref) {
  const selected = ui.draftReferences[composerKey(roomId)] ||= [];
  if (!selected.some(item => sameRef(item,ref))) selected.push(ref);
  render();
}
