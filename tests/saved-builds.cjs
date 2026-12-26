const assert = require('node:assert/strict'),
  test = require('node:test');
const { create, isExact } = require('../dist/saved-builds.js');
const UI = require('../dist/saved-builds-ui.js');
function fakeIDB(allow = Infinity) {
  const database = new Map();
  return {
    open(name) {
      const r = {};
      setImmediate(() => {
        const init = !database.has(name);
        if (init) database.set(name, new Map());
        const base = database.get(name);
        const result = {
          close() {},
          objectStoreNames: { contains: (k) => base.has(k) },
          createObjectStore(k) {
            base.set(k, new Map());
          },
          transaction(names, mode) {
            const t = { error: null },
              stage = new Map(names.map((k) => [k, new Map(base.get(k))]));
            let n = 0,
              ended = false;
            function end() {
              setImmediate(() => {
                if (n || ended) return;
                ended = true;
                if (mode === 'readwrite') for (const [k, v] of stage) base.set(k, v);
                t.oncomplete?.();
              });
            }
            function job(fn) {
              if (ended) throw Error('Test transaction ended early');
              const r = {};
              n++;
              setImmediate(() => {
                if (ended) return;
                try {
                  r.result = fn();
                  r.onsuccess?.();
                } catch (e) {
                  r.error = e;
                  r.onerror?.();
                } finally {
                  n--;
                  end();
                }
              });
              return r;
            }
            t.abort = () => {
              if (!ended) {
                ended = true;
                t.onabort?.();
              }
            };
            t.objectStore = (key) => {
              const a = stage.get(key);
              return {
                getAll: () => job(() => Array.from(a.values(), (v) => structuredClone(v))),
                get: (k) => job(() => structuredClone(a.get(k))),
                delete: (k) => job(() => a.delete(k)),
                clear: () => job(() => a.clear()),
                put: (v, k) =>
                  job(() => {
                    if (v instanceof Blob && v.size > allow) {
                      const e = Error('simulated quota');
                      e.name = 'QuotaExceededError';
                      throw e;
                    }
                    a.set(k ?? v.id, structuredClone(v));
                  }),
              };
            };
            end();
            return t;
          },
        };
        r.result = result;
        if (init) r.onupgradeneeded?.();
        r.onsuccess?.();
      });
      return r;
    },
  };
}
const f = (s, n = 'build.schem') =>
  new File([s], n, { lastModified: 1720000123456, type: 'application/octet-stream' });
