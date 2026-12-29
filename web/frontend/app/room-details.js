import { avatar, groupAvatar } from './avatars.js';
import { executionLabel, renderBotControls } from './bot-editor.js';
import { esc, formatTime, icon } from './dom.js';
import { t } from './i18n.js';
import { avatarSlotKey, botActivity, botAvatar, face, nameOf } from './identity.js';
import { renderReference } from './message-parts.js';
import { field, selectField } from './modals.js';
import {
  ROOM_INITIATIVE_LABELS, ROOM_PRESENTATION_LABELS,
  ROOM_SHELF_POLICY_LABELS, SUMMON_LEAD_ID, activeNodeId, botById, directRoom, isArchivedRoom, isFocusRoom,
  isProjectPlaybookRoom, isShelvedRoom, isSummonHubRoom, labels, roomById,
  roomInitiativePolicy, roomPath, roomPresentation, roomRef, roomShelfPolicy, sameRef,
  state, ui,
} from './state.js';
import { reinviteSummary } from './ui-hints.js';
import { renderWakeupRow } from './wakeups.js';
import { currentRoomWorkState, formatLivePrimaryText, roomLiveActivities, roomWorkingBotIds } from './work-state.js';

function renderSummonHubDetailPanel(room) {
  const detail = ui.summonDetail;
  const reminders = Array.isArray(detail?.upcoming_reminders) ? detail.upcoming_reminders : [];
  const prefs = Array.isArray(detail?.surface_preferences) ? detail.surface_preferences : [];
  const ps = detail?.proactive_settings || state.proactiveSettings || {
    implicit_proactive_enabled: true,
    quiet_hours: { enabled: true, start: '23:00', end: '08:00' },
  };
  const quiet = ps.quiet_hours || { enabled: true, start: '23:00', end: '08:00' };
  const workingIds = roomWorkingBotIds(room);

  const remindersHeading = reminders.length
    ? t('web.room_details.upcoming_reminders_count', { count: reminders.length })
    : t('web.room_details.upcoming_reminders');
  const remindersHtml = `<section class="hub-detail-section">
    <div class="profile-section-heading">
      <span>${esc(remindersHeading)}</span>
      <button type="button" class="icon-button" data-action="add-wakeup" data-room="${esc(room.id)}" aria-label="${esc(t('web.room_details.add_reminder'))}" title="${esc(t('web.room_details.add_reminder'))}">${icon('plus', 18)}</button>
    </div>
    ${reminders.length ? `<div class="hub-detail-list">${reminders.map(item => `<div class="hub-reminder-item">
      <div class="hub-reminder-copy">
        <strong>${esc(item.note || t('web.exec_drawer.scheduled_reminder'))}</strong>
        <small>${esc(item.at ? formatTime(item.at, true) : t('web.room_details.tbd'))}${item.interval_ms ? ` · ${esc(t('web.room_details.every_minutes', { minutes: Math.round(item.interval_ms / 60000) }))}` : ''}${item.room_id && item.room_id !== room.id ? ` · ${esc(item.room_name || item.room_id)}` : ''}</small>
      </div>
      <button type="button" class="text-button danger-text" data-action="delete-wakeup" data-id="${esc(item.id)}">${esc(t('protect.wakeup.delete.trigger'))}</button>
    </div>`).join('')}</div>` : `<p class="panel-empty">${esc(t('web.room_details.no_reminders_hint'))}</p>`}
  </section>`;

  const membersHtml = `<section class="hub-detail-section">
    <div class="profile-section-heading"><span>${esc(t('web.room_details.resident_partners'))}</span></div>
    <div class="profile-members">${room.members.filter(id => id !== 'user').map(id => {
      const memberBot = botById(id);
      const badge = room.lead_bot_id === id || memberBot?.role_id === 'group-lead' ? t('web.room_details.role_default_lead')
        : memberBot?.role_id === 'eggbot' ? t('web.room_details.role_slow_hatch') : t('web.room_details.role_specialist');
      const isWorking = workingIds.has(id);
      const memberKey = avatarSlotKey(room, id, 'detail-member');
      const liveKey = memberBot && (isWorking || window.SummonAvatars?.has?.(memberKey)) ? memberKey : '';
      return `<button data-action="open-bot-details" data-id="${esc(id)}">${avatar(id, 40, liveKey, isWorking ? 'work' : 'idle')}<span>${esc(nameOf(id))} <em class="member-role-badge">${esc(badge)}</em></span></button>`;
    }).join('')}</div>
  </section>`;

  const prefsHtml = `<section class="hub-detail-section">
    <div class="profile-section-heading"><span>${esc(t('web.room_details.surface_prefs'))}</span></div>
    ${prefs.length ? `<div class="hub-detail-list">${prefs.map(rule => `<div class="hub-pref-item">
      <span>${esc(rule)}</span>
      <button type="button" class="icon-button hub-pref-remove" data-action="remove-surface-pref" data-rule="${esc(rule)}" title="${esc(t('protect.preference.delete.trigger'))}" aria-label="${esc(t('protect.preference.delete.trigger'))}">${icon('close', 14)}</button>
    </div>`).join('')}</div>` : `<p class="panel-empty">${esc(t('web.room_details.no_prefs_hint'))}</p>`}
  </section>`;

  const webhooksBody = ui.hubShowWebhooks ? `<div class="hub-webhooks-drawer">
    <div class="profile-section-heading"><span>${esc(t('web.room_details.direct_webhooks'))}</span><button type="button" class="icon-button" data-action="add-webhook" data-room="${esc(room.id)}" aria-label="${esc(t('web.room_details.new_inbound_webhook'))}">${icon('plus', 18)}</button></div>
    ${webhookControls.cards(room.id, ui.roomWebhooks, { hub: true }) || `<p class="panel-empty">${esc(t('web.room_details.no_direct_webhooks'))}</p>`}
  </div>` : '';

  const quietSummary = quiet.enabled !== false
    ? t('web.room_details.quiet_range', { start: quiet.start || '23:00', end: quiet.end || '08:00' })
    : t('web.room_details.quiet_off');
  const controlsHtml = `<section class="hub-detail-section hub-detail-links">
    <button type="button" class="hub-detail-link-row" data-action="room-execution-history"><span>${esc(t('web.room_details.exec_history'))}</span></button>
    <button type="button" class="hub-detail-link-row" data-action="open-settings" data-tab="wakeups">
      <span>${esc(t('web.menus.quiet_proactive_settings'))}</span>
      <small>${esc(quietSummary)} →</small>
    </button>
    <button type="button" class="hub-detail-link-row" data-action="toggle-hub-webhooks">
      <span>${esc(t('web.room_details.direct_webhooks'))}</span>
      <small>${esc(t(ui.hubShowWebhooks ? 'common.collapse' : 'common.expand'))}</small>
    </button>
    ${webhooksBody}
  </section>`;

  return `<aside class="detail-panel is-hub-detail" data-section="hub:${esc(room.id)}"><div class="detail-panel-inner">
    <div class="detail-panel-toolbar"><span class="subtle" style="font-size:var(--text-caption)">${esc(t('web.room_details.hub_toolbar_title'))}</span><button class="round-button" data-action="close-details" aria-label="${esc(t('web.room_details.close_details'))}">${icon('close', 20)}</button></div>
    <div class="profile-identity">${groupAvatar(room, 84)}<h2>${esc(room.name)}</h2><small class="subtle">${esc(t('web.room_details.hub_identity_sub'))}</small></div>
    <div class="detail-panel-body hub-detail-body">${remindersHtml}${membersHtml}${prefsHtml}${controlsHtml}</div>
  </div></aside>`;
}

