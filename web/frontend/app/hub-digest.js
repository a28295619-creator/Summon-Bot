import { api, openModal, render, scheduleRender, toast } from './commands.js';
import { groupAvatar } from './avatars.js';
import { $, esc, formatTime, icon } from './dom.js';
import { collectHubLiveItems, HUB_FILTER_LABELS, isLegacySupersededHubCard } from './hub-feed.js';
import { i18nStamp, t } from './i18n.js';
import { renderChatMessage } from './messages.js';
import { stripMarkdown } from './markdown.js';
import { reconcileKeyedChildren } from './reconcile.js';
import { scheduleVisibilitySnapshot } from './presence.js';
import { persistClientSession } from './session.js';
import { activeNodeId, composerKey, isSummonHubRoom, roomById, ui } from './state.js';

export const desktopHub = () => Boolean(window.SummonDesktop);
export const isNoticeCard = message => ['relay', 'reminder', 'mandate', 'speed_advice'].includes(message.card?.kind);
const itemKey = item => item._hubKey || item.id;
const itemTime = item => item.updatedAt || item.card?.items?.at(-1)?.at || item.createdAt;
const live = item => !item._exiting && (item._hubVirtual || (item.card?.status || 'open') === 'open');
const unitKey = unit => JSON.stringify([unit.source, unit.part, unit.version]);
function visibleUnits(d, item) {
  if (!live(item)) return [];
  return (d.bySource?.get(itemKey(item)) || []).filter(unit => !unit.dismissed &&
    (!item._digestParts || item._digestParts.some(p => p.part === unit.part)));
}
const itemRevision = item => JSON.stringify([itemTime(item), item.quota?.state, item.quota?.windows]);
const privateItem = item => item.card?.private_to_user || item.kind === 'secret';
const decision = item => item._hubVirtual === 'question' || item.card?.decision_id || item.card?.policy_options?.length
  || item.card?.kind === 'mandate' || item.card?.kind === 'speed_advice';
const required = item => item._hubVirtual === 'question' || item.card?.urgent || item.card?.kind === 'reminder'
  || item.card?.kind === 'mandate' || item.card?.kind === 'speed_advice' || item.card?.policy_options?.length;
const description = item => item.card?.summary || item.content || item.idea?.summary || item.preview || item.title || item.idea?.title || item.card?.title || '';
const label = item => item.roomName || item.sourceRoomName || item.card?.source_room_name || item.card?.title || item.idea?.title || item.senderName || 'Summon';
const digest = () => $('.hub-digest-host')?._digest;
const scope = () => JSON.stringify([ui.nodeGeneration, activeNodeId(), ui.historyEpoch]);
const isCurrent = d => d.host.isConnected && d === digest() && d.scope === scope() && isSummonHubRoom(ui.roomId);
const mark = `<svg class="digest-mark" width="31" height="31" viewBox="0 0 26 26" aria-hidden="true">
  <rect x="3.1" y="3.8" width="15.9" height="18.3" rx="3.8" transform="rotate(-10 11 13)" class="sheet"/>
  <rect x="6.3" y="5" width="16.3" height="18" rx="4" transform="rotate(5 14 14)" class="paper"/>
  <path d="M10.3 12.3l5.2.44m-5.55 3.33 8.6.75" stroke="var(--digest-note)" stroke-width="1.55" stroke-linecap="round"/>
  <path class="shine" d="M20 1.1c.85 3.7 1.7 4.52 5.2 5.3-3.5.86-4.35 1.64-5.2 5.36-.88-3.72-1.72-4.5-5.22-5.36C18.28 5.62 19.12 4.8 20 1.1Z"/>
</svg>`;

function syncDigestShellI18n(d) {
  const stamp = i18nStamp();
  if (d.i18nStamp === stamp) return;
  d.i18nStamp = stamp;
  d.copy = null;
  d.meta = null;
  d.tabHtml = null;
  const { host } = d;
  $('.hub-digest', host)?.setAttribute('aria-label', t('web.digest.headline_default'));
  const clearBtn = $('.digest-clear', host);
  if (clearBtn) {
    clearBtn.title = t('web.digest.clear_all_title');
    clearBtn.textContent = t('web.digest.clear_all');
  }
  $('.digest-scroll', host)?.setAttribute('aria-label', t('web.digest.panel_a11y'));
  const quoteBtn = $('[data-action="digest-quote"]', host);
  if (quoteBtn) {
    quoteBtn.title = t('web.digest.quote_title');
    quoteBtn.textContent = t('web.digest.quote_btn');
  }
  const footerToggle = $('.digest-footer [data-action="digest-toggle"]', host);
  if (footerToggle) footerToggle.textContent = t('common.collapse');
}

