import { mountConnection, currentModel } from './onboarding/connection.js';
import { mountEngines } from './onboarding/engines.js';
import { wordmarkFace } from './summon-brand.js';
import { SUMMON_HUB_ROOM_ID as SUMMON_ROOM_ID, roomPath } from './app/state.js';

let callbacks;
let session = null;
let replaying = false;
let dismissed = false;
let pendingWelcome = false;
let welcoming = null;
const local = () => !window.SummonHub?.state?.mode || window.SummonHub.state.mode === 'local';

function finishWelcome() {
  if (welcoming) return welcoming;
  if (!pendingWelcome || !local()) return Promise.resolve();
  pendingWelcome = false;
  welcoming = callbacks.api('/api/onboarding/finish', 'POST', {})
    .catch(() => callbacks.toast('暂时无法载入欢迎消息，你可以直接开始聊天。', true))
    .finally(() => { welcoming = null; });
  return welcoming;
}

function close(enter = true) {
  const current = session;
  if (!current) return;
  session = null;
  dismissed = true;
  current.unmount();
  current.root.remove();
  document.removeEventListener('keydown', escapeGuide, true);
  document.querySelector('.app-shell').inert = false;
  document.documentElement.classList.remove('desktop-onboarding-window');
  const url = new URL(location.href);
  if (url.searchParams.has('onboarding_window') || url.searchParams.has('onboarding')) {
    url.searchParams.delete('onboarding_window');
    url.searchParams.delete('onboarding');
    history.replaceState(null, '', url);
  }
  if (enter) void finishWelcome().then(() => callbacks.onEnterHub())
    .catch(() => callbacks.toast('主群暂时无法加载，请重新连接。', true));
}

function escapeGuide(event) {
  if (event.key !== 'Escape' || event.isComposing) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (window.SummonHub?.state?.authScreenOpen) {
    window.SummonHub.closeAuthOverlay();
    return;
  }
  close();
}

function makeSession({ setup = false } = {}) {
  const root = document.createElement('div');
  root.id = 'summon-onboarding-root';
  root.className = 'ob-guide';
  document.querySelector('.app-shell').inert = true;
  document.body.append(root);
  document.addEventListener('keydown', escapeGuide, true);
  let release = null;
  let catalog = null,
    connection = null;
  let panel = null;
  let requested = false;
  const { api } = callbacks;
  const alive = () => session === current;
  function unmount() {
    release?.();
    release = null;
  }
  function acceptCatalog(next) {
    catalog = next;
    const model = currentModel(next);
    connection = model ? { kind: model.kind, chat_capabilities: null } : null;
    const captured = connection;
    if (!captured) return;
    void api(roomPath(SUMMON_ROOM_ID) + '/speed')
      .then((speed) => {
        if (!alive() || captured !== connection) return;
        // No account IDs, usage, model names or billing details enter lesson data.
        const tiers = speed?.chat_capabilities?.tiers;
        captured.chat_capabilities = tiers
          ? {
              tiers: Object.fromEntries(
                ['fast', 'ultrafast'].map((key) => [
                  key,
                  { status: tiers[key]?.status === 'supported' ? 'supported' : 'unsupported' },
                ]),
              ),
            }
          : null;
        panel?.updateSpeed();
      })
      .catch(() => {}); // No verified tier means no acceleration lesson.
  }
  async function readSettings() {
    if (requested || !local()) return;
    requested = true;
    try {
      const next = await api('/api/model-settings');
      if (alive() && !catalog) acceptCatalog(next);
    } catch {
      requested = false;
    }
  }
  function connected(next, init) {
    if (!alive()) return;
    if (init?.welcomePending) pendingWelcome = true;
    acceptCatalog(next);
    if (panel) panel.connected();
    else close();
  }
  function mount(section, guide) {
    unmount();
    if (!local()) {
      const provider = guide.querySelector('.story-provider');
      provider.innerHTML = '<p class="ob-status">请在运行 Summon 的电脑上接入主模型。这里可以先体验示例。</p>';
      return;
    }
    if (section === 'ready' && currentModel(catalog)) {
      release = mountEngines(guide, { api, connection: currentModel(catalog) });
      return;
    }
    release = mountConnection(guide.querySelector('.story-provider'), {
      api,
      catalog,
      desktop: true,
      onConnected: connected,
      onBack: connected,
    });
  }
  const current = {
    root,
    readSettings,
    unmount,
    attach(frame) {
      const host = Object.freeze({
        setup,
        connection: () => connection,
        signedIn: () => Boolean(window.SummonHub?.state?.authenticated),
        visitSite() {
          if (alive()) window.open('https://summon.jiayan.ink/?lang=zh', '_blank', 'noopener,noreferrer');
        },
        mount,
        unmount,
        drag: () => window.SummonDesktop?.startDragging?.(),
        maximize: () => window.SummonDesktop?.toggleMaximize?.(),
        exit: () => {
          if (alive()) close();
        },
      });
      panel = frame.contentWindow.startSummonGuide(host);
    },
    form() {
      unmount();
      root.className = 'ob-root is-ready';
      root.innerHTML = '<main class="ob-stage" role="dialog" aria-modal="true" aria-label="接入 AI"></main>';
      release = mountConnection(root.firstChild, { api, catalog, onConnected: connected, onBack: () => close() });
    },
  };
  return current;
}

