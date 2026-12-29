import { withLanguageContextChange, onI18nChange, refreshLanguageMarkup, t as tr, translatedHtml as th } from './app/i18n.js';
import {
  SVG, compactTargetHint, esc, isPromptQuestionSecret, renderPromptModeBody, supportsVaultSave,
} from './secret-input/fields.js';
import { renderStandaloneBody } from './secret-input/forms.js';
import { blankVaultDraft } from './secret-input/vault.js';

let deps = {
  api: null,
  toast: null,
  onAfterChange: null,
};

let state = null;

function configure(options = {}) {
  deps = { ...deps, ...options };
}

function wipeAndClose() {
  if (state?.revealedValues) state.revealedValues.clear();
  if (state?.revealedKeys) state.revealedKeys.clear();
  const root = document.getElementById('summon-secret-root');
  if (root) {
    for (const el of root.querySelectorAll('input, textarea')) {
      try { el.value = ''; } catch {}
    }
    root.remove();
  }
  state = null;
}

async function copyText(text, label = tr('web.vault.copied')) {
  try {
    await navigator.clipboard.writeText(String(text ?? ''));
    deps.toast?.(label);
  } catch {
    deps.toast?.(tr('web.vault.copy_failed_copy_manually'), true);
  }
}

async function hubPost(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw Object.assign(new Error(data.error || tr('web.hub.request_failed', { value: res.status })), { status: res.status, code: data.code });
  }
  return data;
}

function changeHubAccount(path, body) {
  return withLanguageContextChange(async () => {
    const result = await hubPost(path, body);
    await window.SummonHub?.applyAuthResult?.(result);
    return result;
  });
}

async function callApi(path, method = 'GET', body) {
  if (deps.api) return deps.api(path, method, body);
  const resolved = window.SummonHub?.apiPath ? window.SummonHub.apiPath(path) : path;
  const headers = { Accept: 'application/json', 'X-Summon-Protocol': '3' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(resolved, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || tr('web.hub.request_failed', { value: res.status })), { status: res.status });
  return data;
}