function mount(host, refs) {
  const d = host._digest = { scope: scope(), host, refs, open: false, filter: 'active', cards: null, history: false, i18nStamp: '' };
  host.innerHTML = `<section class="hub-digest" data-no-press-scale aria-label="${esc(t('web.digest.headline_default'))}">
    <div class="digest-surface">
      <button type="button" class="digest-toggle" data-action="digest-toggle" aria-controls="digest-panel" aria-expanded="false">
        ${mark}<span class="digest-copy" aria-live="polite"></span><span class="digest-meta"></span>
      </button>
      <button type="button" class="digest-clear" data-action="digest-clear" title="${esc(t('web.digest.clear_all_title'))}" hidden>${esc(t('web.digest.clear_all'))}</button>
      <div id="digest-panel" hidden>
        <div class="digest-tabs"></div>
        <div class="digest-scroll" tabindex="0" role="region" aria-label="${esc(t('web.digest.panel_a11y'))}"></div>
        <div class="digest-footer"><span class="digest-credit"></span>
          <button type="button" data-action="digest-quote" title="${esc(t('web.digest.quote_title'))}">${esc(t('web.digest.quote_btn'))}</button>
          <button type="button" data-action="digest-toggle">${esc(t('common.collapse'))}</button>
        </div>
      </div>
    </div>
  </section>`;
  d.i18nStamp = i18nStamp();
  d.list = $('.digest-scroll', host);
  d.list.addEventListener('scroll', () => scheduleVisibilitySnapshot(), { passive: true });
  d.list.addEventListener('toggle', () => scheduleVisibilitySnapshot(), true);
  return d;
}

// A card can be older than every message in the current chat page. Never use
// the chat cursor to decide whether a reminder or open decision still exists.
function fetchCards(d) {
  const generation = ++d.readId;
  const history = d.filter === 'all';
  d.loading = true;
  api('/api/summon/cards' + (history ? '?history=1' : '')).then(({ cards, units }) => {
    if (!isCurrent(d) || generation !== d.readId) return;
    d.bySource = new Map();
    for (const unit of units) {
      if (!d.bySource.has(unit.source)) d.bySource.set(unit.source, []);
      d.bySource.get(unit.source).push(unit);
    }
    d.cards = cards;
    d.fetchedAt = Date.now();
    d.history = history;
    d.error = false;
  }).catch(() => {
    if (isCurrent(d) && generation === d.readId) d.error = true;
  }).finally(() => {
    if (!isCurrent(d) || generation !== d.readId) return;
    d.loading = false;
    scheduleRender();
  });
}

export function refreshDigestCards(sourceRoomId = null) {
  const d = digest();
  if (!d || !isCurrent(d)) return;
  if (sourceRoomId && !d.sourceRooms?.has(sourceRoomId) && !d.cards?.some(m => live(m) && m.card.source_room_id === sourceRoomId)) return;
  if (sourceRoomId) d.version = null;
  d.cardVersion = null;
  scheduleRender();
}

function summarize(d, items) {
  const eligible = items.filter(m => !privateItem(m));
  const version = JSON.stringify([new Date().toDateString(), eligible.map(m =>
    [visibleUnits(d, m).map(unitKey), itemRevision(m), m.card, m.idea, m.prompt, m.content])]);
  if (d.version === version) return;
  d.version = version;
  clearTimeout(d.timer);
  d.failed = false;
  const seq = ++d.summaryId;
  d.pending = Boolean(eligible.length && ui.protocolReady);
  if (!d.pending) { d.answer = null; return; }
  d.timer = setTimeout(async () => {
    if (!isCurrent(d) || seq !== d.summaryId) return;
    let current, sourceRooms;
    try {
      ({ current, sourceRooms } = await api('/api/summon/digest', 'POST', {}));
    } catch { /* Keep the last applicable summary and the explicit history entry. */ }
    if (!isCurrent(d) || seq !== d.summaryId) return;
    d.pending = false;
    d.failed = !Array.isArray(current);
    if (!d.failed) {
      d.answer = current;
      d.sourceRooms = new Set(sourceRooms);
      d.reviewed = new Map(eligible.map(m => [itemKey(m), itemRevision(m)]));
    }
    scheduleRender();
  }, 600);
}

