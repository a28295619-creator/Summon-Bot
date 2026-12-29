import { avatar } from './avatars.js';
import { readList } from './client.js';
import { api, openModal, refresh, render, toast } from './commands.js';
import { defaultGroupRoom } from './conversation-list.js';
import { $, esc } from './dom.js';
import { t } from './i18n.js';
import { field, selectField } from './modals.js';
import { selectRoom } from './navigation.js';
import { applyRoomWorkState } from './room-data.js';
import { homeOrg, saveHomeOrg, setPinEntryLocal } from './session.js';
import {
  ROOM_SHELF_POLICY_LABELS, SUMMON_HUB_ROOM_ID, SUMMON_LEAD_ID, botById, isArchivedRoom, isBuiltinGroupBot,
  isFocusRoom, isShelvedRoom, isSummonHubRoom, roomById, roomInitiativePolicy, roomPath,
  roomPresentation, roomShelfPolicy, state, ui,
} from './state.js';
import { LIVE_EXEC_STATUSES, currentRoomWorkState } from './work-state.js';

function memberChoices(selected = [], { excludeBuiltin = false, legend = null } = {}) {
  const resolvedLegend = legend ?? t('web.room_edit.bot_members');
  const list = state.bots.filter(bot => (!excludeBuiltin || !isBuiltinGroupBot(bot))
    && !(bot.id === SUMMON_LEAD_ID && selected.includes(bot.id)));
  if (!list.length) return '';
  return `<fieldset class="form-field member-options"><legend>${esc(resolvedLegend)}</legend>${list.map(bot => {
    const roleTag = bot.role_id === 'group-lead' ? t('web.room_edit.role_lead') : bot.role_id === 'eggbot' ? t('web.room_edit.role_eggbot') : '';
    return `<label class="member-choice">${avatar(bot.id,32)}
    <span>${esc(bot.name)}${roleTag ? ` <em class="member-role-badge">${esc(roleTag)}</em>` : ''}</span><input type="checkbox" name="members" value="${esc(bot.id)}" ${selected.includes(bot.id) ? 'checked' : ''}></label>`;
  }).join('')}</fieldset>`;
}

async function roomWorkspacesSection(room) {
  const defaultBlock = room.room_workspace?.path
    ? `<div class="form-field"><span>${esc(t('web.room_edit.default_ws_label'))}</span><div class="subtle" style="font-size:var(--text-caption);word-break:break-all;padding:6px 10px;border:1px solid var(--line);border-radius:8px">${esc(room.room_workspace.path)}</div><small class="subtle">${esc(t('web.room_edit.default_ws_hint'))}</small></div>`
    : '';
  if (room.mode !== 'group') return { html: defaultBlock, hasAttached: false, currentIds: [] };
  const currentIds = (Array.isArray(room.attached_workspaces) ? room.attached_workspaces : []).map(w => w?.id).filter(Boolean);
  const all = await readList('/api/workspaces');
  const choices = all.filter(item => item.write !== false || currentIds.includes(item.id));
  const attachedHtml = choices.length
    ? `<fieldset class="form-field member-options"><legend>${esc(t('web.room_edit.attached_ws_legend'))}</legend>${choices.map(item => `<label class="member-choice">
      <span style="min-width:0;flex:1"><strong>${esc(item.name)}</strong><br><small class="subtle" style="word-break:break-all">${esc(item.path)}</small></span>
      <input type="checkbox" name="attached_workspaces" value="${esc(item.id)}" ${currentIds.includes(item.id) ? 'checked' : ''}></label>`).join('')}
      <small class="subtle">${esc(t('web.room_edit.attached_ws_hint'))}</small></fieldset>`
    : `<div class="form-field"><span>${esc(t('web.room_edit.attached_ws_title'))}</span><small class="subtle">${esc(t('web.room_edit.attached_ws_empty'))}</small></div>`;
  return { html: defaultBlock + attachedHtml, hasAttached: choices.length > 0 || currentIds.length > 0, currentIds };
}

