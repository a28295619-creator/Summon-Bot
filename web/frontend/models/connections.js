import { t as tr, translatedHtml as th } from '../app/i18n.js';
import {
  connectionsOfKind, defaults, editorThinkingChoices, modelChoices, selectTabEditor,
} from './routing.js';
import { view } from './state.js';

function renderChatPillarTiles(data, esc) {
  const localSources = new Map((data.localSubscriptions?.sources || []).map(item => [item.kind, item]));
  const pillars = [
    { kind: 'codex', title: tr('web.model.codex_subscription'), fallbackSub: tr('web.model.chatgpt_subscription_authorization'), iconItem: { kind: 'codex' } },
    { kind: 'grok', title: tr('web.model.grok_subscription'), fallbackSub: tr('web.model.xai_subscription_authorization'), iconItem: { kind: 'grok' } },
    { kind: 'api', title: tr('web.model.generic_api'), fallbackSub: tr('web.model.custom_endpoint_and_key'), iconItem: { kind: 'api', provider: connectionsOfKind(data, 'api')[0]?.provider || 'openai-compatible', model: connectionsOfKind(data, 'api')[0]?.model || '' } },
  ];
  return `<div class="models-pillars" role="tablist" aria-label="${th('web.model.chat_model_source')}">${pillars.map(p => {
    const list = connectionsOfKind(data, p.kind);
    const configuredList = list.filter(c => c.configured);
    const hasDefault = list.some(c => c.active);
    const localAvailable = p.kind !== 'api' && Boolean(localSources.get(p.kind)?.available);
    const selected = view.chatTab === p.kind;
    let badge = '';
    if (hasDefault) badge = '<span class="models-badge is-primary">' + th('web.model.default') + '</span>';
    else if (configuredList.length) badge = `<span class="models-badge is-ok">${p.kind === 'api' && configuredList.length > 1 ? tr('web.model.count', { value: configuredList.length }) : tr('web.model.connected')}</span>`;
    else if (list.length) badge = '<span class="models-badge is-warn">' + th('web.model.incomplete') + '</span>';
    else if (localAvailable) badge = '<span class="models-badge is-ok">' + th('web.model.available_to_import') + '</span>';
    else badge = '<span class="models-badge">' + th('web.model.not_connected') + '</span>';

    let sub = p.fallbackSub;
    if (p.kind === 'api') {
      if (list.length) sub = list.map(c => c.name).slice(0, 2).join(' · ') + (list.length > 2 ? ` ${th('web.model.more', { value: list.length })}` : '');
    } else if (configuredList.length) {
      const first = list.find(c => c.active) || configuredList[0];
      sub = first.identity || first.name;
    } else if (localAvailable) {
      sub = tr('web.model.signed_in_locally_click_to_import');
    }

    return `<button type="button" role="tab" aria-selected="${selected}" class="models-pillar ${selected ? 'is-selected' : ''} ${hasDefault ? 'is-default' : ''}" data-action="models-chat-tab" data-kind="${p.kind}">
        <span class="models-pillar-top">
          <span class="models-pillar-brand">
            <span class="models-provider-monogram ${p.kind}">${globalThis.SummonModelIcons.svg(p.iconItem, 18)}</span>
            <strong>${esc(p.title)}</strong>
          </span>
          ${badge}
        </span>
        <small class="models-pillar-sub">${esc(sub)}</small>
      </button>`;
  }).join('')}</div>`;
}

