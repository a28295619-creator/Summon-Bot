import { api, refreshOpenSettingsBody, render, renderTopbar, toast } from './commands.js';
import { $, esc, formatTime, icon } from './dom.js';
import { currentLocale, onI18nChange, refreshLanguageMarkup, t } from './i18n.js';
import { nameOf } from './identity.js';
import { showModal } from './modals.js';
import { isSummonHubRoom, roomById, state, ui } from './state.js';

function fieldDomainMeta(domain) {
  switch (domain) {
    case 'external.watch': return { label: t('web.field.domain_external'), cls: 'is-external' };
    case 'capability': return { label: t('web.field.domain_capability'), cls: 'is-capability' };
    case 'team.reflect': return { label: t('web.field.domain_reflect'), cls: 'is-reflect' };
    case 'personal.rhythm': return { label: t('web.field.domain_personal'), cls: 'is-personal' };
    case 'host.onboarding': return { label: t('web.field.domain_onboarding'), cls: 'is-onboarding' };
    case 'room.work': return { label: t('web.field.domain_room_work'), cls: '' };
    default: return { label: domain || t('web.field.domain_fallback'), cls: '' };
  }
}
function formatRemainingExpiry(iso) {
  if (!iso) return '';
  const ms = Date.parse(iso) - Date.now();
  if (!Number.isFinite(ms)) return '';
  if (ms <= 0) return t('web.field.expiring_soon');
  const hrs = Math.round(ms / 3_600_000);
  if (hrs >= 24) return t('web.field.expires_in_days', { count: Math.round(hrs / 24) });
  if (hrs >= 1) return t('web.field.expires_in_hours', { count: hrs });
  return t('web.field.expires_in_minutes', { count: Math.max(1, Math.round(ms / 60_000)) });
}
function renderFieldStats(stats, cogSummary, budgetLedger, l4Shadow) {
  const today = budgetLedger?.today || {};
  const totalTokens = (Number(today.measured_tokens) || 0) + (Number(today.estimated_tokens) || 0);
  const totalCost = (Number(today.measured_cost_usd) || 0) + (Number(today.estimated_cost_usd) || 0);
  const reservedCost = Number(budgetLedger?.reserved_cost_usd) || 0;
  const activeRes = Number(budgetLedger?.active_autonomous_reservations) || 0;
  const loc = currentLocale();
  return `<section class="field-stats-card" aria-label="${esc(t('web.field.stats_a11y'))}">
    <div class="field-stats-row">
      <span class="field-stat-chip">${esc(t('web.field.stat_glances'))} <strong>${Number(stats.glances_last_hour) || 0}</strong></span>
      <span class="field-stat-chip">${esc(t('web.field.stat_private_mains'))} <strong>${Number(stats.private_mains_last_hour) || 0}</strong></span>
      <span class="field-stat-chip ${stats.tripped ? 'is-tripped' : ''}">${esc(t('web.field.stat_breaker'))} <strong>${esc(t(stats.tripped ? 'web.field.breaker_cooling' : 'web.field.breaker_normal'))}</strong></span>
      <span class="field-stat-chip">${esc(t('web.field.stat_ext_events'))} <strong>${Number(cogSummary.external_event_tensions) || 0}</strong></span>
      <span class="field-stat-chip">${esc(t('web.field.stat_followups'))} <strong>${Number(cogSummary.followup_tensions) || 0}</strong></span>
      <span class="field-stat-chip">${esc(t('web.field.stat_discoveries'))} <strong>${Number(cogSummary.autonomous_discoveries) || 0}</strong></span>
      <span class="field-stat-chip">${esc(t('web.field.stat_shadow_decisions'))} <strong>${Number(cogSummary.shadow_decisions) || 0}</strong></span>
      <span class="field-stat-chip">${esc(t('web.field.stat_pending_actions'))} <strong>${Number(cogSummary.pending_actions) || 0}</strong></span>
      <span class="field-stat-chip">${esc(t('web.field.stat_active_experiments'))} <strong>${Number(cogSummary.active_experiments) || 0}</strong></span>
    </div>
    <div class="field-stats-row" style="margin-top:6px">
      <span class="field-stat-chip">${esc(t('web.field.stat_today_calls'))} <strong>${Number(today.calls) || 0}</strong></span>
      <span class="field-stat-chip">${esc(t('web.field.stat_today_usage'))} <strong>${totalTokens.toLocaleString(loc)}</strong> tok${totalCost > 0 ? ` · $${totalCost.toFixed(4)}` : ''}</span>
      <span class="field-stat-chip">${esc(t('web.field.stat_active_reservations'))} <strong>${activeRes}</strong>${reservedCost > 0 ? ` · $${reservedCost.toFixed(4)}` : ''}</span>
      <span class="field-stat-chip">${esc(t('web.field.stat_cases'))} <strong>${Number(cogSummary.work_cases) || 0}</strong> · ${esc(t('web.field.stat_open_questions'))} <strong>${Number(cogSummary.open_questions) || 0}</strong> · ${esc(t('web.field.stat_calibrated'))} <strong>${Number(cogSummary.calibrated_decisions) || 0}</strong></span>
    </div>
    <div class="field-stats-row" style="margin-top:8px;justify-content:space-between;align-items:center">
      <span class="subtle" style="font-size:12px">${esc(t(l4Shadow ? 'web.field.l4_shadow_on_desc' : 'web.field.l4_shadow_off_desc'))}</span>
      <button type="button" class="secondary-button small-button" data-action="toggle-l4-shadow" data-enabled="${l4Shadow ? '0' : '1'}">${esc(t(l4Shadow ? 'web.field.l4_switch_live' : 'web.field.l4_enable_shadow'))}</button>
    </div>
  </section>`;
}

