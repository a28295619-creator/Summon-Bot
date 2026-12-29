import { currentLocale, t as tr, translatedHtml as th } from '../app/i18n.js';
import { ENGINE_ORDER, balances, formatMoney, percents, resetTime } from './state.js';

function sortEngineList(items) {
  const rankOf = id => {
    const idx = ENGINE_ORDER.indexOf(id);
    return idx >= 0 ? idx : ENGINE_ORDER.length;
  };
  return [...(items || [])].sort((a, b) => {
    if (Boolean(a.available) !== Boolean(b.available)) return a.available ? -1 : 1;
    if (Boolean(a.installed) !== Boolean(b.installed)) return a.installed ? -1 : 1;
    const ra = rankOf(a.id), rb = rankOf(b.id);
    if (ra !== rb) return ra - rb;
    return String(a.id).localeCompare(String(b.id));
  });
}

function quotaWindowName(item) {
  const { name, name_ui: hint, durationMinutes: minutes } = item;
  if (!hint || typeof hint !== 'object' || Array.isArray(hint)
      || (hint.sourceName != null && typeof hint.sourceName !== 'string')) return name;
  if (hint.kind === 'shared') {
    if (minutes === 10080) return tr('models.quota_window.weekly_shared');
    return minutes == null ? tr('models.quota_window.shared') : name;
  }
  if (hint.kind !== 'period' && hint.kind !== 'model_period') return name;
  if (minutes != null && (!Number.isFinite(minutes) || minutes <= 0)) return name;
  const period = minutes == null ? tr('models.quota_window.subscription')
    : minutes === 300 ? tr('models.quota_window.five_hours')
    : minutes === 1440 ? tr('models.quota_window.daily')
    : minutes === 10080 ? tr('models.quota_window.weekly')
    : minutes === 43200 ? tr('models.quota_window.monthly')
    : tr('models.quota_window.minutes', { minutes });
  if (hint.kind === 'period') return period;
  const model = hint.sourceName?.trim() ? hint.sourceName : tr('models.quota_window.model');
  return `${model} · ${period}`;
}

function usageBody(usage, esc, compact = false) {
  if (usage?.status === 'not_connected') return `<small class="model-usage-note">${esc(usage.note || tr('web.model.not_enabled'))}</small>`;
  if (usage?.status === 'unconfigured') return '<small class="model-usage-note">' + th('web.model.setup_needed') + '</small>';
  if (usage?.status === 'connecting') return '<small class="model-usage-note">' + th('web.model.connecting') + '</small>';
  if (!usage || usage.status === 'loading') return '<small class="model-usage-note">' + th('web.model.reading_quota') + '</small>';
  if (usage.status === 'shared') return `<small class="model-usage-note">${esc(usage.note)}</small>`;
  const windows = percents(usage), money = balances(usage);
  const shown = compact ? windows.slice(0, 2) : windows;
  const credits = typeof usage?.credits === 'number' && Number.isFinite(usage.credits) ? usage.credits : null;
  const status = usage.status === 'error' ? (usage.stale ? tr('web.model.last_reading_not_updated') : tr('web.model.cant_read_right_now')) : usage.unsupported ? tr('web.model.connected_no_quota_api') : !windows.length && !money.length && credits === null && !usage.unlimited ? tr('web.model.no_quota_data') : '';
  return `${money.length ? `<div class="model-balances">${money.map(value => `<strong>${esc(formatMoney(value))}<small>${th('web.model.balance')}</small></strong>`).join('')}</div>` : ''}
      ${shown.map(item => {
        const label = esc(quotaWindowName(item));
        return `<div class="model-quota-window"><div><span>${label}</span><strong>${Math.round(item.remainingPercent)}% <small>${th('web.model.remaining')}</small></strong></div><span class="model-quota-track ${item.remainingPercent < 10 ? 'low' : ''}" role="meter" aria-label="${label}${th('web.model.remaining_quota')}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(item.remainingPercent)}"><i style="width:${Math.max(0, Math.min(100, item.remainingPercent))}%"></i></span>${!compact && item.resetsAt ? `<small>${esc(resetTime(item.resetsAt))} · ${esc(new Date(item.resetsAt).toLocaleString(currentLocale()))}</small>` : ''}</div>`;
      }).join('')}
      ${credits !== null && !compact ? `<span class="model-usage-note">${th('web.model.extra_credits')} ${new Intl.NumberFormat(currentLocale(), { maximumFractionDigits: 2 }).format(credits)}</span>` : ''}
      ${usage?.unlimited ? '<span class="model-usage-note">' + th('web.model.unlimited_extra_quota') + '</span>' : ''}
      ${status ? `<small class="model-usage-note ${usage?.status === 'error' ? 'quota-warning' : ''}">${esc(status)}</small>` : ''}
      ${!compact && usage?.error ? `<p class="models-inline-error">${esc(usage.error)}</p>` : ''}
      ${!compact && usage?.checkedAt ? `<small class="model-usage-note">${th('web.model.updated_detail')} ${esc(new Date(usage.checkedAt).toLocaleString(currentLocale()))}</small>` : ''}`;
}