function renderSubscriptionPanel(data, kind, esc, icon) {
  const label = kind === 'codex' ? 'Codex' : 'Grok';
  const list = connectionsOfKind(data, kind);
  const localSource = (data.localSubscriptions?.sources || []).find(s => s.kind === kind);
  const localAvailable = Boolean(localSource?.available);
  const hasLocalConn = list.some(c => c.authMode === `${kind}-local`);
  const editor = view.editor?.kind === kind ? view.editor : selectTabEditor(data, kind);
  const selected = editor?.id ? list.find(c => c.id === editor.id) : null;

  if (!list.length) {
    return renderEmptySubscription(localAvailable, label, kind, icon);
  }

  const activeConn = selected || list[0];
  const isLocal = activeConn.authMode === `${kind}-local`;
  const login = view.login?.id === activeConn.id ? view.login : null;
  const waiting = login && ['starting', 'waiting'].includes(login.status);
  const choices = modelChoices(data, editor || activeConn);
  const thinkingHints = editorThinkingChoices(choices, editor || activeConn, activeConn);
  const testBanner = renderTestBanner(activeConn.id, esc);

  const switcherBar = (list.length > 1 || (localAvailable && !hasLocalConn)) ? `<div class="models-pill-strip">
      ${list.map(item => `<button type="button" class="models-conn-pill ${item.id === activeConn.id ? 'is-active' : ''}" data-action="models-edit" data-id="${esc(item.id)}">${esc(item.name)}${item.active ? '<i class="models-selected-dot" aria-label="' + th('web.model.default') + '"></i>' : ''}${item.configured === false ? '<span class="models-pill-warn">' + th('web.model.awaiting_authorization') + '</span>' : item.vision?.status === 'unsupported' ? '<span class="models-pill-warn">' + th('web.model.text_only') + '</span>' : ''}</button>`).join('')}
      ${localAvailable && !hasLocalConn ? `<button type="button" class="models-conn-pill is-add" data-action="models-import-${kind}" ${view.busy ? 'disabled' : ''}>${icon('plus', 12)} ${th('web.model.import_local')}</button>` : ''}
      <button type="button" class="models-conn-pill is-add" data-action="models-quick-oauth" data-kind="${kind}" ${view.busy ? 'disabled' : ''}>${icon('plus', 12)} ${th('web.model.authorize_new_account')}</button>
    </div>` : '';

  const input = (title, name, value, options = {}) => `<label class="models-field"><span>${title}</span><input name="${name}" ${options.type ? `type="${options.type}"` : ''} value="${esc(value ?? '')}" ${options.placeholder ? `placeholder="${esc(options.placeholder)}"` : ''} ${options.list ? `list="${options.list}"` : ''} ${options.type === 'number' ? 'min="128" step="1"' : ''}></label>`;

  return `<div class="models-chat-panel">
      ${switcherBar}
      <div class="models-sub-status-row">
        <div class="models-sub-status-copy">
          <div class="models-engine-name-row">
            <strong>${esc(activeConn.name)}</strong>
            <span class="models-badge-group">
              ${activeConn.active ? '<span class="models-badge is-primary">' + th('web.model.default_chat') + '</span>' : ''}
              <span class="models-badge ${activeConn.configured ? 'is-ok' : 'is-warn'}">${isLocal ? tr('web.model.using_local_sign_in') : activeConn.configured ? tr('web.model.authorized') : tr('web.model.awaiting_authorization')}</span>
              ${visionBadge(activeConn, esc)}
            </span>
          </div>
          <small>${esc(activeConn.identity || (isLocal ? tr('web.model.using_the_local_cli_session', { value: label }) : tr('web.model.separate_web_authorization')))}${activeConn.model ? ` ${th('web.model.fallback_model', { value: activeConn.model })}` : ''}</small>
        </div>
        <div class="models-sub-status-actions">
          ${isLocal
          ? `<button type="button" class="secondary-button small-button" aria-label="${th('web.model.reimport_a11y', { name: label })}" data-action="models-import-${kind}" ${view.busy ? 'disabled' : ''}>${th('web.model.resync')}</button>`
          : `<button type="button" class="${activeConn.configured ? 'secondary-button' : 'primary-button'} small-button" data-action="models-login" data-id="${esc(activeConn.id)}" ${waiting || view.busy ? 'disabled' : ''}>${activeConn.configured ? tr('protect.auth.oauth.reauthorize') : tr('protect.auth.oauth.start')}</button>`}
          ${activeConn.configured ? `<button type="button" class="secondary-button small-button" data-action="models-test" data-id="${esc(activeConn.id)}" ${view.busy || view.testingId === activeConn.id ? 'disabled' : ''}>${view.testingId === activeConn.id ? tr('web.model.checking') : tr('web.model.test_connection')}</button>` : ''}
          <button type="button" class="secondary-button small-button" data-action="${activeConn.active ? 'models-deactivate' : 'models-activate'}" data-id="${esc(activeConn.id)}" ${view.busy ? 'disabled' : ''}>${activeConn.active ? tr('web.model.clear_default') : tr('web.model.set_as_default')}</button>
          ${list.length === 1 && !(localAvailable && !hasLocalConn) ? `<button type="button" class="text-button" data-action="models-quick-oauth" data-kind="${kind}" ${view.busy ? 'disabled' : ''}>${icon('plus', 12)} ${th('web.model.authorize_another_account')}</button>` : ''}
          ${!activeConn.active ? `<button type="button" class="text-button models-remove" data-action="models-remove" data-id="${esc(activeConn.id)}" ${view.busy ? 'disabled' : ''}>${th('protect.models.remove.trigger')}</button>` : ''}
        </div>
      </div>
      ${waiting ? `<div class="models-device-code"><span>${login.status === 'starting' ? tr('web.model.getting_authorization_code') : tr('protect.auth.oauth.enter_code')}</span>${login.userCode ? `<strong>${esc(login.userCode)}</strong>` : ''}<div class="models-device-code-actions">${login.verificationUri ? `<a class="primary-button small-button" href="${esc(login.verificationUri)}" target="_blank" rel="noopener noreferrer">${th('protect.auth.oauth.open_page')} ${icon('link', 14)}</a>` : ''}<button type="button" class="text-button" data-action="models-cancel-login" data-id="${esc(activeConn.id)}">${th('protect.auth.oauth.cancel')}</button></div></div>` : ''}
      ${login?.error ? `<p class="models-inline-error">${esc(login.error)}</p>` : ''}
      ${testBanner}
      <details class="models-advanced models-panel-advanced">
        <summary>${th('web.model.more_settings_name_fallback_reasoning_and')}</summary>
        <form id="model-connection-form" class="models-compact-form">
          <input type="hidden" name="kind" value="${esc(kind)}">
          <div class="models-form-grid">
            ${input(tr('web.model.connection_name'), 'name', (editor || activeConn).name)}
            ${input(tr('web.model.default_reasoning_effort'), 'thinkingLevel', (editor || activeConn).thinkingLevel, { placeholder: tr('web.model.default'), list: 'models-thinking-levels' })}
          </div>
          <div class="models-field-heading"><span>${th('web.model.default_fallback_model')}</span><button type="button" class="text-button" data-action="models-discover" data-id="${esc(activeConn.id)}">${th('web.model.fetch_models')}</button></div>
          <input class="models-model-input" name="model" list="models-choices" value="${esc((editor || activeConn).model)}" placeholder="${th('web.model.model_id')}">
          <datalist id="models-choices">${choices.map(item => `<option value="${esc(item.id)}">${esc(item.name || item.id)}</option>`).join('')}</datalist>
          <datalist id="models-thinking-levels">${thinkingHints.map(level => `<option value="${esc(level)}">${level === 'off' ? tr('web.model.thinking_off') : esc(level)}</option>`).join('')}</datalist>
          <div class="models-form-grid">
            ${input(tr('web.model.context_tokens'), 'contextWindow', (editor || activeConn).contextWindow, { type: 'number', placeholder: tr('web.model.default') })}
            ${input(tr('web.model.output_tokens'), 'maxTokens', (editor || activeConn).maxTokens, { type: 'number', placeholder: tr('web.model.default') })}
          </div>
          <div class="models-form-actions">
            <button class="primary-button small-button" type="submit" ${view.busy ? 'disabled' : ''}>${view.busy ? tr('web.model.saving') : tr('web.model.save_changes')}</button>
          </div>
        </form>
      </details>
    </div>`;
}

