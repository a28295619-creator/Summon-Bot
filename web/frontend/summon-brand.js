import './avatars.js';
import { DEFAULT_AVATAR_SHAPE } from './avatars/appearance.js';

// Only the wordmark varies its silhouette. Default avatars keep the cloud.
export let brandFace;
export let wordmarkFace;

(() => {
  'use strict';
  const avatars = window.SummonAvatars;
  const pick = items => items[Math.floor(Math.random() * items.length)];
  let previousShape;
  try { previousShape = sessionStorage.getItem('summon-brand-shape'); } catch {}
  const guide = document.documentElement.dataset;
  const shape = avatars.shapes.find(item => item.id === guide.brandShape)?.id
    || pick(avatars.shapes.filter(item => item.id !== previousShape)).id;
  try { sessionStorage.setItem('summon-brand-shape', shape); } catch {}
  const brandPalettes = avatars.templates
    .filter(item => ['mist', 'graphite', 'violet', 'sage', 'stone'].includes(item.id))
    .map(item => ({ ...item, secondary: '#E1E5E9', ink: '#414955', paper: '#F7F8FA' }));
  function usePalette(palette) {
    wordmarkFace = { ...palette, shape };
    brandFace = { ...palette, shape: DEFAULT_AVATAR_SHAPE };
  }
  usePalette(brandPalettes.find(item => item.id === guide.brandPalette) || pick(brandPalettes));
  let nextColor = Date.now() + (12 + Math.random() * 6) * 60000;
  const heads = new Set();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let expression = 'idle';
  let remaining = [];
  function nextExpression() {
    if (!remaining.length) remaining = avatars.states.filter(state => state.startsWith('expression:') && state !== 'expression:neutre');
    return remaining.splice(Math.floor(Math.random() * remaining.length), 1)[0];
  }
  function scheduleExpression() {
    setTimeout(() => {
      if (!document.hidden && !reduced.matches) {
        expression = expression === 'idle' ? nextExpression() : 'idle';
        heads.forEach(head => head.paint());
      }
      scheduleExpression();
    }, expression === 'idle' ? 12000 + Math.random() * 10000 : 3000 + Math.random() * 2000);
  }
  scheduleExpression();
  reduced.addEventListener('change', () => {
    if (reduced.matches) { expression = 'idle'; heads.forEach(head => head.paint()); }
  });
  let identity = 0;
  class SummonHead extends HTMLElement {
    connectedCallback() {
      if (this.localName === 'summon-wordmark' && !this.firstElementChild) {
        this.setAttribute('role', 'img');
        this.setAttribute('aria-label', 'Summon Bot');
        this.innerHTML = '<span class="summon-letters" aria-hidden="true"><span class="summon-paper" data-letter="S">S</span><span class="summon-paper" data-letter="u">u</span><span class="summon-paper" data-letter="m">m</span><span class="summon-paper" data-letter="m">m</span><span class="summon-o"></span><span class="summon-paper" data-letter="n">n</span></span>';
      }
      this.avatarKey ||= 'summon-letter-o-' + (++identity);
      heads.add(this);
      this.paint();
    }
    disconnectedCallback() { heads.delete(this); avatars.release(this.avatarKey); }
    paint() {
      const holder = this.localName === 'summon-wordmark' ? this.querySelector('.summon-o') : this;
      if (!holder) return;
      const cfg = this.localName === 'summon-wordmark' ? wordmarkFace : brandFace;
      const opts = { key: this.avatarKey, state: expression, followPointer: true, viewSpan: 240 };
      if (!avatars.update?.(holder, cfg, opts)) {
        holder.innerHTML = avatars.render(cfg, 40, opts);
        avatars.hydrate(holder);
      }
    }
  }
  customElements.define('summon-wordmark', class extends SummonHead {});
  customElements.define('summon-brand-avatar', class extends SummonHead {});
  function refreshColor() {
    if (document.hidden || Date.now() < nextColor) return;
    usePalette(pick(brandPalettes.filter(item => item.id !== wordmarkFace.id)));
    nextColor = Date.now() + (12 + Math.random() * 6) * 60000;
    heads.forEach(head => head.paint());
  }
  setInterval(refreshColor, 30000);
  document.addEventListener('visibilitychange', refreshColor);
})();
