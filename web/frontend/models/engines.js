import { currentLocale, t as tr, translatedHtml as th } from '../app/i18n.js';
import { sortEngineList } from './quota.js';
import { ACP_PRESETS, view } from './state.js';

function renderWorkEnginesSection(data, esc, icon) {
  const rows = renderEngineRows(esc);

  const discovered = Array.isArray(view.discoveredTools) ? view.discoveredTools : [];
  const knownEntries = Object.entries(view.knownTools || {}).filter(([, v]) => typeof v === 'string' && !v.startsWith('missing'));
  const discoveredStrip = (discovered.length || knownEntries.length) ? `<div class="models-discovered-strip">
      ${discovered.length ? `<div class="models-discovered-row"><small>${th('web.model.local_tools_awaiting_confirmation')}</small><div class="models-badge-group">${discovered.slice(0, 12).map(t => `<span class="models-badge" title="${esc(t.path || t.note || '')}">${esc(t.name)}</span>`).join('')}</div></div>` : ''}
      ${knownEntries.length ? `<div class="models-discovered-row"><small>${th('web.model.known_local_clis')}</small><div class="models-badge-group">${knownEntries.slice(0, 16).map(([k, v]) => `<span class="models-badge is-ok" title="${esc(v)}">${esc(k)}</span>`).join('')}</div></div>` : ''}
    </div>` : '';

  const exp = view.hostExperience || { content: '', updated_at: null, loaded: false };
  const expMeta = exp.loaded
    ? (exp.updated_at ? tr('web.model.updated', { value: new Date(exp.updated_at).toLocaleString(currentLocale()) }) : tr('web.model.no_notes_yet_share_preferences_and'))
    : tr('web.model.loading');
  const experienceBlock = `<div class="models-experience-card">
      <div class="models-section-heading">
        <div>
          <h3>${th('web.model.shared_notes_across_projects_host_experience')}</h3>
          <p class="models-section-desc">${th('web.model.bots_and_tools_read_these_preferences')}</p>
        </div>
      </div>
      <form id="host-experience-form" class="settings-host-profile-form">
        <textarea name="content" rows="5" maxlength="6000" placeholder="${th('web.model.example_n_tools_and_resources_n')}" ${!exp.loaded || view.savingExperience ? 'disabled' : ''}>${esc(view.hostExperienceDraft !== undefined && view.hostExperienceDraft !== null ? view.hostExperienceDraft : (exp.content || ''))}</textarea>
        <div class="settings-host-profile-foot">
          <span class="settings-host-profile-meta">${esc(expMeta)}</span>
          <button type="submit" class="primary-button small-button" ${!exp.loaded || view.savingExperience ? 'disabled' : ''}>${view.savingExperience ? tr('web.model.saving') : tr('web.model.save_shared_notes')}</button>
        </div>
      </form>
    </div>`;

  const acp = view.acpEditor;
  const acpPanel = renderAcpForm(acp, esc);

  return `<section class="models-section-card is-engines">
      <div class="models-section-head">
        <div class="models-section-head-main">
          <div class="models-section-title-row">
            <span class="model-source-dot executor"></span>
            <h2>${th('web.model.local_tools_and_preferences')}</h2>
            <span class="models-scope-pill executor">${th('web.model.equal_access_live_capacity_your_preferences')}</span>
          </div>
          <p class="models-section-desc">${th('web.model.all_enabled_tools_work_as_peers')}</p>
        </div>
        <div class="models-section-head-actions">
          <button type="button" class="secondary-button small-button" data-action="${acp ? 'models-acp-close' : 'models-acp-open'}" ${view.busy ? 'disabled' : ''}>${icon('plus', 13)} ${th('web.model.add_acp_tool')}</button>
          <button type="button" class="secondary-button small-button" data-action="models-refresh-engines" ${view.busy || view.refreshingEngines ? 'disabled' : ''}>${icon('refresh', 13)} ${view.refreshingEngines ? tr('web.model.checking') : tr('web.model.scan_again')}</button>
        </div>
      </div>
      ${acpPanel}
      <div class="models-engine-list">${rows}</div>
      ${discoveredStrip}
      ${experienceBlock}
    </section>`;
}