function visionBadge(conn, esc) {
  if (!conn?.vision || conn.vision.status !== 'unsupported') return '';
  return `<span class="models-badge is-warn" title="${esc(conn.vision.detail || tr('web.model.image_input_unavailable_in_test_quick'))}">${th('web.model.text_only_no_images')}</span>`;
}

function renderTestBanner(connId, esc) {
  if (!connId || view.testResult?.id !== connId) return '';
  const r = view.testResult;
  if (!r.ok) return `<p class="models-test-result is-error">${esc(r.message)}</p>`;
  const vStatus = r.vision?.status;
  if (vStatus === 'unsupported') {
    return `<p class="models-test-result is-warn">${esc(tr('web.model.test_text', { value: r.latencyMs, detail: r.model ? ` (${r.model})` : '' }))}</p>`;
  }
  if (vStatus === 'supported') {
    return `<p class="models-test-result is-ok">${esc(tr('web.model.test_images', { value: r.latencyMs, detail: r.model ? ` (${r.model})` : '' }))}</p>`;
  }
  return `<p class="models-test-result is-ok">${esc(tr('web.model.test_ok', { value: r.latencyMs, detail: r.model ? ` (${r.model})` : '' }))}</p>`;
}

function renderApiPanel(data, esc, icon) {
  const list = connectionsOfKind(data, 'api');
  const editor = view.editor?.kind === 'api' ? view.editor : (list[0] ? { ...list[0], apiKey: '' } : defaults('api'));
  const selected = editor?.id ? list.find(c => c.id === editor.id) : null;
  const choices = modelChoices(data, editor);
  const thinkingHints = editorThinkingChoices(choices, editor, selected);
  const testBanner = selected ? renderTestBanner(selected.id, esc) : '';

  const input = (title, name, value, options = {}) => `<label class="models-field"><span>${title}</span><input name="${name}" ${options.type ? `type="${options.type}"` : ''} value="${esc(value ?? '')}" ${options.required ? 'required' : ''} ${options.placeholder ? `placeholder="${esc(options.placeholder)}"` : ''} ${options.list ? `list="${options.list}"` : ''} ${options.type === 'password' ? 'autocomplete="new-password"' : ''} ${options.type === 'number' ? 'min="128" step="1"' : ''}></label>`;
  const select = (title, name, values, current) => `<label class="models-field"><span>${title}</span><select name="${name}">${values.map(([value, label]) => `<option value="${esc(value)}" ${current === value ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select></label>`;

  const connStrip = list.length ? `<div class="models-pill-strip">
      ${list.map(item => `<button type="button" class="models-conn-pill ${selected?.id === item.id ? 'is-active' : ''}" data-action="models-edit" data-id="${esc(item.id)}">${esc(item.name)}${item.active ? '<i class="models-selected-dot" aria-label="' + th('web.model.default') + '"></i>' : ''}${item.configured === false ? '<span class="models-pill-warn">' + th('web.model.missing_key') + '</span>' : item.vision?.status === 'unsupported' ? '<span class="models-pill-warn">' + th('web.model.text_only') + '</span>' : ''}</button>`).join('')}
      <button type="button" class="models-conn-pill is-add ${!selected ? 'is-active' : ''}" data-action="models-new" data-kind="api" ${view.busy ? 'disabled' : ''}>${icon('plus', 12)} ${th('web.model.add_api')}</button>
    </div>` : '';

  const selectedVisionNote = selected?.vision?.status === 'unsupported'
    ? `<div class="models-badge-group">${visionBadge(selected, esc)}<small class="models-empty-note" style="margin:0">${th('web.model.quick_reads_and_task_monitoring_only')}</small></div>`
    : '';

  const presetChips = `<div class="models-preset-bar">
      <span>${th('web.model.quick_setup')}</span>
      ${(data.presets || []).map(preset => `<button type="button" class="models-preset-chip ${editor.provider === preset.id && (!selected || editor.baseUrl === preset.baseUrl) ? 'is-active' : ''}" data-action="models-apply-preset" data-preset="${esc(preset.id)}">${esc(preset.id === 'openai-compatible' ? tr('web.model.custom') : preset.name)}</button>`).join('')}
    </div>`;

  return `<div class="models-chat-panel">
      ${connStrip}
      ${selectedVisionNote}
      <form id="model-connection-form" class="models-compact-form">
        <input type="hidden" name="kind" value="api">
        ${!selected ? presetChips : ''}
        <div class="models-form-grid">
          ${input(tr('web.model.name'), 'name', editor.name, { required: true, placeholder: tr('web.model.e_g_deepseek_my_proxy') })}
          ${select(tr('web.model.api_format'), 'api', [
          ['openai-completions', 'OpenAI Chat Completions'],
          ['openai-responses', 'OpenAI Responses'],
          ['anthropic-messages', 'Anthropic Messages'],
        ], editor.api || 'openai-completions')}
        </div>
        <div class="models-form-grid">
          ${input(tr('web.model.api_url'), 'baseUrl', editor.baseUrl, { required: true, type: 'url', placeholder: 'https://api.example.com/v1' })}
          ${input('API Key', 'apiKey', editor.apiKey, { type: 'password', placeholder: selected?.configured ? tr('web.model.saved_leave_blank_to_keep') : 'sk-...' })}
        </div>
        <details class="models-advanced models-panel-advanced">
          <summary>${th('web.model.more_settings_model_reasoning_keyless_access')}</summary>
          ${selected ? presetChips : ''}
          <div class="models-field-heading"><span>${th('web.model.default_model_id_leave_blank_to')}</span>${selected ? `<button type="button" class="text-button" data-action="models-discover" data-id="${esc(selected.id)}">${th('web.model.fetch_models')}</button>` : ''}</div>
          <input class="models-model-input" name="model" list="models-choices" value="${esc(editor.model)}" placeholder="${th('web.model.detect_or_enter_model_id')}">
          <datalist id="models-choices">${choices.map(item => `<option value="${esc(item.id)}">${esc(item.name || item.id)}</option>`).join('')}</datalist>
          <div class="models-form-grid">
            ${input(tr('web.model.default_reasoning_effort'), 'thinkingLevel', editor.thinkingLevel, { placeholder: tr('web.model.default'), list: 'models-thinking-levels' })}
            ${input(tr('web.model.provider_id'), 'provider', editor.provider, { placeholder: 'openai-compatible' })}
          </div>
          <datalist id="models-thinking-levels">${thinkingHints.map(level => `<option value="${esc(level)}">${level === 'off' ? tr('web.model.thinking_off') : esc(level)}</option>`).join('')}</datalist>
          <label class="models-checkbox"><input name="allowNoKey" type="checkbox" ${editor.allowNoKey ? 'checked' : ''}>${th('web.model.no_api_key_required_e_g')}</label>
          <div class="models-form-grid">
            ${input(tr('web.model.context_tokens'), 'contextWindow', editor.contextWindow, { type: 'number', placeholder: tr('web.model.default') })}
            ${input(tr('web.model.output_tokens'), 'maxTokens', editor.maxTokens, { type: 'number', placeholder: tr('web.model.default') })}
          </div>
          ${input(tr('web.model.balance_endpoint_path'), 'balancePath', editor.balancePath, { placeholder: '/account/balance' })}
          <div class="models-form-grid">
            ${input(tr('web.model.balance_field'), 'balanceField', editor.balanceField, { placeholder: 'data.balance' })}
            ${input(tr('web.model.currency'), 'balanceCurrency', editor.balanceCurrency || 'USD', { placeholder: 'USD' })}
          </div>
        </details>
        ${testBanner}
        <div class="models-form-actions">
          <button class="primary-button small-button" type="submit" ${view.busy ? 'disabled' : ''}>${view.busy ? tr('web.model.saving') : selected ? tr('web.model.save') : tr('web.model.save_api')}</button>
          ${selected?.configured ? `<button class="secondary-button small-button" type="button" data-action="models-test" data-id="${esc(selected.id)}" ${view.busy || view.testingId === selected.id ? 'disabled' : ''}>${view.testingId === selected.id ? tr('web.model.checking') : tr('web.model.test_connection')}</button>` : ''}
          ${selected ? `<button class="secondary-button small-button" type="button" data-action="${selected.active ? 'models-deactivate' : 'models-activate'}" data-id="${esc(selected.id)}" ${view.busy ? 'disabled' : ''}>${selected.active ? tr('web.model.clear_default') : tr('web.model.set_as_default')}</button>` : ''}
          ${selected && !selected.active ? `<button class="text-button models-remove" type="button" data-action="models-remove" data-id="${esc(selected.id)}" ${view.busy ? 'disabled' : ''}>${th('protect.models.remove.trigger')}</button>` : ''}
        </div>
      </form>
    </div>`;
}

function renderEmptySubscription(localAvailable, label, kind, icon) {
  return `<div class="models-chat-panel">
        <div class="models-sub-empty">
          <div class="models-sub-empty-copy">
            <strong>${localAvailable ? tr('web.model.local_subscription_detected', { value: label }) : tr('web.model.connect_subscription', { value: label })}</strong>
            <small>${localAvailable
          ? tr('web.model.use_your_local_session_for_chat', { value: label })
          : tr('web.model.no_local_sign_in_found_use', { value: label })}</small>
          </div>
          <div class="models-sub-empty-actions">
            ${localAvailable ? `<button type="button" class="primary-button small-button" data-action="models-import-${kind}" ${view.busy ? 'disabled' : ''}>${th('web.model.import_from_this_device')} ${label}</button>` : ''}
            <button type="button" class="${localAvailable ? 'secondary-button' : 'primary-button'} small-button" data-action="models-quick-oauth" data-kind="${kind}" ${view.busy ? 'disabled' : ''}>${localAvailable ? tr('web.model.authorize_another_account_online') : tr('web.model.authorize_subscription_online', { value: label })}</button>
            <button type="button" class="text-button" data-action="models-redetect-local" ${view.busy || view.refreshingLocal ? 'disabled' : ''}>${icon('refresh', 13)} ${view.refreshingLocal ? tr('web.model.checking') : tr('web.model.scan_again')}</button>
          </div>
        </div>
      </div>`;
}

export { renderApiPanel, renderChatPillarTiles, renderSubscriptionPanel };
