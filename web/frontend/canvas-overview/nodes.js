import { t as tr, translatedHtml as th } from '../app/i18n.js';
import { cleanSummary, ctx, executionSummary, memoryText, relativeTime } from './state.js';

function renderNodeInner(node) {
  const { esc, icon, avatar, groupAvatar } = ctx;
  const hasKids = node.children.length > 0;
  const toggleDot = hasKids
    ? `<span class="cv-expand-pill ${node.expanded ? 'is-open' : ''}" aria-hidden="true">${node.expanded ? '‹' : `${node.children.length} ›`}</span>`
    : '';

  if (node.kind === 'room') {
    const { room, memberCount, execCount, liveCount, fileCount } = node.data;
    const archived = Boolean(room.archived_at);
    const stats = [
      tr('web.overview.members', { value: memberCount }),
      liveCount ? `<em class="cv-stat-live">${liveCount} ${th('web.exec_drawer.step_in_progress')}</em>` : execCount ? tr('web.overview.runs', { value: execCount }) : '',
      fileCount ? tr('web.overview.resources', { value: fileCount }) : '',
    ].filter(Boolean).join(' · ');
    const attachedLabel = (room.attached_workspaces || []).map(w => w?.name).filter(Boolean).join(' · ');
    return `<div class="cv-node-body cv-room-node">
        <div class="cv-node-avatar">${groupAvatar(room, 44, '')}</div>
        <div class="cv-node-copy">
          <div class="cv-node-title-row">
            <strong>${esc(room.name)}</strong>
            ${archived ? '<span class="cv-chip">' + th('web.overview.archived') + '</span>' : ''}
            ${liveCount ? '<i class="cv-live-dot" title="' + th('web.overview.tasks_in_progress') + '"></i>' : ''}
          </div>
          ${attachedLabel ? `<div class="cv-node-sub">${icon('folder', 12)}<span>${esc(attachedLabel)}</span></div>` : ''}
          <div class="cv-node-meta">${stats}</div>
        </div>
        <button type="button" class="cv-quick-btn" data-cv-enter-room="${esc(room.id)}" title="${th('web.overview.open_group')}" aria-label="${th('web.overview.open')} ${esc(room.name)}">${icon('arrow', 14)}</button>
      </div>${toggleDot}`;
  }

  if (node.kind === 'archive-bucket') {
    const parts = [];
    if (node.data.archivedRooms) parts.push(tr('web.overview.archived_groups', { value: node.data.archivedRooms }));
    if (node.data.otherBots) parts.push(tr('web.overview.other_bots', { value: node.data.otherBots }));
    if (node.data.deletedFiles) parts.push(tr('web.overview.archived_resources', { value: node.data.deletedFiles }));
    return `<div class="cv-node-body cv-bucket-node">
        <span class="cv-bucket-icon">${icon('archive', 18)}</span>
        <div class="cv-node-copy">
          <strong>${th('web.overview.archived_and_ungrouped')}</strong>
          <div class="cv-node-meta">${esc(parts.join(' · '))}</div>
        </div>
      </div>${toggleDot}`;
  }

  if (node.kind === 'bot') {
    const { bot, room, badge, execCount, liveCount, needsInput, memCount, fileCount } = node.data;
    const duty = cleanSummary(bot.public_duty || (bot.instructions || '').split('\n')[0], tr('web.overview.team_member'));
    const bits = [];
    if (execCount) bits.push(liveCount ? `<em class="cv-stat-live">${liveCount} ${th('web.overview.running')}</em>` : tr('web.overview.run_count', { value: execCount }));
    if (memCount) bits.push(tr('web.overview.memories', { value: memCount }));
    if (fileCount) bits.push(tr('web.overview.resource_count', { value: fileCount }));
    return `<div class="cv-node-body cv-bot-node">
        <div class="cv-node-avatar">${avatar(bot.id, 42, '')}</div>
        <div class="cv-node-copy">
          <div class="cv-node-title-row">
            <strong>${esc(bot.name)}</strong>
            ${badge ? `<span class="cv-chip">${esc(badge)}</span>` : ''}
            ${bot.archived_at ? '<span class="cv-chip">' + th('web.overview.archive') + '</span>' : !bot.enabled ? '<span class="cv-chip is-warn">' + th('work.paused') + '</span>' : ''}
            ${needsInput ? '<i class="cv-live-dot is-warn" title="' + th('web.overview.awaiting_approval_or_input') + '"></i>' : liveCount ? '<i class="cv-live-dot" title="' + th('web.overview.executing') + '"></i>' : ''}
          </div>
          <div class="cv-node-duty">${esc(duty)}</div>
          <div class="cv-node-meta">${bits.length ? bits.join(' · ') : tr('web.overview.no_runs_or_records_yet')}</div>
        </div>
        <button type="button" class="cv-quick-btn" data-cv-inspect-bot="${esc(bot.id)}" data-cv-room-id="${esc(room?.id || '')}" title="${th('web.overview.view_and_edit_bot')}" aria-label="${th('common.view')} ${esc(bot.name)}">${icon('info', 14)}</button>
      </div>${toggleDot}`;
  }

  return renderDetailNode(node, toggleDot);
}

