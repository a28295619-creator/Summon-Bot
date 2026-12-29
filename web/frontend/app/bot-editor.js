import { api, openModal, refresh, toast } from './commands.js';
import { esc } from './dom.js';
import { t } from './i18n.js';
import { field, selectField } from './modals.js';
import { SUMMON_LEAD_ID, activeNodeId, directRoom, filePath, isArchivedRoom, refKey, roomById, roomPath, roomRef, state, ui } from './state.js';

function canKickBot(room, bot) {
  return Boolean(bot && bot.id !== SUMMON_LEAD_ID && room?.members?.includes(bot.id)
    && !directRoom(room) && !isArchivedRoom(room));
}

export function renderBotControls(bot, room) {
  if (bot.archived_at) return '';
  return `<button type="button" class="secondary-button" data-action="edit-bot" data-id="${esc(bot.id)}">${esc(t('web.bot_edit.edit_bot'))}</button>
    ${canKickBot(room, bot) ? `<button type="button" class="secondary-button kick-bot" data-action="kick-bot" data-room="${esc(room.id)}" data-id="${esc(bot.id)}">${esc(t('protect.room.kick_bot.trigger'))}</button>` : ''}`;
}

export function kickBotConfirm(bot, roomId) {
  const room = roomById(roomId);
  if (ui.roomId !== roomId || !canKickBot(room, bot)) return;
  const node = activeNodeId();
  const revision = room.revision;
  openModal(
    t('protect.room.kick_bot.title'),
    '',
    `<p>${esc(t('protect.room.kick_bot.question', { bot: bot.name, room: room.name }))}</p>
    <p class="subtle">${esc(t('protect.room.kick_bot.body'))}</p>`,
    async () => {
      if (node !== activeNodeId()) throw new Error(t('web.bot_edit.err_switched_device'));
      await api(roomPath(roomId), 'PATCH', { revision, remove_members: [bot.id] });
      if (ui.roomId === roomId && ui.profileBotId === bot.id) {
        ui.profileBotId = null;
        ui.detailTab = 'members';
      }
      toast(t('web.bot_edit.kicked_toast', { bot: bot.name }));
    },
    t('protect.room.kick_bot.confirm'),
    { cancelLabel: t('protect.room.kick_bot.cancel'), danger: true },
  );
}

const FIXED_ENGINE_DISPLAY_NAMES = { agy: 'Antigravity (AGY)', codex: 'Codex', opencode: 'OpenCode (ACP)', 'claude-code': 'Claude Code', 'grok-build': 'Grok Build' };
export const executionLabel = item => {
  if (item.kind === 'conversation') return t('web.bot_edit.internal_conversation');
  if (item.engine === 'pi') return t('web.bot_edit.engine_pi');
  if (item.engine === 'exec') return t('web.bot_edit.engine_exec');
  return FIXED_ENGINE_DISPLAY_NAMES[item.engine] || (state.engines || []).find(e => e.id === item.engine)?.name || item.engine || t('web.bot_edit.exec_session');
};
export const executionError = item => [item.last_error?.exit_code != null ? t('web.bot_edit.exit_code', { code: item.last_error.exit_code }) : null, item.last_error?.code, item.last_error?.message].filter(Boolean).join(' · ');

export function editWorkspace(item) {
  const canPick = Boolean(window.SummonDesktop?.pickDirectory);
  const body = field(t('web.bot_edit.ws_name'),'name',item?.name || '',{ required:true }) + field(t('web.bot_edit.ws_path'),'path',item?.path || '',{ required:true,placeholder:'D:/projects/example' }) +
    (canPick ? `<div style="margin:-4px 0 8px"><button type="button" class="secondary-button small-button" data-action="pick-workspace-dir">${esc(t('web.bot_edit.pick_folder'))}</button></div>` : '') +
    `<label class="checkbox-line"><input type="checkbox" name="write" ${item ? (item.write === true ? 'checked' : '') : 'checked'}>${esc(t('protect.auth.oauth.workspace_write_label'))}</label>`;
  openModal(item ? t('web.bot_edit.edit_ws_title') : t('web.bot_edit.add_ws_title'),'',body,async data => {
    await api('/api/workspaces' + (item ? '/' + encodeURIComponent(item.id) : ''),item ? 'PATCH' : 'POST',{
      name:data.get('name').trim(),path:data.get('path').trim(),write:data.has('write'),...(item ? { revision:item.revision } : {}),
    });
  }, t('web.workspace.save'), {
    cancelLabel: t('web.workspace.cancel'),
    dialogAriaLabel: item ? t('web.bot_edit.edit_ws_title') : t('web.bot_edit.add_ws_title'),
  });
}