export async function openRoomEdit() {
  const room = roomById(ui.roomId);
  if (!room || isArchivedRoom(room)) return;
  const old = room.members.filter(id => id !== 'user');
  const wsSection = await roomWorkspacesSection(room);
  const currentPolicy = roomInitiativePolicy(room);
  const currentPres = roomPresentation(room);
  const policyField = selectField(t('web.room_edit.policy_label'), 'initiative_policy', [
    { value: 'important_only', label: t('web.room_edit.policy_important') },
    { value: 'ambient', label: t('web.room_edit.policy_ambient') },
    { value: 'off', label: t('web.room_edit.policy_off') },
  ], currentPolicy, t('web.room_edit.policy_hint'));
  const presField = selectField(t('web.room_edit.pres_label'), 'room_presentation', [
    { value: 'work', label: t('web.room_edit.pres_work') },
    { value: 'companion', label: t('web.room_edit.pres_companion') },
  ], currentPres, t('web.room_edit.pres_hint'));
  const canEditShelfPolicy = room.mode === 'group' && !isSummonHubRoom(room) && !isFocusRoom(room);
  const currentShelfPolicy = roomShelfPolicy(room);
  const shelfPolicyField = canEditShelfPolicy ? selectField(t('web.room_edit.shelf_label'), 'shelf_policy', [
    { value: 'auto', label: t('web.room_edit.shelf_auto') },
    { value: 'pinned', label: t('web.room_edit.shelf_pinned') },
    { value: 'quiet_background', label: t('web.room_edit.shelf_quiet') },
  ], currentShelfPolicy, t('web.room_edit.shelf_hint')) : '';
  openModal(t('room.edit_session'), '', field(t('web.room_edit.session_name'), 'title', room.name, { placeholder: t('web.room_edit.session_name_placeholder') }) + wsSection.html + policyField + presField + shelfPolicyField + memberChoices(old), async data => {
    const selected = data.getAll('members'), previous = old.filter(id => id !== SUMMON_LEAD_ID && botById(id)), title = data.get('title').trim();
    const nextPolicy = String(data.get('initiative_policy') || currentPolicy);
    const nextPres = String(data.get('room_presentation') || currentPres);
    const nextShelfPolicy = canEditShelfPolicy ? String(data.get('shelf_policy') || currentShelfPolicy) : currentShelfPolicy;
    const nextAttached = data.getAll('attached_workspaces').filter(Boolean);
    const attachedChanged = wsSection.hasAttached && (
      nextAttached.length !== wsSection.currentIds.length ||
      nextAttached.some((id, idx) => id !== wsSection.currentIds[idx])
    );
    const updated = await api(roomPath(room.id), 'PATCH', { revision:room.revision, ...(title && title !== room.name ? { title } : {}),
      ...(attachedChanged ? { attached_workspaces: nextAttached } : {}),
      ...(nextPolicy !== currentPolicy ? { initiative_policy: nextPolicy } : {}),
      ...(nextPres !== currentPres ? { room_presentation: nextPres } : {}),
      add_members:selected.filter(id => !old.includes(id)), remove_members:previous.filter(id => !selected.includes(id)) });
    if (canEditShelfPolicy && nextShelfPolicy !== currentShelfPolicy) {
      await api(roomPath(room.id) + '/shelf-policy', 'PATCH', { shelf_policy: nextShelfPolicy, revision: updated?.revision ?? room.revision });
      setPinEntryLocal(`room:${room.id}`, nextShelfPolicy === 'pinned');
    }
  });
}

export function archiveRoom(roomId) {
  const room = roomById(roomId || ui.roomId);
  if (!room?.archivable || isArchivedRoom(room)) return;
  const activeTasks = (room.tasks || []).filter(t => ['active', 'waiting'].includes(t.status)).length;
  const liveSessions = room.id === ui.roomId
    ? (ui.roomExecutions || []).filter(e => LIVE_EXEC_STATUSES.has(e.status)).length
    : 0;
  let warnText = '';
  if (activeTasks && liveSessions) warnText = t('protect.room.archive.warn_tasks_sessions', { tasks: activeTasks, sessions: liveSessions });
  else if (activeTasks) warnText = t('protect.room.archive.warn_tasks_only', { tasks: activeTasks });
  else if (liveSessions) warnText = t('protect.room.archive.warn_sessions_only', { sessions: liveSessions });
  const warnHtml = warnText ? `<p class="modal-danger-note">${esc(warnText)}</p>` : '';
  openModal(
    t('protect.room.archive.title'),
    room.name,
    `${warnHtml}<p>${esc(t('protect.room.archive.body'))}</p>`,
    async () => {
      await api(roomPath(room.id) + '/archive', 'POST', { revision: room.revision });
      const key = `room:${room.id}`;
      if (homeOrg.pinnedKeys.includes(key)) {
        homeOrg.pinnedKeys = homeOrg.pinnedKeys.filter(k => k !== key);
        saveHomeOrg();
      }
      const wasSelected = ui.roomId === room.id;
      await refresh();
      if (wasSelected && !ui.archiveDrawerOpen) {
        const next = defaultGroupRoom();
        ui.detailOpen = false;
        ui.profileBotId = null;
        if (next) await selectRoom(next.id);
        else { ui.roomId = null; ui.creatingRoom = true; render(); }
      }
      toast(t('web.room_edit.archived_toast', { name: room.name }));
    },
    t('protect.room.archive.confirm'),
    { cancelLabel: t('protect.room.archive.cancel'), danger: true },
  );
}

export async function restoreRoom(roomId) {
  const room = roomById(roomId || ui.roomId);
  if (!room || !isArchivedRoom(room)) return;
  await api(roomPath(room.id) + '/restore', 'POST', { revision: room.revision });
  await refresh();
  if (!(state.shelvedRooms || []).length && !(state.archivedRooms || []).length) ui.archiveDrawerOpen = false;
  toast(t('web.room_edit.restored_toast', { name: room.name }));
  render();
}

