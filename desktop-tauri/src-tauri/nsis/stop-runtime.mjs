// Run with the installed Node before replacing any files. Older boot helpers
// accept --stop-local but can stop a different release sharing the profile.
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const runtime = dirname(dirname(process.execPath));
const { resolveLocalDataRoot, stopLocalInstance } = await import(
  pathToFileURL(join(runtime, 'scripts', 'installation', 'desktop.mjs')).href
);
const dataRoot = resolveLocalDataRoot();
const config = JSON.parse(await readFile(join(dataRoot, 'config', 'deployment.json'), 'utf8'));
const normalized = path => resolve(path.replace(/^\\\\\?\\/, '')).toLowerCase();
if (config.releaseRoot && normalized(config.releaseRoot) === normalized(runtime)) {
  await stopLocalInstance({ dataRoot, releaseRoot: runtime });
}
