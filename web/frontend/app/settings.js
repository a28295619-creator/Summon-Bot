import {
  applyServerUiPreferences, applyTheme, rememberDisplayDiagnostics, syncDisplaySettingsControls,
} from './appearance.js';
import { avatar } from './avatars.js';
import { readList } from './client.js';
import { api, refresh, render, renderTopbar, toast } from './commands.js';
import { $, esc, formatTime, icon } from './dom.js';
import { refreshLanguageMarkup, t } from './i18n.js';
import { ownerIdentity } from './identity.js';
import { renderLanguageSettingsCard } from './language-controls.js';
import { captureMotion, showModal } from './modals.js';
import { UI_BUILD, setListPage, state, ui } from './state.js';
import { renderWakeupRow } from './wakeups.js';

const SETTINGS_TABS = [
  { id: 'general', get title() { return t('settings.tab.general'); }, icon: 'settings' },
  { id: 'models', get title() { return t('settings.tab.models'); }, icon: 'spark' },
  { id: 'wakeups', get title() { return t('settings.tab.wakeups'); }, icon: 'clock' },
  { id: 'connection', get title() { return t('settings.tab.connection'); }, icon: 'link' },
  { id: 'updates', get title() { return t('settings.tab.updates'); }, icon: 'install' },
];
function renderSettingsNodeSelector() {
  const hub = window.SummonHub;
  const online = hub?.onlineNodes?.() || [];
  if (online.length <= 1) return '';
  return `<div class="hub-node-selector-bar"><span>${esc(t('web.settings.node_selector_label'))}</span><select data-hub-select="active-node" aria-label="${esc(t('web.settings.node_selector_a11y'))}">${online.map(n => `<option value="${esc(n.id)}" ${n.id === hub.state.activeNodeId ? 'selected' : ''}>${esc(n.name)}${n.isLocal ? esc(t('connection.local_suffix')) : ''}</option>`).join('')}</select></div>`;
}
function renderAccountSettings(connected) {
  const hostLabel = location.host || location.origin;
  const identity = ownerIdentity();
  return `<div class="settings-section">
      <h3 class="settings-group-label">${esc(t('account.section'))}</h3>
      <div class="settings-card">
        <div class="settings-row settings-account-row">
          <div class="settings-account-main">
            <button type="button" class="settings-avatar-trigger" data-action="edit-user-profile" title="${esc(t('web.settings.account_edit_avatar'))}" aria-label="${esc(t('web.settings.account_edit_avatar'))}">${avatar('user', 46)}<span class="settings-avatar-edit-badge" aria-hidden="true">${icon('edit', 11)}</span></button>
            <div class="settings-row-copy">
              <strong>${esc(identity.name)}</strong>
              <small><i class="settings-status-dot ${connected ? 'is-ok' : 'is-warn'}" aria-hidden="true"></i>${esc(identity.signedIn ? t('web.settings.account_cloud_synced', { username: identity.username || '' }) : t('web.settings.account_local_only'))} · ${esc(hostLabel)}</small>
            </div>
          </div>
          <div class="settings-row-actions">
            <button type="button" class="secondary-button small-button" data-action="edit-user-profile" ${!ui.protocolReady ? 'disabled' : ''}>${esc(t('account.edit_profile'))}</button>
            ${!connected ? `<button type="button" class="secondary-button small-button" data-action="refresh">${esc(t('common.reconnect'))}</button>` : ''}
            ${identity.signedIn
              ? `<button type="button" class="secondary-button small-button" data-hub-action="logout">${esc(t('protect.account.logout.trigger'))}</button>`
              : `<button type="button" class="primary-button small-button" data-action="open-account-login">${esc(t('account.sign_in_cloud'))}</button>`}
          </div>
        </div>
      </div>
    </div>`;
}

