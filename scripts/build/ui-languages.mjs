import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const UI_LANGUAGE_TARGETS = [
  'ios/Summon/Resources/ui-languages.json',
  'android/app/src/main/assets/ui-languages.json',
];

const PLACEHOLDER_TOKEN_RE = /^[A-Za-z0-9_]+$/;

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
    if (idx === start) {
      throw new Error(`${label}: unexpected token at offset ${idx}`);
    }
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
        if (seen.has(key)) {
          throw new Error(`${label}: duplicate JSON key "${key}"`);
        }
        seen.add(key);
        skipWs();
        if (src.charCodeAt(idx) !== 0x3a) {
          throw new Error(`${label}: expected ':' after key "${key}" at offset ${idx}`);
        }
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
  if (idx !== len) {
    throw new Error(`${label}: trailing characters at offset ${idx}`);
  }
  return JSON.parse(src);
}

export function extractPlaceholderCounts(template, label = 'template') {
  if (typeof template !== 'string') {
    throw new Error(`${label}: expected string template`);
  }
  const counts = new Map();
  for (let i = 0; i < template.length; i += 1) {
    const ch = template[i];
    if (ch === '{') {
      const close = template.indexOf('}', i + 1);
      if (close === -1) {
        throw new Error(`${label}: unclosed '{' in "${template}"`);
      }
      const token = template.slice(i + 1, close);
      if (!PLACEHOLDER_TOKEN_RE.test(token)) {
        throw new Error(`${label}: invalid placeholder "{${token}}" in "${template}"`);
      }
      counts.set(token, (counts.get(token) || 0) + 1);
      i = close;
    } else if (ch === '}') {
      throw new Error(`${label}: unmatched '}' in "${template}"`);
    }
  }
  return counts;
}

function sameCounts(a, b) {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) {
    if (b.get(k) !== v) return false;
  }
  return true;
}

