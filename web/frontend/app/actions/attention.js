import { loadFieldOverview, mandateActions, openFieldPanel } from '../attention.js';
import { api, scheduleRefresh, toast } from '../commands.js';
import { $ } from '../dom.js';
import { t } from '../i18n.js';
import { closeModal } from '../modals.js';
import { selectRoom } from '../navigation.js';
import { state } from '../state.js';

export const attentionActions = {
  'open-field-panel'() { return openFieldPanel(); },
  'refresh-field-panel'() { return loadFieldOverview(); },
  async 'dismiss-field-tension'({ element }) {
    const id = element.dataset.id;
    const rev = element.dataset.revision ? Number(element.dataset.revision) : undefined;
    if (!id) return;
    element.disabled = true;
    try {
      await api(`/api/field/tensions/${encodeURIComponent(id)}/dismiss`, 'POST', {
        ...(Number.isSafeInteger(rev) ? { revision: rev } : {}),
        reason: '用户已取消关注',
      });
      toast(t('web.actions.tension_dismissed'));
      await loadFieldOverview({ silent: true });
    } catch (error) {
      toast(error.message || t('error.generic'), true);
    } finally {
      element.disabled = false;
    }
    return;
  },
  async 'cancel-field-action'({ element }) {
    const id = element.dataset.id;
    if (!id) return;
    element.disabled = true;
    try {
      await api(`/api/field/actions/${encodeURIComponent(id)}/cancel`, 'POST', { reason: 'cancelled_by_user' });
      toast(t('web.actions.followup_cancelled'));
      await loadFieldOverview({ silent: true });
    } catch (error) {
      toast(error.message || t('error.generic'), true);
    } finally {
      element.disabled = false;
    }
    return;
  },
  async 'field-idea-action'({ element }) {
    const id = element.dataset.id;
    const ideaAction = element.dataset.ideaAction;
    if (!id || !ideaAction) return;
    element.disabled = true;
    try {
      const res = await api(`/api/field/ideas/${encodeURIComponent(id)}/action`, 'POST', { action: ideaAction });
      if (ideaAction === 'adopt') {
        toast(t('web.actions.idea_dispatched_toast'));
        if (res?.dispatched_room_id) {
          await closeModal($('#modal'), { suppressReturn: true });
          await selectRoom(res.dispatched_room_id);
          return;
        }
      } else if (ideaAction === 'snooze') {
        toast(t('web.actions.idea_snoozed_24h'));
      } else {
        toast(t('web.actions.idea_dismissed'));
      }
      await loadFieldOverview({ silent: true });
    } catch (error) {
      toast(error.message || t('error.generic'), true);
    } finally {
      element.disabled = false;
    }
    return;
  },
  async 'toggle-l4-shadow'({ element }) {
    const nextEnabled = element.dataset.enabled === '1';
    element.disabled = true;
    try {
      const saved = await api('/api/proactive-settings', 'PATCH', { l4_shadow_enabled: nextEnabled });
      state.proactiveSettings = saved;
      toast(nextEnabled ? t('web.actions.l4_shadow_on') : t('web.actions.l4_shadow_off'));
      await loadFieldOverview({ silent: true });
    } catch (error) {
      toast(error.message || t('error.generic'), true);
    } finally {
      element.disabled = false;
    }
    return;
  },
  async 'mandate-action'({ element }) {
    const id = element.dataset.id;
    const mandateAction = element.dataset.mandateAction;
    const ver = element.dataset.version ? Number(element.dataset.version) : undefined;
    if (!id || !Object.hasOwn(mandateActions, mandateAction)) return;
    element.disabled = true;
    try {
      await api(`/api/mandates/${encodeURIComponent(id)}/${encodeURIComponent(mandateAction)}`, 'POST', {
        ...(Number.isSafeInteger(ver) ? { version: ver } : {}),
      });
      toast(t(mandateActions[mandateAction].receipt));
      await loadFieldOverview({ silent: true });
      scheduleRefresh(120);
    } catch {
      toast(t('web.actions.mandate_failed'), true);
    } finally {
      element.disabled = false;
    }
    return;
  },
  async 'jump-field-room'({ element }) {
    const targetRoomId = element.dataset.room;
    if (!targetRoomId) return;
    await closeModal($('#modal'), { suppressReturn: true });
    return selectRoom(targetRoomId);
  },
};
