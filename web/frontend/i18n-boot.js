(() => {
  'use strict';

  const SCOPE_HINT_KEY = 'summon:lang-scope:v1';
  const IDB_NAME = 'summon-ui-language-v1';
  const IDB_STORE = 'state';
  const IDB_KEY = 'store';

  function readInitialScope() {
    try {
      if (window.SummonLite?.isLite && window.SummonLiteScope?.getScope) {
        const liteUser = window.SummonLiteScope.getScope()?.userId;
        return typeof liteUser === 'string' ? liteUser.trim() : '';
      }
      const saved = localStorage.getItem(SCOPE_HINT_KEY);
      return typeof saved === 'string' ? saved.trim() : '';
    } catch {
      return '';
    }
  }

  function readWebIdbStore() {
    return new Promise(resolve => {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }
      try {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        };
        req.onerror = () => resolve(null);
        req.onsuccess = () => {
          const db = req.result;
          try {
            const tx = db.transaction(IDB_STORE, 'readonly');
            const getReq = tx.objectStore(IDB_STORE).get(IDB_KEY);
            getReq.onsuccess = () => {
              // An empty store is an authoritative epoch zero. null denotes a failed read.
              const res = getReq.result ?? { epoch: 0 };
              try { db.close(); } catch {}
              resolve(res);
            };
            getReq.onerror = () => {
              try { db.close(); } catch {}
              resolve(null);
            };
          } catch {
            try { db.close(); } catch {}
            resolve(null);
          }
        };
      } catch {
        resolve(null);
      }
    });
  }

  async function readInitialHostSnapshot(initialScope) {
    if (window.SummonDesktop && typeof window.SummonDesktop.readLanguage === 'function') {
      try {
        const snap = await window.SummonDesktop.readLanguage(initialScope);
        if (snap && typeof snap === 'object' && typeof snap.locale === 'string') {
          return { kind: 'desktop', scope: initialScope, snapshot: snap, idbStore: null };
        }
      } catch {}
    }
    if (window.SummonLite?.isLite) {
      try {
        const res = await fetch(`/lite/language?scope=${encodeURIComponent(initialScope)}`, {
          method: 'GET',
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
        });
        if (res.ok) {
          const snap = await res.json();
          if (snap && typeof snap === 'object' && typeof snap.locale === 'string') {
            return { kind: 'lite', scope: initialScope, snapshot: snap, idbStore: null };
          }
        }
      } catch {}
    }
    if (window.SummonDesktop || window.SummonLite?.isLite) {
      return { kind: window.SummonLite?.isLite ? 'lite' : 'desktop', scope: initialScope };
    }
    const idbStore = await readWebIdbStore();
    return {
      kind: 'web',
      scope: initialScope,
      snapshot: null,
      idbStore,
    };
  }

  async function fetchRawTable(path) {
    const res = await fetch(path, { credentials: 'same-origin', cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status} loading ${path}`);
    return res.text();
  }

  const initialScope = readInitialScope();
  window.__SUMMON_READ_LANGUAGE_STORE__ = readWebIdbStore;
  window.__SUMMON_I18N_BOOT__ = Promise.all([
    fetchRawTable('/i18n/meta.json').then(async rawMeta => {
      const { tables } = JSON.parse(rawMeta);
      const rawTables = await Promise.all(tables.map(table => fetchRawTable('/i18n/' + table.file)));
      return { rawMeta, rawTables };
    }),
    readInitialHostSnapshot(initialScope),
  ]).then(([catalog, hostInit]) => {
    window.__SUMMON_I18N_DATA__ = catalog;
    return { ...catalog, hostInit };
  });
})();