function renderExecutionHistory(room) {
  const page = ui.roomHistoryPage?.id === room.id ? ui.roomHistoryPage : null;
  let body = (page?.items || []).map(item => `<button class="profile-record record-button" data-action="open-execution" data-kind="${esc(item.kind)}" data-id="${esc(item.id)}">
      <strong>${esc(item.work_summary || executionLabel(item))}</strong><small>${esc(labels[item.status] || item.status)} · ${esc(nameOf(item.bot_id || item.execution_actor?.id))}</small></button>`).join('');
  if (page?.error) body += `<p class="panel-empty">${esc(page.error)}</p><button class="text-button" data-action="room-execution-history">${esc(t('web.room_details.reload'))}</button>`;
  if (page?.cursor) body += `<button class="text-button" data-action="more-room-executions" ${page.loading ? 'disabled' : ''}>${esc(t('web.room_details.load_more_execs'))}</button>`;
  if (!body) body = `<p class="panel-empty">${esc(t(page && !page.loading ? 'web.room_details.no_exec_records' : 'web.room_details.loading_exec_records'))}</p>`;
  return body;
}

function renderFocusLifecycleCard(room) {
  if (!isFocusRoom(room) || isArchivedRoom(room)) return '';
  const shelved = isShelvedRoom(room);
  const suggested = Boolean(room.attention?.promote_suggested);
  const noteHtml = suggested
    ? `<div class="focus-detail-note-row">
        <span>${esc(t('web.room_details.focus_promote_suggested'))}</span>
        <button type="button" class="icon-button" data-action="dismiss-promote" data-id="${esc(room.id)}" title="${esc(t('web.room_details.dismiss_for_now'))}" aria-label="${esc(t('web.room_details.dismiss_for_now'))}">${icon('close', 14)}</button>
      </div>`
    : `<div class="focus-detail-note-row"><span>${esc(t('web.room_details.focus_default_note'))}</span></div>`;
  return `<div class="focus-detail-card ${suggested ? 'is-promote-suggested' : ''}">
    ${noteHtml}
    <div class="focus-detail-actions">
      <button type="button" class="primary-button small-button" data-action="promote-room" data-id="${esc(room.id)}">${esc(t('room.promote'))}</button>
      ${shelved
        ? `<button type="button" class="secondary-button small-button" data-action="unshelve-room" data-id="${esc(room.id)}">${esc(t('room.unshelve_focus'))}</button>`
        : `<button type="button" class="secondary-button small-button" data-action="shelve-room" data-id="${esc(room.id)}">${esc(t('web.room_details.shelve_focus_short'))}</button>`}
    </div>
  </div>`;
}

