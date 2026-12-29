import { api, openModal, refresh, toast } from './commands.js';
import { esc } from './dom.js';
import { field, selectField } from './modals.js';
import { SUMMON_LEAD_ID, activeNodeId, directRoom, filePath, isArchivedRoom, refKey, roomById, roomPath, roomRef, state, ui } from './state.js';

function canKickBot(room, bot) {
  return Boolean(bot && bot.id !== SUMMON_LEAD_ID && room?.members?.includes(bot.id)
    && !directRoom(room) && !isArchivedRoom(room));
}

export function renderBotControls(bot, room) {
  if (bot.archived_at) return '';
  return `<button type="button" class="secondary-button" data-action="edit-bot" data-id="${esc(bot.id)}">编辑 Bot</button>
    ${canKickBot(room, bot) ? `<button type="button" class="secondary-button kick-bot" data-action="kick-bot" data-room="${esc(room.id)}" data-id="${esc(bot.id)}">踢出群聊</button>` : ''}`;
}

export function kickBotConfirm(bot, roomId) {
  const room = roomById(roomId);
  if (ui.roomId !== roomId || !canKickBot(room, bot)) return;
  const node = activeNodeId();
  const revision = room.revision;
  openModal('踢出群聊', '', `<p>将「${esc(bot.name)}」移出「${esc(room.name)}」？</p>
    <p class="subtle">其他群不受影响。以后 Summon 想邀请它回来，会先征求你的同意。</p>`, async () => {
    if (node !== activeNodeId()) throw new Error('已切换设备，请重新打开群聊。');
    await api(roomPath(roomId), 'PATCH', { revision, remove_members: [bot.id] });
    if (ui.roomId === roomId && ui.profileBotId === bot.id) {
      ui.profileBotId = null;
      ui.detailTab = 'members';
    }
    toast(`已将「${bot.name}」移出群聊`);
  }, '踢出群聊');
}

const ENGINE_DISPLAY_NAMES = { pi: 'Pi 会话', exec: '本机命令', agy: 'Antigravity (AGY)', codex: 'Codex', opencode: 'OpenCode (ACP)', 'claude-code': 'Claude Code', 'grok-build': 'Grok Build' };
export const executionLabel = item => item.kind === 'conversation'
  ? '内部对话'
  : (ENGINE_DISPLAY_NAMES[item.engine] || (state.engines || []).find(e => e.id === item.engine)?.name || item.engine || '执行会话');
export const executionError = item => [item.last_error?.exit_code != null ? `退出码 ${item.last_error.exit_code}` : null, item.last_error?.code, item.last_error?.message].filter(Boolean).join(' · ');

export function editWorkspace(item) {
  const canPick = Boolean(window.SummonDesktop?.pickDirectory);
  const body = field('目录名称','name',item?.name || '',{ required:true }) + field('绝对路径','path',item?.path || '',{ required:true,placeholder:'D:/projects/example' }) +
    (canPick ? '<div style="margin:-4px 0 8px"><button type="button" class="secondary-button small-button" data-action="pick-workspace-dir">选择本地文件夹…</button></div>' : '') +
    `<label class="checkbox-line"><input type="checkbox" name="write" ${item ? (item.write === true ? 'checked' : '') : 'checked'}>允许执行器写入</label>`;
  openModal(item ? '编辑执行目录' : '登记执行目录','',body,async data => {
    await api('/api/workspaces' + (item ? '/' + encodeURIComponent(item.id) : ''),item ? 'PATCH' : 'POST',{
      name:data.get('name').trim(),path:data.get('path').trim(),write:data.has('write'),...(item ? { revision:item.revision } : {}),
    });
  });
}

export async function checkWorkEngine(engineId) {
  if (!engineId) return;
  const result = await api(`/api/engines/${encodeURIComponent(engineId)}/check`, 'POST', { wake: true });
  const name = result?.engine?.name || engineId;
  toast(result?.background ? `已开始后台自检「${name}」，需要你处理时会在 Summon 主群提示` : `已完成「${name}」本机探测，未启动后台自检`);
  await refresh();
}

