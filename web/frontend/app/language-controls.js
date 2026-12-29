import { esc } from './dom.js';
import {
  BUILTIN_LOCALES, currentLanguageMode, currentLocale, i18nState, languageDisplayName, normalizeBcp47Tag, t,
} from './i18n.js';

export const GLOBE_SYMBOL = '🌐';

export function extractUiPackAttachmentMeta(item) {
  if (!item || typeof item !== 'object' || item.unavailable) return null;
  const pack = item.ui_pack;
  if (!pack || typeof pack !== 'object' || Array.isArray(pack)) return null;
  if (pack.format !== 1) return null;
  const fileId = typeof item.id === 'string' ? item.id.trim() : '';
  const revision = item.revision;
  const version = typeof pack.version === 'string' ? pack.version.trim() : '';
  const locale = normalizeBcp47Tag(pack.locale);
  const catalog = pack.catalog;
  if (!fileId || !Number.isSafeInteger(revision) || revision < 1) return null;
  if (fileId !== item.id || version !== pack.version || !version || !locale || !Number.isSafeInteger(catalog) || catalog < 1) return null;
  return {
    fileId,
    revision,
    format: 1,
    version,
    locale,
    catalog,
  };
}

export function isUiPackAttachment(item) {
  return Boolean(extractUiPackAttachmentMeta(item));
}

export function renderQuickLanguageSelect({ className = '' } = {}) {
  const mode = currentLanguageMode();
  const locale = currentLocale();
  const currentValue = mode === 'builtin' ? locale : mode === 'personal' ? '__personal__' : 'system';
  const personalOption = mode === 'personal'
    ? `<option value="__personal__" selected>${GLOBE_SYMBOL} ${esc(t('protect.lang.personal_active', { language: languageDisplayName(locale) }))}</option>
       <option value="__remove_personal__">${esc(t('protect.lang.remove_pack'))}</option>`
    : '';
  return `<select class="lang-quick-select ${esc(className)}" data-lang-quick-select aria-label="${esc(t('protect.lang.a11y_open'))}">
    <option value="system" ${currentValue === 'system' ? 'selected' : ''}>${GLOBE_SYMBOL} ${esc(t('protect.lang.follow_system'))}</option>
    ${BUILTIN_LOCALES.map(loc => `<option value="${esc(loc.id)}" ${currentValue === loc.id ? 'selected' : ''}>${GLOBE_SYMBOL} ${esc(loc.nativeName)}</option>`).join('')}
    ${personalOption}
  </select>`;
}

export function renderLanguageSettingsCard() {
  const mode = currentLanguageMode();
  const locale = currentLocale();
  const activeDisplay = languageDisplayName(locale);
  const badgeText = mode === 'personal'
    ? t('protect.lang.personal_badge')
    : mode === 'system'
      ? t('protect.lang.follow_system')
      : activeDisplay;

  const personalNotice = mode === 'personal'
    ? `<div class="settings-row lang-personal-active-row">
        <div class="settings-row-copy">
          <strong>${GLOBE_SYMBOL} ${esc(t('protect.lang.personal_active', { language: activeDisplay }))}</strong>
          <small>${esc(i18nState.fallbackEnglishCount > 0
            ? t('protect.preview.fallback_count', { count: i18nState.fallbackEnglishCount })
            : t('protect.preview.all_ready', { count: i18nState.adoptedEntries.size }))}</small>
        </div>
        <div class="settings-row-actions">
          <button type="button" class="secondary-button small-button" data-action="lang-remove-pack">${esc(t('protect.lang.remove_pack'))}</button>
        </div>
      </div>`
    : '';

  const followLabel = mode === 'system'
    ? t('protect.lang.follow_system_active', { language: activeDisplay })
    : t('protect.lang.follow_system');

  return `<div class="settings-section language-settings">
      <div class="settings-group-head">
        <h3 class="settings-group-label">${GLOBE_SYMBOL} ${esc(t('protect.lang.title'))}</h3>
        <span class="settings-group-badge">${esc(badgeText)}</span>
      </div>
      <div class="settings-card">
        <div class="settings-row settings-row-stack">
          <div class="settings-row-copy">
            <strong>${esc(t('protect.lang.title'))}</strong>
            <small>${esc(t('web.lang.current_desc'))}</small>
          </div>
          <div class="lang-choice-bar" role="group" aria-label="${esc(t('protect.lang.a11y_open'))}">
            <button type="button" class="lang-choice-chip ${mode === 'system' ? 'active' : ''}" data-action="lang-select-system" aria-pressed="${mode === 'system'}">${esc(followLabel)}</button>
            ${BUILTIN_LOCALES.map(loc => {
              const selected = mode === 'builtin' && locale === loc.id;
              return `<button type="button" class="lang-choice-chip ${selected ? 'active' : ''}" data-action="lang-select-builtin" data-locale="${esc(loc.id)}" aria-pressed="${selected}">${esc(loc.nativeName)}</button>`;
            }).join('')}
          </div>
        </div>
        ${personalNotice}
      </div>
    </div>`;
}
