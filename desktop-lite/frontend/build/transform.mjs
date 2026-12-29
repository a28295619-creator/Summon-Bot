export function normalizeLf(text) {
  return String(text).replace(/\r\n/g, '\n');
}

export function replaceExactOnce(content, fileLabel, stepLabel, target, replacement) {
  const normTarget = normalizeLf(target);
  const normReplacement = normalizeLf(replacement);
  const firstIdx = content.indexOf(normTarget);
  if (firstIdx === -1) {
    throw new Error(`[lite-frontend-build] Transform failed in ${fileLabel} (${stepLabel}): target anchor not found.`);
  }
  const secondIdx = content.indexOf(normTarget, firstIdx + normTarget.length);
  if (secondIdx !== -1) {
    throw new Error(`[lite-frontend-build] Transform failed in ${fileLabel} (${stepLabel}): target anchor matched multiple times.`);
  }
  return content.slice(0, firstIdx) + normReplacement + content.slice(firstIdx + normTarget.length);
}

// Keep localized labels out of build anchors. Both boundaries are source
// structure, and replaceExactOnce still guards against ambiguous edits.
export function replaceSection(code, label, step, start, end, replacement) {
  const first = code.indexOf(start);
  const last = code.indexOf(end, first + start.length);
  if (first < 0 || last < 0 || first !== code.lastIndexOf(start)) {
    throw new Error(`[lite-frontend-build] Invalid section in ${label} (${step})`);
  }
  const section = code.slice(first, last);
  const next = typeof replacement === 'function' ? replacement(section) : replacement;
  return replaceExactOnce(code, label, step, section, next);
}
