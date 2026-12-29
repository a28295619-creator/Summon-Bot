import { approvalQuestion, packProgress } from '../app/ui-hints.js';
import { currentLocale, t as tr } from '../app/i18n.js';
const COL_GAP = 78;
const ROW_GAP = 14;
const ROOT_GAP = 22;
const MAX_INITIAL_ITEMS = 8;
const MIN_SCALE = 0.35;
const MAX_SCALE = 1.85;

const cv = {
  expanded: new Set(),
  showAll: new Set(),
  selectedNodeId: null,
  inspector: null, // { kind: 'execution'|'file'|'memory'|'bot', ... }
  inspectorLoading: false,
  inspectorData: null,
  inspectorFileRev: null,
  x: 64,
  y: 72,
  scale: 1,
  initialized: false,
  dragging: false,
  dragStartX: 0,
  dragStartY: 0,
  panStartX: 0,
  panStartY: 0,
  dragMoved: false,
  animFrame: 0,
  layoutNodes: new Map(),
  layoutEdges: [],
  detachedOpen: false,
  botDetailsCache: new Map(),
  botDetailsLoading: new Set(),
};

function botCacheKey(botId) {
  return `${window.SummonHub?.state?.activeNodeId || ''}:${botId}`;
}

let ctx = null;

function setContext(nextCtx) {
  ctx = nextCtx;
}

function relativeTime(iso) {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const diff = Date.now() - ms;
  if (diff < 60000) return tr('web.overview.just_now');
  if (diff < 3600000) return tr('web.overview.minutes_ago', { value: Math.floor(diff / 60000) });
  if (diff < 86400000) return tr('web.overview.hours_ago', { value: Math.floor(diff / 3600000) });
  const days = Math.floor(diff / 86400000);
  if (days < 7) return tr('web.overview.days_ago', { value: days });
  return new Intl.DateTimeFormat(currentLocale(), { month: 'numeric', day: 'numeric' }).format(new Date(ms));
}

function cleanSummary(raw, fallback = '') {
  let text = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!text) return fallback;
  // Strip raw JSON envelopes if an old execution stored stringified JSON as output summary.
  if ((text.startsWith('{') && text.endsWith('}')) || (text.startsWith('[') && text.endsWith(']'))) {
    try {
      const parsed = JSON.parse(text);
      const extracted = parsed?.summary || parsed?.title || parsed?.message || parsed?.text || parsed?.result || '';
      if (typeof extracted === 'string' && extracted.trim()) text = extracted.replace(/\s+/g, ' ').trim();
      else return fallback || tr('web.overview.structured_output_open_for_details');
    } catch { /* keep text */ }
  }
  return text.length > 110 ? text.slice(0, 108) + '…' : text;
}

function memoryText(item) {
  if (typeof item === 'string') return item;
  return item?.summary || item?.content || item?.text || item?.title || item?.note || item?.fact || '';
}

function executionSummary(item) {
  const isLive = ctx.LIVE_EXEC_STATUSES.has(item.status);
  const needsInput = ['needs_input', 'awaiting_input'].includes(item.status);
  const fallback = `${ctx.executionLabel(item)} · ${ctx.labels[item.status] || item.status || tr('common.unknown')}`;
  if (needsInput) return approvalQuestion(item.pending_requests?.[0]) || cleanSummary(item.pending_requests?.[0]?.question || item.live_progress || item.work_summary, tr('web.overview.awaiting_your_confirmation_or_reply'));
  if (isLive) return packProgress(item) || cleanSummary(item.live_progress || item.work_summary, tr('web.overview.running_task'));
  if (item.status === 'failed' && item.last_error?.message) {
    return cleanSummary(item.work_summary || item.last_error.message, fallback);
  }
  return cleanSummary(item.work_summary || item.live_progress, fallback);
}

function botRoleOrder(room, bot) {
  if (room?.lead_bot_id === bot.id || bot.role_id === 'group-lead') return 0;
  if (bot.role_id === 'eggbot') return 2;
  return 1;
}

function botRoleBadge(room, bot) {
  if (room?.lead_bot_id === bot.id || bot.role_id === 'group-lead') return tr('web.room_edit.role_lead');
  if (bot.role_id === 'eggbot') return tr('web.room_details.role_hatch_short');
  return '';
}

export {
  COL_GAP, MAX_INITIAL_ITEMS, MAX_SCALE, MIN_SCALE, ROOT_GAP, ROW_GAP, botCacheKey, botRoleBadge,
  botRoleOrder, cleanSummary, ctx, cv, executionSummary, memoryText, relativeTime, setContext,
};
