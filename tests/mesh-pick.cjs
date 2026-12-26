'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const P = require('../dist/mesh-pick.js');
const V = require('../dist/vanilla.js');
const { fromNBT } = require('../dist/core.js').BlockCore ?? globalThis.BlockCore;
const limit = [
  [0, 0],
  [0, 0],
  [0, 2],
];
const face = (y = 1, z = 0, offset = 0) => ({
  worlddir: 'north',
  tex: 0,
  local: [
    [0, offset, z, 0, 0],
    [1, offset, z, 1, 0],
    [1, y, z, 1, 1],
    [0, y, z, 0, 1],
  ],
});
function pick(objects, optional = {}) {
  const models = new Map(objects.map((list, i) => [i + 1, [list]]));
  return P.create({
    models,
    idAt: (x, y, z) => (x === 0 && y === 0 && z >= 0 && z < objects.length ? z + 1 : 0),
    obscured: () => false,
    cut: 0.42,
    ...optional,
  });
}
test('a ray through a stair passes the lower tread when aiming at empty space', () => {
  const p = pick([[face(0.5), face(1, 0.5, 0.5)], [face()]]);
  const aim = (y) => p.first([0.5, y, -1], [0, 0, 1], limit, 5);
  assert.equal(aim(0.25).distance, 1);
  assert.equal(aim(0.76).distance, 1.5);
  assert.deepEqual(aim(0.76).cell, [0, 0, 0]);
  const slab = pick([[face(0.5)], [face()]]);
  assert.deepEqual(slab.first([0.5, 0.75, -1], [0, 0, 1], limit, 5).cell, [0, 0, 1]);
  assert.equal(slab.first([0.5, 0.75, -1], [0, 0, 1], limit, 1.25), null);
});
test('alpha cutouts, culled faces and out-of-cell extensions match what is drawn', () => {
  const atlas = new Uint8Array(16);
  atlas.fill(255);
  atlas[3] = 0;
  const behind = face();
  behind.local.forEach((p) => (p[3] = 0.7));
  const p = pick([[face()], [behind]], { atlas, size: 2 });
  assert.deepEqual(p.first([0.25, 0.25, -1], [0, 0, 1], limit, 5).cell, [0, 0, 1]);
  assert.deepEqual(p.first([0.75, 0.25, -1], [0, 0, 1], limit, 5).cell, [0, 0, 0]);
  const blocked = pick([[{ ...face(), neigh: [0, 0, -1] }], [behind]], { obscured: () => true });
  assert.deepEqual(blocked.first([0.5, 0.25, -1], [0, 0, 1], limit, 5).cell, [0, 0, 1]);
  const sign = pick([[face(1.25)], []]);
  assert.deepEqual(sign.first([0.5, 1.15, -1], [0, 0, 1], limit, 5).cell, [0, 0, 0]);
});
test('oblique planes use the transformed mesh and SVG edges respect occlusion', () => {
  const f = face();
  for (const v of f.local) v[2] = 0.5 * v[0] + 0.25 * v[1];
  const p = pick([[f], [face()]]);
  const cam = { eye: [0.5, 0.5, -2], r: [1, 0, 0], u: [0, 1, 0], f: [0, 0, 1], s: [1, 1] };
  const pan = [0, 0];
  const ray = P.ray(cam, pan, 0, 0, 5);
  assert.equal(p.first(ray.o, ray.d, limit, 5).distance, 2.375);
  const shape = (cell) =>
    p.outline({ cell, cam, pan, width: 400, height: 300, limits: limit, reach: 5 });
  assert.match(shape([0, 0, 0]), /^M/);
  assert.equal(shape([0, 0, 1]), '');
  const ortho = { ...cam, eye: null, t: [0.5, 0.5, 0.25] };
  for (const camera of [cam, ortho]) {
    const point = [0.25, 0.65, 0.3];
    const [u, v] = P.project(point, camera, pan, 400, 300);
    const { o, d } = P.ray(camera, pan, u / 200 - 1, 1 - v / 150, 5);
    const t = (point[2] - o[2]) / d[2];
    assert.ok(Math.abs(o[0] + d[0] * t - point[0]) < 1e-8);
    assert.ok(Math.abs(o[1] + d[1] * t - point[1]) < 1e-8);
  }
});
test('occlusion requires six opaque faces in every variant regardless of block name', () => {
  const cube = ['west', 'east', 'down', 'up', 'north', 'south'].map((worlddir, i) => {
    const axis = i >> 1;
    return {
      worlddir,
      tex: i,
      local: [
        [0, 0],
        [0, 1],
        [1, 1],
        [1, 0],
      ].map(([u, v]) => {
        const p = [];
        p[axis] = i % 2;
        p[(axis + 1) % 3] = u;
        p[(axis + 2) % 3] = v;
        return p;
      }),
    };
  });
  const shallow = cube.map((q) => ({ ...q, local: q.local.map(([x, y, z]) => [x, y * 0.5, z]) }));
  const models = new Map([
    [10, [cube]],
    [11, [shallow]],
    [12, [cube, shallow]],
    [13, [cube.slice(0, 5)]],
  ]);
  assert.deepEqual([...V.closedModels(models, new Set([0, 1, 2, 3, 4, 5]))], [10]);
  assert.equal(V.closedModels(models, new Set([0, 1, 2, 3, 4])).size, 0);
});
test('Sponge wall frames use a secondary layer while occupied and repeated cells are skipped', () => {
  const make = (x, id, extra = {}) => ({
    Id: 'minecraft:glow_item_frame',
    Pos: [x, 0.5, 0.5],
    Data: { Facing: 3, Item: { id }, ItemRotation: 3, ...extra },
  });
  const root = {
    Width: 5,
    Height: 1,
    Length: 1,
    Blocks: {
      Palette: { 'minecraft:air': 0, 'minecraft:stone': 1 },
      Data: Uint8Array.of(1, 0, 0, 0, 0),
    },
    Entities: [
      make(0.5, 'minecraft:bone'),
      make(1.5, 'minecraft:apple'),
      make(1.5, 'minecraft:stick'),
      make(2.5, 'minecraft:stick', { Invisible: true }),
      make(3.5, 'bad/asset'),
      make(4.5, 'minecraft:apple', { Facing: 0 }),
    ],
  };
  const model = fromNBT({ Schematic: root }, 'Example');
  assert.deepEqual([...model.grid], [1, 0, 0, 0, 0]);
  assert.equal(model.palette.length, 2);
  assert.deepEqual(
    model.frames.map((f) => [f.x, f.item, f.rotation, f.facing]),
    [
      [1, 'apple', 3, 'south'],
      [3, '', 3, 'south'],
    ],
  );
});
test('Sponge variable-length indices over 127 and negative Litematica dimensions are preserved', () => {
  const s = fromNBT(
    {
      Width: 2,
      Length: 1,
      Height: 1,
      Palette: { 'minecraft:air': 0, 'minecraft:stone': 256 },
      BlockData: Uint8Array.of(128, 2, 0),
    },
    'Test',
  );
  assert.deepEqual([...s.grid], [1, 0]);
  const regions = {
    root: {
      Position: { x: 0, y: 0, z: 0 },
      Size: { x: -2, y: 1, z: 1 },
      BlockStatePalette: [
        { Name: 'minecraft:air' },
        { Name: 'minecraft:oak_slab', Properties: { type: 'top' } },
      ],
      BlockStates: Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 4),
    },
  };
  const l = fromNBT({ Regions: regions }, 'Test');
  assert.deepEqual(l.origin, [-1, 0, 0]);
  assert.equal(l.palette[l.grid[1]], 'minecraft:oak_slab[type=top]');
});