function renderTensions(tensions) {
  const tensionTypeLabel = type => ({
    cognitive: t('web.field.tension_cognitive'),
    action: t('web.field.tension_action'),
    interaction: t('web.field.tension_interaction'),
  }[type] || '');
  return `<section class="field-section">
    <div class="field-section-head">
      <h3>${esc(t('web.field.tensions_heading', { count: tensions.length }))}</h3>
      <span class="subtle" style="font-size:12px">${esc(t('web.field.tensions_sub'))}</span>
    </div>
    <div class="field-list">
      ${tensions.length ? tensions.map(item => {
        const meta = fieldDomainMeta(item.domain);
        const typeTag = tensionTypeLabel(item.tension_type);
        const room = item.room_id ? roomById(item.room_id) : null;
        const ownerLabel = item.delivery_owner
          ? nameOf(item.delivery_owner)
          : (item.owner_hint ? t('web.field.unclaimed_suggested', { name: nameOf(item.owner_hint) }) : t('web.field.unclaimed'));
        const stepCount = Array.isArray(item.contributions) ? item.contributions.length : 0;
        const expiryText = formatRemainingExpiry(item.expires_at);
        const checkNote = (item.next_check_at || item.check_state?.next_check_at)
          ? t('web.field.next_check_at', { time: formatTime(item.next_check_at || item.check_state.next_check_at, true) })
          : '';
        const condSuffix = Array.isArray(item.reactivation_conditions) && item.reactivation_conditions.length
          ? ` (${item.reactivation_conditions.join('; ')})`
          : '';
        const waitInfo = item.wait_reason
          ? `${t('web.field.wait_condition', { reason: item.wait_reason })}${condSuffix}`
          : '';
        const pendingSigCount = Array.isArray(item.pending_reactivation_signals) ? item.pending_reactivation_signals.length : 0;
        return `<article class="field-card">
          <div class="field-card-top">
            <div class="field-card-badges">
              <span class="field-domain-pill ${meta.cls}">${esc(meta.label)}</span>
              ${typeTag ? `<span class="field-subject-tag">${esc(typeTag)}</span>` : ''}
              ${item.subject ? `<span class="field-subject-tag">${esc(item.subject)}</span>` : ''}
              ${pendingSigCount ? `<span class="field-subject-tag">${esc(t('web.field.pending_signals_count', { count: pendingSigCount }))}</span>` : ''}
            </div>
            <button type="button" class="secondary-button small-button" data-action="dismiss-field-tension" data-id="${esc(item.id)}" data-revision="${esc(item.revision ?? 1)}">${esc(t('web.field.stop_watching'))}</button>
          </div>
          <div class="field-card-summary">${esc(item.summary || '')}</div>
          ${waitInfo ? `<div class="subtle" style="font-size:12px;margin-top:4px">${esc(waitInfo)}</div>` : ''}
          <div class="field-card-meta">
            <span>${esc(t('web.field.owner_prefix', { name: ownerLabel }))}</span>
            ${stepCount ? `<span>${esc(t('web.field.collab_steps', { count: stepCount }))}</span>` : ''}
            ${room ? `<button type="button" class="text-button" data-action="jump-field-room" data-room="${esc(room.id)}">${esc(t('web.field.room_prefix', { name: room.name }))}</button>` : ''}
            ${checkNote ? `<span>${esc(checkNote)}</span>` : ''}
            ${expiryText ? `<span>${esc(expiryText)}</span>` : ''}
          </div>
        </article>`;
      }).join('') : `<div class="field-empty">${esc(t('web.field.tensions_empty'))}</div>`}
    </div>
  </section>`;
}

