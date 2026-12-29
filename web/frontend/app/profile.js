import { api, refreshOpenSettingsBody, render, toast } from './commands.js';
import { $, esc, icon } from './dom.js';
import { t } from './i18n.js';
import { ownerIdentity, saveLocalProfile, userProfileErrorMessage } from './identity.js';
import { closeModal, showModal } from './modals.js';
import { state, ui } from './state.js';

function profileEditorHtml(identity) {
  return `<div class="modal-header"><div><h2>${esc(t('web.profile.title'))}</h2><p>${esc(identity.signedIn ? t('web.profile.desc_cloud') : t('web.profile.desc_local'))}</p></div>
    <button type="button" class="icon-button" data-action="close-modal" aria-label="${esc(t('common.close'))}">${icon('close', 20)}</button></div>
    <form class="modal-form profile-editor-form" id="profile-editor-form">
      <div class="profile-avatar-editor">
        <div class="profile-crop-stage" id="profile-crop-stage" title="${esc(t('web.profile.drag_crop_title'))}">
          <canvas id="profile-crop-canvas" width="200" height="200"></canvas>
          <summon-brand-avatar id="profile-default-avatar" class="user-avatar is-default" data-size="120" aria-hidden="true" ${identity.customAvatar ? 'hidden' : ''}></summon-brand-avatar>
          <div class="profile-crop-ring" aria-hidden="true"></div>
        </div>
        <div class="profile-crop-controls">
          <label class="profile-zoom-row" id="profile-zoom-row" hidden>
            <span>${esc(t('web.profile.zoom'))}</span>
            <input type="range" id="profile-zoom-range" min="1" max="3" step="0.02" value="1">
          </label>
          <div class="profile-avatar-btns">
            <label class="secondary-button small-button settings-upload-btn">${esc(t('web.profile.choose_image'))}<input type="file" id="profile-avatar-file" accept="image/png,image/jpeg,image/webp" hidden></label>
            <button type="button" class="text-button" id="profile-avatar-clear" ${identity.hasServerAvatar ? '' : 'hidden'}>${esc(t('common.reset_default'))}</button>
          </div>
          <small class="subtle">${esc(t('web.profile.image_hint'))}</small>
        </div>
      </div>
      <label class="form-field"><span>${esc(t('web.profile.display_name'))}</span><input name="displayName" type="text" maxlength="24" required value="${esc(identity.hasCustomName ? identity.name : '')}" placeholder="${esc(t('web.profile.display_name_placeholder'))}" autocomplete="off"></label>
      <div class="modal-footer"><button type="button" class="secondary-button" data-action="close-modal">${esc(t('common.cancel'))}</button><button type="submit" class="primary-button" id="profile-editor-save">${esc(t('web.profile.save_button'))}</button></div>
    </form>`;
}

function clampOffsets(cropState, size) {
  if (!cropState.img) return;
  const baseScale = Math.max(size / cropState.img.width, size / cropState.img.height);
  const drawW = cropState.img.width * baseScale * cropState.zoom;
  const drawH = cropState.img.height * baseScale * cropState.zoom;
  const maxOx = Math.max(0, (drawW - size) / 2);
  const maxOy = Math.max(0, (drawH - size) / 2);
  cropState.ox = Math.max(-maxOx, Math.min(maxOx, cropState.ox));
  cropState.oy = Math.max(-maxOy, Math.min(maxOy, cropState.oy));
}

function createProfilePreview(cropState, ctx, defaultAvatar) {
  return function drawPreview(targetCtx = ctx, size = 200) {
    if (targetCtx === ctx && defaultAvatar) defaultAvatar.hidden = Boolean(cropState.img && !cropState.cleared);
    if (!targetCtx) return;
    targetCtx.clearRect(0, 0, size, size);
    targetCtx.fillStyle = '#eceee8';
    targetCtx.fillRect(0, 0, size, size);
    if (cropState.img && !cropState.cleared) {
      clampOffsets(cropState, 200);
      const scaleFactor = size / 200;
      const baseScale = Math.max(size / cropState.img.width, size / cropState.img.height);
      const drawW = cropState.img.width * baseScale * cropState.zoom;
      const drawH = cropState.img.height * baseScale * cropState.zoom;
      const x = (size - drawW) / 2 + cropState.ox * scaleFactor;
      const y = (size - drawH) / 2 + cropState.oy * scaleFactor;
      targetCtx.imageSmoothingEnabled = true;
      targetCtx.imageSmoothingQuality = 'high';
      targetCtx.drawImage(cropState.img, x, y, drawW, drawH);
    }
  };
}