function renderHostProfileSettings() {
  return `<div class="settings-section">
      <div class="settings-group-head">
        <h3 class="settings-group-label">${esc(t('web.settings.host_profile_title'))}</h3>
        <span class="settings-group-badge">${esc(t('web.settings.host_profile_badge'))}</span>
      </div>
      <div class="settings-card">
        <div class="settings-row settings-row-stack">
          <div class="settings-row-copy">
            <strong>${esc(t('web.settings.host_profile_heading'))}</strong>
            <small>${esc(t('web.settings.host_profile_desc'))}</small>
          </div>
          <form class="settings-host-profile-form" id="host-profile-form">
            <textarea name="content" rows="6" maxlength="8000" placeholder="${esc(t('web.settings.host_profile_placeholder'))}" ${!state.hostProfile?.loaded || ui.hostProfileSaving ? 'disabled' : ''}>${esc(state.hostProfile?.content || '')}</textarea>
            <div class="settings-host-profile-foot">
              <span class="settings-host-profile-meta">${esc(state.hostProfile?.loaded ? (state.hostProfile.updated_at ? t('web.settings.host_profile_updated', { time: formatTime(state.hostProfile.updated_at) }) : t('web.settings.host_profile_empty')) : t('common.loading'))}</span>
              <button type="submit" class="primary-button small-button" ${!ui.protocolReady || !state.hostProfile?.loaded || ui.hostProfileSaving ? 'disabled' : ''}>${esc(ui.hostProfileSaving ? t('common.saving') : t('web.settings.host_profile_save'))}</button>
            </div>
          </form>
        </div>
      </div>
    </div>`;
}

export function renderDisplaySettings({ idPrefix = '' } = {}) {
  const pid = id => `${idPrefix}${id}`;
  return `<div class="settings-section display-settings">
      <div class="settings-group-head">
        <h3 class="settings-group-label">${esc(t('settings.display.title'))}</h3>
        <span id="${esc(pid('display-device'))}" class="settings-group-badge"></span>
      </div>
      <div class="settings-card">
        <div class="settings-row">
          <div class="settings-row-copy">
            <strong>${esc(t('settings.display.theme'))}</strong>
            <small>${esc(t('settings.display.theme_desc'))}</small>
          </div>
          <div class="display-theme-bar" role="group" aria-label="${esc(t('web.settings.theme_group_a11y'))}">
            <button type="button" data-action="set-theme" data-theme="system">${esc(t('settings.display.theme_system'))}</button>
            <button type="button" data-action="set-theme" data-theme="light">${esc(t('settings.display.theme_light'))}</button>
            <button type="button" data-action="set-theme" data-theme="dark">${esc(t('settings.display.theme_dark'))}</button>
          </div>
        </div>
        <div class="settings-row settings-row-stack">
          <div class="settings-row-head">
            <div class="settings-row-copy">
              <label for="${esc(pid('display-zoom'))}"><strong>${esc(t('settings.display.zoom'))}</strong></label>
              <small>${esc(t('settings.display.zoom_desc'))}</small>
            </div>
            <div class="settings-zoom-meta">
              <output id="${esc(pid('display-zoom-value'))}" for="${esc(pid('display-zoom'))}"></output>
              <div class="display-presets">
                <button type="button" data-action="display-preset" data-zoom="85">85%</button>
                <button type="button" data-action="display-preset" data-zoom="100">100%</button>
                <button type="button" data-action="display-preset" data-zoom="115">115%</button>
              </div>
            </div>
          </div>
          <input id="${esc(pid('display-zoom'))}" class="settings-range" type="range" min="50" max="160" step="1" aria-label="${esc(t('settings.display.zoom'))}">
        </div>
        <div class="settings-row settings-row-stack">
          <div class="settings-row-head">
            <div class="settings-row-copy">
              <label for="${esc(pid('display-font'))}"><strong>${esc(t('settings.display.font_size'))}</strong></label>
              <small>${esc(t('settings.display.font_size_desc'))}</small>
            </div>
            <output id="${esc(pid('display-font-value'))}" for="${esc(pid('display-font'))}"></output>
          </div>
          <input id="${esc(pid('display-font'))}" class="settings-range" type="range" min="90" max="160" step="5" aria-label="${esc(t('settings.display.font_size'))}">
        </div>
        <div class="settings-row">
          <div class="settings-row-copy">
            <strong>${esc(t('settings.display.preferences'))}</strong>
            <small id="${esc(pid('display-save-status'))}"></small>
          </div>
          <button type="button" class="secondary-button small-button" data-action="display-reset">${esc(t('common.reset_default'))}</button>
        </div>
      </div>
    </div>`;
}