onI18nChange(() => { if (state) render(true); });
function render(languageOnly = false) {
  if (!state) return;
  let root = document.getElementById('summon-secret-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'summon-secret-root';
    root.className = 'secret-overlay';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    document.body.appendChild(root);
  }

  const isPrompt = state.mode === 'prompt';
  const isVaultTab = !isPrompt && (state.tab || 'vault') === 'vault';
  const isVaultList = isVaultTab && !state.vaultDraft;
  const title = isPrompt ? tr('protect.auth.secret.badge') : (isVaultTab ? tr('web.vault.credential_vault') : tr('protect.auth.secret.badge'));
  const targetHint = isPrompt ? compactTargetHint(state.prompt.secret_target) : '';
  const submitLabel = isPrompt
    ? ({ hub_login: tr('protect.auth.secret.open_login'), hub_register: tr('web.vault.register'),
          hub_password: tr('web.vault.change') }[state.prompt.secret_target?.kind] || tr('protect.auth.secret.submit'))
    : (state.tab === 'hub' ? (state.hubSub === 'password' ? tr('web.vault.change') : state.hubSub === 'register' ? tr('web.vault.register') : tr('protect.auth.secret.open_login')) : tr('web.model.save'));

  const tabsHtml = !isPrompt ? `
      <div class="secret-tabs" role="tablist">
        <button type="button" class="secret-tab ${isVaultTab ? 'active' : ''}" data-secret-tab="vault">${th('web.vault.vault')}${state.vaultItems?.length ? ` (${state.vaultItems.length})` : ''}</button>
        <button type="button" class="secret-tab ${state.tab === 'env' ? 'active' : ''}" data-secret-tab="env">${th('web.vault.environment_variables')}</button>
        <button type="button" class="secret-tab ${state.tab === 'hub' ? 'active' : ''}" data-secret-tab="hub">${th('web.vault.cloud_hub')}</button>
        <button type="button" class="secret-tab ${state.tab === 'model' ? 'active' : ''}" data-secret-tab="model">${th('web.vault.model_key')}</button>
        <button type="button" class="secret-tab ${state.tab === 'file_env' ? 'active' : ''}" data-secret-tab="file_env">${th('web.vault.env_file')}</button>
      </div>` : '';

  const footHtml = isVaultList
    ? `<div class="secret-foot">
           <span class="vault-foot-hint">${th('web.vault.click')} <code>{{vault:...}}</code> ${th('web.vault.to_copy_the_placeholder_ai_never')}</span>
           <button type="button" class="secondary-button secret-cancel-btn" data-secret-action="close">${th('common.close')}</button>
         </div>`
    : `<div class="secret-foot">
           <button type="button" class="secondary-button secret-cancel-btn" data-secret-action="${state.vaultDraft ? 'vault-cancel' : 'close'}">${th('protect.auth.secret.cancel')}</button>
           <button type="submit" form="secret-modal-form" class="secret-submit-btn">${esc(submitLabel)}</button>
         </div>`;

  const markup = `
      <div class="secret-window ${isVaultTab ? 'is-wide' : ''}">
        <div class="secret-head">
          <div class="secret-head-copy">
            <div class="secret-head-title-row">
              <span class="secret-shield-dot">${SVG.shield}</span>
              <h2 class="secret-title">${esc(title)}</h2>
              <span class="secret-zero-ai-pill">${isVaultTab ? esc(tr('web.vault.encrypted_on_this_computer')) : tr('protect.auth.secret.zero_ai_notice')}</span>
            </div>
            ${targetHint ? `<p class="secret-subtitle">${esc(targetHint)}</p>` : ''}
          </div>
          <button type="button" class="secret-close-btn" data-secret-action="close" aria-label="${th('common.close')}">${SVG.close}</button>
        </div>
        ${tabsHtml}
        <div class="secret-body">
          ${isPrompt ? renderPromptModeBody(state) : renderStandaloneBody(state)}
        </div>
        ${footHtml}
      </div>`;

  if (languageOnly) {
    refreshLanguageMarkup(root, markup);
    return;
  }
  root.innerHTML = markup;
  bindEvents(root);
  if (!isVaultList) {
    const firstEmpty = [...root.querySelectorAll('.secret-input')].find(el => !el.value) || root.querySelector('.secret-input');
    if (firstEmpty) setTimeout(() => firstEmpty.focus(), 20);
  }
}

function showError(root, message) {
  const el = root.querySelector('#secret-modal-error');
  if (!el) return;
  el.textContent = message || tr('web.vault.check_your_input');
  el.hidden = false;
}

function collectPromptSubmission(form) {
  const prompt = state.prompt;
  const target = prompt.secret_target || { kind: 'vault' };
  const questions = prompt.questions || [];
  const values = {};
  const answers = [];
  const visibleValues = [];
  const envEntries = [];
  const fieldMeta = [];

  for (const q of questions) {
    const input = form.elements.namedItem(q.id);
    const val = typeof input?.value === 'string' ? input.value : '';
    const trimmed = val.trim();
    const isSecret = isPromptQuestionSecret(q);
    if (q.required !== false && !trimmed) {
      throw new Error(tr('web.vault.enter', { value: q.label }));
    }
    if (!trimmed) continue;
    const semanticKey = q.field || q.env_name || q.id;
    values[semanticKey] = isSecret ? val : trimmed;
    if (q.env_name) envEntries.push({ name: q.env_name, value: val });
    fieldMeta.push({
      key: semanticKey,
      label: q.label,
      secret: isSecret,
      ...(q.env_name ? { env_name: q.env_name } : {}),
    });
    answers.push({
      question_id: q.id,
      label: q.label,
      selected_ids: [],
      selected_labels: [],
      ...(isSecret ? { redacted: true } : { custom_text: trimmed }),
    });
    if (!isSecret) visibleValues.push(trimmed);
  }

  if (target.kind === 'hub_login' && (!values.username || !values.password)) {
    throw new Error(tr('web.vault.enter_username_and_password'));
  }
  if (target.kind === 'hub_register' && (!(values.invite_code || values.inviteCode) || !values.username || !values.password)) {
    throw new Error(tr('web.vault.enter_invite_code_username_and_password'));
  }
  if (target.kind === 'hub_password' && (!(values.current_password || values.currentPassword) || !(values.new_password || values.newPassword))) {
    throw new Error(tr('web.vault.enter_current_and_new_passwords'));
  }

  const saveCheckbox = form.elements.namedItem('__save_to_vault');
  const vaultNameInput = form.elements.namedItem('__vault_name');
  const saveToVault = target.kind === 'vault' || target.kind === 'env'
    ? true
    : (supportsVaultSave(target) ? (saveCheckbox ? Boolean(saveCheckbox.checked) : true) : false);
  const vaultName = typeof vaultNameInput?.value === 'string' ? vaultNameInput.value.trim() : '';

  return { prompt, target, values, answers, visibleValues, envEntries, fieldMeta, saveToVault, vaultName };
}

