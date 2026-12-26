'use strict';
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  crypto = require('node:crypto'),
  zlib = require('node:zlib'),
  fs = require('node:fs'),
  vm = require('node:vm');
const link = require('../dist/exact-review/link.js');
require('../dist/core.js');
const C = globalThis.BlockCore;
const id = '84ad6486c8b81445f809712d19009652',
  k = Buffer.alloc(32, 123),
  hash = '#view=' + id + '.' + k.toString('base64url');
function encrypt(bytes) {
  const iv = crypto.randomBytes(12),
    gcm = crypto.createCipheriv('aes-256-gcm', k, iv);
  gcm.setAAD(Buffer.from('blockview-link-v1/' + id));
  return Buffer.concat([iv, gcm.update(bytes), gcm.final(), gcm.getAuthTag()]);
}
const u16 = (v) => {
  const out = Buffer.alloc(2);
  out.writeUInt16BE(v);
  return out;
};
const i32 = (v) => {
  const out = Buffer.alloc(4);
  out.writeInt32BE(v);
  return out;
};
const string = (v) => {
  const b = Buffer.from(v);
  return Buffer.concat([u16(b.length), b]);
};
const tag = (t, name, v) => Buffer.concat([Buffer.from([t]), string(name), v]);
const group = (name, ...children) => tag(10, name, Buffer.concat([...children, Buffer.from([0])]));
function sponge() {
  return zlib.gzipSync(
    group(
      'Schematic',
      tag(2, 'Width', u16(2)),
      tag(2, 'Height', u16(1)),
      tag(2, 'Length', u16(2)),
      tag(3, 'Version', i32(3)),
      group('Metadata', tag(8, 'Name', string('Linked test tower'))),
      tag(11, 'Offset', Buffer.concat([3, -33, 11, 72].map(i32))),
      group(
        'Blocks',
        group('Palette', tag(3, 'minecraft:air', i32(0)), tag(3, 'minecraft:stone', i32(1))),
        tag(7, 'Data', Buffer.concat([i32(4), Buffer.from([1, 0, 1, 1])])),
      ),
    ),
  );
}
function v1(kind = 'castle') {
  const m = Buffer.from(
    JSON.stringify({
      name: 'Linked v1 tower',
      kind,
      shape: [1, 2, 2],
      origin: [-33, 11, 72],
      palette: [{ Name: 'minecraft:air' }, { Name: 'minecraft:stone' }],
    }),
  );
  const head = Buffer.alloc(4);
  head.writeUInt32LE(m.length);
  return zlib.gzipSync(Buffer.concat([head, m, Buffer.from([1, 0, 0, 0, 1, 0, 1, 0])]));
}
test('shared asset is encrypted in flight, authenticates, and is opened by the regular block importer', async () => {
  for (const [data, extension, name] of [
    [sponge(), 'schem', 'Linked test tower'],
    [v1(), 'blockview', 'Linked v1 tower'],
  ]) {
    const encrypted = encrypt(data),
      seen = [];
    const unlocked = await link.open(
      hash,
      async (path, options) => {
        seen.push([path, options]);
        return new Response(encrypted);
      },
      crypto.webcrypto.subtle,
    );
    assert.deepEqual(seen, [
      [
        'views/' + id + '.bin',
        { credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer' },
      ],
    ]);
    assert.ok(!JSON.stringify(seen).includes(k.toString('base64url')));
    const found = await C.loadLinked(unlocked);
    assert.equal(found.extension, extension);
    assert.equal(found.model.name, name);
    assert.deepEqual(found.model.dim, [2, 1, 2]);
    assert.deepEqual(found.model.origin, [-33, 11, 72]);
    assert.deepEqual([...found.model.grid], [1, 0, 1, 1]);
    assert.deepEqual(await C.load(new File([unlocked], 'saved.' + extension)), found.model);
  }
});
test('missing, malformed, unavailable, tampered, and non-volume links fail distinctly', async () => {
  const dontFetch = () => assert.fail('unexpected fetch');
  assert.equal(await link.open('#unrelated', dontFetch, crypto.webcrypto.subtle), null);
  await assert.rejects(link.open('#view=bad', dontFetch, crypto.webcrypto.subtle), /invalid/);
  await assert.rejects(
    link.open(hash, async () => new Response('', { status: 404 }), crypto.webcrypto.subtle),
    /unavailable/,
  );
  const broken = encrypt(v1());
  broken[25] ^= 255;
  await assert.rejects(
    link.open(hash, async () => new Response(broken), crypto.webcrypto.subtle),
    /could not be unlocked/,
  );
  await assert.rejects(C.loadLinked(new Blob([v1('terrain')])), /surface data only/);
  await assert.rejects(C.loadLinked(new Blob(['not a model'])), /must contain/);
});
const app = fs.readFileSync(require.resolve('../dist/app.js'), 'utf8');
function runScreen(useHash = hash) {
  const ui = {},
    reports = [],
    commits = [],
    saves = [];
  let resolve;
  const pending = new Promise((r) => {
    resolve = r;
  });
  const c = {
    workId: 0,
    linkedCopy: null,
    $: (id) => (ui[id] ??= {}),
    txt: (id, t) => reports.push([id, t]),
    previewState: (...t) => reports.push(t),
    BlockviewLink: { open: () => pending },
    C,
    requireOccupied: (m) => assert.ok(m.grid.some(Boolean)),
    setBuild: (...args) => commits.push(args),
    openTab: () => {},
    savedLibrary: {
      remember: (...args) => {
        saves.push(args);
        return { id: 'synthetic' };
      },
    },
  };
  const start = app.indexOf(' async function openLinked'),
    end = app.indexOf(' async function importFile', start);
  vm.runInNewContext(app.slice(start, end), c);
  const ready = c.openLinked(useHash);
  return { ready, resolve, reports, commits, saves, ui, c };
}
test('linked build first load bypasses saving, explicitly saving opts into the library', async () => {
  const h = runScreen();
  assert.equal(h.reports[0][0], 'loading');
  h.resolve(new Blob([sponge()]));
  await h.ready;
  assert.equal(h.commits.length, 1);
  assert.equal(h.commits[0][0].name, 'Linked test tower');
  assert.equal(h.commits[0][2].linked, true);
  assert.equal(h.saves.length, 0);
  await h.ui['link-save'].onclick();
  assert.equal(h.saves.length, 1);
  assert.equal(h.saves[0][2].filename, 'Linked test tower.schem');
});
test('missing fragment and late success/error never display a demo or override a newer selection', async () => {
  const missing = runScreen('');
  await missing.ready;
  assert.match(missing.reports.at(-1)[1], /private part.*missing/);
  assert.equal(missing.commits.length, 0);
  for (const payload of [new Blob([sponge()]), null]) {
    const h = runScreen();
    h.c.workId++;
    h.resolve(payload);
    await h.ready;
    assert.equal(h.reports.length, 1);
    assert.equal(h.commits.length, 0);
    assert.equal(h.saves.length, 0);
  }
});
