import { classifyResetChange } from './speed-quota.mjs';
import { deliveryResultRecords } from './cognition-evidence.mjs';
import { keyOf } from './contract.mjs';

function delivery(platform, meta) {
  if (!meta?.result_id || !platform.cognitionStore) return null;
  const key = platform.cognitionStore.deliveryKey('user', meta.result_id, meta.result_revision);
  return platform.store.get(deliveryResultRecords, key);
}

// One chat card can contain a return digest or several relays folded together
// in a short interval. Track the individual deliveries even before the first
// fold, so adding a new relay cannot resurrect ones already dismissed.
function parts(platform, message) {
  const { card } = message;
  const relay = card.kind === 'relay' && !card.decision_id && !card.policy_options?.length;
  const folded = relay && card.items?.length > 1;
  const entries = folded ? card.items : [card];
  return entries.flatMap((entry, i) => {
    const link = entry.delivery_meta || (!folded && message.delivery_meta);
    const result = delivery(platform, link);
    const at = entry.at || message.createdAt;
    if (relay && result?.bundled_results?.length) return result.bundled_results.map(meta => {
      const sub = delivery(platform, meta);
      return {
        partKey: keyOf('bundle', meta.result_id, meta.result_revision),
        roomId: meta.room_id || sub?.room_id, taskId: sub?.task_id,
        title: sub?.title, summary: sub?.summary, result: sub, bundled: true,
      };
    });
    const foldable = relay && !card.no_fold && !card.urgent && (card.source_room_id || card.source_key);
    return [{
      partKey: folded || foldable ? keyOf('relay', at, entry.source_message_id, link?.result_id) : null,
      ...(folded ? { foldIndex: i } : {}), at: folded || foldable ? at : null,
      roomId: card.source_room_id || result?.room_id, taskId: result?.task_id || (!folded && card.task_id),
      sourceMessageId: entry.source_message_id, title: entry.title || card.title,
      summary: entry.summary || message.content, result,
    }];
  });
}

// Resolve the exact account recorded on the policy lease. Never substitute the
// active model's account, or include account identifiers in the digest.
function quotaTanks(platform, engines) {
  return platform.models.buildQuotaTanks(platform.models.catalog(), engines);
}

async function refreshPolicyWindows(platform, leases) {
  const ids = new Set(leases.map(lease => lease.tank_id).filter(Boolean));
  if (!ids.size || platform.draining) return new Map();
  const engines = platform.engines.available();
  const targets = new Set();
  for (const tank of quotaTanks(platform, engines)) {
    if (!ids.has(tank.id)) continue;
    for (const id of tank.connectionIds) targets.add(id);
    for (const engine of engines) {
      if (!tank.engineIds.includes(engine.id)) continue;
      const id = platform.models.engineUsageTarget(engine)?.id;
      if (id) targets.add(id);
    }
  }
  // refreshOne joins in-flight requests and honours the provider's refresh interval.
  await Promise.allSettled([...targets].map(id => platform.models.refreshOne(id)));
  return new Map(quotaTanks(platform, engines).filter(t => ids.has(t.id)).map(t => [t.id, t]));
}

function verifyWindow(lease, tank) {
  const previousReset = lease.window_reset_at;
  const checkedAt = tank?.checkedAt;
  const unknown = { state: 'unverified', previousReset };
  if (!tank || tank.stale || tank.status !== 'ready' || !Number.isFinite(Date.parse(checkedAt)) ||
      Date.now() - Date.parse(checkedAt) > 120_000 || !Number.isFinite(Date.parse(previousReset))) return unknown;
  const windows = (tank.usage?.windows || []).map(w => ({
    minutes: w.durationMinutes, remaining: w.remainingPercent, resetsAt: w.resetsAt || w.resetAt || w.reset_at,
  }));
  if (!windows.length || windows.some(w => !(Date.parse(w.resetsAt) > Date.now()))) return unknown;
  const changes = windows.map(w => classifyResetChange(previousReset, w.resetsAt, w.minutes));
  const state = changes.some(change => change.sameWindow) ? 'current'
    : changes.every(change => change.naturalReset) ? 'replaced' : 'unverified';
  return { state, previousReset, checkedAt, windows };
}

// Both desktop and model see the same read-only projection. An obsolete card
// remains available in history, without acknowledging it or modifying its lease.
async function readHubNotices(platform, room, history = false) {
  let cards = room.summonCards(history);
  const leaseFor = card => card.policy_lease_key && card.status === 'open'
    ? platform.tensionSupervisor.getPolicyLease(card.policy_lease_key) : null;
  const leases = cards.map(m => leaseFor(m.card)).filter(lease => lease?.tank_id && lease.window_reset_at);
  if (!leases.length) return cards;
  const tanks = await refreshPolicyWindows(platform, leases).catch(() => new Map());
  cards = room.summonCards(history);
  return cards.flatMap(message => {
    const lease = leaseFor(message.card);
    if (!lease?.tank_id || !lease.window_reset_at) return [message];
    const quota = verifyWindow(lease, tanks.get(lease.tank_id));
    if (quota.state !== 'replaced') return [{ ...message, quota }];
    if (!history) return [];
    return [{ ...message, quota, card: { ...message.card, status: 'expired', status_label: '额度窗口已更换，原策略提醒已失效' } }];
  });
}

// Display preferences are scoped to the exact issue and delivery revision.
// They are independent of prompt answers, policy leases and task acceptance.
const dismissals = 'hub-notice-dismissals';
const dismissalId = (source, part) => keyOf('user', source, part);