// Show only the original entries behind this topic. The full physical card
// remains available in history, including separately dismissed entries.
function topicMember(item, origins) {
  const parts = origins?.filter(p => p.source === itemKey(item) && p.part);
  if (!parts?.length) return item;
  const member = { ...item, _digestParts: parts };
  const entries = parts.map(p => item.card.items?.[p.foldIndex]).filter(Boolean);
  if (!entries.length) return member;
  const [primary] = entries;
  return {
    ...member, createdAt: primary.at, updatedAt: primary.at,
    delivery_meta: primary.delivery_meta, delivery_metas: primary.delivery_metas,
    card: {
      ...item.card, items: entries, summary: primary.summary, source_message_id: primary.source_message_id,
      delivery_meta: primary.delivery_meta, delivery_metas: primary.delivery_metas,
    },
  };
}

// Only merge source records for display. Decisions still use their original
// message ids, controls and room permissions, and history remains untouched.
function currentGroups(d, active, now) {
  const byKey = new Map(active.map(m => [itemKey(m), m]));
  const shown = new Set();
  const groups = [];
  for (const group of d.answer || []) {
    if (group.until <= now) continue;
    if (group.origins?.some(p => !d.bySource?.get(p.source)?.some(u => !u.dismissed && u.part === (p.part ?? null)))) continue;
    const members = group.sources.map(key => byKey.get(key));
    if (members.some(m => !m || privateItem(m) || d.reviewed?.get(itemKey(m)) !== itemRevision(m))) continue;
    groups.push({ ...group, members: members.map(m => topicMember(m, group.origins)) });
    for (const key of group.sources) shown.add(key);
  }
  for (const m of byKey.values()) {
    if (shown.has(itemKey(m))) continue;
    const unreviewed = !d.answer || d.reviewed?.get(itemKey(m)) !== itemRevision(m);
    if (privateItem(m) || (unreviewed && !m.quota && decision(m) && (m.card?.expires_at || d.failed))) groups.push({ members: [m] });
  }
  return groups;
}

function makeLines(groups) {
  const [first, second] = groups;
  if (!first) return [];
  const fact = ({ members: [m], text }) => ({ source: itemKey(m), text: text || stripMarkdown(description(m)) || label(m) });
  const m = first.members[0];
  return [fact(first), second ? fact(second) : {
    source: itemKey(m), text: first.detail || [label(m), formatTime(itemTime(m), true)].filter(Boolean).join(' · '),
  }];
}

function renderGroup({ members, text }, dismissButton) {
  const [m] = members;
  const raw = item => renderChatMessage({ ...item, _digestPanel: true }, [], false, true);
  if (!text || m.card?.kind !== 'relay' || decision(m)) {
    return dismissButton ? `<div class="digest-entry">${raw(m)}${dismissButton}</div>` : raw(m);
  }
  const source = roomById(m.card.source_room_id);
  const names = [...new Set(members.flatMap(item => item._digestParts?.map(p => p.room || p.title || label(item)) || [label(item)]))].join(' · ');
  const caption = members.length > 1
    ? t('web.digest.originals_count', { count: members.length })
    : t('web.digest.view_original');
  return `<div class="digest-topic">
    <div class="digest-topic-heading">
      ${source ? groupAvatar(source, 26, '') : ''}
      ${source && members.every(item => item.card.source_room_id === source.id)
        ? `<button type="button" data-action="jump-card-source" data-room="${esc(source.id)}" data-msg-id="${esc(m.card.source_message_id || '')}" title="${esc(t('chat.jump_source'))}"><strong>${esc(names)}</strong></button>`
        : `<strong>${esc(names)}</strong>`}
      <time>${esc(formatTime(itemTime(m), true))}</time>
    </div>
    <div class="digest-topic-text">${esc(text)}</div>
    <details class="digest-originals"><summary>${esc(caption)}${icon('chevronDown', 14)}</summary>
      ${members.map(raw).join('')}
    </details>
    ${dismissButton}
  </div>`;
}