function renderShelfPolicyCard(room) {
  if (!room || isArchivedRoom(room) || isSummonHubRoom(room) || isFocusRoom(room) || directRoom(room)) return '';
  const policy = roomShelfPolicy(room);
  const hints = {
    auto: t('web.room_details.shelf_hint_auto'),
    pinned: t('web.room_details.shelf_hint_pinned'),
    quiet_background: t('web.room_details.shelf_hint_quiet'),
  };
  return `<div class="shelf-policy-card">
    <div class="profile-section-heading" style="margin:0"><span>${esc(t('web.room_edit.shelf_label'))}</span><small class="subtle">${esc(ROOM_SHELF_POLICY_LABELS[policy] || ROOM_SHELF_POLICY_LABELS.auto)}</small></div>
    <div class="shelf-policy-segment" role="group" aria-label="${esc(t('web.room_edit.shelf_label'))}">
      <button type="button" class="shelf-policy-btn ${policy === 'auto' ? 'is-active' : ''}" data-action="set-shelf-policy" data-id="${esc(room.id)}" data-policy="auto">${esc(ROOM_SHELF_POLICY_LABELS.auto)}</button>
      <button type="button" class="shelf-policy-btn ${policy === 'pinned' ? 'is-active' : ''}" data-action="set-shelf-policy" data-id="${esc(room.id)}" data-policy="pinned">${esc(ROOM_SHELF_POLICY_LABELS.pinned)}</button>
      <button type="button" class="shelf-policy-btn ${policy === 'quiet_background' ? 'is-active' : ''}" data-action="set-shelf-policy" data-id="${esc(room.id)}" data-policy="quiet_background">${esc(ROOM_SHELF_POLICY_LABELS.quiet_background)}</button>
    </div>
    <p class="shelf-policy-hint">${esc(hints[policy] || hints.auto)}</p>
  </div>`;
}

