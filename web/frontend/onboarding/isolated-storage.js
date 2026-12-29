// Instantiate this before the sidebar, canvas and chat modules in the child document.
// Even reads (folder names, pinned rooms and previous drafts) must stay out of lessons.
if (window === window.top || !window.frameElement?.hasAttribute('data-summon-guide')) {
  throw new Error('The guide requires its own document');
}
for (const name of ['localStorage', 'sessionStorage']) {
  const items = new Map();
  Object.defineProperty(window, name, {
    value: {
      getItem: (key) => items.get(String(key)) ?? null,
      setItem: (key, value) => items.set(String(key), String(value)),
      removeItem: (key) => items.delete(String(key)),
      clear: () => items.clear(),
      key: (index) => [...items.keys()][index] ?? null,
      get length() {
        return items.size;
      },
    },
  });
}
