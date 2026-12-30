import { openBotEdit, openCreateBot } from '../avatars.js';
import {
  checkWorkEngine, editWorkspace, kickBotConfirm, openEngineFileModal, openEngineFilesModal, openFileEdit,
} from '../bot-editor.js';
import { api, loadCurrent, openModal, refresh, render, toast } from '../commands.js';
import { $, esc } from '../dom.js';
import { t } from '../i18n.js';
import { navigate, openNewGroupDraft, selectRoom, submitDraftGroupMessage } from '../navigation.js';
import { openReference } from '../references.js';
import { loadOlderMessages, loadRoomExecutionPage, loadSummonDetail } from '../room-data.js';
import { deleteGroup, openRoomEdit, stopCurrentRoom } from '../room-editor.js';
import { loadSettingsTabData } from '../settings.js';
import { NEW_GROUP_SUGGESTIONS, botById, isSummonHubRoom, setListPage, state, ui } from '../state.js';
import { openWakeupEdit, wakeupById, wakeupRequest } from '../wakeups.js';

async function toggleDetailsAction({ action, id }) {
  if (!ui.roomId && action === 'open-bot-details') {
    await navigate('overview');
    return globalThis.SummonCanvasOverview.focusBot(id);
  }
  ui.detailOpen = action === 'open-bot-details' || !ui.detailOpen;
  ui.profileBotId = action === 'open-bot-details' ? id : null;
  ui.detailTab = ui.profileBotId ? 'details' : 'members'; ui.roomFiles = [];
  render(); await loadCurrent(); return render();
}

function openExecutionHistory() {
  ui.detailOpen = true; ui.detailTab = 'executions'; ui.profileBotId = null; ui.openRoomExecution = null;
  return loadRoomExecutionPage(ui.roomId);
}

export const roomActions = {
  async 'back-to-room-details'() { ui.profileBotId = null; ui.detailTab = 'members'; render(); await loadCurrent(); return render(); },
  'select-room'({ element, id }) { return selectRoom(id, element.dataset.nodeId || null); },
  'room-back'() { ui.mobileRoom = false; ui.detailOpen = false; return render(); },
  'new-room'() { return openNewGroupDraft(); },
  'draft-suggestion'({ id }) {
    const item = NEW_GROUP_SUGGESTIONS.find(s => s.id === id);
    if (!item) return;
    return submitDraftGroupMessage(item.prompt);
  },
  'select-draft-workspace'({ id }) {
    if (!id) {
      ui.draftWorkspaceIds = [];
      ui.menu = null;
      return render();
    }
    const list = Array.isArray(ui.draftWorkspaceIds) ? [...ui.draftWorkspaceIds] : [];
    const idx = list.indexOf(id);
    if (idx >= 0) list.splice(idx, 1);
    else list.push(id);
    ui.draftWorkspaceIds = list;
    return render();
  },
  'clear-draft-workspace'() {
    ui.draftWorkspaceIds = [];
    ui.menu = null;
    return render();
  },
  'edit-room'() { return openRoomEdit(); },
  'stop-room'() { return stopCurrentRoom(); },
  'delete-group'() { return deleteGroup(); },
  'older-messages'() { return loadOlderMessages(); },
  'toggle-details': toggleDetailsAction,
  'open-bot-details': toggleDetailsAction,
  'close-details'() { ui.detailOpen = false; ui.profileBotId = null; return render(); },
  'room-execution-history': openExecutionHistory,
  'more-room-executions'() { return loadRoomExecutionPage(ui.roomId, true); },
  async 'detail-tab'({ element }) {
    if (element.dataset.tab === 'executions') return openExecutionHistory();
    ui.detailTab = element.dataset.tab;
    render();
    await loadCurrent();
    return render();
  },
};

let editBotRequest = 0;
function editableBot(bot) {
  return bot?.avatar && Number.isSafeInteger(bot.revision) && typeof bot.instructions === 'string';
}

