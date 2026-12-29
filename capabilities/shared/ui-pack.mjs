import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { reject } from '../platform/contract.mjs';

export const TRUSTED_UI_PACK_SAVE = Symbol('summon.ui_pack.trusted_save');
export const UI_PACK_RECORDS = 'platform-ui-packs';
export const UI_PACK_STAGING_RECORDS = 'ui-pack-staging';
export const MAX_UI_PACK_JSON_BYTES = 4 * 1024 * 1024;
export const MAX_UI_PACK_ENTRY_CHARS = 4000;

const DEFAULT_I18N_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../web/frontend/i18n');
const PLACEHOLDER_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const FORBIDDEN_CTRL_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;
const FORBIDDEN_BIDI_RE = /[\u202A-\u202E\u2066-\u2069]/;
const HTML_TAG_RE = /<\/?[A-Za-z!][^>\r\n]*>/;
const FORBIDDEN_SCHEME_RE = /\b(?:javascript|vbscript|data):/i;
const HTTP_URL_RE = /\bhttps?:\/\//i;
const MARKDOWN_LINK_RE = /\[[^\]\r\n]+\]\(\s*(?:https?:|mailto:|\/\/)/i;

let cachedCatalog = null;

export function isCleanIdentifier(value, maxLength = 160) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed !== value) return false;
  if (Buffer.byteLength(value, 'utf8') > maxLength) return false;
  return !/\p{Cc}/u.test(value);
}

function isAsciiAlpha(str) {
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (!((c >= 65 && c <= 90) || (c >= 97 && c <= 122))) return false;
  }
  return str.length > 0;
}

function isAsciiDigit(str) {
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c < 48 || c > 57) return false;
  }
  return str.length > 0;
}

function isAsciiAlnum(str) {
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    const ok = (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57);
    if (!ok) return false;
  }
  return str.length > 0;
}

export function normalizeBcp47Locale(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const byteLen = Buffer.byteLength(trimmed, 'utf8');
  if (byteLen < 2 || byteLen > 35) return null;
  const rawParts = trimmed.replace(/_/g, '-').split('-');
  if (!rawParts.length || rawParts[rawParts.length - 1].length === 1) return null;

  const normalized = [];
  let inExtension = false;
  for (let idx = 0; idx < rawParts.length; idx++) {
    const part = rawParts[idx];
    if (part.length < 1 || part.length > 8 || !isAsciiAlnum(part)) return null;
    if (idx === 0) {
      if (part.length < 2 || part.length > 3 || !isAsciiAlpha(part)) return null;
      normalized.push(part.toLowerCase());
      continue;
    }
    if (part.length === 1) {
      if (idx + 1 >= rawParts.length || rawParts[idx + 1].length <= 1) return null;
      inExtension = true;
      normalized.push(part.toLowerCase());
      continue;
    }
    if (inExtension) {
      normalized.push(part.toLowerCase());
    } else if (part.length === 4 && isAsciiAlpha(part)) {
      normalized.push(part[0].toUpperCase() + part.slice(1).toLowerCase());
    } else if ((part.length === 2 && isAsciiAlpha(part)) || (part.length === 3 && isAsciiDigit(part))) {
      normalized.push(part.toUpperCase());
    } else if (part.length >= 4 && part.length <= 8) {
      normalized.push(part.toLowerCase());
    } else {
      return null;
    }
  }
  return normalized.join('-');
}

export function normalizeUiPackMeta(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (raw.format !== 1) return null;
  if (!isCleanIdentifier(raw.version, 128)) return null;
  if (!Number.isSafeInteger(raw.catalog) || raw.catalog < 1) return null;
  const locale = normalizeBcp47Locale(raw.locale);
  if (!locale) return null;
  return {
    format: 1,
    version: raw.version,
    locale,
    catalog: raw.catalog,
  };
}

function hasLoneSurrogate(str) {
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 0xD800 && code <= 0xDBFF) {
      const next = i + 1 < str.length ? str.charCodeAt(i + 1) : 0;
      if (next >= 0xDC00 && next <= 0xDFFF) {
        i += 1;
        continue;
      }
      return true;
    }
    if (code >= 0xDC00 && code <= 0xDFFF) return true;
  }
  return false;
}