async function executePromptSubmission({ prompt, target, values, answers, visibleValues, envEntries, fieldMeta, saveToVault, vaultName }, callbacks) {
  callbacks.onStart?.();
  try {
    let delivery;
    let placeholders = [];
    if (target.kind === 'hub_login') {
      const hubUrl = values.hub_url || target.hub_url || window.SummonHub?.state?.hubUrl || undefined;
      const res = await changeHubAccount('/hub/auth/login', {
        username: values.username,
        password: values.password,
        ...(hubUrl ? { hubUrl } : {}),
      });
      delivery = { target_kind: 'hub_login', detail: tr('web.vault.signed_in_as', { value: res?.user?.username || values.username }) };
    } else if (target.kind === 'hub_register') {
      const hubUrl = values.hub_url || target.hub_url || window.SummonHub?.state?.hubUrl || undefined;
      const res = await changeHubAccount('/hub/auth/register', {
        inviteCode: values.invite_code || values.inviteCode,
        username: values.username,
        password: values.password,
        ...(values.display_name || values.displayName ? { displayName: values.display_name || values.displayName } : {}),
        ...(hubUrl ? { hubUrl } : {}),
      });
      delivery = { target_kind: 'hub_register', detail: tr('web.vault.registered', { value: res?.user?.username || values.username }) };
    } else if (target.kind === 'hub_password') {
      await hubPost('/hub/auth/password', {
        currentPassword: values.current_password || values.currentPassword,
        newPassword: values.new_password || values.newPassword,
      });
      delivery = { target_kind: 'hub_password', detail: tr('web.vault.password_changed') };
    } else {
      const res = await callApi('/api/secrets/deliver', 'POST', {
        target,
        fields: values,
        field_meta: fieldMeta,
        save_to_vault: saveToVault,
        ...(vaultName ? { vault_name: vaultName } : {}),
        ...(envEntries.length ? { entries: envEntries } : {}),
      });
      placeholders = res.vault_item?.placeholders ?? [];
      delivery = {
        target_kind: res.target_kind || target.kind,
        ...(res.target_label ? { target_label: res.target_label } : {}),
        configured_keys: Array.isArray(res.configured_keys) ? res.configured_keys : [],
        detail: res.detail || tr('protect.auth.secret.done'),
      };
    }

    const label = prompt.title || compactTargetHint(target) || tr('protect.auth.secret.badge');
    const placeholderHint = placeholders.length
      ? ` ${tr('web.vault.vault_placeholders', { value: placeholders.join('、') })}`
      : '';
    const extra = visibleValues.length
      ? `（${visibleValues.join(' · ')}）`
      : (delivery.configured_keys?.length ? `（${delivery.configured_keys.join('、')}）` : '');
    const summaryText = tr('web.vault.submitted', { value: label, detail: extra, total: placeholderHint });

    deps.onAfterChange?.(delivery);
    await callbacks.onSubmitted?.({ answers, secret_delivery: delivery, summaryText });
  } catch (error) {
    callbacks.onError?.(error);
    deps.toast?.(error.message || tr('web.vault.submission_failed_retry'), true);
  } finally {
    for (const k of Object.keys(values)) values[k] = '';
    for (const item of envEntries) item.value = '';
  }
}

