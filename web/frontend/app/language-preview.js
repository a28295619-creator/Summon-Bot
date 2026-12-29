import { renderChatHeaderInnerHtml } from './chat.js';
import { refreshOpenSettingsBody, render, renderTopbar, toast } from './commands.js';
import { renderHomeEntryRow } from './conversation-list.js';
import { $, esc, icon } from './dom.js';
import {
  bumpLanguageRequestGeneration, commitFrozenPersonalLanguagePack, i18nState, languageCommitLocked, languageReloadRequired,
  isValidPackSource, languageDisplayName, normalizeBcp47Tag, onI18nChange, removePersonalLanguagePack,
  resolveCurrentAccountScope, selectBuiltinLanguage, selectSystemLanguage, syncLanguageScope, t,
  validateAndFilterPersonalPack, withScopedTranslator,
} from './i18n.js';
import { closeModal, showModal } from './modals.js';
import { scheduleVisibilitySnapshot } from './presence.js';
import { renderDisplaySettings } from './settings.js';
import { activeNodeId, ui } from './state.js';

import {
  GLOBE_SYMBOL, extractUiPackAttachmentMeta, isUiPackAttachment, renderLanguageSettingsCard, renderQuickLanguageSelect,
} from './language-controls.js';

let previewTicket = 0;
let previewAbortController = null;
let frozenPreview = null;
let previewCommitting = false;
let previewResult = null;

function releasePreviewCoverage() {
  const wasCovered = Boolean(ui.languagePreviewCovered);
  ui.languagePreviewCovered = false;
  if (wasCovered && ui.view === 'chat' && ui.roomId) {
    scheduleVisibilitySnapshot(ui.roomId);
  }
}

function setCommitLocked(locked) {
  const modal = $('#modal');
  if (!modal?.classList?.contains('lang-preview-modal')) return;
  for (const button of modal.querySelectorAll('[data-action="cancel-language-pack"]')) {
    button.disabled = locked;
  }
}

export function cancelLanguagePreview({ closeDialog = false } = {}) {
  if (languageCommitLocked()) return false;
  if (previewAbortController || frozenPreview) bumpLanguageRequestGeneration();
  const closingTicket = ++previewTicket;
  previewCommitting = false;
  frozenPreview = null;
  if (previewAbortController) {
    try { previewAbortController.abort(); } catch {}
    previewAbortController = null;
  }
  const modal = $('#modal');
  if (closeDialog && modal?.open && modal.classList.contains('lang-preview-modal')) {
    modal.classList.remove('lang-preview-modal');
    void closeModal(modal, { suppressReturn: false }).finally(() => {
      if (closingTicket === previewTicket && !modal.open) releasePreviewCoverage();
    });
    return;
  } else if (modal) {
    modal.classList.remove('lang-preview-modal');
  }
  releasePreviewCoverage();
}

function renderPreviewModalLoading(targetLocale) {
  const label = languageDisplayName(targetLocale);
  return `<div class="modal-header">
      <div><h2>${GLOBE_SYMBOL} ${esc(t('protect.preview.title', { language: label }))}</h2></div>
      <button type="button" class="icon-button" data-action="cancel-language-pack" aria-label="${esc(t('protect.preview.cancel'))}">${icon('close', 17)}</button>
    </div>
    <div class="modal-form lang-preview-body" role="region" aria-label="${esc(t('protect.preview.a11y_dialog'))}">
      <div class="lang-preview-loading">
        <span class="loading-ring"></span>
        <p>${esc(t('web.lang.pack_loading'))}</p>
      </div>
      <div class="modal-footer">
        <button type="button" class="secondary-button" data-action="cancel-language-pack">${esc(t('protect.preview.cancel'))}</button>
      </div>
    </div>`;
}

function renderPreviewModalError(targetLocale, errorMessage) {
  const label = languageDisplayName(targetLocale);
  return `<div class="modal-header">
      <div><h2>${GLOBE_SYMBOL} ${esc(t('protect.preview.title', { language: label }))}</h2></div>
      <button type="button" class="icon-button" data-action="cancel-language-pack" aria-label="${esc(t('protect.preview.cancel'))}">${icon('close', 17)}</button>
    </div>
    <div class="modal-form lang-preview-body" role="region" aria-label="${esc(t('protect.preview.a11y_dialog'))}">
      <div class="form-error" role="alert" style="display:block">${esc(errorMessage)}</div>
      <div class="modal-footer">
        <button type="button" class="secondary-button" data-action="cancel-language-pack">${esc(t('protect.preview.cancel'))}</button>
      </div>
    </div>`;
}

