import { t as tr, translatedHtml as th } from './app/i18n.js';
import { hub } from './lite-transport.js';
import { onlineNodes, offlineNodes, activeNode, nodeLabel } from './lite-nodes.js';

export const escapeHubText = value => String(value ?? '').replace(/[&<>"']/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

export function renderNodeFilterBar() {
  if (!hub.authenticated) return '';
  const online = onlineNodes();
  const offline = offlineNodes();
  const total = hub.nodes.length;

  // Single online machine: direct reach with zero extra strip clutter.
  if (total <= 1 && !offline.length) return '';

  const pills = [];
  if (online.length > 1) {
    pills.push(`<button type="button" class="hub-node-pill ${hub.filterNodeId === 'all' ? 'active' : ''}" data-hub-action="filter-node" data-node-id="all" title="${th('web.hub.show_chats_from_all_online_computers')}">${th('web.hub.all')} <span class="hub-pill-count">${online.length}</span></button>`);
  }

  for (const n of hub.nodes) {
    const isCurrent = n.id === hub.activeNodeId;
    if (isCurrent) {
      const selected = hub.filterNodeId !== 'all';
      pills.push(`<button type="button" class="hub-node-pill ${selected ? 'active' : ''} ${!n.online ? 'is-offline is-current-offline' : ''}" data-hub-action="filter-node" data-node-id="${escapeHubText(n.id)}" title="${escapeHubText(n.online ? tr('web.hub.current_computer', { value: n.hostname || n.name }) : tr('web.hub.is_offline_waiting_to_reconnect', { value: n.name }))}"><i class="hub-dot ${n.online ? 'is-online' : 'is-offline'}"></i><span>${escapeHubText(n.name)}</span>${!n.online ? '<em>' + th('web.hub.offline_waiting_to_reconnect') + '</em>' : ''}</button>`);
    } else if (n.online) {
      pills.push(`<button type="button" class="hub-node-pill" data-hub-action="switch-node" data-node-id="${escapeHubText(n.id)}" title="${escapeHubText(tr('web.hub.switch_to_computer', { value: n.name }))}"><i class="hub-dot is-online"></i><span>${escapeHubText(n.name)}</span></button>`);
    } else {
      pills.push(`<button type="button" class="hub-node-pill is-offline" data-action="open-settings" data-tab="connection" title="${th('web.hub.offline_computer_manage_it_in_connection')}"><i class="hub-dot is-offline"></i><span>${escapeHubText(n.name)}</span><em>${th('web.hub.offline')}</em></button>`);
    }
  }
  return `<div class="hub-node-strip" role="tablist" aria-label="${th('web.hub.work_computers')}">${pills.join('')}</div>`;
}

export function renderNoOnlineNodesEmpty() {
  const current = activeNode();
  const otherOnline = onlineNodes().filter(n => n.id !== hub.activeNodeId);
  const offline = offlineNodes();

  if (current && !current.online) {
    return `<div class="hub-empty-online">
        <div class="hub-empty-card">
          <h2>${escapeHubText(tr('web.hub.waiting_for_to_come_online', { value: nodeLabel(current.id) }))}</h2>
          <p>${th('web.hub.the_selected_computer_is_offline_lite')}</p>
          ${otherOnline.length ? `<div class="hub-empty-switch-list">${otherOnline.map(n => `<button type="button" class="primary-button small-button" data-hub-action="switch-node" data-node-id="${escapeHubText(n.id)}">${escapeHubText(tr('web.hub.switch_to', { value: n.name }))}</button>`).join('')}</div>` : ''}
          <div class="hub-empty-actions">
            <button type="button" class="secondary-button" data-hub-action="refresh-nodes">${th('web.hub.check_again')}</button>
            <button type="button" class="secondary-button" data-action="open-settings" data-tab="connection">${th('web.hub.connection_settings')}</button>
            <button type="button" class="secondary-button" data-action="open-settings" data-tab="updates">${th('web.hub.update_lite_on_this_computer')}</button>
          </div>
        </div>
      </div>`;
  }

  return `<div class="hub-empty-online">
      <div class="hub-empty-card">
        <h2>${offline.length ? th('web.hub.linked_computers_are_offline') : th('web.hub.no_computers_linked_to_this_account')}</h2>
        <p>${offline.length
        ? th('web.hub.all_computers_are_offline_theyll_reconnect', { value: offline.length })
        : th('web.hub.sign_in_to_the_same_summon')}</p>
        ${offline.length ? `<div class="hub-empty-nodes">${offline.map(n => `<span class="hub-node-pill is-offline"><i class="hub-dot is-offline"></i>${escapeHubText(n.name)} ${th('web.hub.offline_suffix')}</span>`).join('')}</div>` : ''}
        <div class="hub-empty-actions">
          <button type="button" class="primary-button" data-hub-action="refresh-nodes">${th('web.hub.check_again')}</button>
          <button type="button" class="secondary-button" data-action="open-settings" data-tab="connection">${th('web.hub.account_and_connection_settings')}</button>
          <button type="button" class="secondary-button" data-action="open-settings" data-tab="updates">${th('web.hub.update_lite_on_this_computer')}</button>
        </div>
      </div>
    </div>`;
}

export function renderHubSettingsSection() {
  const online = onlineNodes();
  const isAdmin = hub.user?.role === 'admin';
  const accountCard = hub.authenticated && hub.user
    ? `<div class="settings-section">
          <h3 class="settings-group-label">${th('web.hub.hub_account_and_remote_access')}</h3>
          <div class="settings-card">
            <div class="settings-row">
              <div class="settings-row-copy">
                <strong>${escapeHubText(hub.user.displayName || hub.user.username)} <span class="settings-pill">${hub.user.role === 'admin' ? tr('web.hub.administrator') : tr('web.hub.member')}</span></strong>
                <small><i class="settings-status-dot ${hub.sseConnected ? 'is-ok' : 'is-warn'}" aria-hidden="true"></i>@${escapeHubText(hub.user.username)} · ${hub.sseConnected ? tr('web.hub.connected_to_the_live_hub_stream') : tr('web.hub.reconnecting_to_the_hub')}</small>
              </div>
              <div class="settings-row-actions">
                <button type="button" class="secondary-button small-button" data-hub-action="refresh-nodes">${th('web.hub.refresh_computers')}</button>
                <button type="button" class="secondary-button small-button" data-hub-action="logout">${th('protect.account.logout.trigger')}</button>
              </div>
            </div>
          </div>
        </div>`
    : `<div class="settings-section">
          <h3 class="settings-group-label">${th('web.hub.hub_account')}</h3>
          <div class="settings-card">
            <div class="settings-row">
              <div class="settings-row-copy">
                <strong>${th('web.hub.signed_out_of_the_hub')}</strong>
                <small>${th('web.hub.sign_in_to_access_your_remote')}</small>
              </div>
              <div class="settings-row-actions">
                <button type="button" class="primary-button small-button" data-hub-action="open-login">${th('web.hub.sign_in_register')}</button>
              </div>
            </div>
          </div>
        </div>`;

  const nodesCard = `<div class="settings-section">
      <div class="settings-group-head">
        <h3 class="settings-group-label">${tr('web.hub.remote_computers_of_online', { value: online.length, detail: hub.nodes.length })}</h3>
      </div>
      <div class="settings-card">
        ${hub.nodes.length ? hub.nodes.map(n => `<div class="settings-row">
          <div class="settings-row-copy">
            <strong><i class="hub-dot ${n.online ? 'is-online' : 'is-offline'}"></i> ${escapeHubText(n.name)}${n.id === hub.activeNodeId ? ` <span class="settings-pill">${n.online ? tr('web.hub.current_connection') : tr('web.hub.current_target_waiting')}</span>` : ''}</strong>
            <small>${n.online ? th('web.hub.online') : th('web.hub.offline')}${n.hostname ? ' · ' + escapeHubText(n.hostname) : ''}${n.platform && n.platform !== 'unknown' ? ' · ' + escapeHubText(n.platform) : ''}</small>
          </div>
          <div class="settings-row-actions">
            ${n.online && n.id !== hub.activeNodeId ? `<button type="button" class="secondary-button small-button" data-hub-action="switch-node" data-node-id="${escapeHubText(n.id)}">${th('web.hub.switch_to_this_computer')}</button>` : ''}
            <button type="button" class="text-button" data-hub-action="rename-node" data-node-id="${escapeHubText(n.id)}">${th('web.hub.rename')}</button>
            ${hub.authenticated ? `<button type="button" class="text-button danger-text" data-hub-action="delete-node" data-node-id="${escapeHubText(n.id)}">${th('web.hub.unlink')}</button>` : ''}
          </div>
        </div>`).join('') : '<div class="settings-row"><div class="settings-row-copy"><strong>' + th('web.hub.no_remote_computers_linked') + '</strong></div></div>'}
      </div>
    </div>`;

  const invitesCard = isAdmin ? `<div class="settings-section">
      <div class="settings-group-head">
        <h3 class="settings-group-label">${th('web.hub.trial_invites_admin')}</h3>
        <button type="button" class="primary-button small-button" data-hub-action="create-invite">${th('web.hub.create_invite_code')}</button>
      </div>
      <div class="settings-card">
        ${hub.invites.length ? hub.invites.slice(0, 15).map(inv => {
        const exhausted = inv.revoked || inv.used_count >= inv.max_uses;
        return `<div class="settings-row">
            <div class="settings-row-copy">
              <strong><code>${escapeHubText(inv.code)}</code> <span class="settings-pill">${inv.used_count}/${inv.max_uses}</span>${exhausted ? ' <span class="settings-pill">' + th('web.hub.expired') + '</span>' : ''}</strong>
              <small>${escapeHubText(inv.note || tr('web.hub.standard_trial_invite'))}</small>
            </div>
            <div class="settings-row-actions">
              ${!exhausted ? `<button type="button" class="secondary-button small-button" data-hub-action="copy-invite" data-code="${escapeHubText(inv.code)}">${th('web.hub.copy')}</button>` : ''}
              ${!inv.revoked ? `<button type="button" class="text-button danger-text" data-hub-action="revoke-invite" data-code="${escapeHubText(inv.code)}">${th('web.hub.revoke')}</button>` : ''}
            </div>
          </div>`;
      }).join('') : '<div class="settings-row"><div class="settings-row-copy"><strong>' + th('web.hub.use_create_invite_code_above_to') + '</strong></div></div>'}
      </div>
    </div>` : '';

  return accountCard + nodesCard + invitesCard;
}