export async function assembleUiLanguages(rootDir) {
  const i18nDir = join(rootDir, 'web', 'frontend', 'i18n');
  const rawMeta = await readFile(join(i18nDir, 'meta.json'), 'utf8');
  const meta = ensureNoDuplicateJsonKeys(rawMeta, 'web/frontend/i18n/meta.json');
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
    throw new Error('meta.json must be a JSON object');
  }
  if (!Number.isInteger(meta.catalog) || meta.catalog < 1) {
    throw new Error('meta.json must define a positive integer catalog version');
  }
  const localeIds = Array.isArray(meta.locales) ? meta.locales.map(item => item?.id).filter(Boolean) : [];
  if (localeIds.length === 0) {
    throw new Error('meta.json must declare at least one built-in locale');
  }
  const tables = Array.isArray(meta.tables) ? meta.tables : [];
  if (tables.length === 0) {
    throw new Error('meta.json must declare source tables');
  }

  const metaOut = structuredClone(meta);
  if (!metaOut.protectedGroups || typeof metaOut.protectedGroups !== 'object') {
    metaOut.protectedGroups = {};
  }

  const groupByKey = new Map();
  for (const [groupId, groupDef] of Object.entries(metaOut.protectedGroups)) {
    if (!groupDef || typeof groupDef !== 'object' || !Array.isArray(groupDef.keys)) {
      throw new Error(`meta.json protectedGroups["${groupId}"] must declare a keys array`);
    }
    const deduped = [];
    for (const key of groupDef.keys) {
      if (typeof key !== 'string' || !key.trim()) {
        throw new Error(`meta.json protectedGroups["${groupId}"] contains an empty key`);
      }
      const existingGroup = groupByKey.get(key);
      if (existingGroup && existingGroup !== groupId) {
        throw new Error(`Key "${key}" cannot belong to both "${existingGroup}" and "${groupId}"`);
      }
      if (!existingGroup) {
        groupByKey.set(key, groupId);
        deduped.push(key);
      }
    }
    groupDef.keys = deduped;
  }

  const entries = {};
  for (const table of tables) {
    const fileName = table?.file;
    if (typeof fileName !== 'string' || !fileName.trim()) {
      throw new Error(`Invalid table file in meta.json: ${JSON.stringify(table)}`);
    }
    const prefixes = Array.isArray(table.keyPrefixes) ? table.keyPrefixes : [];
    const tableLabel = `web/frontend/i18n/${fileName}`;
    const rawTable = await readFile(join(i18nDir, fileName), 'utf8');
    const parsedTable = ensureNoDuplicateJsonKeys(rawTable, tableLabel);
    if (!parsedTable || typeof parsedTable !== 'object' || Array.isArray(parsedTable)) {
      throw new Error(`${tableLabel} must be a flat JSON object`);
    }

    for (const [key, entry] of Object.entries(parsedTable)) {
      if (Object.hasOwn(entries, key)) {
        throw new Error(`${tableLabel}: duplicate key "${key}" across language tables`);
      }
      if (prefixes.length > 0 && !prefixes.some(prefix => key.startsWith(prefix))) {
        throw new Error(`${tableLabel}: key "${key}" must start with one of ${prefixes.join(', ')}`);
      }
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        throw new Error(`${tableLabel}: "${key}" must be an entry object`);
      }
      if (!Number.isInteger(entry.rev) || entry.rev < 1) {
        throw new Error(`${tableLabel}: "${key}.rev" must be an integer >= 1`);
      }

      const args = Array.isArray(entry.args) ? [...entry.args] : [];
      const argSet = new Set();
      for (const arg of args) {
        if (typeof arg !== 'string' || !PLACEHOLDER_TOKEN_RE.test(arg)) {
          throw new Error(`${tableLabel}: "${key}.args" contains invalid parameter name "${arg}"`);
        }
        if (argSet.has(arg)) {
          throw new Error(`${tableLabel}: "${key}.args" contains duplicate parameter "${arg}"`);
        }
        argSet.add(arg);
      }

      const explicitProtected = typeof entry.protected === 'string' && entry.protected.trim()
        ? entry.protected.trim()
        : null;
      const metaProtected = groupByKey.get(key) || null;
      if (explicitProtected && metaProtected && explicitProtected !== metaProtected) {
        throw new Error(
          `${tableLabel}: "${key}" declares protected="${explicitProtected}" but meta.json maps it to "${metaProtected}"`,
        );
      }
      const protectedGroup = explicitProtected || metaProtected;
      if (protectedGroup) {
        groupByKey.set(key, protectedGroup);
        if (!metaOut.protectedGroups[protectedGroup]) {
          metaOut.protectedGroups[protectedGroup] = {
            category: 'platform',
            keys: [key],
          };
        } else if (!metaOut.protectedGroups[protectedGroup].keys.includes(key)) {
          metaOut.protectedGroups[protectedGroup].keys.push(key);
        }
      }

      const enText = entry.en;
      if (typeof enText !== 'string' || enText.length === 0) {
        throw new Error(`${tableLabel}: "${key}.en" must be a non-empty string`);
      }
      const expectedCounts = extractPlaceholderCounts(enText, `${tableLabel}:${key}.en`);
      if (expectedCounts.size !== argSet.size || [...expectedCounts.keys()].some(name => !argSet.has(name))) {
        throw new Error(
          `${tableLabel}: "${key}.args" (${JSON.stringify(args)}) does not match English placeholders (${JSON.stringify([...expectedCounts.keys()])})`,
        );
      }

      const normalized = {
        rev: entry.rev,
        args,
      };
      if (protectedGroup) {
        normalized.protected = protectedGroup;
      }

      for (const localeId of localeIds) {
        const val = entry[localeId];
        if (typeof val !== 'string' || val.length === 0) {
          if (protectedGroup && localeId !== 'en') {
            continue;
          }
          throw new Error(`${tableLabel}: "${key}.${localeId}" must be a non-empty string`);
        }
        const counts = extractPlaceholderCounts(val, `${tableLabel}:${key}.${localeId}`);
        if (!sameCounts(counts, expectedCounts)) {
          throw new Error(`${tableLabel}: "${key}.${localeId}" placeholders do not match "${key}.en"`);
        }
        normalized[localeId] = val;
      }

      entries[key] = normalized;
    }
  }

  for (const [groupId, groupDef] of Object.entries(metaOut.protectedGroups)) {
    for (const key of groupDef.keys) {
      if (!Object.hasOwn(entries, key)) {
        throw new Error(`meta.json protectedGroups["${groupId}"] references missing key "${key}"`);
      }
    }
  }

  return {
    meta: metaOut,
    entries,
  };
}

export async function buildUiLanguagesPayload(rootDir) {
  const assembled = await assembleUiLanguages(rootDir);
  return JSON.stringify(assembled, null, 2) + '\n';
}

const scriptPath = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === resolve(scriptPath)) {
  const root = dirname(dirname(dirname(scriptPath)));
  const checkOnly = process.argv.includes('--check');
  const payload = await buildUiLanguagesPayload(root);
  let stale = false;
  for (const relTarget of UI_LANGUAGE_TARGETS) {
    const target = join(root, ...relTarget.split('/'));
    if (checkOnly) {
      let existing = null;
      try {
        existing = (await readFile(target, 'utf8')).replace(/\r\n?/g, '\n');
      } catch {
        existing = null;
      }
      if (existing !== payload) {
        console.error(`Out-of-sync UI language bundle: ${relTarget} (run: node scripts/build/ui-languages.mjs)`);
        stale = true;
      }
    } else {
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, payload, 'utf8');
      console.log(`Wrote ${target}`);
    }
  }
  if (checkOnly) {
    if (stale) process.exit(1);
    console.log(`UI language bundles are up to date (${UI_LANGUAGE_TARGETS.length} files).`);
  }
}