function renderOnboardingSettings() {
  return `<div class="settings-section">
      <h3 class="settings-group-label">${esc(t('web.settings.onboarding_section'))}</h3>
      <div class="settings-card">
        <div class="settings-row">
          <div class="settings-row-copy">
            <strong>${esc(window.SummonDesktop ? t('web.settings.onboarding_guide_title') : t('web.settings.onboarding_setup_title'))}</strong>
            <small>${esc(window.SummonDesktop ? t('web.settings.onboarding_guide_desc') : t('web.settings.onboarding_setup_desc'))}</small>
          </div>
          <button type="button" class="secondary-button small-button" data-action="preview-onboarding">${esc(window.SummonDesktop ? t('web.settings.onboarding_open_guide') : t('web.settings.onboarding_open_setup'))}</button>
        </div>
      </div>
    </div>`;
}

function renderWakeupSettings() {
  const custom = (state.wakeups || []).filter(item => item.rule.kind !== 'room_base');
  const ps = state.proactiveSettings || {
    implicit_proactive_enabled: true,
    quiet_hours: { enabled: true, start: '23:00', end: '08:00' },
  };
  const quiet = ps.quiet_hours || { enabled: true, start: '23:00', end: '08:00' };
  return renderSettingsNodeSelector() + `<div class="settings-section">
      <h3 class="settings-group-label">${esc(t('web.settings.wakeups_proactive_section'))}</h3>
      <div class="settings-card">
        <div class="settings-row">
          <div class="settings-row-copy">
            <strong>${esc(t('web.settings.wakeups_implicit_title'))}</strong>
            <small>${esc(t('web.settings.wakeups_implicit_desc'))}</small>
          </div>
          <label class="field-toggle-label">
            <input type="checkbox" data-field-setting="implicit_proactive_enabled" ${ps.implicit_proactive_enabled !== false ? 'checked' : ''}>
          </label>
        </div>
        <div class="settings-row">
          <div class="settings-row-copy">
            <strong>${esc(t('web.settings.wakeups_quiet_title'))}</strong>
            <small>${esc(t('web.settings.wakeups_quiet_desc'))}</small>
          </div>
          <div class="field-quiet-inline">
            <label class="field-toggle-label">
              <input type="checkbox" data-field-setting="quiet_enabled" ${quiet.enabled !== false ? 'checked' : ''}>
            </label>
            <input type="time" data-field-setting="quiet_start" value="${esc(quiet.start || '23:00')}" aria-label="${esc(t('web.settings.wakeups_quiet_start_a11y'))}" ${quiet.enabled === false ? 'disabled' : ''}>
            <span>–</span>
            <input type="time" data-field-setting="quiet_end" value="${esc(quiet.end || '08:00')}" aria-label="${esc(t('web.settings.wakeups_quiet_end_a11y'))}" ${quiet.enabled === false ? 'disabled' : ''}>
          </div>
        </div>
      </div>
    </div>
    <div class="settings-section">
      <div class="settings-group-head">
        <h3 class="settings-group-label">${esc(t('web.settings.wakeups_list_section'))}</h3>
        <button type="button" class="primary-button small-button" data-action="add-wakeup">${icon('plus', 14)}${esc(t('web.settings.wakeups_add'))}</button>
      </div>
      <div class="settings-card">
        ${custom.length ? custom.map(item => `<div class="settings-row settings-wakeup-item">${renderWakeupRow(item)}</div>`).join('')
          : `<div class="settings-row"><div class="settings-row-copy"><strong>${esc(t('web.settings.wakeups_empty_title'))}</strong><small>${esc(t('web.settings.wakeups_empty_desc'))}</small></div></div>`}
        ${ui.listPages?.wakeups?.next_cursor ? `<div class="settings-row"><button type="button" class="text-button" data-action="more-list" data-kind="wakeups" data-endpoint="/api/wakeups">${esc(t('common.load_more'))}</button></div>` : ''}
      </div>
      <p class="settings-footnote">${esc(t('web.settings.wakeups_footnote'))}</p>
    </div>
    <div class="settings-section">
      <h3 class="settings-group-label">${esc(t('web.settings.diagnostics_section'))}</h3>
      <div class="settings-card">
        <div class="settings-row">
          <div class="settings-row-copy">
            <strong>${esc(t('web.settings.diagnostics_field_title'))}</strong>
            <small>${esc(t('web.settings.diagnostics_field_desc'))}</small>
          </div>
          <button type="button" class="secondary-button small-button" data-action="open-field-panel">${esc(t('web.settings.diagnostics_view'))}</button>
        </div>
      </div>
    </div>`;
}