function buildPreviewSampleHtml(staged) {
  return withScopedTranslator(staged, () => {
    const samplePrimaryRoom = {
      id: '__sample_room_1__',
      name: t('lang.preview_sample.room_primary'),
      members: [],
      mode: 'group',
      pending_prompt: null,
    };
    const sampleSecondaryRoom = {
      id: '__sample_room_2__',
      name: t('lang.preview_sample.room_secondary'),
      members: [],
      mode: 'group',
      pending_prompt: { kind: 'choice' },
    };
    const row1 = renderHomeEntryRow({
      key: 'room:__sample_room_1__',
      kind: 'room',
      id: samplePrimaryRoom.id,
      nodeId: '',
      nodeName: '',
      room: samplePrimaryRoom,
      roomId: samplePrimaryRoom.id,
      archived: false,
      shelved: false,
      isFocus: false,
      shelfPolicy: 'auto',
      isHub: false,
      title: samplePrimaryRoom.name,
      preview: t('lang.preview_sample.room_primary_msg'),
      running: true,
      selected: true,
    }, { sample: true });
    const row2 = renderHomeEntryRow({
      key: 'room:__sample_room_2__',
      kind: 'room',
      id: sampleSecondaryRoom.id,
      nodeId: '',
      nodeName: '',
      room: sampleSecondaryRoom,
      roomId: sampleSecondaryRoom.id,
      archived: false,
      shelved: false,
      isFocus: true,
      shelfPolicy: 'auto',
      isHub: false,
      title: sampleSecondaryRoom.name,
      preview: t('room.start_chat'),
      running: false,
      selected: false,
    }, { sample: true });
    const headerHtml = renderChatHeaderInnerHtml({
      room: samplePrimaryRoom,
      title: samplePrimaryRoom.name,
      archived: false,
      members: [{ id: 'summon', name: 'Summon' }, { id: 'sample-helper', name: 'Bot' }],
      bot: null,
      liveWork: {
        headerText: t('activity.running', { count: 2 }),
        startedAt: Date.now() - 42000,
        elapsedMs: 42000,
        hasWaitingInput: false,
        isQuiet: false,
      },
      isHub: false,
      isGroup: true,
      workingBotIds: new Set(['summon']),
      activeHubFilter: 'all',
      guide: '',
      includeCanvasControls: false,
      sample: true,
    });
    const displaySettingsHtml = renderDisplaySettings({ idPrefix: 'lang-preview-' });

    return `<div class="lang-preview-section">
        <h4 class="lang-preview-section-label">${esc(t('web.lang.preview_section_list'))}</h4>
        <div class="lang-preview-card lang-preview-list">${row1}${row2}</div>
      </div>
      <div class="lang-preview-section">
        <h4 class="lang-preview-section-label">${esc(t('web.lang.preview_section_header'))}</h4>
        <div class="lang-preview-card floating-header lang-preview-header">${headerHtml}</div>
      </div>
      <div class="lang-preview-section">
        <h4 class="lang-preview-section-label">${esc(t('web.lang.preview_section_settings'))}</h4>
        <div class="lang-preview-card lang-preview-settings">${displaySettingsHtml}</div>
      </div>`;
  });
}

function renderPreviewModalStaged(staged, errorMessage = '') {
  const label = languageDisplayName(staged.locale);
  const countNotice = staged.fallbackEnglishCount > 0
    ? t('protect.preview.fallback_count', { count: staged.fallbackEnglishCount })
    : t('protect.preview.all_ready', { count: staged.adoptedCount });
  const sampleHtml = buildPreviewSampleHtml(staged);

  return `<div class="modal-header">
      <div>
        <h2>${GLOBE_SYMBOL} ${esc(t('protect.preview.title', { language: label }))}</h2>
        <p>${esc(t('protect.preview.sample_notice'))}</p>
      </div>
      <button type="button" class="icon-button" data-action="cancel-language-pack" aria-label="${esc(t('protect.preview.cancel'))}">${icon('close', 17)}</button>
    </div>
    <div class="modal-form lang-preview-body" role="region" aria-label="${esc(t('protect.preview.a11y_dialog'))}">
      <div class="lang-preview-meta-banner ${staged.fallbackEnglishCount > 0 ? 'has-fallback' : 'is-complete'}">
        <span>${esc(countNotice)}</span>
        <small>${esc(staged.locale)} · ${esc(t('web.lang.pack_revision_meta', { revision: staged.source.revision }))}</small>
      </div>
      <div class="lang-preview-stage" tabindex="0"><div class="lang-preview-samples" inert aria-disabled="true">${sampleHtml}</div></div>
      ${errorMessage ? `<div class="form-error" role="alert" style="display:block">${esc(errorMessage)}</div>` : ''}
      <div class="modal-footer">
        <button type="button" class="secondary-button" data-action="cancel-language-pack" ${languageCommitLocked() ? 'disabled' : ''}>${esc(t('protect.preview.cancel'))}</button>
        <button type="button" class="primary-button" data-action="confirm-language-pack" ${previewCommitting ? 'disabled' : ''}>${esc(previewCommitting ? t('web.lang.pack_applying') : t('protect.preview.use_on_device'))}</button>
      </div>
    </div>`;
}

