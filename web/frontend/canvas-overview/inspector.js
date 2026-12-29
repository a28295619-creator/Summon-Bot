import { t as tr, translatedHtml as th } from '../app/i18n.js';
import { ctx, cv, executionSummary, memoryText } from './state.js';

function renderInspector() {
  if (!cv.inspector) return '';
  const { esc, icon, avatar, labels } = ctx;
  const ins = cv.inspector;

  let title = '', subtitle = '', body = '', footer = '';

  if (ins.kind === 'execution') {
    ({ title, subtitle, body, footer } = renderExecutionInspector(ins));
  } else if (ins.kind === 'memory') {
    const mem = ins.memory;
    title = tr('web.overview.saved_memory');
    subtitle = [ins.room?.name, ins.bot?.name].filter(Boolean).join(' · ');
    const scope = ctx.formatMemoryScope(mem.applies_to);
    body = `<div class="cv-ins-summary-card">
        <div class="cv-ins-badges"><span class="cv-chip">${esc(scope)}</span></div>
        <p class="cv-ins-mem-full">${esc(memoryText(mem))}</p>
      </div>
      ${mem.sources?.length ? `<div class="cv-ins-sources"><small class="subtle">${th('web.overview.sources')}</small><div class="reference-list">${mem.sources.map(r => ctx.renderReference(r)).join('')}</div></div>` : ''}`;
    footer = ins.bot ? `<div class="cv-ins-footer"><button type="button" class="secondary-button small-button" data-action="edit-bot" data-id="${esc(ins.bot.id)}">${th('web.avatars.edit_bot_title')}</button></div>` : '';
  } else if (ins.kind === 'file') {
    const base = ins.file;
    const item = cv.inspectorData || base;
    title = item.name || item.path || tr('room.tab.library');
    const latestRev = item.latest_revision ?? item.revision ?? 1;
    const isHistorical = latestRev && item.revision && item.revision !== latestRev;
    subtitle = tr('web.overview.revision_v', { value: item.revision ?? 1, detail: isHistorical ? tr('web.overview.older_latest_v', { value: latestRev }) : ' ' + th('web.overview.current_release') + '' });
    const revHistory = Array.isArray(item.revisions) && item.revisions.length > 1
      ? `<div class="cv-ins-revs">${item.revisions.map(rev => `<button type="button" class="${rev.revision === item.revision ? 'primary-button' : 'secondary-button'} small-button" data-cv-file-rev="${esc(rev.revision)}" data-cv-file-id="${esc(item.id)}">v${esc(rev.revision)}</button>`).join('')}</div>`
      : '';
    const rawDownload = item.id ? `/api/files/${encodeURIComponent(item.id)}/download` : '';
    const rawLink = typeof item.url === 'string' && (item.url === rawDownload || item.url.startsWith(rawDownload + '?revision=')) ? item.url : rawDownload;
    const link = rawLink ? (window.SummonHub?.apiPath?.(rawLink) || rawLink) : '';
    body = `${revHistory}
        ${cv.inspectorLoading ? '<p class="subtle" style="font-size:var(--text-caption)">' + th('web.overview.loading_resource') + '</p>' : ''}
        ${typeof item.content === 'string' ? `<pre class="cv-ins-doc">${esc(item.content)}</pre>` : item.content_status === 'unavailable' ? '<p class="subtle">' + th('web.overview.file_content_unavailable') + '</p>' : ''}
        ${item.sources?.length ? `<div class="cv-ins-sources"><small class="subtle">${th('web.overview.revision_source')}</small><div class="reference-list">${item.sources.map(r => ctx.renderReference(r)).join('')}</div></div>` : ''}`;
    footer = `<div class="cv-ins-footer">
        ${link ? `<a class="secondary-button small-button" href="${esc(link)}" download>${th('web.overview.download')}</a>` : ''}
        ${cv.inspectorData && !isHistorical && item.path && typeof item.content === 'string' ? `<button type="button" class="primary-button small-button" data-cv-edit-file>${th('account.edit_profile')}</button>` : ''}
      </div>`;
  } else if (ins.kind === 'bot') {
    const bot = ctx.botById(ins.botId) || (ctx.state.archivedBots || []).find(b => b.id === ins.botId);
    if (!bot) return '';
    title = bot.name;
    body = `<div class="cv-ins-bot-hero">${avatar(bot.id, 64, '')}<strong>${esc(bot.name)}</strong></div>
        ${bot.public_duty ? `<p class="cv-ins-headline">${esc(bot.public_duty)}</p>` : ''}
        ${bot.archived_at ? '' : ctx.renderBotRooms(bot)}`;
    if (!bot.archived_at) footer = `<div class="cv-ins-footer">${ctx.renderBotControls(bot)}</div>`;
  }

  return `<aside class="cv-inspector" role="complementary" aria-label="${th('web.overview.details_panel')}">
      <header class="cv-inspector-head">
        <div class="cv-inspector-title"><strong>${esc(title)}</strong>${subtitle ? `<small>${esc(subtitle)}</small>` : ''}</div>
        <button type="button" class="icon-button" data-cv-close-inspector aria-label="${th('web.room_details.close_details')}">${icon('close', 18)}</button>
      </header>
      <div class="cv-inspector-body">${body}</div>
      ${footer}
    </aside>`;
}

