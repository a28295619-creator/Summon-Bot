import { t as tr, translatedHtml as th } from '../app/i18n.js';
import { renderApiPanel, renderChatPillarTiles, renderSubscriptionPanel } from './connections.js';
import { renderWorkEnginesSection } from './engines.js';
import { usageBody } from './quota.js';
import {
  modelsForConnection, reconcileEditor, resolveSemanticThinkingPreview, syncRoutingDraft,
  thinkingForRole,
} from './routing.js';
import {
  effortOptions, kinds, roleMeta, thinkingLabel, tierMeta, view, workStyleMeta,
} from './state.js';

function render({ esc, icon, embedded = false }) {
  if (!view.data) return `<div class="${embedded ? 'models-embedded' : 'page models-page'}">${embedded ? '' : '<h1>' + th('web.model.models_and_engines') + '</h1>'}<p class="subtle">${esc(view.error || tr('web.model.loading'))}</p><button class="secondary-button small-button" data-action="models-reload">${th('web.updates.retry')}</button></div>`;
  const data = view.data, active = data.connections.find(item => item.id === data.activeId), summary = view.summary || data;
  if (!view.routingDraft) syncRoutingDraft(data);
  if (!view.chatTab) reconcileEditor(data);
  const configuredConns = (data.connections || []).filter(c => c.configured === true);
  const enabledEngines = data.enabledEngines || [];

  // 1. Overview cards: Real deduplicated quota/balance fuel tanks
  const tanks = Array.isArray(summary?.tanks) ? summary.tanks : [];
  const overviewCards = tanks.length
    ? tanks.map(tank => {
        const usesText = (tank.uses || []).map(u => u.label).join(' · ') || tr('web.model.connected');
        return `<section class="models-engine-card">
            <div class="models-engine-title"><span class="model-source-dot ${tank.engineIds?.length && !tank.connectionIds?.length ? 'executor' : ''}"></span><h2>${esc(tank.shortLabel)}</h2><span>${esc(usesText)}</span></div>
            <strong>${esc(tank.name || tank.shortLabel)}</strong>
            ${tank.identity ? `<small class="model-usage-note">${esc(tank.identity)}</small>` : ''}
            ${usageBody(tank.usage, esc)}
          </section>`;
      }).join('')
    : `<section class="models-engine-card"><div class="models-engine-title"><span class="model-source-dot"></span><h2>${th('web.model.chat_model')}</h2><span>${esc(kinds[active?.kind] || '')}</span></div><strong>${esc(active?.name || tr('web.model.disconnected'))}</strong>${active?.configured === false ? '<small class="model-usage-note">' + th('web.model.pending_connection') + '</small>' : '<small class="model-usage-note">' + th('web.model.connected_no_separate_quota_api_for') + '</small>'}</section>`;

  const { workStylePicker, chatRoleRows, advancedThinkingHtml } = renderRoleChoices(configuredConns, data, esc);

  const engineBlocks = renderEngineRoutes(enabledEngines, esc, icon);

  const routingSection = `<section class="models-purpose-card">
      <div class="models-section-heading">
        <h2>${th('web.model.model_assignments')}</h2>
        <button type="button" class="primary-button small-button" data-action="models-auto-recommend" ${view.busy || view.autoRecommending || (!configuredConns.length && !enabledEngines.length) ? 'disabled' : ''}>${view.autoRecommending ? tr('web.model.ai_analyzing') : tr('web.model.autofill_with_ai')}</button>
      </div>
      <form id="model-routing-form">
        <div class="models-subhead-row"><h3 class="models-subhead">${th('web.model.work_style')}</h3><small>${th('web.model.set_reasoning_for_chat_and_pi')}</small></div>
        ${workStylePicker}
        <div class="models-subhead-row"><h3 class="models-subhead">${th('web.model.chat_roles')}</h3><small>${th('web.model.for_group_chats_quick_reads_and')}</small></div>
        <div class="models-role-list">${chatRoleRows}</div>
        ${advancedThinkingHtml}
        <div class="models-subhead-row"><h3 class="models-subhead">${th('web.model.work_engine_tiers')}</h3><small>${th('web.model.background_coding_file_edits_and_troubleshooting')}</small></div>
        <div class="models-engine-role-list">${engineBlocks}</div>
        <div class="models-form-actions"><button class="secondary-button" type="submit" ${view.busy || view.autoRecommending ? 'disabled' : ''}>${view.busy ? tr('web.model.saving') : tr('web.model.save_assignments')}</button></div>
      </form>
    </section>`;

  const chatSourcesSection = renderChatSources(data, esc, icon);

  // 4. Work Engines section
  const workEnginesSection = renderWorkEnginesSection(data, esc, icon);

  const visionWarn = data.chatVisionWarning?.message || summary?.chatVisionWarning?.message || '';
  return `<div class="${embedded ? 'models-embedded' : 'page models-page'}">${embedded ? `<div class="settings-inline-toolbar"><div class="models-legend"><span><i class="model-source-dot"></i>${th('web.model.chat_and_subscriptions')}</span><span><i class="model-source-dot executor"></i>${th('web.model.local_tools')}</span></div><button type="button" class="secondary-button small-button" data-action="models-refresh-usage" ${view.busy || view.refreshingUsage ? 'disabled' : ''}>${icon('refresh', 14)}${view.refreshingUsage ? tr('web.model.refreshing') : tr('web.model.refresh_quotas')}</button></div>` : `${globalThis.SummonPageNav?.('models') || ''}<header class="models-header"><h1>${th('web.model.models_and_local_tools')}</h1><button class="secondary-button" data-action="models-refresh-usage" ${view.busy || view.refreshingUsage ? 'disabled' : ''}>${icon('refresh', 15)}${view.refreshingUsage ? tr('web.model.refreshing') : tr('web.model.refresh_quotas')}</button></header>`}
      ${view.error ? `<p class="models-inline-error" role="alert">${esc(view.error)}</p>` : ''}
      ${visionWarn ? `<p class="models-vision-warning" role="alert">${esc(visionWarn)}</p>` : ''}
      <div class="models-engine-overview">${overviewCards}</div>
      ${routingSection}
      ${chatSourcesSection}
      ${workEnginesSection}
    </div>`;
}