function renderRoomMembers(room) {
  const workingIds = roomWorkingBotIds(room);
  const mem = ui.roomMemory?.roomId === room.id ? ui.roomMemory : null;
  const draftValue = ui.roomMemoryDraft?.roomId === room.id ? ui.roomMemoryDraft.content : (mem?.content || '');
  const memMeta = mem?.loaded
    ? (mem.updated_at ? t('web.room_details.playbook_updated_at', { time: formatTime(mem.updated_at, true) }) : t('web.room_details.playbook_not_recorded'))
    : t('common.loading');
  const archived = isArchivedRoom(room);
  const playbookHtml = isProjectPlaybookRoom(room) ? `<details class="room-playbook-details" data-room-memory-details="1" ${ui.roomMemoryOpen ? 'open' : ''}>
      <summary class="room-playbook-summary">
        <span>${esc(t('web.room_details.playbook_title'))}</span>
        <small>${esc(mem?.loaded ? (mem.entry_count ? t('web.room_details.playbook_count', { count: mem.entry_count }) : t('web.room_details.playbook_empty_badge')) : t('common.loading'))}</small>
      </summary>
      <p class="room-playbook-hint">${esc(t(archived ? 'web.room_details.playbook_hint_archived' : 'web.room_details.playbook_hint_active'))}</p>
      <form id="room-memory-form" class="settings-host-profile-form" data-room-id="${esc(room.id)}">
        <textarea name="content" rows="7" maxlength="8000" placeholder="${esc(t('web.room_details.playbook_placeholder'))}" ${archived || !mem?.loaded || ui.roomMemorySaving ? 'disabled' : ''}>${esc(draftValue)}</textarea>
        <div class="settings-host-profile-foot">
          <span class="settings-host-profile-meta">${esc(memMeta)}</span>
          ${archived ? '' : `<button type="submit" class="primary-button small-button" ${!ui.protocolReady || !mem?.loaded || ui.roomMemorySaving ? 'disabled' : ''}>${esc(t(ui.roomMemorySaving ? 'common.saving' : 'web.room_details.save_playbook'))}</button>`}
        </div>
      </form>
    </details>` : '';
  const attachedList = Array.isArray(room.attached_workspaces) ? room.attached_workspaces : [];
  const workspacesHtml = (room.room_workspace?.path || room.mode === 'group') ? `<div class="room-workspaces-card" style="margin:12px 0;padding:10px 12px;border:1px solid var(--line);border-radius:10px;display:flex;flex-direction:column;gap:8px">
      <div class="profile-section-heading" style="margin:0"><span>${esc(t('web.room_details.dual_workspaces'))}</span>${room.mode === 'group' && !isArchivedRoom(room) ? `<button type="button" class="text-button" data-action="edit-room">${esc(t('web.room_details.configure'))}</button>` : ''}</div>
      ${room.room_workspace?.path ? `<div style="display:flex;flex-direction:column;gap:2px"><small class="subtle">${esc(t('web.room_details.default_ws_sub'))}</small><code style="font-size:12px;word-break:break-all">${esc(room.room_workspace.path)}</code></div>` : ''}
      ${room.mode === 'group' ? `<div style="display:flex;flex-direction:column;gap:4px"><small class="subtle">${esc(t('web.room_details.attached_ws_sub'))}</small>${attachedList.length
        ? attachedList.map(ws => `<div style="display:flex;flex-direction:column;gap:1px"><strong style="font-size:12px">${esc(ws.name)}</strong><code style="font-size:11px;word-break:break-all;opacity:.85">${esc(ws.path)}</code></div>`).join('')
        : `<span class="subtle" style="font-size:12px">${esc(t('web.room_details.attached_ws_none'))}</span>`}</div>` : ''}
    </div>` : '';
  return `${renderFocusLifecycleCard(room)}<div class="profile-members">${room.members.map(id => {
    const memberBot = botById(id);
    const badge = room.lead_bot_id === id || memberBot?.role_id === 'group-lead' ? t('web.room_edit.role_lead')
      : memberBot?.role_id === 'eggbot' ? t('web.room_details.role_hatch_short') : '';
    const isWorking = workingIds.has(id);
    const memberKey = avatarSlotKey(room, id, 'detail-member');
    const liveKey = memberBot && (isWorking || window.SummonAvatars?.has?.(memberKey)) ? memberKey : '';
    return `<button ${id === 'user' ? 'disabled' : 'data-action="open-bot-details"'} data-id="${esc(id)}">${avatar(id,44,liveKey,isWorking ? 'work' : 'idle')}<span>${esc(nameOf(id))}${badge ? ` <em class="member-role-badge">${esc(badge)}</em>` : ''}</span></button>`;
  }).join('')}
      ${isArchivedRoom(room) ? '' : `<button data-action="edit-room" class="add-member">${icon('edit',22)}<span>${esc(t('web.room_details.edit_members'))}</span></button>`}</div>${workspacesHtml}${playbookHtml}`;
}