function renderDetailNode(node, toggleDot) {
  const { esc, icon, labels } = ctx;
  if (node.kind === 'category') {
    const { title, count, liveCount, needsInput } = node.data;
    return `<div class="cv-node-body cv-cat-node">
        <span class="cv-cat-icon">${icon(node.data.icon, 16)}</span>
        <strong class="cv-cat-title">${esc(title)}</strong>
        ${needsInput ? '<i class="cv-live-dot is-warn"></i>' : liveCount ? '<i class="cv-live-dot"></i>' : ''}
        <span class="cv-cat-count">${count}</span>
      </div>${toggleDot}`;
  }

  if (node.kind === 'execution') {
    const { exec } = node.data;
    const isLive = ctx.LIVE_EXEC_STATUSES.has(exec.status);
    const needsInput = ['needs_input', 'awaiting_input'].includes(exec.status);
    const isFailed = exec.status === 'failed';
    const tone = needsInput ? 'warn' : isLive ? 'live' : isFailed ? 'error' : 'done';
    const statusText = needsInput ? tr('web.status.needs_input') : isLive ? tr('web.exec_drawer.step_in_progress') : (labels[exec.status] || exec.status || tr('web.overview.ended'));
    const summary = executionSummary(exec);
    const timeLabel = relativeTime(exec.updated_at || exec.created_at);
    return `<div class="cv-node-body cv-exec-node">
        <div class="cv-exec-top">
          <span class="cv-status-badge is-${tone}">${esc(statusText)}</span>
          <span class="cv-engine-tag">${esc(ctx.executionLabel(exec))}</span>
          ${timeLabel ? `<time class="cv-node-time">${esc(timeLabel)}</time>` : ''}
        </div>
        <p class="cv-exec-summary">${esc(summary)}</p>
      </div>`;
  }

  if (node.kind === 'memory') {
    const { memory } = node.data;
    const text = cleanSummary(memoryText(memory), tr('web.overview.long_term_memory'));
    const scope = ctx.formatMemoryScope(memory.applies_to);
    return `<div class="cv-node-body cv-mem-node">
        <div class="cv-exec-top">
          <span class="cv-chip">${esc(scope)}</span>
        </div>
        <p class="cv-mem-summary">${esc(text)}</p>
      </div>`;
  }

  if (node.kind === 'file') {
    const { file } = node.data;
    return `<div class="cv-node-body cv-file-node">
        <span class="cv-cat-icon">${icon('knowledge', 16)}</span>
        <div class="cv-node-copy">
          <strong>${esc(file.name || file.path || tr('web.overview.untitled_resource'))}</strong>
          <div class="cv-node-meta">${th('web.overview.revision_v_detail')}${esc(file.revision ?? 1)}</div>
        </div>
      </div>`;
  }

  if (node.kind === 'more') {
    return `<div class="cv-node-body cv-more-node">
        <span>${th('web.overview.show_more', { value: node.data.remaining })}</span>
      </div>`;
  }

  return '';
}

export { renderNodeInner };