function renderConnectionSettings(connected) {
  if (window.SummonHub?.state?.user?.role === 'admin' && !window.SummonHub.state.invitesLoaded) {
    void window.SummonHub.loadInvites();
  }
  const isDesktop = Boolean(window.SummonDesktop?.openConnectionSettings);
  const localInstance = document.documentElement.dataset.localInstance === 'true' || location.hostname === '127.0.0.1' || location.hostname === 'localhost';
  const workspaces = state.workspaces || [];
  const hubSection = window.SummonHub?.renderHubSettingsSection?.() || '';
  return `${renderSettingsNodeSelector()}${hubSection}<div class="settings-section" data-settings-instance>
      <h3 class="settings-group-label">${esc(t('web.settings.instance_section'))}</h3>
      <div class="settings-card">
        <div class="settings-row">
          <div class="settings-row-copy">
            <strong>${esc(isDesktop ? (localInstance ? t('web.settings.instance_desktop_local') : t('web.settings.instance_desktop_remote')) : t('web.settings.instance_web_entry'))}</strong>
            <small><i class="settings-status-dot ${connected ? 'is-ok' : 'is-warn'}" aria-hidden="true"></i>${esc(location.origin)} · ${esc(connected ? t('web.settings.instance_live_ok') : t('web.settings.instance_live_down'))}</small>
          </div>
          <div class="settings-row-actions">
            <button type="button" class="secondary-button small-button" data-action="refresh">${esc(t('common.reconnect'))}</button>
          </div>
        </div>
      </div>
    </div>
    <div class="settings-section" data-settings-vault>
      <div class="settings-group-head">
        <h3 class="settings-group-label">${esc(t('connection.vault'))}</h3>
      </div>
      <div class="settings-card">
        <div class="settings-row">
          <div class="settings-row-copy">
            <strong>${esc(t('web.settings.vault_title'))}</strong>
            <small>${esc(t('web.settings.vault_desc'))}</small>
          </div>
          <div class="settings-row-actions">
            <button type="button" class="secondary-button small-button" data-action="open-secret-input" data-secret-tab="vault">${icon('shield', 14)} ${esc(t('common.open'))}</button>
          </div>
        </div>
      </div>
    </div>
    <div class="settings-section" data-settings-workspaces>
      <div class="settings-group-head">
        <h3 class="settings-group-label">${esc(t('connection.workspaces'))}</h3>
        <button type="button" class="secondary-button small-button" data-action="edit-workspace">${icon('plus', 14)}${esc(t('web.settings.workspaces_add'))}</button>
      </div>
      <div class="settings-card">
        ${workspaces.length ? workspaces.map(item => `<div class="settings-row">
          <div class="settings-row-copy">
            <strong>${esc(item.name)} <span class="settings-pill">${esc(item.write ? t('connection.writable') : t('connection.readonly'))}</span></strong>
            <small>${esc(item.path)}</small>
          </div>
          ${item.revision != null ? `<button type="button" class="secondary-button small-button" data-action="edit-workspace" data-id="${esc(item.id)}">${esc(t('web.bot_edit.edit_ws_title'))}</button>` : ''}
        </div>`).join('') : `<div class="settings-row"><div class="settings-row-copy"><strong>${esc(t('web.settings.workspaces_empty_title'))}</strong><small>${esc(t('web.settings.workspaces_empty_desc'))}</small></div></div>`}
      </div>
    </div>`;
}