function renderRoomLibrary(room) {
  const space = roomRef(room.id);
  const filesList = (ui.roomFiles && ui.roomFiles.length) ? ui.roomFiles : (room.room_files || []);
  const addBtn = isArchivedRoom(room) ? '' : `<button class="icon-button" data-action="add-file" data-kind="${space.kind}" data-space="${esc(space.id)}" aria-label="${esc(t('web.bot_edit.add_doc_title'))}">${icon('plus',20)}</button>`;
  return `<div class="profile-section-heading"><span>${esc(t('web.room_details.shared_docs_heading'))}</span>${addBtn}</div>
      ${filesList.map(file => {
        const pinned = room.pins.some(ref => sameRef(ref,file.ref));
        return `<div class="pin-row"><button class="profile-record record-button" data-action="open-file" data-id="${esc(file.id)}"><strong>${esc(file.name || file.path)}</strong><small>v${esc(file.revision ?? 1)}</small></button>
          <button class="text-button" data-action="${pinned ? 'unpin' : 'pin'}" data-kind="file" data-id="${esc(file.id)}">${esc(t(pinned ? 'room.unpin' : 'room.pinned'))}</button></div>`;
      }).join('') || `<p class="panel-empty">${esc(t('web.room_details.no_docs'))}</p>`}`;
}

function renderRoomSubscriptions(room) {
  const wakeups = ui.roomWakeups || [];
  const base = wakeups.filter(item => item.rule.kind === 'room_base');
  const extra = wakeups.filter(item => item.rule.kind !== 'room_base');
  const runnable = wakeups.filter(item => item.enabled && botById(item.bot_id)?.enabled &&
    (item.rule.kind === 'room_base' || item.rule.kind === 'event' && item.rule.type === 'message'));
  const allMessages = runnable.some(({ rule }) => rule.mode === 'all' || rule.kind === 'event' && !rule.author && !rule.ref);
  const webhookRows = webhookControls.cards(room.id, ui.roomWebhooks);
  return `${renderShelfPolicyCard(room)}<div class="profile-section-heading"><span>${esc(t('web.room_details.inbound_webhooks_heading'))}</span><button class="icon-button" data-action="add-webhook" data-room="${esc(room.id)}" aria-label="${esc(t('web.room_details.new_inbound_webhook'))}">${icon('plus',20)}</button></div>
      ${webhookRows || `<p class="panel-empty">${esc(t('web.room_details.no_inbound_webhooks'))}</p>`}
      <div class="profile-section-heading"><span>${esc(t('web.room_details.base_watch_heading'))}</span><button class="text-button" data-action="edit-room">${esc(t('room.edit_session'))}</button></div>
      ${base.map(renderWakeupRow).join('') || `<p class="panel-empty">${esc(t('web.room_details.no_base_watch'))}</p>`}
      <div class="profile-section-heading"><span>${esc(t('web.room_details.custom_subs_heading'))}</span><button class="icon-button" data-action="add-wakeup" data-room="${esc(room.id)}" aria-label="${esc(t('web.room_details.add_subscription'))}">${icon('plus',20)}</button></div>
      ${extra.map(renderWakeupRow).join('') || `<p class="panel-empty">${esc(t('web.room_details.no_custom_subs'))}</p>`}
      ${wakeups.length && !runnable.length ? `<p class="panel-empty">${esc(t('web.room_details.no_active_wakeups_note'))}</p>`
        : runnable.length && !allMessages && !runnable.some(item => item.rule.message_count) ? `<p class="panel-empty">${esc(t('web.room_details.targeted_wakeups_note'))}</p>` : ''}`;
}

