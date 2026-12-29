export function parseSingleElement(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = String(html || '').trim();
  return tpl.content.firstElementChild;
}

// Preserve a live IME field only when the new form still owns that exact
// question. Keep its ancestor path attached and replace the surrounding controls.
function keepPromptInput(root, fresh) {
  const active = document.activeElement;
  const selector = '.prompt-custom-input, .exec-prompt-input';
  if (!active?.matches?.(selector) || !root.contains(active)) return false;
  const match = [...fresh.querySelectorAll(selector)].find(input =>
    ['data-exec-key', 'data-msg-id', 'data-qid', 'data-mode', 'type'].every(name =>
      input.getAttribute(name) === active.getAttribute(name)));
  if (!match || match.disabled) return false;
  const path = [];
  let current = active, next = match;
  while (current !== root && next !== fresh) {
    if (!current || !next || current.nodeName !== next.nodeName) return false;
    path.push([current, next]);
    current = current.parentNode;
    next = next.parentNode;
  }
  if (current !== root || next !== fresh) return false;
  if (fresh.nodeType === 1) path.push([root, fresh]);
  for (const [kept, incoming] of path) {
    for (const name of kept.getAttributeNames()) {
      if (name !== 'value' && !incoming.hasAttribute(name)) kept.removeAttribute(name);
    }
    for (const name of incoming.getAttributeNames()) {
      if (name !== 'value' && kept.getAttribute(name) !== incoming.getAttribute(name)) {
        kept.setAttribute(name, incoming.getAttribute(name));
      }
    }
    if (kept === root) break;
    const parent = kept.parentNode;
    for (const child of [...parent.childNodes]) if (child !== kept) child.remove();
    while (incoming.previousSibling) parent.insertBefore(incoming.parentNode.firstChild, kept);
    while (incoming.nextSibling) parent.appendChild(incoming.nextSibling);
  }
  return true;
}

export function patchPromptRegion(container, html, refreshLabels) {
  if (refreshLabels?.(container, html, { strict: true })) return;
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  if (!keepPromptInput(container, tpl.content)) container.replaceChildren(tpl.content);
  window.SummonAvatars?.hydrate?.(container);
}

export function reconcileKeyedChildren(container, items, { animateNew = false, preserveDetails = false, refreshLabels = null } = {}) {
  if (!container._keyedMap) container._keyedMap = new Map();
  const map = container._keyedMap;
  const desired = new Set();
  const toHydrate = [];
  const toAnimate = [];

  for (const item of items) {
    desired.add(item.key);
    let rec = map.get(item.key);
    if (!rec || !rec.el?.isConnected) {
      const el = parseSingleElement(item.renderHtml());
      if (!el) continue;
      rec = { el, sig: item.sig, language: item.language, avatarSig: item.avatarSig || '' };
      map.set(item.key, rec);
      toHydrate.push(el);
      if (animateNew && item.animatable) toAnimate.push(el);
    } else if (rec.sig !== item.sig || rec.language !== item.language) {
      const htmlStr = item.renderHtml();
      const nextEl = parseSingleElement(htmlStr);
      if (!nextEl) continue;
      if (refreshLabels && rec.sig === item.sig && rec.language !== item.language &&
          refreshLabels(rec.el, nextEl.innerHTML, { strict: true })) {
        rec.language = item.language;
        if (item.onAvatarSync && rec.avatarSig !== (item.avatarSig || '')) {
          item.onAvatarSync(rec.el);
          rec.avatarSig = item.avatarSig || '';
        }
        continue;
      }
      let openDetails = null;
      if (preserveDetails) {
        const dets = rec.el.querySelectorAll('details');
        if (dets.length) openDetails = [...dets].map(d => d.open);
      }
      if (nextEl) {
        if (openDetails) {
          const nextDets = nextEl.querySelectorAll('details');
          openDetails.forEach((wasOpen, idx) => { if (wasOpen && nextDets[idx]) nextDets[idx].open = true; });
        }
        if (!keepPromptInput(rec.el, nextEl)) {
          rec.el.replaceWith(nextEl);
          rec.el = nextEl;
        }
        rec.language = item.language;
        rec.sig = item.sig;
        rec.avatarSig = item.avatarSig || '';
        toHydrate.push(rec.el);
      }
    } else if (item.onAvatarSync && rec.avatarSig !== (item.avatarSig || '')) {
      rec.avatarSig = item.avatarSig || '';
      item.onAvatarSync(rec.el);
    }
  }

  for (const [key, rec] of map) {
    if (!desired.has(key)) {
      rec.el?.remove();
      map.delete(key);
    }
  }

  let cursor = container.firstElementChild;
  for (const item of items) {
    const rec = map.get(item.key);
    if (!rec?.el) continue;
    if (rec.el === cursor) {
      cursor = cursor.nextElementSibling;
    } else {
      container.insertBefore(rec.el, cursor);
    }
  }

  for (const el of toHydrate) window.SummonAvatars?.hydrate?.(el);
  for (const el of toAnimate) window.SummonMotion?.animateEnter?.(el, 12, 260);
}
