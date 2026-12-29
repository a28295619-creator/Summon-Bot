import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';

const equal = (a, b) => typeof a === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b)
  && timingSafeEqual(Buffer.from(a), Buffer.from(b));

function loadAuthShellI18n() {
  const meta = JSON.parse(readFileSync(new URL('../frontend/i18n/meta.json', import.meta.url), 'utf8'));
  const tables = Object.fromEntries(meta.tables.map(({ id, file }) => [
    id, JSON.parse(readFileSync(new URL('../frontend/i18n/' + file, import.meta.url), 'utf8')),
  ]));
  const entries = Object.assign(Object.create(null), ...Object.values(tables));
  const groups = new Map();
  const keyGroups = new Map();
  function addProtectedKey(group, key) {
    if (!groups.has(group)) groups.set(group, new Set());
    groups.get(group).add(key);
    keyGroups.set(key, group);
  }
  for (const [group, def] of Object.entries(meta.protectedGroups || {})) {
    for (const key of def.keys || []) addProtectedKey(group, key);
  }
  for (const [key, entry] of Object.entries(entries)) {
    const group = typeof entry.protected === 'string' && entry.protected.trim();
    if (group) addProtectedKey(group, key);
  }
  const locales = meta.locales.map(({ id, nativeName }) => ({ id, nativeName }));
  const pick = (key, loc) => {
    const entry = entries[key];
    const keys = groups.get(keyGroups.get(key));
    if (keys) for (const name of keys) if (!entries[name]?.[loc]?.trim()) return entry.en;
    return entry[loc] || entry.en;
  };
  const strings = {};
  for (const { id } of locales) {
    strings[id] = {
      title: pick('web.auth_shell.page_title', id),
      desc: pick('web.auth_shell.description', id),
      placeholder: pick('web.auth_shell.token_placeholder', id),
      submit: pick('web.auth_shell.submit', id),
      rateLimited: pick('web.auth_shell.rate_limited', id),
      invalidToken: pick('web.auth_shell.invalid_token', id),
      connectFailed: pick('web.auth_shell.connect_failed', id),
      followSystem: pick('protect.lang.follow_system', id),
      langLabel: pick('protect.lang.a11y_open', id),
      saveFailed: pick('web.lang.error_save_failed', id),
    };
  }
  return JSON.stringify({ globe: meta.globeSymbol || '🌐', locales, strings }).replace(/</g, '\\u003c');
}

const AUTH_SHELL_I18N_JSON = loadAuthShellI18n();