function renderUpdateSettings() {
  return `<div class="settings-section" data-settings-clients>
    <h3 class="settings-group-label">${esc(t('update.section_title'))}</h3>
    <div class="settings-card settings-card-clients">
      <div class="client-release-content" id="client-release-content"></div>
    </div>
  </div>
  <div class="settings-section" data-settings-diagnostics>
    <h3 class="settings-group-label">${esc(t('web.settings.web_ui_section'))}</h3>
    <div class="settings-card">
      <div class="settings-row" data-web-reload>
        <div class="settings-row-copy">
          <strong>${esc(t('web.settings.web_ui_title'))}</strong>
          <small>${esc(t('web.settings.web_ui_build', { build: UI_BUILD }))}</small>
        </div>
        <button type="button" class="secondary-button small-button" data-action="update-app">${esc(t('update.reload_web'))}</button>
      </div>
      <div class="settings-row">
        <div class="settings-row-copy">
          <strong>${esc(t('web.settings.display_diag_title'))}</strong>
          <small>${esc(t('web.settings.display_diag_desc'))}</small>
        </div>
        <button type="button" class="secondary-button small-button" data-action="copy-display-diagnostics">${esc(t('web.settings.display_diag_copy'))}</button>
      </div>
    </div>
  </div>`;
}

