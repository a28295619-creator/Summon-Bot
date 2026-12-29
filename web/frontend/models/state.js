import { currentLocale, t as tr } from '../app/i18n.js';
const view = {
  data: null,
  engines: [],
  discoveredTools: [],
  knownTools: {},
  hostExperience: { content: '', updated_at: null, loaded: false },
  savingExperience: false,
  summary: null,
  chatTab: null, // 'codex' | 'grok' | 'api'
  editor: null,
  acpEditor: null,
  choices: [],
  connModelsCache: {},
  routingDraft: null,
  testResult: null,
  error: '',
  busy: false,
  autoRecommending: false,
  refreshingUsage: false,
  refreshingLocal: false,
  refreshingEngines: false,
  refreshingEngineId: null,
  testingId: null,
  togglingEngineId: null,
  login: null,
  loadedAt: 0,
  quotaId: null,
};

const kinds = { get codex() { return tr('web.model.codex_subscription'); }, get grok() { return tr('web.model.grok_subscription'); }, get api() { return tr('web.model.generic_api'); } };
const roleMeta = [
  { key: 'fast_read', get title() { return tr('web.model.quick_read'); } },
  { key: 'task_observer', get title() { return tr('web.model.task_monitor'); }, optionalFollowFast: true, managedThinking: true },
  { key: 'room_dream', get title() { return tr('web.model.background_memory_organization'); }, optionalFollowFast: true },
  { key: 'conversation', get title() { return tr('web.model.main_chat'); } },
  { key: 'pi_session', get title() { return tr('web.model.independent_pi'); } },
];
const workStyleMeta = [
  { key: 'balanced', get title() { return tr('web.model.balanced'); }, get badge() { return tr('web.model.recommended'); }, get desc() { return tr('web.model.balanced_main_chat_medium_high_standard'); } },
  { key: 'economy', get title() { return tr('web.model.economy'); }, badge: '', get desc() { return tr('web.model.light_chat_reasoning_low_and_balanced'); } },
  { key: 'deep', get title() { return tr('web.model.deep_work'); }, badge: '', get desc() { return tr('web.model.deep_chat_reasoning_high_pi_stays'); } },
];
const tierMeta = [
  { key: 'standard', get title() { return tr('web.model.standard'); }, required: true },
  { key: 'deep', get title() { return tr('web.model.deep'); }, required: false },
  { key: 'fast', get title() { return tr('web.model.light'); }, required: false },
];
const ENGINE_ORDER = ['agy', 'codex', 'opencode', 'claude-code', 'grok-build'];
const ACP_PRESETS = [
  { id: 'gemini', name: 'Gemini CLI (ACP)', command: 'gemini', args: '--acp', env_slots: 'GEMINI_API_KEY', get summary() { return tr('web.model.google_gemini_cli_acp_for_multi'); } },
  { id: 'goose', name: 'Goose (ACP)', command: 'goose', args: 'acp', env_slots: '', get summary() { return tr('web.model.block_goose_cli_acp_for_development'); } },
  { id: 'kiro', name: 'Kiro (ACP)', command: 'kiro-cli', args: 'acp', env_slots: '', get summary() { return tr('web.model.kiro_cli_acp_for_implementation_and'); } },
  { id: 'custom', name: '', command: '', args: 'acp', env_slots: '', summary: '' },
];
const commonThinkingLevels = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const effortOptions = ['', 'low', 'medium', 'high', 'xhigh', 'max'];
const thinkingChoices = (levels, current) => [...new Set(['off', ...(levels ?? commonThinkingLevels), current].filter(Boolean))];
const thinkingLabel = level => level === 'off' ? tr('web.model.thinking_off') : level === '' ? tr('web.model.default') : level;
const formatMoney = balance => {
  if (!balance || !Number.isFinite(balance.amount)) return '';
  try { return new Intl.NumberFormat(currentLocale(), { style: 'currency', currency: balance.currency || 'USD', maximumFractionDigits: 2 }).format(balance.amount); }
  catch { return `${balance.amount.toFixed(2)} ${balance.currency || ''}`; }
};
const resetTime = value => {
  const ms = Date.parse(value); if (!Number.isFinite(ms)) return '';
  const minutes = Math.ceil((ms - Date.now()) / 60000);
  if (minutes <= 0) return tr('web.model.awaiting_update');
  if (minutes < 60) return tr('web.model.minutes', { value: minutes });
  if (minutes < 1440) return tr('web.model.hours', { value: Math.ceil(minutes / 60) });
  return tr('web.model.days', { value: Math.ceil(minutes / 1440) });
};
const balances = usage => [...(usage?.balances || []), ...(usage?.balance ? [usage.balance] : [])];
const percents = usage => (usage?.windows || []).filter(item => typeof item.remainingPercent === 'number' && Number.isFinite(item.remainingPercent));

export {
  ACP_PRESETS, ENGINE_ORDER, balances, commonThinkingLevels, effortOptions, formatMoney, kinds,
  percents, resetTime, roleMeta, thinkingChoices, thinkingLabel, tierMeta, view, workStyleMeta,
};
