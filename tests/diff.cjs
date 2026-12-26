const test = require('node:test'),
  assert = require('node:assert/strict');
require('../dist/core.js');
require('../dist/diff.js');
const D = globalThis.BlockDiff,
  C = globalThis.BlockCore;
const p = ['minecraft:air', 'minecraft:stone', 'minecraft:spruce_planks'];
const m = (dims, data, palette = p, origin = [0, 0, 0]) =>
  C.build('fixture', dims, palette, Uint16Array.from(data), origin);
test('classifies occupied voxels once and reports materials and world coordinates', () => {
  const a = m([4, 1, 1], [1, 1, 0, 2], p, [20, 40, -5]),
    b = m([4, 1, 1], [1, 2, 1, 0], p, [20, 40, -5]);
  const q = D.compare(a, b);
  assert.deepEqual(q.counts, { added: 1, removed: 1, replaced: 1, unchanged: 1, total: 3 });
  assert.deepEqual(
    q.changes.map((k) => [k.type, k.x, k.y, k.z, k.before, k.after]),
    [
      ['replaced', 21, 40, -5, p[1], p[2]],
      ['removed', 23, 40, -5, p[2], null],
      ['added', 22, 40, -5, null, p[1]],
    ],
  );
  assert.deepEqual(q.bounds, { min: [21, 40, -5], max: [23, 40, -5] });
  assert.deepEqual(
    q.materials.map((k) => k.net),
    [0, 0],
  );
});
test('natural default honors origin, offset aligns builds and sorts property keys', () => {
  const a = m([1, 1, 1], [1], ['air', 'fence[east=true,north=false]'], [2, 3, 4]);
  const b = m([1, 1, 1], [1], ['air', 'fence[north=false,east=true]'], [12, -7, 4]);
  assert.deepEqual(D.compare(a, b).counts, {
    added: 1,
    removed: 1,
    replaced: 0,
    unchanged: 0,
    total: 2,
  });
  const d = D.compare(a, b, [-10, 10, 0]);
  assert.equal(d.counts.unchanged, 1);
  assert.equal(d.bounds, null);
});
test('rotates non-square geometry and vanilla directional properties around revision origin', () => {
  const a = m([1, 1, 2], [1, 2], ['air', 'stair[facing=east,half=bottom]', 'log[axis=z]'], [1, 0, 1]);
  const b = m([2, 1, 1], [1, 2], ['air', 'stair[half=bottom,facing=north]', 'log[axis=x]'], [0, 0, 0]);
  assert.equal(D.compare(a, b, [1, 0, 1], { rotation: 1 }).counts.unchanged, 2);
  const d = m([1, 1, 1], [1], ['air', 'fence[east=true,south=false]']);
  const c = m([1, 1, 1], [1], ['air', 'fence[north=true,east=false]']);
  assert.equal(D.compare(d, c, [0, 0, 0], { rotation: 1 }).counts.total, 0);
});
test('list cap is independent from complete aggregation and bounds', () => {
  const a = m([2, 1, 1], [0, 0]),
    b = m([2, 1, 1], [1, 1]);
  const d = D.compare(a, b, undefined, { maxChanges: 0 });
  assert.equal(d.counts.added, 2);
  assert.equal(d.changes.length, 0);
  assert.equal(d.truncated, true);
  assert.deepEqual(d.bounds, { min: [0, 0, 0], max: [1, 0, 0] });
});
test('large gaps do not allocate or iterate the union volume', () => {
  const a = m([1, 1, 1], [1], p, [-100000, 6, 0]),
    b = m([1, 1, 1], [2], p, [100000, 6, 0]);
  assert.equal(D.compare(a, b).counts.total, 2);
});
test('bad dimensions and limits, grids, indices, offsets, and rotations fail early', () => {
  const a = m([1, 1, 1], [1]);
  assert.throws(() => D.compare(a, { ...a, dim: [1000, 1000, 1000] }), /cell budget/);
  assert.throws(() => D.compare(a, { ...a, grid: new Uint16Array(0) }), /invalid voxel grid/);
  assert.throws(() => D.compare(a, m([1, 1, 1], [112])), /missing palette/);
  assert.throws(() => D.compare(a, a, [1, 2, NaN]), /integer/);
  assert.throws(() => D.compare(a, a, undefined, { rotation: 4 }), /quarter turns/);
  assert.throws(() => D.compare(a, a, undefined, { maxChanges: 200000 }), /100,000/);
});
