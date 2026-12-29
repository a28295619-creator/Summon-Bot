// Built-in starter Workbench canvas (single self-contained HTML powered by window.SummonCanvas).
export const WORKBENCH_PREFIX = 'web.workbench.';

// Keep the shared file independent of its creator's device, account and personal pack.
export function buildLocalizedWorkbenchHtml(builtinStrings) {
  if (!builtinStrings?.en?.title) throw new Error('Missing built-in workbench strings');
  const strings = JSON.stringify(builtinStrings).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Summon Bot</title>
<style>
  :root {
    --bg: #f8f6f1; --surface: #ffffff; --ink: #1f1d1a; --muted: #6f6a61;
    --line: rgba(31,29,26,.1); --accent: #556b2f; --soft: rgba(31,29,26,.04);
  }
  html.dark {
    --bg: #0f1116; --surface: #171a22; --ink: #eef1f7; --muted: #98a1b2;
    --line: rgba(255,255,255,.1); --accent: #8fb869; --soft: rgba(255,255,255,.05);
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 20px 24px calc(36px + var(--summon-canvas-fab-bottom, 0px)); background: var(--bg); color: var(--ink);
    font: 14px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  }
  .wrap { max-width: 1080px; margin: 0 auto; display: grid; gap: 16px; }
  .head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .head h1 { margin: 0; font-size: 20px; font-weight: 650; }
  .head small { color: var(--muted); }
  .grid { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(260px, 1fr); gap: 16px; align-items: start; }
  .card {
    background: var(--surface); border: 1px solid var(--line); border-radius: 14px;
    padding: 15px 16px; display: grid; gap: 10px;
  }
  .card h2 { margin: 0; font-size: 13px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); font-weight: 650; }
  .item {
    padding: 10px 12px; border-radius: 10px; background: var(--soft);
    display: grid; gap: 4px;
  }
  .item strong { font-size: 14px; font-weight: 600; }
  .item p { margin: 0; color: var(--muted); font-size: 13px; white-space: pre-wrap; }
  .badge {
    display: inline-flex; align-items: center; padding: 1px 7px; border-radius: 999px;
    font-size: 11px; background: var(--line); color: var(--ink); width: fit-content;
  }
  .badge.warn { background: rgba(217, 119, 6, .16); color: #b45309; }
  html.dark .badge.warn { color: #fbbf24; }
  .files { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 10px; }
  .file-tile {
    border: 1px solid var(--line); border-radius: 10px; padding: 8px; background: var(--soft);
    cursor: pointer; text-align: left; color: inherit; font: inherit; display: grid; gap: 6px;
  }
  .file-tile:hover { border-color: var(--accent); }
  .file-tile img { width: 100%; height: 104px; object-fit: cover; border-radius: 7px; background: #0002; }
  .file-name { font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .preview-box { border: 1px solid var(--line); border-radius: 10px; padding: 10px; display: grid; gap: 8px; }
  .preview-box img { max-width: 100%; max-height: 360px; object-fit: contain; border-radius: 8px; margin: 0 auto; }
  .preview-box pre { margin: 0; max-height: 260px; overflow: auto; font-size: 12px; white-space: pre-wrap; word-break: break-word; }
  textarea {
    width: 100%; min-height: 76px; resize: vertical; border: 1px solid var(--line); border-radius: 10px;
    padding: 9px 11px; font: inherit; background: var(--bg); color: var(--ink);
  }
  .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  button.btn {
    border: 1px solid var(--line); background: var(--surface); color: var(--ink);
    border-radius: 9px; padding: 6px 12px; font: inherit; font-size: 13px; cursor: pointer;
  }
  button.btn.primary { background: var(--accent); border-color: transparent; color: #fff; }
  button.btn:disabled { opacity: .55; cursor: default; }
  .empty { color: var(--muted); font-size: 13px; }
  @media (max-width: 760px) { .grid { grid-template-columns: 1fr; } }
  @media (max-width: 600px) {
    body { padding: 14px 14px calc(28px + var(--summon-canvas-fab-bottom, 76px)); }
    button.btn { min-height: 40px; padding: 8px 14px; }
    .file-tile { min-height: 44px; padding: 10px; }
  }
</style>
</head>
<body>
<div class="wrap">
  <div class="head">
    <h1 id="room-title" data-wb-i18n="title"></h1>
    <small id="room-meta" data-wb-i18n="loading_state"></small>
  </div>
  <div id="decisions-card" class="card" hidden>
    <h2 data-wb-i18n="decisions_heading"></h2>
    <div id="decisions-list" class="wrap" style="gap:8px"></div>
  </div>
  <div class="grid">
    <div class="wrap" style="gap:16px">
      <div class="card">
        <div class="row" style="justify-content:space-between">
          <h2 data-wb-i18n="files_heading"></h2>
          <button type="button" class="btn" id="btn-refresh" data-wb-i18n="refresh"></button>
        </div>
        <div id="files-grid" class="files"></div>
        <div id="preview-box" class="preview-box" hidden></div>
      </div>
      <div class="card">
        <h2 data-wb-i18n="recent_heading"></h2>
        <div id="recent-list" class="wrap" style="gap:8px"></div>
      </div>
    </div>
    <div class="wrap" style="gap:16px">
      <div class="card">
        <h2 data-wb-i18n="tasks_heading"></h2>
        <div id="tasks-list" class="wrap" style="gap:8px"></div>
      </div>
      <div class="card">
        <h2 data-wb-i18n="notes_heading"></h2>
        <div id="notes-list" class="wrap" style="gap:6px"></div>
        <textarea id="note-input" data-wb-placeholder="note_placeholder"></textarea>
        <div class="row">
          <button type="button" class="btn" id="btn-save-note" data-wb-i18n="save_note"></button>
          <button type="button" class="btn primary" id="btn-send-notes" data-wb-i18n="send_notes"></button>
        </div>
        <small id="note-status" style="color:var(--muted)"></small>
      </div>
    </div>
  </div>
</div>
<script>
(() => {
  const STRINGS = ${strings};

  function matchLocale(tag) {
    const parts = String(tag || '').trim().replace(/_/g, '-').split('-').filter(Boolean);
    if (!parts.length) return null;
    const lang = parts[0].toLowerCase();
    if (lang === 'en') return 'en';
    if (lang === 'ja') return 'ja';
    if (lang === 'ko') return 'ko';
    if (lang === 'zh') {
      let script = '', region = '';
      for (let i = 1; i < parts.length; i++) {
        const p = parts[i];
        if (p.length === 1) break;
        if (p.length === 4 && !script) script = p[0].toUpperCase() + p.slice(1).toLowerCase();
        else if ((p.length === 2 || /^\\d{3}$/.test(p)) && !region) region = p.toUpperCase();
      }
      if (script === 'Hans') return 'zh-Hans';
      if (script) return null;
      if (region === 'CN' || region === 'SG' || region === 'MY') return 'zh-Hans';
    }
    return null;
  }

  let curLocale;
  let localStrings = {};
  let statusMessage;
  let localeRevision = 0;
  let roomSnapshot = null;
  function tr(key, args) {
    const table = STRINGS[curLocale] || STRINGS.en;
    const tpl = Object.prototype.hasOwnProperty.call(localStrings, key) && typeof localStrings[key] === 'string'
      ? localStrings[key] : table[key] || STRINGS.en[key] || key;
    if (!args) return tpl;
    return tpl.replace(/\\{([A-Za-z0-9_]+)\\}/g, (m, k) => Object.prototype.hasOwnProperty.call(args, k) ? String(args[k] ?? '') : m);
  }
  function applyStaticLocale() {
    document.documentElement.lang = curLocale;
    document.title = tr('title');
    for (const el of document.querySelectorAll('[data-wb-i18n]')) {
      el.textContent = tr(el.getAttribute('data-wb-i18n'));
    }
    for (const el of document.querySelectorAll('[data-wb-placeholder]')) {
      el.setAttribute('placeholder', tr(el.getAttribute('data-wb-placeholder')));
    }
  }
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' })[c]);
  const blobUrls = [];
  let notes = [];
  let notesLoaded = false;
  let notesError = '';

  function clearBlobs() { while (blobUrls.length) URL.revokeObjectURL(blobUrls.pop()); }

  function isTextPreviewable(mimeType, name) {
    const mime = String(mimeType || '').toLowerCase();
    if (mime.startsWith('text/') || mime.includes('json') || mime.includes('xml') || mime.includes('yaml') || mime.includes('javascript')) return true;
    const ext = String(name || '').toLowerCase().split('.').pop() || '';
    return ['md', 'txt', 'json', 'csv', 'tsv', 'log', 'yaml', 'yml', 'toml', 'ini', 'xml', 'svg', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'css', 'html', 'htm', 'py', 'rs', 'go', 'java', 'kt', 'swift', 'c', 'cpp', 'h', 'hpp', 'cs', 'sh', 'ps1', 'sql'].includes(ext);
  }

  function isImagePreviewable(mimeType, name) {
    const mime = String(mimeType || '').toLowerCase();
    if (mime.startsWith('image/')) return true;
    const ext = String(name || '').toLowerCase().split('.').pop() || '';
    return ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext);
  }

  function formatBytes(n) {
    const size = Number(n || 0);
    if (size < 1024) return size + ' B';
    if (size < 1024 * 1024) return (size / 1024).toFixed(1) + ' KB';
    return (size / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function newNoteId() {
    return 'n-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function normalizeNotes(list) {
    return (Array.isArray(list) ? list : []).map((item, idx) => ({
      id: item?.id || ('legacy-' + idx + '-' + String(item?.at || '') + '-' + String(item?.text || '').slice(0, 24)),
      text: String(item?.text || ''),
      at: String(item?.at || ''),
    })).filter(item => item.text);
  }

  function renderNotes() {
    const host = $('notes-list');
    if (notesError) {
      host.innerHTML = '<div class="empty">' + esc(tr('notes_err', { err: notesError })) + '</div>';
      return;
    }
    if (!notes.length) { host.innerHTML = '<div class="empty">' + esc(tr('notes_empty')) + '</div>'; return; }
    host.innerHTML = notes.map(n =>
      '<div class="item"><p>' + esc(n.text) + '</p><small style="color:var(--muted)">' + esc(n.at || '') +
      ' · <a href="#" data-del="' + esc(n.id) + '" style="color:inherit">' + esc(tr('delete')) + '</a></small></div>'
    ).join('');
  }

  // Only notes.json is serialized. Room, file and theme updates stay independent.
  let notesTail = Promise.resolve();
  let queuedRefresh = null;
  function queueNotes(operation) {
    const task = notesTail.then(operation);
    notesTail = task.catch(() => {});
    return task;
  }

  function loadNotes() {
    if (!queuedRefresh) {
      queuedRefresh = queueNotes(() => {
        queuedRefresh = null;
        return readNotes();
      });
    }
    return queuedRefresh;
  }

  async function readNotes() {
    try {
      const data = await window.SummonCanvas.readData('notes.json');
      notes = normalizeNotes(data?.items);
      notesLoaded = true;
      notesError = '';
    } catch (err) {
      notesLoaded = false;
      notesError = err?.message || 'canvas/data/notes.json';
      showNoteStatus('read_failed', { err: notesError });
    }
    renderNotes();
  }

  async function saveNotesMutation(mutate) {
    let lastErr = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const nextNotes = mutate(notes);
      try {
        await window.SummonCanvas.writeData('notes.json', { items: nextNotes });
        notes = nextNotes;
        renderNotes();
        return nextNotes;
      } catch (err) {
        lastErr = err;
        if (attempt === 0 && err?.status === 409) {
          // Consume the fresh body in this mutation before rebasing it once.
          await readNotes();
          if (!notesLoaded) throw err;
          continue;
        }
        throw err;
      }
    }
    throw lastErr;
  }

  async function previewFile(target, name) {
    const box = $('preview-box');
    box.hidden = false;
    box.innerHTML = '<div class="empty">' + esc(tr('loading_file', { name: name || target.path || '' })) + '</div>';
    clearBlobs();
    try {
      const file = target.kind === 'file'
        ? await window.SummonCanvas.readFile({ kind: 'file', id: target.id, revision: target.revision })
        : await window.SummonCanvas.readFile(target.ws || 'room', target.path || '');
      const label = name || target.path || target.id || tr('file_fallback');
      if (file?.blob && isImagePreviewable(file.mimeType, label)) {
        const url = URL.createObjectURL(file.blob);
        blobUrls.push(url);
        box.innerHTML = '<div class="row" style="justify-content:space-between"><strong>' + esc(label) + '</strong><small style="color:var(--muted)">' + esc(formatBytes(file.size)) + '</small></div><img src="' + url + '" alt="">';
      } else if (file?.blob && isTextPreviewable(file.mimeType, label)) {
        const text = await file.blob.text();
        const truncated = text.length > 12000;
        box.innerHTML = '<div class="row" style="justify-content:space-between"><strong>' + esc(label) + '</strong><small style="color:var(--muted)">' + esc(formatBytes(file.size)) + (truncated ? '<span data-wb-i18n="truncated_12k">' + esc(tr('truncated_12k')) + '</span>' : '') + '</small></div><pre>' + esc(text.slice(0, 12000)) + '</pre>';
      } else {
        box.innerHTML = '<div class="row" style="justify-content:space-between"><strong>' + esc(label) + '</strong><small style="color:var(--muted)">' + esc(file?.mimeType || 'binary') + ' · ' + esc(formatBytes(file?.size)) + '</small></div><div class="empty" data-wb-i18n="binary_no_preview">' + esc(tr('binary_no_preview')) + '</div>';
      }
    } catch (err) {
      box.innerHTML = '<div class="empty">' + esc(tr('read_failed', { err: err?.message || tr('unknown_err') })) + '</div>';
    }
  }

  function renderRoom(snap) {
    $('room-title').textContent = (snap.room?.name || tr('room_fallback')) + ' · ' + tr('workbench_suffix');
    const memberCount = (snap.members || []).length;
    const activeCount = (snap.tasks || []).filter(t => ['active', 'waiting'].includes(t.status)).length;
    $('room-meta').textContent = activeCount
      ? tr('meta_active', { members: memberCount, active: activeCount })
      : tr('meta_idle', { members: memberCount });

    const decisions = [];
    for (const p of (snap.openPrompts || [])) {
      decisions.push({ title: p.title || tr('pending_reply'), detail: p.text || '', tone: 'warn' });
    }
    for (const t of (snap.tasks || [])) {
      if (t.gate?.locked) decisions.push({ title: tr('gate_prefix', { title: t.title }), detail: t.gate.reason || tr('gate_default'), tone: 'warn' });
    }
    $('decisions-card').hidden = !decisions.length;
    $('decisions-list').innerHTML = decisions.map(d =>
      '<div class="item"><span class="badge warn">' + esc(tr('pending_badge')) + '</span><strong>' + esc(d.title) + '</strong><p>' + esc(d.detail) + '</p></div>'
    ).join('');

    const tasks = (snap.tasks || []).filter(t => ['active', 'waiting'].includes(t.status));
    $('tasks-list').innerHTML = tasks.length
      ? tasks.map(t => '<div class="item"><span class="badge">' + esc(tr(t.status === 'active' ? 'task_active' : 'task_waiting')) + '</span><strong>' + esc(t.title) + '</strong>' +
          (t.live_summary || t.waiting_reason ? '<p>' + esc(t.live_summary || t.waiting_reason) + '</p>' : '') + '</div>').join('')
      : '<div class="empty">' + esc(tr('tasks_empty')) + '</div>';

    const allRecent = snap.recentMessages || [];
    const supersededIds = new Set(allRecent.map(m => m?.supersedes).filter(Boolean));
    const botMsgs = allRecent
      .filter(m => m && m.senderId !== 'user' && !m.compact && !supersededIds.has(m.id) && m.content)
      .slice(-4)
      .reverse();
    $('recent-list').innerHTML = botMsgs.length
      ? botMsgs.map(m => '<div class="item"><strong>' + esc(m.senderName || m.senderId) + '</strong><p>' + esc(String(m.content).slice(0, 320)) + '</p></div>').join('')
      : '<div class="empty">' + esc(tr('recent_empty')) + '</div>';

  }

  function showNoteStatus(key, args) {
    statusMessage = { key, args };
    $('note-status').textContent = tr(key, args);
  }

  function setWorkbenchTheme(theme) {
    const locale = matchLocale(theme?.locale) || 'en';
    const next = theme?.workbenchStrings || {};
    if (curLocale === locale && JSON.stringify(localStrings) === JSON.stringify(next)) return false;
    curLocale = locale;
    // Replacement also clears removed entries when both packs use the same language.
    localStrings = next;
    applyStaticLocale();
    if (statusMessage) showNoteStatus(statusMessage.key, statusMessage.args);
    renderNotes();
    return true;
  }

  async function renderAll() {
    const revision = localeRevision;
    let snap;
    try {
      snap = await window.SummonCanvas.getRoomState();
    } catch (err) {
      if (!curLocale) setWorkbenchTheme(null);
      throw err;
    }
    // A theme event may have superseded the snapshot while the request was in flight.
    if (revision === localeRevision && (!curLocale || snap?.theme?.locale)) setWorkbenchTheme(snap?.theme);
    roomSnapshot = snap;
    renderRoom(snap);
    let artifactItems = [];
    try {
      const listing = await window.SummonCanvas.listFiles('room', 'artifacts');
      artifactItems = (listing?.items || listing?.entries || [])
        .filter(e => e && (e.kind ? e.kind !== 'directory' : e.type !== 'directory'))
        .slice(0, 12)
        .map(f => ({ kind: 'workspace', ws: 'room', path: f.path || ('artifacts/' + f.name), name: f.name || f.path }));
    } catch {}
    if (!artifactItems.length && Array.isArray(snap.files) && snap.files.length) {
      artifactItems = snap.files.slice(0, 12).map(f => ({ kind: 'file', id: f.id, revision: f.revision, name: f.path || f.name || f.id }));
    }
    const filesHost = $('files-grid');
    if (!artifactItems.length) {
      filesHost.innerHTML = '<div class="empty" data-wb-i18n="files_empty">' + esc(tr('files_empty')) + '</div>';
    } else {
      filesHost.innerHTML = artifactItems.map((f, idx) =>
        '<button type="button" class="file-tile" data-idx="' + idx + '"><div class="file-name">' + esc(f.name) + '</div></button>'
      ).join('');
      for (const btn of filesHost.querySelectorAll('.file-tile')) {
        const item = artifactItems[Number(btn.dataset.idx)];
        btn.addEventListener('click', () => { void previewFile(item, item.name); });
      }
    }
  }

  $('notes-list').addEventListener('click', e => {
    const a = e.target.closest('a[data-del]');
    if (!a) return;
    e.preventDefault();
    const delId = String(a.dataset.del || '');
    void queueNotes(async () => {
      if (!notesLoaded) { showNoteStatus('refresh_before_del'); return; }
      if (!notes.some(item => item.id === delId)) return;
      showNoteStatus('updating');
      try {
        await saveNotesMutation(current => current.filter(item => item.id !== delId));
        showNoteStatus('updated_notes');
      } catch (err) {
        showNoteStatus('del_failed', { err: err?.message || tr('write_err') });
      }
    });
  });

  const noteInput = $('note-input');
  const saveButton = $('btn-save-note');
  const sendButton = $('btn-send-notes');
  let draftGeneration = 0;
  noteInput.addEventListener('input', () => { draftGeneration++; });
  noteInput.addEventListener('compositionstart', () => { draftGeneration++; });

  async function submitNotes(send) {
    if (saveButton.disabled) return;
    const original = noteInput.value;
    const extra = original.trim();
    if (!extra && !send) return;
    const generation = draftGeneration;
    const clearSubmittedDraft = () => {
      if (extra && generation === draftGeneration && noteInput.value === original) {
        noteInput.value = '';
        draftGeneration++;
      }
    };
    saveButton.disabled = sendButton.disabled = true;
    try {
      const request = await queueNotes(async () => {
        if (!send && !notesLoaded) { showNoteStatus('refresh_before_save'); return; }
        if (extra && notesLoaded) {
          showNoteStatus('saving');
          const entry = { id: newNoteId(), text: extra, at: new Date().toLocaleTimeString(curLocale) };
          try {
            await saveNotesMutation(current => [...current, entry]);
            clearSubmittedDraft();
          } catch (err) {
            showNoteStatus(send ? 'save_new_failed' : 'save_failed', { err: err?.message || tr('write_err') });
            return;
          }
        }
        if (!send) { showNoteStatus('saved_notes'); return; }
        const lines = notes.map((n, i) => (i + 1) + '. ' + n.text);
        if (extra && !notesLoaded) lines.push((lines.length + 1) + '. ' + extra);
        if (!lines.length) { showNoteStatus('write_note_first'); return; }
        const header = notesLoaded && notes.length > 0
          ? '请按以下工作台批注修改（详情已存于 canvas/data/notes.json）：'
          : '请按以下工作台返修要求修改：';
        return { text: header + '\\n' + lines.join('\\n'), unsaved: !notesLoaded };
      });
      // Confirmation can stay open while automatic refreshes continue.
      if (request) {
        showNoteStatus('confirm_top');
        try {
          await window.SummonCanvas.sendToBot({ text: request.text });
          if (request.unsaved) clearSubmittedDraft();
          showNoteStatus('sent_to_partner');
        } catch (err) {
          showNoteStatus('not_sent', { err: err?.message || tr('cancelled') });
        }
      }
    } finally {
      saveButton.disabled = sendButton.disabled = false;
    }
  }

  saveButton.addEventListener('click', () => { void submitNotes(false); });
  sendButton.addEventListener('click', () => { void submitNotes(true); });

  $('btn-refresh').addEventListener('click', () => { void renderAll(); void loadNotes(); });
  window.SummonCanvas.onRoomChange(ev => {
    if (ev?.type === 'theme.changed') {
      if (ev.payload?.locale) {
        localeRevision++;
        if (setWorkbenchTheme(ev.payload) && roomSnapshot) renderRoom(roomSnapshot);
      }
    } else {
      void renderAll();
      void loadNotes();
    }
  });
  void renderAll();
  void loadNotes();
})();
</` + `script>
</body>
</html>`;
}
