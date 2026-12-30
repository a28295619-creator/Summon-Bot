import { SUMMON_AVATAR, ordinaryAvatar } from '../avatars/appearance.js';
import { api, openModal, refresh, refreshOpenSettingsBody, render, toast } from './commands.js';
import { $, esc, icon } from './dom.js';
import { t } from './i18n.js';
import { avatarScope, avatarSlotKey, botActivity, botAvatar, face, renderUserAvatar, saveLocalProfile, userProfileErrorMessage } from './identity.js';
import { captureMotion, closeModal, field, hydrateMotion, showModal } from './modals.js';
import { SUMMON_LEAD_ID, activeNodeId, botById, isArchivedRoom, isBotPaused, isSummonHubRoom, roomBotById, roomById, state, ui } from './state.js';
import { roomWorkingBotIds } from './work-state.js';

export function avatar(id, large = false, key = '', motionOverride = null, room = roomById(ui.roomId)) {
  const size = typeof large === 'number' ? large : large ? 104 : 60;
  if (id === 'user') return renderUserAvatar(size);
  const bot = room ? roomBotById(room, id) : botById(id);
  if (!bot) return `<span class="system-avatar" style="width:${size}px;height:${size}px">${icon(String(id).startsWith('executor:') ? 'computer' : 'event', Math.round(size * .5))}</span>`;
  const motion = isBotPaused(bot) ? 'sleep' : motionOverride ?? (key ? botActivity(bot, room).motion : 'idle');
  return `<span class="bot-avatar" style="width:${size}px;height:${size}px" aria-hidden="true">${face(botAvatar(bot), size, { key, scope: avatarScope(room, id), static: !key, identity: `bot:${id}`, state: motion })}</span>`;
}
export function groupAvatar(room, size = 96, key = '') {
  const bots = (room?.members || []).filter(id => roomBotById(room, id));
  const workingIds = key ? roomWorkingBotIds(room) : new Set();
  const allowMotion = Boolean(key && !isArchivedRoom(room));
  if (isSummonHubRoom(room)) {
    const specialists = bots.filter(id => roomBotById(room, id)?.role_id !== 'eggbot');
    if (specialists.length === 1) {
      const leadId = specialists[0];
      const isWorking = workingIds.has(leadId);
      const faceKey = allowMotion ? avatarSlotKey(room, leadId, key) : '';
      const liveKey = faceKey && (isWorking || window.SummonAvatars?.has?.(faceKey)) ? faceKey : '';
      return `<span class="group-avatar is-hub-avatar" data-count="1" style="width:${size}px;height:${size}px"><span class="group-face pos-0${isWorking ? ' is-working' : ''}">${avatar(leadId, size, liveKey, allowMotion && isWorking ? 'work' : 'idle', room)}</span></span>`;
    }
  }
  let members = (bots.length ? bots : (room?.members || []).filter(id => id === 'user')).slice(0, 4);
  if (bots.length > 4 && workingIds.size) {
    const missingWorking = bots.slice(4).filter(id => workingIds.has(id));
    if (missingWorking.length) {
      const next = [...members];
      let slot = next.length - 1;
      for (const wid of missingWorking) {
        while (slot >= 0 && workingIds.has(next[slot])) slot--;
        if (slot < 0) break;
        next[slot--] = wid;
      }
      members = next;
    }
  }
  const completing = new Set();
  if (allowMotion && bots.length > 4) {
    for (const id of bots.slice(4)) {
      if (members.includes(id) || workingIds.has(id) || isBotPaused(roomBotById(room, id))) continue;
      const previous = window.SummonAvatars?.finishingSlot?.(avatarSlotKey(room, id, key)) ?? -1;
      if (previous < 0) continue;
      const free = candidate => !workingIds.has(candidate) && !completing.has(candidate)
        && !isBotPaused(roomBotById(room, candidate));
      const slot = free(members[previous]) ? previous : members.findLastIndex(free);
      if (slot < 0) break;
      members[slot] = id;
      completing.add(id);
    }
  }
  if (!members.length) return `<span class="group-avatar group-avatar-empty" style="width:${size}px;height:${size}px">${icon('chat', Math.round(size * .6))}</span>`;
  return `<span class="group-avatar" data-count="${members.length}" style="width:${size}px;height:${size}px">${members.map((id, index) => {
    const isWorking = workingIds.has(id);
    const faceKey = allowMotion && roomBotById(room, id) ? avatarSlotKey(room, id, key) : '';
    const liveKey = faceKey && (isWorking || window.SummonAvatars?.has?.(faceKey)) ? faceKey : '';
    return `<span data-group-slot="${index}"${completing.has(id) ? ' data-completing' : ''} class="group-face pos-${index}${isWorking ? ' is-working' : ''}">${avatar(id, members.length === 1 ? size : Math.round(size * .64), liveKey, allowMotion && isWorking ? 'work' : 'idle', room)}</span>`;
  }).join('')}</span>`;
}