function snapshotVaultDraftFromDom(root) {
  if (!state?.vaultDraft) return null;
  const prevFields = state.vaultDraft.fields || [];
  const fields = [...root.querySelectorAll('.vault-editor-field')].map((el, i) => {
    const idx = Number(el.dataset.vfIndex ?? i);
    const prev = prevFields[idx] || {};
    return {
      label: el.querySelector('[data-vf-label]')?.value?.trim() || '',
      key: el.querySelector('[data-vf-key]')?.value?.trim() || '',
      originalKey: prev.originalKey || '',
      hasExisting: Boolean(prev.hasExisting),
      value: el.querySelector('[data-vf-value]')?.value ?? '',
      secret: Boolean(el.querySelector('[data-vf-secret]')?.checked),
      env_name: el.querySelector('[data-vf-env]')?.value?.trim() || '',
    };
  });
  return {
    ...state.vaultDraft,
    name: root.querySelector('#vault-name')?.value?.trim() || '',
    category: root.querySelector('#vault-category')?.value || state.vaultDraft.category || 'general',
    id: root.querySelector('#vault-id')?.value?.trim() || state.vaultDraft.id || '',
    note: root.querySelector('#vault-note')?.value?.trim() || '',
    allowed_hosts: root.querySelector('#vault-allowed-hosts')?.value?.trim() || '',
    fields,
  };
}

function collectStandaloneSubmission(root, form) {
  const tab = state.tab || 'vault';
  if (tab === 'vault' && state.vaultDraft) {
    const snap = snapshotVaultDraftFromDom(root);
    if (!snap.name) throw new Error(tr('web.vault.enter_entry_name'));
    const rawFields = (snap.fields || []).filter(f => f.label || f.key || f.value || f.hasExisting);
    if (!rawFields.length) throw new Error(tr('web.vault.enter_at_least_one_field'));
    const fields = rawFields.map(f => {
      if (!f.label && !f.key) throw new Error(tr('web.vault.enter_field_name'));
      const keepExisting = Boolean(f.hasExisting && !f.value);
      if (!f.value && !keepExisting) throw new Error(tr('web.vault.enter_a_value_for', { value: f.label || f.key }));
      return {
        key: f.key,
        ...(f.originalKey ? { original_key: f.originalKey } : {}),
        label: f.label,
        ...(keepExisting ? { keep_existing: true } : { value: f.value }),
        secret: f.secret,
        env_name: f.env_name,
      };
    });
    const allowedHosts = String(snap.allowed_hosts || '').split(/[,，;\s]+/).map(s => s.trim()).filter(Boolean);
    const baseUrl = String(snap.base_url || '').trim();
    const http_policy = (allowedHosts.length || baseUrl)
      ? { ...(allowedHosts.length ? { allowed_hosts: allowedHosts } : {}), ...(baseUrl ? { base_url: baseUrl } : {}) }
      : null;
    return { tab: 'vault', payload: { id: snap.id || undefined, name: snap.name, category: snap.category, note: snap.note, http_policy, fields } };
  }
  if (tab === 'env') {
    const entries = [];
    for (const row of root.querySelectorAll('.secret-kv-row')) {
      const name = row.querySelector('[data-kv-name]')?.value?.trim() || '';
      const value = row.querySelector('[data-kv-value]')?.value ?? '';
      if (!name && !value) continue;
      if (!name || !value) throw new Error(tr('web.vault.enter_variable_name_and_value'));
      entries.push({ name, value });
    }
    if (!entries.length) throw new Error(tr('web.vault.enter_at_least_one_item'));
    return { tab, entries };
  }
  const data = Object.fromEntries(new FormData(form).entries());
  if (tab === 'hub') {
    const hubState = window.SummonHub?.state || {};
    const sub = state.hubSub || (hubState.authenticated ? 'password' : 'login');
    return { tab, sub, data };
  }
  if (tab === 'model') {
    return { tab, sel: String(data.modelTarget || state.modelTarget || ''), data };
  }
  const workspace = String(data.workspace || state.workspaceId || '').trim();
  const path = String(data.path || '.env').trim();
  const name = String(data.env_name || '').trim();
  const value = String(data.env_value || '');
  if (!workspace) throw new Error(tr('web.vault.select_workspace'));
  if (!name || !value) throw new Error(tr('web.vault.enter_variable_name_and_value'));
  return { tab, workspace, path, name, value };
}

