const SCOPE_HINT_KEY = 'summon:lang-scope:v1';
const IDB_NAME = 'summon-ui-language-v1';
const IDB_STORE = 'state';
const IDB_KEY = 'store';
const MAX_SCOPE_LEN = 200;
const MAX_ID_LEN = 160;
const MAX_PACK_BYTES = 4 * 1024 * 1024;
const PLACEHOLDER_TOKEN_RE = /^[A-Za-z0-9_]+$/;

export let BUILTIN_LOCALES = [];

export function ensureNoDuplicateJsonKeys(rawText, label = 'JSON') {
  if (typeof rawText !== 'string') {
    throw new Error(`${label}: input must be a UTF-8 string`);
  }
  const src = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;
  const len = src.length;
  let idx = 0;

  const skipWs = () => {
    while (idx < len) {
      const ch = src.charCodeAt(idx);
      if (ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d) idx += 1;
      else break;
    }
  };

  const readString = () => {
    if (src.charCodeAt(idx) !== 0x22) {
      throw new Error(`${label}: expected '"' at offset ${idx}`);
    }
    const start = idx;
    idx += 1;
    while (idx < len) {
      const ch = src.charCodeAt(idx);
      if (ch === 0x22) {
        idx += 1;
        return JSON.parse(src.slice(start, idx));
      }
      if (ch === 0x5c) {
        idx += 1;
        if (idx >= len) throw new Error(`${label}: unterminated escape at offset ${idx}`);
        const esc = src.charCodeAt(idx);
        if (esc === 0x75) {
          if (idx + 4 >= len) throw new Error(`${label}: short unicode escape at offset ${idx}`);
          for (let k = 1; k <= 4; k += 1) {
            const hex = src.charCodeAt(idx + k);
            const ok = (hex >= 0x30 && hex <= 0x39)
              || (hex >= 0x41 && hex <= 0x46)
              || (hex >= 0x61 && hex <= 0x66);
            if (!ok) throw new Error(`${label}: invalid unicode escape at offset ${idx}`);
          }
          idx += 5;
        } else {
          idx += 1;
        }
        continue;
      }
      if (ch < 0x20) {
        throw new Error(`${label}: unescaped control character at offset ${idx}`);
      }
      idx += 1;
    }
    throw new Error(`${label}: unterminated string starting at offset ${start}`);
  };

  const readPrimitive = () => {
    const start = idx;
    while (idx < len) {
      const ch = src.charCodeAt(idx);
      if (
        ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d
        || ch === 0x2c || ch === 0x7d || ch === 0x5d
      ) {
        break;
      }
      idx += 1;
    }
    if (idx === start) throw new Error(`${label}: unexpected token at offset ${idx}`);
    JSON.parse(src.slice(start, idx));
  };

  const readValue = () => {
    skipWs();
    if (idx >= len) throw new Error(`${label}: unexpected end of JSON`);
    const ch = src.charCodeAt(idx);
    if (ch === 0x7b) {
      idx += 1;
      skipWs();
      const seen = new Set();
      if (idx < len && src.charCodeAt(idx) === 0x7d) {
        idx += 1;
        return;
      }
      while (idx < len) {
        skipWs();
        const key = readString();
        if (seen.has(key)) throw new Error(`${label}: duplicate JSON key "${key}"`);
        seen.add(key);
        skipWs();
        if (src.charCodeAt(idx) !== 0x3a) throw new Error(`${label}: expected ':' at offset ${idx}`);
        idx += 1;
        readValue();
        skipWs();
        const sep = src.charCodeAt(idx);
        if (sep === 0x2c) {
          idx += 1;
          continue;
        }
        if (sep === 0x7d) {
          idx += 1;
          return;
        }
        throw new Error(`${label}: expected ',' or '}' at offset ${idx}`);
      }
      throw new Error(`${label}: unterminated object`);
    }
    if (ch === 0x5b) {
      idx += 1;
      skipWs();
      if (idx < len && src.charCodeAt(idx) === 0x5d) {
        idx += 1;
        return;
      }
      while (idx < len) {
        readValue();
        skipWs();
        const sep = src.charCodeAt(idx);
        if (sep === 0x2c) {
          idx += 1;
          continue;
        }
        if (sep === 0x5d) {
          idx += 1;
          return;
        }
        throw new Error(`${label}: expected ',' or ']' at offset ${idx}`);
      }
      throw new Error(`${label}: unterminated array`);
    }
    if (ch === 0x22) {
      readString();
      return;
    }
    readPrimitive();
  };

  readValue();
  skipWs();
  if (idx !== len) throw new Error(`${label}: trailing characters at offset ${idx}`);
  return JSON.parse(src);
}

export function extractPlaceholderCounts(template) {
  if (typeof template !== 'string') return null;
  const counts = new Map();
  for (let i = 0; i < template.length; i += 1) {
    const ch = template[i];
    if (ch === '{') {
      const close = template.indexOf('}', i + 1);
      if (close === -1) return null;
      const token = template.slice(i + 1, close);
      if (!PLACEHOLDER_TOKEN_RE.test(token)) return null;
      counts.set(token, (counts.get(token) || 0) + 1);
      i = close;
    } else if (ch === '}') {
      return null;
    }
  }
  return counts;
}

function sameCounts(a, b) {
  if (!a || !b || a.size !== b.size) return false;
  for (const [k, v] of a) {
    if (b.get(k) !== v) return false;
  }
  return true;
}

export function formatSinglePass(template, args) {
  if (typeof template !== 'string' || !template.includes('{')) {
    return typeof template === 'string' ? template : '';
  }
  const params = args && typeof args === 'object' ? args : {};
  let out = '';
  let idx = 0;
  while (idx < template.length) {
    const open = template.indexOf('{', idx);
    if (open === -1) {
      out += template.slice(idx);
      break;
    }
    out += template.slice(idx, open);
    const close = template.indexOf('}', open + 1);
    if (close !== -1) {
      const token = template.slice(open + 1, close);
      if (PLACEHOLDER_TOKEN_RE.test(token) && Object.hasOwn(params, token) && params[token] !== undefined && params[token] !== null) {
        out += String(params[token]);
        idx = close + 1;
        continue;
      }
    }
    out += '{';
    idx = open + 1;
  }
  return out;
}

export function normalizeBcp47Tag(rawTag) {
  if (typeof rawTag !== 'string') return null;
  const trimmed = rawTag.trim();
  if (!trimmed || trimmed.length > 35) return null;
  const parts = trimmed.replace(/_/g, '-').split('-');
  if (parts.some(part => !part || !/^[A-Za-z0-9]+$/.test(part))) return null;
  const first = parts[0];
  if (!/^[A-Za-z]{2,3}$/.test(first)) return null;
  const out = [first.toLowerCase()];
  let singletonSeen = false;
  for (let i = 1; i < parts.length; i += 1) {
    const p = parts[i];
    if (p.length === 1) {
      singletonSeen = true;
      out.push(p.toLowerCase());
      continue;
    }
    if (singletonSeen) {
      out.push(p.toLowerCase());
    } else if (p.length === 4 && /^[A-Za-z]{4}$/.test(p)) {
      out.push(p[0].toUpperCase() + p.slice(1).toLowerCase());
    } else if ((p.length === 2 && /^[A-Za-z]{2}$/.test(p)) || (p.length === 3 && /^\d{3}$/.test(p))) {
      out.push(p.toUpperCase());
    } else if (p.length >= 4 && p.length <= 8) {
      out.push(p.toLowerCase());
    } else {
      return null;
    }
  }
  const normalized = out.join('-');
  try {
    if (typeof globalThis.Intl?.getCanonicalLocales === 'function') Intl.getCanonicalLocales(normalized);
  } catch { return null; }
  return normalized;
}