function panelGroups(d, items, groups) {
  if (d.filter === 'all') return items.map(m => ({ members: [m] }));
  if (d.filter === 'question') return items.filter(m => (visibleUnits(d, m).length || m._exiting) && decision(m)).map(m => ({ members: [m] }));
  const visible = groups.filter(({ members: [m] }) => d.filter === 'active' || (m._hubVirtual || m.card.kind) === d.filter);
  for (const m of items) {
    if (m._exiting && (d.filter === 'active' || d.filter === m._hubVirtual)) visible.push({ members: [m] });
  }
  return visible;
}

function paintPanel(d, items, groups) {
  const { host, list } = d;
  const stamp = i18nStamp();
  const { question, idea, relay, reminder } = HUB_FILTER_LABELS;
  const tabs = { active: t('web.room_details.tag_current'), question, idea, relay, reminder, all: t('web.digest.tab_history') };
  const tabHtml = Object.entries(tabs).map(([id, title]) =>
    `<button type="button" data-action="digest-filter" data-filter="${id}" aria-pressed="${d.filter === id}">${esc(title)}</button>`).join('');
  const bar = $('.digest-tabs', host);
  if (d.tabHtml !== tabHtml) { d.tabHtml = tabHtml; bar.innerHTML = tabHtml; }
  d.rowTargets = new Map();
  const rows = panelGroups(d, items, groups).map(group => {
    const first = group.members[0];
    const key = first._digestParts ? JSON.stringify([itemKey(first), first._digestParts.map(p => p.part)]) : itemKey(first);
    const targets = group.members.flatMap(m => visibleUnits(d, m));
    d.rowTargets.set(key, targets);
    const dismissButton = targets.length
      ? `<button type="button" class="digest-ack" data-action="digest-dismiss" data-group="${esc(key)}" title="${esc(t('web.digest.dismiss_one_title'))}" ${d.busy ? 'disabled' : ''}>${esc(t('web.hub_feed.got_it'))}</button>`
      : '';
    const cleared = d.filter === 'all' && !targets.length && d.bySource?.get(itemKey(first))?.some(u => u.dismissed);
    const html = renderGroup(group, cleared ? `<span class="digest-cleared">${esc(t('web.digest.cleared_badge'))}</span>` : dismissButton);
    return { key, sig: `${stamp}:${html}`, renderHtml: () => html };
  });
  const curated = d.filter !== 'all' && d.filter !== 'question';
  const failed = d.error || (curated && d.failed);
  if (!rows.length || failed) {
    const message = d.error ? t('web.digest.err_sync') : failed ? t('web.digest.err_curate')
      : d.loading ? t('web.digest.loading') : curated && d.pending ? t('web.digest.curating')
      : d.filter === 'active' ? t('web.digest.empty_active') : t('web.digest.empty_filter', { filter: tabs[d.filter] });
    const html = `<div class="digest-empty">${esc(message)}${failed ? `<button type="button" data-action="digest-retry">${esc(t('common.retry'))}</button>` : ''}</div>`;
    rows.push({ key: 'status', sig: `${stamp}:${html}`, renderHtml: () => html });
  }
  reconcileKeyedChildren(list, rows, { preserveDetails: true });
  const space = d.refs.shellWrap.getBoundingClientRect().top - $('.digest-surface', host).getBoundingClientRect().bottom;
  host.style.setProperty('--digest-space', Math.max(120, space - 18) + 'px');
  $('.digest-credit', host).textContent = !curated ? t('web.digest.credit_raw') : d.pending ? t('web.digest.credit_curating') : d.answer ? t('web.digest.credit_curated') : '';
  if (d.scrollReset) { list.scrollTop = 0; d.scrollReset = false; }
  if (d.jumpId) {
    const node = $('[data-message-id="' + CSS.escape(d.jumpId) + '"]', list);
    if (node) {
      list.scrollTop += node.getBoundingClientRect().top - list.getBoundingClientRect().top;
      node.classList.add('is-flash-highlight');
      setTimeout(() => node.classList.remove('is-flash-highlight'), 1400);
    }
    if (node || !d.loading) d.jumpId = null;
  }
}

