'use strict';
const assert = require('node:assert/strict');
const { inspect } = require('../dist/audit.js');
const A = 'minecraft:',
  D = [11, 8, 12],
  O = [12176, 64, 26680];
function model(cells, dim = D, origin = O) {
  const [w, h, d] = dim,
    palette = [A + 'air'],
    grid = new Uint16Array(w * h * d);
  for (const [x, y, z, s] of cells) {
    const id = palette.includes(s) ? palette.indexOf(s) : palette.push(s) - 1;
    grid[(y * d + z) * w + x] = id;
  }
  return { dim: [...dim], palette, grid, origin };
}
const several = model([
  [1, 0, 1, A + 'stone'],
  [1, 1, 1, A + 'sand'], // Supported and connected to floor.
  [8, 2, 1, A + 'red_sand'],
  [9, 2, 1, A + 'white_concrete_powder'],
  [4, 2, 3, A + 'anvil'],
  [5, 0, 3, A + 'gravel'],
  [3, 2, 3, A + 'wall_torch[facing=east]'],
  [2, 2, 3, A + 'stone'], // West wall supports east-facing torch.
  [6, 2, 5, A + 'soul_wall_torch[facing=west]'], // East support missing; unrelated stone is beside it.
  [5, 2, 5, A + 'stone'],
  [2, 3, 7, A + 'lantern[hanging=true,waterlogged=false]'],
  [2, 4, 7, A + 'stone_brick_slab[type=bottom]'],
  [5, 3, 7, A + 'soul_lantern[hanging=true]'],
  [5, 2, 7, A + 'stone'], // Stone below is not a hanging support.
  [9, 2, 8, A + 'lantern[hanging=false]'],
  [9, 3, 8, A + 'stone'], // Stone above is not a standing support.
  [3, 2, 10, A + 'torch'],
  [3, 1, 10, A + 'water'],
  [0, 1, 9, A + 'wall_torch[facing=east]'],
  [2, 1, 8, A + 'redstone_wall_torch[facing=constructor]'],
  [5, 6, 8, A + 'oak_leaves'],
  [5, 6, 9, A + 'grass'],
  [6, 6, 8, A + 'flower_pot'],
  [9, 6, 9, 'mod:sand'],
  [9, 6, 10, A + 'structure_void'],
]);
let r = inspect(several);
assert.equal(r.status, 'ok');
assert.equal(r.counts.gravity, 3);
assert.equal(r.counts.fixtures, 4);
assert.equal(r.examples.boundary.filter((x) => x.kind === 'gravity').length, 1);
assert.equal(r.examples.boundary.filter((x) => x.kind === 'fixture').length, 1);
assert.deepEqual(r.examples.gravity[0].local, [8, 2, 1]);
assert.deepEqual(
  [r.examples.gravity[0].x, r.examples.gravity[0].y, r.examples.gravity[0].z],
  [12184, 66, 26681],
);
assert.equal(r.coordinates, 'world');
assert.ok(r.examples.fixtures.find((x) => x.local.join() === '5,3,7').reason.includes('above'));
assert.ok(r.examples.fixtures.find((x) => x.local.join() === '9,2,8').reason.includes('below'));
assert.ok(r.examples.fixtures.find((x) => x.local.join() === '3,2,10').reason.includes('water'));
assert.equal(r.coverage.duplicates, false);
assert.ok(!r.examples.detached.some((v) => /leaves|flower_pot/.test(v.material)));
const simple = model([
  [1, 0, 1, A + 'stone'],
  [1, 1, 1, A + 'stone'],
  [1, 2, 1, A + 'stone'],
  [3, 3, 3, A + 'stone_bricks'],
  [3, 3, 4, A + 'mossy_stone_bricks'],
  [4, 4, 4, A + 'quartz_block'], // diagonal only
  [0, 5, 7, A + 'stone'],
  [5, 7, 7, A + 'stone'],
  [6, 5, 9, A + 'grass'],
  [7, 5, 9, A + 'spruce_leaves'],
  [8, 5, 3, A + 'spruce_planks'],
  [8, 5, 4, A + 'lantern[hanging=false]'],
]);
r = inspect(simple);
assert.equal(r.counts.detached, 3);
assert.equal(r.counts.boundary, 2);
assert.equal(r.examples.detached[0].size, 2);
assert.equal(r.examples.detached[0].structuralBlocks, 2);
assert.equal(r.examples.detached[1].size, 1);
assert.equal(r.examples.detached[2].size, 2);
assert.equal(r.examples.detached[2].structuralBlocks, 1);
assert.ok(r.examples.boundary.every((v) => v.kind === 'component'));
assert.equal(inspect(simple, { maxExamples: 0 }).examples.detached.length, 0);
assert.equal(inspect(simple, { maxExamples: 1 }).counts.detached, 3);
let partial = inspect(simple, { maxCells: 3 });
assert.equal(partial.scanned, 3);
assert.equal(partial.status, 'bounded');
assert.equal(partial.truncated, true);
assert.equal(partial.coverage.detached, false);
assert.equal(partial.counts.detached, 0);
assert.deepEqual(inspect(simple), inspect(simple));
let floating = model([
  [3, 3, 3, A + 'stone_bricks'],
  [3, 3, 4, A + 'stone'],
  [4, 3, 4, A + 'stone'],
  [7, 5, 7, A + 'stone'],
]);
r = inspect(floating);
assert.equal(r.counts.detached, 1);
assert.deepEqual(r.examples.detached[0].local, [7, 5, 7]);
assert.ok(r.notes.find((s) => s.includes('main build')));
assert.equal(inspect({}).status, 'unsupported');
assert.equal(inspect({ ...simple, origin: [0, 0, NaN] }).status, 'unsupported');
assert.equal(inspect({ ...simple, grid: [0] }).status, 'unsupported');
const boundaryOnly = model([[0, 0, 0, A + 'gravel']], [1, 1, 1], [-23, -41, 1]);
r = inspect(boundaryOnly);
assert.equal(r.counts.gravity, 0);
assert.equal(r.counts.boundary, 1);
assert.deepEqual(
  [r.examples.boundary[0].x, r.examples.boundary[0].y, r.examples.boundary[0].z],
  [-23, -41, 1],
);
r = inspect(model([]));
assert.equal(r.scanned, 0);
assert.equal(r.status, 'ok');
assert.equal(r.coverage.detached, true);
require('../dist/core.js');
assert.equal(inspect(globalThis.BlockCore.sample()).status, 'ok');
console.log(
  'Audit tests passed: sky/edge states, torch mounting direction, lantern state, conservative solids, detached components, source origin, limits and determinism.',
);