function inbox(platform, room, cards) {
  const units = [], notices = [], prompts = [], ideas = [];
  const visible = (source, version, part = null) => {
    const record = platform.store.get(dismissals, dismissalId(source, part));
    const dismissed = record?.version === version;
    units.push({ source, part, version, dismissed });
    return !dismissed;
  };
  for (const message of cards) {
    if (message.card.status && message.card.status !== 'open') continue;
    const activeParts = [];
    for (const part of parts(platform, message)) {
      const version = keyOf(part.at || message.updatedAt || message.createdAt, part.result?.result_revision ?? 1);
      if (visible(message.id, version, part.partKey)) activeParts.push(part);
    }
    if (activeParts.length) notices.push({ message, activeParts });
  }
  for (const p of room.summonPending()) {
    const source = `q:${p.room_id}:${p.message_id || p.task_id || 'pending'}`;
    if (visible(source, keyOf(p.created_at, p.task_id))) prompts.push(p);
  }
  for (const idea of platform.field?.listIdeas() || []) {
    if (visible('idea:' + idea.id, keyOf(idea.updated_at || idea.created_at))) ideas.push(idea);
  }
  return { cards, units, notices, prompts, ideas };
}

export async function readHubInbox(platform, room, history = false) {
  return inbox(platform, room, await readHubNotices(platform, room, history));
}

// Native clients have separate lists for the pinned panel and history. Resolve
// the same source links and revision tokens as the desktop against a single
// snapshot. Never include a later arrival in an earlier "clear all" request.
export async function readHubPanel(platform, room, history) {
  const snapshot = await readHubInbox(platform, room, history);
  const { cards, units } = snapshot;
  const targets = units.filter(u => !u.dismissed);
  const entries = new Map();
  const put = (source, entry) => entries.set(source, {
    source, ...entry, targets: targets.filter(u => u.source === source),
  });
  for (const message of cards) {
    const { card } = message;
    const decision = card.decision_id || card.policy_options?.length || ['speed_advice', 'mandate'].includes(card.kind);
    put(message.id, {
      category: decision ? 'question' : card.kind, cards: [message],
      title: card.source_room_name || card.title || 'Summon',
      text: card.summary || message.content || card.title, privateItem: Boolean(card.private_to_user),
      at: message.updatedAt || message.createdAt,
    });
  }
  for (const p of history ? room.summonPending() : snapshot.prompts) {
    put(`q:${p.room_id}:${p.message_id || p.task_id || 'pending'}`, {
      category: 'question', roomId: p.room_id, title: p.room_name, pending: p, text: p.title || p.preview || p.content,
      privateItem: p.kind === 'secret', at: p.created_at,
    });
  }
  for (const idea of history ? platform.field?.listIdeas() || [] : snapshot.ideas) {
    put('idea:' + idea.id, { category: 'idea', title: idea.title, text: idea.summary || idea.title, idea, at: idea.updated_at || idea.created_at });
  }
  const rows = [...entries.values()].sort((a,b) => Date.parse(b.at) - Date.parse(a.at));
  if (history) return { history: rows };
  const digest = await platform.runtime?.hubDigest?.read(room);
  const current = [];
  const questions = rows.filter(row => row.category === 'question' && row.targets.length);
  const seen = new Set();
  for (const group of digest?.current || []) {
    const members = group.sources.map(id => entries.get(id));
    const links = group.origins.map(p => entries.get(p.source)?.targets.find(u => u.part === (p.part ?? null)));
    if (members.some(m => !m || m.privateItem) || links.some(u => !u) || group.until <= Date.now()) continue;
    const [first] = members;
    current.push({
      ...first, text: group.text, detail: group.detail, targets: links,
      cards: members.flatMap(m => m.cards || []), until: group.until,
      title: [...new Set(group.origins.map(p => p.room || entries.get(p.source).title))].join(' · '),
    });
    for (const source of group.sources) seen.add(source);
  }
  for (const entry of rows) {
    if (!entry.targets.length || seen.has(entry.source)) continue;
    if (entry.privateItem || (!digest?.current && entry.category === 'question')) current.push(entry);
  }
  const now = Date.now();
  const tomorrow = new Date(now).setHours(24, 0, 0, 0);
  const deadlines = [tomorrow, ...current.map(row => row.until), ...cards.map(m => Date.parse(m.card.expires_at))];
  if (cards.some(m => m.quota)) deadlines.push(now + 120_000);
  const refreshAt = deadlines.reduce((next, at) => at > now ? Math.min(next, at) : next, tomorrow);
  return { current, questions, targets, refreshAt, failed: !digest?.current };
}

export function dismissHubNotices(platform, room, targets) {
  const requested = new Map();
  for (const item of Array.isArray(targets) ? targets : []) {
    if (typeof item?.source !== 'string' || typeof item.version !== 'string') continue;
    requested.set(dismissalId(item.source, item.part ?? null), item.version);
  }
  return platform.store.transaction(() => {
    const { units } = inbox(platform, room, room.summonCards());
    const hidden = [];
    for (const unit of units) {
      const id = dismissalId(unit.source, unit.part);
      // A reminder could have been folded into the same card since the click.
      if (requested.get(id) !== unit.version) continue;
      if (!unit.dismissed) platform.store.save(dismissals, { id, version: unit.version });
      hidden.push({ ...unit, dismissed: true });
    }
    return { hidden };
  });
}
