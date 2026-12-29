// Generates the frozen window.SummonCanvas bridge injected into sandboxed canvases across Web, desktop, iOS and Android.
export const CANVAS_CSP_CONTENT = "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'unsafe-inline' blob:; img-src data: blob:; media-src blob:; font-src data: blob:; connect-src 'none'; form-action 'none';";

function buildSdkBody(mountIdExpr, themeExpr, transportExpr) {
  return `(() => {
  'use strict';
  const MOUNT_ID = ${mountIdExpr};
  const TRANSPORT = ${transportExpr};
  let port = null;
  let seq = 0;
  const pending = new Map();
  // Private to this iframe. Native transports already track delivery tickets.
  const delivered = new Map();
  const objectBases = new WeakMap();
  const chunkBuffers = new Map();
  const listeners = new Set();
  const readyQueue = [];
  const iosHandler = TRANSPORT === 'ios' ? (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.summonCanvas) : null;
  const androidBridge = TRANSPORT === 'android' ? window.__summonCanvasNative : null;
  if (TRANSPORT === 'android') {
    try { delete window.__summonCanvasNative; } catch {}
  }

  function applyTheme(theme) {
    if (!theme || typeof theme !== 'object') return;
    const dark = Boolean(theme.dark);
    document.documentElement.classList.toggle('dark', dark);
    try { document.documentElement.style.colorScheme = dark ? 'dark' : 'light'; } catch {}
    const vars = theme.vars || {};
    for (const [k, v] of Object.entries(vars)) {
      if (typeof k === 'string' && k.startsWith('--') && typeof v === 'string') {
        document.documentElement.style.setProperty(k, v);
      }
    }
  }
  applyTheme(${themeExpr});

  function decodeBase64(b64) {
    if (!b64) return new ArrayBuffer(0);
    const bin = atob(b64);
    const len = bin.length;
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }

  function sendRaw(msg) {
    if (TRANSPORT === 'ios') {
      try { iosHandler?.postMessage?.(JSON.stringify(msg)); } catch {}
      return;
    }
    if (TRANSPORT === 'android') {
      try { androidBridge?.postMessage?.(JSON.stringify(msg)); } catch {}
      return;
    }
    if (port) port.postMessage(msg);
    else readyQueue.push(msg);
  }

  function callHost(method, params) {
    return new Promise((resolve, reject) => {
      const id = 'rc-' + (++seq);
      const entry = { resolve, reject };
      if (TRANSPORT === 'iframe' && (method === 'readData' || method === 'writeData')) {
        entry.name = String(params.name || '').trim();
        entry.writing = method === 'writeData';
        if (entry.writing) {
          entry.body = params.data;
          const basis = objectBases.get(entry.body);
          if (params.revision === undefined) {
            params.revision = basis && basis.name === entry.name ? basis.revision : delivered.get(entry.name);
          }
        }
      }
      pending.set(id, entry);
      sendRaw({ kind: 'rpc', id, method, params });
    });
  }

  function handleHostMessage(raw) {
    let msg = raw;
    if (typeof msg === 'string') {
      try { msg = JSON.parse(msg); } catch { return; }
    }
    if (!msg || typeof msg !== 'object') return;
    if (msg.kind === 'rpc_chunk' && msg.id) {
      let parts = chunkBuffers.get(msg.id);
      if (!parts) {
        parts = [];
        chunkBuffers.set(msg.id, parts);
      }
      if (typeof msg.chunk === 'string') parts.push(msg.chunk);
      return;
    }
    if (msg.kind === 'rpc_result' && msg.id && pending.has(msg.id)) {
      const entry = pending.get(msg.id);
      pending.delete(msg.id);
      const chunks = chunkBuffers.get(msg.id);
      chunkBuffers.delete(msg.id);
      if (msg.ok) {
        let result = msg.result;
        if (chunks && result && typeof result === 'object' && result.chunkedBase64 === true) {
          const { chunkedBase64, ...rest } = result;
          result = { ...rest, bytesBase64: chunks.join('') };
        }
        if (entry.name !== undefined) {
          // Promote only a result actually received by this SDK. Preserve an
          // older object's own basis even after the next read of the same file.
          const revision = msg.dataRevision;
          delivered.set(entry.name, revision);
          const body = entry.writing ? entry.body : result;
          if (body && typeof body === 'object') objectBases.set(body, { name: entry.name, revision });
        }
        entry.resolve(result);
      } else {
        const error = new Error(msg.error || 'Canvas host request failed');
        if (Number.isInteger(msg.status)) error.status = msg.status;
        entry.reject(error);
      }
      return;
    }
    if (msg.kind === 'event') {
      if (msg.type === 'theme.changed') applyTheme(msg.payload);
      for (const fn of [...listeners]) {
        try { fn(msg); } catch {}
      }
    }
  }

  function attachPort(nextPort) {
    port = nextPort;
    port.onmessage = event => handleHostMessage(event?.data);
    while (readyQueue.length) port.postMessage(readyQueue.shift());
  }

  if (TRANSPORT === 'ios' || TRANSPORT === 'android') {
    try {
      Object.defineProperty(window, '__summonCanvasReceive_' + MOUNT_ID, {
        value: handleHostMessage,
        configurable: false,
        writable: false,
        enumerable: false,
      });
    } catch {
      window['__summonCanvasReceive_' + MOUNT_ID] = handleHostMessage;
    }
  } else {
    window.addEventListener('message', event => {
      const msg = event?.data;
      if (!msg || msg.summonCanvasInit !== MOUNT_ID || !event.ports?.[0]) return;
      attachPort(event.ports[0]);
      if (msg.theme) applyTheme(msg.theme);
      sendRaw({ kind: 'ready', mountId: MOUNT_ID });
    });
    try { window.parent?.postMessage?.({ summonCanvasSdkBooted: MOUNT_ID }, '*'); } catch {}
  }

  window.addEventListener('error', event => {
    sendRaw({ kind: 'runtime_error', mountId: MOUNT_ID, message: String(event?.message || 'Script error') });
  });
  window.addEventListener('unhandledrejection', event => {
    const reason = event?.reason;
    sendRaw({ kind: 'runtime_error', mountId: MOUNT_ID, message: String(reason?.message || reason || 'Unhandled rejection') });
  });

  window.SummonCanvas = Object.freeze({
    getRoomState: () => callHost('getRoomState', {}),
    listFiles: (ws = 'room', dir = '.', opts = {}) => callHost('listFiles', { ws, dir, ...(opts && typeof opts === 'object' ? opts : {}) }),
    readFile: async (wsOrTarget = 'room', path = '', opts = {}) => {
      const params = wsOrTarget && typeof wsOrTarget === 'object'
        ? { ...wsOrTarget }
        : { ws: wsOrTarget, path, ...(opts && typeof opts === 'object' ? opts : {}) };
      const res = await callHost('readFile', params);
      if (res && typeof res.bytesBase64 === 'string') {
        const bytes = decodeBase64(res.bytesBase64);
        const blob = new Blob([bytes], { type: res.mimeType || 'application/octet-stream' });
        const { bytesBase64, ...rest } = res;
        return { ...rest, bytes, blob };
      }
      if (res && res.bytes instanceof ArrayBuffer) {
        const blob = new Blob([res.bytes], { type: res.mimeType || 'application/octet-stream' });
        return { ...res, blob };
      }
      return res;
    },
    readData: name => callHost('readData', { name }),
    writeData: (name, data, opts = {}) => callHost('writeData', { name, data, ...(opts && typeof opts === 'object' ? opts : {}) }),
    sendToBot: options => {
      const payload = typeof options === 'string' ? { text: options } : (options && typeof options === 'object' ? { ...options } : {});
      if (typeof navigator !== 'undefined' && navigator.userActivation) {
        payload.userActivated = Boolean(navigator.userActivation.isActive);
      }
      return callHost('sendToBot', payload);
    },
    onRoomChange: listener => {
      if (typeof listener !== 'function') return () => {};
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });

  if (TRANSPORT === 'ios' || TRANSPORT === 'android') {
    sendRaw({ kind: 'ready', mountId: MOUNT_ID });
  }
})();`;
}

export function buildCanvasSdkScript(mountId, initialTheme = {}, { transport = 'iframe' } = {}) {
  const safeMountId = JSON.stringify(String(mountId || '')).replaceAll('</', '<\\/');
  const safeTheme = JSON.stringify(initialTheme || {}).replaceAll('</', '<\\/');
  const safeTransport = JSON.stringify(String(transport || 'iframe')).replaceAll('</', '<\\/');
  return `<script>\n${buildSdkBody(safeMountId, safeTheme, safeTransport)}\n<` + `/script>`;
}

export function buildNativeCanvasSdkTemplate() {
  return buildSdkBody('__SUMMON_MOUNT_ID__', '__SUMMON_INITIAL_THEME__', '__SUMMON_TRANSPORT__');
}