export function handleAvatarAction(action, element) {
  if (action === 'avatar-greet') return window.SummonAvatars?.greet(element);
  if (!element.closest('#create-avatar-picker') || !ui.avatarDraft) return;
  const { shapes, templates, defaults } = window.SummonAvatars;
  const { shape, template } = element.dataset;
  const botId = element.closest('[data-edit-bot]')?.dataset.editBot;
  const draft = ui.avatarDraft;
  switch (action) {
    case 'avatar-summon':
      if (botId !== SUMMON_LEAD_ID) return;
      ui.avatarDraft = { ...SUMMON_AVATAR };
      break;
    case 'avatar-shape': ui.avatarDraft = { ...draft, shape }; break;
    case 'avatar-template': {
      const choice = templates.find(item => item.id === template);
      if (!choice) return;
      const { color, secondary, ink, paper } = choice;
      ui.avatarDraft = { ...draft, color, secondary, ink, paper };
      break;
    }
    case 'avatar-random': {
      const choice = templates[Math.floor(Math.random() * templates.length)];
      const shape = shapes[Math.floor(Math.random() * shapes.length)].id;
      ui.avatarDraft = botId === SUMMON_LEAD_ID ? window.SummonAvatars.normalize({ ...choice, shape }) : ordinaryAvatar(shape, choice);
      break;
    }
    case 'avatar-reset': ui.avatarDraft = botId ? defaults(botId) : {}; break;
    default: return;
  }
  updateAvatarPicker();
}

function changeAvatarInput(input) {
  const key = input.dataset.avatarCustom;
  if (!input.closest('#modal-form') || !ui.avatarDraft || !['color', 'secondary', 'ink', 'paper'].includes(key)) return;
  ui.avatarDraft = { ...ui.avatarDraft, [key]: input.value.toUpperCase() };
  updateAvatarPicker();
}

// The draft contains only explicit choices, even when a click matches the preview.
function avatarPreview() {
  return window.SummonAvatars.normalize({ ...ui.avatarBase, ...ui.avatarDraft });
}

function avatarFields() {
  const keys = Object.keys(ui.avatarDraft);
  if (!keys.length) return {};
  const preview = avatarPreview();
  return { avatar: Object.fromEntries(keys.map(key => [key, preview[key]])) };
}

function renderAvatarPicker(botId = null) {
  const editing = Boolean(botId);
  const isLead = botId === SUMMON_LEAD_ID;
  const selected = avatarPreview();
  const isSummon = Object.entries(SUMMON_AVATAR).every(([key, value]) => selected[key] === value);
  const colorName = isLead && selected.color === SUMMON_AVATAR.color ? t('avatar.color.summon_blue')
    : window.SummonAvatars.templates.find(item => item.color === selected.color)?.name || t('common.custom');
  const preset = isLead ? `<button type="button" class="summon-avatar-preset" data-action="avatar-summon" aria-pressed="${isSummon}">
    ${face(SUMMON_AVATAR, 34, { static: true })} ${esc(t('web.avatars.summon_preset_label'))} ${isSummon ? icon('check', 16) : ''}
  </button>` : '';
  const colors = window.SummonAvatars.templates.map(p => `<button type="button" data-action="avatar-template" data-template="${p.id}" title="${esc(p.name)}" aria-label="${esc(p.name)}"
    aria-pressed="${['color', 'secondary', 'ink', 'paper'].every(key => selected[key] === p[key])}" style="background:linear-gradient(135deg,${p.color} 82%,${p.secondary} 82%)">${esc(p.name)}</button>`).join('');
  const shapes = window.SummonAvatars.shapes.map(shape => {
    const active = selected.shape === shape.id;
    return `<button type="button" class="shape-choice ${active ? 'selected' : ''}" data-action="avatar-shape" data-shape="${shape.id}" aria-label="${esc(shape.label)}" aria-pressed="${active}">
      ${face({ ...selected, shape: shape.id }, editing ? 38 : 52, { static: true })}<small>${esc(shape.label)}</small></button>`;
  }).join('');
  const custom = [
    ['color', t('avatar.field.color')],
    ['secondary', t('avatar.field.secondary')],
    ['ink', t('avatar.field.ink')],
    ['paper', t('avatar.field.paper')],
  ].map(([key, label]) => `<label>${esc(label)}<input type="color" data-avatar-custom="${key}" value="${selected[key]}"></label>`).join('');
  return `<div class="avatar-picker ${editing ? 'edit-picker' : 'create-picker'}">
    ${editing ? `<div class="bot-style-title"><span>${esc(t('avatar.style.title'))}</span><small>${esc(colorName)} · ${selected.color}</small></div>` : ''}
    ${preset}
    <div class="avatar-palettes" role="group" aria-label="${esc(t('avatar.style.palettes'))}">${colors}</div>
    <details class="avatar-custom" ${ui.avatarCustomOpen ? 'open' : ''}><summary>${esc(t('avatar.style.custom_colors'))}</summary><div class="avatar-color-fields">${custom}</div></details>
    <div class="shape-grid" role="group" aria-label="${esc(t('avatar.style.shapes'))}">${shapes}</div>
    <div class="bot-style-tools">
      ${editing ? `<button class="text-button" type="button" data-action="avatar-random">${esc(t('avatar.style.random'))}</button>` : ''}
      <button class="text-button" type="button" data-action="avatar-reset">${esc(t('common.reset_default'))}</button>
    </div>
  </div>`;
}