function paint(d, items, groups) {
  syncDigestShellI18n(d);
  const { host } = d;
  const lines = d.lines = makeLines(groups);
  d.clearTargets = items.flatMap(m => visibleUnits(d, m));
  host.hidden = !d.open && !lines.length;
  host.classList.toggle('is-open', d.open);
  if (host.hidden) return;
  const clear = $('.digest-clear', host);
  clear.hidden = !d.clearTargets.length || (!lines.length && (!d.open || d.filter === 'all'));
  clear.disabled = Boolean(d.busy);
  const [primary, secondary] = lines;
  const first = groups[0]?.members[0];
  const headline = primary?.text || (d.filter === 'all' ? t('web.digest.headline_history') : t('web.digest.headline_default'));
  const detail = secondary?.text || (d.filter === 'all' ? t('web.digest.detail_history')
    : d.failed || d.error ? t('web.digest.detail_error') : d.pending || d.loading ? t('web.digest.curating') : t('web.digest.detail_empty'));
  const copy = $('.digest-copy', host);
  const html = `<strong class="${first && required(first) ? 'needs-action' : ''}">${esc(headline)}</strong><span>${esc(detail)}</span>`;
  if (d.copy !== html) {
    d.copy = html;
    copy.innerHTML = html;
    copy.title = headline + '\n' + detail;
  }
  const toggle = $('.digest-toggle', host);
  toggle.setAttribute('aria-expanded', String(d.open));
  const at = groups.flatMap(group => group.members.map(itemTime)).filter(Boolean).sort().at(-1);
  const showDate = at && new Date(at).toDateString() !== new Date().toDateString();
  const meta = `<time>${at ? esc(formatTime(at, showDate)) : ''}</time><span>${esc(t(d.open ? 'common.collapse' : 'common.expand'))}${icon('chevronDown', 16)}</span>`;
  if (meta !== d.meta) { d.meta = meta; $('.digest-meta', host).innerHTML = meta; }
  const panel = $('#digest-panel', host);
  panel.hidden = !d.open;
  if (!d.open) return;
  $('[data-action="digest-quote"]', host).hidden = !lines.length || lines.some(line => groups.some(group =>
    itemKey(group.members[0]) === line.source && group.members.some(privateItem)));
  paintPanel(d, items, groups);
}

// Refresh a stationary header even if no messages arrive at the end of a
// quota window or at the change of day. Keep just one timer for the active hub.
let expiryTimer;
function scheduleExpiry(d, active, groups, now) {
  const tomorrow = new Date(now).setHours(24, 0, 0, 0);
  let at = active.length ? tomorrow : Infinity;
  for (const m of active) {
    if (m.quota && d.fetchedAt && d.fetchedAt + 120_000 > now) at = Math.min(at, d.fetchedAt + 120_000);
    const end = Date.parse(m.card?.expires_at);
    if (end > now && end < at) at = end;
  }
  for (const group of groups) if (group.until > now && group.until < at) at = group.until;
  if (d.refreshAt === at) return;
  d.refreshAt = at;
  clearTimeout(expiryTimer);
  if (!Number.isFinite(at)) return;
  expiryTimer = setTimeout(() => {
    const current = digest();
    if (current && isCurrent(current)) refreshDigestCards();
  }, at - now);
}

export function patchHubDigest(refs, view) {
  const host = $('.hub-digest-host', refs.layout);
  if (!host) return;
  const d = host._digest?.scope === scope() ? host._digest : mount(host, refs);
  d.readId ??= 0;
  d.summaryId ??= 0;
  const recent = view.timeline.filter(m => isNoticeCard(m) && !m.foldedIntoRoomId && !isLegacySupersededHubCard(m));
  const virtual = collectHubLiveItems();
  const version = JSON.stringify([ui.protocolReady, view.isReady, recent.map(m => [m.id, m.card]),
    virtual.map(m => [itemKey(m), m.idea?.updated_at, m.taskId, m.prompt])]);
  if (ui.protocolReady && view.isReady && d.cardVersion !== version) {
    d.cardVersion = version;
    fetchCards(d);
  }
  const now = Date.now();
  if (now >= d.refreshAt) {
    d.version = null;
    d.answer = null;
  }
  const cards = (d.cards || []).map(m => live(m) && Date.parse(m.card.expires_at) <= now
    ? { ...m, card: { ...m.card, status: 'expired', status_label: t('web.digest.expired_badge') } } : m);
  const items = [...virtual, ...cards];
  items.sort((a,b) => Date.parse(itemTime(b)) - Date.parse(itemTime(a)));
  const active = items.filter(m => visibleUnits(d, m).length).sort((a,b) => Number(Boolean(required(b))) - Number(Boolean(required(a))));
  if (d.cards && !d.loading && !d.error) summarize(d, active);
  const groups = currentGroups(d, active, now);
  if (!groups.length && d.closeWhenEmpty && d.filter === 'active') d.open = false;
  d.closeWhenEmpty = false;
  scheduleExpiry(d, active, groups, now);
  paint(d, items, groups);
}