function mountPreviewDialogContent(html) {
  const modal = $('#modal');
  if (!modal) return;
  modal.classList.remove('create-bot-modal', 'settings-modal', 'field-modal');
  modal.classList.add('lang-preview-modal');
  ui.menu = null;
  renderTopbar();
  const content = $('#modal-content');
  if (content) {
    content.innerHTML = html;
    const zoomRange = $('#lang-preview-display-zoom', content);
    const zoomOut = $('#lang-preview-display-zoom-value', content);
    if (zoomRange) zoomRange.value = '100';
    if (zoomOut) zoomOut.textContent = '100%';
    const fontRange = $('#lang-preview-display-font', content);
    const fontOut = $('#lang-preview-display-font-value', content);
    if (fontRange) fontRange.value = '100';
    if (fontOut) fontOut.textContent = '100%';
    window.SummonAvatars?.hydrate?.(content);
  }
  if (!modal.open) showModal(modal);
}

export async function openLanguagePackPreview(dataset = {}) {
  if (languageCommitLocked()) return;
  dataset = Object.freeze({ ...dataset });
  const resolvedScope = resolveCurrentAccountScope();
  const currentNode = activeNodeId() || '';
  const opening = ++previewTicket;
  await syncLanguageScope(resolvedScope, currentNode);
  if (opening !== previewTicket || resolvedScope !== i18nState.scope || currentNode !== i18nState.activeNodeId
    || resolvedScope !== resolveCurrentAccountScope() || currentNode !== (activeNodeId() || '')) return;
  if (languageReloadRequired()) {
    toast(t('web.lang.error_reload'), true);
    return;
  }

  if (!i18nState.scope) {
    toast(t('web.lang.error_unauthenticated'), true);
    return;
  }

  if (!dataset.accountId || dataset.accountId !== resolvedScope) {
    toast(t('web.lang.error_stale_context'), true);
    return;
  }
  const roomId = String(dataset.roomId || '').trim();
  const originNodeId = String(dataset.nodeId || '').trim();
  const requiresNodeId = Boolean(window.SummonLite?.isLite || window.SummonHub?.state?.mode === 'hub');
  if (requiresNodeId && (!originNodeId || !window.SummonHub?.apiPath)) {
    toast(t('web.lang.error_invalid_source'), true);
    return;
  }

  const revision = Number(dataset.revision);
  const catalog = Number(dataset.packCatalog);
  const expectedMeta = {
    format: 1,
    version: typeof dataset.packVersion === 'string' ? dataset.packVersion.trim() : '',
    locale: normalizeBcp47Tag(dataset.packLocale) || '',
    catalog,
  };
  const source = Object.freeze({
    accountId: i18nState.scope,
    nodeId: originNodeId,
    roomId,
    messageId: typeof dataset.messageId === 'string' ? dataset.messageId.trim() : '',
    fileId: typeof dataset.fileId === 'string' ? dataset.fileId.trim() : '',
    revision,
  });

  if (
    !isValidPackSource(source, i18nState.scope)
    || source.nodeId !== currentNode
    || !expectedMeta.version
    || !expectedMeta.locale
    || !Number.isSafeInteger(expectedMeta.catalog)
    || expectedMeta.catalog < 1
  ) {
    toast(t('web.lang.error_invalid_source'), true);
    return;
  }

  cancelLanguagePreview({ closeDialog: false });
  ui.languagePreviewCovered = true;
  previewTicket += 1;
  const ticket = previewTicket;
  const expectedScope = i18nState.scope;
  const expectedNodeId = i18nState.activeNodeId;
  const expectedEpoch = i18nState.epoch;
  const expectedGeneration = i18nState.requestGeneration;
  const controller = new AbortController();
  previewAbortController = controller;

  mountPreviewDialogContent(renderPreviewModalLoading(expectedMeta.locale));

  const downloadPath = `/api/files/${encodeURIComponent(source.fileId)}/download?revision=${encodeURIComponent(String(source.revision))}`
    + `&ui_pack_room_id=${encodeURIComponent(source.roomId)}&ui_pack_message_id=${encodeURIComponent(source.messageId)}`;
  const direct = !requiresNodeId && (!source.nodeId || source.nodeId === window.SummonHub?.state?.localNodeId
    || window.SummonHub?.nodeById?.(source.nodeId)?.isLocal);
  const downloadUrl = !direct && source.nodeId && window.SummonHub?.apiPath
    ? window.SummonHub.apiPath(downloadPath, source.nodeId)
    : downloadPath;

  try {
    const response = await fetch(downloadUrl, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
      redirect: 'error',
      cache: 'no-store',
    });
    if (
      controller.signal.aborted
      || ticket !== previewTicket
      || resolveCurrentAccountScope() !== expectedScope
      || (activeNodeId() || '') !== expectedNodeId
      || i18nState.scope !== expectedScope
      || i18nState.activeNodeId !== expectedNodeId
      || i18nState.epoch !== expectedEpoch
      || i18nState.requestGeneration !== expectedGeneration
    ) {
      return;
    }
    if (!response.ok) {
      const msg = response.status === 401
        ? t('web.lang.error_unauthenticated')
        : t('web.lang.error_download_failed');
      mountPreviewDialogContent(renderPreviewModalError(expectedMeta.locale, msg));
      return;
    }
    const rawText = new TextDecoder('utf-8', { fatal: true }).decode(await response.arrayBuffer());
    if (
      controller.signal.aborted
      || ticket !== previewTicket
      || resolveCurrentAccountScope() !== expectedScope
      || (activeNodeId() || '') !== expectedNodeId
      || i18nState.scope !== expectedScope
      || i18nState.activeNodeId !== expectedNodeId
      || i18nState.epoch !== expectedEpoch
      || i18nState.requestGeneration !== expectedGeneration
    ) {
      return;
    }

    let checked;
    try {
      checked = validateAndFilterPersonalPack(rawText, expectedMeta);
    } catch (err) {
      const msg = err?.code === 'empty_entries'
        ? t('web.lang.error_empty_entries')
        : t('web.lang.error_invalid_pack');
      mountPreviewDialogContent(renderPreviewModalError(expectedMeta.locale, msg));
      return;
    }

    frozenPreview = Object.freeze({
      ticket,
      generation: expectedGeneration,
      expectedEpoch,
      expectedScope,
      expectedNodeId,
      source: Object.freeze({ ...source }),
      mode: 'personal',
      locale: checked.locale,
      version: checked.version,
      catalog: checked.catalog,
      rawData: checked.data,
      adoptedEntries: checked.adoptedEntries,
      adoptedCount: checked.adoptedCount,
      fallbackEnglishCount: checked.fallbackEnglishCount,
      totalOrdinaryCount: checked.totalOrdinaryCount,
    });
    mountPreviewDialogContent(renderPreviewModalStaged(frozenPreview));
  } catch (err) {
    if (controller.signal.aborted || ticket !== previewTicket || i18nState.requestGeneration !== expectedGeneration
      || resolveCurrentAccountScope() !== expectedScope || (activeNodeId() || '') !== expectedNodeId) return;
    mountPreviewDialogContent(renderPreviewModalError(expectedMeta.locale, t('web.lang.error_download_failed')));
  } finally {
    if (previewAbortController === controller) {
      previewAbortController = null;
    }
  }
}