export const mandateActions = Object.freeze({
  confirm: { states: ['draft'], button: 'web.field.mandate_confirm', receipt: 'web.actions.mandate_confirmed', style: 'primary-button small-button' },
  pause: { states: ['active'], button: 'web.field.mandate_pause', receipt: 'web.actions.mandate_paused', style: 'secondary-button small-button' },
  resume: { states: ['paused'], button: 'web.field.mandate_resume', receipt: 'web.actions.mandate_resumed', style: 'primary-button small-button' },
  revoke: { states: ['draft', 'active', 'paused'], button: 'web.field.mandate_revoke', receipt: 'web.actions.mandate_revoked', style: 'text-button' },
});

const mandateStatuses = {
  draft: 'protect.auth.grant.badge_pending',
  active: 'web.field.mandate_status_active',
  paused: 'web.field.mandate_status_paused',
  revoked: 'web.field.mandate_status_revoked',
  expired: 'web.field.mandate_status_expired',
  superseded: 'web.field.mandate_status_superseded',
};

function renderMandates(mandates) {
  return `<section class="field-section">
    <div class="field-section-head">
      <h3>${esc(t('web.field.mandates_heading', { count: mandates.length }))}</h3>
      <span class="subtle" style="font-size:12px">${esc(t('web.field.mandates_sub'))}</span>
    </div>
    <div class="field-list">
      ${mandates.length ? mandates.map((item, index) => {
        const room = item.room_id ? roomById(item.room_id) : null;
        const ledger = item.usage_ledger || {};
        const statusText = Object.hasOwn(mandateStatuses, item.status)
          ? t(mandateStatuses[item.status]) : item.status || t('web.field.mandate_status_unknown');
        const descriptionId = 'mandate-terms-' + index;
        const summaryText = item.summary || item.goal_summary || item.scope_summary || '';
        const expiryIso = item.valid_until || item.expires_at || null;
        const maxCost = Number(item.resources?.max_cost_usd ?? 0);
        const freqParts = [
          item.frequency_limit && item.frequency_limit.max_per_period
            ? t('web.field.mandate_freq_limit', { hours: item.frequency_limit.period_hours || 168, max: item.frequency_limit.max_per_period })
            : t('web.field.mandate_no_freq_limit'),
          item.duration_limit_minutes ? t('web.field.mandate_duration_limit', { minutes: item.duration_limit_minutes }) : t('web.field.mandate_no_duration_limit'),
        ];
        const freqText = freqParts.join(' · ');
        const costText = maxCost > 0
          ? t('web.field.mandate_budget_cap', { max: maxCost.toFixed(2), used: Number(ledger.total_cost_usd || 0).toFixed(4) })
          : t('web.field.mandate_no_extra_billing');
        const allowedText = Array.isArray(item.allowed_actions) && item.allowed_actions.length
          ? t('web.field.mandate_allowed', { list: item.allowed_actions.join(', ') })
          : '';
        const forbiddenText = Array.isArray(item.forbidden_actions) && item.forbidden_actions.length
          ? t('web.field.mandate_forbidden', { list: item.forbidden_actions.join(', ') })
          : '';
        const termsLine = [
          allowedText,
          forbiddenText,
          t(item.scope?.experiment_only !== false ? 'web.field.mandate_scope_isolated' : 'web.field.mandate_scope_authorized'),
          item.delivery_target ? t('web.field.mandate_deliver_to', { target: item.delivery_target }) : '',
        ].filter(Boolean).join(' · ');
        return `<article class="field-card">
          <div class="field-card-top">
            <div class="field-card-title">${esc(item.title || item.id)}</div>
            <span id="${descriptionId}-status" class="field-domain-pill">${esc(statusText)} · v${esc(item.version ?? 1)}</span>
          </div>
          <div id="${descriptionId}">
            ${summaryText ? `<div class="field-card-summary">${esc(summaryText)}</div>` : ''}
            ${termsLine ? `<div class="subtle" style="font-size:12px;margin-top:4px">${esc(termsLine)}</div>` : ''}
            ${item.revocation_rule ? `<div class="subtle" style="font-size:12px;margin-top:2px">${esc(t('web.field.mandate_revocation_rule', { rule: item.revocation_rule }))}</div>` : ''}
            <div class="field-card-meta">
              ${room ? `<button type="button" class="text-button" data-action="jump-field-room" data-room="${esc(room.id)}">${esc(t('web.field.room_prefix', { name: room.name || item.room_id }))}</button>` : `<span>${esc(item.room_id ? t('web.field.room_prefix', { name: item.room_id }) : t('web.field.cross_room_mandate'))}</span>`}
              <span>${esc(t('web.field.mandate_runs_minutes', { runs: Number(ledger.total_runs) || 0, minutes: Number(ledger.total_minutes) || 0 }))}</span>
              ${freqText ? `<span>${esc(freqText)}</span>` : ''}
              <span>${esc(costText)}</span>
              ${expiryIso ? `<span>${esc(t('web.field.mandate_expires_at', { time: formatTime(expiryIso, true) }))}</span>` : `<span>${esc(t('web.field.mandate_no_expiry'))}</span>`}
            </div>
          </div>
          <div class="field-card-actions">
            ${Object.entries(mandateActions).map(([id, action]) => {
              if (!action.states.includes(item.status)) return '';
              const label = t(action.button);
              const aria = t('web.field.mandate_action_a11y', { action: label, title: item.title || item.id, version: item.version ?? 1 });
              return `<button type="button" class="${action.style}" data-action="mandate-action" data-id="${esc(item.id)}" data-version="${esc(item.version ?? 1)}" data-mandate-action="${id}" aria-label="${esc(aria)}" aria-describedby="${descriptionId}-status ${descriptionId}">${esc(label)}</button>`;
            }).join('')}
          </div>
        </article>`;
      }).join('') : `<div class="field-empty">${esc(t('web.field.mandates_empty'))}</div>`}
    </div>
  </section>`;
}

