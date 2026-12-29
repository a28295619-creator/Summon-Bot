'use strict';

const boot = window.SummonBoot;
const bootStrings = boot.language?.strings || {};
if (boot.language?.locale) {
  document.documentElement.lang = boot.language.locale;
}
const stageText = document.getElementById('boot-stage-text');
const progressTrack = document.getElementById('boot-progress-track');
const progressFill = document.getElementById('boot-progress-fill');

let currentPercent = boot.fromInstaller ? 54 : 12;
let unboxed = false;
let failed = false;
let readyToUnbox = false;
let painted = false;

function setProgress(percent, label, { immediate = false } = {}) {
  const next = Math.max(currentPercent, Math.min(100, Math.round(percent)));
  currentPercent = next;
  if (immediate) progressFill.classList.remove('is-animated');
  progressFill.style.width = `${next}%`;
  progressTrack.setAttribute('aria-valuenow', String(next));
  if (label) stageText.textContent = label;
}

function playUnboxingAndBloom() {
  if (!readyToUnbox || !painted || unboxed) return;
  unboxed = true;
  setProgress(100, bootStrings.readyToUnbox || 'All set — unboxing!');
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  function settle() {
    // Reveal the workspace underneath the last 420 ms of the bloom.
    document.body.classList.add('is-settled');
    void boot.introDone();
  }
  // Even with reduced motion, show the open box before the full-screen fade.
  setTimeout(() => {
    document.body.classList.add('is-unboxing');
  }, 150);
  setTimeout(() => {
    document.body.classList.add('is-blooming');
  }, reduced ? 710 : 960);
  setTimeout(settle, reduced ? 1870 : 2560);
}

function applyState(state) {
  if (!state || unboxed || failed) return;
  if (state.status === 'error') {
    failed = true;
    readyToUnbox = false;
    stageText.classList.add('is-error');
    stageText.setAttribute('role', 'alert');
    stageText.textContent = state.stage || state.error || '';
    return;
  }
  if (typeof state.percent === 'number') {
    setProgress(state.percent, state.stage);
  } else if (state.stage) {
    stageText.textContent = state.stage;
  }
  if (state.status === 'ready_to_unbox') {
    readyToUnbox = true;
    playUnboxingAndBloom();
  }
}

// Gently creep progress bar forward so it never feels frozen while services start
setInterval(() => {
  if (unboxed || failed || currentPercent >= 94) return;
  setProgress(currentPercent + 1);
}, 650);

// Paint initial progress width immediately BEFORE first frame so handoff has zero jump!
setProgress(
  currentPercent,
  boot.fromInstaller
    ? (bootStrings.fromInstaller || 'Installed — waking up Summon Bot…')
    : (bootStrings.prepare || 'Preparing local environment…'),
  { immediate: true },
);
requestAnimationFrame(() => {
  progressFill.classList.add('is-animated');
  requestAnimationFrame(async () => {
    await boot.ready().catch(() => {});
    painted = true;
    playUnboxingAndBloom();
    if (!readyToUnbox) boot.info().then(applyState).catch(() => {});
  });
});

boot.onState(applyState);
boot.info().then(applyState).catch(() => {});