async function refreshStandaloneVault() {
  const [vaultRes, envRes] = await Promise.allSettled([
    callApi('/api/vault'),
    callApi('/api/secrets/env'),
  ]);
  if (!state || state.mode !== 'standalone') return;
  if (vaultRes.status === 'fulfilled') {
    state.vaultItems = vaultRes.value?.items || [];
    state.vaultProtection = vaultRes.value?.protection || null;
    state.revealedKeys?.clear?.();
    state.revealedValues?.clear?.();
  }
  if (envRes.status === 'fulfilled') state.envKeys = envRes.value?.keys || [];
  render();
}

async function executeStandaloneSubmission(collected) {
  try {
    let delivery;
    if (collected.tab === 'vault') {
      const res = await callApi('/api/vault', 'POST', collected.payload);
      deps.toast?.(tr('web.vault.saved_to_vault_as', { value: res.item?.name || collected.payload.name }));
      deps.onAfterChange?.({ target_kind: 'vault', item: res.item });
      if (state && state.mode === 'standalone') {
        state.vaultDraft = null;
        await refreshStandaloneVault();
      }
      return;
    }
    if (collected.tab === 'env') {
      delivery = await callApi('/api/secrets/deliver', 'POST', { target: { kind: 'env' }, entries: collected.entries });
    } else if (collected.tab === 'hub') {
      const { sub, data } = collected;
      if (sub === 'password') {
        await hubPost('/hub/auth/password', { currentPassword: data.currentPassword, newPassword: data.newPassword });
        delivery = { target_kind: 'hub_password', detail: tr('web.vault.password_changed') };
      } else if (sub === 'register') {
        const res = await changeHubAccount('/hub/auth/register', {
          inviteCode: String(data.inviteCode || '').trim(),
          username: String(data.username || '').trim(),
          password: String(data.password || ''),
          ...(String(data.hubUrl || '').trim() ? { hubUrl: String(data.hubUrl).trim() } : {}),
        });
        delivery = { target_kind: 'hub_register', detail: tr('web.vault.signed_in_as', { value: res?.user?.username || data.username }) };
      } else {
        const res = await changeHubAccount('/hub/auth/login', {
          username: String(data.username || '').trim(),
          password: String(data.password || ''),
          ...(String(data.hubUrl || '').trim() ? { hubUrl: String(data.hubUrl).trim() } : {}),
        });
        delivery = { target_kind: 'hub_login', detail: tr('web.vault.signed_in_as', { value: res?.user?.username || data.username }) };
      }
    } else if (collected.tab === 'model') {
      const { sel, data } = collected;
      const target = { kind: 'model_api_key' };
      const fields = { api_key: String(data.api_key || '') };
      if (sel.startsWith('conn:')) target.connection_id = sel.slice(5);
      else if (sel.startsWith('preset:')) {
        target.provider = sel.slice(7);
        fields.name = String(data.name || '').trim();
        fields.base_url = String(data.base_url || '').trim();
        fields.model = String(data.model || '').trim();
      }
      delivery = await callApi('/api/secrets/deliver', 'POST', { target, fields });
    } else {
      delivery = await callApi('/api/secrets/deliver', 'POST', {
        target: { kind: 'file_env', workspace: collected.workspace, path: collected.path },
        entries: [{ name: collected.name, value: collected.value }],
      });
    }
    deps.toast?.(delivery?.detail || tr('web.model.saved'));
    deps.onAfterChange?.(delivery);
  } catch (error) {
    deps.toast?.(error.message || tr('web.vault.submission_failed_retry'), true);
  }
}

function findVaultFieldByKey(revealKey) {
  const dot = revealKey.indexOf('.');
  if (dot <= 0) return null;
  const itemId = revealKey.slice(0, dot);
  const fieldKey = revealKey.slice(dot + 1);
  const item = (state?.vaultItems || []).find(i => i.id === itemId);
  return item?.fields?.find(f => f.key === fieldKey) || null;
}