function staminaLabel(eng) {
  const hint = eng.stamina_ui;
  const original = eng.stamina?.text || tr('models.stamina.ready');
  let value;
  switch (hint?.kind) {
    case 'ready': value = tr('models.stamina.ready'); break;
    case 'unavailable': value = tr('models.stamina.unavailable'); break;
    case 'balance':
      if (typeof hint.balanceLabel !== 'string' || !hint.balanceLabel) return original;
      value = tr('models.stamina.balance', { amount: hint.balanceLabel });
      break;
    case 'windows': {
      if (!Array.isArray(hint.windows) || !hint.windows.length) return original;
      const parts = [];
      for (const window of hint.windows.slice(0, 2)) {
        if (!Number.isFinite(window?.remainingPercent)) return original;
        const percent = Math.round(Math.min(100, Math.max(0, window.remainingPercent)));
        const key = window.durationMinutes === 300 ? 'models.stamina.five_hours'
          : window.durationMinutes === 10080 ? 'models.stamina.weekly'
          : window.durationMinutes === 43200 ? 'models.stamina.monthly' : 'models.stamina.remaining';
        let label = tr(key, { percent });
        const minutes = Math.ceil((Date.parse(window.resetsAt) - Date.now()) / 60000);
        if (percent <= 20 && Number.isFinite(minutes) && minutes > 0) {
          const hours = Math.round(minutes / 60);
          const time = minutes < 60 ? minutes + 'm' : hours < 48 ? hours + 'h' : Math.round(hours / 24) + 'd';
          label += ' · ' + tr('models.stamina.reset', { time });
        }
        parts.push(label);
      }
      value = parts.join(' / ');
      break;
    }
    default: return original;
  }
  return hint.stale === true ? value + ' · ' + tr('models.stamina.cached') : value;
}

function renderEngineRows(esc) {
  const engines = sortEngineList(view.engines || []);
  const rows = engines.length ? engines.map(eng => {
    const isToggling = view.togglingEngineId === eng.id;
    const badges = [];
    if (eng.protocol === 'acp') badges.push('<span class="models-badge is-acp">ACP</span>');
    if (eng.available) {
      const staminaBadge = staminaLabel(eng);
      badges.push(`<span class="models-badge is-ok">${esc(staminaBadge)}</span>`);
    } else if (!eng.enabled) {
      badges.push('<span class="models-badge">' + th('web.model.inactive') + '</span>');
    } else if (eng.runtime_error) {
      badges.push('<span class="models-badge is-warn">' + th('web.model.reauthentication_required') + '</span>');
    } else {
      badges.push('<span class="models-badge">' + th('web.model.cli_not_found') + '</span>');
    }
    const metaParts = [];
    if (eng.summary) metaParts.push(eng.summary);
    if (eng.command) {
      const cliDisplay = eng.protocol === 'acp' && eng.args?.length ? `${eng.command} ${eng.args.join(' ')}` : eng.command;
      metaParts.push(`CLI: ${cliDisplay}${eng.installed ? tr('web.model.installed') : tr('web.model.not_found')}`);
    }
    if (eng.env_slots?.length) metaParts.push(tr('web.model.optional_credentials', { value: eng.env_slots.join(', ') }));
    const envAttr = eng.env_slots?.length ? `data-env-names="${esc(eng.env_slots.join(','))}"` : '';
    return `<div class="models-engine-item ${!eng.enabled ? 'is-disabled' : ''}">
        <span class="models-provider-monogram executor">${globalThis.SummonModelIcons.svg({ role: 'executor', id: eng.id, kind: eng.id }, 20)}</span>
        <div class="models-engine-copy">
          <div class="models-engine-name-row">
            <strong>${esc(eng.name)}</strong>
            <span class="models-badge-group">${badges.join('')}</span>
          </div>
          <small>${esc(metaParts.join(' · '))}</small>
          ${eng.runtime_error ? `<p class="models-engine-fault">${esc(eng.runtime_error)}</p>` : ''}
        </div>
        <div class="models-engine-actions">
          <button type="button" class="${eng.enabled ? 'secondary-button' : 'primary-button'} small-button" data-action="models-engine-toggle" data-id="${esc(eng.id)}" data-enabled="${eng.enabled ? '0' : '1'}" ${isToggling || view.busy ? 'disabled' : ''}>${isToggling ? tr('web.model.working') : eng.enabled ? tr('web.model.disable') : tr('web.model.enable')}</button>
          ${eng.env_slots?.length ? `<button type="button" class="secondary-button small-button" data-action="open-secret-input" data-secret-tab="env" ${envAttr}>${th('web.model.configure_credentials')}</button>` : ''}
          <button type="button" class="secondary-button small-button" data-action="check-work-engine" data-id="${esc(eng.id)}">${th('web.model.self_check')}</button>
          <button type="button" class="secondary-button small-button" data-action="open-engine-files" data-id="${esc(eng.id)}">${th('web.model.file')}</button>
          ${eng.custom ? `<button type="button" class="text-button models-remove" data-action="models-engine-remove" data-id="${esc(eng.id)}" ${isToggling || view.busy ? 'disabled' : ''}>${th('protect.models.remove.trigger')}</button>` : ''}
        </div>
      </div>`;
  }).join('') : '<p class="models-empty-note">' + th('web.model.no_local_tools_defined') + '</p>';
  return rows;
}