const duration = window => (Number.isFinite(window.durationMinutes) ? window.durationMinutes : null);

function tankIconDescriptor(tank) {
  const brandLower = String(tank?.brand || tank?.shortLabel || '').toLowerCase();
  const firstEng = tank?.engineIds?.[0] || '';
  const hasEngineOnly = Boolean(firstEng && !(tank?.connectionIds?.length));
  if (brandLower === 'go' || brandLower.includes('opencode')) return { provider: 'opencode-go', kind: 'api' };
  if (brandLower === 'agy' || firstEng === 'agy') return { role: 'executor', id: 'agy', kind: 'agy' };
  if (brandLower.includes('codex') || firstEng === 'codex') return { role: hasEngineOnly ? 'executor' : 'model', id: firstEng || 'codex', kind: 'codex', provider: 'openai-codex' };
  if (brandLower.includes('grok') || firstEng === 'grok-build') return { role: hasEngineOnly ? 'executor' : 'model', id: firstEng || 'grok', kind: 'grok', provider: 'xai' };
  if (brandLower.includes('claude') || firstEng === 'claude-code') return { role: hasEngineOnly ? 'executor' : 'model', id: firstEng || 'claude-code', kind: 'claude', provider: 'anthropic' };
  if (brandLower.includes('deepseek')) return { provider: 'deepseek', kind: 'api' };
  if (brandLower.includes('openrouter')) return { provider: 'openrouter', kind: 'api' };
  return { role: hasEngineOnly ? 'executor' : 'model', id: firstEng || tank?.id || '', provider: brandLower, kind: brandLower };
}

function windowShortTag(window) {
  const mins = duration(window);
  if (mins === 300) return '5h';
  if (mins === 10080) return tr('web.model.week');
  if (mins === 1440) return tr('web.model.day');
  if (mins === 43200) return tr('web.model.month');
  return tr('web.model.left');
}

function tankMetrics(tank) {
  const usage = tank.usage;
  const windows = percents(usage);
  const isBalance = tank.kind === 'balance';
  const isLoading = tank.status === 'loading' && !windows.length && !tank.balanceLabel;
  const isErrorNoData = tank.status === 'error' && !windows.length && !tank.balanceLabel;
  const primaryPoolWindows = windows.filter(window => window.limitId === 'primary' || window.limitId === 'codex');
  const primaryWindows = primaryPoolWindows.length ? primaryPoolWindows : windows;
  const weekly = primaryWindows.find(window => duration(window) === 10080) || null;
  const fiveHours = primaryWindows.find(window => duration(window) === 300) || null;
  const single = !weekly && !fiveHours ? (primaryWindows[0] || null) : null;
  const hasLow = Boolean(
    tank.alert
    || (fiveHours && fiveHours.remainingPercent <= 15)
    || (weekly && weekly.remainingPercent <= 15)
    || (single && single.remainingPercent <= 15)
    || (!fiveHours && !weekly && !single && typeof tank.primaryPercent === 'number' && tank.primaryPercent <= 15)
  );
  return { isBalance, isLoading, isErrorNoData, weekly, fiveHours, single, hasLow };
}

