import { renderTopbar, setProtocol } from './commands.js';
import { $ } from './dom.js';
import { localizeApiError, onI18nChange, t } from './i18n.js';
import { activeNodeId, protocolVersion, ui } from './state.js';

async function readSyncBody(response, progress) {
  if (!response.body) return response.json();
  const reader = response.body.getReader(), decoder = new TextDecoder(), chunks = [];
  const paged = response.headers.get('content-type')?.includes('application/x-ndjson');
  let line = '', data, payload, ended = false;
  const frame = value => {
    const part = JSON.parse(value);
    if (ended) throw new SyntaxError('Unexpected page after sync cursor');
    if (!data) {
      if (!part.header?.sync?.cursor || !['snapshot', 'patch'].includes(part.field)) throw new SyntaxError('Missing sync header');
      payload = {}; data = { ...part.header, [part.field]: payload }; return;
    }
    if (part.end) {
      if (part.end !== data.sync.cursor) throw new SyntaxError('Sync cursor changed during read');
      ended = true; return;
    }
    if (!Array.isArray(part.path) || !part.path.length || part.path.some(key =>
      typeof key !== 'string' || ['__proto__', 'prototype', 'constructor'].includes(key))) throw new SyntaxError('Invalid sync page');
    const key = part.path.at(-1);
    const parent = part.path.slice(0, -1).reduce((item, child) => item[child] ||= {}, payload);
    if (Array.isArray(part.append)) (parent[key] ||= []).push(...part.append);
    else parent[key] = part.value;
  };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      progress();
      const text = decoder.decode(value, { stream: true });
      if (!paged) { chunks.push(text); continue; }
      const lines = (line + text).split('\n');
      line = lines.pop();
      for (const value of lines) if (value) frame(value);
    }
    const tail = decoder.decode();
    if (!paged) { chunks.push(tail); return JSON.parse(chunks.join('')); }
    if ((line + tail).trim() || !ended) throw new SyntaxError('Incomplete sync snapshot');
    return data;
  } finally { reader.releaseLock(); }
}
export async function api(path, method = 'GET', body, { sync = false, clientId, nodeId = activeNodeId() } = {}) {
  const bootstrap = path === '/api/bootstrap';
  const nodeGeneration = ui.nodeGeneration;
  const currentNode = () => nodeGeneration === ui.nodeGeneration && nodeId === activeNodeId();
  if (!bootstrap && currentNode() && !ui.protocolReady) throw new Error(ui.protocolNotice || t('web.client.connecting'));
  for (let attempt = 0; ; attempt++) {
    let response, data;
    const controller = new AbortController();
    let timer;
    const deadline = ms => {
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(new DOMException('Read timed out', 'TimeoutError')), ms);
    };
    try {
      deadline(sync ? 90000 : method === 'GET' ? 60000 : 120000);
      const headers = bootstrap ? {} : { 'X-Summon-Protocol': String(protocolVersion) };
      if (clientId) headers['X-Summon-Client-Id'] = clientId;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const targetUrl = window.SummonHub?.apiPath?.(path, nodeId) || path;
      response = await fetch(targetUrl, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal });
      if (response.status === 401 && currentNode()) {
        if (window.SummonHub?.state?.mode === 'hub') {
          window.SummonHub.openAuthOverlay({ mode: 'login', dismissible: false });
          throw new Error(t('web.client.relogin_account'));
        }
        location.reload();
        throw new Error(t('web.client.reenter_token'));
      }
      if (sync) { deadline(90000); data = await readSyncBody(response, () => deadline(90000)); }
      else data = await response.json();
    } catch (error) {
      const timedOut = controller.signal.reason?.name === 'TimeoutError' || /Timeout|Abort/.test(error.name);
      controller.abort();
      const transportFailure = ['TimeoutError', 'AbortError', 'TypeError', 'SyntaxError'].includes(error.name);
      console.warn('Summon response could not be read', {path:path.split('?')[0],status:response?.status,errorType:error.name,attempt});
      // Snapshot retries are scheduled separately using the last applied cursor.
      if (!sync && method === 'GET' && attempt === 0 && transportFailure && (!response || response.ok)) continue;
      if (!transportFailure) throw error;
      const reason = timedOut
        ? t('web.client.sync_timeout')
        : error.name === 'TypeError'
          ? t('web.client.transfer_incomplete')
          : t('web.client.unreadable_response');
      const msg = response
        ? t('web.client.transport_reconnect_status', { reason, status: response.status })
        : t('web.client.transport_reconnect', { reason });
      throw new Error(msg);
    } finally { clearTimeout(timer); }
    if (!response.ok) {
      const code = data.code ?? data.error?.code;
      if (currentNode() && response.status === 426) setProtocol(false, () => protocolMessage(code, data));
      if (currentNode() && code === 'updating') showConnection(ui.protocolNotice = () => protocolMessage(code, data));
      const rawServerMsg = typeof data.error?.message === 'string'
        ? data.error.message
        : (typeof data.error === 'string' ? data.error : '');
      const localized = localizeApiError(response.status, code, rawServerMsg)
        || t('web.client.request_failed_status', { status: response.status });
      throw Object.assign(new Error(localized), { code, status: response.status, details: data.details });
    }
    return data;
  }
}
let connectionLabel;
onI18nChange(() => {
  if (connectionLabel && ui.connectionNotice) showConnection(connectionLabel, { skipRender: true });
});

export function showConnection(label = '', { skipRender = false } = {}) {
  connectionLabel = typeof label === 'function' ? label : null;
  const message = connectionLabel ? connectionLabel() : label;
  const banner = $('#connection-banner');
  const prev = ui.connectionNotice;
  banner.hidden = !message;
  $('#connection-message', banner).textContent = message;
  $('[data-protocol-download]', banner).hidden = !ui.protocolNotice || navigator.onLine === false;
  ui.connectionNotice = message;
  if (!skipRender && prev !== message) renderTopbar();
}

export async function readList(endpoint, firstPage) {
  const nodeId = activeNodeId(), generation = ui.nodeGeneration;
  let cursor;
  const items = [], visited = new Set();
  do {
    if (visited.has(cursor)) { console.warn('Duplicate pagination cursor returned', endpoint.split('?')[0]); break; }
    visited.add(cursor);
    const query = cursor ? (endpoint.includes('?') ? '&cursor=' : '?cursor=') + encodeURIComponent(cursor) : '';
    const page = firstPage ?? await api(endpoint + query, 'GET', undefined, { nodeId });
    if (generation !== ui.nodeGeneration) throw new DOMException(t('error.node_switched'), 'AbortError');
    firstPage = undefined;
    items.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor);
  return items;
}

export function protocolMessage(code, data) {
  if (code === 'updating' || data.updating) return t('web.client.protocol_updating');
  const expected = Number(data.protocolVersion ?? data.details?.protocolVersion);
  if (expected > protocolVersion) return t('web.client.protocol_page_outdated');
  return t('web.client.protocol_server_outdated');
}
