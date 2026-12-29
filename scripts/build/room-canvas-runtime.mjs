import { readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildNativeCanvasSdkTemplate, CANVAS_CSP_CONTENT } from '../../web/frontend/app/room-canvas/sdk.js';
import { buildLocalizedWorkbenchHtml, WORKBENCH_PREFIX } from '../../web/frontend/app/room-canvas/workbench-template.js';

export const ROOM_CANVAS_RUNTIME_TARGETS = [
  'ios/Summon/Resources/room-canvas-runtime.json',
  'android/app/src/main/assets/room-canvas-runtime.json',
];

// scripts/check/source.mjs also consumes this synchronously, before any app is running.
function readWorkbenchStrings() {
  const folder = new URL('../../web/frontend/i18n/', import.meta.url);
  const read = file => JSON.parse(readFileSync(new URL(file, folder), 'utf8'));
  const meta = read('meta.json');
  const entries = Object.assign(Object.create(null), ...meta.tables.map(({ file }) => read(file)));
  const groups = new Map();
  const groupByKey = new Map();
  function protect(key, group) {
    if (!groups.has(group)) groups.set(group, new Set());
    groups.get(group).add(key);
    groupByKey.set(key, group);
  }
  for (const [group, def] of Object.entries(meta.protectedGroups || {})) {
    for (const key of def.keys || []) protect(key, group);
  }
  const section = [];
  for (const [key, entry] of Object.entries(entries)) {
    const group = typeof entry.protected === 'string' && entry.protected.trim();
    if (group) protect(key, group);
    if (key.startsWith(WORKBENCH_PREFIX)) section.push([key, entry]);
  }
  return Object.fromEntries(meta.locales.map(({ id }) => {
    const texts = {};
    for (const [key, entry] of section) {
      const members = groups.get(groupByKey.get(key));
      const fallback = members && [...members].some(name => !entries[name]?.[id]);
      texts[key.slice(WORKBENCH_PREFIX.length)] = (!fallback && entry[id]) || entry.en;
    }
    return [id, texts];
  }));
}

export function buildRoomCanvasRuntimePayload() {
  return JSON.stringify({
    version: 1,
    csp: CANVAS_CSP_CONTENT,
    sdkTemplate: buildNativeCanvasSdkTemplate(),
    workbenchHtml: buildLocalizedWorkbenchHtml(readWorkbenchStrings()),
  }, null, 2) + '\n';
}

const scriptPath = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === resolve(scriptPath)) {
  const root = dirname(dirname(dirname(scriptPath)));
  const checkOnly = process.argv.includes('--check');
  const payload = buildRoomCanvasRuntimePayload();
  let stale = false;
  for (const relTarget of ROOM_CANVAS_RUNTIME_TARGETS) {
    const target = join(root, ...relTarget.split('/'));
    if (checkOnly) {
      let existing = null;
      try {
        existing = (await readFile(target, 'utf8')).replace(/\r\n?/g, '\n');
      } catch {
        existing = null;
      }
      if (existing !== payload) {
        console.error(`Out-of-sync room canvas runtime bundle: ${relTarget} (run: node scripts/build/room-canvas-runtime.mjs)`);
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
    console.log(`Room canvas runtime bundles are up to date (${ROOM_CANVAS_RUNTIME_TARGETS.length} files).`);
  }
}
