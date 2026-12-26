'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  { gzipSync } = require('node:zlib');
const { openLocal, checkLocalSections } = require('../dist/exact-review/exact.js');
const fs = require('node:fs'),
  path = require('node:path');
function raw({ x = 0, y = 0, z = 0, state = 0, mask = 0, count = 1 } = {}) {
  const r = Buffer.alloc(14);
  r.writeUInt32LE(count, 0);
  [x, y, z, state, mask].forEach((v, i) => r.writeUInt16LE(v, 4 + i * 2));
  return r;
}
function file(parts) {
  const m = {
    name: 'Test',
    shapeXYZ: [2, 2, 2],
    palette: [{ Name: 'minecraft:stone', Properties: {} }],
    used: [0],
    tiles: parts.map((p, i) => ({
      file: 't' + i + '.gz',
      count: 1,
      compressedBytes: p.length,
      bounds: [0, 0, 0, 2, 2, 2],
    })),
  };
  const json = Buffer.from(JSON.stringify(m)),
    head = Buffer.alloc(8);
  head.write('BVT3');
  head.writeUInt32LE(json.length, 4);
  return new Blob([head, json, ...parts]);
}
test('fully validates all sections and reports progress', async () => {
  const f = file([gzipSync(raw()), gzipSync(raw({ x: 1, mask: 63 }))]),
    p = [];
  assert.equal(
    await checkLocalSections(
      await openLocal(f),
      () => true,
      (n, t) => p.push([n, t]),
    ),
    true,
  );
  assert.deepEqual(p, [
    [1, 2],
    [2, 2],
  ]);
});
test('corrupted compressed data in a later section never passes pre-save', async () => {
  const valid = gzipSync(raw()),
    broken = Buffer.alloc(valid.length);
  const src = await openLocal(file([valid, broken]));
  assert.ok(src);
  await assert.rejects(checkLocalSections(src), /Cannot read section 2 of 2/);
});
test('rejects malformed record headers, out-of-bounds cells, unknown palette and invalid face masks', async () => {
  for (const opt of [{ count: 2 }, { x: 2 }, { state: 1 }, { mask: 64 }]) {
    const s = await openLocal(file([gzipSync(raw(opt))]));
    await assert.rejects(checkLocalSections(s), /Malformed|Invalid block/);
  }
});
test('superseded imports do not continue validating or reach a save', async () => {
  const s = await openLocal(file([gzipSync(raw()), gzipSync(raw())]));
  let active = true,
    n = 0;
  assert.equal(
    await checkLocalSections(
      s,
      () => active,
      () => {
        active = false;
        n++;
      },
    ),
    false,
  );
  assert.equal(n, 1);
});
test('Workbench validates before library save; exact review return label matches its action', () => {
  const dist = path.join(__dirname, '../dist'),
    app = fs.readFileSync(path.join(dist, 'app.js'), 'utf8');
  const start = app.indexOf('async function importFile'),
    validate = app.indexOf('BlockviewExact.checkLocalSections', start),
    save = app.indexOf('savedLibrary?.remember', start);
  assert.ok(start >= 0 && validate > start && save > validate);
  assert.match(
    fs.readFileSync(path.join(dist, 'exact-review/index.html'), 'utf8'),
    /id="workbench-return"\s+hidden\s*>\s*Back to Workbench\s*</,
  );
  assert.match(
    fs.readFileSync(path.join(dist, 'exact-review/viewer.js'), 'utf8'),
    /hg\.onclick\s*=\s*\(\)\s*=>\s*location.assign\(backLink.href\)/,
  );
});