/**
 * Strict RFC 8259 JSON parser rejecting duplicate object keys at every nesting depth,
 * invalid UTF-8 / lone surrogates, unescaped control characters, leading zeros, and trailing bytes.
 */
export function parseStrictJson(rawInput, { maxBytes = MAX_UI_PACK_JSON_BYTES, maxDepth = 64 } = {}) {
  let text;
  if (Buffer.isBuffer(rawInput) || rawInput instanceof Uint8Array) {
    if (!rawInput.byteLength || rawInput.byteLength > maxBytes) {
      reject('invalid_ui_pack_json', 'JSON payload size is invalid', 422);
    }
    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(rawInput);
    } catch {
      reject('invalid_ui_pack_utf8', 'JSON payload is not valid UTF-8', 422);
    }
  } else if (typeof rawInput === 'string') {
    if (hasLoneSurrogate(rawInput)) {
      reject('invalid_ui_pack_utf8', 'JSON payload contains invalid UTF-16 lone surrogate', 422);
    }
    const byteLen = Buffer.byteLength(rawInput, 'utf8');
    if (!byteLen || byteLen > maxBytes) {
      reject('invalid_ui_pack_json', 'JSON payload size is invalid', 422);
    }
    text = rawInput.charCodeAt(0) === 0xFEFF ? rawInput.slice(1) : rawInput;
  } else {
    reject('invalid_ui_pack_json', 'JSON input must be a UTF-8 string or Buffer', 422);
  }

  let pos = 0;
  const len = text.length;

  function skipWs() {
    while (pos < len) {
      const c = text.charCodeAt(pos);
      if (c === 0x20 || c === 0x09 || c === 0x0A || c === 0x0D) pos += 1;
      else break;
    }
  }

  function parseString() {
    if (pos >= len || text.charCodeAt(pos) !== 0x22) {
      reject('invalid_ui_pack_json', 'Expected JSON string', 422);
    }
    const start = pos;
    pos += 1;
    while (pos < len) {
      const c = text.charCodeAt(pos);
      if (c === 0x22) {
        pos += 1;
        let decoded;
        try {
          decoded = JSON.parse(text.slice(start, pos));
        } catch {
          reject('invalid_ui_pack_json', 'Invalid JSON string escape sequence', 422);
        }
        if (hasLoneSurrogate(decoded)) {
          reject('invalid_ui_pack_utf8', 'JSON string escape produced a lone surrogate', 422);
        }
        return decoded;
      }
      if (c === 0x5C) {
        if (pos + 1 >= len) reject('invalid_ui_pack_json', 'Unterminated JSON escape sequence', 422);
        const esc = text.charCodeAt(pos + 1);
        if (esc === 0x75) {
          if (pos + 5 >= len) reject('invalid_ui_pack_json', 'Incomplete unicode escape sequence', 422);
          for (let k = 2; k <= 5; k++) {
            const h = text.charCodeAt(pos + k);
            const isHex = (h >= 48 && h <= 57) || (h >= 65 && h <= 70) || (h >= 97 && h <= 102);
            if (!isHex) reject('invalid_ui_pack_json', 'Invalid unicode escape hex digit', 422);
          }
          pos += 6;
          continue;
        }
        if (![0x22, 0x5C, 0x2F, 0x62, 0x66, 0x6E, 0x72, 0x74].includes(esc)) {
          reject('invalid_ui_pack_json', 'Invalid JSON character escape', 422);
        }
        pos += 2;
        continue;
      }
      if (c < 0x20) {
        reject('invalid_ui_pack_json', 'Unescaped control character in JSON string', 422);
      }
      pos += 1;
    }
    reject('invalid_ui_pack_json', 'Unterminated JSON string', 422);
  }

  function parseNumber() {
    const start = pos;
    if (pos < len && text.charCodeAt(pos) === 0x2D) pos += 1;
    const intStart = pos;
    while (pos < len) {
      const c = text.charCodeAt(pos);
      if (c >= 48 && c <= 57) pos += 1;
      else break;
    }
    if (pos === intStart) reject('invalid_ui_pack_json', 'Invalid JSON number', 422);
    if (pos - intStart > 1 && text.charCodeAt(intStart) === 48) {
      reject('invalid_ui_pack_json', 'Leading zero is not allowed in JSON numbers', 422);
    }
    if (pos < len && text.charCodeAt(pos) === 0x2E) {
      pos += 1;
      const fracStart = pos;
      while (pos < len) {
        const c = text.charCodeAt(pos);
        if (c >= 48 && c <= 57) pos += 1;
        else break;
      }
      if (pos === fracStart) reject('invalid_ui_pack_json', 'Invalid JSON decimal number', 422);
    }
    if (pos < len && (text.charCodeAt(pos) === 0x65 || text.charCodeAt(pos) === 0x45)) {
      pos += 1;
      if (pos < len && (text.charCodeAt(pos) === 0x2B || text.charCodeAt(pos) === 0x2D)) pos += 1;
      const expStart = pos;
      while (pos < len) {
        const c = text.charCodeAt(pos);
        if (c >= 48 && c <= 57) pos += 1;
        else break;
      }
      if (pos === expStart) reject('invalid_ui_pack_json', 'Invalid JSON exponent', 422);
    }
    const num = Number(text.slice(start, pos));
    if (!Number.isFinite(num)) reject('invalid_ui_pack_json', 'JSON number out of finite range', 422);
    return num;
  }

  function expectLiteral(literal, value) {
    if (text.slice(pos, pos + literal.length) !== literal) {
      reject('invalid_ui_pack_json', `Invalid JSON literal (expected ${literal})`, 422);
    }
    pos += literal.length;
    return value;
  }

  function parseArray(depth) {
    pos += 1;
    skipWs();
    const arr = [];
    if (pos < len && text.charCodeAt(pos) === 0x5D) {
      pos += 1;
      return arr;
    }
    while (true) {
      arr.push(parseValue(depth));
      skipWs();
      if (pos >= len) reject('invalid_ui_pack_json', 'Unterminated JSON array', 422);
      const ch = text.charCodeAt(pos);
      if (ch === 0x2C) {
        pos += 1;
        continue;
      }
      if (ch === 0x5D) {
        pos += 1;
        return arr;
      }
      reject('invalid_ui_pack_json', 'Expected comma or closing bracket in JSON array', 422);
    }
  }

  function parseObject(depth) {
    pos += 1;
    skipWs();
    const obj = {};
    const seen = new Set();
    if (pos < len && text.charCodeAt(pos) === 0x7D) {
      pos += 1;
      return obj;
    }
    while (true) {
      skipWs();
      const key = parseString();
      if (seen.has(key)) {
        reject('duplicate_ui_pack_key', `Duplicate JSON key "${key}" is forbidden`, 422, { key });
      }
      seen.add(key);
      skipWs();
      if (pos >= len || text.charCodeAt(pos) !== 0x3A) {
        reject('invalid_ui_pack_json', 'Expected colon after JSON object key', 422);
      }
      pos += 1;
      const val = parseValue(depth);
      Object.defineProperty(obj, key, {
        value: val,
        enumerable: true,
        configurable: true,
        writable: true,
      });
      skipWs();
      if (pos >= len) reject('invalid_ui_pack_json', 'Unterminated JSON object', 422);
      const ch = text.charCodeAt(pos);
      if (ch === 0x2C) {
        pos += 1;
        continue;
      }
      if (ch === 0x7D) {
        pos += 1;
        return obj;
      }
      reject('invalid_ui_pack_json', 'Expected comma or closing brace in JSON object', 422);
    }
  }

  function parseValue(depth) {
    if (depth > maxDepth) reject('invalid_ui_pack_json', 'JSON nesting exceeds maximum allowed depth', 422);
    skipWs();
    if (pos >= len) reject('invalid_ui_pack_json', 'Unexpected end of JSON input', 422);
    const ch = text.charCodeAt(pos);
    if (ch === 0x7B) return parseObject(depth + 1);
    if (ch === 0x5B) return parseArray(depth + 1);
    if (ch === 0x22) return parseString();
    if (ch === 0x74) return expectLiteral('true', true);
    if (ch === 0x66) return expectLiteral('false', false);
    if (ch === 0x6E) return expectLiteral('null', null);
    if (ch === 0x2D || (ch >= 48 && ch <= 57)) return parseNumber();
    reject('invalid_ui_pack_json', 'Unexpected token in JSON input', 422);
  }

  const root = parseValue(0);
  skipWs();
  if (pos !== len) reject('invalid_ui_pack_json', 'Unexpected trailing characters after JSON document', 422);
  return root;
}

