'use strict';
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs');
const { firstVoxel, orbit, section } = require('../dist/selection-outline.js');
const range = [
    [0, 3],
    [0, 3],
    [0, 3],
  ],
  cell = [1, 1, 1],
  cam = { r: [1, 0, 0], u: [0, 1, 0], f: [0, 0, -1], t: [2, 2, 2], s: [0.5, 0.5, 0.4] };
test('click ray takes the first visible voxel and follows the same cut bounds used by the outline', () => {
  const occupied = (x, y, z) => x === 1 && y === 1 && (z === 3 || z === 1);
  assert.deepEqual(firstVoxel([1.2, 1.1, 9], [0, 0, -1], range, 20, occupied), [1, 1, 3]);
  assert.deepEqual(
    firstVoxel(
      [1.2, 1.1, 9],
      [0, 0, -1],
      [
        [0, 3],
        [0, 3],
        [0, 2],
      ],
      20,
      occupied,
    ),
    [1, 1, 1],
  );
  assert.equal(firstVoxel([1.2, 4.1, 9], [0, 0, -1], range, 20, occupied), null);
});
test('orbit path outlines exactly the clicked cell and refuses covered or clipped cells', () => {
  const draw = (occupied, limits = range, pan = [0, 0]) =>
    orbit({ cell, cam, pan, width: 200, height: 100, limits, occupied, reach: 20 });
  const only = (x, y, z) => x === 1 && y === 1 && z === 1;
  assert.equal(draw(only), 'M50,75L100,75M50,75L50,50M100,75L100,50M50,50L100,50');
  assert.equal(
    draw((x, y, z) => only(x, y, z) || (x === 1 && y === 1 && z === 2)),
    '',
  );
  assert.equal(
    draw(only, [
      [0, 3],
      [0, 3],
      [2, 3],
    ]),
    '',
  );
  assert.equal(draw(only, range, [5, 0]), '');
});
test('section marks the exact cell with positioning, flip, and layer mismatch', () => {
  const g = { sx: 20, sy: 12, cell: 10, i: 0, j: 2, i0: 1, j0: 1, j1: 8, w: 160, h: 160, flip: false };
  assert.equal(section([3, 4, 5], 4, 1, g), 'M40,52H50V62H40Z');
  assert.equal(section([3, 4, 5], 4, 1, { ...g, flip: true }), 'M40,42H50V52H40Z');
  assert.equal(section([3, 4, 5], 3, 1, g), '');
  assert.equal(section([3, 4, 5], 4, 1, { ...g, sx: -80 }), '');
});
test('pulse stays on its non-interactive outline and reduced motion stays static', () => {
  const css = fs.readFileSync(require.resolve('../dist/style.css'), 'utf8').replace(/\s+/g, '');
  assert.match(css, /#block-outline[^{]*\{[^}]*pointer-events:none/);
  assert.match(css, /0%,100%\{stroke:#000/);
  assert.match(css, /25%,75%\{stroke:#808080/);
  assert.match(css, /50%\{stroke:#fff/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)\{\s*\.block-edge-pulse\{animation:none/);
});