export async function promoteRoom(roomId) {
  const room = roomById(roomId || ui.roomId);
  if (!room || !isFocusRoom(room) || isArchivedRoom(room)) return;
  await api(roomPath(room.id) + '/promote', 'POST', { revision: room.revision });
  await refresh();
  toast(t('web.room_edit.promoted_toast', { name: room.name }));
  render();
}

export async function shelveRoom(roomId) {
  const room = roomById(roomId || ui.roomId);
  if (!room || isArchivedRoom(room) || isShelvedRoom(room)) return;
  const wasFocus = isFocusRoom(room);
  const wasSelected = ui.roomId === room.id;
  await api(roomPath(room.id) + '/shelve', 'POST', { revision: room.revision });
  await refresh();
  if (wasSelected && !ui.archiveDrawerOpen) {
    ui.detailOpen = false;
    ui.profileBotId = null;
    const target = wasFocus ? (roomById(SUMMON_HUB_ROOM_ID) || defaultGroupRoom()) : defaultGroupRoom();
    if (target) await selectRoom(target.id);
    else render();
  } else {
    render();
  }
  toast(t(wasFocus ? 'web.room_edit.shelved_focus_toast' : 'web.room_edit.shelved_toast', { name: room.name }));
}

export async function unshelveRoom(roomId) {
  const room = roomById(roomId || ui.roomId);
  if (!room || !isShelvedRoom(room)) return;
  await api(roomPath(room.id) + '/unshelve', 'POST', { revision: room.revision });
  await refresh();
  if (!(state.shelvedRooms || []).length && !(state.archivedRooms || []).length) ui.archiveDrawerOpen = false;
  toast(t(isFocusRoom(room) ? 'web.room_edit.unshelved_focus_toast' : 'web.room_edit.unshelved_toast', { name: room.name }));
  render();
}

export async function setRoomShelfPolicy(roomId, policy) {
  const room = roomById(roomId || ui.roomId);
  if (!room || isArchivedRoom(room) || !Object.hasOwn(ROOM_SHELF_POLICY_LABELS, policy)) return;
  await api(roomPath(room.id) + '/shelf-policy', 'PATCH', { shelf_policy: policy, revision: room.revision });
  setPinEntryLocal(`room:${room.id}`, policy === 'pinned');
  await refresh();
  const label = ROOM_SHELF_POLICY_LABELS[policy];
  toast(t('web.room_edit.shelf_updated_toast', { name: room.name, policy: label }));
  render();
}

export async function dismissPromoteSuggestion(roomId) {
  const room = roomById(roomId || ui.roomId);
  if (!room) return;
  await api(roomPath(room.id) + '/dismiss-promote', 'POST', {});
  await refresh();
  render();
}

export function stopCurrentRoom() {
  const room = roomById(ui.roomId);
  if (!room) return;
  const ws = currentRoomWorkState(room);
  const wakeupsCount = ws?.active_wakeups?.length || 0;
  const wakeupOption = wakeupsCount
    ? `<label class="modal-check-row"><input type="checkbox" id="stop-room-pause-wakeups" checked /><span>${esc(t('protect.room.stop.pause_wakeups', { count: wakeupsCount }))}</span></label>`
    : '';
  openModal(
    t('protect.room.stop.title'),
    room.name,
    `<p>${esc(t('protect.room.stop.body'))}</p>${wakeupOption}`,
    async () => {
      const pauseWakeups = $('#stop-room-pause-wakeups') ? Boolean($('#stop-room-pause-wakeups').checked) : true;
      delete ui.optimisticRoomWork[room.id];
      ui.openRoomExecution = null;
      ui.workMenuOpen = false;
      const result = await api(roomPath(room.id) + '/stop', 'POST', { pause_wakeups: pauseWakeups });
      if (result?.work_state) {
        applyRoomWorkState(room.id, result.work_state);
      }
      render();
      const pausedCount = result?.paused_wakeups?.length || 0;
      toast(pausedCount ? t('web.room_edit.stopped_with_wakeups_toast', { count: pausedCount }) : t('web.room_edit.stopped_all_toast'));
    },
    t('protect.room.stop.confirm'),
    { cancelLabel: t('protect.room.stop.cancel'), danger: true },
  );
}

export function deleteGroup() {
  const room = roomById(ui.roomId);
  if (!room?.deletable) return;
  openModal(
    t('protect.room.delete.title'),
    room.name,
    `<p>${esc(t('protect.room.delete.body'))}</p>`,
    async () => {
      await api(roomPath(room.id), 'DELETE', { revision:room.revision });
      ui.detailOpen = false;
    },
    t('protect.room.delete.confirm'),
    { cancelLabel: t('protect.room.delete.cancel'), danger: true, dialogAriaLabel: t('protect.room.delete.a11y_dialog') },
  );
}