export async function confirmLanguagePackPreview() {
  if (!frozenPreview || previewCommitting) return;
  const staged = frozenPreview;
  if (resolveCurrentAccountScope() !== staged.expectedScope || (activeNodeId() || '') !== staged.expectedNodeId
      || window.SummonLiteScope?.isFreezing?.()) {
    cancelLanguagePreview({ closeDialog: true });
    toast(t('web.lang.error_stale_context'), true);
    return;
  }
  previewCommitting = true;
  let finish;
  const result = new Promise(resolve => { finish = resolve; });
  previewResult = result;
  try {
    mountPreviewDialogContent(renderPreviewModalStaged(staged));
    const saved = await commitFrozenPersonalLanguagePack(staged);
    if (frozenPreview !== staged || previewTicket !== staged.ticket) return;
    if (!saved) {
      cancelLanguagePreview({ closeDialog: true });
      return;
    }
    const enabledName = languageDisplayName(staged.locale);
    cancelLanguagePreview({ closeDialog: true });
    toast(t('web.lang.pack_enabled_toast', { language: enabledName }));
  } catch (err) {
    if (frozenPreview !== staged || previewTicket !== staged.ticket) return;
    previewCommitting = false;
    if (err?.code === 'epoch_conflict') {
      cancelLanguagePreview({ closeDialog: true });
      toast(err.message, true);
    } else if (err?.code === 'save_failed') {
      frozenPreview = Object.freeze({ ...staged, generation: i18nState.requestGeneration });
      mountPreviewDialogContent(renderPreviewModalStaged(frozenPreview, err.message));
    } else {
      frozenPreview = null;
      const message = err?.message || t('web.lang.error_unconfirmed');
      mountPreviewDialogContent(renderPreviewModalError(staged.locale, message));
      if (err?.code === 'unconfirmed') toast(message, true);
    }
  } finally {
    if (previewResult === result) previewResult = null;
    finish();
  }
}