function bindAvatarInputs(cropState, drawPreview, { fileInput, zoomRange, zoomRow, clearBtn }) {
  const loadImageUrl = (src, isNewUpload = false) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      cropState.img = img;
      cropState.zoom = 1;
      cropState.ox = 0;
      cropState.oy = 0;
      cropState.cleared = false;
      if (isNewUpload) cropState.dirtyImage = true;
      if (zoomRange) zoomRange.value = '1';
      if (zoomRow) zoomRow.hidden = !isNewUpload;
      if (clearBtn) clearBtn.hidden = false;
      drawPreview();
    };
    img.onerror = () => {
      if (isNewUpload) toast(t('web.avatars.err_read_image'), true);
      else drawPreview();
    };
    img.src = src;
  };

  if (cropState.src) loadImageUrl(cropState.src, false);
  else drawPreview();

  fileInput?.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => loadImageUrl(String(reader.result || ''), true);
    reader.onerror = () => toast(t('web.avatars.err_read_image'), true);
    reader.readAsDataURL(file);
  });

  clearBtn?.addEventListener('click', () => {
    cropState.img = null;
    cropState.cleared = true;
    cropState.dirtyImage = false;
    if (zoomRow) zoomRow.hidden = true;
    clearBtn.hidden = true;
    drawPreview();
  });

  zoomRange?.addEventListener('input', () => {
    cropState.zoom = Number(zoomRange.value) || 1;
    cropState.dirtyImage = true;
    drawPreview();
  });
}

function bindCropDrag(stage, cropState, drawPreview) {
  stage?.addEventListener('pointerdown', e => {
    if (!cropState.img || cropState.cleared || !cropState.dirtyImage) return;
    cropState.dragging = true;
    cropState.startX = e.clientX;
    cropState.startY = e.clientY;
    cropState.startOx = cropState.ox;
    cropState.startOy = cropState.oy;
    stage.setPointerCapture(e.pointerId);
  });
  stage?.addEventListener('pointermove', e => {
    if (!cropState.dragging) return;
    cropState.ox = cropState.startOx + (e.clientX - cropState.startX);
    cropState.oy = cropState.startOy + (e.clientY - cropState.startY);
    drawPreview();
  });
  const endDrag = () => { cropState.dragging = false; };
  stage?.addEventListener('pointerup', endDrag);
  stage?.addEventListener('pointercancel', endDrag);
}

function bindProfileSubmit({ modal, content, form, identity, cropState, drawPreview }) {
  form.onsubmit = async event => {
    event.preventDefault();
    if (ui.userProfileSaving) return;
    const displayName = String(form.elements.displayName?.value || '').trim();
    if (displayName.length < 1 || displayName.length > 24) {
      toast(t('web.profile.err_name_length'), true);
      return;
    }
    const saveBtn = $('#profile-editor-save', content);
    ui.userProfileSaving = true;
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = t('common.saving'); }
    try {
      const signedIn = Boolean(window.SummonHub?.state?.authenticated);
      if (!identity.hasCustomName || displayName !== identity.name) {
        if (signedIn) await window.SummonHub.updateProfile(displayName);
        else state.userProfile = await api('/api/user-profile', 'PUT', { displayName });
      }
      if (cropState.cleared && identity.hasServerAvatar) {
        if (signedIn) await window.SummonHub.clearAvatar();
        else state.userProfile = await api('/api/user-profile/avatar', 'DELETE', {});
      } else if (cropState.dirtyImage && cropState.img) {
        const exportCanvas = document.createElement('canvas');
        exportCanvas.width = 512;
        exportCanvas.height = 512;
        const exportCtx = exportCanvas.getContext('2d');
        drawPreview(exportCtx, 512);
        const dataUrl = exportCanvas.toDataURL('image/jpeg', 0.92);
        if (signedIn) await window.SummonHub.uploadAvatar(dataUrl);
        else state.userProfile = await api('/api/user-profile/avatar', 'PUT', { dataUrl });
      }
      if (signedIn) {
        const fresh = await api('/api/user-profile').catch(() => null);
        if (fresh) state.userProfile = fresh;
      }
      saveLocalProfile({ localAccepted: true });
      ui.lastSidebarHtml = null;
      ui.lastMainHtml = null;
      await closeModal(modal);
      render();
      refreshOpenSettingsBody();
      toast(signedIn ? t('web.profile.saved_cloud') : t('web.profile.saved_local'));
    } catch (error) {
      toast(userProfileErrorMessage(error, t('web.profile.err_save_failed')), true);
    } finally {
      ui.userProfileSaving = false;
      if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = t('web.profile.save_button'); }
    }
  };
}

export function openUserProfileModal() {
  const modal = $('#modal'), content = $('#modal-content');
  if (!modal || !content) return;
  const identity = ownerIdentity();
  const cropState = {
    img: null,
    src: identity.customAvatar || '',
    zoom: 1,
    ox: 0,
    oy: 0,
    dirtyImage: false,
    cleared: false,
    dragging: false,
    startX: 0,
    startY: 0,
    startOx: 0,
    startOy: 0,
  };
  modal.classList.remove('settings-modal', 'create-bot-modal');
  content.innerHTML = profileEditorHtml(identity);

  const canvas = $('#profile-crop-canvas', content);
  const ctx = canvas?.getContext('2d');
  const stage = $('#profile-crop-stage', content);
  const zoomRow = $('#profile-zoom-row', content);
  const zoomRange = $('#profile-zoom-range', content);
  const fileInput = $('#profile-avatar-file', content);
  const clearBtn = $('#profile-avatar-clear', content);
  const form = $('#profile-editor-form', content);
  const drawPreview = createProfilePreview(cropState, ctx, $('#profile-default-avatar', content));
  bindAvatarInputs(cropState, drawPreview, { fileInput, zoomRange, zoomRow, clearBtn });
  bindCropDrag(stage, cropState, drawPreview);
  bindProfileSubmit({ modal, content, form, identity, cropState, drawPreview });
  showModal(modal);
}