// The token gate precedes static asset access. Keep its script self-contained under the nonce.
function runAuthShell(catalog) {
  const sel = document.getElementById('lang-select');
  const form = document.querySelector('form');
  const input = document.getElementById('token-input');
  const button = document.getElementById('submit-btn');
  const message = document.getElementById('message');
  let base = { mode: 'system' };
  let fault = '';
  let generation = 0;
  try {
    const theme = localStorage.getItem('summon:theme:v1');
    if (theme === 'dark' || theme === 'light') document.documentElement.classList.add(theme);
    localStorage.removeItem('summon:lang-scope:v1');
  } catch {}

  function matchSingleLocaleTag(rawTag) {
    if (typeof rawTag !== 'string') return null;
    const base = rawTag.trim().split(/[.@]/)[0].trim();
    if (!base) return null;
    const parts = base.replace(/_/g, '-').split('-').filter(Boolean);
    if (!parts.length) return null;
    const lang = parts[0].toLowerCase();
    if (lang === 'en') return 'en';
    if (lang === 'ja') return 'ja';
    if (lang === 'ko') return 'ko';
    if (lang !== 'zh') return null;
  
    let script = null;
    let region = null;
    for (let i = 1; i < parts.length; i += 1) {
      const sub = parts[i];
      if (sub.length === 1) break;
      if (!script && sub.length === 4 && /^[A-Za-z]{4}$/.test(sub)) {
        script = sub.toLowerCase();
        continue;
      }
      if (!region && (/^[A-Za-z]{2}$/.test(sub) || /^\d{3}$/.test(sub))) {
        region = sub.toUpperCase();
      }
    }
    if (script) {
      return script === 'hans' ? 'zh-Hans' : null;
    }
    if (region === 'CN' || region === 'SG' || region === 'MY') {
      return 'zh-Hans';
    }
    return null;
  }

  function render() {
    const devices = navigator.languages?.length ? navigator.languages : [navigator.language];
    const chosen = base.mode === 'builtin' && catalog.locales.some(it => it.id === base.locale);
    const locale = chosen ? base.locale : devices.map(matchSingleLocaleTag).find(Boolean) || 'en';
    const ui = catalog.strings[locale];
    document.documentElement.lang = locale;
    document.title = ui.title;
    document.getElementById('desc').textContent = ui.desc;
    input.placeholder = ui.placeholder;
    input.setAttribute('aria-label', ui.placeholder);
    button.textContent = ui.submit;
    sel.setAttribute('aria-label', ui.langLabel);
    sel.replaceChildren(new Option(catalog.globe + ' ' + ui.followSystem, 'system'));
    for (const { id, nativeName } of catalog.locales) sel.add(new Option(catalog.globe + ' ' + nativeName, id));
    sel.value = chosen ? locale : 'system';
    message.textContent = fault ? ui[fault] : '';
    document.body.hidden = false;
  }

  function languageStore(choice) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open('summon-ui-language-v1', 1);
      open.onupgradeneeded = () => {
        if (!open.result.objectStoreNames.contains('state')) open.result.createObjectStore('state');
      };
      open.onerror = () => reject(open.error);
      open.onblocked = () => {
        open.onsuccess = () => open.result.close();
        reject(new Error('IndexedDB blocked'));
      };
      open.onsuccess = () => {
        const db = open.result;
        try {
          const tx = db.transaction('state', choice ? 'readwrite' : 'readonly');
          const store = tx.objectStore('state');
          const read = store.get('store');
          tx.onabort = () => reject(tx.error);
          tx.oncomplete = () => resolve(choice || read.result?.base || { mode: 'system' });
          read.onsuccess = () => {
            if (!choice) return;
            const current = read.result || { epoch: 0, personalPacks: {}, lastScope: '' };
            store.put({ ...current, epoch: (current.epoch || 0) + 1, base: choice }, 'store');
          };
        } catch (err) { reject(err); } finally { db.close(); }
      };
    });
  }

  sel.onchange = async () => {
    const choice = sel.value === 'system' ? { mode: 'system' } : { mode: 'builtin', locale: sel.value };
    generation += 1;
    sel.disabled = true;
    try {
      base = await languageStore(choice);
      if (fault === 'saveFailed') fault = '';
    } catch { fault = 'saveFailed'; }
    sel.disabled = false;
    render();
  };
  window.addEventListener('languagechange', render);
  form.onsubmit = async event => {
    event.preventDefault();
    button.disabled = true;
    fault = '';
    message.textContent = '';
    try {
      const response = await fetch('/auth/session', {
        method: 'POST', headers: { Authorization: 'Bearer ' + input.value.trim() },
      });
      if (response.ok) { location.reload(); return; }
      fault = response.status === 429 ? 'rateLimited' : 'invalidToken';
    } catch { fault = 'connectFailed'; }
    finally {
      button.disabled = false;
      render();
    }
  };
  languageStore().then(initial => { if (!generation) base = initial; }).catch(() => {}).finally(render);
}

