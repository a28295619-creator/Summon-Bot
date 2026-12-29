import { reinviteView } from './ui-hints.js';
import { esc } from './dom.js';
import { t } from './i18n.js';
import { stripMarkdown } from './markdown.js';
import { activeNodeId, botById, currentBot, isBotPaused, roomById, state, ui } from './state.js';

const localProfileKey = 'summon:local-profile:v1';

function readLocalProfile() {
  try {
    const raw = JSON.parse(localStorage.getItem(localProfileKey) || '{}');
    return {
      name: typeof raw.name === 'string' ? raw.name.trim().slice(0, 32) : '',
      avatar: typeof raw.avatar === 'string' && /^data:image\/(?:png|jpeg|webp);base64,/i.test(raw.avatar) ? raw.avatar : '',
      localAccepted: Boolean(raw.localAccepted),
    };
  } catch {
    return { name: '', avatar: '', localAccepted: false };
  }
}

export function saveLocalProfile(patch) {
  const next = { ...readLocalProfile(), ...patch };
  try { localStorage.setItem(localProfileKey, JSON.stringify(next)); } catch {}
  return next;
}

export function serverUserProfile() {
  const raw = state.userProfile;
  if (!raw || typeof raw !== 'object') return null;
  const displayName = typeof raw.displayName === 'string' ? raw.displayName.trim() : '';
  const avatarVersion = Number.isSafeInteger(raw.avatarVersion) && raw.avatarVersion > 0 ? raw.avatarVersion : 0;
  const rawPath = typeof raw.avatarPath === 'string' && raw.avatarPath.startsWith('/api/user-profile/avatar') ? raw.avatarPath : '';
  const avatarPath = rawPath
    ? (rawPath.includes('v=') ? rawPath : `${rawPath}${rawPath.includes('?') ? '&' : '?'}v=${avatarVersion}`)
    : null;
  return { displayName, avatarPath, avatarVersion };
}

function userProfileAvatarUrl(profile = serverUserProfile()) {
  if (!profile?.avatarPath) return '';
  return window.SummonHub?.apiPath?.(profile.avatarPath) || profile.avatarPath;
}

export function userProfileErrorMessage(error, fallback = null) {
  const msg = typeof error?.message === 'string' ? error.message.trim() : '';
  return msg || fallback || t('error.generic');
}

export function ownerIdentity() {
  const hubState = window.SummonHub?.state;
  const signedIn = Boolean(hubState?.authenticated && hubState?.user);
  const hubUser = signedIn ? hubState.user : null;
  const profile = readLocalProfile();
  const serverProfile = serverUserProfile();
  const cloudName = String(hubUser?.displayName || hubUser?.username || '').trim();
  const serverName = serverProfile?.displayName || '';
  const customRawName = String(
    (signedIn ? (cloudName || serverName) : serverName)
    || cloudName
    || state.user?.name
    || state.owner?.name
    || '',
  ).trim();
  const hasCustomName = Boolean(customRawName);
  const defaultUserLabel = t('account.default_user');
  const name = customRawName || defaultUserLabel;
  const sidebarLabel = hasCustomName
    ? customRawName
    : (signedIn || profile.localAccepted ? defaultUserLabel : t('account.sign_in'));
  const cloudAvatar = hubUser?.avatarUrl || '';
  const localAvatar = userProfileAvatarUrl(serverProfile);
  const customAvatar = signedIn ? (cloudAvatar || localAvatar) : localAvatar;
  return {
    signedIn,
    username: hubUser?.username || '',
    name,
    hasCustomName,
    sidebarLabel,
    customAvatar,
    hasServerAvatar: Boolean(customAvatar),
    localAccepted: profile.localAccepted,
  };
}

export function renderUserAvatar(size) {
  const identity = ownerIdentity();
  if (identity.customAvatar) {
    return `<img class="user-avatar" src="${esc(identity.customAvatar)}" width="${size}" height="${size}" style="width:${size}px;height:${size}px;border-radius:50%;object-fit:cover" alt="" aria-hidden="true">`;
  }
  return `<summon-brand-avatar class="user-avatar is-default" style="width:${size}px;height:${size}px" aria-hidden="true"></summon-brand-avatar>`;
}

export function botAvatar(botOrId) {
  const bot = typeof botOrId === 'string' ? botById(botOrId) : botOrId;
  const id = typeof botOrId === 'string' ? botOrId : bot?.id;
  return window.SummonAvatars.normalize({ ...window.SummonAvatars.defaults(id), ...(bot?.avatar || {}) });
}

export function face(config, size = 60, options = {}) { return window.SummonAvatars ? window.SummonAvatars.render(config, size, options) : `<span class="face-fallback" style="width:${size}px;height:${size}px;background:${esc(config?.color || '#959595')}"></span>`; }

export function nameOf(id) { return id === 'user' ? ownerName() : botById(id)?.name || (['system', 'platform'].includes(id) ? t('web.identity.platform_name') : id || t('web.identity.platform_name')); }

export function currentAccent() { const bot = currentBot() || (roomById(ui.roomId)?.members || []).map(id => botById(id)).find(Boolean); return bot ? botAvatar(bot).color : '#222222'; }
export function ownerName() { return ownerIdentity().name; }

export function messagePreview(message) {
  if (message?.card) {
    const c = message.card;
    const feedFallback = t('chat.feed_fallback');
    return stripMarkdown(c.summary || c.title || message.content || feedFallback) || feedFallback;
  }
  return reinviteView(message?.prompt)?.body
    || stripMarkdown(message?.content)
    || stripMarkdown(message?.prompt?.title)
    || stripMarkdown(message?.prompt?.questions?.[0]?.label)
    || message?.attachments?.map(file => file.name).join(', ')
    || (message?.references?.length ? t('chat.shared_reference') : t('chat.message_fallback'));
}

export function avatarScope(room, id) {
  return JSON.stringify([room?._nodeId || activeNodeId() || '', room?.id || '', id]);
}

export function avatarSlotKey(room, id, slot) {
  return JSON.stringify([avatarScope(room, id), slot]);
}

export function botActivity(bot, room = roomById(ui.roomId)) {
  if (!bot) return { kind: 'idle', text: t('common.online'), motion: 'idle' };
  if (isBotPaused(bot)) return { kind: 'paused', text: t('work.paused'), motion: 'sleep' };
  const current = room?.id === ui.roomId && (!room?._nodeId || room._nodeId === activeNodeId());
  const executions = current ? ui.roomExecutions : room?.work_state?.live_executions;
  const execution = executions?.find(item =>
    (item.execution_actor?.id || item.bot_id) === bot.id &&
    ['opening', 'running', 'submitted', 'waiting', 'queued', 'needs_input', 'awaiting_input'].includes(item.status));
  const activities = current ? ui.roomActivities : room?.activities;
  if (execution || activities?.some(item => item.bot_id === bot.id)) {
    const needsInput = execution && ['needs_input', 'awaiting_input'].includes(execution.status);
    return { kind: 'running', text: needsInput ? t('web.identity.bot_waiting_input') : t('activity.working'), motion: 'work' };
  }
  if (bot.activity === 'error') return { kind: 'error', text: t('web.identity.bot_error'), motion: 'failed' };
  return { kind: 'idle', text: t('common.online'), motion: 'idle' };
}