export function extractPlaceholderCounts(text) {
  if (typeof text !== 'string') return { ok: false, reason: 'not_a_string' };
  const counts = new Map();
  let i = 0;
  while (i < text.length) {
    const ch = text.charCodeAt(i);
    if (ch === 0x7D) {
      return { ok: false, reason: 'unmatched_closing_brace' };
    }
    if (ch === 0x7B) {
      const closeIdx = text.indexOf('}', i + 1);
      if (closeIdx === -1) {
        return { ok: false, reason: 'unmatched_opening_brace' };
      }
      const name = text.slice(i + 1, closeIdx);
      if (!PLACEHOLDER_NAME_RE.test(name)) {
        return { ok: false, reason: 'invalid_placeholder_name' };
      }
      counts.set(name, (counts.get(name) || 0) + 1);
      i = closeIdx + 1;
      continue;
    }
    i += 1;
  }
  return { ok: true, counts };
}

export function validateTranslatedEntryText(text, spec) {
  if (typeof text !== 'string') return { ok: false, reason: 'text_must_be_string' };
  if (hasLoneSurrogate(text)) return { ok: false, reason: 'invalid_surrogate' };
  if (text.length > MAX_UI_PACK_ENTRY_CHARS) return { ok: false, reason: 'entry_too_long' };
  if (spec.requireNonEmpty && text.trim().length === 0) return { ok: false, reason: 'empty_translation' };
  if (text.includes('\r')) return { ok: false, reason: 'carriage_return_forbidden' };
  if (!spec.allowNewline && text.includes('\n')) return { ok: false, reason: 'unexpected_newline' };
  if (FORBIDDEN_CTRL_RE.test(text)) return { ok: false, reason: 'control_character_forbidden' };
  if (FORBIDDEN_BIDI_RE.test(text)) return { ok: false, reason: 'bidi_override_forbidden' };
  if (FORBIDDEN_SCHEME_RE.test(text)) return { ok: false, reason: 'forbidden_uri_scheme' };
  if (!spec.hasHtmlLikeTag && HTML_TAG_RE.test(text)) return { ok: false, reason: 'html_tag_forbidden' };
  if (!spec.hasCodeFence && text.includes('```')) return { ok: false, reason: 'code_fence_forbidden' };
  if (!spec.hasUrl && (HTTP_URL_RE.test(text) || MARKDOWN_LINK_RE.test(text))) {
    return { ok: false, reason: 'link_forbidden' };
  }

  const parsedPlaceholders = extractPlaceholderCounts(text);
  if (!parsedPlaceholders.ok) return { ok: false, reason: parsedPlaceholders.reason };
  if (parsedPlaceholders.counts.size !== spec.placeholderCounts.size) {
    return { ok: false, reason: 'placeholder_set_mismatch' };
  }
  for (const [name, expectedCount] of spec.placeholderCounts.entries()) {
    if (!spec.argSet.has(name) || parsedPlaceholders.counts.get(name) !== expectedCount) {
      return { ok: false, reason: `placeholder_count_mismatch:${name}` };
    }
  }
  return { ok: true };
}