export function matchSingleLocaleTag(rawTag) {
  if (typeof rawTag !== 'string') return null;
  const base = rawTag.trim().split(/[.@]/)[0].trim();
  if (!base) return null;
  const parts = base.replace(/_/g, '-').split('-').filter(Boolean);
  if (!parts.length) return null;
  const lang = parts[0].toLowerCase();
  if (lang === 'en') return 'en';
  if (lang === 'ja') return 'ja';
  if (lang === 'ko') return 'ko';
  if (lang !== 'zh') return null;

  let script = null;
  let region = null;
  for (let i = 1; i < parts.length; i += 1) {
    const sub = parts[i];
    if (sub.length === 1) break;
    if (!script && sub.length === 4 && /^[A-Za-z]{4}$/.test(sub)) {
      script = sub.toLowerCase();
      continue;
    }
    if (!region && (/^[A-Za-z]{2}$/.test(sub) || /^\d{3}$/.test(sub))) {
      region = sub.toUpperCase();
    }
  }
  if (script) {
    return script === 'hans' ? 'zh-Hans' : null;
  }
  if (region === 'CN' || region === 'SG' || region === 'MY') {
    return 'zh-Hans';
  }
  return null;
}

export function matchSupportedLocale(preferredList) {
  const list = Array.isArray(preferredList)
    ? preferredList
    : (typeof navigator !== 'undefined'
      ? (Array.isArray(navigator.languages) && navigator.languages.length
        ? navigator.languages
        : (navigator.language ? [navigator.language] : []))
      : []);
  for (const tag of list) {
    const matched = matchSingleLocaleTag(tag);
    if (matched) return matched;
  }
  return 'en';
}

function parseBuiltinLocale(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  for (const item of BUILTIN_LOCALES) {
    if (item.id.toLowerCase() === trimmed.toLowerCase()) return item.id;
  }
  return null;
}

function cleanIdentifier(value, maxLen = MAX_ID_LEN) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed !== value || trimmed.length > maxLen) return null;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return null;
  }
  return value;
}

function cleanScope(rawScope) {
  if (typeof rawScope !== 'string') return '';
  const trimmed = rawScope.trim();
  if (!trimmed || trimmed.length > MAX_SCOPE_LEN) return '';
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return '';
  }
  return trimmed;
}

export function isValidPackSource(source, expectedAccountId = null) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return false;
  const accountId = cleanIdentifier(source.accountId, MAX_SCOPE_LEN);
  if (!accountId) return false;
  if (expectedAccountId !== null && accountId !== expectedAccountId) return false;
  const nodeIdRaw = source.nodeId ?? '';
  if (typeof nodeIdRaw !== 'string') return false;
  if (nodeIdRaw !== '' && !cleanIdentifier(nodeIdRaw, MAX_ID_LEN)) return false;
  if (!cleanIdentifier(source.roomId, MAX_ID_LEN)) return false;
  if (!cleanIdentifier(source.messageId, MAX_ID_LEN)) return false;
  if (!cleanIdentifier(source.fileId, MAX_ID_LEN)) return false;
  if (!Number.isSafeInteger(source.revision) || source.revision < 1) return false;
  return true;
}

const catalogState = {
  catalogVersion: 1,
  meta: null,
  entries: new Map(),
  protectedGroups: new Map(),
  ordinaryKeys: [],
};

function installCatalogFromRaw({ rawMeta, rawTables }) {
  const meta = ensureNoDuplicateJsonKeys(rawMeta, 'meta.json');
  const tables = meta.tables.map(({ file }, index) => ensureNoDuplicateJsonKeys(rawTables[index], file));
  BUILTIN_LOCALES = Object.freeze(meta.locales.map(locale => Object.freeze({ ...locale })));
  catalogState.meta = meta;
  catalogState.catalogVersion = Number.isInteger(meta?.catalog) ? meta.catalog : 1;
  catalogState.entries.clear();
  catalogState.protectedGroups.clear();
  catalogState.ordinaryKeys = [];

  const groupByKey = new Map();
  if (meta?.protectedGroups && typeof meta.protectedGroups === 'object') {
    for (const [groupId, def] of Object.entries(meta.protectedGroups)) {
      const list = Array.isArray(def?.keys) ? [...def.keys] : [];
      catalogState.protectedGroups.set(groupId, list);
      for (const k of list) groupByKey.set(k, groupId);
    }
  }

  for (const table of tables) {
    if (!table || typeof table !== 'object') continue;
    for (const [key, entry] of Object.entries(table)) {
      if (!entry || typeof entry !== 'object') continue;
      const rev = Number.isInteger(entry.rev) && entry.rev >= 1 ? entry.rev : 1;
      const args = Array.isArray(entry.args) ? [...new Set(entry.args)] : [];
      const explicitGroup = typeof entry.protected === 'string' && entry.protected.trim()
        ? entry.protected.trim()
        : null;
      const protectedGroup = explicitGroup || groupByKey.get(key) || null;
      if (protectedGroup) {
        let groupKeys = catalogState.protectedGroups.get(protectedGroup);
        if (!groupKeys) {
          groupKeys = [];
          catalogState.protectedGroups.set(protectedGroup, groupKeys);
        }
        if (!groupKeys.includes(key)) groupKeys.push(key);
      } else {
        catalogState.ordinaryKeys.push(key);
      }
      const texts = {};
      for (const loc of BUILTIN_LOCALES) {
        if (typeof entry[loc.id] === 'string' && entry[loc.id].length > 0) {
          texts[loc.id] = entry[loc.id];
        }
      }
      const argCounts = extractPlaceholderCounts(texts.en || '') || new Map(args.map(a => [a, 1]));
      catalogState.entries.set(key, {
        key,
        rev,
        args,
        argCounts,
        protectedGroup,
        texts,
      });
    }
  }
}

function isProtectedGroupComplete(groupId, builtinLocale) {
  const keys = catalogState.protectedGroups.get(groupId);
  if (!keys || !keys.length) return false;
  for (const key of keys) {
    const entry = catalogState.entries.get(key);
    if (!entry || !entry.texts[builtinLocale]) return false;
  }
  return true;
}