export function renderSettingsPanelBody(tab) {
  const connected = ui.streamConnected && ui.protocolReady;
  if (tab === 'general') {
    return [
      renderAccountSettings(connected),
      renderLanguageSettingsCard(),
      renderHostProfileSettings(),
      renderDisplaySettings(),
      renderOnboardingSettings(),
    ].join('\n    ');
  }
  if (tab === 'models') {
    return renderSettingsNodeSelector() + globalThis.SummonModels.render({ esc, icon, embedded: true });
  }
  if (tab === 'wakeups') return renderWakeupSettings();
  if (tab === 'connection') return renderConnectionSettings(connected);
  return renderUpdateSettings();
}
function renderSettingsModalShell(tab = ui.settingsTab || 'general') {
  const current = SETTINGS_TABS.find(item => item.id === tab) || SETTINGS_TABS[0];
  ui.settingsTab = current.id;
  return `<div class="settings-shell">
    <nav class="settings-nav" aria-label="${esc(t('web.settings.nav_a11y'))}">
      ${SETTINGS_TABS.map(item => `<button type="button" class="settings-nav-item ${item.id === current.id ? 'active' : ''}" data-action="settings-tab" data-tab="${item.id}" aria-current="${item.id === current.id ? 'page' : 'false'}">${icon(item.icon, 17)}<span>${esc(item.title)}</span></button>`).join('')}
    </nav>
    <div class="settings-main">
      <header class="settings-main-header">
        <h2>${esc(current.title)}</h2>
        <button type="button" class="icon-button" data-action="close-modal" aria-label="${esc(t('common.close'))}">${icon('close', 19)}</button>
      </header>
      <div class="settings-main-body">${renderSettingsPanelBody(current.id)}</div>
    </div>
  </div>`;
}
export function renderModelsView(forceSettings = false) {
  render();
  if (forceSettings) refreshOpenSettingsBody(true);
}
export function refreshOpenSettingsBody(force = false, languageOnly = false) {
  const modal = $('#modal');
  if (!modal?.open || !modal.classList.contains('settings-modal')) return;
  const nav = $('.settings-nav', modal);
  const headerTitle = $('.settings-main-header h2', modal);
  const headerClose = $('.settings-main-header [data-action="close-modal"]', modal);
  const current = SETTINGS_TABS.find(item => item.id === ui.settingsTab) || SETTINGS_TABS[0];
  if (nav) {
    nav.setAttribute('aria-label', t('web.settings.nav_a11y'));
    for (const item of SETTINGS_TABS) {
      const btnSpan = $(`.settings-nav-item[data-tab="${item.id}"] span`, nav);
      if (btnSpan) btnSpan.textContent = item.title;
    }
  }
  if (headerTitle) headerTitle.textContent = current.title;
  if (headerClose) headerClose.setAttribute('aria-label', t('common.close'));
  if (languageOnly) {
    const body = $('.settings-main-body', modal);
    if (!body) return;
    if (ui.settingsTab === 'updates') {
      // Preserve mounted progress and polling; clients.js refreshes the card.
      const next = document.createElement('template');
      next.innerHTML = renderUpdateSettings();
      for (const selector of ['[data-settings-clients] h3', '[data-settings-diagnostics]']) {
        const fresh = next.content.querySelector(selector);
        if (fresh) refreshLanguageMarkup(body.querySelector(selector), fresh.innerHTML);
      }
    } else {
      refreshLanguageMarkup(body, renderSettingsPanelBody(ui.settingsTab));
      const old = body.querySelector('.lang-choice-bar')?.closest('.settings-section');
      if (old) old.outerHTML = renderLanguageSettingsCard();
    }
    return;
  }
  if (ui.settingsTab === 'updates') {
    if (force) {
      const body = $('.settings-main-body', modal);
      if (body) {
        body.innerHTML = renderSettingsPanelBody('updates');
        window.SummonClients?.mount?.(ui.releasesUrl);
      }
    }
    return;
  }
  const body = $('.settings-main-body', modal);
  if (!body) return;
  // Avoid clobbering active text input inside model/settings forms on background refreshes
  const active = document.activeElement;
  if (!force && active && body.contains(active) && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) && active.type !== 'range') return;
  const oldTop = body.scrollTop;
  body.innerHTML = renderSettingsPanelBody(ui.settingsTab);
  body.scrollTop = oldTop;
  if (ui.settingsTab === 'general') { syncDisplaySettingsControls(); applyTheme(); }
}
export async function loadSettingsTabData(tab) {
  if (!ui.protocolReady) return;
  if (tab === 'general') {
    try {
      const [hostRes, userRes, prefRes] = await Promise.allSettled([api('/api/host-profile'), api('/api/user-profile'), api('/api/ui-preferences')]);
      if (hostRes.status === 'fulfilled') {
        const data = hostRes.value;
        state.hostProfile = { content: String(data?.content || ''), updated_at: data?.updated_at || null, mtime_ms: Number(data?.mtime_ms) || 0, loaded: true };
      }
      if (userRes.status === 'fulfilled' && userRes.value) {
        state.userProfile = userRes.value;
        ui.lastSidebarHtml = null;
      }
      if (prefRes.status === 'fulfilled' && prefRes.value) {
        applyServerUiPreferences(prefRes.value);
      }
      refreshOpenSettingsBody();
    } catch {}
  } else if (tab === 'models') {
    await globalThis.SummonModels.load(api, renderModelsView, toast, refresh);
    refreshOpenSettingsBody(true);
  } else if (tab === 'wakeups') {
    try {
      const page = await api('/api/wakeups');
      setListPage('wakeups', page);
      refreshOpenSettingsBody();
    } catch {}
  } else if (tab === 'connection') {
    try {
      const workspaces = await readList('/api/workspaces');
      if (Array.isArray(workspaces)) state.workspaces = workspaces;
      refreshOpenSettingsBody();
    } catch {}
  }
}
export function openSettingsModal(tab = 'general', releasesUrl = ui.releasesUrl) {
  const modal = $('#modal');
  const alreadySettings = modal.open && modal.classList.contains('settings-modal');
  if (!alreadySettings) {
    rememberDisplayDiagnostics();
    captureMotion($('#modal-content'));
  }
  ui.returnToSettingsTab = null;
  ui.menu = null;
  renderTopbar();
  modal.classList.remove('create-bot-modal', 'field-modal', 'lang-preview-modal');
  modal.classList.add('settings-modal');
  $('#modal-content').innerHTML = renderSettingsModalShell(tab);
  if (ui.settingsTab === 'general') { syncDisplaySettingsControls(); applyTheme(); }
  if (ui.settingsTab === 'updates') window.SummonClients?.mount?.(releasesUrl || ui.releasesUrl);
  if (!modal.open) showModal(modal);
  if (['general', 'models', 'wakeups', 'connection'].includes(ui.settingsTab)) {
    void loadSettingsTabData(ui.settingsTab);
  }
}
function openDisplaySettings() { return openSettingsModal('general'); }