function editPreview() {
  return face(avatarPreview(), 92, { key: 'slot:edit-preview', preview: true, followPointer: true });
}

export function openBotEdit(bot) {
  if (!bot || bot.archived_at || !Number.isSafeInteger(bot.revision)) return;
  const { id, revision, name } = bot;
  const publicDuty = bot.public_duty || '', instructions = (bot.instructions || '').replaceAll('\r\n', '\n');
  const node = activeNodeId();
  const generation = ui.nodeGeneration;
  const ordinary = id !== SUMMON_LEAD_ID;
  window.SummonAvatars.release('slot:edit-preview');
  ui.avatarCustomOpen = false;
  ui.avatarBase = botAvatar(bot);
  ui.avatarDraft = {};
  const advanced = ordinary ? `<details class="bot-advanced">
    <summary>${esc(t('web.avatars.advanced_section'))}</summary>
    ${field(t('web.avatars.public_duty'), 'public_duty', publicDuty, { type: 'textarea', rows: 2 })}
    ${field(t('web.avatars.instructions'), 'instructions', instructions, { type: 'textarea', rows: 5 })}
  </details>` : '';
  openModal(t('web.avatars.edit_bot_title'), '', `<div class="bot-profile-editor" data-edit-bot="${esc(id)}">
    <div class="bot-profile-name"><button type="button" id="edit-avatar-preview" data-action="avatar-greet" aria-label="${esc(t('web.avatars.preview_motion_a11y'))}">${editPreview()}</button>
      <div class="form-field"><label for="bot-name">${esc(t('common.name'))}</label><input id="bot-name" name="name" required maxlength="100" autocomplete="off" value="${esc(name)}"></div>
    </div>
    <div id="create-avatar-picker">${renderAvatarPicker(id)}</div>
    ${advanced}
  </div>`, async data => {
    if (node !== activeNodeId() || generation !== ui.nodeGeneration) throw new Error(t('error.node_switched'));
    const nextName = data.get('name').trim();
    if (!nextName) throw new Error(t('web.avatars.err_bot_name_required'));
    const changes = avatarFields();
    if (nextName !== name) changes.name = nextName;
    if (ordinary && data.get('public_duty') !== publicDuty) changes.public_duty = data.get('public_duty').trim();
    if (ordinary && data.get('instructions') !== instructions) changes.instructions = data.get('instructions');
    if (!Object.keys(changes).length) return;
    await api('/api/bots/' + encodeURIComponent(id), 'PATCH', { revision, ...changes });
    toast(t('web.avatars.bot_updated'));
  });
}