function renderCardMeters(tank, esc) {
  const m = tankMetrics(tank);
  if (m.isLoading) {
    return `<div class="quota-card-state"><i class="quota-mini-spinner" aria-hidden="true"></i><span>${th('web.model.reading')}</span></div>`;
  }
  if (m.isBalance) {
    return `<div class="quota-card-big is-money">${esc(tank.balanceLabel || tr('web.model.balance'))}</div><div class="quota-card-sub">${th('web.model.api_balance')}</div>`;
  }
  if (m.isErrorNoData) {
    return `<div class="quota-card-state is-muted">${th('web.model.unavailable')}</div>`;
  }
  if (m.fiveHours && m.weekly) {
    const h5 = Math.max(0, Math.min(100, m.fiveHours.remainingPercent));
    const wk = Math.max(0, Math.min(100, m.weekly.remainingPercent));
    const h5Low = h5 <= 15;
    const wkLow = wk <= 15;
    return `<div class="quota-meter-rows">
        <div class="quota-meter-row"><span class="quota-meter-k">5h</span><span class="quota-meter-track ${h5Low ? 'is-low' : ''}"><i style="width:${h5}%"></i></span><span class="quota-meter-v ${h5Low ? 'is-low' : ''}">${Math.round(h5)}%</span></div>
        <div class="quota-meter-row"><span class="quota-meter-k">${th('web.model.week')}</span><span class="quota-meter-track is-wk ${wkLow ? 'is-low' : ''}"><i style="width:${wk}%"></i></span><span class="quota-meter-v ${wkLow ? 'is-low' : ''}">${Math.round(wk)}%</span></div>
      </div>`;
  }
  const only = m.fiveHours || m.weekly || m.single;
  if (only) {
    const pct = Math.max(0, Math.min(100, only.remainingPercent));
    const low = pct <= 15;
    return `<div class="quota-card-big ${low ? 'is-low' : ''}">${Math.round(pct)}%<small>${esc(windowShortTag(only))}</small></div><span class="quota-meter-track ${low ? 'is-low' : ''}"><i style="width:${pct}%"></i></span>`;
  }
  if (typeof tank.primaryPercent === 'number') {
    const pct = Math.max(0, Math.min(100, tank.primaryPercent));
    const low = pct <= 15;
    return `<div class="quota-card-big ${low ? 'is-low' : ''}">${Math.round(pct)}%</div><span class="quota-meter-track ${low ? 'is-low' : ''}"><i style="width:${pct}%"></i></span>`;
  }
  return `<div class="quota-card-state is-muted">${th('web.model.online')}</div>`;
}

function tankDescription(tank, roleLabel) {
  const m = tankMetrics(tank);
  const label = tank.shortLabel || tank.brand || tank.name || tr('web.model.account');
  const useSummary = Array.isArray(tank.uses) && tank.uses.length ? tank.uses.map(u => u.label).join(' / ') : '';
  const details = [roleLabel ? `${label}（${roleLabel}）` : label, tank.name !== label ? tank.name : '', useSummary];
  const windows = [m.fiveHours, m.weekly, m.single].filter(Boolean);
  for (const item of windows) {
    details.push(tr('web.model.window_remaining', { value: quotaWindowName(item), detail: Math.round(item.remainingPercent) }));
  }
  if (!m.weekly && !m.single && tank.balanceLabel) details.push(tr('web.model.balance_value', { value: tank.balanceLabel }));
  else if (m.isErrorNoData) details.push(tr('web.model.quota_currently_unavailable'));
  return [...new Set(details.filter(Boolean))].join('\n');
}

function quotaCard(tank, roleLabel, esc, isPopoverOpen) {
  const m = tankMetrics(tank);
  const label = tank.shortLabel || tank.brand || tank.name || tr('web.model.account');
  const brandSvg = globalThis.SummonModelIcons.svg(tankIconDescriptor(tank), 13);
  const classes = [
    'quota-card',
    m.hasLow ? 'is-low' : '',
    m.isBalance ? 'is-balance' : '',
    tank.stale ? 'is-stale' : '',
    isPopoverOpen ? 'is-open' : '',
  ].filter(Boolean).join(' ');

  return `<button type="button" class="${classes}" data-action="models-quota" data-id="${esc(tank.id)}" aria-label="${esc(tankDescription(tank, roleLabel))}" aria-busy="${Boolean(m.isLoading)}" aria-expanded="${Boolean(isPopoverOpen)}" aria-controls="model-quota-popover">
      <div class="quota-card-top"><span class="quota-card-brand">${brandSvg}<span>${esc(label)}</span></span>${roleLabel ? `<span class="quota-card-role">${esc(roleLabel)}</span>` : ''}</div>
      ${renderCardMeters(tank, esc)}
    </button>`;
}

export {
  quotaCard, renderCardMeters, sortEngineList, tankIconDescriptor, tankMetrics, usageBody,
};
