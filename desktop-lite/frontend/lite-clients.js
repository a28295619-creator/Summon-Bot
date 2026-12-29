import { currentLocale, onI18nChange, t as tr, translatedHtml as th } from './app/i18n.js';
(() => {
  'use strict';

  const scope = window.SummonLiteScope;
  const running = new Set(['checking', 'downloading', 'verifying', 'confirming', 'installing']);
  const label = value => value?.version && value.buildNumber ? `v${value.version} (${value.buildNumber})` : tr('web.updates.version_unavailable');
  let state = { current: window.SummonLite, phase: 'idle' };
  let timer, busy = false, lock = null, error = '';

  let lockMessage;
  function blockEditing(message) {
    lockMessage = message;
    if (!lock) {
      scope.setInstalling(true);
      lock = document.createElement('dialog');
      lock.className = 'lite-update-lock';
      lock.setAttribute('aria-label', tr('web.hub.update_lite_on_this_computer'));
      lock.innerHTML = '<strong>' + th('web.updates.update_summon_bot_lite_here') + '</strong><p role="status"></p>';
      lock.addEventListener('cancel', event => event.preventDefault());
      document.body.appendChild(lock);
      lock.showModal();
    }
    lock.querySelector('p').textContent = message();
  }

  function unlock() {
    if (!lock) return;
    lock.close();
    lock.remove();
    lock = null;
    scope.setInstalling(false);
  }

  function draw() {
    const host = document.getElementById('client-release-content');
    if (!host) return;
    if (!host.querySelector('.lite-update-card')) {
      host.innerHTML = `<section class="client-update-card lite-update-card" aria-label="${th('web.updates.local_lite_update')}">
        <div>
          <strong></strong>
          <p>${th('web.updates.only_lite_on_this_computer_will')}</p>
          <p data-result role="status" aria-live="polite"></p>
          <progress aria-label="${th('web.updates.installer_download_progress')}" hidden></progress>
          <p role="alert" hidden></p>
        </div>
        <div class="client-update-actions"><button type="button" class="primary-button small-button"></button></div>
      </section>`;
      host.querySelector('button').addEventListener('click', () => void run(host.querySelector('button').dataset.operation));
    }
    const { current, target, phase, received = 0, size = 0, message } = state;
    const next = label(target);
    const percent = size ? Math.floor(received / size * 100) : 0;
    const copy = {
      idle: tr('web.updates.check_official_releases_on_github'), checking: tr('web.updates.checking_for_updates'), latest: tr('web.updates.up_to_date'),
      available: tr('web.updates.new_version_mb', { value: next, detail: (size / 1048576).toLocaleString(currentLocale(), { maximumFractionDigits: 1 }) }),
      downloading: tr('web.updates.downloading', { value: next, detail: percent }), verifying: tr('web.updates.verifying_installer'),
      ready: tr('web.updates.verified_ready_to_install', { value: next }), confirming: tr('web.updates.waiting_for_approval_to_install', { value: next }), installing: tr('web.updates.preparing_to_install', { value: next }),
      installed: tr('web.updates.updated_to', { value: label(current) }), failed: '',
    };
    const actions = {
      available: ['download', tr('web.updates.download_update')], ready: ['install', tr('web.updates.install_and_restart')], failed: ['check', tr('web.updates.retry')],
      checking: ['', tr('web.updates.checking')], downloading: ['', tr('web.updates.downloading_detail')], verifying: ['', tr('web.updates.verifying')],
      confirming: ['', tr('web.updates.awaiting_confirmation')], installing: ['', tr('web.updates.preparing')],
    };
    const [operation, title] = actions[phase] || ['check', tr('web.hub.check_for_updates')];
    host.querySelector('strong').textContent = 'Summon Bot Lite ' + label(current);
    const result = host.querySelector('[data-result]');
    if (result.textContent !== copy[phase]) result.textContent = copy[phase] || '';
    const alert = host.querySelector('[role=alert]');
    alert.textContent = error || message || '';
    alert.hidden = !alert.textContent;
    const progress = host.querySelector('progress');
    progress.hidden = phase !== 'downloading';
    progress.max = size || 1;
    progress.value = received;
    const button = host.querySelector('button');
    button.textContent = title;
    button.dataset.operation = operation;
    button.disabled = busy || !operation || !current;
  }

  async function request(operation) {
    const response = await fetch('/lite/update/' + operation, {
      method: 'POST', headers: { 'X-Summon-Lite-Update': '1' },
      credentials: 'same-origin', cache: 'no-store', redirect: 'error',
    });
    if (!response.ok) throw Object.assign(new Error(), { rejected: true });
    return response.json();
  }

  async function run(operation = 'state') {
    if (busy || !operation || scope.isFreezing()) return;
    clearTimeout(timer);
    busy = true;
    error = '';
    draw();
    let submitted = false;
    try {
      if (operation === 'install') {
        blockEditing(() => tr('web.updates.saving_drafts_attachments_and_reply_targets'));
        try { await window.SummonLiteCommitSession(); }
        catch (reason) {
          error = reason.message || tr('web.updates.couldnt_save_drafts_try_again_later');
          unlock();
          return;
        }
        blockEditing(() => tr('web.updates.confirm_the_version_in_the_system'));
      }
      submitted = true;
      state = await request(operation);
      if (state.phase === 'confirming') blockEditing(() => tr('web.updates.confirm_installation_of_in_the_system', { value: label(state.target) }));
      else if (state.phase === 'installing') blockEditing(() => tr('web.updates.checking_the_release_and_preparing_to'));
      else unlock();
    } catch (reason) {
      error = tr('web.updates.cant_read_local_update_status_try');
      if (lock && submitted && !reason.rejected) blockEditing(() => tr('web.updates.rechecking_installation_status'));
      else unlock();
    } finally {
      busy = false;
      draw();
      if (lock || (running.has(state.phase) && document.querySelector('#modal[open] #client-release-content'))) {
        timer = setTimeout(() => void run(), error ? 2000 : 600);
      }
    }
  }

  function mount() {
    draw();
    void run();
  }
  const open = () => window.SummonOpenSettings('updates');
  onI18nChange(() => {
    document.querySelector('#client-release-content .lite-update-card')?.remove();
    draw();
    if (lock) {
      lock.setAttribute('aria-label', tr('web.hub.update_lite_on_this_computer'));
      lock.querySelector('strong').textContent = tr('web.updates.update_summon_bot_lite_here');
      blockEditing(lockMessage);
    }
  });
  window.SummonClients = Object.freeze({ open, mount, check: open, install: open, getDesktopUpdate: () => null });
  // A node switch reloads this document, but the native task belongs to the process.
  void run();
})();
