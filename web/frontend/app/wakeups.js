import { api, openModal } from './commands.js';
import { $, $$, esc, formatTime } from './dom.js';
import { formatPreciseDateTime, t } from './i18n.js';
import { nameOf, ownerName } from './identity.js';
import { refLabel } from './message-parts.js';
import { botOptions, field, selectField } from './modals.js';
import { botById, roomById, roomRef, state, ui } from './state.js';

export function wakeupById(id) {
  return (state.wakeups || []).find(item => item.id === id)
    || (ui.roomWakeups || []).find(item => item.id === id);
}
export function wakeupRequest(item, data) { return api('/api/wakeups','POST',{ bot:{ kind:'bot', id:item.bot_id }, id:item.id, revision:item.revision, ...data }); }

export function openWakeupEdit(item, roomId) {
  const rule = item?.rule;
  if (rule?.kind === 'room_base') {
    const count = rule.message_count;
    openModal(t('web.room_details.base_watch_heading'), '', selectField(t('web.wakeups.watch_scope'),'mode',[{value:'all',label:t('web.wakeups.all_messages')},{value:'mentions',label:t(count ? 'web.wakeups.mentions_or_replies' : 'web.wakeups.only_mentions_or_replies')}],rule.mode) +
      (count ? field(t('web.wakeups.review_after_count'),'message_count',count,{ type:'number', min:1, step:1, required:true }) : ''), data =>
      wakeupRequest(item,{ event_or_time:{ ...rule, mode:data.get('mode'), ...(count && { message_count:Number(data.get('message_count')) }) } }));
    return;
  }
  const selectedRoomId = item ? rule?.room?.id || rule?.room || (rule?.scope?.kind === 'room' ? rule.scope.id : '') : roomId;
  const room = roomById(selectedRoomId);
  const botsIn = scopedRoom => scopedRoom ? botOptions().filter(bot => scopedRoom.members.includes(bot.value)) : botOptions();
  const bots = botsIn(room);
  const rooms = [{ value:'',label:t('web.wakeups.all_accessible_spaces') }, ...state.rooms
    .filter(room => !item || room.members.includes(item.bot_id) || room.id === selectedRoomId)
    .map(value => ({ value:value.id,label:value.name }))];
  if (selectedRoomId && !rooms.some(option => option.value === selectedRoomId)) rooms.push({ value:selectedRoomId,label:t('web.wakeups.current_room_scope') });
  const next = rule?.at ? new Date(rule.at) : null;
  const refId = rule?.ref?.id || '';
  const localTime = next && Number.isFinite(next.valueOf()) ? new Date(next.valueOf() - next.getTimezoneOffset() * 60000).toISOString().slice(0,16) : '';
  const kind = rule?.kind || 'event';
  const author = rule?.author?.id;
  const eventTypes = ['message','file.revised','call.receipt'];
  const intervalMinutes = rule?.interval_ms ? String(rule.interval_ms / 60000) : '';
  openModal(item ? t('web.wakeups.edit_title') : t('web.wakeups.add_title'), '', (item ? '' : selectField(t('web.wakeups.kind_label'),'kind',[
    { value:'event',label:t('web.wakeups.kind_event') },{ value:'time',label:t('web.exec_drawer.scheduled_reminder') },
  ],kind)) + (item ? '' : selectField(t('web.wakeups.target_bot'),'bot',[{value:'',label:t('web.wakeups.select_bot')},...bots],bots[0]?.value ?? '')) +
    selectField(t('web.wakeups.room_scope'),'room',rooms,selectedRoomId || '') + `<div class="form-row" data-wakeup-kind="event">
    ${field(t('web.wakeups.event_type'),'event_type',rule?.type || 'message',{ list:'wakeup-event-types' })}
    <datalist id="wakeup-event-types">${eventTypes.map(value => `<option value="${value}"></option>`).join('')}</datalist>
    ${selectField(t('web.wakeups.author'),'author',[],author || '')}</div>
    <div class="form-row" data-wakeup-kind="event">
    ${field(t('web.wakeups.ref_kind'),'ref_kind',rule?.ref?.kind || '',{ placeholder:t('common.optional') })}
    ${field(t('web.wakeups.ref_id'),'ref_id',refId,{ placeholder:t('common.optional') })}</div>
    <div class="form-row" data-wakeup-kind="time">${field(t('web.wakeups.remind_at'),'at',localTime,{ type:'datetime-local' })}
    ${field(t('web.wakeups.repeat_interval_min'),'interval',intervalMinutes,{ type:'number',step:'any' })}</div>`, async data => {
    const chosen = data.get('kind') || kind, roomId = data.get('room');
    let event_or_time;
    if (chosen === 'time') {
      const at = new Date(data.get('at')), minutes = data.get('interval');
      const interval = minutes === intervalMinutes && rule?.interval_ms ? rule.interval_ms : Math.round(Number(minutes) * 60000);
      if (!Number.isFinite(at.valueOf())) throw new Error(t('web.wakeups.err_pick_time'));
      if (minutes && (!Number.isSafeInteger(interval) || interval < 1000)) throw new Error(t('web.wakeups.err_min_interval'));
      const scope = roomId ? roomRef(roomId) : rule?.scope?.kind !== 'room' ? rule?.scope : null;
      event_or_time = { kind:'time', at:at.toISOString(), ...(minutes ? { interval_ms:interval } : {}), ...(scope ? { scope } : {}) };
    } else {
      const author = data.get('author'), refKind = data.get('ref_kind').trim(), refId = data.get('ref_id').trim();
      if (Boolean(refKind) !== Boolean(refId)) throw new Error(t('web.wakeups.err_ref_pair'));
      const identity = author === rule?.author?.id ? rule.author : { kind:author === 'user' ? 'user' : 'bot',id:author };
      event_or_time = { kind:'event', type:data.get('event_type').trim(), ...(roomId ? { room:roomId } : {}),
        ...(author ? { author:identity } : {}), ...(refKind ? { ref:{ kind:refKind,id:refId } } : {}) };
    }
    if (item) await wakeupRequest(item,{ event_or_time });
    else {
      if (!data.get('bot')) throw new Error(t('web.wakeups.err_pick_bot'));
      await api('/api/wakeups','POST',{ bot:{ kind:'bot',id:data.get('bot') }, event_or_time });
    }
  });
  const form = $('#modal-form');
  const showKind = () => { for (const row of $$('[data-wakeup-kind]',form)) row.hidden = row.dataset.wakeupKind !== (form.elements.kind?.value || kind); };
  form.elements.kind?.addEventListener('change', showKind); showKind();
  const updatePeople = (initial = false) => {
    const options = botsIn(roomById(form.elements.room.value));
    const populate = (name, choices, value) => {
      const element = form.elements[name];
      if (!element) return;
      element.replaceChildren(...choices.map(item => new Option(item.label,item.value)));
      element.value = choices.some(item => item.value === value) ? value : '';
    };
    const authors = [{value:'',label:t('web.wakeups.any_author')},{value:'user',label:ownerName()},...options];
    if (author && !authors.some(item => item.value === author)) authors.push({ value:author,label:t('web.wakeups.current_author_tag', { author }) });
    populate('bot',[{value:'',label:t('web.wakeups.select_bot')},...options],form.elements.bot?.value);
    populate('author',authors,initial ? author || '' : form.elements.author.value);
  };
  form.elements.room.addEventListener('change', () => updatePeople());
  updatePeople(true);
}

