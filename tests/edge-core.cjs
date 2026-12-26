'use strict';
const assert = require('node:assert/strict');
require('../dist/core.js');
const C = globalThis.BlockCore;
const AIR = { Name: 'minecraft:air' },
  ST = { Name: 'minecraft:stone' },
  Torch = { Name: 'minecraft:wall_torch', Properties: { facing: 'west' } };
function paletteWords(ids, bits = 2) {
  const count = Math.ceil((ids.length * bits) / 64);
  const words = Array(count).fill(0n);
  for (const [j, i] of ids.entries()) {
    const start = j * bits,
      n = Math.floor(start / 64),
      shift = start % 64;
    words[n] |= BigInt(i) << BigInt(shift);
    if (shift + bits > 64) words[n + 1] |= BigInt(i) >> BigInt(64 - shift);
  }
  const out = new Uint8Array(count * 8),
    d = new DataView(out.buffer);
  words.forEach((i, n) => d.setBigUint64(n * 8, BigInt.asUintN(64, i)));
  return out;
}
const region = (position, size, states, p = [AIR, ST, Torch], bits = 2) => ({
  Position: Object.fromEntries([...'xyz'].map((a, i) => [a, position[i]])),
  Size: Object.fromEntries([...'xyz'].map((a, i) => [a, size[i]])),
  BlockStatePalette: p,
  BlockStates: paletteWords(states, bits),
});
const neg = C.fromNBT(
  {
    Metadata: { Name: 'Dimensions and negative origin' },
    Regions: {
      A: region([-4, 10, 19], [-3, 2, -2], [1, 0, 2, 0, 1, 0, 0, 0, 0, 1, 0, 0]),
      B: region([-3, 11, 19], [1, 1, 1], [2]),
    },
  },
  'fallback',
);
assert.deepEqual(neg.origin, [-6, 10, 18]);
assert.deepEqual(neg.dim, [4, 2, 2]);
function shapeGet(model, x, y, z) {
  const [w, h, d] = model.dim;
  const p = [x, y, z].map((n, i) => n - model.origin[i]);
  return model.palette[model.grid[(p[1] * d + p[2]) * w + p[0]]];
}
assert.equal(shapeGet(neg, -6, 10, 18), 'minecraft:stone');
assert.equal(shapeGet(neg, -4, 10, 18), 'minecraft:wall_torch[facing=west]');
assert.equal(shapeGet(neg, -3, 11, 19), 'minecraft:wall_torch[facing=west]');
assert.equal(shapeGet(neg, -3, 10, 18), 'minecraft:air');
const p = [AIR, ST, Torch, { Name: 'minecraft:bricks' }, { Name: 'minecraft:snow_block' }];
const encoded = Array.from({ length: 44 }, (_, i) => i % 5);
const straddle = C.fromNBT(
  { Regions: { A: region([0, 0, 0], [44, 1, 1], encoded, p, 3) } },
  'cross-long-index',
);
for (const i of [18, 19, 20, 21, 22, 39, 40, 41, 42, 43]) {
  assert.equal(
    straddle.palette[straddle.grid[i]].split('[')[0],
    p[encoded[i]].Name,
    'straddle index ' + i,
  );
}
const sp = C.fromNBT(
  {
    Schematic: {
      Width: 2,
      Height: 2,
      Length: 1,
      Offset: [-23, 72, 198],
      Blocks: {
        Palette: { 'minecraft:stone': 0, 'minecraft:cave_air': 1, 'minecraft:red_sand': 140 },
        Data: Uint8Array.of(0, 1, 140, 1, 0),
      },
    },
  },
  'v3',
);
assert.deepEqual(sp.origin, [-23, 72, 198]);
assert.equal(shapeGet(sp, -23, 73, 198), 'minecraft:red_sand');
assert.equal(shapeGet(sp, -22, 72, 198), 'minecraft:air');
const v2 = C.fromNBT(
  {
    Width: 1,
    Height: 2,
    Length: 1,
    Palette: { 'minecraft:air': 0, 'minecraft:stone': 1 },
    BlockData: Uint8Array.of(0, 1),
  },
  'v2',
);
assert.equal(shapeGet(v2, 0, 1, 0), 'minecraft:stone');
assert.throws(
  () => C.fromNBT({ Regions: { A: region([0, 0, 0], [1, 1, 1], [3]) } }, 'bad-index'),
  /Invalid Litematica state index/,
);
assert.throws(
  () =>
    C.fromNBT(
      { Width: 1, Height: 2, Length: 1, Palette: { 'minecraft:air': 0 }, BlockData: Uint8Array.of(128) },
      'v2',
    ),
  /Invalid Sponge block data/,
);
assert.throws(
  () =>
    C.fromNBT(
      {
        Width: 2048,
        Height: 2048,
        Length: 2048,
        Palette: { 'minecraft:air': 0 },
        BlockData: Uint8Array.of(0),
      },
      'oversize',
    ),
  /65 million-cell/,
);
console.log(
  'Core edges passed: negative Litematica offsets, 64-bit packed boundary, sparse Sponge palette, origins and malformed data.',
);
