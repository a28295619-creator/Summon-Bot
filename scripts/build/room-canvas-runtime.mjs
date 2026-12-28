import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildNativeCanvasSdkTemplate, CANVAS_CSP_CONTENT } from '../../web/frontend/app/room-canvas/sdk.js';
import { DEFAULT_WORKBENCH_HTML } from '../../web/frontend/app/room-canvas/workbench-template.js';

export const ROOM_CANVAS_RUNTIME_TARGETS = [
  'ios/Summon/Resources/room-canvas-runtime.json',
  'android/app/src/main/assets/room-canvas-runtime.json',
];

export function buildRoomCanvasRuntimePayload() {
  return JSON.stringify({
    version: 1,
    csp: CANVAS_CSP_CONTENT,
    sdkTemplate: buildNativeCanvasSdkTemplate(),
    workbenchHtml: DEFAULT_WORKBENCH_HTML,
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