function renderFieldIdeas(ideas) {
  return ideas.length ? `<section class="field-section">
    <div class="field-section-head">
      <h3>${esc(t('web.field.ideas_heading', { count: ideas.length }))}</h3>
      <span class="subtle" style="font-size:12px">${esc(t('web.field.ideas_sub'))}</span>
    </div>
    <div class="field-list">
      ${ideas.map(item => {
        const room = item.room_id ? roomById(item.room_id) : null;
        const srcBot = item.source_bot_id ? nameOf(item.source_bot_id) : t('web.field.platform_source');
        return `<article class="field-card">
          <div class="field-card-top">
            <div class="field-card-title">${esc(item.title || t('web.field.collab_idea_fallback'))}</div>
            <span class="field-domain-pill is-reflect">${esc(srcBot)}</span>
          </div>
          <div class="field-card-summary">${esc(item.summary || '')}</div>
          <div class="field-card-meta">
            ${room ? `<button type="button" class="text-button" data-action="jump-field-room" data-room="${esc(room.id)}">${esc(t('web.field.linked_room_prefix', { name: room.name }))}</button>` : `<span>${esc(t('web.field.cross_room_idea'))}</span>`}
            ${item.updated_at ? `<span>${esc(formatTime(item.updated_at, true))}</span>` : ''}
          </div>
          <div class="field-card-actions">
            <button type="button" class="text-button" data-action="field-idea-action" data-id="${esc(item.id)}" data-idea-action="dismiss">${esc(t('web.msg_parts.ignore'))}</button>
            <button type="button" class="secondary-button small-button" data-action="field-idea-action" data-id="${esc(item.id)}" data-idea-action="snooze">${esc(t('web.field.snooze_24h'))}</button>
            <button type="button" class="primary-button small-button" data-action="field-idea-action" data-id="${esc(item.id)}" data-idea-action="adopt">${esc(t('web.hub_feed.idea_adopt'))}</button>
          </div>
        </article>`;
      }).join('')}
    </div>
  </section>` : '';
}

