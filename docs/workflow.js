'use strict';
(() => {
  const W = window.Workbench,
    C = BlockCore,
    $ = (id) => document.getElementById(id),
    fm = (n) => Number(n).toLocaleString(),
    clean = (n) => (n ? String(n).replace('minecraft:', '').replaceAll('_', ' ') : 'air');
  const txt = (id, v) => ($(id).textContent = v),
    ready = () => W.model(),
    labels = ['X', 'Y', 'Z'];
  const mk = (tag, v) => {
      const e = document.createElement(tag);
      if (v !== undefined) e.textContent = v;
      return e;
    },
    btn = (s, f) => {
      const b = mk('button', s);
      b.onclick = f;
      return b;
    };
  const csv = (name, rows) => W.dl(name, new Blob([W.csv(rows)], { type: 'text/csv;charset=utf-8' }));
  const num = (v, lo, hi, d = 0) =>
    Number.isFinite(+v) && v !== '' ? Math.max(lo, Math.min(hi, Math.round(+v))) : d;
  function metrics(id, arr) {
    $(id).replaceChildren(...arr.map((x) => mk('span', x)));
  }
  function row(list, values) {
    const tr = mk('tr');
    for (const v of values) {
      const d = mk('td');
      d.append(v instanceof Node ? v : document.createTextNode(String(v)));
      tr.append(d);
    }
    list.append(tr);
  }
  const key = (kind) => 'blockview-review:' + kind + ':' + W.identity();
  function read(kind, fallback) {
    try {
      return (
        JSON.parse(
          localStorage.getItem(key(kind)) ??
            localStorage.getItem(
              'blockview-v02:' +
                kind +
                ':' +
                ready().name +
                ':' +
                ready().dim.join('x') +
                ':' +
                ready().origin.join(','),
            ),
        ) ?? fallback
      );
    } catch {
      return fallback;
    }
  }
  function save(kind, v) {
    try {
      localStorage.setItem(key(kind), JSON.stringify(v));
      return true;
    } catch {
      return false;
    }
  }
  function put(m, x, y, z, p) {
    const j = (y * m.dim[2] + z) * m.dim[0] + x;
    let i = m.palette.indexOf(p);
    if (i < 0) i = m.palette.push(p) - 1;
    m.grid[j] = i;
  }
  function demoBuild() {
    const m = C.sample();
    m.palette = [...m.palette];
    return m;
  }
  // Five review actions layered on the unchanged base inspector.
  let revision = null,
    diff = null,
    revLoad = 0;
  $('diff-open').onclick = () => $('diff-file').click();
  $('diff-file').onchange = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const token = ++revLoad;
    txt('diff-status', 'Reading revision…');
    try {
      const next = await C.load(f);
      if (token === revLoad) {
        revision = next;
        compare();
      }
    } catch (error) {
      if (token === revLoad) txt('diff-status', error.message);
    } finally {
      e.target.value = '';
    }
  };
  $('diff-demo').onclick = () => {
    const a = demoBuild(),
      b = demoBuild();
    for (let x = 10; x <= 15; x++) {
      put(b, x, 3, 6, 'minecraft:andesite');
      put(b, x, 3, 22, 'minecraft:air');
    }
    for (let x = 18; x <= 21; x++) put(b, x, 7, 6, 'minecraft:purple_wool');
    put(b, 18, 20, 18, 'minecraft:lantern[hanging=false,waterlogged=false]');
    b.name = 'Frostgate lodge · revision B';
    W.set(a);
    revision = b;
    compare();
  };
  function compare() {
    txt('diff-name', revision ? ready().name + ' → ' + revision.name : 'No revision selected');
    if (!revision) {
      txt('diff-status', 'Open a revision or try the sample.');
      return;
    }
    try {
      diff = BlockDiff.compare(
        ready(),
        revision,
        ['x', 'y', 'z'].map((x) => num($('diff-' + x).value, -30000000, 30000000)),
        { rotation: +$('diff-turn').value, maxChanges: 10000 },
      );
      const { added, removed, replaced, unchanged, total } = diff.counts;
      metrics('diff-stats', [
        fm(added) + ' added',
        fm(removed) + ' removed',
        fm(replaced) + ' replaced',
        fm(unchanged) + ' unchanged',
      ]);
      txt(
        'diff-status',
        diff.truncated
          ? fm(total) + ' changes. Map and CSV show the first ' + fm(diff.changes.length) + '.'
          : fm(total) + ' changed positions. Click a coordinate to inspect the baseline.',
      );
      $('diff-export').disabled = !diff.changes.length;
      drawDiff();
    } catch (e) {
      diff = null;
      metrics('diff-stats', []);
      $('diff-rows').replaceChildren();
      $('diff-export').disabled = true;
      txt('diff-status', e.message);
      drawDiff();
    }
  }
  function drawDiff() {
    const can = $('diff-map'),
      ctx = can.getContext('2d'),
      w = can.width,
      h = can.height;
    ctx.fillStyle = '#101a20';
    ctx.fillRect(0, 0, w, h);
    const tb = $('diff-rows');
    tb.replaceChildren();
    if (!diff?.bounds) return;
    const { min, max } = diff.bounds,
      vis = diff.changes.filter((p) => !$('diff-filter').value || $('diff-filter').value === p.type);
    const sx = w - 48,
      sz = h - 50,
      step = Math.min(sx / (max[0] - min[0] + 1), sz / (max[2] - min[2] + 1));
    const x0 = (w - step * (max[0] - min[0] + 1)) / 2,
      z0 = (h - step * (max[2] - min[2] + 1)) / 2;
    const colors = { added: '#9ac9a3', removed: '#ec9b96', replaced: '#eabe7a' };
    ctx.font = '12px monospace';
    ctx.fillStyle = '#9fb4bb';
    ctx.fillText('X ' + min[0] + ' … ' + max[0] + ' • Z ' + min[2] + ' … ' + max[2], 18, h - 8);
    for (const a of vis) {
      ctx.fillStyle = colors[a.type];
      ctx.fillRect(
        x0 + (a.x - min[0]) * step,
        z0 + (a.z - min[2]) * step,
        Math.max(1, step),
        Math.max(1, step),
      );
    }
    for (const a of vis.slice(0, 160)) {
      const p = [a.x, a.y, a.z];
      row(tb, [
        btn(p.join(', '), () => {
          if (!W.jump(p))
            txt(
              'diff-status',
              'That added block is outside the baseline selection. Its position is in the revision.',
            );
        }),
        a.type,
        clean(a.before) + ' → ' + clean(a.after),
      ]);
    }
  }
  $('diff-run').onclick = compare;
  $('diff-filter').onchange = drawDiff;
  $('diff-export').onclick = () => {
    if (diff)
      csv('blockview-changes.csv', [
        ['change', 'x', 'y', 'z', 'old_state', 'new_state'],
        ...diff.changes.map((x) => [x.type, x.x, x.y, x.z, x.before ?? '', x.after ?? '']),
      ]);
  };
  let points = [[], []],
    pins = [];
  for (let j = 0; j < 2; j++) {
    const line = mk('div');
    line.className = 'point-line';
    line.append(mk('strong', j === 0 ? 'Point A' : 'Point B'));
    for (let a = 0; a < 3; a++) {
      const lab = mk('label', labels[a]),
        i = mk('input');
      i.type = 'number';
      i.step = '1';
      i.setAttribute('aria-label', (j ? 'Point B ' : 'Point A ') + labels[a]);
      i.oninput = measure;
      lab.append(i);
      line.append(lab);
      points[j].push(i);
    }
    line.append(
      btn('Use selected block', () => {
        const p = W.selection();
        if (!p) {
          txt('marks-status', 'Select a block in Inspect first.');
          return;
        }
        writePoint(j, p);
        txt('marks-status', 'Point ' + (j ? 'B' : 'A') + ' set.');
      }),
    );
    $('measure-fields').append(line);
  }
  function readPoint(j) {
    return points[j].map((x) => num(x.value, -30000000, 30000000));
  }
  function writePoint(j, p) {
    points[j].forEach((x, i) => (x.value = p[i]));
    measure();
  }
  function measure() {
    const a = readPoint(0),
      b = readPoint(1),
      d = b.map((v, i) => v - a[i]);
    const w = d.map(Math.abs);
    metrics('measure-result', [
      'Δ X ' + d[0] + ' / Y ' + d[1] + ' / Z ' + d[2],
      Math.hypot(...d).toFixed(2) + ' blocks straight',
      fm(w.reduce((a, b) => a + b, 0)) + ' blocks axis-by-axis',
      'Inclusive box ' + w.map((x) => x + 1).join(' × '),
      'Chunk B ' + Math.floor(b[0] / 16) + ', ' + Math.floor(b[2] / 16),
    ]);
    return $('measure-result').innerText.replaceAll('\n', ' | ');
  }
  $('measure-swap').onclick = () => {
    const a = readPoint(0),
      b = readPoint(1);
    writePoint(0, b);
    writePoint(1, a);
  };
  $('measure-copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(measure());
      txt('marks-status', 'Measurements copied.');
    } catch {
      txt('marks-status', 'Clipboard unavailable. Select the measurements to copy them.');
    }
  };
  function drawPins() {
    const l = $('pin-list');
    l.replaceChildren();
    if (!pins.length) {
      l.append(mk('li', 'No pins yet.'));
      return;
    }
    for (const [i, p] of pins.entries()) {
      const r = mk('li');
      if (p.done) r.className = 'done';
      r.append(
        mk('span', p.label + ' · ' + p.xyz.join(', ')),
        btn('Jump', () => {
          if (!W.jump(p.xyz)) txt('marks-status', 'This coordinate is outside the open build.');
        }),
        btn(p.done ? 'Reopen' : 'Done', () => {
          p.done = !p.done;
          save('pins', pins);
          drawPins();
        }),
        btn('Remove', () => {
          pins.splice(i, 1);
          save('pins', pins);
          drawPins();
        }),
      );
      l.append(r);
    }
  }
  function pin(p) {
    if (!p) {
      txt('marks-status', 'Select a block in Inspect first.');
      return;
    }
    if (pins.length >= 75) {
      txt('marks-status', 'This build has 75 pins. Remove one before adding another.');
      return;
    }
    pins.push({ xyz: p, label: $('pin-note').value.trim() || 'Pin ' + (pins.length + 1), done: false });
    const saved = save('pins', pins);
    $('pin-note').value = '';
    txt('marks-status', saved ? 'Pin saved on this device.' : 'Pin added for this session only.');
    drawPins();
  }
  $('pin-selection').onclick = () => pin(W.selection());
  $('pin-b').onclick = () => pin(readPoint(1));
  $('pin-export').onclick = () =>
    csv('blockview-review-pins.csv', [
      ['note', 'x', 'y', 'z', 'done'],
      ...pins.map((p) => [p.label, ...p.xyz, p.done]),
    ]);
  let stock = Object.create(null),
    sizes = Object.create(null);
  function supplyData() {
    const c = W.counts(),
      a = $('supply-cuts').checked ? c.cut : c.whole,
      extra = num($('supply-extra').value, 0, 100, 5);
    return c.names
      .map((k, i) => {
        const need = a[i],
          buffer = Math.ceil((need * extra) / 100),
          on = num(stock[k] ?? 0, 0, 100000000),
          size = num(sizes[k] ?? 64, 1, 64, 64),
          left = Math.max(0, need + buffer - on);
        return { k, need, buffer, on, size, left, slots: Math.ceil(left / size) };
      })
      .filter((r) => r.need > 0)
      .sort((a, b) => b.left - a.left || a.k.localeCompare(b.k));
  }
  function supplyStats(d) {
    metrics('supply-stats', [
      fm(d.length) + ' materials',
      fm(d.reduce((a, r) => a + r.left, 0)) + ' blocks to gather',
      fm(d.reduce((a, r) => a + r.slots, 0)) + ' estimated inventory slots',
      Math.ceil(d.reduce((a, r) => a + r.slots, 0) / 27) + ' shulker boxes',
    ]);
  }
  function supply() {
    const d = supplyData();
    supplyStats(d);
    const r = $('supply-rows'),
      q = $('supply-filter').value.trim().toLowerCase();
    r.replaceChildren();
    for (const v of d.filter((x) => clean(x.k).toLowerCase().includes(q))) {
      const a = mk('input'),
        b = mk('input'),
        left = mk('span', fm(v.left)),
        slots = mk('span', fm(v.slots));
      a.type = b.type = 'number';
      a.min = '0';
      a.max = '100000000';
      b.min = '1';
      b.max = '64';
      a.value = v.on;
      b.value = v.size;
      a.setAttribute('aria-label', 'On hand: ' + clean(v.k));
      b.setAttribute('aria-label', 'Items per slot: ' + clean(v.k));
      function refresh() {
        stock[v.k] = num(a.value, 0, 100000000);
        sizes[v.k] = num(b.value, 1, 64, 64);
        const d = supplyData(),
          n = d.find((x) => x.k === v.k);
        left.textContent = fm(n.left);
        slots.textContent = fm(n.slots);
        supplyStats(d);
      }
      a.oninput = b.oninput = refresh;
      a.onchange = b.onchange = () => {
        refresh();
        save('supply', { stock, sizes });
      };
      row(r, [clean(v.k), fm(v.need) + ' + ' + fm(v.buffer), a, b, left, slots]);
    }
    txt(
      'supply-status',
      'Counts are estimates for carrying blocks, not crafting recipes. CSV exports the selected whole-build or cut scope.',
    );
  }
  $('supply-extra').oninput = $('supply-filter').oninput = $('supply-cuts').onchange = supply;
  $('supply-export').onclick = () =>
    csv('blockview-supply-plan.csv', [
      [
        'material',
        'build_count',
        'extra',
        'on_hand',
        'items_per_slot',
        'still_needed',
        'estimated_slots',
      ],
      ...supplyData().map((v) => [v.k, v.need, v.buffer, v.on, v.size, v.left, v.slots]),
    ]);
  let audit = null,
    auditGen = 0;
  const cats = [
    ['gravity', 'Gravity blocks'],
    ['fixtures', 'Attachments'],
    ['detached', 'Detached pieces'],
    ['boundary', 'Edge review'],
  ];
  function runAudit() {
    if (!window.BlockAudit) {
      txt('audit-status', 'Build checks are unavailable. Reload this page.');
      return;
    }
    txt('audit-status', 'Checking…');
    $('audit-run').disabled = true;
    const generation = ++auditGen,
      model = ready();
    requestAnimationFrame(() => {
      try {
        if (generation !== auditGen || model !== ready()) return;
        audit = BlockAudit.inspect(model, { maxCells: 400000, maxExamples: 35 });
        metrics(
          'audit-stats',
          cats
            .filter(([k]) => k !== 'detached' || audit.coverage?.detached)
            .map(([k, n]) => n + ': ' + fm(audit.counts[k])),
        );
        txt(
          'audit-status',
          (audit.status === 'ok'
            ? 'Checked ' + fm(audit.scanned) + ' blocks. '
            : audit.status === 'unsupported'
              ? 'This model cannot be checked. '
              : 'Partial check. ') + (audit.notes ?? []).join(' '),
        );
        const r = $('audit-rows');
        r.replaceChildren();
        for (const [k, name] of cats)
          for (const a of audit.examples[k] ?? []) {
            const p = [a.x, a.y, a.z];
            row(r, [name, btn(p.join(', '), () => W.jump(p)), clean(a.material) + ': ' + a.reason]);
          }
        $('audit-export').disabled = !r.childElementCount;
      } catch (e) {
        txt('audit-status', e.message);
      } finally {
        $('audit-run').disabled = false;
      }
    });
  }
  $('audit-run').onclick = runAudit;
  $('audit-demo').onclick = () => {
    const m = demoBuild();
    put(m, 11, 20, 8, 'minecraft:sand');
    put(m, 12, 20, 11, 'minecraft:lantern[hanging=true,waterlogged=false]');
    put(m, 28, 20, 19, 'minecraft:stone_bricks');
    put(m, 29, 20, 19, 'minecraft:stone_bricks');
    m.name = 'Frostgate lodge · check sample';
    W.set(m);
    runAudit();
  };
  $('audit-export').onclick = () => {
    if (audit)
      csv('blockview-build-checks.csv', [
        ['check', 'x', 'y', 'z', 'block', 'finding'],
        ...cats.flatMap(([k]) =>
          (audit.examples[k] ?? []).map((a) => [k, a.x, a.y, a.z, a.material, a.reason]),
        ),
      ]);
  };
  function init() {
    const m = ready();
    if (!m) return;
    revision = null;
    diff = null;
    audit = null;
    auditGen++;
    revLoad++;
    txt('diff-name', 'No revision selected');
    txt('diff-status', 'Open a revision or try the sample.');
    metrics('diff-stats', []);
    $('diff-export').disabled = true;
    drawDiff();
    metrics('audit-stats', []);
    $('audit-rows').replaceChildren();
    $('audit-export').disabled = true;
    txt('audit-status', 'Run the checks on this build, or try the flawed sample.');
    writePoint(0, m.origin);
    writePoint(
      1,
      m.origin.map((x, i) => x + m.dim[i] - 1),
    );
    pins = read('pins', []);
    drawPins();
    const q = read('supply', {});
    stock = Object.assign(Object.create(null), q.stock);
    sizes = Object.assign(Object.create(null), q.sizes);
    supply();
  }
  document.addEventListener('workbench-model', init);
  document.addEventListener('workbench-tab', (e) => {
    if (e.detail === 'supplyPage') supply();
  });
  init();
})();