export function validateAndFilterPersonalPack(rawInput, expectedAttachmentMeta = null) {
  let data;
  if (typeof rawInput === 'string') {
    if (new TextEncoder().encode(rawInput).byteLength > MAX_PACK_BYTES) {
      const err = new Error('Language pack exceeds size limit');
      err.code = 'invalid_pack';
      throw err;
    }
    try {
      data = ensureNoDuplicateJsonKeys(rawInput, 'ui_pack');
    } catch (cause) {
      const err = new Error(cause?.message || 'Invalid JSON');
      err.code = 'invalid_pack';
      throw err;
    }
  } else if (rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)) {
    data = structuredClone(rawInput);
  } else {
    const err = new Error('Invalid language pack payload');
    err.code = 'invalid_pack';
    throw err;
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    const err = new Error('Language pack root must be an object');
    err.code = 'invalid_pack';
    throw err;
  }
  if (data.format !== 1) {
    const err = new Error('Unsupported language pack format');
    err.code = 'invalid_pack';
    throw err;
  }
  const version = cleanIdentifier(data.version, MAX_ID_LEN);
  const locale = normalizeBcp47Tag(data.locale);
  const catalog = data.catalog;
  if (!version || !locale || !Number.isSafeInteger(catalog) || catalog < 1) {
    const err = new Error('Invalid language pack header');
    err.code = 'invalid_pack';
    throw err;
  }

  if (expectedAttachmentMeta) {
    const expLocale = normalizeBcp47Tag(expectedAttachmentMeta.locale);
    if (
      expectedAttachmentMeta.format !== 1
      || expectedAttachmentMeta.version !== version
      || expectedAttachmentMeta.catalog !== catalog
      || expLocale !== locale
    ) {
      const err = new Error('Language pack header does not match attachment record');
      err.code = 'invalid_pack';
      throw err;
    }
  }

  const rawEntries = data.entries;
  if (!rawEntries || typeof rawEntries !== 'object' || Array.isArray(rawEntries)) {
    const err = new Error('Language pack entries must be an object');
    err.code = 'invalid_pack';
    throw err;
  }

  const rawEntryKeys = Object.keys(rawEntries);
  if (rawEntryKeys.length === 0) {
    const err = new Error('Language pack has no entries');
    err.code = 'empty_entries';
    throw err;
  }

  const adoptedEntries = new Map();
  for (const [key, item] of Object.entries(rawEntries)) {
    if (!cleanIdentifier(key, MAX_ID_LEN)) {
      const err = new Error(`Invalid entry key "${key}"`);
      err.code = 'invalid_pack';
      throw err;
    }
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      const err = new Error(`Invalid entry object for "${key}"`);
      err.code = 'invalid_pack';
      throw err;
    }
    if (!Number.isInteger(item.rev) || item.rev < 1 || typeof item.text !== 'string') {
      const err = new Error(`Invalid entry fields for "${key}"`);
      err.code = 'invalid_pack';
      throw err;
    }
    const catEntry = catalogState.entries.get(key);
    if (!catEntry || catEntry.protectedGroup) {
      continue;
    }
    if (item.rev !== catEntry.rev) {
      continue;
    }
    const unsafe = /[\x00-\x08\x0B-\x0D\x0E-\x1F\x7F\u202A-\u202E\u2066-\u2069]|\b(?:javascript|vbscript|data):|<\/?[a-z!][^>]*>/i;
    if (!item.text.trim() || unsafe.test(item.text) || /[\uD800-\uDFFF]/u.test(item.text)
      || (item.text.includes('\n') && !catEntry.texts.en.includes('\n'))
      || (/\bhttps?:\/\/|\]\(\s*(?:mailto:|\/\/)/i.test(item.text) && !/\bhttps?:\/\//i.test(catEntry.texts.en))
      || (item.text.includes('```') && !catEntry.texts.en.includes('```'))) {
      throw Object.assign(new Error('Invalid translation'), { code: 'invalid_pack' });
    }
    const counts = extractPlaceholderCounts(item.text);
    if (!sameCounts(counts, catEntry.argCounts)) {
      const err = new Error(`Placeholder mismatch in "${key}"`);
      err.code = 'invalid_pack';
      throw err;
    }
    adoptedEntries.set(key, item.text);
  }

  if (adoptedEntries.size === 0) {
    const err = new Error('No compatible entries for current client catalog');
    err.code = 'empty_entries';
    throw err;
  }

  let fallbackEnglishCount = 0;
  for (const ordinaryKey of catalogState.ordinaryKeys) {
    if (!adoptedEntries.has(ordinaryKey)) {
      fallbackEnglishCount += 1;
    }
  }

  return {
    data,
    version,
    locale,
    catalog,
    adoptedEntries,
    adoptedCount: adoptedEntries.size,
    fallbackEnglishCount,
    totalOrdinaryCount: catalogState.ordinaryKeys.length,
  };
}

export const i18nState = {
  scope: '',
  activeNodeId: '',
  epoch: 0,
  mode: 'system',
  locale: 'en',
  pack: null,
  packVersion: '',
  adoptedEntries: new Map(),
  fallbackEnglishCount: 0,
  catalogVersion: 1,
  hostKind: 'web',
  requestGeneration: 0,
};

let scopedOverride = null;
const changeListeners = new Set();

// A stale window must see at least the epoch that rejected its write before
// offering another confirmation. Keep this across transient IDB read errors.
let webConflictEpoch = null;
export function languageReloadRequired() {
  return webConflictEpoch !== null;
}

let webPersistedStore = {
  epoch: 0,
  base: { mode: 'system' },
  lastScope: '',
  personalPacks: {},
};

let cachedFormattersLocale = '';
let fmtShortDate = null;
let fmtFullDate = null;
let fmtWeekday = null;
let fmtMonthDay = null;
let fmtDayHeading = null;
let fmtPreciseDateTime = null;