function renderFollowUpActions(actions) {
  if (!actions.length) return '';
  const kindLabel = k => ({
    investigate: t('web.field.action_investigate'),
    handoff_main: t('web.field.action_handoff_main'),
    autonomous_experiment: t('web.field.action_experiment'),
    reflect_escalate: t('web.field.action_reflect'),
  }[k] || k || t('web.field.tension_action'));
  const statusLabel = s => ({
    pending: t('web.exec_drawer.step_pending'),
    claimed: t('web.field.action_status_claimed'),
    running: t('web.field.action_status_running'),
    waiting_receipt: t('web.field.action_status_waiting_receipt'),
    failed_retryable: t('web.field.action_status_retryable'),
  }[s] || s || '');
  return `<section class="field-section">
    <div class="field-section-head">
      <h3>${esc(t('web.field.followups_heading', { count: actions.length }))}</h3>
      <span class="subtle" style="font-size:12px">${esc(t('web.field.followups_sub'))}</span>
    </div>
    <div class="field-list">
      ${actions.map(a => `<article class="field-card">
        <div class="field-card-top">
          <div class="field-card-badges">
            <span class="field-domain-pill is-reflect">${esc(kindLabel(a.action_kind))}</span>
            <span class="field-subject-tag">${esc(statusLabel(a.status))}</span>
            ${a.mandate_id ? `<span class="field-subject-tag">${esc(t('web.field.mandate_tag', { id: a.mandate_id }))}</span>` : ''}
          </div>
          <button type="button" class="secondary-button small-button" data-action="cancel-field-action" data-id="${esc(a.id)}">${esc(t('common.cancel'))}</button>
        </div>
        <div class="field-card-summary">${esc(a.summary || a.payload?.summary || a.payload?.objective || a.payload?.question_to_verify || a.target_id || a.id)}</div>
        <div class="field-card-meta">
          ${a.decision_id ? `<span>${esc(t('web.field.decision_tag', { id: String(a.decision_id).slice(0, 12) }))}</span>` : ''}
          ${a.retry_reason ? `<span>${esc(t('web.field.retry_reason', { reason: a.retry_reason }))}</span>` : ''}
          ${a.next_run_at ? `<span>${esc(t('web.field.next_attempt_at', { time: formatTime(a.next_run_at, true) }))}</span>` : ''}
        </div>
      </article>`).join('')}
    </div>
  </section>`;
}

