import { t as tr, translatedHtml as th } from '../app/i18n.js';
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const SVG = {
  shield: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/></svg>',
  lock: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 1 1 8 0v4"/></svg>',
  eye: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.9 4.2A10.9 10.9 0 0 1 12 4c6.4 0 10 8 10 8a18.5 18.5 0 0 1-2.2 3.2M6.6 6.6A18.3 18.3 0 0 0 2 12s3.6 8 10 8a10.6 10.6 0 0 0 5.4-1.6"/><path d="m2 2 20 20"/></svg>',
  copy: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  close: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>',
};

const VAULT_CATEGORIES = [
  { id: 'server', get label() { return tr('web.vault.server_ssh'); } },
  { id: 'account', get label() { return tr('web.vault.login_credentials'); } },
  { id: 'token', label: 'Token / API Key' },
  { id: 'url', get label() { return tr('web.vault.url'); } },
  { id: 'env', get label() { return tr('web.vault.environment_variables'); } },
  { id: 'general', get label() { return tr('web.vault.other'); } },
];
const VAULT_CAT_LABEL = Object.defineProperties({}, Object.fromEntries(
  VAULT_CATEGORIES.map(c => [c.id, { enumerable: true, get: () => c.label }]),
));

const MODEL_PRESETS = [
  { id: 'opencode-go', name: 'OpenCode Go', provider: 'opencode-go', api: 'openai-completions', baseUrl: 'https://opencode.ai/inference/go/v1', model: 'deepseek-v4.1-flash' },
  { id: 'opencode', name: 'OpenCode Zen', provider: 'opencode', api: 'openai-completions', baseUrl: 'https://opencode.ai/inference/v1', model: 'deepseek-v4.1-flash' },
  { id: 'deepseek', name: 'DeepSeek', provider: 'deepseek', api: 'openai-completions', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { id: 'openai', name: 'OpenAI', provider: 'openai', api: 'openai-responses', baseUrl: 'https://api.openai.com/v1', model: 'gpt-5.4' },
  { id: 'anthropic', name: 'Anthropic', provider: 'anthropic', api: 'anthropic-messages', baseUrl: 'https://api.anthropic.com', model: 'claude-sonnet-4-5' },
  { id: 'openrouter', name: 'OpenRouter', provider: 'openrouter', api: 'openai-completions', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-5.4' },
  { id: 'openai-compatible', get name() { return tr('web.vault.custom_api'); }, provider: 'openai-compatible', api: 'openai-completions', baseUrl: '', model: '' },
];

function isPromptQuestionSecret(q) {
  return q?.secret === true || q?.mode === 'secret'
    || (q?.secret !== false && !['text', 'choice'].includes(q?.mode));
}

function compactTargetHint(target) {
  if (!target?.kind) return '';
  if (target.kind === 'hub_login' || target.kind === 'hub_register' || target.kind === 'hub_password') {
    const raw = target.hub_url || window.SummonHub?.state?.hubUrl || '';
    return raw.replace(/^https?:\/\//, '');
  }
  if (target.kind === 'vault') return target.vault_name || target.label || tr('web.vault.credential_vault');
  if (target.kind === 'env') return tr('web.vault.vault_environment_variables');
  if (target.kind === 'file_env') return target.path || '.env';
  if (target.kind === 'model_api_key') return target.name || '';
  if (target.kind === 'session_input') return target.label || '';
  return target.label || '';
}

function renderSecretField({ id, label, name, isSecret, required, placeholder, defaultValue, envName, autocomplete }) {
  const type = isSecret ? 'password' : 'text';
  const ac = autocomplete || 'off';
  const showEnvChip = envName && envName !== label;
  return `<div class="secret-field">
      <div class="secret-field-head">
        <label class="secret-field-label" for="${esc(id)}">
          <span>${esc(label)}</span>
          ${showEnvChip ? `<code class="secret-env-chip">${esc(envName)}</code>` : ''}
        </label>
        ${!required ? '<span class="secret-field-tag">' + th('web.vault.optional') + '</span>' : ''}
      </div>
      <div class="secret-input-wrap">
        <input id="${esc(id)}" name="${esc(name)}" type="${type}" class="secret-input ${isSecret ? 'is-secret' : ''}"
          value="${isSecret ? '' : esc(defaultValue || '')}"
          placeholder="${esc(placeholder || '')}"
          autocomplete="${esc(ac)}" spellcheck="false" autocapitalize="off" autocorrect="off"
          ${required ? 'required' : ''}>
        ${isSecret ? `<button type="button" class="secret-eye-btn" data-secret-toggle="${esc(id)}" aria-label="${th('web.vault.show_or_hide')}" aria-pressed="false">${SVG.eye}</button>` : ''}
      </div>
    </div>`;
}

function supportsVaultSave(target) {
  const kind = target?.kind || 'vault';
  return !['hub_login', 'hub_register', 'hub_password', 'model_api_key'].includes(kind);
}

function renderPromptModeBody(s) {
  const prompt = s.prompt;
  const target = prompt.secret_target || { kind: 'vault' };
  const fieldsHtml = (prompt.questions || []).map((q, idx) => {
    const isSecret = isPromptQuestionSecret(q);
    const ac = q.field === 'password' || q.field === 'current_password' ? 'current-password'
      : q.field === 'new_password' ? 'new-password'
      : q.field === 'username' ? 'username'
      : 'off';
    return renderSecretField({
      id: `secret-q-${idx}-${q.id}`,
      label: q.label,
      name: q.id,
      isSecret,
      required: q.required !== false,
      placeholder: q.custom_placeholder || '',
      defaultValue: isSecret ? '' : (q.default_value || ''),
      envName: q.env_name || '',
      autocomplete: ac,
    });
  }).join('');
  const showVaultBox = supportsVaultSave(target);
  const isDirectVault = target.kind === 'vault' || target.kind === 'env';
  const saveChecked = isDirectVault ? true : s.saveToVault !== false;
  const defaultVaultName = s.vaultName ?? (target.vault_name || target.label || prompt.title || '');
  const vaultSaveHtml = showVaultBox ? `
      <div class="vault-save-box">
        <label class="vault-save-toggle">
          <input type="checkbox" name="__save_to_vault" ${saveChecked ? 'checked' : ''} ${isDirectVault ? 'disabled' : ''}>
          <span>${th('web.vault.save_to_vault_ai_sees_only')}</span>
        </label>
        <div class="vault-save-name-row" ${saveChecked ? '' : 'hidden'}>
          <input type="text" class="secret-input" name="__vault_name" value="${esc(defaultVaultName)}"
            placeholder="${th('web.vault.entry_name_e_g_cloud_server')}" autocomplete="off" spellcheck="false">
        </div>
      </div>` : '';
  return `
      <form id="secret-modal-form" class="secret-form" autocomplete="off">
        ${fieldsHtml}
        ${vaultSaveHtml}
        <div id="secret-modal-error" class="secret-error" hidden></div>
      </form>`;
}

export {
  MODEL_PRESETS, SVG, VAULT_CATEGORIES, VAULT_CAT_LABEL, compactTargetHint, esc,
  isPromptQuestionSecret, renderPromptModeBody, renderSecretField, supportsVaultSave,
};