function bindEvents(root) {
  root.onclick = event => handleSecretClick(event, root);

  const searchInput = root.querySelector('#vault-search-input');
  if (searchInput && state) {
    searchInput.oninput = () => {
      state.vaultQuery = searchInput.value;
      const pos = searchInput.selectionStart;
      render();
      const next = document.querySelector('#vault-search-input');
      if (next) {
        next.focus();
        if (pos != null) next.setSelectionRange(pos, pos);
      }
    };
  }

  const saveVaultCheck = root.querySelector('input[name="__save_to_vault"]');
  if (saveVaultCheck && state) {
    saveVaultCheck.onchange = () => {
      state.saveToVault = saveVaultCheck.checked;
      const nameRow = root.querySelector('.vault-save-name-row');
      if (nameRow) nameRow.hidden = !saveVaultCheck.checked;
    };
  }

  const modelSelect = root.querySelector('#secret-model-target');
  if (modelSelect && state) {
    modelSelect.onchange = () => { state.modelTarget = modelSelect.value; render(); };
  }
  const wsSelect = root.querySelector('#secret-ws-select');
  if (wsSelect && state) {
    wsSelect.onchange = () => { state.workspaceId = wsSelect.value; };
  }

  const form = root.querySelector('#secret-modal-form');
  if (form) {
    form.onsubmit = event => {
      event.preventDefault();
      if (!state) return;
      const errEl = root.querySelector('#secret-modal-error');
      if (errEl) errEl.hidden = true;
      try {
        if (state.mode === 'prompt') {
          const collected = collectPromptSubmission(form);
          const callbacks = {
            onStart: state.onStart,
            onSubmitted: state.onSubmitted,
            onError: state.onError,
          };
          wipeAndClose();
          void executePromptSubmission(collected, callbacks);
        } else {
          const collected = collectStandaloneSubmission(root, form);
          if (collected.tab !== 'vault') wipeAndClose();
          void executeStandaloneSubmission(collected);
        }
      } catch (error) {
        showError(root, error.message);
      }
    };
  }
}

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && state) {
    event.preventDefault();
    if (state.vaultDraft) {
      state.vaultDraft = null;
      render();
    } else {
      wipeAndClose();
    }
  }
});

function openForPrompt(message, { onStart, onSubmitted, onError } = {}) {
  if (!message?.prompt || message.prompt.kind !== 'secret') return;
  wipeAndClose();
  state = {
    mode: 'prompt',
    messageId: message.id,
    prompt: message.prompt,
    saveToVault: true,
    onStart,
    onSubmitted,
    onError,
  };
  render();
}

async function openStandalone({ tab = 'vault', hubSub = null, envNames = null } = {}) {
  wipeAndClose();
  const prefilledRows = Array.isArray(envNames) && envNames.length
    ? envNames.filter(n => typeof n === 'string' && n.trim()).map(n => ({ name: n.trim() }))
    : [];
  state = {
    mode: 'standalone',
    tab: prefilledRows.length && tab === 'vault' ? 'env' : tab,
    hubSub,
    kvRows: prefilledRows.length ? prefilledRows : [{ name: '' }],
    vaultItems: [],
    vaultProtection: null,
    vaultQuery: '',
    vaultDraft: null,
    revealedKeys: new Set(),
    revealedValues: new Map(),
    envKeys: [],
    modelConnections: [],
    workspaces: [],
  };
  render();
  const [vaultRes, envRes, modelRes, wsRes] = await Promise.allSettled([
    callApi('/api/vault'),
    callApi('/api/secrets/env'),
    callApi('/api/model-settings'),
    callApi('/api/workspaces'),
  ]);
  if (!state || state.mode !== 'standalone') return;
  if (vaultRes.status === 'fulfilled') {
    state.vaultItems = vaultRes.value?.items || [];
    state.vaultProtection = vaultRes.value?.protection || null;
  }
  if (envRes.status === 'fulfilled') state.envKeys = envRes.value?.keys || [];
  if (modelRes.status === 'fulfilled') state.modelConnections = modelRes.value?.connections || [];
  if (wsRes.status === 'fulfilled') state.workspaces = wsRes.value?.items || [];
  render();
}