function renderAuthShellHtml(nonce) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Summon Bot</title><style nonce="${nonce}">:root{color-scheme:light dark;--bg:#f6f7fb;--fg:#16181d;--muted:#586070;--card:#ffffff;--border:#d8dce6;--btn:#16181d;--btn-fg:#ffffff}@media(prefers-color-scheme:dark){:root{--bg:#0b0c10;--fg:#f1f3f8;--muted:#9aa2b2;--card:#14161d;--border:#2a2e3b;--btn:#f1f3f8;--btn-fg:#0b0c10}}html.dark{--bg:#0b0c10;--fg:#f1f3f8;--muted:#9aa2b2;--card:#14161d;--border:#2a2e3b;--btn:#f1f3f8;--btn-fg:#0b0c10}html.light{--bg:#f6f7fb;--fg:#16181d;--muted:#586070;--card:#ffffff;--border:#d8dce6;--btn:#16181d;--btn-fg:#ffffff}body{font:16px system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--fg);margin:10vh auto;padding:24px;max-width:400px}.bar{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:8px}h1{font-size:24px;margin:0}select{font:14px inherit;padding:6px 10px;border-radius:8px;border:1px solid var(--border);background:var(--card);color:var(--fg);cursor:pointer;max-width:190px}input,button{box-sizing:border-box;width:100%;padding:14px;margin:10px 0;font:inherit;border-radius:10px}input{border:1px solid var(--border);background:var(--card);color:var(--fg)}button{cursor:pointer;border:none;background:var(--btn);color:var(--btn-fg);font-weight:600}button:disabled{opacity:.6;cursor:default}p{line-height:1.6;color:var(--muted)}#message{color:var(--fg);min-height:1.6em}</style>
<body hidden>
  <div class="bar"><h1>Summon Bot</h1><select id="lang-select"></select></div>
  <p id="desc"></p>
  <form><input id="token-input" type="password" autocomplete="current-password" required><button id="submit-btn"></button></form>
  <p id="message" role="status"></p>
  <script nonce="${nonce}">(${runAuthShell.toString()})(${AUTH_SHELL_I18N_JSON});</script>
</body></html>`;
}

// Do not trust forwarded IP headers: the public tunnel and local callers share this listener.
export function createWebAuth(token) {
  if (typeof token !== 'string' || token.length < 43) throw new Error('web.accessToken must contain at least 43 characters');
  const failures = new Map();
  const lifetime = 30 * 86400000;
  const sign = value => createHmac('sha256', token).update(`summon-web-session:${value}`).digest('base64url');
  const issue = now => {
    const value = `${now + lifetime}.${randomBytes(32).toString('base64url')}`;
    return `${value}.${sign(value)}`;
  };
  const expiresAt = cookie => {
    if (!cookie || cookie.length > 160) return 0;
    const parts = cookie.split('.');
    if (parts.length !== 3 || !/^\d{13}$/.test(parts[0]) || !/^[A-Za-z0-9_-]{43}$/.test(parts[1])) return 0;
    return equal(parts[2], sign(`${parts[0]}.${parts[1]}`)) ? Number(parts[0]) : 0;
  };
  let globalWindow = 0, globalCount = 0;
  return (req, res, url, requestOrigin, { page = false } = {}) => {
    const now = Date.now();
    const secure = requestOrigin.startsWith('https:');
    const port = new URL(requestOrigin).port || '80';
    // Browser cookies are scoped to the host, so different local ports need distinct names.
    const localCookie = port === '8787' ? 'summon_local_session' : 'summon_local_session_' + port;
    const cookieName = secure ? '__Host-summon_session' : localCookie;
    const cookie = (req.headers.cookie || '').split(';').map(v => v.trim()).find(v => v.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
    const setSession = () => res.setHeader('Set-Cookie', `${cookieName}=${issue(now)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000${secure ? '; Secure' : ''}`);
    const bearer = equal(req.headers.authorization, `Bearer ${token}`);
    const expiry = expiresAt(cookie);
    const session = expiry > now && expiry <= now + lifetime;
    const login = url.pathname === '/auth/session' && req.method === 'POST';
    const send = (status, value, headers = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff', ...headers });
      res.end(JSON.stringify(value));
    };
    if (login && bearer) {
      setSession();
      send(200, { authenticated: true });
      return false;
    }
    if (!login && (bearer || (!req.headers.authorization && session))) {
      if (session && expiry - now < lifetime - 86400000) setSession();
      return true;
    }
    // A login shell is the only unauthenticated resource; it contains no application data.
    if ((url.pathname === '/' || page) && req.method === 'GET' && !req.headers.authorization) {
      const nonce = randomBytes(18).toString('base64');
      res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'` });
      res.end(renderAuthShellHtml(nonce));
      return false;
    }
    for (const [key, entry] of failures) if (entry.until <= now) failures.delete(key);
    if (now >= globalWindow) { globalWindow = now + 60000; globalCount = 0; }
    const key = req.socket.remoteAddress || 'unknown';
    let entry = failures.get(key);
    if (!entry) {
      if (failures.size >= 4096) { send(429, { code: 'rate_limited', error: 'Too many requests' }, { 'Retry-After': '60' }); return false; }
      entry = { until: now + 60000, count: 0 }; failures.set(key, entry);
    }
    if (++entry.count > 20 || ++globalCount > 200) send(429, { code: 'auth_rate_limited', error: 'Too many authentication attempts' }, { 'Retry-After': '60' });
    else send(401, { code: 'token_required', error: 'Valid access token required' }, { 'WWW-Authenticate': 'Bearer realm="Summon Bot"' });
    return false;
  };
}