function renderAcpForm(acp, esc) {
  const acpPanel = acp ? `<div class="models-chat-panel models-acp-panel">
      <div class="models-preset-bar">
        <span>${th('web.model.templates')}</span>
        ${ACP_PRESETS.map(p => `<button type="button" class="models-preset-chip ${acp._preset === p.id ? 'is-active' : ''}" data-action="models-acp-preset" data-preset="${esc(p.id)}">${esc(p.id === 'custom' ? tr('web.model.custom') : p.name.replace(/\s*\(ACP\)$/, ''))}</button>`).join('')}
      </div>
      <form id="acp-engine-form" class="models-compact-form">
        <div class="models-form-grid">
          <label class="models-field"><span>${th('web.model.display_name')}</span><input name="name" value="${esc(acp.name)}" required placeholder="${th('web.model.e_g_gemini_cli_acp')}"></label>
          <label class="models-field"><span>${th('web.model.tool_id_optional_generated_automatically')}</span><input name="id" value="${esc(acp.id)}" placeholder="${th('web.model.e_g_gemini')}"></label>
        </div>
        <div class="models-form-grid">
          <label class="models-field"><span>${th('web.model.executable_command')}</span><input name="command" value="${esc(acp.command)}" required placeholder="${th('web.model.e_g_gemini_goose_or_absolute')}"></label>
          <label class="models-field"><span>${th('web.model.acp_arguments_space_separated')}</span><input name="args" value="${esc(acp.args)}" placeholder="${th('web.model.e_g_acp_or_acp')}"></label>
        </div>
        <div class="models-form-grid">
          <label class="models-field"><span>${th('web.model.optional_credential_variables_comma_separated')}</span><input name="env_slots" value="${esc(acp.env_slots)}" placeholder="${th('web.model.e_g_gemini_api_key')}"></label>
          <label class="models-field"><span>${th('web.model.description_optional')}</span><input name="summary" value="${esc(acp.summary)}" placeholder="${th('web.model.coding_agent_with_acp_support')}"></label>
        </div>
        <div class="models-form-actions">
          <button type="submit" class="primary-button small-button" ${view.busy ? 'disabled' : ''}>${view.busy ? tr('web.model.saving') : tr('web.model.save_acp_tool')}</button>
          <button type="button" class="text-button" data-action="models-acp-close" ${view.busy ? 'disabled' : ''}>${th('protect.preview.cancel')}</button>
        </div>
      </form>
    </div>` : '';
  return acpPanel;
}

export { renderWorkEnginesSection };
