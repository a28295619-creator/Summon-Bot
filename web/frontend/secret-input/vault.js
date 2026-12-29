import { t as tr, translatedHtml as th } from '../app/i18n.js';
import { SVG, VAULT_CATEGORIES, VAULT_CAT_LABEL, esc } from './fields.js';

function blankVaultDraft() {
  return {
    isNew: true,
    id: '',
    name: '',
    category: 'server',
    note: '',
    allowed_hosts: '',
    base_url: '',
    fields: [
      { key: 'host', originalKey: '', label: tr('web.vault.address_url'), value: '', hasExisting: false, secret: false, env_name: '' },
      { key: 'secret', originalKey: '', label: tr('web.vault.password_token'), value: '', hasExisting: false, secret: true, env_name: '' },
    ],
  };
}

function renderVaultEditor(draft) {
  const rowsHtml = (draft.fields || []).map((f, idx) => {
    const isSecret = f.secret !== false;
    const keepBlankOk = Boolean(f.hasExisting && isSecret);
    const valPlaceholder = keepBlankOk
      ? tr('web.vault.encrypted_leave_blank_to_keep_or')
      : tr('web.vault.enter_the_value_stored_encrypted_locally');
    return `
      <div class="vault-editor-field" data-vf-index="${idx}">
        <div class="vault-editor-row-top">
          <input type="text" class="secret-input" data-vf-label value="${esc(f.label || '')}" placeholder="${th('web.vault.field_name_e_g_password_or')}" autocomplete="off" spellcheck="false" required>
          <input type="text" class="secret-input vault-mono-input" data-vf-key value="${esc(f.key || '')}" placeholder="${th('web.vault.english_key_e_g_password')}" autocomplete="off" spellcheck="false">
          ${draft.fields.length > 1 ? `<button type="button" class="secret-kv-remove" data-vf-remove="${idx}" aria-label="${th('web.vault.remove_field')}">&times;</button>` : '<span></span>'}
        </div>
        <div class="vault-editor-row-val">
          <div class="secret-input-wrap">
            <input id="vault-vf-val-${idx}" type="${isSecret ? 'password' : 'text'}" class="secret-input ${isSecret ? 'is-secret' : ''}"
              data-vf-value value="${esc(f.value || '')}" placeholder="${esc(valPlaceholder)}" autocomplete="off" spellcheck="false" ${keepBlankOk ? '' : 'required'}>
            <button type="button" class="secret-eye-btn" data-secret-toggle="vault-vf-val-${idx}" aria-label="${th('web.vault.show_or_hide')}">${SVG.eye}</button>
          </div>
        </div>
        <div class="vault-editor-row-meta">
          <label class="vault-inline-check">
            <input type="checkbox" data-vf-secret ${isSecret ? 'checked' : ''}>
            <span>${th('web.vault.mask_value')}</span>
          </label>
          <input type="text" class="secret-input vault-env-mini" data-vf-env value="${esc(f.env_name || '')}" placeholder="${th('web.vault.optional_environment_variable_e_g_github')}" autocomplete="off" spellcheck="false">
        </div>
      </div>`;
  }).join('');

  return `
      <div class="vault-editor-head">
        <button type="button" class="secret-subtab" data-vault-action="cancel-edit">${th('web.vault.back_to_vault')}</button>
        <strong>${draft.isNew ? tr('web.vault.new_vault_entry') : tr('web.vault.edit', { value: esc(draft.name) })}</strong>
      </div>
      <form id="secret-modal-form" class="secret-form" autocomplete="off">
        <div class="vault-editor-grid">
          <div class="secret-field">
            <label class="secret-field-label" for="vault-name">${th('web.model.name')}</label>
            <input id="vault-name" name="name" type="text" class="secret-input" value="${esc(draft.name || '')}" placeholder="${th('web.vault.e_g_cloud_server_teslamate_webhook')}" required>
          </div>
          <div class="secret-field">
            <label class="secret-field-label" for="vault-category">${th('web.vault.category')}</label>
            <select id="vault-category" name="category" class="secret-select">
              ${VAULT_CATEGORIES.map(c => `<option value="${esc(c.id)}" ${draft.category === c.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="vault-editor-grid">
          <div class="secret-field">
            <label class="secret-field-label" for="vault-id">${th('web.vault.short_id')} <span class="secret-field-tag">${th('web.vault.used_in_example', { example: '{{vault:id.field}}' })}</span></label>
            <input id="vault-id" name="id" type="text" class="secret-input vault-mono-input" value="${esc(draft.id || '')}"
              placeholder="${th('web.vault.leave_blank_to_generate_e_g')}" ${draft.isNew ? '' : 'readonly'}>
          </div>
          <div class="secret-field">
            <label class="secret-field-label" for="vault-note">${th('web.vault.note')} <span class="secret-field-tag">${th('web.vault.purpose_visible_to_ai')}</span></label>
            <input id="vault-note" name="note" type="text" class="secret-input" value="${esc(draft.note || '')}" placeholder="${th('web.vault.brief_purpose_no_passwords')}">
          </div>
        </div>
        <div class="secret-field">
          <label class="secret-field-label" for="vault-allowed-hosts">${th('web.vault.allowed_http_proxy_domains')} <span class="secret-field-tag">${th('web.vault.optional_api_grants_allowlist_comma_separated')}</span></label>
          <input id="vault-allowed-hosts" name="allowed_hosts" type="text" class="secret-input vault-mono-input" value="${esc(draft.allowed_hosts || '')}" placeholder="${th('web.vault.e_g_api_openai_com_aliyuncs')}" autocomplete="off" spellcheck="false">
        </div>
        <div class="vault-fields-list">${rowsHtml}</div>
        <button type="button" class="secret-add-row-btn" data-vault-action="add-field">${th('web.vault.add_field')}</button>
        <div id="secret-modal-error" class="secret-error" hidden></div>
      </form>`;
}

function renderVaultList(s) {
  const query = String(s.vaultQuery || '').trim().toLowerCase();
  const allItems = s.vaultItems || [];
  const items = query
    ? allItems.filter(item => {
        const hay = [item.id, item.name, item.category, item.note, ...(item.http_policy?.allowed_hosts || []), ...(item.fields || []).flatMap(f => [f.key, f.label, f.env_name])].join(' ').toLowerCase();
        return hay.includes(query);
      })
    : allItems;
  const revealed = s.revealedKeys || new Set();
  const revealedValues = s.revealedValues || new Map();

  const cardsHtml = items.length ? items.map(item => {
    const catLabel = VAULT_CAT_LABEL[item.category] || item.category || tr('web.vault.other');
    const allowedHosts = Array.isArray(item.http_policy?.allowed_hosts) ? item.http_policy.allowed_hosts : [];
    const fieldsHtml = (item.fields || []).map(f => {
      const revealKey = `${item.id}.${f.key}`;
      const isSecret = f.secret !== false;
      const isRevealed = !isSecret || (revealed.has(revealKey) && revealedValues.has(revealKey));
      const isMasked = isSecret && !isRevealed;
      const displayValue = isSecret ? (revealedValues.get(revealKey) ?? '') : (f.value ?? '');
      const placeholder = f.placeholder || `{{vault:${item.id}.${f.key}}}`;
      return `<div class="vault-field-row">
          <div class="vault-field-main">
            <span class="vault-field-label">${esc(f.label || f.key)}</span>
            <code class="vault-field-val ${isMasked ? 'is-masked' : ''}">${isMasked ? '••••••••' : esc(displayValue)}</code>
          </div>
          <div class="vault-field-actions">
            ${isSecret ? `<button type="button" class="vault-mini-btn" data-vault-reveal="${esc(revealKey)}" title="${isMasked ? tr('web.vault.reveal_value') : tr('web.vault.hide_value')}" aria-label="${isMasked ? tr('web.vault.reveal_value') : tr('web.vault.hide_value')}">${isMasked ? SVG.eye : SVG.eyeOff}</button>` : ''}
            <button type="button" class="vault-mini-btn" data-vault-copy-val="${esc(revealKey)}" title="${th('web.vault.copy_actual_value')}" aria-label="${th('web.vault.copy_actual_value')}">${SVG.copy}</button>
            <button type="button" class="vault-placeholder-chip" data-vault-copy-ph="${esc(placeholder)}" title="${th('web.vault.copy_ai_placeholder')}">${esc(placeholder)}</button>
          </div>
        </div>`;
    }).join('');
    return `<div class="vault-card">
        <div class="vault-card-head">
          <div class="vault-card-title-wrap">
            <strong class="vault-card-title">${esc(item.name)}</strong>
            <span class="vault-cat-pill">${esc(catLabel)}</span>
            <code class="secret-env-chip">${esc(item.id)}</code>
          </div>
          <div class="vault-card-ops">
            <button type="button" class="vault-text-btn" data-vault-edit="${esc(item.id)}">${th('web.vault.edit_detail')}</button>
            <button type="button" class="vault-text-btn is-danger" data-vault-delete="${esc(item.id)}">${th('protect.vault.delete.trigger')}</button>
          </div>
        </div>
        ${item.note ? `<div class="vault-card-note">${esc(item.note)}</div>` : ''}
        ${allowedHosts.length ? `<div class="vault-card-note">${th('web.vault.proxy_allowlist')}<code>${esc(allowedHosts.join(', '))}</code></div>` : ''}
        <div class="vault-card-fields">${fieldsHtml}</div>
      </div>`;
  }).join('') : `<div class="vault-empty">
      <p>${allItems.length ? tr('web.vault.no_matching_entries') : tr('web.vault.vault_is_empty')}</p>
      <small>${th('web.vault.store_ssh_credentials_passwords_api_tokens')} <code>{{vault:id.field}}</code></small>
    </div>`;

  return `
      <div class="vault-toolbar">
        <input type="search" id="vault-search-input" class="secret-input vault-search" value="${esc(s.vaultQuery || '')}" placeholder="${th('web.vault.search_names_ids_fields')}">
        <button type="button" class="secret-submit-btn vault-new-btn" data-vault-action="new">${th('web.vault.new_entry')}</button>
      </div>
      <div class="vault-list">${cardsHtml}</div>
      <div id="secret-modal-error" class="secret-error" hidden></div>`;
}

export { blankVaultDraft, renderVaultEditor, renderVaultList };