function display(d, filter) {
  d.open = Boolean(filter);
  d.filter = filter || 'active';
  d.scrollReset = true;
  if (d.open && d.filter === 'all' && !d.history) fetchCards(d);
  render();
  scheduleVisibilitySnapshot();
}

export function closeDigest() {
  const d = digest();
  if (!d?.open) return false;
  display(d, null);
  return true;
}

export function digestMessage(id) {
  return digest()?.cards?.find(m => m.id === id);
}

export function openDigestMessage(id) {
  const d = digest();
  if (!d || !isCurrent(d)) return false;
  const item = digestMessage(id) || ui.messages.find(m => m.id === id) || ui.draftReplies[composerKey(ui.roomId)];
  if (item?.id !== id || !isNoticeCard(item)) return false;
  d.jumpId = id;
  display(d, 'all');
  return true;
}

async function dismiss(d, targets, all = false) {
  if (!d || !isCurrent(d) || d.busy || !targets?.length) return;
  d.busy = true;
  scheduleRender();
  try {
    const { hidden } = await api('/api/summon/dismiss', 'POST', {
      targets: targets.map(({ source, part, version }) => ({ source, part, version })),
    });
    if (!isCurrent(d)) return;
    const cleared = new Set(hidden.map(unitKey));
    for (const units of d.bySource.values()) {
      for (const unit of units) if (cleared.has(unitKey(unit))) unit.dismissed = true;
    }
    // Discard a list fetched before the write. Reconcile later arrivals by
    // version so that a new result folded into an old card remains visible.
    if (d.loading || cleared.size !== targets.length) {
      d.readId++;
      d.cardVersion = null;
    }
    if (all) { d.open = false; d.filter = 'active'; }
    else d.closeWhenEmpty = true;
    if (cleared.size !== targets.length) toast(t('web.digest.toast_updated_preserved'));
    else if (all) toast(t('web.digest.toast_cleared_all'));
  } catch {
    if (isCurrent(d)) toast(t('web.digest.toast_clear_failed'));
  } finally {
    d.busy = false;
    if (isCurrent(d)) scheduleRender();
  }
}

export const digestActions = {
  'digest-dismiss'({ element }) {
    const d = digest();
    return dismiss(d, d?.rowTargets?.get(element.dataset.group));
  },
  'digest-clear'() {
    const d = digest();
    return dismiss(d, d?.clearTargets, true);
  },
  'digest-toggle'() {
    const d = digest();
    if (d) display(d, d.open ? null : 'active');
  },
  'digest-history'() {
    const d = digest();
    if (d) display(d, d.open && d.filter === 'all' ? null : 'all');
  },
  'digest-filter'({ element }) {
    const d = digest();
    if (d) display(d, element.dataset.filter);
  },
  'digest-retry'() {
    const d = digest();
    if (d) d.version = null;
    refreshDigestCards();
  },
  'digest-quote'() {
    const d = digest();
    if (!d || !isCurrent(d) || !d.lines?.length) return;
    const body = d.lines.map(l => l.text).join('\n');
    const title = t('web.digest.quote_card_title', { time: formatTime(new Date().toISOString(), true) });
    ui.hubCrossReply = null;
    ui.draftIdeaTweak = null;
    ui.draftReplies[composerKey(ui.roomId)] = {
      id: 'hub-digest', roomId: ui.roomId, digestQuote: true, content: body, card: { title, summary: body },
    };
    persistClientSession();
    display(d, null);
    $('#message-input')?.focus();
  },
  'digest-snapshot'() {
    const draft = ui.draftReplies[composerKey(ui.roomId)];
    if (draft?.digestQuote) openModal(draft.card.title, '', `<div class="digest-snapshot">${esc(draft.content)}</div>`);
  },
};
