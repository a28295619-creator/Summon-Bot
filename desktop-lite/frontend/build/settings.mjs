import { replaceExactOnce, replaceSection } from './transform.mjs';

export function renderSettings(code, label) {
  let out = code;
  const swap = (step, from, to) => { out = replaceExactOnce(out, label, step, from, to); };
  const key = (from, to) => swap(from, `t('${from}')`, `t('web.lite.${to}')`);
  swap('account-host-label', 'const hostLabel = location.host || location.origin;', "const hostLabel = 'Summon Bot Lite';");
  swap('pinned-node', 'const online = hub?.onlineNodes?.() || [];', `const connected = hub?.onlineNodes?.() || [];
  const pinned = hub?.activeNode?.();
  const online = pinned && !pinned.online ? [pinned, ...connected] : connected;`);
  key('web.settings.node_selector_label', 'choose');
  key('web.settings.node_selector_a11y', 'switch');
  swap('disable-offline', 'value="${esc(n.id)}"', 'value="${esc(n.id)}" ${n.online ? "" : "disabled"}');
  swap('offline-suffix', "n.isLocal ? esc(t('connection.local_suffix'))", "!n.online ? ' · ' + esc(t('web.hub.offline_waiting_to_reconnect'))");
  out = replaceSection(out, label, 'remote-instance',
    '  const isDesktop = Boolean(window.SummonDesktop?.openConnectionSettings);',
    '  const workspaces = state.workspaces', `  const remote = window.SummonHub?.activeNode?.();
  const target = remote ? remote.name || remote.hostname || t('web.hub.remote_computer') : t('web.lite.unselected');
  const status = !remote ? 'waiting' : !remote.online ? 'offline' : connected ? 'live' : 'syncing';
`);
  out = replaceSection(out, label, 'remote-status', '            <strong>${esc(isDesktop ?', '\n          </div>',
    '            <strong>${esc(target)}</strong>\n            <small><i class="settings-status-dot ${connected ? "is-ok" : "is-warn"}" aria-hidden="true"></i>${esc(t("web.lite." + status))}</small>');
  key('web.settings.instance_section', 'target');
  key('connection.vault', 'vault');
  key('web.settings.vault_title', 'vault_title');
  key('web.settings.vault_desc', 'vault_desc');
  key('connection.workspaces', 'workspace');
  key('web.settings.workspaces_add', 'add');
  key('web.settings.workspaces_empty_title', 'empty');
  key('web.settings.workspaces_empty_desc', 'path');
  swap('disable-vault', 'data-secret-tab="vault">', 'data-secret-tab="vault" ${!ui.protocolReady ? "disabled" : ""}>');
  swap('disable-registration', 'data-action="edit-workspace">', 'data-action="edit-workspace" ${!ui.protocolReady ? "disabled" : ""}>');
  swap('local-update', "t('update.section_title')", "t('web.updates.local_lite_update')");
  key('web.settings.web_ui_section', 'diagnostics');
  out = replaceSection(out, label, 'omit-web-reload', '      <div class="settings-row" data-web-reload>', '      <div class="settings-row">', '');
  swap('omit-desktop-intro', '      renderOnboardingSettings(),\n', '');
  return out;
}

export function brandTitle(code, label) {
  let out = replaceExactOnce(code, label, 'lite-confirm-title', "t('web.title.pending_confirm')", "t('web.lite.pending_confirm')");
  out = replaceExactOnce(out, label, 'lite-reply-title', "t('web.title.pending_reply')", "t('web.lite.pending_reply')");
  return replaceExactOnce(out, label, 'lite-title', " : 'Summon Bot';", " : 'Summon Bot Lite';");
}