function describeWakeup(rule) {
  if (rule.kind === 'room_base') return rule.mode === 'all' ? t('web.wakeups.all_messages') :
    rule.message_count ? t('web.wakeups.mentions_or_count', { count: rule.message_count }) : t('web.wakeups.only_mentions_or_replies');
  if (rule.kind === 'event') return [rule.type === 'message' ? t('chat.message_fallback') : rule.type, !rule.room && t('web.wakeups.all_accessible_rooms'),
    rule.author && t('web.wakeups.author_prefix', { name: nameOf(rule.author.id) }), rule.ref && refLabel(rule.ref)].filter(Boolean).join(' · ');
  return formatTime(rule.at,true) + ' · ' + (rule.interval_ms ? t('web.room_details.every_minutes', { minutes: rule.interval_ms / 60000 }) : t('web.wakeups.one_time'));
}

function formatPreciseTime(value) {
  if (!value) return '—';
  const time = new Date(value);
  if (Number.isNaN(time.getTime())) return String(value);
  return formatPreciseDateTime(time);
}

function describeWakeupRun(run) {
  const outcomeLabels = {
    pending: t('web.wakeups.outcome_pending'),
    sent_message: t('web.wakeups.outcome_sent_message'),
    opened_session: t('web.wakeups.outcome_opened_session'),
    quiet_no_action: t('web.wakeups.outcome_quiet_no_action'),
    failed: t('web.wakeups.outcome_failed'),
  };
  const label = outcomeLabels[run.outcome] || run.outcome;
  const parts = [];
  if (run.scheduled_at) parts.push(t('web.wakeups.run_scheduled', { time: formatPreciseTime(run.scheduled_at) }));
  if (run.enqueued_at) parts.push(t('web.wakeups.run_enqueued', { time: formatPreciseTime(run.enqueued_at) }));
  parts.push(t('web.wakeups.run_consumed', { time: run.consumed_at ? formatPreciseTime(run.consumed_at) : t('web.wakeups.pending_consume') }));
  const outcomeText = run.misfired ? t('web.wakeups.outcome_misfired', { label }) : label;
  parts.push(t('web.wakeups.run_result', { outcome: outcomeText }) + (run.error ? ' · ' + run.error : ''));
  return parts.join(' · ');
}

export function renderWakeupRow(item) {
  const latestRun = Array.isArray(item.recent_runs) && item.recent_runs[0];
  return `<div class="wakeup-row"><div class="wakeup-copy"><strong>${esc(nameOf(item.bot_id))}</strong><span>${esc(describeWakeup(item.rule))}</span>
    ${item.rule.room && ui.view !== 'chat' ? `<small>${esc(roomById(item.rule.room)?.name || item.rule.room)}</small>` : ''}
    ${item.archived ? `<small>${esc(t('web.wakeups.one_time_archived'))}</small>` : ''}
    ${item.disabled_reason === 'scope_unavailable' ? `<small>${esc(t('web.wakeups.disabled_scope_unavailable'))}</small>` : ''}
    ${item.skipped_count ? `<small>${esc(t('web.wakeups.skipped_offline_count', { count: item.skipped_count }))}</small>` : ''}
    ${latestRun ? `<small class="wakeup-run">${esc(t('web.wakeups.latest_receipt', { detail: describeWakeupRun(latestRun) }))}</small>` : ''}
    ${botById(item.bot_id)?.enabled === false ? `<small>${esc(t('web.wakeups.bot_paused'))}</small>` : ''}</div>
    ${item.archived ? '' : `<button class="text-button" data-action="edit-wakeup" data-id="${esc(item.id)}">${esc(t('common.edit'))}</button>
    <button class="text-button" data-action="toggle-wakeup" data-id="${esc(item.id)}">${esc(t(item.enabled ? 'common.disable' : 'common.enable'))}</button>`}
    ${item.rule.kind !== 'room_base' ? `<button class="text-button" data-action="delete-wakeup" data-id="${esc(item.id)}">${esc(t('protect.wakeup.delete.trigger'))}</button>` : ''}</div>`;
}