function rebuildDateFormatters(locale) {
  const tag = typeof locale === 'string' && locale.trim() ? locale.trim() : 'en';
  if (cachedFormattersLocale === tag && fmtShortDate) return;
  cachedFormattersLocale = tag;
  const make = (opts, fallbackLocale = 'en') => {
    try {
      return new Intl.DateTimeFormat(tag, opts);
    } catch {
      return new Intl.DateTimeFormat(fallbackLocale, opts);
    }
  };
  fmtShortDate = make({ hour: '2-digit', minute: '2-digit' });
  fmtFullDate = make({ month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  fmtWeekday = make({ weekday: 'short' });
  fmtMonthDay = make({ month: 'numeric', day: 'numeric' });
  fmtDayHeading = make({ year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
  fmtPreciseDateTime = make({
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatDateShort(date) {
  rebuildDateFormatters(activeContext().locale);
  return fmtShortDate.format(date instanceof Date ? date : new Date(date));
}

export function formatDateFull(date) {
  rebuildDateFormatters(activeContext().locale);
  return fmtFullDate.format(date instanceof Date ? date : new Date(date));
}

export function formatWeekday(date) {
  rebuildDateFormatters(activeContext().locale);
  return fmtWeekday.format(date instanceof Date ? date : new Date(date));
}

export function formatMonthDay(date) {
  rebuildDateFormatters(activeContext().locale);
  return fmtMonthDay.format(date instanceof Date ? date : new Date(date));
}

export function formatDayHeading(date) {
  rebuildDateFormatters(activeContext().locale);
  return fmtDayHeading.format(date instanceof Date ? date : new Date(date));
}

export function formatPreciseDateTime(date) {
  rebuildDateFormatters(activeContext().locale);
  return fmtPreciseDateTime.format(date instanceof Date ? date : new Date(date));
}

function activeContext() {
  return scopedOverride || i18nState;
}

export function i18nStamp() {
  const ctx = activeContext();
  return `${ctx.catalogVersion}:${ctx.epoch}:${ctx.mode}:${ctx.locale}:${ctx.packVersion}`;
}

export function currentLocale() {
  return activeContext().locale;
}

export function currentLanguageMode() {
  return activeContext().mode;
}

export function builtinLocales() {
  return BUILTIN_LOCALES;
}

export function languageDisplayName(localeTag, displayInLocale = null) {
  const builtin = parseBuiltinLocale(localeTag);
  if (builtin) {
    const hit = BUILTIN_LOCALES.find(item => item.id === builtin);
    if (hit) return hit.nativeName;
  }
  const normalized = normalizeBcp47Tag(localeTag) || String(localeTag || '').trim();
  if (!normalized) return 'English';
  if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
    const uiTag = displayInLocale || activeContext().locale || 'en';
    for (const candidateUi of [uiTag, normalized, 'en']) {
      try {
        const dn = new Intl.DisplayNames([candidateUi], { type: 'language' });
        const label = dn.of(normalized);
        if (typeof label === 'string' && label.trim() && label.toLowerCase() !== normalized.toLowerCase()) {
          return `${label} (${normalized})`;
        }
      } catch {}
    }
  }
  return normalized;
}

export function t(key, args = undefined) {
  const entry = catalogState.entries.get(key);
  if (!entry) return typeof key === 'string' ? key : '';
  const ctx = activeContext();

  if (entry.protectedGroup) {
    const matchedBuiltin = matchSingleLocaleTag(ctx.locale);
    const targetLocale = matchedBuiltin && isProtectedGroupComplete(entry.protectedGroup, matchedBuiltin)
      ? matchedBuiltin
      : 'en';
    const template = entry.texts[targetLocale] || entry.texts.en || key;
    return formatSinglePass(template, args);
  }

  if (ctx.mode === 'personal' && ctx.adoptedEntries instanceof Map) {
    const personalTemplate = ctx.adoptedEntries.get(key);
    if (typeof personalTemplate === 'string') {
      return formatSinglePass(personalTemplate, args);
    }
    return formatSinglePass(entry.texts.en || key, args);
  }

  const builtin = matchSingleLocaleTag(ctx.locale) || 'en';
  const template = entry.texts[builtin] || entry.texts.en || key;
  return formatSinglePass(template, args);
}

// The trusted host projects installed templates, never the temporary preview translator.
export function resolvedOrdinarySection(prefix) {
  const texts = {};
  const builtin = matchSingleLocaleTag(i18nState.locale) || 'en';
  for (const [key, entry] of catalogState.entries) {
    if (entry.protectedGroup || !key.startsWith(prefix)) continue;
    const template = i18nState.mode === 'personal'
      ? i18nState.adoptedEntries?.get(key) : entry.texts[builtin];
    texts[key.slice(prefix.length)] = template || entry.texts.en;
  }
  return texts;
}

// A new workbench is a shareable user file. Embed only the official UI strings.
export function builtinSection(prefix) {
  const section = {};
  for (const { id } of BUILTIN_LOCALES) {
    const texts = {};
    for (const [key, entry] of catalogState.entries) {
      if (!key.startsWith(prefix)) continue;
      const locale = entry.protectedGroup && !isProtectedGroupComplete(entry.protectedGroup, id) ? 'en' : id;
      texts[key.slice(prefix.length)] = entry.texts[locale] || entry.texts.en;
    }
    section[id] = texts;
  }
  return section;
}

export function translatedHtml(key, args) {
  return t(key, args).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// Reconcile labels within one owned component. Never replace a field, move
// focus, or write values, selection, scroll offsets or composition state.
export function refreshLanguageMarkup(container, markup, { scripted = false, strict = false } = {}) {
  const next = document.createElement('template');
  next.innerHTML = markup.trim();
  const visible = node => [...node.childNodes].filter(child => child.nodeType !== 3 || child.data.trim());
  const labels = ['aria-label', 'aria-description', 'data-badge', 'title', 'placeholder', 'alt'];
  // Check the whole control tree before touching a single label. An answered card,
  // a changed option ID or a disabled submit must take the structural update path.
  function compatible(current, fresh) {
    if (!current || !fresh || (fresh.nodeType !== 11 && current.nodeName !== fresh.nodeName)) return false;
    if (fresh.nodeType === 3) return true;
    if (fresh.nodeType === 1) {
      for (const node of [current, fresh]) {
        for (const name of node.getAttributeNames()) {
          if (labels.includes(name) || name === 'open' || name === 'style' || name === 'value') continue;
          if (current.getAttribute(name) !== fresh.getAttribute(name)) return false;
        }
      }
      if (current.matches('[data-user-content], [data-paper-avatar], pre, code, textarea, .message-content:not([data-platform-label])')) return true;
    }
    const oldChildren = visible(current), newChildren = visible(fresh);
    return oldChildren.length === newChildren.length && newChildren.every((child, i) => compatible(oldChildren[i], child));
  }
  if (!container || (strict && !compatible(container, next.content))) return false;
  function patch(current, fresh) {
    if (!current || !fresh || (fresh.nodeType !== 11 && current.nodeName !== fresh.nodeName)) return;
    if (current.nodeType === 3) {
      if (current.data !== fresh.data) current.data = fresh.data;
      return;
    }
    if (current.isContentEditable || current.matches?.('[data-user-content], pre, code')) return;
    if (!scripted && current.matches?.('.message-content:not([data-platform-label])')) return;
    for (const attr of labels) {
      if (fresh.hasAttribute?.(attr)) current.setAttribute(attr, fresh.getAttribute(attr));
      else if (strict && fresh.nodeType === 1) current.removeAttribute?.(attr);
    }
    if (current.matches?.('[data-lang-quick-select]')) {
      current.replaceChildren(...fresh.childNodes);
      return;
    }
    if (current.matches?.('textarea, [role="alert"]')) return;
    const previous = visible(current);
    visible(fresh).forEach((child, i) => patch(previous[i], child));
  }
  patch(container, next.content);
  return true;
}

export function withScopedTranslator(previewContext, renderFn) {
  const prev = scopedOverride;
  scopedOverride = {
    catalogVersion: catalogState.catalogVersion,
    epoch: -1,
    mode: previewContext?.mode || 'personal',
    locale: previewContext?.locale || 'en',
    packVersion: previewContext?.version || 'preview',
    adoptedEntries: previewContext?.adoptedEntries instanceof Map ? previewContext.adoptedEntries : new Map(),
  };
  try {
    return renderFn();
  } finally {
    scopedOverride = prev;
  }
}

export function onI18nChange(listener) {
  if (typeof listener !== 'function') return () => {};
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

function updateDomShellAttributes() {
  if (typeof document === 'undefined') return;
  if (document.documentElement) {
    document.documentElement.lang = i18nState.locale || 'en';
  }
  if (typeof document.querySelectorAll === 'function') {
    for (const el of document.querySelectorAll('#connection-banner [data-i18n], [data-boot-loading] [data-i18n]')) {
      const key = el.getAttribute?.('data-i18n');
      if (key) el.textContent = t(key);
    }
    for (const el of document.querySelectorAll('#contact-sidebar[data-i18n-aria-label]')) {
      const key = el.getAttribute?.('data-i18n-aria-label');
      if (key) el.setAttribute?.('aria-label', t(key));
    }
  }
}

function persistLocalHints() {
  try {
    if (typeof localStorage === 'undefined') return;
    if (i18nState.scope) localStorage.setItem(SCOPE_HINT_KEY, i18nState.scope);
    else localStorage.removeItem(SCOPE_HINT_KEY);

  } catch {}
}

function notifyLanguageChanged() {
  rebuildDateFormatters(i18nState.locale);
  updateDomShellAttributes();
  persistLocalHints();
  for (const fn of [...changeListeners]) {
    try {
      fn(i18nState);
    } catch (err) {
      console.error('[SummonI18n] listener error:', err);
    }
  }
}

function applySnapshotToRuntime(snapshot, scope) {
  if (!snapshot || typeof snapshot !== 'object') return false;
  const nextEpoch = Number.isInteger(snapshot.epoch) && snapshot.epoch >= 0 ? snapshot.epoch : i18nState.epoch;
  let nextMode = snapshot.mode === 'builtin' || snapshot.mode === 'personal' ? snapshot.mode : 'system';
  let nextLocale = typeof snapshot.locale === 'string' && snapshot.locale.trim()
    ? snapshot.locale.trim()
    : matchSupportedLocale();
  let nextPack = null;
  let nextPackVersion = '';
  let nextAdopted = new Map();
  let nextFallbackCount = 0;

  if (nextMode === 'personal' && snapshot.pack && scope) {
    try {
      if (!isValidPackSource(snapshot.pack.source, scope)) {
        throw new Error('Pack source mismatch');
      }
      const checked = validateAndFilterPersonalPack(snapshot.pack.data, null);
      nextLocale = checked.locale;
      nextPack = {
        source: structuredClone(snapshot.pack.source),
        data: checked.data,
      };
      nextPackVersion = checked.version;
      nextAdopted = checked.adoptedEntries;
      nextFallbackCount = checked.fallbackEnglishCount;
    } catch {
      nextMode = 'system';
      nextLocale = matchSupportedLocale();
    }
  } else if (nextMode === 'builtin') {
    const parsed = parseBuiltinLocale(nextLocale);
    if (parsed) nextLocale = parsed;
    else {
      nextMode = 'system';
      nextLocale = matchSupportedLocale();
    }
  } else {
    nextMode = 'system';
    nextLocale = parseBuiltinLocale(nextLocale) || matchSupportedLocale();
  }

  const prevSig = `${i18nState.scope}|${i18nState.epoch}|${i18nState.mode}|${i18nState.locale}|${i18nState.packVersion}`;
  i18nState.scope = scope;
  i18nState.epoch = nextEpoch;
  if (webConflictEpoch !== null && snapshot.epoch >= webConflictEpoch) webConflictEpoch = null;
  i18nState.mode = nextMode;
  i18nState.locale = nextLocale;
  i18nState.pack = nextPack;
  i18nState.packVersion = nextPackVersion;
  i18nState.adoptedEntries = nextAdopted;
  i18nState.fallbackEnglishCount = nextFallbackCount;
  i18nState.catalogVersion = catalogState.catalogVersion;
  const nextSig = `${i18nState.scope}|${i18nState.epoch}|${i18nState.mode}|${i18nState.locale}|${i18nState.packVersion}`;
  return prevSig !== nextSig;
}

function sanitizeWebPersistedStore(rawStore, activeScope) {
  const out = {
    epoch: 0,
    base: { mode: 'system' },
    lastScope: '',
    personalPacks: {},
  };
  if (!rawStore || typeof rawStore !== 'object' || Array.isArray(rawStore)) {
    return { store: out, corruptedActive: false };
  }
  if (Number.isInteger(rawStore.epoch) && rawStore.epoch >= 0) {
    out.epoch = rawStore.epoch;
  }
  if (typeof rawStore.lastScope === 'string') {
    out.lastScope = cleanScope(rawStore.lastScope);
  }
  if (rawStore.base?.mode === 'builtin') {
    const validBuiltin = parseBuiltinLocale(rawStore.base.locale);
    if (validBuiltin) {
      out.base = { mode: 'builtin', locale: validBuiltin };
    }
  }

  let corruptedActive = false;
  if (rawStore.personalPacks && typeof rawStore.personalPacks === 'object' && !Array.isArray(rawStore.personalPacks)) {
    for (const [rawScope, rec] of Object.entries(rawStore.personalPacks)) {
      const sc = cleanScope(rawScope);
      if (!sc) continue;
      try {
        if (!rec?.pack || !isValidPackSource(rec.pack.source, sc)) {
          throw new Error('Invalid source');
        }
        const checked = validateAndFilterPersonalPack(rec.pack.data, null);
        out.personalPacks[sc] = {
          locale: checked.locale,
          pack: {
            source: structuredClone(rec.pack.source),
            data: checked.data,
          },
        };
      } catch {
        if (sc === activeScope) corruptedActive = true;
      }
    }
  }
  if (corruptedActive) {
    out.base = { mode: 'system' };
  }
  return { store: out, corruptedActive };
}

function resolveSnapshotFromWebStore(store, scope) {
  const systemLocale = matchSupportedLocale();
  if (scope && Object.hasOwn(store.personalPacks, scope)) {
    const rec = store.personalPacks[scope];
    return {
      epoch: store.epoch,
      mode: 'personal',
      locale: rec.locale,
      pack: rec.pack,
    };
  }
  if (store.base?.mode === 'builtin') {
    const validBuiltin = parseBuiltinLocale(store.base.locale);
    if (validBuiltin) {
      return {
        epoch: store.epoch,
        mode: 'builtin',
        locale: validBuiltin,
      };
    }
  }
  return {
    epoch: store.epoch,
    mode: 'system',
    locale: systemLocale,
  };
}

function webEpochConflict(epoch) {
  return Object.assign(new Error('Language epoch changed'), { code: 'epoch_conflict', epoch });
}

function writeWebIdbStore(candidateStore, op) {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    try {
      const openReq = indexedDB.open(IDB_NAME, 1);
      openReq.onupgradeneeded = () => {
        const db = openReq.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      openReq.onerror = () => reject(openReq.error || new Error('IndexedDB open failed'));
      openReq.onsuccess = () => {
        const db = openReq.result;
        try {
          const tx = db.transaction(IDB_STORE, 'readwrite');
          op.transaction = tx;
          const store = tx.objectStore(IDB_STORE);
          let conflict = null;
          const read = store.get(IDB_KEY);
          read.onsuccess = () => {
            const epoch = read.result?.epoch ?? 0;
            if (epoch !== op.expectedEpoch) conflict = webEpochConflict(epoch);
            if (conflict || !lockCommit(op)) {
              tx.abort();
              return;
            }
            try { store.put(candidateStore, IDB_KEY); } catch { tx.abort(); }
          };
          tx.oncomplete = () => {
            try { db.close(); } catch {}
            resolve();
          };
          tx.onerror = () => {
            const err = conflict || tx.error || new Error('IndexedDB transaction failed');
            try { db.close(); } catch {}
            reject(err);
          };
          tx.onabort = () => {
            const err = conflict || tx.error || new Error('IndexedDB transaction aborted');
            try { db.close(); } catch {}
            reject(err);
          };
        } catch (err) {
          try { db.close(); } catch {}
          reject(err);
        }
      };
    } catch (err) {
      reject(err);
    }
  });
}

function detectHostKind() {
  if (globalThis.SummonDesktop && typeof globalThis.SummonDesktop.readLanguage === 'function') {
    return 'desktop';
  }
  if (globalThis.SummonLite?.isLite) {
    return 'lite';
  }
  return 'web';
}

export async function readHostLanguage(scope = i18nState.scope) {
  const normalizedScope = cleanScope(scope);
  const hostKind = detectHostKind();
  i18nState.hostKind = hostKind;
  if (hostKind === 'desktop') {
    return await globalThis.SummonDesktop.readLanguage(normalizedScope);
  }
  if (hostKind === 'lite') {
    const res = await fetch(`/lite/language?scope=${encodeURIComponent(normalizedScope)}`, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new Error(body?.error || `HTTP ${res.status}`);
    }
    return await res.json();
  }
  const generation = i18nState.requestGeneration;
  const raw = await globalThis.__SUMMON_READ_LANGUAGE_STORE__?.();
  if (webConflictEpoch !== null && (!Number.isSafeInteger(raw?.epoch) || raw.epoch < webConflictEpoch)) {
    throw new Error(t('web.lang.error_reload'));
  }
  const fresh = raw && (raw.epoch >= webPersistedStore.epoch || webConflictEpoch === 0)
    ? sanitizeWebPersistedStore(raw, normalizedScope).store : webPersistedStore;
  if (generation === i18nState.requestGeneration && normalizedScope === i18nState.scope) {
    webPersistedStore = fresh;
  }
  return resolveSnapshotFromWebStore(fresh, normalizedScope);
}

let activeWrite = null;
let contextChanges = 0;
let contextQueue = Promise.resolve();
let scopeSequence = 0;
const pendingWrites = new Set();

export function languageCommitLocked() {
  return Boolean(activeWrite?.committing);
}

function writeIsCurrent(op) {
  return activeWrite === op && i18nState.requestGeneration === op.generation
    && i18nState.scope === op.scope && i18nState.activeNodeId === op.nodeId
    && resolveCurrentAccountScope() === op.scope
    && String(globalThis.SummonHub?.state?.activeNodeId || '') === op.nodeId
    && i18nState.epoch === op.expectedEpoch && !globalThis.SummonLiteScope?.isFreezing?.();
}

export function bumpLanguageRequestGeneration() {
  if (languageCommitLocked()) return i18nState.requestGeneration;
  const previous = activeWrite;
  activeWrite = null;
  try { previous?.transaction?.abort(); } catch {}
  return ++i18nState.requestGeneration;
}

// Invalidate preparation synchronously. Once a commit starts, keep the original
// account and node alive through its receipt (including a lost-reply readback).
export function withLanguageContextChange(change) {
  contextChanges++;
  const committing = languageCommitLocked();
  if (!committing) {
    bumpLanguageRequestGeneration();
    globalThis.SummonLanguageUI?.cancelLanguagePreview?.({ closeDialog: true });
  }
  const waits = globalThis.SummonLite?.isLite ? [...pendingWrites]
    : committing ? [activeWrite.done] : [];
  if (committing && activeWrite.previewResult) waits.push(activeWrite.previewResult);
  const next = contextQueue.then(async () => {
    await Promise.all(waits);
    if (committing) globalThis.SummonLanguageUI?.cancelLanguagePreview?.({ closeDialog: true });
    return change();
  }).finally(() => { contextChanges--; });
  contextQueue = next.catch(() => {});
  return next;
}

function lockCommit(op) {
  if (!writeIsCurrent(op)) return false;
  op.committing = true;
  if (op.mode === 'personal') op.previewResult = globalThis.SummonLanguageUI?.previewResult?.();
  globalThis.SummonLanguageUI?.setCommitLocked?.(true);
  return true;
}

async function sendLanguageOp(hostKind, payload) {
  if (hostKind === 'desktop') return globalThis.SummonDesktop.saveLanguage(payload);
  const res = await fetch('/lite/language', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Summon-Lite-Language': '1',
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function confirmsLanguageWrite(snapshot, op) {
  if (snapshot?.epoch !== op.expectedEpoch + 1 || snapshot.mode !== op.mode
      || (snapshot.scope != null && snapshot.scope !== op.scope)) return false;
  // System mode follows the shell's ordered OS preferences, which can differ
  // from navigator.languages. Explicit selections must still match exactly.
  if (op.mode === 'system') return Boolean(parseBuiltinLocale(snapshot.locale));
  if (snapshot.locale !== op.locale) return false;
  if (op.mode !== 'personal') return true;
  const saved = snapshot.pack;
  return saved?.data?.version === op.pack.data.version
    && ['accountId', 'nodeId', 'roomId', 'messageId', 'fileId', 'revision']
      .every(key => saved.source?.[key] === op.pack.source[key]);
}

async function writeShellLanguage(op) {
  const { hostKind, scope, nodeId, expectedEpoch, mode, locale, pack } = op;
  const context = { scope, nodeId, expectedEpoch };
  const prepared = await sendLanguageOp(hostKind, {
    op: 'prepare', ...context, mode, locale, ...(pack ? { pack } : {}),
  });
  const ticket = prepared?.ticket;
  if (typeof ticket !== 'string' || !ticket) throw new Error('Missing language ticket');
  if (!lockCommit(op)) {
    await sendLanguageOp(hostKind, { op: 'cancel', ticket, ...context }).catch(() => {});
    return null;
  }
  try {
    const receipt = await sendLanguageOp(hostKind, { op: 'commit', ticket, ...context });
    if (confirmsLanguageWrite(receipt, op)) return receipt;
  } catch {
    // The atomic replace may already have succeeded. Do not cancel or replay.
  }
  const actual = await readHostLanguage(scope).catch(() => null);
  if (confirmsLanguageWrite(actual, op)) return actual;
  throw Object.assign(new Error(t('web.lang.error_unconfirmed')), { code: 'unconfirmed' });
}

async function saveLanguageChoice(mode, locale, pack) {
  if (contextChanges || languageCommitLocked() || globalThis.SummonLiteScope?.isFreezing?.()) return false;
  const op = {
    generation: bumpLanguageRequestGeneration(), scope: i18nState.scope,
    nodeId: String(i18nState.activeNodeId || ''), expectedEpoch: i18nState.epoch,
    mode, locale, pack, hostKind: detectHostKind(), committing: false,
  };
  let finish;
  op.done = new Promise(resolve => { finish = resolve; });
  pendingWrites.add(op.done);
  activeWrite = op;
  try {
    if (!writeIsCurrent(op) || (pack && pack.source.nodeId !== op.nodeId)) {
      throw Object.assign(new Error(t('web.lang.error_stale_context')), { code: 'stale_context' });
    }
    const snapshot = op.hostKind === 'web' ? await writeWebLanguage(op) : await writeShellLanguage(op);
    if (!snapshot || activeWrite !== op) return false;
    if (applySnapshotToRuntime(snapshot, op.scope)) notifyLanguageChanged();
    return true;
  } catch (cause) {
    if (activeWrite !== op) return false;
    if (op.hostKind === 'web' && cause?.code === 'epoch_conflict') {
      if (!writeIsCurrent(op)) return false;
      webConflictEpoch = cause.epoch;
      const latest = await readHostLanguage(op.scope).catch(() => null);
      if (!writeIsCurrent(op)) return false;
      if (latest && applySnapshotToRuntime(latest, op.scope)) notifyLanguageChanged();
      const message = latest ? t('web.lang.error_conflict') : t('web.lang.error_reload');
      throw Object.assign(new Error(message), { code: 'epoch_conflict' });
    }
    if (cause?.code === 'unconfirmed' || cause?.code === 'stale_context') throw cause;
    throw Object.assign(new Error(t('web.lang.error_save_failed')), { code: 'save_failed', cause });
  } finally {
    if (activeWrite === op) {
      activeWrite = null;
      if (op.committing) globalThis.SummonLanguageUI?.setCommitLocked?.(false);
      if (op.reload) void reloadLanguageFromHost();
    }
    pendingWrites.delete(op.done);
    finish();
  }
}

async function writeWebLanguage(op) {
  const { scope: normalizedScope, mode, locale, pack, expectedEpoch } = op;
  if (webConflictEpoch !== null) throw webEpochConflict(webConflictEpoch);
  if (expectedEpoch !== webPersistedStore.epoch) throw webEpochConflict(webPersistedStore.epoch);
  const candidate = structuredClone(webPersistedStore);
  candidate.epoch += 1;
  candidate.lastScope = normalizedScope;

  if (mode === 'system') {
    candidate.base = { mode: 'system' };
    if (normalizedScope) delete candidate.personalPacks[normalizedScope];
  } else if (mode === 'builtin') {
    const validBuiltin = parseBuiltinLocale(locale);
    if (!validBuiltin) throw new Error('Invalid built-in locale');
    candidate.base = { mode: 'builtin', locale: validBuiltin };
    if (normalizedScope) delete candidate.personalPacks[normalizedScope];
  } else if (mode === 'personal') {
    if (!normalizedScope) throw new Error('Unauthenticated personal pack');
    if (!pack || !isValidPackSource(pack.source, normalizedScope)) {
      throw new Error('Invalid personal pack source');
    }
    const checked = validateAndFilterPersonalPack(pack.data, null);
    candidate.personalPacks[normalizedScope] = {
      locale: checked.locale,
      pack: {
        source: structuredClone(pack.source),
        data: checked.data,
      },
    };
  } else {
    throw new Error('Invalid language mode');
  }

  await writeWebIdbStore(candidate, op);
  webPersistedStore = candidate;
  return resolveSnapshotFromWebStore(webPersistedStore, normalizedScope);
}

export async function reloadLanguageFromHost() {
  if (languageCommitLocked() || activeWrite?.hostKind === 'web') {
    activeWrite.reload = true;
    return false;
  }
  const expectedScope = i18nState.scope;
  const gen = i18nState.requestGeneration;
  try {
    const snap = await readHostLanguage(expectedScope);
    if (i18nState.scope !== expectedScope || i18nState.requestGeneration !== gen) return false;
    if (languageCommitLocked()) { activeWrite.reload = true; return false; }
    if (snap.epoch < i18nState.epoch && webConflictEpoch !== 0) return false;
    if (activeWrite && snap.epoch !== i18nState.epoch) {
      bumpLanguageRequestGeneration();
      globalThis.SummonLanguageUI?.cancelLanguagePreview?.({ closeDialog: true });
    }
    if (applySnapshotToRuntime(snap, expectedScope)) {
      notifyLanguageChanged();
      return true;
    }
  } catch (err) {
    console.warn('[SummonI18n] reload failed:', err);
  }
  return false;
}

export async function syncLanguageScope(rawScope, rawNodeId = i18nState.activeNodeId) {
  const sequence = ++scopeSequence;
  if (languageCommitLocked()) await Promise.all([activeWrite.done, activeWrite.previewResult]);
  if (sequence !== scopeSequence) return false;
  const nextScope = cleanScope(rawScope);
  const nextNodeId = typeof rawNodeId === 'string' ? rawNodeId.trim() : '';
  const scopeChanged = nextScope !== i18nState.scope;
  const nodeChanged = nextNodeId !== i18nState.activeNodeId;
  if (!scopeChanged && !nodeChanged) {
    return detectHostKind() === 'web' ? reloadLanguageFromHost() : false;
  }

  if (globalThis.document?.querySelector?.('.lang-preview-modal')) globalThis.SummonLanguageUI?.cancelLanguagePreview({ closeDialog: true });
  const gen = bumpLanguageRequestGeneration();
  i18nState.activeNodeId = nextNodeId;
  if (!scopeChanged) return reloadLanguageFromHost();

  if (i18nState.mode === 'personal') {
    applySnapshotToRuntime({ mode: 'system', locale: matchSupportedLocale() }, nextScope);
    notifyLanguageChanged();
  } else {
    i18nState.scope = nextScope;
    persistLocalHints();
  }
  try {
    const snap = await readHostLanguage(nextScope);
    if (i18nState.scope !== nextScope || i18nState.requestGeneration !== gen || languageCommitLocked()) return false;
    const changed = applySnapshotToRuntime(snap, nextScope);
    if (changed) notifyLanguageChanged();
    return changed;
  } catch (err) {
    console.warn('[SummonI18n] syncLanguageScope failed:', err);
    return false;
  }
}

export async function selectSystemLanguage() {
  return saveLanguageChoice('system', matchSupportedLocale());
}

export async function selectBuiltinLanguage(targetLocale) {
  const locale = parseBuiltinLocale(targetLocale);
  return locale ? saveLanguageChoice('builtin', locale) : false;
}

export async function removePersonalLanguagePack() {
  return await selectSystemLanguage();
}

export async function commitFrozenPersonalLanguagePack(frozenPreview) {
  if (!frozenPreview || typeof frozenPreview !== 'object') {
    const err = new Error(t('web.lang.error_invalid_pack'));
    err.code = 'invalid_pack';
    throw err;
  }
  const expectedScope = i18nState.scope;
  if (!expectedScope) {
    const err = new Error(t('web.lang.error_unauthenticated'));
    err.code = 'unauthenticated';
    throw err;
  }
  if (
    frozenPreview.expectedScope !== expectedScope
    || frozenPreview.expectedNodeId !== i18nState.activeNodeId
    || frozenPreview.expectedEpoch !== i18nState.epoch
    || frozenPreview.generation !== i18nState.requestGeneration
  ) {
    const err = new Error(t('web.lang.error_stale_context'));
    err.code = 'stale_context';
    throw err;
  }
  if (!isValidPackSource(frozenPreview.source, expectedScope)) {
    const err = new Error(t('web.lang.error_invalid_source'));
    err.code = 'invalid_source';
    throw err;
  }

  return saveLanguageChoice('personal', frozenPreview.locale, {
    source: structuredClone(frozenPreview.source),
    data: structuredClone(frozenPreview.rawData),
  });
}

export function resolveCurrentAccountScope() {
  if (globalThis.SummonLite?.isLite) {
    const hubUser = globalThis.SummonHub?.state?.user?.id;
    if (hubUser != null && String(hubUser).trim()) return cleanScope(String(hubUser));
    const scopedUser = globalThis.SummonLiteScope?.getScope?.()?.userId;
    if (scopedUser != null) return cleanScope(String(scopedUser));
    return '';
  }
  const hubState = globalThis.SummonHub?.state;
  if (hubState) {
    if (hubState.authenticated && hubState.user?.id != null) {
      return cleanScope(String(hubState.user.id));
    }
    if (hubState.mode === 'hub') {
      return '';
    }
    if (hubState.mode === 'local') {
      return 'local';
    }
  }
  return i18nState.scope;
}

export function localizeApiError(status, code, rawMessage) {
  const cleanCode = typeof code === 'string' ? code.trim().toLowerCase() : '';
  if (status === 401 || cleanCode === 'unauthorized' || cleanCode === 'token_required' || cleanCode === 'session_expired') {
    return t('error.unauthorized');
  }
  if (status === 403 || cleanCode === 'forbidden' || cleanCode === 'access_denied') {
    return t('error.forbidden');
  }
  if (status === 404 || cleanCode === 'not_found') {
    return t('error.not_found');
  }
  if (status === 408 || status === 504 || cleanCode === 'timeout' || cleanCode === 'network_error') {
    return t('error.network');
  }
  if (status === 429 || cleanCode === 'rate_limited' || cleanCode === 'auth_rate_limited') {
    return t('web.auth_shell.rate_limited');
  }
  const detail = typeof rawMessage === 'string' ? rawMessage.trim() : '';
  if (detail) {
    return t('error.generic_with_detail', { detail });
  }
  return t('error.generic');
}

async function initializeI18n() {
  if (globalThis.__SUMMON_I18N_BOOT__) {
    const bootPayload = await globalThis.__SUMMON_I18N_BOOT__;
    if (bootPayload?.rawMeta && bootPayload?.rawTables) {
      installCatalogFromRaw(bootPayload);
      const hostInit = bootPayload.hostInit;
      const initScope = cleanScope(hostInit?.scope || '');
      i18nState.hostKind = hostInit?.kind || detectHostKind();
      if (hostInit?.snapshot) {
        applySnapshotToRuntime(hostInit.snapshot, initScope);
      } else {
        const sanitized = sanitizeWebPersistedStore(hostInit?.idbStore, initScope);
        webPersistedStore = sanitized.store;
        applySnapshotToRuntime(resolveSnapshotFromWebStore(webPersistedStore, initScope), initScope);
      }
      rebuildDateFormatters(i18nState.locale);
      updateDomShellAttributes();
      persistLocalHints();
      return;
    }
  }

  if (typeof process !== 'undefined' && typeof process.getBuiltinModule === 'function') {
    const fs = process.getBuiltinModule('node:fs');
    const rawMeta = fs.readFileSync(new URL('../i18n/meta.json', import.meta.url), 'utf8');
    const rawTables = JSON.parse(rawMeta).tables.map(({ file }) =>
      fs.readFileSync(new URL('../i18n/' + file, import.meta.url), 'utf8'));
    installCatalogFromRaw({ rawMeta, rawTables });
    applySnapshotToRuntime({ epoch: 0, mode: 'system', locale: matchSupportedLocale() }, '');
    rebuildDateFormatters(i18nState.locale);
    updateDomShellAttributes();
    return;
  }

  try {
    if (globalThis.parent && globalThis.parent !== globalThis && globalThis.parent.__SUMMON_I18N_DATA__) {
      const parentData = globalThis.parent.__SUMMON_I18N_DATA__;
      installCatalogFromRaw(parentData);
      const parentState = globalThis.parent.SummonI18n?.state;
      if (parentState) {
        applySnapshotToRuntime({
          epoch: parentState.epoch,
          mode: parentState.mode,
          locale: parentState.locale,
          pack: parentState.pack,
        }, parentState.scope || '');
      } else {
        applySnapshotToRuntime({ epoch: 0, mode: 'system', locale: matchSupportedLocale() }, '');
      }
      rebuildDateFormatters(i18nState.locale);
      updateDomShellAttributes();
      return;
    }
  } catch {}

  if (typeof fetch === 'function') {
    const read = file => fetch('/i18n/' + file, { credentials: 'same-origin' }).then(r => r.text());
    const rawMeta = await read('meta.json');
    const rawTables = await Promise.all(JSON.parse(rawMeta).tables.map(({ file }) => read(file)));
    installCatalogFromRaw({ rawMeta, rawTables });
    applySnapshotToRuntime({ epoch: 0, mode: 'system', locale: matchSupportedLocale() }, '');
    rebuildDateFormatters(i18nState.locale);
    updateDomShellAttributes();
  }
}

await initializeI18n();

if (typeof globalThis.addEventListener === 'function') {
  globalThis.addEventListener('languagechange', () => {
    if (detectHostKind() === 'web') {
      if (i18nState.mode === 'system') {
        const nextSys = matchSupportedLocale();
        if (nextSys !== i18nState.locale) {
          i18nState.locale = nextSys;
          notifyLanguageChanged();
        }
      }
    } else {
      void reloadLanguageFromHost();
    }
  });
  globalThis.addEventListener('focus', () => { void reloadLanguageFromHost(); });
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      void reloadLanguageFromHost();
    }
  });
}

if (globalThis.SummonDesktop && typeof globalThis.SummonDesktop.onLanguageChanged === 'function') {
  void globalThis.SummonDesktop.onLanguageChanged(() => {
    void reloadLanguageFromHost();
  });
}

export const SummonI18n = {
  t,
  state: i18nState,
  stamp: i18nStamp,
  currentLocale,
  currentLanguageMode,
  builtinLocales,
  languageDisplayName,
  inheritLanguage() {
    if (globalThis.parent === globalThis) return;
    const source = globalThis.parent?.SummonI18n?.state;
    if (source && applySnapshotToRuntime(source, source.scope)) {
      rebuildDateFormatters(i18nState.locale);
      updateDomShellAttributes();
      for (const listener of changeListeners) listener(i18nState);
    }
  },
  matchSupportedLocale,
  matchSingleLocaleTag,
  normalizeBcp47Tag,
  validateAndFilterPersonalPack,
  withScopedTranslator,
  onI18nChange,
  syncLanguageScope,
  reloadLanguageFromHost,
  resolveCurrentAccountScope,
  selectSystemLanguage,
  selectBuiltinLanguage,
  removePersonalLanguagePack,
  commitFrozenPersonalLanguagePack,
  bumpLanguageRequestGeneration,
  languageCommitLocked,
  languageWritePending: () => pendingWrites.size > 0,
  withLanguageContextChange,
  formatDateShort,
  formatDateFull,
  formatWeekday,
  formatMonthDay,
  formatDayHeading,
  formatPreciseDateTime,
  localizeApiError,
};

globalThis.SummonI18n = SummonI18n;