export async function openEngineFileModal(engineId, relPath) {
  const engine = (state.engines || []).find(item => item.id === engineId);
  const file = await api(`/api/engines/${encodeURIComponent(engineId)}/file?path=${encodeURIComponent(relPath)}`);
  const title = `${engine?.name || engineId} · ${relPath}`;
  openModal(title, '', `<p class="subtle" style="margin:0 0 8px">${esc(relPath)}</p>` +
    field('文件内容', 'content', file.content || '', { type: 'textarea', rows: 14 }), async data => {
    await api(`/api/engines/${encodeURIComponent(engineId)}/file`, 'PUT', { path: relPath, content: data.get('content') });
    toast(`已保存 ${relPath}`);
  });
}

export async function openEngineFilesModal(engineId) {
  const engine = await api(`/api/engines/${encodeURIComponent(engineId)}`);
  const files = Array.isArray(engine.files) ? engine.files : [];
  const metaHtml = `<p class="subtle" style="margin:0 0 10px;font-size:12.5px">CLI：<code>${esc(engine.command || '—')}</code>${engine.detected_path ? `（${esc(engine.detected_path)}）` : '（未检测到）'}</p>`;
  const rows = files.map(file => `<div class="pin-row">
    <button type="button" class="profile-record record-button" data-action="open-engine-file" data-engine-id="${esc(engine.id)}" data-path="${esc(file.path)}">
      <strong>${esc(file.path)}</strong><small>${Math.max(1, Math.round((file.size || 0) / 1024 * 10) / 10)} KB</small>
    </button></div>`).join('');
  openModal(`工作引擎文件 · ${engine.name || engine.id}`, engine.summary || '', metaHtml + (rows || '<p class="panel-empty">暂无文件</p>'));
}

export async function openFileEdit(before, space) {
  let content = before?.content ?? '';
  for (let cursor = before?.next_cursor; cursor;) {
    const query = new URLSearchParams({ cursor, revision: String(before.revision) });
    const page = await api(filePath(before.id) + '?' + query);
    if (page.revision !== before.revision || typeof page.content !== 'string') throw new Error('未能读取完整资料，请重新打开后编辑。');
    content += page.content;
    cursor = page.next_cursor;
  }
  const writableRooms = [...(state.rooms || []), ...(state.shelvedRooms || [])];
  const spaces = [...writableRooms.map(room => ({ value:refKey(room.ref), label:room.name })),
    ...state.bots.map(bot => ({ value:refKey({ kind:'bot', id:bot.id }), label:bot.name + ' 的私有资料' }))];
  const scope = before?.space ?? space ?? (ui.roomId ? roomRef(ui.roomId) : null);
  if (!before && !spaces.length) { toast('先创建会话或 Bot。'); return; }
  if (!before && scope && !spaces.some(s => s.value === refKey(scope))) {
    toast('当前会话已停用封存或不可写入资料，请先移出停用。', true);
    return;
  }
  openModal(before ? '编辑资料' : '新增资料', '', (before ? '' : selectField('资料空间','space',spaces,refKey(scope))) +
    (before ? `<p>${esc(before.path)}</p>` : field('文件路径','path','',{ required:true, placeholder:'例如 notes.md' })) +
    field('正文','content',content,{ type:'textarea',rows:8 }), async data => {
    const [kind,id] = before ? [before.space.kind,before.space.id] : JSON.parse(data.get('space'));
    const path = before?.path ?? data.get('path').trim();
    const saved = await api('/api/files','POST',{ space:{ kind,id }, path, content_or_source:data.get('content'),
      ...(before ? { revision:before.revision, sources:before.sources } : {}) });
    if (before && ui.view === 'overview') globalThis.SummonCanvasOverview.focusFile(saved.id);
  });
}