function renderRoleChoices(configuredConns, data, esc) {
  // 2. Model Routing (Work Style + Chat roles + Advanced thinking override + Enabled Work Engines tiers)
  const activeWorkStyle = view.routingDraft.workStyle || 'balanced';
  const activeWorkStyleMeta = workStyleMeta.find(item => item.key === activeWorkStyle) || workStyleMeta[0];
  const deepStatusLabel = data?.effectiveDeepTrack?.label || '';
  const workStylePicker = configuredConns.length ? `<div class="models-workstyle-bar">
      <div class="models-workstyle-pills" role="radiogroup" aria-label="${th('web.model.work_style')}">${workStyleMeta.map(item => `<button type="button" class="models-workstyle-pill ${activeWorkStyle === item.key ? 'is-active' : ''}" data-action="models-work-style" data-style="${item.key}" aria-pressed="${activeWorkStyle === item.key ? 'true' : 'false'}"><span>${esc(item.title)}</span>${item.badge ? `<em>${esc(item.badge)}</em>` : ''}</button>`).join('')}</div>
      <small class="models-workstyle-desc">${esc(activeWorkStyleMeta.desc)}</small>
      ${deepStatusLabel ? `<small class="models-workstyle-desc" title="${th('web.model.planning_uses_separate_reasoning_to_preserve')}"><strong>${th('web.model.plan_reasoning')}</strong>${esc(deepStatusLabel)}</small>` : ''}
    </div>` : '';

  const chatRoleRows = configuredConns.length ? roleMeta.map(({ key, title, optionalFollowFast, managedThinking }) => {
    const draft = view.routingDraft.roles[key] || { connection_id: '', model: '', thinking_level: '' };
    const followingFast = Boolean(optionalFollowFast && !draft.connection_id);
    const connModels = followingFast ? [] : modelsForConnection(data, draft.connection_id);
    const modelOptions = connModels.some(m => m.id === draft.model) || !draft.model
      ? connModels
      : [{ id: draft.model, name: draft.model }, ...connModels];
    const effectiveThinking = followingFast
      ? resolveSemanticThinkingPreview(data, view.routingDraft.roles.fast_read?.connection_id, view.routingDraft.roles.fast_read?.model, 'fast_read', activeWorkStyle)
      : resolveSemanticThinkingPreview(data, draft.connection_id, draft.model, key, activeWorkStyle);
    const thinkingChip = managedThinking
      ? `<span class="models-thinking-chip is-managed" title="${th('web.model.internal_routing_and_monitoring_use_the')}">${esc(followingFast ? tr('web.model.system_managed') : (effectiveThinking ? tr('web.model.managed', { value: thinkingLabel(effectiveThinking) }) : tr('web.model.system_managed')))}</span>`
      : draft.thinking_level
        ? `<span class="models-thinking-chip is-override" title="${th('web.model.overridden_in_advanced_reasoning_settings')}">${esc(tr('web.model.manual', { value: thinkingLabel(draft.thinking_level) }))}</span>`
        : `<span class="models-thinking-chip" title="${th('web.model.automatically_match_a_supported_level_to')}">${esc(effectiveThinking ? tr('web.model.auto', { value: thinkingLabel(effectiveThinking) }) : tr('web.model.auto_select'))}</span>`;
    return `<div class="models-role-row">
        <span class="models-role-label">${esc(title)}</span>
        <div class="models-role-controls">
          <select data-role-key="${key}" data-role-field="connection_id" aria-label="${esc(title)}${th('web.model.connection')}">${optionalFollowFast ? `<option value="" ${followingFast ? 'selected' : ''}>${th('web.model.follow_quick_read_default')}</option>` : ''}${configuredConns.map(c => `<option value="${esc(c.id)}" ${draft.connection_id === c.id ? 'selected' : ''}>${esc(c.vision?.status === 'unsupported' && (key === 'conversation' || key === 'pi_session') ? tr('web.model.no_images', { value: c.name }) : c.name)}</option>`).join('')}</select>
          <select data-role-key="${key}" data-role-field="model" aria-label="${esc(title)}${th('web.model.model')}" ${followingFast ? 'disabled' : ''}>${followingFast ? '<option value="">' + th('web.model.use_quick_read_model') + '</option>' : modelOptions.map(m => { const baseLabel = m.name && m.name !== m.id ? `${m.name} (${m.id})` : m.id; const tag = m.vision === 'unsupported' && (key === 'conversation' || key === 'pi_session') ? ' ' + th('web.model.no_images_detail') + '' : ''; return `<option value="${esc(m.id)}" ${draft.model === m.id ? 'selected' : ''}>${esc(baseLabel + tag)}</option>`; }).join('')}</select>
          ${thinkingChip}
        </div>
      </div>`;
  }).join('') : '<p class="models-empty-note">' + th('web.model.connect_a_subscription_or_api_under') + '</p>';

  const overrideRoles = roleMeta.filter(item => !item.managedThinking);
  const deepDraft = view.routingDraft.deepDiscuss || { mode: 'auto', connection_id: '', model: '', thinking_level: '', engine_id: '', effort: '' };
  const hasManualDeepOverride = deepDraft.mode !== 'auto';
  const hasManualThinkingOverride = overrideRoles.some(({ key }) => Boolean(view.routingDraft.roles[key]?.thinking_level));
  const enabledEngines = data.enabledEngines || [];
  const deepChatModels = deepDraft.mode === 'chat' ? modelsForConnection(data, deepDraft.connection_id) : [];
  const deepChatOpts = deepChatModels.some(m => m.id === deepDraft.model) || !deepDraft.model
    ? deepChatModels
    : [{ id: deepDraft.model, name: deepDraft.model }, ...deepChatModels];
  const deepChatThinkingOpts = deepDraft.mode === 'chat'
    ? thinkingForRole(data, deepDraft.connection_id, deepDraft.model, deepDraft.thinking_level)
    : [];
  const deepSelectedEng = deepDraft.mode === 'engine' ? enabledEngines.find(e => e.id === deepDraft.engine_id) : null;
  const deepEngModels = deepSelectedEng?.models || [];
  const deepEngOpts = deepEngModels.some(m => m.id === deepDraft.model) || !deepDraft.model
    ? deepEngModels
    : [{ id: deepDraft.model, name: deepDraft.model }, ...deepEngModels];
  const deepOverrideHtml = `<div class="models-advanced-row">
      <span class="models-role-label">${th('web.model.deep_planning')}</span>
      <select data-deep-field="mode" aria-label="${th('web.model.planning_mode')}">
        <option value="auto" ${deepDraft.mode === 'auto' ? 'selected' : ''}>${th('web.model.automatic_based_on_resources_and_quota')}</option>
        <option value="chat" ${deepDraft.mode === 'chat' ? 'selected' : ''}>${th('web.model.choose_chat_model')}</option>
        ${enabledEngines.length ? `<option value="engine" ${deepDraft.mode === 'engine' ? 'selected' : ''}>${th('web.model.choose_engine_read_only_warm_session')}</option>` : ''}
        <option value="off" ${deepDraft.mode === 'off' ? 'selected' : ''}>${th('web.model.off_always_use_regular_chat')}</option>
      </select>
    </div>${deepDraft.mode === 'chat' ? `<div class="models-advanced-row">
      <span class="models-role-label">${th('web.model.planning_chat')}</span>
      <div class="models-role-controls">
        <select data-deep-field="connection_id" aria-label="${th('web.model.planning_chat_connection')}">${configuredConns.map(c => `<option value="${esc(c.id)}" ${deepDraft.connection_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
        <select data-deep-field="model" aria-label="${th('web.model.planning_chat_model')}">${deepChatOpts.map(m => `<option value="${esc(m.id)}" ${deepDraft.model === m.id ? 'selected' : ''}>${esc(m.name && m.name !== m.id ? `${m.name} (${m.id})` : m.id)}</option>`).join('')}</select>
        <select data-deep-field="thinking_level" aria-label="${th('web.model.planning_chat_reasoning_effort')}"><option value="" ${!deepDraft.thinking_level ? 'selected' : ''}>${th('web.model.highest_available_including_max')}</option>${deepChatThinkingOpts.map(lv => `<option value="${esc(lv)}" ${deepDraft.thinking_level === lv ? 'selected' : ''}>${esc(thinkingLabel(lv))}</option>`).join('')}</select>
      </div>
    </div>` : ''}${deepDraft.mode === 'engine' && enabledEngines.length ? `<div class="models-advanced-row">
      <span class="models-role-label">${th('web.model.planning_engine')}</span>
      <div class="models-role-controls">
        <select data-deep-field="engine_id" aria-label="${th('web.model.planning_work_engine')}">${enabledEngines.map(e => `<option value="${esc(e.id)}" ${deepDraft.engine_id === e.id ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select>
        <select data-deep-field="model" aria-label="${th('web.model.planning_engine_model')}"><option value="" ${!deepDraft.model ? 'selected' : ''}>${th('web.model.use_the_engines_deep_model')}</option>${deepEngOpts.map(m => `<option value="${esc(m.id)}" ${deepDraft.model === m.id ? 'selected' : ''}>${esc(m.name && m.name !== m.id ? m.name : m.id)}</option>`).join('')}</select>
        <select data-deep-field="effort" aria-label="${th('web.model.planning_engine_reasoning_effort')}">${effortOptions.map(lv => `<option value="${esc(lv)}" ${deepDraft.effort === lv ? 'selected' : ''}>${lv || tr('web.model.use_deep_tier')}</option>`).join('')}</select>
      </div>
    </div>` : ''}`;

  const advancedThinkingHtml = configuredConns.length ? `<details class="models-advanced-thinking" ${hasManualThinkingOverride || hasManualDeepOverride ? 'open' : ''}>
      <summary>${th('web.model.advanced_reasoning_and_planning_overrides_optional')}${hasManualThinkingOverride || hasManualDeepOverride ? ' ' + th('web.model.overrides_active') + '' : ''}</summary>
      <div class="models-advanced-thinking-body">
        ${overrideRoles.map(({ key, title }) => {
        const draft = view.routingDraft.roles[key] || { connection_id: '', model: '', thinking_level: '' };
        const thinkingOpts = thinkingForRole(data, draft.connection_id, draft.model, draft.thinking_level);
        const autoLevel = resolveSemanticThinkingPreview(data, draft.connection_id, draft.model, key, activeWorkStyle);
        return `<div class="models-advanced-row">
            <span class="models-role-label">${esc(title)}</span>
            <select data-role-key="${key}" data-role-field="thinking_level" aria-label="${esc(title)}${th('web.model.override_reasoning_effort')}"><option value="" ${!draft.thinking_level ? 'selected' : ''}>${esc(autoLevel ? tr('web.model.follow_work_style', { value: thinkingLabel(autoLevel) }) : tr('web.model.follow_work_style_recommended'))}</option>${thinkingOpts.map(lv => `<option value="${esc(lv)}" ${draft.thinking_level === lv ? 'selected' : ''}>${esc(thinkingLabel(lv))}</option>`).join('')}</select>
          </div>`;
      }).join('')}
        ${deepOverrideHtml}
        <small class="models-empty-note">${th('web.model.quick_reads_and_monitoring_use_minimal')}</small>
      </div>
    </details>` : '';
  return { workStylePicker, chatRoleRows, advancedThinkingHtml };
}

function renderEngineRoutes(enabledEngines, esc, icon) {
  const engineBlocks = enabledEngines.length ? enabledEngines.map(eng => {
    const engDraft = view.routingDraft.engines[eng.id] || {};
    const isRefreshing = view.refreshingEngineId === eng.id;
    const baseModels = eng.models || [];
    return `<div class="models-engine-role-block">
        <div class="models-engine-role-head">
          <span class="models-provider-monogram executor">${globalThis.SummonModelIcons.svg({ role: 'executor', id: eng.id, kind: eng.id }, 18)}</span>
          <strong>${esc(eng.name)}</strong>
          <button type="button" class="text-button" data-action="models-refresh-engine-models" data-id="${esc(eng.id)}" ${isRefreshing || view.busy ? 'disabled' : ''}>${icon('refresh', 13)} ${isRefreshing ? tr('web.model.refreshing') : tr('web.model.refresh_list')}</button>
        </div>
        ${tierMeta.map(({ key, title, required }) => {
        const td = engDraft[key] || { model: '', effort: '' };
        const opts = baseModels.some(m => m.id === td.model) || !td.model
          ? baseModels
          : [{ id: td.model, name: td.model }, ...baseModels];
        const matchedModel = opts.find(m => m.id === td.model);
        const hasExplicitEfforts = Array.isArray(matchedModel?.efforts);
        const availEfforts = !td.model
          ? ['']
          : hasExplicitEfforts
            ? (matchedModel.efforts.length ? [...new Set([...matchedModel.efforts, td.effort].filter(Boolean))] : [''])
            : effortOptions;
        const effortDisabled = !td.model || (hasExplicitEfforts && !matchedModel.efforts.length);
        return `<div class="models-tier-row">
            <span class="models-role-label">${esc(title)}</span>
            <div class="models-tier-controls">
              <select data-eng-id="${esc(eng.id)}" data-eng-tier="${key}" data-eng-field="model" aria-label="${esc(eng.name)}${esc(title)}${th('web.model.model')}">${required ? '' : `<option value="" ${!td.model ? 'selected' : ''}>${th('web.model.disabled_detail')}</option>`}${opts.map(m => `<option value="${esc(m.id)}" ${td.model === m.id ? 'selected' : ''}>${esc(m.name && m.name !== m.id ? m.name : m.id)}</option>`).join('')}</select>
              <select data-eng-id="${esc(eng.id)}" data-eng-tier="${key}" data-eng-field="effort" aria-label="${esc(title)}${th('web.model.reasoning_effort')}" ${effortDisabled ? 'disabled' : ''}>${availEfforts.map(lv => `<option value="${esc(lv)}" ${td.effort === lv ? 'selected' : ''}>${lv || tr('web.model.default')}</option>`).join('')}</select>
            </div>
          </div>`;
      }).join('')}
      </div>`;
  }).join('') : '<p class="models-empty-note">' + th('web.model.enable_a_work_engine_under_local') + '</p>';
  return engineBlocks;
}

function renderChatSources(data, esc, icon) {
  // 3. Chat Model Sources: Clean 3-column pillars (Codex / Grok / API) + single focused compact panel
  const chatPanelHtml = view.chatTab === 'api'
    ? renderApiPanel(data, esc, icon)
    : renderSubscriptionPanel(data, view.chatTab, esc, icon);

  const chatSourcesSection = `<section class="models-section-card is-chat">
      <div class="models-section-head">
        <div class="models-section-head-main">
          <div class="models-section-title-row">
            <span class="model-source-dot"></span>
            <h2>${th('web.model.chat_model_source')}</h2>
            <span class="models-scope-pill">${th('web.model.chat_quick_read_pi_only')}</span>
          </div>
          <p class="models-section-desc">${th('web.model.connect_codex_grok_or_a_generic')}</p>
        </div>
      </div>
      ${renderChatPillarTiles(data, esc)}
      ${chatPanelHtml}
    </section>`;
  return chatSourcesSection;
}

export { render };