function resolveI18nDirectory(releaseRoot) {
  if (typeof releaseRoot === 'string' && releaseRoot.trim()) {
    const candidate = join(resolve(releaseRoot), 'web', 'frontend', 'i18n');
    if (existsSync(join(candidate, 'meta.json'))) return candidate;
  }
  return DEFAULT_I18N_DIR;
}

function validateRelativeTableFilename(file) {
  if (typeof file !== 'string' || !file.endsWith('.json') || file.length > 120) return false;
  if (/[\\:\p{Cc}]/u.test(file)) return false;
  return !file.split('/').some(part => !part || part === '.' || part === '..');
}

/**
 * Lazily load and validate meta.json + all declared i18n tables.
 * Never runs at service startup; refuses generation cleanly if any declared table is not yet present.
 */
export function loadUiPackCatalog({ releaseRoot = null } = {}) {
  const i18nDir = resolveI18nDirectory(releaseRoot);
  const metaPath = join(i18nDir, 'meta.json');
  if (!existsSync(metaPath)) {
    reject('ui_pack_catalog_incomplete', 'UI language catalog meta.json is unavailable on this host', 503, {
      missing_tables: ['meta.json'],
    });
  }
  const metaStat = statSync(metaPath);
  const meta = parseStrictJson(readFileSync(metaPath));
  if (!meta || typeof meta !== 'object' || Array.isArray(meta) || meta.format !== 1 ||
      !Number.isSafeInteger(meta.catalog) || meta.catalog < 1 ||
      !Array.isArray(meta.tables) || meta.tables.length === 0) {
    reject('ui_pack_catalog_invalid', 'UI language catalog meta.json structure is invalid', 503);
  }

  const tableSpecs = [];
  const missingTables = [];
  const seenTableIds = new Set();
  for (const tbl of meta.tables) {
    if (!tbl || typeof tbl !== 'object' || Array.isArray(tbl) ||
        !isCleanIdentifier(tbl.id, 64) || !validateRelativeTableFilename(tbl.file)) {
      reject('ui_pack_catalog_invalid', 'UI language catalog declares an invalid table descriptor', 503);
    }
    if (seenTableIds.has(tbl.id)) {
      reject('ui_pack_catalog_invalid', `Duplicate i18n table id "${tbl.id}" in meta.json`, 503);
    }
    seenTableIds.add(tbl.id);
    const fullPath = join(i18nDir, tbl.file);
    if (!existsSync(fullPath)) {
      missingTables.push(tbl.file);
      continue;
    }
    tableSpecs.push({ id: tbl.id, file: tbl.file, fullPath, stat: statSync(fullPath) });
  }

  if (missingTables.length > 0) {
    reject(
      'ui_pack_catalog_incomplete',
      `UI language catalog v${meta.catalog} is incomplete on this host (missing tables: ${missingTables.join(', ')}); refusing to generate a partial language pack.`,
      503,
      { catalog: meta.catalog, missing_tables: missingTables },
    );
  }

  const stamp = [
    i18nDir,
    `${metaStat.size}:${Math.round(metaStat.mtimeMs)}`,
    ...tableSpecs.map(t => `${t.file}:${t.stat.size}:${Math.round(t.stat.mtimeMs)}`),
  ].join('|');

  if (cachedCatalog && cachedCatalog.stamp === stamp) {
    return cachedCatalog.value;
  }

  const metaProtectedKeys = new Set();
  if (meta.protectedGroups && typeof meta.protectedGroups === 'object' && !Array.isArray(meta.protectedGroups)) {
    for (const group of Object.values(meta.protectedGroups)) {
      if (!group || typeof group !== 'object' || !Array.isArray(group.keys)) continue;
      for (const key of group.keys) {
        if (typeof key === 'string' && key.trim()) metaProtectedKeys.add(key.trim());
      }
    }
  }

  const seenAllKeys = new Set();
  const protectedKeys = new Set(metaProtectedKeys);
  const ordinaryEntries = new Map();

  for (const tbl of tableSpecs) {
    const tableObj = parseStrictJson(readFileSync(tbl.fullPath));
    if (!tableObj || typeof tableObj !== 'object' || Array.isArray(tableObj)) {
      reject('ui_pack_catalog_invalid', `UI language table "${tbl.file}" root must be a JSON object`, 503);
    }
    const keys = Object.keys(tableObj);
    if (keys.length === 0) {
      reject('ui_pack_catalog_incomplete', `UI language table "${tbl.file}" has no entries`, 503, {
        catalog: meta.catalog,
        empty_table: tbl.file,
      });
    }
    for (const key of keys) {
      if (!isCleanIdentifier(key, 160)) {
        reject('ui_pack_catalog_invalid', `Invalid key "${key}" in table "${tbl.file}"`, 503);
      }
      if (seenAllKeys.has(key)) {
        reject('ui_pack_catalog_invalid', `Duplicate key "${key}" across UI language tables`, 503);
      }
      seenAllKeys.add(key);

      const entry = tableObj[key];
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        reject('ui_pack_catalog_invalid', `Entry "${key}" in "${tbl.file}" must be an object`, 503);
      }
      const entryProtected = typeof entry.protected === 'string' ? entry.protected.trim() : '';
      if (entryProtected.length > 0 || metaProtectedKeys.has(key)) {
        protectedKeys.add(key);
        continue;
      }

      if (!Number.isSafeInteger(entry.rev) || entry.rev < 1) {
        reject('ui_pack_catalog_invalid', `Ordinary entry "${key}" in "${tbl.file}" has invalid rev`, 503);
      }
      if (typeof entry.en !== 'string') {
        reject('ui_pack_catalog_invalid', `Ordinary entry "${key}" in "${tbl.file}" is missing English template`, 503);
      }
      const rawArgs = entry.args === undefined ? [] : entry.args;
      if (!Array.isArray(rawArgs) || rawArgs.some(a => typeof a !== 'string' || !PLACEHOLDER_NAME_RE.test(a))) {
        reject('ui_pack_catalog_invalid', `Ordinary entry "${key}" in "${tbl.file}" has invalid args list`, 503);
      }
      const args = [...new Set(rawArgs)];
      if (args.length !== rawArgs.length) {
        reject('ui_pack_catalog_invalid', `Ordinary entry "${key}" in "${tbl.file}" declares duplicate arg names`, 503);
      }
      const argSet = new Set(args);
      const parsedEn = extractPlaceholderCounts(entry.en);
      if (!parsedEn.ok) {
        reject('ui_pack_catalog_invalid', `Ordinary entry "${key}" in "${tbl.file}" has invalid placeholder syntax in English template`, 503);
      }
      for (const ph of parsedEn.counts.keys()) {
        if (!argSet.has(ph)) {
          reject('ui_pack_catalog_invalid', `Ordinary entry "${key}" in "${tbl.file}" uses undeclared placeholder "{${ph}}"`, 503);
        }
      }
      for (const declaredArg of args) {
        if (!parsedEn.counts.has(declaredArg)) {
          reject('ui_pack_catalog_invalid', `Ordinary entry "${key}" in "${tbl.file}" declares unused arg "${declaredArg}"`, 503);
        }
      }

      ordinaryEntries.set(key, Object.freeze({
        key,
        tableId: tbl.id,
        rev: entry.rev,
        args: Object.freeze(args),
        argSet,
        en: entry.en,
        placeholderCounts: parsedEn.counts,
        requireNonEmpty: entry.en.trim().length > 0,
        allowNewline: entry.en.includes('\n'),
        hasHtmlLikeTag: HTML_TAG_RE.test(entry.en),
        hasCodeFence: entry.en.includes('```'),
        hasUrl: HTTP_URL_RE.test(entry.en) || MARKDOWN_LINK_RE.test(entry.en),
      }));
    }
  }

  if (ordinaryEntries.size === 0) {
    reject('ui_pack_catalog_incomplete', 'UI language catalog contains zero translatable ordinary entries', 503);
  }

  const value = Object.freeze({
    format: 1,
    catalog: meta.catalog,
    tableIds: Object.freeze(tableSpecs.map(t => t.id)),
    ordinaryEntries,
    protectedKeys,
  });
  cachedCatalog = { stamp, value };
  return value;
}

export function resolveWorkstationAccountKey(dataRoot) {
  if (typeof dataRoot === 'string' && dataRoot.trim() && dataRoot !== ':memory:') {
    const relayPath = join(resolve(dataRoot), 'config', 'relay.json');
    try {
      if (existsSync(relayPath)) {
        const saved = JSON.parse(readFileSync(relayPath, 'utf8'));
        const userId = saved?.user?.id;
        if (saved?.userToken || saved?.user) {
          if (!saved.userToken || typeof userId !== 'string' || !userId.trim()) return null;
          const hubUrl = typeof saved.hubUrl === 'string'
            ? saved.hubUrl.trim().replace(/\/+$/, '').toLowerCase()
            : '';
          return `hub:${hubUrl}:${userId.trim()}`;
        }
        const localNode = saved?.nodeId || saved?.localNodeId;
        if (typeof localNode === 'string' && localNode.trim()) {
          return `local:${localNode.trim()}`;
        }
      }
    } catch {}
  }
  // An absent/unreadable identity must not merge different owners' records.
  return null;
}