function renderExecutionInspector(ins) {
  const { esc, labels } = ctx;
  const base = ins.exec;
  const detail = cv.inspectorData || base;
  const ref = detail.execution_ref || base.execution_ref;
  const isLive = ctx.LIVE_EXEC_STATUSES.has(detail.status);
  const needsInput = ['needs_input', 'awaiting_input'].includes(detail.status);
  const error = ctx.executionError(detail);
  const summary = executionSummary(detail);
  const title = ctx.executionLabel(detail);
  const subtitle = [ins.room?.name, ins.bot?.name || (detail.bot_id ? ctx.nameOf(detail.bot_id) : '')].filter(Boolean).join(' · ');

  const rawOutput = [];
  if (detail.output != null && detail.output !== detail.output_page?.text) {
    rawOutput.push(typeof detail.output === 'string' ? detail.output : JSON.stringify(detail.output, null, 2));
  }
  for (const entry of (detail.messages || [])) {
    const msg = entry.message || entry;
    const content = msg.content ?? msg.text ?? msg.output ?? msg;
    const display = Array.isArray(content) ? content.map(p => p.text ?? JSON.stringify(p)).join('\n')
      : typeof content === 'string' ? content : JSON.stringify(content, null, 2);
    rawOutput.push(`[${msg.role || entry.type || tr('web.overview.output')}]\n${display}`);
  }
  for (const page of (detail.output_pages || (detail.output_page ? [detail.output_page] : []))) {
    if (page?.text) rawOutput.push(page.text);
  }

  const body = `<div class="cv-ins-summary-card">
        <div class="cv-ins-badges">
          <span class="cv-status-badge is-${needsInput ? 'warn' : isLive ? 'live' : detail.status === 'failed' ? 'error' : 'done'}">${esc(labels[detail.status] || detail.status || tr('common.unknown'))}</span>
          ${detail.model?.id ? `<span class="cv-chip">${esc(detail.model.id)}${detail.model.thinking_level ? ' · ' + esc(detail.model.thinking_level) : ''}</span>` : ''}
        </div>
        <p class="cv-ins-headline">${esc(summary)}</p>
        ${error ? `<p class="cv-ins-error">${esc(error)}</p>` : ''}
      </div>
      <dl class="cv-ins-facts">
        ${detail.updated_at || detail.created_at ? `<dt>${th('web.overview.last_updated')}</dt><dd>${esc(ctx.formatTime(detail.updated_at || detail.created_at, true))}</dd>` : ''}
        ${detail.origin_message_id ? `<dt>${th('web.overview.source_message')}</dt><dd>${ctx.renderReference({ kind: 'event', id: detail.origin_message_id })}</dd>` : ''}
        ${detail.latest_call_id ? `<dt>${th('web.overview.recent_calls')}</dt><dd>${ctx.renderReference({ kind: 'call', id: detail.latest_call_id })}</dd>` : ''}
      </dl>
      ${cv.inspectorLoading ? '<p class="subtle" style="font-size:var(--text-caption)">' + th('web.overview.loading_run_details') + '</p>' : ''}
      ${rawOutput.length ? `<details class="cv-ins-debug"><summary>${th('web.overview.view_raw_logs_for_troubleshooting')}</summary><pre class="execution-output">${esc(rawOutput.join('\n\n'))}</pre></details>` : ''}`;

  const footer = `<div class="cv-ins-footer">
        ${ins.room ? `<button type="button" class="secondary-button small-button" data-cv-enter-room="${esc(ins.room.id)}">${th('web.overview.open_group')}</button>` : ''}
        ${detail.can_stop ? `<button type="button" class="secondary-button small-button" data-cv-stop-exec="${esc(ref.id)}" data-cv-stop-kind="${esc(ref.kind)}">${th('web.overview.interrupt_run')}</button>` : ''}
        ${detail.status === 'suspended' ? `<button type="button" class="primary-button small-button" data-action="retry-suspended" data-conversation="${esc(ref.id)}">${th('web.overview.retry_run')}</button>` : ''}
      </div>`;
  return { title, subtitle, body, footer };
}

export { renderInspector };