function botRoomStatus(room, botId) {
  if (!ui.streamConnected || ui.connectionNotice) return { kind: 'offline', label: t('web.room_details.status_disconnected') };
  const workState = currentRoomWorkState(room);
  const open = Array.isArray(workState?.open_prompts) ? workState.open_prompts : [];
  const prompts = room.pending_prompts?.length ? room.pending_prompts : (room.pending_prompt ? [room.pending_prompt] : open);
  const prompt = prompts.find(item => item.sender_id === botId) || prompts[0];
  if (prompt) {
    const confirm = ['confirm', 'permission', 'secret', 'task_waiting'].includes(prompt.kind);
    const sender = prompt.sender_name || (prompt.sender_id && nameOf(prompt.sender_id));
    const compact = prompt.message_id && open.find(item => item.message_id === prompt.message_id);
    const invite = reinviteSummary(prompt) || (prompt.kind === 'confirm' && reinviteSummary(compact));
    if (invite) return {
      kind: 'waiting', label: t('protect.auth.grant.badge_pending'),
      detail: [sender, invite.question].filter(Boolean).join(' · '),
    };
    const topic = prompt.kind === 'reply' ? prompt.preview : prompt.title;
    return { kind: 'waiting', label: t(confirm ? 'room.pending_confirm' : 'activity.awaiting_reply'), detail: [sender, topic].filter(Boolean).join(' · ') };
  }
  const items = roomLiveActivities(room);
  const own = items.find(item => item.botId === botId);
  const item = items.find(item => item.phase === 'waiting_input') || own || items[0];
  if (item) {
    const waiting = item.phase === 'waiting_input';
    const text = item.phase === 'fast_read' ? t('web.room_details.fast_reading') : formatLivePrimaryText(item);
    return {
      kind: waiting ? 'waiting' : 'working',
      label: t(waiting ? 'activity.awaiting_reply' : 'activity.working'),
      detail: item.botId || item.ref ? [item.name, text].filter(Boolean).join(' · ') : text,
    };
  }
  const summary = workState?.summary;
  if (summary?.live) return { kind: 'working', label: t('activity.working'), detail: summary.detail || summary.progress || summary.title };
  return { kind: 'idle', label: t('web.room_details.status_idle') };
}