function renderExperiments(experiments) {
  if (!experiments.length) return '';
  return `<section class="field-section">
    <div class="field-section-head">
      <h3>${esc(t('web.field.experiments_heading', { count: experiments.length }))}</h3>
      <span class="subtle" style="font-size:12px">${esc(t('web.field.experiments_sub'))}</span>
    </div>
    <div class="field-list">
      ${experiments.map(exp => `<article class="field-card">
        <div class="field-card-top">
          <div class="field-card-title">${esc(exp.title || exp.experiment_id)}</div>
          <span class="field-domain-pill">${esc(exp.status)}${exp.evaluation_verdict ? ` · ${esc(exp.evaluation_verdict)}` : ''}</span>
        </div>
        ${exp.objective ? `<div class="field-card-summary">${esc(exp.objective)}</div>` : ''}
        ${exp.observed_result ? `<div class="subtle" style="font-size:12px;margin-top:4px">${esc(t('web.field.exp_observed_result', { result: exp.observed_result }))}</div>` : ''}
        <div class="field-card-meta">
          <span>${esc(t('web.field.exp_engine', { id: exp.engine_id || '' }))}</span>
          <span>${esc(t('web.field.exp_mandate', { id: exp.mandate_id || '' }))}</span>
          ${exp.elapsed_minutes != null ? `<span>${esc(t('web.field.exp_elapsed_min', { minutes: exp.elapsed_minutes }))}</span>` : ''}
          ${exp.teardown_reason ? `<span>${esc(t('web.field.exp_teardown_reason', { reason: exp.teardown_reason }))}</span>` : ''}
        </div>
      </article>`).join('')}
    </div>
  </section>`;
}

function renderSubscriptions(subscriptions) {
  if (!subscriptions.length) return '';
  return `<section class="field-section">
    <div class="field-section-head">
      <h3>${esc(t('web.field.subs_heading', { count: subscriptions.length }))}</h3>
      <span class="subtle" style="font-size:12px">${esc(t('web.field.subs_sub'))}</span>
    </div>
    <div class="field-list">
      ${subscriptions.map(sub => `<article class="field-card">
        <div class="field-card-top">
          <div class="field-card-title">${esc(sub.source_id)}</div>
          <span class="field-domain-pill ${sub.enabled === false ? '' : 'is-capability'}">${esc(sub.enabled === false ? t('common.disabled') : sub.source_type)}</span>
        </div>
        ${sub.description ? `<div class="field-card-summary">${esc(sub.description)}</div>` : ''}
        <div class="field-card-meta">
          <span>${esc(t('web.field.sub_tracked_items', { count: Object.keys(sub.item_versions || {}).length }))}</span>
          <span>${esc(t('web.field.sub_interval_min', { minutes: Number(sub.interval_minutes) || 60 }))}</span>
          ${sub.last_success_at ? `<span>${esc(t('web.field.sub_last_ok', { time: formatTime(sub.last_success_at, true) }))}</span>` : `<span>${esc(t('web.field.sub_pending_baseline'))}</span>`}
          ${sub.last_error ? `<span>${esc(t('web.field.sub_error', { error: sub.last_error }))}</span>` : ''}
        </div>
      </article>`).join('')}
    </div>
  </section>`;
}

