export const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

const PROVIDERS = [
  {
    id: 'codex',
    kind: 'codex',
    name: 'Codex 订阅',
    subtitle: 'ChatGPT 账号授权',
    provider: 'openai-codex',
    api: 'openai-codex-responses',
    baseUrl: 'https://chatgpt.com/backend-api',
    defaultModel: 'gpt-6.1-terra',
  },
  {
    id: 'grok',
    kind: 'grok',
    name: 'Grok 订阅',
    subtitle: 'Grok 账号授权',
    provider: 'xai',
    api: 'openai-responses',
    baseUrl: 'https://cli-chat-proxy.grok.com/v1',
    defaultModel: 'grok-4.7',
  },
  {
    id: 'opencode-go',
    kind: 'api',
    name: 'OpenCode Go',
    subtitle: 'OpenCode 订阅套餐',
    provider: 'opencode-go',
    api: 'openai-completions',
    baseUrl: 'https://opencode.ai/inference/go/v1',
    defaultModel: 'deepseek-v4.1-flash',
  },
  {
    id: 'deepseek',
    kind: 'api',
    name: 'DeepSeek',
    subtitle: '只需 API Key',
    provider: 'deepseek',
    api: 'openai-completions',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
  },
  {
    id: 'openai',
    kind: 'api',
    name: 'OpenAI',
    subtitle: '只需 API Key',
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
    subtitle: '多模型聚合 Key',
    provider: 'openrouter',
    api: 'openai-completions',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-5.4',
  },
  {
    id: 'openai-compatible',
    kind: 'api',
    name: '自定义 API',
    subtitle: 'Token Plan / 本机',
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
      if (!ob.catalog) throw Error('无法读取连接列表，请稍后重试。');
      const local = localResult.status === 'fulfilled' ? localResult.value : ob.catalog.localSubscriptions;
      ob.localSources = (local?.sources || []).filter((s) => s.available);
      ob.localLoaded = true;
      choose(ob.localSources[0]?.kind || ob.selectedProvider);
    } catch {
      if (!active(op)) return;
      stage.innerHTML =
        '<div class="ob-status is-error" role="alert">暂时无法读取本机连接。<button type="button" class="ob-secondary-btn" data-ob-action="redetect-local">重试</button></div>';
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
      return '<div class="ob-status is-info" role="status"><span class="ob-spinner"></span>正在读取本机可用的账号和模型…</div>';
    const existing = activeExisting
      ? `<div class="ob-preview-existing"><span>当前主模型 <strong>${esc(activeExisting.name)} · ${esc(activeExisting.model)}</strong></span>
  <button type="button" class="ob-secondary-btn" data-ob-action="back">继续使用</button></div>`
      : '';
    const available = (ob.catalog.connections || []).filter((c) => c.configured && c.id !== activeExisting?.id);
    const saved = available.length
      ? `<details class="ob-advanced"><summary>使用已保存的连接（${available.length}）</summary>
    <div class="ob-advanced-body">${available.map((c) => `<button type="button" class="ob-secondary-btn" data-ob-action="use-saved" data-id="${esc(c.id)}" ${ob.busy ? 'disabled' : ''}>检查并使用 ${esc(c.name)} · ${esc(c.model)}</button>`).join('')}</div></details>`
      : '';
    const providerGrid = `<div class="ob-provider-grid" role="tablist" aria-label="选择 AI 服务商">${PROVIDERS.map(
      (item) => {
        const detected = (item.id === 'codex' && hasLocalCodex) || (item.id === 'grok' && hasLocalGrok);
        return `
      <button type="button" role="tab" aria-selected="${item.id === ob.selectedProvider}" class="ob-provider-tile ${item.id === ob.selectedProvider ? 'is-selected' : ''} ${detected ? 'has-local' : ''}" data-ob-action="pick-provider" data-provider="${esc(item.id)}" ${ob.busy && !ob.oauthState ? 'disabled' : ''}>
        <span class="ob-provider-head">${renderProviderIcon(item)}<strong>${esc(item.name)}</strong></span>
        <small>${esc(detected ? '已登录 · 直接复用' : item.subtitle)}</small>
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
          <small>${ob.oauthState.status === 'starting' ? '正在获取授权信息…' : '打开登录页面，输入下方设备码完成授权。'}</small>
          ${ob.oauthState.userCode ? `<div class="ob-device-code">${esc(ob.oauthState.userCode)}</div>` : ''}
          <div class="ob-oauth-actions">
            ${loginUrl(ob.oauthState.verificationUri) ? `<a class="ob-primary-btn" href="${esc(loginUrl(ob.oauthState.verificationUri))}" target="_blank" rel="noopener noreferrer">打开登录页面</a>` : ''}
            <button type="button" class="ob-secondary-btn" data-ob-action="cancel-oauth">取消</button>
          </div>
        </div>`;
      } else if (!ob.localLoaded) {
        formBody = `<div class="ob-oauth-box">
          <small class="ob-detecting"><span class="ob-spinner"></span>正在检测本机 ${subLabel} 登录态…</small>
        </div>`;
      } else if (hasLocal) {
        formBody = `<div class="ob-oauth-box is-detected">
          <div class="ob-oauth-detected-head">
            <strong>检测到本机已有 ${subLabel} 订阅</strong>
            <small>将导入这台电脑上的登录并检查聊天与图片能力。</small>
          </div>
          <div class="ob-oauth-actions">
            <button type="button" class="ob-primary-btn" data-ob-action="import-local" data-kind="${esc(def.kind)}" ${ob.busy ? 'disabled' : ''}>
              ${ob.busy && ob.phase !== 'idle' ? '<span class="ob-spinner"></span>正在接入…' : '导入并检查'}
            </button>
            <button type="button" class="ob-secondary-btn" data-ob-action="start-sub-oauth" data-kind="${esc(def.kind)}" ${ob.busy ? 'disabled' : ''}>改用其他账号</button>
          </div>
        </div>`;
      } else {
        formBody = `<div class="ob-oauth-box">
          <small>未检测到本机 ${subLabel} 登录，你可以登录 ${subLabel} 订阅账号，或在上方改用 DeepSeek / OpenAI / Anthropic / 自定义 API Key。</small>
          <div class="ob-oauth-actions">
            <button type="button" class="ob-primary-btn" data-ob-action="start-sub-oauth" data-kind="${esc(def.kind)}" ${ob.busy ? 'disabled' : ''}>登录 ${subLabel} 订阅</button>
            <button type="button" class="ob-secondary-btn" data-ob-action="redetect-local" ${ob.busy || ob.localLoading ? 'disabled' : ''}>重新检测</button>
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
          <label class="ob-field"><span>API 地址</span><input name="baseUrl" type="url" required value="${esc(ob.draft.baseUrl)}" placeholder="https://api.example.com/v1" autocomplete="off" spellcheck="false"></label>
          <label class="ob-field"><span>接口协议</span><select name="api">
            <option value="openai-completions" ${ob.draft.api === 'openai-completions' ? 'selected' : ''}>OpenAI Chat Completions</option>
            <option value="openai-responses" ${ob.draft.api === 'openai-responses' ? 'selected' : ''}>OpenAI Responses</option>
            <option value="anthropic-messages" ${ob.draft.api === 'anthropic-messages' ? 'selected' : ''}>Anthropic Messages</option>
          </select></label>
        `
            : ''
        }
        <label class="ob-field">
          <span>API Key${isCustom ? '（本机服务无需密钥可勾选下方）' : ''}</span>
          <input name="apiKey" type="password" ${!canReuse && (!isCustom || !ob.draft.allowNoKey) ? 'required' : ''} placeholder="${canReuse ? '已保存，留空可复用密钥' : '粘贴你的 ' + esc(def.name) + ' API Key'}" autocomplete="new-password" spellcheck="false">
        </label>
        <label class="ob-field">
          <span>默认模型</span>
          <input name="model" list="${datalistId}" required value="${esc(ob.draft.model)}" placeholder="填写或选择模型 ID" autocomplete="off" spellcheck="false">
          <datalist id="${datalistId}">${choices.map((m) => `<option value="${esc(m.id)}">${esc(m.name || m.id)}</option>`).join('')}</datalist>
        </label>
        ${
          isCustom
            ? `<label class="ob-checkbox"><input type="checkbox" name="allowNoKey" ${ob.draft.allowNoKey ? 'checked' : ''}>此服务无需 API Key（例如本机 Ollama / LM Studio）</label>`
            : `
          <details class="ob-advanced">
            <summary>自定义代理地址或协议</summary>
            <div class="ob-advanced-body">
              <label class="ob-field"><span>API 地址</span><input name="baseUrl" type="url" value="${esc(ob.draft.baseUrl)}" placeholder="${esc(def.baseUrl)}"></label>
              <label class="ob-field"><span>接口协议</span><select name="api">
                <option value="openai-completions" ${ob.draft.api === 'openai-completions' ? 'selected' : ''}>OpenAI Chat Completions</option>
                <option value="openai-responses" ${ob.draft.api === 'openai-responses' ? 'selected' : ''}>OpenAI Responses</option>
                <option value="anthropic-messages" ${ob.draft.api === 'anthropic-messages' ? 'selected' : ''}>Anthropic Messages</option>
              </select></label>
            </div>
          </details>
        `
        }
        <div class="ob-actions">
          <span style="font-size:12px;color:var(--muted)">密钥仅保存在你这台电脑本地</span>
          <button type="submit" class="ob-primary-btn" ${ob.busy ? 'disabled' : ''}>
            ${ob.phase === 'testing' ? '<span class="ob-spinner"></span>正在检测…' : ob.phase === 'saving' ? '<span class="ob-spinner"></span>正在保存…' : '保存并检查'}
          </button>
        </div>
      </form>`;
    }

    const statusBar = ob.statusText
      ? `<div class="ob-status ${ob.phase === 'success' ? 'is-ok' : ob.phase === 'error' ? 'is-error' : 'is-info'}" role="status">
          ${ob.phase === 'testing' || ob.phase === 'saving' || ob.phase === 'oauth' ? '<span class="ob-spinner"></span>' : ''}
          <span>${esc(ob.statusText)}</span>
        </div>`
      : '';

    return `<div class="ob-model-scroll">
       <header class="ob-hero"><h1>${activeExisting ? '更换主模型' : '接入聊天主模型'}</h1>
       <p>${activeExisting ? '通过检查后才会更换当前连接，其他分工保持原设置。' : '选择已登录的订阅，或接入模型 API。'}</p></header>
       ${existing}${saved}${providerGrid}${formBody}${statusBar}
       ${savedId && !ob.busy && ob.phase === 'error' ? '<button class="ob-secondary-btn" type="button" data-ob-action="retry">用已保存的连接重新检查</button>' : ''}
       ${desktop ? '' : '<button class="ob-secondary-btn" type="button" data-ob-action="back">回到主群</button>'}
    </div>`;
  }

  async function verify(op, id) {
    if (!active(op)) return;
    savedId = id;
    busy('testing', '配置已保存，正在检查聊天连接和图片能力…');
    let test;
    try {
      test = await api(connectionPath(id) + '/test', 'POST', {});
    } catch {
      return failure(op, '连接检查未通过。请检查账号授权、API 地址、密钥和网络，再重新检查。');
    }
    if (!active(op)) return;
    if (test?.ok !== true || test.vision?.status !== 'supported') {
      return failure(
        op,
        test?.vision?.status === 'unsupported'
          ? '文字可以接通，但这个模型不能看图。主对话需要图片能力，请换一个模型。'
          : '暂时无法确认图片能力。配置已保留，可以重试或换模型。',
      );
    }
    busy('testing', '连接与图片检查通过，正在启用主模型…');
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
    failure(op, '连接已保存，暂时未能确认启用结果。可使用已保存的连接重试。');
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
          return failure(op, '订阅授权没有完成，请重新登录。');
        }
        ob.oauthState = status;
        busy('oauth', '等待授权。完成后会自动检查主模型，无需重复登录。');
        timer = setTimeout(() => void poll(), 2000);
      } catch {
        if (!active(op)) return;
        if (loginId) void api(url, 'DELETE', {}).catch(() => {});
        loginId = null;
        failure(op, '无法获取授权状态，请检查网络后重新登录。');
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
      kind === 'login' ? '正在申请订阅授权…' : kind === 'local' ? '正在导入本机登录…' : '正在保存模型配置…',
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
      failure(op, '未能保存连接。请核对服务商、模型与登录信息后重试。');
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
  void load();
  return () => {
    disposed = true;
    cancel();
    stage.removeEventListener('click', click);
    stage.removeEventListener('input', changed);
    stage.removeEventListener('submit', submit);
    stage.replaceChildren();
  };
}