function renderBotRoomRows(rooms, bot, currentId) {
  const rank = { waiting: 0, working: 1, idle: 2, offline: 3 };
  const rows = rooms.map(room => {
    const status = botRoomStatus(room, bot.id);
    const current = room.id === currentId;
    return { room, status, current, priority: current ? -1 : rank[status.kind] };
  }).sort((a, b) => a.priority - b.priority);
  return rows.map(({ room, current, status }) => {
    const tag = current ? t('web.room_details.tag_current') : isFocusRoom(room) ? t('room.focus_badge') : '';
    const title = [room.name, status.label, status.detail].filter(Boolean).join(' · ');
    return `<button type="button" class="bot-room-row" data-action="${current ? 'close-details' : 'select-room'}" data-id="${esc(room.id)}" ${current ? 'aria-current="true"' : ''} title="${esc(title)}">
      ${groupAvatar(room, 38)}
      <span class="bot-room-copy">
        <span class="bot-room-name"><strong>${esc(room.name)}</strong>${tag ? `<small>${esc(tag)}</small>` : ''}</span>
        ${status.detail ? `<span class="bot-room-detail">${esc(status.detail)}</span>` : ''}
      </span>
      <span class="bot-room-status is-${status.kind}">${esc(status.label)}</span>
    </button>`;
  }).join('');
}

export function renderBotRooms(bot, currentId = null) {
  if (bot.id === SUMMON_LEAD_ID) return '';
  const nodeId = activeNodeId();
  const seen = new Set(), active = [], shelved = [];
  for (const room of [...state.rooms, ...(state.shelvedRooms || [])]) {
    if (!room?.id || seen.has(room.id) || (room._nodeId && room._nodeId !== nodeId)) continue;
    if (isArchivedRoom(room) || directRoom(room) || !room.members?.includes('user') || !room.members.includes(bot.id)) continue;
    seen.add(room.id);
    (isShelvedRoom(room) ? shelved : active).push(room);
  }
  const headingLabel = esc(t('web.room_details.joined_groups'));
  return `<section class="bot-rooms" aria-label="${headingLabel}">
    <div class="bot-rooms-heading">${headingLabel}${active.length ? ` <span>${active.length}</span>` : ''}</div>
    ${renderBotRoomRows(active, bot, currentId)}
    ${shelved.length ? `<details class="bot-rooms-shelved" data-bot-id="${esc(bot.id)}">
      <summary>${esc(t('web.room_details.shelved_count', { count: shelved.length }))}${icon('chevronDown', 16)}</summary>
      ${renderBotRoomRows(shelved, bot, currentId)}
    </details>` : ''}
    ${seen.size ? '' : `<p class="panel-empty">${esc(t('web.room_details.no_joined_groups'))}</p>`}
  </section>`;
}

function detailPanelBody(room, bot, tab) {
  if (bot) {
    const duty = bot.public_duty ? `<div class="profile-prompt">${esc(bot.public_duty)}</div>` : '';
    return duty + renderBotRooms(bot, room.id);
  }
  if (tab === 'members') return renderRoomMembers(room);
  if (tab === 'library') return renderRoomLibrary(room);
  if (tab === 'executions') return renderExecutionHistory(room);
  if (tab === 'pins') {
    return room.pins.map(ref => `<div class="pin-row">${renderReference(ref)}<button class="text-button" data-action="unpin" data-kind="${esc(ref.kind)}" data-id="${esc(ref.id)}">${esc(t('room.unpin'))}</button></div>`).join('') || `<p class="panel-empty">${esc(t('web.room_details.no_pins'))}</p>`;
  }
  return renderRoomSubscriptions(room);
}

