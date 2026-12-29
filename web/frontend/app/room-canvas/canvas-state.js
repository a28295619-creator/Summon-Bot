import { buildLocalizedWorkbenchHtml, WORKBENCH_PREFIX } from './workbench-template.js';
import { builtinSection, currentLocale, resolvedOrdinarySection, t } from '../i18n.js';
import { activeNodeId } from '../state.js';

// In-memory canvas directory cache & live iframe registry per node+room
export const catalogCache = new Map(); // cacheKey -> { checkedAt, loading, files: [{name,path,mtime,size}], history: [{name,path,mtime}], error }
export const activeMounts = new Map(); // cacheKey -> { gen, nodeGen, iframe, port, port2, portTransferred, pendingHtml, mountId, file, timer, controller, roomId, nodeId, loading, ready, failed }
export const viewModeByRoom = new Map(); // cacheKey -> { mode: 'chat'|'canvas', file: string, crashNotice?: string, updateAvailable?: {file,mtime,size} }
export const pendingCanvasSendByRoom = new Map(); // cacheKey -> { id, roomId, nodeId, text, targetBotId, targetName, compact, resolve, reject }

export function cacheKeyOf(roomId, nodeId = activeNodeId()) {
  return `${nodeId || 'local'}::${roomId || ''}`;
}

export function builtinWorkbenchHtml() {
  return buildLocalizedWorkbenchHtml(builtinSection(WORKBENCH_PREFIX));
}

export function collectThemeSnapshot(mount) {
  const dark = document.documentElement.classList.contains('dark');
  const style = getComputedStyle(document.documentElement);
  const pick = name => style.getPropertyValue(name).trim();
  const vars = {};
  for (const name of ['--bg', '--surface', '--ink', '--ink-2', '--muted', '--faint', '--line', '--accent', '--hover']) {
    const val = pick(name);
    if (val) vars[name] = val;
  }
  const theme = { dark, locale: currentLocale(), vars };
  if (mount?.builtinWorkbench && activeMounts.get(cacheKeyOf(mount.roomId, mount.nodeId)) === mount) {
    theme.workbenchStrings = resolvedOrdinarySection(WORKBENCH_PREFIX);
  }
  return theme;
}

export function clearPendingCanvasSend(key, reason = null) {
  const pending = pendingCanvasSendByRoom.get(key);
  if (!pending) return;
  pendingCanvasSendByRoom.delete(key);
  try { pending.reject(new Error(reason ?? t('web.canvas.err_send_cancelled'))); } catch {}
}
