'use strict';
(function (G) {
  const DEFAULTS = Object.freeze({
    dbName: 'blockview-saved-builds-v1',
    maxCount: 12,
    maxBytes: 120_000_000,
    maxFileBytes: 30_000_000,
  });
  const request = (r) =>
    new Promise((resolve, reject) => {
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error || Error('Local storage request failed.'));
    });
  const completion = (t) =>
    new Promise((resolve, reject) => {
      t.oncomplete = () => resolve();
      t.onabort = () => reject(t.error || Error('Local storage transaction was canceled.'));
      t.onerror = () => {};
    });
  const message = (e) =>
    e?.name === 'QuotaExceededError'
      ? Error(
          'This browser has no more space for saved builds. Remove a saved build or free browser storage and try again.',
        )
      : e;
  async function isExact(file) {
    if (!file || file.size < 4) return false;
    return new Uint8Array(await file.slice(0, 4).arrayBuffer()).every(
      (x, i) => x === [66, 86, 84, 51][i],
    );
  }
  function create(options = {}) {
    const cfg = { ...DEFAULTS, ...options };
    let idb = options.indexedDB;
    if (!idb)
      try {
        idb = G.indexedDB;
      } catch {}
    const { dbName, maxCount, maxBytes, maxFileBytes } = cfg;
    if (
      typeof dbName !== 'string' ||
      !dbName.length ||
      ![maxCount, maxBytes, maxFileBytes].every((v) => Number.isSafeInteger(v) && v > 0) ||
      maxFileBytes > maxBytes
    )
      throw Error('Invalid local schematic storage settings.');
    let pending = null,
      db,
      seq = 0;
    function connect() {
      if (db) return Promise.resolve(db);
      if (!idb) return Promise.reject(Error('Local saved builds are unavailable in this browser.'));
      if (!pending) {
        pending = new Promise((resolve, reject) => {
          const r = idb.open(dbName, 1);
          let abandoned = false;
          r.onupgradeneeded = () => {
            const x = r.result;
            if (!x.objectStoreNames.contains('metadata'))
              x.createObjectStore('metadata', { keyPath: 'id' });
            if (!x.objectStoreNames.contains('files')) x.createObjectStore('files');
          };
          r.onblocked = () => {
            abandoned = true;
            reject(Error('Close other tabs using this library, then try again.'));
          };
          r.onerror = () => reject(r.error || Error('Could not open local saved builds.'));
          r.onsuccess = () => {
            if (abandoned) {
              r.result.close();
              return;
            }
            const live = (db = r.result);
            live.onversionchange = () => {
              live.close();
              if (db === live) db = null;
              pending = null;
            };
            live.onclose = () => {
              if (db === live) db = null;
              pending = null;
            };
            resolve(live);
          };
        }).catch((e) => {
          pending = null;
          throw message(e);
        });
      }
      return pending;
    }
    async function transact(stores, mode, run) {
      const ready = await connect(),
        t = ready.transaction(stores, mode),
        done = completion(t);
      done.catch(() => {});
      try {
        const ans = await run(t);
        await done;
        return ans;
      } catch (e) {
        try {
          t.abort();
        } catch {}
        throw message(e);
      }
    }
    async function calculateId(file) {
      if (G.crypto?.subtle) {
        try {
          const digest = new Uint8Array(
            await G.crypto.subtle.digest('SHA-256', await file.arrayBuffer()),
          );
          return 's-' + Array.from(digest, (x) => x.toString(16).padStart(2, '0')).join('');
        } catch {} // In restricted contexts use unique IDs rather than treating unrelated files as duplicates.
      }
      return (
        'l-' +
        (G.crypto?.randomUUID?.() ??
          Date.now().toString(36) +
            '-' +
            (++seq).toString(36) +
            '-' +
            Math.random().toString(36).slice(2))
      );
    }
    function clean(value, fallback, max = 180) {
      return (
        (typeof value === 'string'
          ? value
              .replace(/[\u0000-\u001f\u007f]/g, '')
              .trim()
              .slice(0, max)
          : '') || fallback
      );
    }
    async function save(file, displayName, { filename, format } = {}) {
      if (!(file instanceof G.Blob) || file.size < 1)
        throw Error('Choose a nonempty schematic to save.');
      if (file.size > maxFileBytes)
        throw Error(
          'This schematic exceeds the per-file local limit (' +
            Math.floor(maxFileBytes / 1_000_000) +
            ' MB).',
        );
      const name = clean(filename ?? file.name, 'Untitled.schem', 255),
        title = clean(displayName, name);
      const id = await calculateId(file),
        savedAt = Date.now(),
        modified = Number.isFinite(file.lastModified) ? file.lastModified : savedAt;
      const entry = {
        id,
        filename: name,
        displayName: title,
        modified,
        size: file.size,
        savedAt,
        type: file.type || '',
      };
      if (format) entry.format = clean(format, '', 20);
      return transact(['metadata', 'files'], 'readwrite', async (t) => {
        const meta = t.objectStore('metadata'),
          data = t.objectStore('files'),
          all = await request(meta.getAll());
        const previous = all.find((x) => x.id === id),
          occupied = all.filter((r) => r.id !== id).reduce((n, r) => n + r.size, 0);
        if (!previous && all.length >= maxCount)
          throw Error(
            'This library allows ' + maxCount + ' saved builds. Remove one before saving another.',
          );
        if (occupied + file.size > maxBytes)
          throw Error(
            'This library exceeds its ' +
              Math.floor(maxBytes / 1_000_000) +
              ' MB local limit. Remove a saved build and try again.',
          );
        const saves = [request(meta.put(entry))];
        if (!previous) saves.push(request(data.put(file.slice(0, file.size, file.type), id)));
        await Promise.all(saves);
        return entry;
      });
    }
    function list() {
      return transact(['metadata'], 'readonly', async (t) =>
        (await request(t.objectStore('metadata').getAll())).sort(
          (a, b) => b.savedAt - a.savedAt || a.displayName.localeCompare(b.displayName),
        ),
      );
    }
    function get(id) {
      if (typeof id !== 'string' || !id) return Promise.resolve(null);
      return transact(['metadata', 'files'], 'readonly', async (t) => {
        const [entry, blob] = await Promise.all([
          request(t.objectStore('metadata').get(id)),
          request(t.objectStore('files').get(id)),
        ]);
        if (!entry || !blob) return null;
        if (typeof G.File === 'function')
          return new G.File([blob], entry.filename, { type: entry.type, lastModified: entry.modified });
        // Compatibility for older embedded mobile webviews without a File constructor.
        return Object.assign(blob, { name: entry.filename, lastModified: entry.modified });
      });
    }
    function remove(id) {
      if (typeof id !== 'string' || !id) return Promise.reject(Error('Choose a saved build to remove.'));
      return transact(['metadata', 'files'], 'readwrite', (t) =>
        Promise.all([
          request(t.objectStore('metadata').delete(id)),
          request(t.objectStore('files').delete(id)),
        ]).then(() => undefined),
      );
    }
    function clear() {
      return transact(['metadata', 'files'], 'readwrite', (t) =>
        Promise.all([
          request(t.objectStore('metadata').clear()),
          request(t.objectStore('files').clear()),
        ]).then(() => undefined),
      );
    }
    function close() {
      if (db) db.close();
      db = null;
      pending = null;
    }
    return {
      list,
      save,
      get,
      remove,
      clear,
      close,
      limits: Object.freeze({ maxCount, maxBytes, maxFileBytes }),
    };
  }
  const api = { DEFAULTS, create, isExact };
  if (typeof module === 'object') module.exports = api;
  else G.WorkbenchSavedBuilds = api;
})(typeof globalThis === 'object' ? globalThis : this);
