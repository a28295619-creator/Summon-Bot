import { refreshLanguageMarkup, onI18nChange, t as tr, translatedHtml as th } from '../app/i18n.js';
export const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

const PROVIDERS = [
  {
    id: 'codex',
    kind: 'codex',
    get name() { return tr('web.model.codex_subscription'); },
    get subtitle() { return tr('web.setup.authorize_chatgpt_account'); },
    provider: 'openai-codex',
    api: 'openai-codex-responses',
    baseUrl: 'https://chatgpt.com/backend-api',
    defaultModel: 'gpt-6.1-terra',
  },
  {
    id: 'grok',
    kind: 'grok',
    get name() { return tr('web.model.grok_subscription'); },
    get subtitle() { return tr('web.setup.authorize_grok_account'); },
    provider: 'xai',
    api: 'openai-responses',
    baseUrl: 'https://cli-chat-proxy.grok.com/v1',
    defaultModel: 'grok-4.7',
  },
  {
    id: 'opencode-go',
    kind: 'api',
    name: 'OpenCode Go',
    get subtitle() { return tr('web.setup.opencode_plan'); },
    provider: 'opencode-go',
    api: 'openai-completions',
    baseUrl: 'https://opencode.ai/inference/go/v1',
    defaultModel: 'deepseek-v4.1-flash',
  },
  {
    id: 'deepseek',
    kind: 'api',
    name: 'DeepSeek',
    get subtitle() { return tr('web.setup.api_key_only'); },
    provider: 'deepseek',
    api: 'openai-completions',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
  },
  {
    id: 'openai',
    kind: 'api',
    name: 'OpenAI',
    get subtitle() { return tr('web.setup.api_key_only'); },
    provider: 'openai',
    api: 'openai-responses',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-5.4',
  },
  {
    id: 'anthropic',
    kind: 'api',
    name: 'Anthropic',
    subtitle: 'Claude API Key',
    provider: 'anthropic',
    api: 'anthropic-messages',
    baseUrl: 'https://api.anthropic.com',
    defaultModel: 'claude-sonnet-4-5',
  },
  {
    id: 'openrouter',
    kind: 'api',
    name: 'OpenRouter',
    get subtitle() { return tr('web.setup.multi_model_key'); },
    provider: 'openrouter',
    api: 'openai-completions',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-5.4',
  },
  {
    id: 'openai-compatible',
    kind: 'api',
    get name() { return tr('web.vault.custom_api'); },
    get subtitle() { return tr('web.setup.token_plan_local'); },
    provider: 'openai-compatible',
    api: 'openai-completions',
    baseUrl: '',
    defaultModel: '',
  },
];

const endpoint = '/api/model-settings';
const connectionPath = (id) => endpoint + '/connections/' + encodeURIComponent(id);
const loginUrl = (uri) => {
  try {
    const parsed = new URL(uri);
    return parsed.protocol === 'https:' ? parsed.href : '';
  } catch {
    return '';
  }
};
export function currentModel(catalog) {
  return catalog?.connections?.find((item) => item.id === catalog.activeId && item.configured) || null;
}