function isOpen() {
  return Boolean(state);
}

window.SummonSecretInput = Object.freeze({
  configure,
  openForPrompt,
  openStandalone,
  close: wipeAndClose,
  isOpen,
  compactTargetHint,
});

async function toggleVaultValue(revealBtn, root) {
  const key = revealBtn.dataset.vaultReveal;
  if (!state.revealedKeys) state.revealedKeys = new Set();
  if (!state.revealedValues) state.revealedValues = new Map();
  if (state.revealedKeys.has(key)) {
    state.revealedKeys.delete(key);
    state.revealedValues.delete(key);
    render();
  } else {
    const dot = key.indexOf('.');
    if (dot > 0) {
      try {
        const res = await callApi(`/api/vault/${encodeURIComponent(key.slice(0, dot))}/reveal`, 'POST', { key: key.slice(dot + 1) });
        if (!state) return;
        state.revealedValues.set(key, String(res.value ?? ''));
        state.revealedKeys.add(key);
        render();
      } catch (err) {
        showError(root, err.message || tr('web.vault.cant_reveal_value'));
      }
    }
  }
  return;
}

async function copyVaultValue(copyValBtn, root) {
  const revealKey = copyValBtn.dataset.vaultCopyVal;
  const field = findVaultFieldByKey(revealKey);
  if (field) {
    let value = field.value;
    if (field.secret !== false && (value === null || value === undefined)) {
      if (state.revealedValues?.has(revealKey)) {
        value = state.revealedValues.get(revealKey);
      } else {
        const dot = revealKey.indexOf('.');
        if (dot > 0) {
          try {
            const res = await callApi(`/api/vault/${encodeURIComponent(revealKey.slice(0, dot))}/reveal`, 'POST', { key: revealKey.slice(dot + 1) });
            value = String(res.value ?? '');
          } catch (err) {
            showError(root, err.message || tr('web.vault.cant_reveal_value'));
            return;
          }
        }
      }
    }
    await copyText(value ?? '', tr('web.vault.copied_detail', { value: field.label || field.key }));
  }
  return;
}

function openVaultEditor(editVaultBtn) {
  const item = (state.vaultItems || []).find(i => i.id === editVaultBtn.dataset.vaultEdit);
  if (item) {
    state.vaultDraft = {
      isNew: false,
      id: item.id,
      name: item.name,
      category: item.category || 'general',
      note: item.note || '',
      allowed_hosts: (item.http_policy?.allowed_hosts || []).join(', '),
      base_url: item.http_policy?.base_url || '',
      fields: (item.fields || []).map(f => ({
        key: f.key,
        originalKey: f.key,
        label: f.label || f.key,
        value: f.secret !== false ? '' : (f.value || ''),
        hasExisting: f.has_value !== false,
        secret: f.secret !== false,
        env_name: f.env_name || '',
      })),
    };
    render();
  }
  return;
}

async function deleteVaultItem(delVaultBtn, root) {
  const id = delVaultBtn.dataset.vaultDelete;
  const item = (state.vaultItems || []).find(i => i.id === id);
  if (!confirm(tr('protect.vault.delete.body', { name: item?.name || id }))) return;
  try {
    await callApi(`/api/vault/${encodeURIComponent(id)}`, 'DELETE');
    deps.toast?.(tr('web.vault.deleted', { value: item?.name || id }));
    await refreshStandaloneVault();
  } catch (err) {
    showError(root, err.message);
  }
  return;
}

