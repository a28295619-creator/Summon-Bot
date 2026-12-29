import { esc } from './connection.js';

function describe(engine) {
  if (!engine.installed && !engine.available) return ['未检测到', '在本机安装对应工具，并在工具中完成登录后重新检测。'];
  if (!engine.enabled) return ['未启用', '已检测到工具。启用后，Summon 可以把工作派给它。'];
  if (engine.stamina?.state === 'needs_auth') return ['需登录', '请在该工具内重新授权，再回来检测。'];
  if (engine.stamina?.primaryPercent === 0) return ['暂无额度', '可以等待额度恢复，或使用其他引擎。'];
  if (engine.available) return ['可调用', 'Summon 已发现这个工具。登录和剩余额度以执行时为准。'];
  return ['待确认', '请到「模型与本机工具」检查安装和配置。'];
}

function engineRow(engine) {
  const [label, help] = describe(engine);
  const logo = window.SummonModelIcons.svg({ role: 'executor', id: engine.id, kind: engine.id }, 25);
  const enable = engine.installed && !engine.enabled;
  return `<div class="story-service">
    <i data-brand>${logo}</i>
    <div><strong>${esc(engine.name)}</strong><p>${help}</p></div>
    ${
      enable
        ? `<button type="button" data-ob-action="enable" data-id="${esc(engine.id)}">启用</button>`
        : `<span class="${label === '可调用' ? 'story-ok' : 'engine-status'}">${label}</span>`
    }
  </div>`;
}

export function mountEngines(guide, { api, connection }) {
  const panel = guide.querySelector('.story-ready');
  const list = panel.querySelector('[data-ob-engines]');
  const reload = panel.querySelector('[data-ob-action="refresh-engines"]');
  const logo = window.SummonModelIcons.svg(connection, 25);
  panel.querySelector('[data-connection]').innerHTML = `<div class="story-service">
    <i data-brand>${logo}</i>
    <div><strong>${esc(connection.name)} · ${esc(connection.model)}</strong>
    <p>${connection.vision?.status === 'supported' ? '聊天连接和图片能力已通过检查' : '正在使用这台电脑上已配置的聊天连接'}</p></div>
    <span class="story-ok">主模型</span></div>`;
  let closed = false;
  async function refresh(enableId) {
    if (closed || reload.disabled) return;
    reload.disabled = true;
    list.innerHTML = '<div class="ob-status"><span class="ob-spinner"></span>正在读取本机工作引擎…</div>';
    try {
      if (enableId) await api('/api/engines/' + encodeURIComponent(enableId), 'PATCH', { enabled: true });
      if (closed) return;
      const { items } = await api('/api/engines');
      if (closed) return;
      const sorted = items.toSorted(
        (a, b) => Number(b.available) - Number(a.available) || Number(b.installed) - Number(a.installed),
      );
      const initial = sorted.filter((x) => x.installed || x.available);
      if (!initial.length) initial.push(...sorted.filter((x) => ['agy', 'claude-code'].includes(x.id)));
      const others = sorted.filter((x) => !initial.includes(x));
      list.innerHTML =
        (initial.length
          ? `<div class="story-route-box">${initial.map(engineRow).join('')}</div>`
          : '<p>暂时没有可用的工作引擎，仍然可以聊天。</p>') +
        (others.length
          ? `<details class="story-checklist"><summary>其他工作引擎（${others.length}）</summary><section class="story-route-box">${others.map(engineRow).join('')}</section></details>`
          : '');
    } catch {
      if (!closed)
        list.innerHTML = '<p class="ob-status is-error">暂时无法确认引擎状态。请重新检测，或先体验示例。</p>';
    } finally {
      reload.disabled = false;
    }
  }
  function click(event) {
    const button = event.target.closest('[data-ob-action]');
    if (!button) return;
    const { obAction, id } = button.dataset;
    if (obAction === 'refresh-engines') void refresh();
    if (obAction === 'enable') void refresh(id);
  }
  panel.addEventListener('click', click);
  reload.disabled = false;
  void refresh();
  return () => {
    closed = true;
    panel.removeEventListener('click', click);
    list.replaceChildren();
  };
}
