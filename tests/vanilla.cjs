const t = require('node:test'),
  A = require('node:assert/strict');
const V = require('../dist/vanilla.js'),
  W = require('../dist/vanilla-workbench.js');
const solid = (r, g, b, a = 255) => Array.from({ length: 256 }, () => [r, g, b, a]).flat();
t('one-pixel true linear-light average respects alpha', () => {
  const bytes = new Uint8ClampedArray(solid(1, 0, 0, 0));
  bytes.set([255, 0, 0, 255], 0);
  bytes.set([0, 0, 255, 255], 4);
  A.deepEqual([...V.textureMip(bytes, 1)], [188, 0, 188, 2]);
  A.deepEqual([...V.textureMip(new Uint8ClampedArray(solid(1, 0, 0, 0)), 1)], [0, 0, 0, 0]);
});
t('native 16px is pixel exact and smaller tiles average spatial groups', () => {
  const src = new Uint8ClampedArray(solid(0, 0, 0));
  for (let y = 0; y < 16; y++) for (let x = 8; x < 16; x++) src[(y * 16 + x) * 4] = 255;
  A.deepEqual(V.textureMip(src, 16), src);
  A.deepEqual([...V.textureMip(src, 2)], [0, 0, 0, 255, 255, 0, 0, 255, 0, 0, 0, 255, 255, 0, 0, 255]);
  for (const s of W.TIERS) A.equal(V.textureMip(src, s).length, s * s * 4);
});
t('saved properties are loaded, immutable, and canonical namespace stripped', () => {
  const s = W.entry('minecraft:oak_stairs[facing=west,half=top,waterlogged=false]');
  A.equal(s.name, 'oak_stairs');
  A.deepEqual({ ...s.p }, { facing: 'west', half: 'top', waterlogged: 'false' });
  A.throws(() => W.entry('minecraft:oak_stairs[facing]'), /property/);
});
const tiles = new Map();
globalThis.document = {
  createElement() {
    return {
      getContext() {
        return {
          drawImage() {},
          getImageData: () => ({ data: new Uint8ClampedArray(solid(210, 110, 40)) }),
          createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
          putImageData() {},
        };
      },
    };
  },
};
globalThis.createImageBitmap = async () => ({ width: 16, height: 16, close() {} });
const provider = {
  bytes: () => 14,
  read: async (p) => {
    tiles.set(p, 1);
    return new Uint8Array(8);
  },
  json: async (p) => {
    if (p === 'blockstates/oak_stairs.json')
      return { variants: { 'facing=west,half=top': { model: 'block/stairs', y: 90 } } };
    if (p === 'models/block/stairs.json')
      return {
        textures: { low: 'block/oak_planks', high: 'block/oak_end' },
        elements: [
          {
            from: [0, 0, 0],
            to: [16, 8, 16],
            faces: {
              up: { texture: '#low', uv: [0, 0, 16, 16] },
              south: { texture: '#high', uv: [0, 8, 16, 16] },
            },
          },
          { from: [0, 8, 8], to: [16, 16, 16], faces: { up: { texture: '#high', uv: [0, 8, 16, 16] } } },
        ],
      };
    throw Error('Unknown fixture asset ' + p);
  },
};
const scene = {
  palette: ['minecraft:air', 'minecraft:oak_stairs[facing=west,half=top]'],
  used: [1],
  each(fn) {
    fn(7, 8, 9, 1);
  },
  obscured: () => false,
};
t('all tiers keep identical positions and shade on rotated shaped blocks; UVs stay finite', async () => {
  const result = await Promise.all(W.TIERS.map((d) => W.bake(scene, d, provider)));
  const geo = (a) => [...a].filter((_, i) => i % 6 < 3 || i % 6 === 5);
  for (const [i, m] of result.entries()) {
    A.equal(m.stats.quads, 3);
    A.equal(m.stats.detail, W.TIERS[i]);
    A.deepEqual(geo(m.verts), geo(result[0].verts));
    A.ok([...m.verts].every(Number.isFinite));
  }
  A.ok(result[0].canvas.width < result[4].canvas.width);
  A.deepEqual([...tiles.keys()].sort(), ['textures/block/oak_end.png', 'textures/block/oak_planks.png']);
  A.ok(geo(result[0].verts).includes(8.5));
});
t('unsupported states reject rather than exposing a substitute', async () => {
  await A.rejects(
    W.bake({ ...scene, palette: ['minecraft:air', 'missing_block'] }, 16, provider),
    /Unknown fixture asset/,
  );
  await A.rejects(W.bake(scene, 3, provider), /detail/);
});
