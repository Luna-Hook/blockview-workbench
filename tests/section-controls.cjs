'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  vm = require('node:vm'),
  fs = require('node:fs');
const app = fs.readFileSync(require.resolve('../dist/app.js'), 'utf8');
function harness() {
  const handlers = {},
    captured = [],
    focus = [],
    layers = [],
    ui = {};
  const c = {
    sectionZoom: 1,
    sectionPan: [0, 0],
    limits: [
      [0, 8],
      [0, 9],
      [1, 9],
    ],
    ax: 1,
    layer: 4,
    m: { origin: [10, 20, -3] },
    mode: 2,
    clamp: (n, a, b) => Math.max(a, Math.min(b, n)),
    bounded: (v, i) => v + [10, 20, -3][i],
    coords: ['X', 'Y', 'Z'],
    txt: (id, v) => {
      c.$(id).textContent = v;
    },
    $: (id) => (ui[id] ??= { focus: () => focus.push(id), scrollIntoView() {} }),
    picked: null,
    syncCuts() {},
    schedule() {},
    enqueue() {},
    updateMode() {},
    clearSelection() {
      c.picked = null;
    },
    zf: (n) => {
      c.sectionZoom *= n;
    },
    changeLayer: (n) => layers.push(n),
    dr: {
      getBoundingClientRect: () => ({ width: 200, height: 160 }),
      setPointerCapture: (id) => captured.push(id),
      addEventListener: (n, fn) => (handlers[n] = fn),
    },
  };
  const cutStart = app.indexOf(' function updateCutState'),
    cutEnd = app.indexOf(' function drawSection', cutStart);
  vm.runInNewContext('let isolatedCuts=[];' + app.slice(cutStart, cutEnd), { ...c });
  const start = app.indexOf(' const drawingPointers'),
    end = app.indexOf(' const ptr', start);
  vm.runInNewContext(app.slice(start, end) + ';globalThis.dragged=()=>skipSectionClick;', c);
  return { c, handlers, captured, ui, layers };
}
test('section drawing applies pointer panning, pinch zoom, and ignores trailing drag click', () => {
  const { c, handlers, captured } = harness();
  const ptr = (id, x, y) => ({ button: 0, pointerId: id, clientX: x, clientY: y, pointerType: 'touch' });
  handlers.pointerdown(ptr(1, 20, 30));
  handlers.pointermove(ptr(1, 34, 46));
  assert.equal(c.dragged(), true);
  assert.equal(c.sectionPan.join(','), '0.07,0.1');
  handlers.pointerdown(ptr(2, 54, 46));
  handlers.pointermove(ptr(2, 74, 46));
  assert.equal(c.sectionZoom, 2);
  handlers.pointerup(ptr(2, 74, 46));
  const atRelease = c.sectionPan[0];
  handlers.pointermove(ptr(1, 44, 46));
  assert.ok(Math.abs(c.sectionPan[0] - atRelease - 0.05) < 1e-10);
  handlers.pointercancel(ptr(1, 44, 46));
  handlers.pointerdown(ptr(3, 7, 9));
  assert.equal(c.dragged(), false);
  assert.deepEqual(captured, [1, 2, 3]);
});
test('section key bindings support advertised controls', () => {
  const { c, layers } = harness();
  let called = 0;
  const key = (k) => c.dr.onkeydown({ key: k, preventDefault: () => called++ });
  key('=');
  assert.equal(c.sectionZoom, 1.2);
  key('ArrowLeft');
  assert.equal(c.sectionPan[0], 0.06);
  key('PageUp');
  assert.deepEqual(layers, [5]);
  key('Home');
  assert.equal(c.sectionZoom, 1);
  assert.equal(c.sectionPan.join(','), '0,0');
  key('Tab');
  assert.equal(called, 4);
});
test('cut isolation is independently restorable on multiple axes', () => {
  const { ui } = harness();
  ui.layerOnly.onclick();
  assert.equal(ui.layerOnly.textContent, 'Restore Y range');
  assert.equal(ui.layerDown.disabled, true);
  ui.layerAxis.onchange({ target: { value: '0' } });
  ui.layerOnly.onclick();
  assert.equal(ui.layerOnly.textContent, 'Restore X range');
  ui.layerAxis.onchange({ target: { value: '1' } });
  ui.layerOnly.onclick();
  assert.equal(ui.layerOnly.textContent, 'Isolate Y layer');
  assert.equal(ui.layerDown.disabled, false);
  ui.layerAxis.onchange({ target: { value: '0' } });
  assert.equal(ui.layerOnly.textContent, 'Restore X range');
  ui.layerOnly.onclick();
  assert.equal(ui.layerOnly.textContent, 'Isolate X layer');
  assert.equal(ui.layerValue.textContent, 'X 14');
});