async function handleFormClick(event, root) {
  const vaultActBtn = event.target.closest('[data-vault-action]');
  if (vaultActBtn && state) {
    const act = vaultActBtn.dataset.vaultAction;
    if (act === 'new') {
      state.vaultDraft = blankVaultDraft();
      render();
    } else if (act === 'cancel-edit') {
      state.vaultDraft = null;
      render();
    } else if (act === 'add-field' && state.vaultDraft) {
      const snap = snapshotVaultDraftFromDom(root);
      snap.fields.push({ key: '', label: '', value: '', secret: true, env_name: '' });
      state.vaultDraft = snap;
      render();
    }
    return;
  }
  const removeVf = event.target.closest('[data-vf-remove]');
  if (removeVf && state?.vaultDraft) {
    const idx = Number(removeVf.dataset.vfRemove);
    const snap = snapshotVaultDraftFromDom(root);
    snap.fields = snap.fields.filter((_, i) => i !== idx);
    if (!snap.fields.length) snap.fields = [{ key: '', label: '', value: '', secret: true, env_name: '' }];
    state.vaultDraft = snap;
    render();
    return;
  }
  const actionBtn = event.target.closest('[data-secret-action]');
  if (actionBtn) {
    const action = actionBtn.dataset.secretAction;
    if (action === 'close') wipeAndClose();
    if (action === 'vault-cancel' && state) {
      state.vaultDraft = null;
      render();
    }
    if (action === 'add-kv' && state) {
      const currentNames = [...root.querySelectorAll('[data-kv-name]')].map(el => ({ name: el.value }));
      state.kvRows = [...currentNames, { name: '' }];
      render();
    }
    return;
  }
  const removeKv = event.target.closest('[data-kv-remove]');
  if (removeKv && state) {
    const idx = Number(removeKv.dataset.kvRemove);
    const currentNames = [...root.querySelectorAll('[data-kv-name]')].map(el => ({ name: el.value }));
    state.kvRows = currentNames.filter((_, i) => i !== idx);
    if (!state.kvRows.length) state.kvRows = [{ name: '' }];
    render();
    return;
  }
  const tabBtn = event.target.closest('[data-secret-tab]');
  if (tabBtn && state) {
    state.tab = tabBtn.dataset.secretTab;
    state.vaultDraft = null;
    render();
    return;
  }
  const hubSubBtn = event.target.closest('[data-secret-hub-sub]');
  if (hubSubBtn && state) {
    state.hubSub = hubSubBtn.dataset.secretHubSub;
    render();
    return;
  }
  const delEnvBtn = event.target.closest('[data-secret-delete-env]');
  if (delEnvBtn && state) {
    const name = delEnvBtn.dataset.secretDeleteEnv;
    if (!confirm(tr('web.vault.delete_variable', { value: name }))) return;
    try {
      await callApi(`/api/secrets/env/${encodeURIComponent(name)}`, 'DELETE');
      deps.toast?.(tr('web.vault.deleted_variable', { value: name }));
      await refreshStandaloneVault();
    } catch (err) {
      showError(root, err.message);
    }
  }
}

async function handleSecretClick(event, root) {
  if (event.target === root) {
    wipeAndClose();
    return;
  }
  const toggleBtn = event.target.closest('[data-secret-toggle]');
  if (toggleBtn) {
    const input = root.querySelector(`#${CSS.escape(toggleBtn.dataset.secretToggle)}`);
    if (input) {
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      toggleBtn.innerHTML = showing ? SVG.eye : SVG.eyeOff;
      toggleBtn.setAttribute('aria-pressed', String(!showing));
    }
    return;
  }
  const revealBtn = event.target.closest('[data-vault-reveal]');
  if (revealBtn && state) {
    return toggleVaultValue(revealBtn, root);
  }
  const copyValBtn = event.target.closest('[data-vault-copy-val]');
  if (copyValBtn && state) {
    return copyVaultValue(copyValBtn, root);
  }
  const copyPhBtn = event.target.closest('[data-vault-copy-ph]');
  if (copyPhBtn) {
    await copyText(copyPhBtn.dataset.vaultCopyPh, tr('web.vault.ai_placeholder_copied'));
    return;
  }
  const editVaultBtn = event.target.closest('[data-vault-edit]');
  if (editVaultBtn && state) {
    return openVaultEditor(editVaultBtn);
  }
  const delVaultBtn = event.target.closest('[data-vault-delete]');
  if (delVaultBtn && state) {
    return deleteVaultItem(delVaultBtn, root);
  }
  return handleFormClick(event, root);
}