export function openCreateBot() {
  window.SummonAvatars?.release('slot:create-preview');
  ui.avatarCustomOpen = false;
  ui.avatarBase = SUMMON_AVATAR;
  ui.avatarDraft = {};
  ui.menu = null; render();
  const modal = $('#modal'); captureMotion($('#modal-content')); modal.classList.remove('settings-modal', 'lang-preview-modal'); modal.classList.add('create-bot-modal');
  $('#modal-content').innerHTML = `<div class="modal-header"><h2>${esc(t('web.avatars.create_bot_title'))}</h2><button class="icon-button" data-action="close-modal" aria-label="${esc(t('common.close'))}">${icon('close', 24)}</button></div><form id="modal-form" class="create-bot-form"><div class="create-bot-body"><button type="button" id="create-avatar-preview" class="create-avatar-preview" data-action="avatar-greet" aria-label="${esc(t('web.avatars.greet_bot_a11y'))}">${face(avatarPreview(), 144, { key: 'slot:create-preview', identity: 'create-preview', preview: true, intro: true, followPointer: true })}</button><input id="create-bot-name" name="name" placeholder="${esc(t('web.avatars.create_bot_placeholder'))}" aria-label="${esc(t('web.avatars.create_bot_name_a11y'))}" required maxlength="100" autocomplete="off"><div class="create-picker-scroll"><div id="create-avatar-picker">${renderAvatarPicker()}</div><div class="form-error" role="alert"></div></div></div><div class="modal-footer"><button class="secondary-button" type="button" data-action="close-modal">${esc(t('common.cancel'))}</button><button id="create-bot-submit" class="primary-button" type="submit" disabled>${esc(t('common.create'))}</button></div></form>`;
  let submitting = false;
  $('#modal-form').onsubmit = async event => {
    event.preventDefault();
    const form = event.target, button = $('#create-bot-submit', form), input = $('#create-bot-name', form);
    const name = input.value.trim();
    if (!name || submitting) return;
    submitting = true;
    button.disabled = true;
    $('.form-error', form).textContent = '';
    try {
      const bot = await api('/api/bots', 'POST', { name, instructions: '', ...avatarFields() });
      if (modal.open && $('#modal-form') === form) {
        await closeModal(modal);
        if ($('#modal-form') === form) ui.avatarDraft = null;
      }
      await refresh();
      toast(t('web.avatars.bot_created', { name: bot.name }));
    } catch (error) {
      if (form.isConnected) $('.form-error', form).textContent = error.message;
      else toast(error.message, true);
    } finally {
      submitting = false;
      button.disabled = !input.value.trim();
    }
  };
  showModal(modal);
  if (!matchMedia('(pointer:coarse)').matches) $('#create-bot-name').focus({ preventScroll: true });
}
function updateAvatarPicker() {
  const root = $('#modal-content');
  const editing = Boolean($('#edit-avatar-preview', root));
  const motion = captureMotion(root);
  const preview = $(editing ? '#edit-avatar-preview' : '#create-avatar-preview', root);
  preview.innerHTML = editing ? editPreview() :
    face(avatarPreview(), 144, { key: 'slot:create-preview', identity: 'create-preview', preview: true, followPointer: true });
  $('#create-avatar-picker', root).innerHTML = renderAvatarPicker($('.bot-profile-editor', root)?.dataset.editBot);
  hydrateMotion(root, motion);
}

async function onAvatarEditorChange(event) {
  if (event.target.dataset.action === 'upload-owner-avatar') {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || ui.userProfileSaving) return;
    if (!ui.protocolReady) {
      toast(t('error.service_not_ready'), true);
      return;
    }
    ui.userProfileSaving = true;
    refreshOpenSettingsBody();
    try {
      const source = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error(t('web.avatars.err_read_image')));
        reader.readAsDataURL(file);
      });
      const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error(t('web.avatars.err_open_image')));
        image.src = source;
      });
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 512;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error(t('web.avatars.err_canvas_unsupported'));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 512, 512);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      const cropSize = Math.min(img.width, img.height);
      const sx = Math.floor((img.width - cropSize) / 2);
      const sy = Math.floor((img.height - cropSize) / 2);
      ctx.drawImage(img, sx, sy, cropSize, cropSize, 0, 0, 512, 512);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
      if (!dataUrl.startsWith('data:image/jpeg;base64,')) throw new Error(t('web.avatars.err_convert_image'));
      if (window.SummonHub?.state?.authenticated) {
        await window.SummonHub.uploadAvatar(dataUrl);
        const fresh = await api('/api/user-profile').catch(() => null);
        if (fresh) state.userProfile = fresh;
      } else {
        const saved = await api('/api/user-profile/avatar', 'PUT', { dataUrl });
        state.userProfile = saved;
      }
      saveLocalProfile({ localAccepted: true });
      ui.lastSidebarHtml = null;
      ui.lastMainHtml = null;
      render();
      toast(t('web.avatars.avatar_updated'));
    } catch (error) {
      toast(userProfileErrorMessage(error, t('web.avatars.err_upload_failed')), true);
    } finally {
      ui.userProfileSaving = false;
      refreshOpenSettingsBody();
    }
    return;
  }
  if (event.target.dataset.hubSelect === 'active-node') {
    const nextId = event.target.value;
    if (nextId && window.SummonHub) await window.SummonHub.switchNode(nextId);
    return;
  }
  if (event.target.dataset.avatarCustom) return changeAvatarInput(event.target);
}

export function installAvatarEditor() {
  document.addEventListener('summon-avatar-completed', () => render({ presentationOnly: true }));
  document.addEventListener('change', onAvatarEditorChange);
}