function renderRecentDecisions(decisions) {
  if (!decisions.length) return '';
  return `<section class="field-section">
    <div class="field-section-head">
      <h3>${esc(t('web.field.decisions_heading', { count: decisions.length }))}</h3>
      <span class="subtle" style="font-size:12px">${esc(t('web.field.decisions_sub'))}</span>
    </div>
    <div class="field-list">
      ${decisions.slice(0, 12).map(d => {
        const outcomes = Array.isArray(d.outcomes) ? d.outcomes : [];
        const reassessments = Array.isArray(d.reassessments) ? d.reassessments : [];
        const facts = Array.isArray(d.behavioral_facts) ? d.behavioral_facts : [];
        const chosen = Array.isArray(d.chosen_actions) && d.chosen_actions.length
          ? d.chosen_actions.map(a => a.kind || a).join(', ')
          : (d.decision_type || 'reflection');
        return `<article class="field-card">
          <div class="field-card-top">
            <div class="field-card-badges">
              <span class="field-domain-pill ${d.shadow ? 'is-reflect' : ''}">${esc(t(d.shadow ? 'web.field.decision_shadow' : 'web.field.decision_live'))} · ${esc(d.decision_type || 'reflection')}</span>
              <span class="field-subject-tag">${esc(chosen)}</span>
              ${outcomes.length ? `<span class="field-subject-tag">${esc(t('web.field.decision_outcomes_count', { count: outcomes.length }))}</span>` : ''}
              ${reassessments.length ? `<span class="field-subject-tag">${esc(t('web.field.decision_reassessments_count', { count: reassessments.length }))}</span>` : ''}
              ${facts.length ? `<span class="field-subject-tag">${esc(t('web.field.decision_facts_count', { count: facts.length }))}</span>` : ''}
            </div>
            ${d.created_at ? `<span class="subtle" style="font-size:11px">${esc(formatTime(d.created_at, true))}</span>` : ''}
          </div>
          <div class="field-card-summary">${esc(d.rationale || d.abandon_reason || d.ai_introduced_choice || '')}</div>
          ${(d.prediction?.expected_observable || d.prediction?.expected_observation) ? `<div class="subtle" style="font-size:12px;margin-top:4px">${esc(t('web.field.decision_prediction', { text: d.prediction.expected_observable || d.prediction.expected_observation }))}</div>` : ''}
        </article>`;
      }).join('')}
    </div>
  </section>`;
}

function renderPulse(pulse) {
  return pulse.length ? `<section class="field-section">
    <div class="field-section-head">
      <h3>${esc(t('web.field.pulse_heading'))}</h3>
      <span class="subtle" style="font-size:12px">${esc(t('web.field.pulse_sub'))}</span>
    </div>
    <div class="field-pulse-tags">${pulse.map(p => `<span class="field-pulse-chip" title="${esc(p.tag)}">${esc(p.summary || p.tag)}</span>`).join('')}</div>
  </section>` : '';
}