export const botActions = {
  'new-bot'() { return openCreateBot(); },
  async 'edit-bot'({ id, element }) {
    const request = ++editBotRequest;
    const current = () => state.bots.find(bot => bot.id === id);
    const bot = current();
    if (editableBot(bot)) return openBotEdit(bot);
    const { nodeGeneration, navigationSeq } = ui;
    const modalContent = $('#modal-content')?.firstElementChild;
    const detail = await api('/api/bots/' + encodeURIComponent(id));
    if (request !== editBotRequest || nodeGeneration !== ui.nodeGeneration || navigationSeq !== ui.navigationSeq ||
        !element.isConnected || modalContent !== $('#modal-content')?.firstElementChild) return;
    const latest = current();
    if (editableBot(latest) && (!editableBot(detail) || latest.revision >= detail.revision)) return openBotEdit(latest);
    if (detail?.id !== id || !editableBot(detail) || latest?.revision > detail.revision) throw new Error(t('error.not_found'));
    return openBotEdit(detail);
  },
  'kick-bot'({ element, id }) { return kickBotConfirm(botById(id), element.dataset.room); },
};

function addWakeupAction({ element, id }) { return openWakeupEdit(wakeupById(id),element.dataset.room); }

export const resourcesActions = {
  'open-file'({ id }) { return openReference({ kind:'file',id }); },
  async 'open-attachment'({ element }) {
    const url = element?.dataset?.url || '';
    const view = element?.dataset?.view || '';
    const fileId = element?.dataset?.fileId || '';
    const name = element?.dataset?.name || 'file';
    if (window.SummonDesktop?.openAttachment && url) {
      try {
        await window.SummonDesktop.openAttachment({ url, name });
      } catch (error) {
        const message = String(error?.message || '').replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/i, '').trim();
        toast(message || t('web.actions.open_attachment_failed'), true);
      }
      return;
    }
    if (fileId) return openReference({ kind: 'file', id: fileId });
    if (view) { window.open(view, '_blank', 'noopener,noreferrer'); return; }
    if (url) { window.open(url, '_blank', 'noopener,noreferrer'); return; }
    return;
  },
  'add-file'({ element, kind }) { return openFileEdit(null, { kind, id:element.dataset.space }); },
  'add-wakeup': addWakeupAction,
  'edit-wakeup': addWakeupAction,
  async 'toggle-wakeup'({ id }) {
    const item = wakeupById(id);
    if (!item) return;
    await wakeupRequest(item,{ enabled:!item.enabled });
    await refresh();
    if ($('#modal')?.open && $('#modal')?.classList.contains('settings-modal') && ui.settingsTab === 'wakeups') void loadSettingsTabData('wakeups');
    return;
  },
  'delete-wakeup'({ id }) {
    const item = wakeupById(id) || (ui.summonDetail?.upcoming_reminders || []).find(w => w.id === id);
    if (!item) return;
    return openModal(
      t('protect.wakeup.delete.title'),
      '',
      `<p>${esc(t('protect.wakeup.delete.body'))}</p>`,
      async () => {
        await api('/api/wakeups/' + encodeURIComponent(item.id), 'DELETE', { revision: item.revision });
        toast(t('web.actions.wakeup_deleted'));
        await refresh();
        if ($('#modal')?.open && $('#modal')?.classList.contains('settings-modal') && ui.settingsTab === 'wakeups') void loadSettingsTabData('wakeups');
        if (ui.detailOpen && isSummonHubRoom(ui.roomId)) void loadSummonDetail({ silent: true });
      },
      t('protect.wakeup.delete.confirm'),
      { cancelLabel: t('protect.wakeup.delete.cancel'), danger: true },
    );
  },
  async 'more-list'({ element, kind }) {
    const page = ui.listPages[kind], endpoint = element.dataset.endpoint, navigation = ui.navigationSeq;
    if (!page?.next_cursor) return;
    const next = await api(endpoint + (endpoint.includes('?') ? '&cursor=' : '?cursor=') + encodeURIComponent(page.next_cursor));
    if (navigation === ui.navigationSeq && ui.listPages[kind]?.next_cursor === page.next_cursor) { setListPage(kind,next,true); render(); }
    return;
  },
  'check-work-engine'({ id }) { return checkWorkEngine(id); },
  'open-engine-files'({ id }) { return openEngineFilesModal(id); },
  'open-engine-file'({ element }) { return openEngineFileModal(element.dataset.engineId, element.dataset.path); },
  'edit-workspace'({ id }) { return editWorkspace(state.workspaces.find(item => item.id === id)); },
};
