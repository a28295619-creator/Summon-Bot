import { onI18nChange, refreshLanguageMarkup, t as tr, translatedHtml as th } from '../app/i18n.js';
import { esc } from './connection.js';

function describe(engine) {
  if (!engine.installed && !engine.available) return [tr('web.setup.not_detected'), tr('web.setup.install_and_sign_in_to_this')];
  if (!engine.enabled) return [tr('web.setup.not_enabled'), tr('web.setup.tool_detected_enable_it_to_let')];
  if (engine.stamina?.state === 'needs_auth') return [tr('web.setup.sign_in_needed'), tr('web.setup.authorize_in_the_tool_and_scan')];
  if (engine.stamina?.primaryPercent === 0) return [tr('web.setup.no_quota_left'), tr('web.setup.wait_for_quota_to_reset_or')];
  if (engine.available) return [tr('web.setup.available'), tr('web.setup.tool_found_sign_in_and_quota')];
  return [tr('web.updates.awaiting_confirmation'), tr('web.setup.check_installation_and_setup_under_models')];
}

function engineRow(engine) {
  const [label, help] = describe(engine);
  const logo = window.SummonModelIcons.svg({ role: 'executor', id: engine.id, kind: engine.id }, 25);
  const enable = engine.installed && !engine.enabled;
  return `<div class="story-service">
    <i data-brand>${logo}</i>
    <div><strong>${esc(engine.name)}</strong><p>${esc(help)}</p></div>
    ${
      enable
        ? `<button type="button" data-ob-action="enable" data-id="${esc(engine.id)}">${th('web.model.enable')}</button>`
        : `<span class="${engine.available && engine.enabled && engine.stamina?.state !== 'needs_auth' && engine.stamina?.primaryPercent !== 0 ? 'story-ok' : 'engine-status'}">${esc(label)}</span>`
    }
  </div>`;
}

export function mountEngines(guide, { api, connection }) {
  const panel = guide.querySelector('.story-ready');
  const list = panel.querySelector('[data-ob-engines]');
  const reload = panel.querySelector('[data-ob-action="refresh-engines"]');
  const logo = window.SummonModelIcons.svg(connection, 25);
  const connectionMarkup = () => `<div class="story-service">
    <i data-brand>${logo}</i>
    <div><strong>${esc(connection.name)} · ${esc(connection.model)}</strong>
    <p>${connection.vision?.status === 'supported' ? tr('web.setup.chat_and_image_checks_passed') : tr('web.setup.using_an_existing_connection_on_this')}</p></div>
    <span class="story-ok">${th('web.setup.main_model')}</span></div>`;
  panel.querySelector('[data-connection]').innerHTML = connectionMarkup();
  let closed = false;
  let listMarkup = () => '';
  const unlisten = onI18nChange(() => {
    refreshLanguageMarkup(panel.querySelector('[data-connection]'), connectionMarkup());
    refreshLanguageMarkup(list, listMarkup());
  });
  async function refresh(enableId) {
    if (closed || reload.disabled) return;
    reload.disabled = true;
    listMarkup = () => '<div class="ob-status"><span class="ob-spinner"></span>' + th('web.setup.loading_local_work_engines') + '</div>';
    list.innerHTML = listMarkup();
    try {
      if (enableId) await api('/api/engines/' + encodeURIComponent(enableId), 'PATCH', { enabled: true });
      if (closed) return;
      const { items } = await api('/api/engines');
      if (closed) return;
      const sorted = items.toSorted(
        (a, b) => Number(b.available) - Number(a.available) || Number(b.installed) - Number(a.installed),
      );
      const initial = sorted.filter((x) => x.installed || x.available);
      if (!initial.length) initial.push(...sorted.filter((x) => ['agy', 'claude-code'].includes(x.id)));
      const others = sorted.filter((x) => !initial.includes(x));
      listMarkup = () =>
        (initial.length
          ? `<div class="story-route-box">${initial.map(engineRow).join('')}</div>`
          : '<p>' + th('web.setup.no_work_engines_available_you_can') + '</p>') +
        (others.length
          ? `<details class="story-checklist"><summary>${th('web.setup.other_work_engines', { value: others.length })}</summary><section class="story-route-box">${others.map(engineRow).join('')}</section></details>`
          : '');
      list.innerHTML = listMarkup();
    } catch {
      if (closed) return;
      listMarkup = () => '<p class="ob-status is-error">' + th('web.setup.cant_check_engines_scan_again_or') + '</p>';
      list.innerHTML = listMarkup();
    } finally {
      reload.disabled = false;
    }
  }
  function click(event) {
    const button = event.target.closest('[data-ob-action]');
    if (!button) return;
    const { obAction, id } = button.dataset;
    if (obAction === 'refresh-engines') void refresh();
    if (obAction === 'enable') void refresh(id);
  }
  panel.addEventListener('click', click);
  reload.disabled = false;
  void refresh();
  return () => {
    closed = true;
    unlisten();
    panel.removeEventListener('click', click);
    list.replaceChildren();
  };
}