function renderFieldPanelBody() {
  const ov = state.fieldOverview;
  if (!ov && ui.fieldModalLoading) {
    return `<div class="field-empty">${esc(t('web.field.loading_diag'))}</div>`;
  }
  const tensions = Array.isArray(ov?.tensions) ? ov.tensions : [];
  const ideas = Array.isArray(ov?.ideas) ? ov.ideas : [];
  const mandates = Array.isArray(ov?.mandates) ? ov.mandates : (Array.isArray(state.mandates) ? state.mandates : []);
  const followUpActions = Array.isArray(ov?.follow_up_actions) ? ov.follow_up_actions : [];
  const experiments = Array.isArray(ov?.active_experiments) ? ov.active_experiments : [];
  const subscriptions = Array.isArray(ov?.subscriptions) ? ov.subscriptions : [];
  const recentDecisions = Array.isArray(ov?.recent_decisions) ? ov.recent_decisions : [];
  const pulse = Array.isArray(ov?.recent_pulse) ? ov.recent_pulse : [];
  const stats = ov?.wake_stats || { glances_last_hour: 0, private_mains_last_hour: 0, tripped: false };
  const cogSummary = ov?.cognition_summary || {};
  const budgetLedger = ov?.budget_ledger || null;
  const proactive = ov?.proactive_settings || state.proactiveSettings || {};
  const l4Shadow = Boolean(proactive.l4_shadow_enabled);
  return renderFieldStats(stats, cogSummary, budgetLedger, l4Shadow)
    + renderExperiments(experiments)
    + renderFollowUpActions(followUpActions)
    + renderMandates(mandates)
    + renderTensions(tensions)
    + renderFieldIdeas(ideas)
    + renderSubscriptions(subscriptions)
    + renderRecentDecisions(recentDecisions)
    + renderPulse(pulse);
}
function renderFieldPanelShell() {
  return `<div class="field-modal-header">
    <div class="field-modal-title">
      <h2><span>${esc(t('web.field.modal_title'))}</span></h2>
      <small>${esc(t('web.field.modal_sub'))}</small>
    </div>
    <div class="field-modal-head-actions">
      <button type="button" class="icon-button" data-action="refresh-field-panel" title="${esc(t('common.refresh'))}" aria-label="${esc(t('common.refresh'))}">${icon('refresh', 17)}</button>
      <button type="button" class="icon-button" data-action="close-modal" aria-label="${esc(t('common.close'))}">${icon('close', 19)}</button>
    </div>
  </div>
  <div class="field-modal-body">${renderFieldPanelBody()}</div>`;
}
onI18nChange(() => {
  const modal = $('#modal');
  if (modal?.open && modal.classList.contains('field-modal')) {
    refreshLanguageMarkup($('#modal-content'), renderFieldPanelShell());
  }
});

function refreshOpenFieldPanel() {
  const modal = $('#modal');
  if (!modal?.open || !modal.classList.contains('field-modal')) return;
  const body = $('.field-modal-body', modal);
  if (!body) return;
  const oldTop = body.scrollTop;
  body.innerHTML = renderFieldPanelBody();
  body.scrollTop = oldTop;
}
export async function loadFieldOverview({ silent = false } = {}) {
  if (!ui.protocolReady) return;
  ui.fieldModalLoading = true;
  if (!silent) refreshOpenFieldPanel();
  try {
    const overview = await api('/api/field/overview');
    state.fieldOverview = overview;
    if (overview?.proactive_settings) state.proactiveSettings = overview.proactive_settings;
    state.fieldSummary = {
      active_tensions: Array.isArray(overview?.tensions) ? overview.tensions.length : 0,
      open_ideas: Array.isArray(overview?.ideas) ? overview.ideas.length : 0,
    };
  } catch (error) {
    if (!silent) toast(error.message || t('web.field.err_load_diag'), true);
  } finally {
    ui.fieldModalLoading = false;
    refreshOpenFieldPanel();
  }
}

export function openFieldPanel() {
  const modal = $('#modal');
  ui.menu = null;
  ui.returnToSettingsTab = modal?.open && modal.classList.contains('settings-modal') ? ui.settingsTab : null;
  renderTopbar();
  modal.classList.remove('create-bot-modal', 'settings-modal');
  modal.classList.add('field-modal');
  $('#modal-content').innerHTML = renderFieldPanelShell();
  if (!modal.open) showModal(modal);
  void loadFieldOverview();
}
export async function saveProactiveSettingsPatch(patch) {
  try {
    const saved = await api('/api/proactive-settings', 'PUT', patch);
    state.proactiveSettings = saved;
    if (state.fieldOverview) state.fieldOverview.proactive_settings = saved;
    if (ui.summonDetail) ui.summonDetail.proactive_settings = saved;
    refreshOpenFieldPanel();
    refreshOpenSettingsBody();
    if (ui.detailOpen && isSummonHubRoom(ui.roomId)) render();
    toast(t('web.field.proactive_updated'));
  } catch (error) {
    toast(error.message || t('web.field.err_update_settings'), true);
    refreshOpenFieldPanel();
    refreshOpenSettingsBody();
  }
}