export async function checkWorkEngine(engineId) {
  if (!engineId) return;
  const result = await api(`/api/engines/${encodeURIComponent(engineId)}/check`, 'POST', { wake: true });
  const name = result?.engine?.name || engineId;
  toast(t(result?.background ? 'web.bot_edit.engine_check_bg' : 'web.bot_edit.engine_check_local', { name }));
  await refresh();
}

export async function openEngineFileModal(engineId, relPath) {
  const engine = (state.engines || []).find(item => item.id === engineId);
  const file = await api(`/api/engines/${encodeURIComponent(engineId)}/file?path=${encodeURIComponent(relPath)}`);
  const title = `${engine?.name || engineId} · ${relPath}`;
  openModal(title, '', `<p class="subtle" style="margin:0 0 8px">${esc(relPath)}</p>` +
    field(t('web.bot_edit.file_content'), 'content', file.content || '', { type: 'textarea', rows: 14 }), async data => {
    await api(`/api/engines/${encodeURIComponent(engineId)}/file`, 'PUT', { path: relPath, content: data.get('content') });
    toast(t('web.bot_edit.file_saved_toast', { path: relPath }));
  });
}

export async function openEngineFilesModal(engineId) {
  const engine = await api(`/api/engines/${encodeURIComponent(engineId)}`);
  const files = Array.isArray(engine.files) ? engine.files : [];
  const metaHtml = `<p class="subtle" style="margin:0 0 10px;font-size:12.5px">CLI: <code>${esc(engine.command || '—')}</code> (${esc(engine.detected_path || t('web.bot_edit.cli_not_detected'))})</p>`;
  const rows = files.map(file => `<div class="pin-row">
    <button type="button" class="profile-record record-button" data-action="open-engine-file" data-engine-id="${esc(engine.id)}" data-path="${esc(file.path)}">
      <strong>${esc(file.path)}</strong><small>${Math.max(1, Math.round((file.size || 0) / 1024 * 10) / 10)} KB</small>
    </button></div>`).join('');
  openModal(t('web.bot_edit.engine_files_title', { name: engine.name || engine.id }), engine.summary || '', metaHtml + (rows || `<p class="panel-empty">${esc(t('web.bot_edit.no_files'))}</p>`));
}

export async function openFileEdit(before, space) {
  let content = before?.content ?? '';
  for (let cursor = before?.next_cursor; cursor;) {
    const query = new URLSearchParams({ cursor, revision: String(before.revision) });
    const page = await api(filePath(before.id) + '?' + query);
    if (page.revision !== before.revision || typeof page.content !== 'string') throw new Error(t('web.bot_edit.err_read_file_incomplete'));
    content += page.content;
    cursor = page.next_cursor;
  }
  const writableRooms = [...(state.rooms || []), ...(state.shelvedRooms || [])];
  const spaces = [...writableRooms.map(room => ({ value:refKey(room.ref), label:room.name })),
    ...state.bots.map(bot => ({ value:refKey({ kind:'bot', id:bot.id }), label:t('web.bot_edit.private_space_label', { name: bot.name }) }))];
  const scope = before?.space ?? space ?? (ui.roomId ? roomRef(ui.roomId) : null);
  if (!before && !spaces.length) { toast(t('web.bot_edit.create_room_first')); return; }
  if (!before && scope && !spaces.some(s => s.value === refKey(scope))) {
    toast(t('web.bot_edit.err_room_archived_readonly'), true);
    return;
  }
  openModal(before ? t('web.bot_edit.edit_doc_title') : t('web.bot_edit.add_doc_title'), '', (before ? '' : selectField(t('web.bot_edit.doc_space'),'space',spaces,refKey(scope))) +
    (before ? `<p>${esc(before.path)}</p>` : field(t('web.bot_edit.file_path'),'path','',{ required:true, placeholder:t('web.bot_edit.file_path_placeholder') })) +
    field(t('web.bot_edit.doc_body'),'content',content,{ type:'textarea',rows:8 }), async data => {
    const [kind,id] = before ? [before.space.kind,before.space.id] : JSON.parse(data.get('space'));
    const path = before?.path ?? data.get('path').trim();
    const saved = await api('/api/files','POST',{ space:{ kind,id }, path, content_or_source:data.get('content'),
      ...(before ? { revision:before.revision, sources:before.sources } : {}) });
    if (before && ui.view === 'overview') globalThis.SummonCanvasOverview.focusFile(saved.id);
  });
}