// This document ships with the desktop client. It shares styles and renderers,
// but loads no app entry, live session, service API or canvas content.
function mountGuide(current) {
  const { root } = current;
  root.innerHTML =
    '<div class="ob-guide-loading" role="status"><span class="ob-spinner"></span>正在打开使用指南<button class="ob-secondary-btn" type="button">回到主群</button></div>';
  root.querySelector('button').onclick = () => close();
  const frame = document.createElement('iframe');
  frame.dataset.summonGuide = '';
  frame.title = 'Summon Bot 使用指南';
  frame.style.visibility = 'hidden';
  root.append(frame);
  const doc = frame.contentDocument;
  const html = doc.documentElement;
  html.lang = 'zh-CN';
  html.dataset.brandShape = wordmarkFace.shape;
  html.dataset.brandPalette = wordmarkFace.id;
  html.classList.add(document.documentElement.classList.contains('is-mac') ? 'is-mac' : 'is-win');
  function syncInsets() {
    const parent = getComputedStyle(document.documentElement);
    const zoom = parseFloat(parent.getPropertyValue('--ui-zoom')) || 1;
    html.classList.toggle('dark', document.documentElement.classList.contains('dark'));
    html.style.setProperty('--ui-zoom', zoom);
    html.style.setProperty('--ui-font-scale', parent.getPropertyValue('--ui-font-scale') || '1');
    html.style.setProperty('--ui-vw', 100 / zoom + 'vw');
    html.style.setProperty('--ui-vh', 100 / zoom + 'dvh');
    for (const side of ['left', 'right']) {
      const inset = parseFloat(parent.getPropertyValue('--window-controls-' + side));
      const fallback = html.classList.contains('is-win') ? (side === 'right' ? 144 : 0) : side === 'left' ? 78 : 0;
      html.style.setProperty('--guide-' + side, (Number.isFinite(inset) ? inset : fallback) / zoom + 'px');
    }
  }
  syncInsets();
  doc.head.innerHTML = `<meta charset="utf-8"><meta name="color-scheme" content="light dark">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; base-uri 'none'; form-action 'none'">`;
  for (const style of document.head.querySelectorAll('link[rel="stylesheet"]'))
    doc.head.append(doc.importNode(style, true));
  const css = doc.createElement('link');
  css.rel = 'stylesheet';
  css.href = '/onboarding/guide.css';
  doc.head.append(css);
  doc.body.innerHTML = `<div class="app-shell mobile-room"><aside id="contact-sidebar" class="contact-sidebar" aria-label="示例群聊"></aside>
      <div class="workspace"><main id="main-content" class="main-content"></main></div></div><div id="toasts" class="toasts"></div>`;
  const sprite = document.querySelector('body > svg:has([id^="ai-"])');
  if (sprite) doc.body.prepend(doc.importNode(sprite, true));
  const script = doc.createElement('script');
  script.type = 'module';
  script.src = '/onboarding/guide.js';
  const error = () => {
    if (session !== current) return;
    current.unmount();
    root.innerHTML =
      '<div class="ob-guide-loading" role="alert">使用指南暂时无法载入。<button class="ob-secondary-btn" type="button" data-retry>重试</button><button type="button" class="ob-primary-btn" data-home>回到主群</button></div>';
    root.querySelector('[data-retry]').onclick = () => mountGuide(current);
    root.querySelector('[data-home]').onclick = () => close();
  };
  script.onerror = error;
  script.onload = () => {
    if (session !== current || !frame.isConnected) return;
    try {
      syncInsets();
      current.attach(frame);
      root.querySelector('.ob-guide-loading')?.remove();
      frame.style.visibility = '';
      frame.focus();
    } catch (reason) {
      console.error('Could not start onboarding', reason);
      error();
    }
  };
  doc.body.append(script);
}

function open(options = {}) {
  if (session || !callbacks) return;
  const current = (session = makeSession(options));
  if (window.SummonDesktop) {
    document.documentElement.classList.add('desktop-onboarding-window');
    mountGuide(current);
    if (!options.startup) void current.readSettings();
  } else current.form();
}
async function startPreview(options = {}) {
  if (session || replaying) return;
  // Direct access to AI setup stays fast. Startup plays its own native intro.
  if (!options.setup && window.SummonDesktop?.previewDesktopIntro) {
    replaying = true;
    try {
      await window.SummonDesktop.previewDesktopIntro();
    } catch (error) {
      console.warn('Unable to play the desktop intro', error);
    } finally {
      replaying = false;
    }
  }
  open(options);
}
function syncState(state) {
  if (!local()) {
    if (session && !window.SummonDesktop) close(false);
    return;
  }
  if (!state) return;
  // Recover a pending first visit if the desktop closed during the guide.
  if (state.welcomePending && !welcoming) {
    pendingWelcome = true;
    if (!session) void finishWelcome();
  }
  if (!session && !replaying && !dismissed && state.status === 'awaiting_model' && !state.hasActiveModel) open();
  if (session && window.SummonDesktop) void session.readSettings();
}
window.SummonOnboarding = Object.freeze({
  bind(value) {
    callbacks = value;
  },
  preopen() {
    open({ startup: true });
  },
  syncState,
  startPreview,
  isActive: () => Boolean(session),
  SUMMON_ROOM_ID,
});