// Only this host-side controller can save or activate a connection. A fresh instance
// is mounted for each visit to the real form. Lesson navigation disposes it.
export function mountConnection(stage, { api, catalog, onConnected, onBack, desktop }) {
  let serial = 0,
    timer = null,
    disposed = false,
    loginId = null,
    savedId = null,
    candidateId = null;
  const ob = {
    catalog,
    selectedProvider: 'codex',
    localSources: [],
    localLoaded: false,
    draft: {},
    phase: 'idle',
    statusText: '',
    busy: false,
    oauthState: null,
  };
  const active = (op) => !disposed && op === serial;
  const providerDef = (id) => PROVIDERS.find((p) => p.id === id);
  const modelsFor = (id) =>
    id === 'codex' ? ob.catalog?.codexModels || [] : ob.catalog?.presets?.find((p) => p.id === id)?.models || [];
  function cancel() {
    ++serial;
    clearTimeout(timer);
    if (loginId) {
      candidateId = null;
      void api(connectionPath(loginId) + '/login', 'DELETE', {}).catch(() => {});
    }
    loginId = null;
    ob.oauthState = null;
    ob.busy = false;
    ob.phase = 'idle';
    ob.statusText = '';
  }
  function choose(id) {
    cancel();
    savedId = null;
    candidateId = null;
    const def = providerDef(id);
    ob.selectedProvider = id;
    ob.draft = {
      baseUrl: def.baseUrl,
      api: def.api,
      model: modelsFor(id)[0]?.id || def.defaultModel || '',
      allowNoKey: false,
    };
    render();
  }
  async function load() {
    const op = ++serial;
    ob.localLoaded = false;
    render();
    try {
      const [catalogResult, localResult] = await Promise.allSettled([
        ob.catalog || api(endpoint),
        api(endpoint + '/local'),
      ]);
      if (!active(op)) return;
      if (catalogResult.status === 'fulfilled') ob.catalog = catalogResult.value;
      if (!ob.catalog) throw Error(tr('web.setup.cant_load_connections_try_later'));
      const local = localResult.status === 'fulfilled' ? localResult.value : ob.catalog.localSubscriptions;
      ob.localSources = (local?.sources || []).filter((s) => s.available);
      ob.localLoaded = true;
      choose(ob.localSources[0]?.kind || ob.selectedProvider);
    } catch {
      if (!active(op)) return;
      stage.innerHTML =
        '<div class="ob-status is-error" role="alert">' + th('web.setup.local_connections_unavailable') + '<button type="button" class="ob-secondary-btn" data-ob-action="redetect-local">' + th('web.updates.retry') + '</button></div>';
    }
  }
  function busy(phase, text) {
    ob.busy = true;
    ob.phase = phase;
    ob.statusText = text;
    render();
  }
  function failure(op, text) {
    if (!active(op)) return;
    ob.busy = false;
    ob.oauthState = null;
    ob.phase = 'error';
    ob.statusText = text;
    render();
  }
  function render() {
    if (disposed) return;
    stage.innerHTML = renderModelStage();
    const form = stage.querySelector('#ob-model-form');
    if (form) {
      form.elements.api.value = ob.draft.api;
      form.elements.apiKey.disabled = ob.draft.allowNoKey;
    }
    if (form && ob.busy) for (const control of form.elements) control.disabled = true;
    if (ob.phase === 'error') stage.querySelector('.ob-status')?.scrollIntoView({ block: 'nearest' });
  }
  function renderProviderIcon(item) {
    return window.SummonModelIcons?.svg
      ? window.SummonModelIcons.svg({ kind: item.kind, provider: item.provider, model: item.defaultModel }, 17)
      : '';
  }

  function renderModelStage() {
    const canReuse = candidateId && savedId === candidateId;
    const def = providerDef(ob.selectedProvider);
    const choices = modelsFor(ob.selectedProvider);
    const activeExisting = ob.catalog?.connections?.find((c) => c.id === ob.catalog.activeId && c.configured);
    const hasLocalCodex = ob.localSources.some((s) => s.kind === 'codex');
    const hasLocalGrok = ob.localSources.some((s) => s.kind === 'grok');

    if (!ob.localLoaded)
      return '<div class="ob-status is-info" role="status"><span class="ob-spinner"></span>' + th('web.setup.finding_local_accounts_and_models') + '</div>';
    const existing = activeExisting
      ? `<div class="ob-preview-existing"><span>${th('web.setup.current_main_model')} <strong>${esc(activeExisting.name)} · ${esc(activeExisting.model)}</strong></span>
  <button type="button" class="ob-secondary-btn" data-ob-action="back">${th('web.setup.keep_using')}</button></div>`
      : '';
    const available = (ob.catalog.connections || []).filter((c) => c.configured && c.id !== activeExisting?.id);
    const saved = available.length
      ? `<details class="ob-advanced"><summary>${th('web.setup.saved_connections', { value: available.length })}</summary>
    <div class="ob-advanced-body">${available.map((c) => `<button type="button" class="ob-secondary-btn" data-ob-action="use-saved" data-id="${esc(c.id)}" ${ob.busy ? 'disabled' : ''}>${th('web.setup.check_and_use')} ${esc(c.name)} · ${esc(c.model)}</button>`).join('')}</div></details>`
      : '';
    const providerGrid = `<div class="ob-provider-grid" role="tablist" aria-label="${th('web.setup.choose_an_ai_provider')}">${PROVIDERS.map(
      (item) => {
        const detected = (item.id === 'codex' && hasLocalCodex) || (item.id === 'grok' && hasLocalGrok);
        return `
      <button type="button" role="tab" aria-selected="${item.id === ob.selectedProvider}" class="ob-provider-tile ${item.id === ob.selectedProvider ? 'is-selected' : ''} ${detected ? 'has-local' : ''}" data-ob-action="pick-provider" data-provider="${esc(item.id)}" ${ob.busy && !ob.oauthState ? 'disabled' : ''}>
        <span class="ob-provider-head">${renderProviderIcon(item)}<strong>${esc(item.name)}</strong></span>
        <small>${esc(detected ? tr('web.setup.signed_in_reuse_session') : item.subtitle)}</small>
      </button>`;
      },
    ).join('')}</div>`;

    let formBody = '';
    if (def.kind === 'codex' || def.kind === 'grok') {
      const hasLocal = def.kind === 'codex' ? hasLocalCodex : hasLocalGrok;
      const subLabel = def.kind === 'codex' ? 'Codex' : 'Grok';
      const waiting = ob.oauthState && ['starting', 'waiting'].includes(ob.oauthState.status);
      if (waiting) {
        formBody = `<div class="ob-oauth-box">
          <small>${ob.oauthState.status === 'starting' ? tr('web.setup.getting_authorization_details') : tr('web.setup.open_the_sign_in_page_and')}</small>
          ${ob.oauthState.userCode ? `<div class="ob-device-code">${esc(ob.oauthState.userCode)}</div>` : ''}
          <div class="ob-oauth-actions">
            ${loginUrl(ob.oauthState.verificationUri) ? `<a class="ob-primary-btn" href="${esc(loginUrl(ob.oauthState.verificationUri))}" target="_blank" rel="noopener noreferrer">${th('web.setup.open_sign_in_page')}</a>` : ''}
            <button type="button" class="ob-secondary-btn" data-ob-action="cancel-oauth">${th('protect.preview.cancel')}</button>
          </div>
        </div>`;
      } else if (!ob.localLoaded) {
        formBody = `<div class="ob-oauth-box">
          <small class="ob-detecting"><span class="ob-spinner"></span>${th('web.setup.checking_local_sign_in', { value: subLabel })}</small>
        </div>`;
      } else if (hasLocal) {
        formBody = `<div class="ob-oauth-box is-detected">
          <div class="ob-oauth-detected-head">
            <strong>${th('web.setup.local_subscription_found', { value: subLabel })}</strong>
            <small>${th('web.setup.import_this_computers_sign_in_and')}</small>
          </div>
          <div class="ob-oauth-actions">
            <button type="button" class="ob-primary-btn" data-ob-action="import-local" data-kind="${esc(def.kind)}" ${ob.busy ? 'disabled' : ''}>
              ${ob.busy && ob.phase !== 'idle' ? '<span class="ob-spinner"></span>' + th('web.setup.connecting') + '' : tr('web.setup.import_and_check')}
            </button>
            <button type="button" class="ob-secondary-btn" data-ob-action="start-sub-oauth" data-kind="${esc(def.kind)}" ${ob.busy ? 'disabled' : ''}>${th('web.setup.use_another_account')}</button>
          </div>
        </div>`;
      } else {
        formBody = `<div class="ob-oauth-box">
          <small>${th('web.setup.no_local_sign_in_sign_in', { value: subLabel })}</small>
          <div class="ob-oauth-actions">
            <button type="button" class="ob-primary-btn" data-ob-action="start-sub-oauth" data-kind="${esc(def.kind)}" ${ob.busy ? 'disabled' : ''}>${th('web.setup.sign_in_subscription', { name: subLabel })}</button>
            <button type="button" class="ob-secondary-btn" data-ob-action="redetect-local" ${ob.busy || ob.localLoading ? 'disabled' : ''}>${th('web.model.scan_again')}</button>
          </div>
        </div>`;
      }
    } else {
      const isCustom = def.id === 'openai-compatible';
      const datalistId = 'ob-model-choices';
      formBody = `<form class="ob-form" id="ob-model-form">
        ${
          isCustom
            ? `
          <label class="ob-field"><span>${th('web.model.api_url')}</span><input name="baseUrl" type="url" required value="${esc(ob.draft.baseUrl)}" placeholder="https://api.example.com/v1" autocomplete="off" spellcheck="false"></label>
          <label class="ob-field"><span>${th('web.setup.api_protocol')}</span><select name="api">
            <option value="openai-completions" ${ob.draft.api === 'openai-completions' ? 'selected' : ''}>OpenAI Chat Completions</option>
            <option value="openai-responses" ${ob.draft.api === 'openai-responses' ? 'selected' : ''}>OpenAI Responses</option>
            <option value="anthropic-messages" ${ob.draft.api === 'anthropic-messages' ? 'selected' : ''}>Anthropic Messages</option>
          </select></label>
        `
            : ''
        }
        <label class="ob-field">
          <span>API Key${isCustom ? tr('web.setup.check_below_for_keyless_local_services') : ''}</span>
          <input name="apiKey" type="password" ${!canReuse && (!isCustom || !ob.draft.allowNoKey) ? 'required' : ''} placeholder="${canReuse ? tr('web.setup.saved_leave_blank_to_reuse') : th('web.setup.paste_your', { name: def.name })}" autocomplete="new-password" spellcheck="false">
        </label>
        <label class="ob-field">
          <span>${th('web.setup.default_model')}</span>
          <input name="model" list="${datalistId}" required value="${esc(ob.draft.model)}" placeholder="${th('web.setup.enter_or_choose_a_model_id')}" autocomplete="off" spellcheck="false">
          <datalist id="${datalistId}">${choices.map((m) => `<option value="${esc(m.id)}">${esc(m.name || m.id)}</option>`).join('')}</datalist>
        </label>
        ${
          isCustom
            ? `<label class="ob-checkbox"><input type="checkbox" name="allowNoKey" ${ob.draft.allowNoKey ? 'checked' : ''}>${th('web.setup.no_api_key_required_e_g')}</label>`
            : `
          <details class="ob-advanced">
            <summary>${th('web.setup.custom_proxy_url_or_protocol')}</summary>
            <div class="ob-advanced-body">
              <label class="ob-field"><span>${th('web.model.api_url')}</span><input name="baseUrl" type="url" value="${esc(ob.draft.baseUrl)}" placeholder="${esc(def.baseUrl)}"></label>
              <label class="ob-field"><span>${th('web.setup.api_protocol')}</span><select name="api">
                <option value="openai-completions" ${ob.draft.api === 'openai-completions' ? 'selected' : ''}>OpenAI Chat Completions</option>
                <option value="openai-responses" ${ob.draft.api === 'openai-responses' ? 'selected' : ''}>OpenAI Responses</option>
                <option value="anthropic-messages" ${ob.draft.api === 'anthropic-messages' ? 'selected' : ''}>Anthropic Messages</option>
              </select></label>
            </div>
          </details>
        `
        }
        <div class="ob-actions">
          <span style="font-size:12px;color:var(--muted)">${th('web.setup.your_key_stays_on_this_computer')}</span>
          <button type="submit" class="ob-primary-btn" ${ob.busy ? 'disabled' : ''}>
            ${ob.phase === 'testing' ? '<span class="ob-spinner"></span>' + th('web.setup.checking') + '' : ob.phase === 'saving' ? '<span class="ob-spinner"></span>' + th('web.setup.saving') + '' : tr('web.setup.save_and_check')}
          </button>
        </div>
      </form>`;
    }

    const statusBar = ob.statusText
      ? `<div class="ob-status ${ob.phase === 'success' ? 'is-ok' : ob.phase === 'error' ? 'is-error' : 'is-info'}" role="status">
          ${ob.phase === 'testing' || ob.phase === 'saving' || ob.phase === 'oauth' ? '<span class="ob-spinner"></span>' : ''}
          <span>${th(ob.statusText)}</span>
        </div>`
      : '';

    return `<div class="ob-model-scroll">
       <header class="ob-hero"><h1>${activeExisting ? tr('web.setup.change_main_model') : tr('web.setup.connect_main_chat_model')}</h1>
       <p>${activeExisting ? tr('web.setup.the_connection_changes_only_after_checks') : tr('web.setup.choose_a_signed_in_subscription_or')}</p></header>
       ${existing}${saved}${providerGrid}${formBody}${statusBar}
       ${savedId && !ob.busy && ob.phase === 'error' ? '<button class="ob-secondary-btn" type="button" data-ob-action="retry">' + th('web.setup.recheck_saved_connection') + '</button>' : ''}
       ${desktop ? '' : '<button class="ob-secondary-btn" type="button" data-ob-action="back">' + th('web.setup.back_to_main_group') + '</button>'}
    </div>`;
  }

  async function verify(op, id) {
    if (!active(op)) return;
    savedId = id;
    busy('testing', 'web.setup.saved_checking_chat_and_image_support');
    let test;
    try {
      test = await api(connectionPath(id) + '/test', 'POST', {});
    } catch {
      return failure(op, 'web.setup.connection_check_failed_check_authorization_api');
    }
    if (!active(op)) return;
    if (test?.ok !== true || test.vision?.status !== 'supported') {
      return failure(
        op,
        test?.vision?.status === 'unsupported'
          ? 'web.setup.text_works_but_main_chat_needs'
          : 'web.setup.image_support_unknown_settings_saved_retry',
      );
    }
    busy('testing', 'web.setup.chat_and_images_verified_enabling_main');
    let result;
    try {
      result = await api('/api/onboarding/start', 'POST', { connectionId: id, skipEngine: true, deferWelcome: Boolean(desktop) });
    } catch {
      /* Confirm the selected connection before offering a retry after a lost reply. */
    }
    if (!active(op)) return;
    try {
      const [next, init] = await Promise.all([api(endpoint), result || api('/api/onboarding')]);
      if (!active(op)) return;
      ob.catalog = next;
      if (currentModel(next)?.id === id && init?.hasActiveModel && init?.status === 'completed') {
        onConnected(next, init);
        return;
      }
    } catch {}
    failure(op, 'web.setup.connection_saved_activation_unconfirmed_retry_with');
  }

  async function authorize(op, id) {
    loginId = id;
    const url = connectionPath(id) + '/login';
    const poll = async (first = false) => {
      try {
        const status = await (first ? api(url, 'POST', {}) : api(url));
        if (!active(op)) {
          if (first && loginId !== id) void api(url, 'DELETE', {}).catch(() => {});
          return;
        }
        if (status.status === 'completed') {
          loginId = null;
          ob.oauthState = null;
          return verify(op, id);
        }
        if (!['starting', 'waiting'].includes(status.status)) {
          loginId = null;
          return failure(op, 'web.setup.authorization_incomplete_sign_in_again');
        }
        ob.oauthState = status;
        busy('oauth', 'web.setup.waiting_for_authorization_the_model_will');
        timer = setTimeout(() => void poll(), 2000);
      } catch {
        if (!active(op)) return;
        if (loginId) void api(url, 'DELETE', {}).catch(() => {});
        loginId = null;
        failure(op, 'web.setup.cant_check_authorization_check_network_and');
      }
    };
    await poll(true);
  }

  async function run(kind, input) {
    if (ob.busy || disposed) return;
    const op = ++serial;
    const def = providerDef(ob.selectedProvider);
    const defer = { activate: false, deferActivation: true };
    if (kind === 'existing') {
      candidateId = null;
      return verify(op, input);
    }
    if (kind === 'retry') return verify(op, savedId);
    busy(
      'saving',
      kind === 'login' ? 'web.setup.requesting_subscription_access' : kind === 'local' ? 'web.setup.importing_local_session' : 'web.setup.saving_model_settings',
    );
    try {
      if (kind === 'local') {
        const saved = await api(endpoint + '/local/import', 'POST', { kind: def.kind, ...defer });
        if (!active(op)) return;
        ob.catalog = saved;
        return verify(op, saved.importedId);
      }
      // Reuse an unactivated candidate on retry, including after an interrupted response.
      const id = (candidateId ??= def.kind + '-' + crypto.randomUUID());
      savedId = null;
      const saved = await api(endpoint + '/connections', 'POST', {
        id,
        kind: def.kind,
        name: def.id === 'openai-compatible' ? input.model : def.name,
        ...defer,
        ...input,
      });
      if (!active(op)) return;
      ob.catalog = saved;
      if (saved.savedId !== id) throw Error('Unexpected connection');
      if (kind === 'login') return authorize(op, id);
      return verify(op, id);
    } catch {
      failure(op, 'web.setup.cant_save_check_provider_model_and');
    }
  }

  function click(event) {
    const button = event.target.closest('[data-ob-action]');
    if (!button) return;
    const { obAction: action, provider, id } = button.dataset;
    if (action === 'back') return onBack(ob.catalog);
    if (action === 'cancel-oauth') {
      cancel();
      render();
      return;
    }
    if (action === 'pick-provider') return choose(provider);
    if (ob.busy) return;
    if (action === 'redetect-local') return void load();
    if (action === 'use-saved') return void run('existing', id);
    if (action === 'retry') return void run('retry');
    if (action === 'import-local') return void run('local');
    if (action === 'start-sub-oauth') return void run('login', { model: ob.draft.model });
  }
  function changed(event) {
    const field = event.target;
    if (!field.closest('#ob-model-form') || field.name === 'apiKey' || !field.name) return;
    ob.draft[field.name] = field.type === 'checkbox' ? field.checked : field.value;
    if (field.name === 'allowNoKey') {
      const key = field.form.elements.apiKey;
      key.required = !field.checked && !(candidateId && candidateId === savedId);
      if (field.checked) key.value = '';
      key.disabled = field.checked;
    }
  }
  function submit(event) {
    if (event.target.id !== 'ob-model-form') return;
    event.preventDefault();
    const fd = new FormData(event.target);
    const def = providerDef(ob.selectedProvider);
    const allowNoKey = fd.has('allowNoKey');
    const key = allowNoKey ? '' : String(fd.get('apiKey') || '').trim();
    const input = {
      provider: def.provider,
      api: fd.get('api') || def.api,
      baseUrl: String(fd.get('baseUrl') || def.baseUrl).trim(),
      model: String(fd.get('model') || '').trim(),
      allowNoKey,
      ...(key ? { apiKey: key } : {}),
    };
    event.target.elements.apiKey.value = '';
    void run('api', input);
  }
  stage.addEventListener('click', click);
  stage.addEventListener('input', changed);
  stage.addEventListener('submit', submit);
  const unlisten = onI18nChange(() => {
    if (disposed || !stage.childElementCount) return;
    const error = stage.querySelector(':scope > .ob-status.is-error');
    if (error) {
      error.firstChild.textContent = tr('web.setup.local_connections_unavailable');
      error.querySelector('button').textContent = tr('web.updates.retry');
    } else if (ob.catalog) refreshLanguageMarkup(stage, renderModelStage());
  });
  void load();
  return () => {
    unlisten();
    disposed = true;
    cancel();
    stage.removeEventListener('click', click);
    stage.removeEventListener('input', changed);
    stage.removeEventListener('submit', submit);
    stage.replaceChildren();
  };
}