export const languageActions = {
  async 'lang-select-system'() {
    cancelLanguagePreview({ closeDialog: false });
    try {
      await selectSystemLanguage();
    } catch (error) {
      toast(error.message || t('web.lang.error_save_failed'), true);
    }
  },
  async 'lang-select-builtin'({ element }) {
    const locale = element?.dataset?.locale || '';
    if (!locale) return;
    cancelLanguagePreview({ closeDialog: false });
    try {
      await selectBuiltinLanguage(locale);
    } catch (error) {
      toast(error.message || t('web.lang.error_save_failed'), true);
    }
  },
  async 'lang-remove-pack'() {
    cancelLanguagePreview({ closeDialog: false });
    try {
      if (await removePersonalLanguagePack()) toast(t('web.lang.pack_removed_toast'));
    } catch (error) {
      toast(error.message || t('web.lang.error_save_failed'), true);
    }
  },
  'preview-language-pack'({ element }) {
    return openLanguagePackPreview(element?.dataset || {});
  },
  'confirm-language-pack'() {
    return confirmLanguagePackPreview();
  },
  'cancel-language-pack'() {
    cancelLanguagePreview({ closeDialog: true });
  },
};

function syncQuickLanguageSelects() {
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return;
  const bannerSlot = document.querySelector('[data-connection-lang]');
  if (bannerSlot) {
    bannerSlot.innerHTML = renderQuickLanguageSelect({ className: 'connection-lang-select' });
  }
}

export function installLanguageUI() {
  syncQuickLanguageSelects();

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('change', event => {
      const select = event.target?.closest?.('[data-lang-quick-select]');
      if (!select) return;
      const val = select.value;
      if (val === '__personal__') return;
      const failed = error => {
        select.value = i18nState.mode === 'personal' ? '__personal__' : i18nState.mode === 'system' ? 'system' : i18nState.locale;
        toast(error.message || t('web.lang.error_save_failed'), true);
      };
      cancelLanguagePreview({ closeDialog: false });
      if (val === 'system') {
        void selectSystemLanguage().catch(failed);
      } else if (val === '__remove_personal__') {
        void removePersonalLanguagePack()
          .then(removed => { if (removed) toast(t('web.lang.pack_removed_toast')); })
          .catch(failed);
      } else {
        void selectBuiltinLanguage(val).catch(failed);
      }
    });

    document.addEventListener('close', event => {
      if (event.target?.id === 'modal' && !event.target.open && ui.languagePreviewCovered) {
        cancelLanguagePreview({ closeDialog: false });
      }
    }, true);
  }

  onI18nChange(() => {
    if (ui.languagePreviewCovered && !previewCommitting) cancelLanguagePreview({ closeDialog: true });
    ui.lastSidebarHtml = null;
    ui.lastMainHtml = null;
    syncQuickLanguageSelects();
    render({ languageOnly: true });
    refreshOpenSettingsBody(true, true);
    window.SummonHub?.refreshLanguage?.();
    window.SummonOnboarding?.refreshLanguage?.();
  });
}

globalThis.SummonLanguageUI = {
  renderQuickLanguageSelect,
  renderLanguageSettingsCard,
  openLanguagePackPreview,
  setCommitLocked,
  previewResult: () => previewResult,
  cancelLanguagePreview,
  extractUiPackAttachmentMeta,
  isUiPackAttachment,
};