export function renderDetailPanel(room, bot) {
  if (!bot && isSummonHubRoom(room)) {
    if (ui.detailTab !== 'executions') return renderSummonHubDetailPanel(room);
    const body = renderExecutionHistory(room);
    return `<aside class="detail-panel is-hub-detail" data-section="hub:${esc(room.id)}:executions"><div class="detail-panel-inner">
      <div class="detail-panel-toolbar"><button class="text-button" data-action="detail-tab" data-tab="details">← ${esc(t('common.back'))}</button><button class="round-button" data-action="close-details" aria-label="${esc(t('web.room_details.close_details'))}">${icon('close', 20)}</button></div>
      <div class="detail-panel-body">${body}</div>
    </div></aside>`;
  }
  const tab = ui.detailTab;
  const tabs = bot ? [] : [
    { id:'members', label:t('room.tab.members') },
    { id:'library', label:t('room.tab.library') },
    { id:'pins', label:t('room.tab.pins') },
    { id:'executions', label:t('room.tab.executions') },
    { id:'details', label:t('room.tab.subscriptions') },
  ];
  const body = detailPanelBody(room, bot, tab);
  const showBackToRoom = Boolean(bot && !directRoom(room));
  const toolbarLeft = showBackToRoom
    ? `<button type="button" class="text-button" data-action="back-to-room-details">${icon('back', 15)} ${esc(t('web.room_details.back_to_group'))}</button>`
    : `<span class="subtle" style="font-size:var(--text-caption)">${esc(t(bot ? 'room.partner_profile' : 'room.details_title'))}</span>`;
  const archived = isArchivedRoom(room);
  const shelved = isShelvedRoom(room);
  const deleteGroupBtn = room.deletable ? `<button type="button" class="text-button" data-action="delete-group">${esc(t('protect.room.delete.trigger'))}</button>` : '';
  const footer = bot
    ? `<div class="detail-panel-footer">${renderBotControls(bot, room)}</div>`
    : archived
      ? `<div class="detail-panel-footer"><button type="button" class="primary-button" data-action="restore-room" data-id="${esc(room.id)}">${esc(t('room.restore'))}</button><button type="button" class="secondary-button" data-action="copy-conversation">${esc(t('room.copy_text'))}</button>${deleteGroupBtn}</div>`
      : `<div class="detail-panel-footer">${shelved ? `<button type="button" class="primary-button" data-action="unshelve-room" data-id="${esc(room.id)}">${esc(t('room.unshelve'))}</button>` : ''}<button type="button" class="secondary-button" data-action="edit-room">${esc(t('room.edit_session'))}</button><button type="button" class="secondary-button" data-action="copy-conversation">${esc(t('room.copy_text'))}</button>${deleteGroupBtn}</div>`;
  const roomPolicy = roomInitiativePolicy(room);
  const roomPres = roomPresentation(room);
  const tierBadge = !bot
    ? `<button type="button" class="proactivity-tier-pill is-${esc(roomPolicy)}" data-action="edit-room" title="${esc(t('web.room_details.tier_badge_title'))}">${esc(ROOM_INITIATIVE_LABELS[roomPolicy] || t('web.state.init_important_only'))} · ${esc(ROOM_PRESENTATION_LABELS[roomPres] || t('web.state.pres_work'))}</button>`
    : '';
  return `<aside class="detail-panel" data-section="${esc(tab + ':' + (bot?.id || room.id))}"><div class="detail-panel-inner">
    <div class="detail-panel-toolbar">${toolbarLeft}<button class="round-button" data-action="close-details" aria-label="${esc(t('web.room_details.close_details'))}">${icon('close',20)}</button></div>
    <div class="profile-identity">${bot ? `<button class="profile-avatar" data-action="edit-bot" data-id="${esc(bot.id)}" aria-label="${esc(t('web.room_details.edit_bot_a11y'))}" title="${esc(t('web.room_details.edit_bot_title'))}">${face(botAvatar(bot),104,{ key:avatarSlotKey(room, bot.id, 'slot:profile'), identity:`bot:${bot.id}`, state:botActivity(bot).motion || 'idle', preview:true, followPointer:true })}</button>` : groupAvatar(room,92,`slot:detail-group:${room.id}`)}
      <h2>${esc(bot?.name || room.name)}</h2>${tierBadge}</div>${bot ? '' : `<nav class="profile-tabs" aria-label="${esc(t('web.room_details.tabs_a11y'))}">${tabs.map(item => `<button class="${tab === item.id ? 'active' : ''}" data-action="detail-tab" data-tab="${item.id}">${esc(item.label)}</button>`).join('')}</nav>`}
    <div class="detail-panel-body">${body}</div>${footer}</div></aside>`;
}

export const webhookControls = globalThis.SummonWebhooks({
  roomPath, roomById, isArchivedRoom, botById, nameOf, field, selectField, esc, formatTime,
});
