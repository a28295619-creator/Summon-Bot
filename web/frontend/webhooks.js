import { t as tr, translatedHtml as th } from './app/i18n.js';
'use strict';

const lite = Boolean(window.SummonLite?.isLite);
const localRoute = path => lite ? path : location.origin + path;
document.addEventListener('click', event => {
  if (event.target.matches?.('.webhook-created-box [readonly]')) event.target.select();
});

globalThis.SummonWebhooks = function createWebhookControls({
  roomPath, roomById, isArchivedRoom, botById, nameOf, field, selectField, esc, formatTime,
}) {
  const hookPath = (roomId, id) => `${roomPath(roomId)}/webhooks/${encodeURIComponent(id)}`;

  function preferredUrl(item) {
    if (item?.hub_url) return item.hub_url;
    if (item?.short_path) return localRoute(item.short_path);
    if (item?.ingest_path) return localRoute(item.ingest_path);
    return '';
  }

  function openToken(openModal, res, title) {
    const hook = res?.webhook || {};
    const primaryUrl = res?.hub_url || preferredUrl(hook) || localRoute(res?.ingest_path || '');
    const localUrl = !lite && res?.ingest_path ? `${location.origin}${res.ingest_path}` : '';
    const curlExample = ((!lite || res?.hub_url) && res?.curl_example) || `curl -X POST "${primaryUrl}" -H "Content-Type: application/json" -H "X-Webhook-Token: ${res.token}" -H "X-Idempotency-Key: evt-001" -d '{"title":"Test","body":"Summon Bot"}'`;
    const urlLabel = res?.hub_url ? tr('web.hooks.hub_short_url_recommended_queued_while') : tr('web.hooks.inbound_url_link_the_hub_to');
    openModal(title, hook.name || '', `
      <div class="webhook-created-box">
        <label class="form-field"><span>${urlLabel}</span><input type="text" readonly value="${esc(primaryUrl)}"></label>
        <label class="form-field"><span>${th('web.hooks.token_x_webhook_token_bearer_token')}</span><input type="text" readonly value="${esc(res.token)}"></label>
        <label class="form-field"><span>${th('web.hooks.request_example_json_or_text')}</span><textarea rows="4" readonly>${esc(curlExample)}</textarea></label>
        ${res?.hub_url && localUrl ? `<label class="form-field"><span>${th('web.hooks.local_url_optional')}</span><input type="text" readonly value="${esc(localUrl)}"></label>` : ''}
      </div>`, async () => {}, tr('web.hooks.i_saved_it'));
  }

  function formHtml(room, initial = {}) {
    const botOptions = (room.members || []).filter(m => m !== 'user' && botById(m)).map(id => ({ value: id, label: nameOf(id) }));
    const modeVal = initial.mode || 'notify';
    const botVal = Object.hasOwn(initial, 'bot_id') ? (initial.bot_id || '') : (room.lead_bot_id || '');
    const pushChecked = initial.push_apns !== false ? ' checked' : '';
    const modeField = selectField(tr('web.hooks.inbound_mode'), 'mode', [
      { value: 'notify', label: tr('web.hooks.silent_notification_notify_group_and_mobile') },
      { value: 'event', label: tr('web.hooks.ai_event_event_selected_bot_privately') },
    ], modeVal);
    const botField = selectField(tr('web.hooks.owner_processing_bot'), 'bot_id', [
      { value: '', label: tr('web.hooks.default_system_for_notify_group_lead') },
      ...botOptions,
    ], botVal);
    const pushField = `<label class="form-field member-choice"><input type="checkbox" name="push_apns"${pushChecked}><span>${th('web.hooks.also_send_silent_notifications_via_apns')}</span></label>`;
    const hintField = `<label class="form-field"><span>${th('web.hooks.ai_instructions_event_only_optional')}</span><textarea name="instructions" rows="3" maxlength="1000" placeholder="${th('web.hooks.e_g_summarize_teslamate_trip_json')}">${esc(initial.instructions || '')}</textarea></label>`;
    return field(tr('web.model.name'), 'name', initial.name || '', { required: true, placeholder: tr('web.hooks.e_g_teslamate_trips_ci_builds') }) + modeField + botField + pushField + hintField;
  }

  function openEditor(roomId, item, { openModal, api, toast, loadCurrent, render }) {
    const room = roomById(roomId);
    if (!room || isArchivedRoom(room)) return;
    const meta = item ? `<div class="webhook-edit-meta">
      <div class="webhook-url-line"><span>${th('web.hooks.short_url')}</span><code>${esc(preferredUrl(item))}</code></div>
      <div class="webhook-url-line"><span>${th('web.hooks.token_preview')}</span><code>${esc(item.token_preview || 'whk_****')}</code></div>
    </div>` : '';
    const save = async data => {
      const payload = {
        name: String(data.get('name') || '').trim(),
        mode: String(data.get('mode') || item?.mode || 'notify'),
        bot_id: String(data.get('bot_id') || '') || null,
        push_apns: data.get('push_apns') === 'on',
        instructions: String(data.get('instructions') || '').trim(),
      };
      const res = item
        ? await api(hookPath(room.id, item.id), 'PATCH', payload)
        : await api(`${roomPath(room.id)}/webhooks`, 'POST', payload);
      if (item) toast(tr('web.hooks.webhook_settings_saved'));
      await loadCurrent();
      render();
      if (!item && res?.token) setTimeout(() => openToken(openModal, res, tr('web.hooks.webhook_created_token_shown_once')), 60);
    };
    openModal(item ? tr('web.hooks.edit_inbound_webhook') : tr('web.hooks.new_inbound_webhook'), item ? item.name : room.name,
      meta + formHtml(room, item), save, item ? tr('web.model.save_changes') : tr('web.hooks.create_webhook'));
  }

  async function openLogs(roomId, item, { api, openModal }) {
    const res = await api(`${hookPath(roomId, item.id)}/logs?limit=20`);
    const logs = Array.isArray(res?.items) ? res.items : [];
    const sourceLabel = src => ({ hub: tr('web.hooks.direct_via_hub'), hub_replay: tr('web.hooks.hub_replay'), local: tr('web.hub.direct_local_connection'), test: tr('web.hooks.test') }[src] || src || tr('web.hooks.local'));
    const statusLabel = row => row.status === 'ok' ? tr('web.hooks.succeeded') : row.status === 'deduplicated' ? tr('web.hooks.duplicate_skipped') : tr('web.hooks.failed', { value: row.error_code || row.http_status || 'error' });
    const rowsHtml = logs.length
      ? `<div class="webhook-logs-list">${logs.map(row => `<div class="webhook-log-item is-${esc(row.status || 'ok')}">
          <div class="webhook-log-head">
            <span class="settings-pill">${esc(sourceLabel(row.source))}</span>
            <strong class="webhook-log-status">${esc(statusLabel(row))}</strong>
            <span class="webhook-log-time">${esc(formatTime(row.at, true))}</span>
          </div>
          ${row.queued_at ? `<div class="webhook-log-sub">${th('web.hooks.queued_offline_at_will_resend_on', { value: formatTime(row.queued_at, true) })}</div>` : ''}
          ${row.error_message ? `<div class="webhook-log-err">${esc(row.error_message)}</div>` : ''}
          ${row.preview ? `<code class="webhook-log-preview">${esc(row.preview)}</code>` : ''}
        </div>`).join('')}</div>`
      : '<p class="panel-empty">' + th('web.hooks.no_triggers_yet') + '</p>';
    openModal(tr('web.hooks.recent_triggers'), `${item.name} · ${item.short_id || ''}`, rowsHtml, async () => {}, tr('common.close'));
  }

  function rotateToken(roomId, { id, name }, { openModal, api, loadCurrent, render }) {
    openModal(tr('protect.webhook.rotate.title'), name, '<p>' + th('protect.webhook.rotate.body') + '</p>', async () => {
      const res = await api(hookPath(roomId, id), 'PATCH', { rotate: true });
      await loadCurrent();
      render();
      if (res?.token) setTimeout(() => openToken(openModal, res, tr('web.hooks.token_rotated_shown_once')), 60);
    }, tr('protect.webhook.rotate.confirm'), {
      cancelLabel: tr('protect.webhook.rotate.cancel'), danger: true, dialogAriaLabel: tr('protect.webhook.rotate.title'),
    });
  }

  async function sendTest(roomId, item, { api, toast, loadCurrent, render }) {
    const res = await api(`${hookPath(roomId, item.id)}/test`, 'POST', {});
    toast(res?.mode === 'event' ? tr('web.hooks.test_event_sent_waiting_for_bot') : tr('web.hooks.test_notification_sent_to_this_group'));
    await loadCurrent();
    return render();
  }

  async function toggle(roomId, item, { api, toast, loadCurrent, render }) {
    await api(hookPath(roomId, item.id), 'PATCH', { enabled: !item.enabled });
    toast(item.enabled ? tr('web.hooks.webhook_disabled') : tr('web.hooks.webhook_enabled'));
    await loadCurrent();
    return render();
  }

  function remove(roomId, { id, name }, { openModal, api, toast, loadCurrent }) {
    openModal(tr('protect.webhook.delete.title'), name, '<p>' + th('protect.webhook.delete.body') + '</p>', async () => {
      await api(hookPath(roomId, id), 'DELETE', {});
      toast(tr('web.hooks.webhook_deleted'));
      await loadCurrent();
    }, tr('protect.webhook.delete.confirm'), {
      cancelLabel: tr('protect.webhook.delete.cancel'), danger: true, dialogAriaLabel: tr('protect.webhook.delete.title'),
    });
  }

  async function copyUrl({ url, path }, { toast }) {
    const fullUrl = url || (path ? localRoute(path) : '');
    if (!fullUrl) return;
    try { await navigator.clipboard.writeText(fullUrl); toast(tr('web.hooks.webhook_url_copied')); }
    catch { toast(fullUrl); }
  }

  function forHook(handle) {
    return ({ room, id }, view) => {
      const roomId = room || view.roomId;
      const item = (view.items || []).find(hook => hook.id === id);
      if (!roomId || !item) return;
      return handle(roomId, item, view);
    };
  }

  const actions = new Map([
    ['add-webhook', ({ room }, view) => openEditor(room || view.roomId, undefined, view)],
    ['edit-webhook', forHook(openEditor)],
    ['rotate-webhook-token', forHook(rotateToken)],
    ['test-webhook', forHook(sendTest)],
    ['webhook-logs', forHook(openLogs)],
    ['toggle-webhook', forHook(toggle)],
    ['copy-webhook-url', copyUrl],
    ['delete-webhook', forHook(remove)],
  ]);

  function cards(roomId, items, { hub = false } = {}) {
    return (items || []).map(item => {
      const url = preferredUrl(item);
      const mode = item.mode === 'event' ? tr('web.hooks.ai_event') : hub ? tr('web.hooks.notification_card') : tr('web.hooks.silent_notification');
      const owner = !hub && item.bot_id ? ` · ${esc(nameOf(item.bot_id))}` : '';
      const last = !hub && item.last_triggered_at ? ` ${th('web.hooks.last', { value: formatTime(item.last_triggered_at, true) })}` : '';
      const target = `data-room="${esc(roomId)}" data-id="${esc(item.id)}"`;
      const copyLabel = hub ? tr('web.hub.copy') : item.hub_url ? tr('web.hooks.copy_short_url') : tr('web.hooks.copy_url');
      const controls = hub ? '' : `
          <button type="button" class="text-button" data-action="webhook-logs" ${target}>${th('web.hooks.history')}</button>
          <button type="button" class="text-button" data-action="edit-webhook" ${target}>${th('web.vault.edit_detail')}</button>
          <button type="button" class="text-button" data-action="rotate-webhook-token" ${target}>${th('protect.webhook.rotate.trigger')}</button>
          <button type="button" class="text-button" data-action="toggle-webhook" ${target}>${item.enabled ? tr('web.model.disable') : tr('web.model.enable')}</button>`;
      return `<div class="wakeup-row webhook-card">
        <div class="wakeup-copy">
          <strong>${esc(item.name)} <span class="settings-pill">${mode}</span></strong>
          <small>${item.enabled ? tr('web.hooks.enabled') : tr('web.model.inactive')}${owner} ${th('web.hooks.triggers', { value: item.trigger_count || 0 })}${last}</small>
          ${url ? `<code class="webhook-card-url">${esc(url)}</code>` : ''}
        </div>
        <div class="webhook-card-actions">
          <button type="button" class="text-button" data-action="copy-webhook-url" data-url="${esc(url)}" data-path="${esc(item.short_path || item.ingest_path)}">${copyLabel}</button>
          <button type="button" class="text-button" data-action="test-webhook" ${target}>${th('web.hooks.test')}</button>${controls}
          <button type="button" class="text-button danger-text" data-action="delete-webhook" ${target}>${th('protect.webhook.delete.trigger')}</button>
        </div>
      </div>`;
    }).join('');
  }

  return { action: name => actions.get(name), cards };
};