test('bytes and metadata persist in a reopened origin store but do not leak between names', async () => {
  const indexedDB = fakeIDB(),
    s = create({ indexedDB });
  const q = await s.save(f('BVT3payload', 'castle.blockview'), 'North keep', { format: 'BVT3' });
  assert.deepEqual(q, {
    id: q.id,
    filename: 'castle.blockview',
    displayName: 'North keep',
    modified: 1720000123456,
    size: 11,
    savedAt: q.savedAt,
    type: 'application/octet-stream',
    format: 'BVT3',
  });
  assert.equal((await s.list())[0].id, q.id);
  s.close();
  const t = create({ indexedDB }),
    got = await t.get(q.id);
  assert.ok(got instanceof File);
  assert.equal(got.name, q.filename);
  assert.equal(await got.text(), 'BVT3payload');
  assert.equal(await isExact(got), true);
  assert.deepEqual(await create({ indexedDB, dbName: 'private-instance' }).list(), []);
});
test('shape recognition is exact magic, independent of file name', async () => {
  assert.equal(await isExact(f('BVT3abcdef', 'file.schem')), true);
  assert.equal(await isExact(f('BVT2', 'file.blockview')), false);
  assert.equal(await isExact(f('BVT')), false);
});
test('aliases deduplicate by bytes and bounds never evict or drop a saved build', async () => {
  const s = create({ indexedDB: fakeIDB(), maxCount: 2, maxBytes: 19, maxFileBytes: 17 });
  const a = await s.save(f('original'), 'A'),
    b = await s.save(f('original', 'same2.schem'), 'Renamed');
  assert.equal(a.id, b.id);
  assert.equal((await s.list()).length, 1);
  await assert.rejects(s.save(f('other file going'), 'Too many bytes'), /local limit/);
  const c = await s.save(new Blob(['new']), 'B', { filename: 'add.litematic' });
  assert.equal((await s.get(c.id)).name, 'add.litematic');
  await assert.rejects(s.save(f('third'), 'C'), /2 saved builds/);
  await assert.rejects(s.save(f('0123456789abcdefghijkl'), 'A'), /per-file/);
  assert.equal((await s.list()).length, 2);
  await s.remove(b.id);
  assert.equal(await s.get(a.id), null);
  await s.clear();
  assert.deepEqual(await s.list(), []);
});
test('quota failure is understandable and both records roll back', async () => {
  const s = create({ indexedDB: fakeIDB(5) });
  await assert.rejects(s.save(f('longer')), /no more space/);
  assert.deepEqual(await s.list(), []);
  assert.equal(await (await s.get((await s.save(f('short'))).id)).text(), 'short');
});
class Node {
  constructor(tag, d) {
    Object.assign(this, {
      tag,
      ownerDocument: d,
      children: [],
      style: {},
      handlers: {},
      value: '',
      textContent: '',
    });
  }
  append(...args) {
    this.children.push(...args);
  }
  replaceChildren(...args) {
    this.children = args;
  }
  setAttribute(k, v) {
    this[k] = v;
  }
  addEventListener(k, fn) {
    this.handlers[k] = fn;
  }
}
test('dropdown passes metadata to opener and clear/remove require confirmation', async () => {
  const d = { createElement: (t) => new Node(t, d) },
    container = new Node('div', d),
    store = create({ indexedDB: fakeIDB() });
  const calls = [];
  let approved = false;
  const ctrl = UI.mount(container, {
    store,
    open: (file, metadata) => {
      calls.push([file, metadata]);
      return true;
    },
    confirm: () => approved,
  });
  const a = await ctrl.remember(f('data'), 'Castle'),
    [row] = container.children;
  const [label, folder] = row.children,
    [, rem, clear] = folder.children[1].children;
  const menu = label.children.find((e) => e.tag === 'select');
  menu.value = a.id;
  await menu.handlers.change();
  assert.equal(calls[0][0].name, 'build.schem');
  assert.equal(calls[0][1].id, a.id);
  await rem.handlers.click();
  assert.equal((await store.list()).length, 1);
  approved = true;
  await clear.handlers.click();
  assert.deepEqual(await store.list(), []);
});
test('demo or another unsaved view clears the active option without removing a local file', async () => {
  const d = { createElement: (t) => new Node(t, d) },
    container = new Node('div', d),
    store = create({ indexedDB: fakeIDB() });
  const opened = [];
  const ctrl = UI.mount(container, {
    store,
    open: (f) => {
      opened.push(f.name);
      return true;
    },
  });
  const first = await ctrl.remember(f('one'), 'First');
  const [label, folder] = container.children[0].children,
    remove = folder.children[1].children[1],
    select = label.children.find((e) => e.tag === 'select');
  assert.equal(select.value, first.id);
  ctrl.clearSelection();
  assert.equal(select.value, '');
  assert.equal(remove.disabled, true);
  select.value = first.id;
  await select.handlers.change();
  assert.equal(select.value, first.id);
  assert.deepEqual(opened, ['build.schem']);
  assert.equal((await store.list()).length, 1);
});
test('late local save or reopen does not become selected after user returns to Demo', async () => {
  const d = { createElement: (t) => new Node(t, d) },
    container = new Node('div', d),
    store = create({ indexedDB: fakeIDB() });
  let finish;
  const ctrl = UI.mount(container, {
    store,
    open: () =>
      new Promise((r) => {
        finish = r;
      }),
  });
  const save = ctrl.remember(f('one'), 'First');
  ctrl.clearSelection();
  const first = await save,
    select = container.children[0].children[0].children.find((e) => e.tag === 'select');
  assert.equal(select.value, '');
  assert.equal((await store.list()).length, 1);
  select.value = first.id;
  const opening = select.handlers.change();
  while (!finish) await new Promise((r) => setImmediate(r));
  ctrl.clearSelection();
  finish(true);
  await opening;
  assert.equal(select.value, '');
});
