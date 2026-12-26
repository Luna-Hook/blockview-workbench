'use strict';
(() => {
  const E = window.SeedEngine;
  const $ = (id) => document.getElementById(id);
  const el = (key) => $('seed-' + key);
  const panel = $('seed-panel-template').content.firstElementChild;
  $('seedMapPage').append(panel);
  const form = el('settings'),
    canvas = el('canvas'),
    ctx = canvas.getContext('2d');
  const storageKey = 'blockview.seed.v1';
  const letter = (i) => 'ABCDE'[i];
  const fmt = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 1 });
  const pct = (n) => (n > 0 && n < 0.05 ? '<0.1' : n.toFixed(1)) + '%';
  const title = (tag, text, cls) => {
    const e = document.createElement(tag);
    e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };
  function button(text, fn) {
    const b = title('button', text);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  }
  function option(select, value, name) {
    select.add(new Option(name, String(value)));
  }
  const getNum = (id, def = NaN) => (el(id).value.trim() === '' ? def : Number(el(id).value));
  const put = (id, value) => {
    el(id).value = String(value);
  };
  const example = {
    seed: '3515201313347228787',
    version: 12104,
    dim: 0,
    y: 108,
    x: 72,
    z: 36,
    radius: 512,
    border: null,
  };
  const node = (id) => ({ id, area: 256, width: 1, depth: 1 });
  const rule = (a, b) => ({ a, b, type: 'touch', minA: 0, minB: 0, shared: 1, gap: 100 });
  const initial = () => ({
    nodes: [node(186)],
    edges: [],
    rank: 'distance',
    join: 'and',
    maxDistance: 0,
    closed: false,
  });
  const biomeList = () => E.biomes(getNum('version'), getNum('dim'));
  const economy = () => el('budget').value === 'economy';
  const narrow = () => matchMedia('(max-width:840px)').matches;
  const viewSize = () => ({ w: canvas.clientWidth, h: canvas.clientHeight });
  let isVisible = false,
    locator = false,
    worker = null,
    paused = false,
    image = null,
    selection = 0;
  let pin = null,
    cursor = null,
    moveX = 0,
    moveZ = 0,
    transform = null,
    panTimer = null;
  let raster = null,
    edges = null,
    job = null,
    dirty = false,
    mainResult = null;
  let lastProgress = '',
    activeTab = '',
    firstVisit = true;
  const colors = Array.from({ length: 256 }, (_, i) => {
    const n = parseInt(E.COLORS[i] || '35444b', 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  });
  const inks = ['#ffffed', '#ffc34b', '#58f6f0', '#ff91e3', '#acbcff'];
  const slider = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const fields = {
    x: 'x',
    z: 'z',
    y: 'y',
    radius: 'radius',
    version: 'version',
    dim: 'dim',
    seed: 'number',
  };
  for (const v of E.VERSIONS) option(el('version'), v, E.versionName(v));
  function readWorld() {
    const world = {
      seed: el('number').value.trim(),
      version: getNum('version'),
      dim: getNum('dim'),
      y: getNum('y'),
      x: getNum('x'),
      z: getNum('z'),
      radius: getNum('radius'),
      border: null,
    };
    if (el('has-border').checked)
      world.border = { x: getNum('bx'), z: getNum('bz'), radius: getNum('br') };
    return E.validateWorld(world);
  }
  function applyWorld(w) {
    for (const [name, field] of Object.entries(fields)) put(field, w[name]);
    el('has-border').checked = !!w.border;
    el('border').hidden = !w.border;
    if (w.border) for (const k of ['x', 'z', 'radius']) put('b' + k[0], w.border[k]);
  }
  function showError(message = '') {
    el('error').textContent = message;
    el('error').hidden = !message;
    if (message) el('progress').textContent = message;
  }
  function estimate() {
    el('border').hidden = !el('has-border').checked;
    try {
      const w = readWorld(),
        g = E.plan(w, locator, economy()).at(-1);
      el('estimate').textContent =
        fmt(g.x1 - g.x0 + 1) +
        ' × ' +
        fmt(g.z1 - g.z0 + 1) +
        ' blocks · ' +
        (g.step === 1
          ? 'one block per cell'
          : 'estimated at ' + g.step + ' × ' + g.step + ' blocks per cell') +
        (g.clipped ? ' · clipped to limits' : '');
    } catch {
      el('estimate').textContent = 'Enter a Java seed and a radius of 8–65,536 blocks.';
    }
  }
  function qField(group, key, label, value, choices, optional = false) {
    const wrapper = title('label', label),
      input = document.createElement(choices ? 'select' : 'input');
    input.dataset.field = key;
    if (choices) for (const [v, name] of choices) option(input, v, name);
    else {
      input.type = 'number';
      input.min = ['minA', 'minB', 'gap'].includes(key) ? '0' : '1';
      if (['minA', 'minB'].includes(key)) {
        input.max = '100';
        input.step = 'any';
      }
      if (optional) input.placeholder = 'Optional';
    }
    input.value = String(value ?? '');
    wrapper.append(input);
    group.append(wrapper);
    return input;
  }
  function readField(row, key, defaultValue = NaN) {
    const field = row.querySelector('[data-field="' + key + '"]');
    return field?.value !== '' ? Number(field?.value) : defaultValue;
  }
  function readGraph(all = false) {
    const linked = el('linked').checked || all;
    const rows = [...panel.querySelectorAll('.seed-node')];
    const nodes = rows.slice(0, linked ? 5 : 1).map((row) => ({
      id: readField(row, 'id'),
      area: readField(row, 'area'),
      width: readField(row, 'width', 1),
      depth: readField(row, 'depth', 1),
    }));
    const edges = linked
      ? [...el('edges').querySelectorAll('.seed-edge')].map((row) => ({
          a: readField(row, 'a'),
          b: readField(row, 'b'),
          type: row.querySelector('[data-field="type"]').value,
          minA: readField(row, 'minA', 0),
          minB: readField(row, 'minB', 0),
          shared: readField(row, 'shared', 1),
          gap: readField(row, 'gap', 0),
        }))
      : [];
    return {
      nodes,
      edges,
      join: el('join').value,
      rank: el('rank').value,
      maxDistance: getNum('distance', 0),
      closed: el('closed').checked,
    };
  }
  function newBiome(q) {
    const list = biomeList(),
      used = new Set(q.nodes.map((n) => n.id));
    return [29, 4, 1, 2, 5, ...list].find((id) => list.includes(id) && !used.has(id));
  }
  function appendRegion(q) {
    const next = newBiome(q);
    if (next === undefined || q.nodes.length >= 5) return;
    const i = q.nodes.length;
    q.nodes.push(node(next));
    q.edges.push(rule(i - 1, i));
  }
  function editGraph(fn) {
    const q = readGraph(true);
    fn(q);
    renderGraph(q, el('linked').checked);
    changed();
  }
  function renderGraph(q, linked = q.nodes.length > 1) {
    const list = biomeList();
    el('first').replaceChildren();
    el('extra').replaceChildren();
    el('edges').replaceChildren();
    el('linked').checked = linked;
    el('graph').hidden = !linked;
    put('rank', q.rank);
    put('join', q.join);
    put('distance', q.maxDistance || '');
    el('closed').checked = q.closed;
    if (linked && q.nodes.length < 2) appendRegion(q);
    for (const [i, n] of q.nodes.entries()) {
      const row = title('div', '', 'seed-node');
      const kind = qField(
        row,
        'id',
        i === 0 && !linked ? 'Biome' : 'Region ' + letter(i) + ' · biome',
        n.id,
        list.map((k) => [k, E.LABELS[k]]),
      );
      kind.setAttribute('aria-label', 'Biome ' + letter(i));
      const line = title('div', '', 'seed-row seed-node-size');
      qField(line, 'area', 'Area ≥ (blocks²)', n.area);
      qField(line, 'width', 'Width ≥', n.width === 1 ? '' : n.width, null, true);
      qField(line, 'depth', 'Depth ≥', n.depth === 1 ? '' : n.depth, null, true);
      row.append(line);
      if (i > 1)
        row.append(
          button('Remove ' + letter(i), () =>
            editGraph((state) => {
              state.nodes.splice(i, 1);
              state.edges = state.edges
                .filter((e) => e.a !== i && e.b !== i)
                .map((e) => ({ ...e, a: e.a > i ? e.a - 1 : e.a, b: e.b > i ? e.b - 1 : e.b }));
            }),
          ),
        );
      (i === 0 ? el('first') : el('extra')).append(row);
    }
    el('add-region').disabled = q.nodes.length >= 5 || newBiome(q) === undefined;
    const labels = q.nodes.map((_, i) => [i, letter(i)]);
    for (const [i, e] of q.edges.entries()) {
      const row = title('div', '', 'seed-edge');
      const line = title('div', '', 'seed-row seed-pair');
      const a = qField(line, 'a', 'From', e.a, labels);
      const type = qField(line, 'type', 'Rule', e.type, [
        ['touch', 'Touches'],
        ['near', 'Nearby'],
      ]);
      const b = qField(line, 'b', 'To', e.b, labels);
      const touch = title('div', '', 'seed-row seed-node-size');
      qField(touch, 'shared', 'Shared ≥', e.shared);
      const mA = qField(touch, 'minA', 'From %', e.minA);
      const mB = qField(touch, 'minB', 'To %', e.minB);
      const near = title('div', '');
      qField(near, 'gap', 'Maximum gap (blocks)', e.gap);
      function show() {
        touch.hidden = type.value !== 'touch';
        near.hidden = !touch.hidden;
        for (const [input, side] of [
          [mA, a],
          [mB, b],
        ])
          input.parentElement.firstChild.textContent = letter(+side.value) + ' % ≥';
      }
      for (const field of [type, a, b]) field.addEventListener('change', show);
      row.append(line, touch, near);
      show();
      if (q.edges.length > 1)
        row.append(button('Remove link', () => editGraph((state) => state.edges.splice(i, 1))));
      el('edges').append(row);
    }
    el('add-edge').disabled = q.edges.length >= (q.nodes.length * (q.nodes.length - 1)) / 2;
  }
  el('linked').addEventListener('change', () => renderGraph(readGraph(true), el('linked').checked));
  el('add-region').onclick = () => editGraph(appendRegion);
  el('add-edge').onclick = () =>
    editGraph((q) => {
      for (let a = 0; a < q.nodes.length; a++)
        for (let b = a + 1; b < q.nodes.length; b++)
          if (!q.edges.some((e) => (e.a === a && e.b === b) || (e.b === a && e.a === b))) {
            q.edges.push(rule(a, b));
            return;
          }
    });
  el('dim').addEventListener('change', () => {
    const dim = getNum('dim');
    put('y', dim === 0 ? 96 : 64);
    const q = initial();
    q.nodes[0] = node(dim === 0 ? 1 : dim === -1 ? 8 : 9);
    renderGraph(q);
    estimate();
  });
  el('version').addEventListener('change', () => {
    const q = readGraph(),
      list = biomeList();
    for (const n of q.nodes) if (!list.includes(n.id)) n.id = newBiome(q) ?? list[0];
    renderGraph(q);
  });
  function restore() {
    let ok = false;
    try {
      const s = JSON.parse(localStorage.getItem(storageKey));
      if (s?.world && s.query) {
        E.validateWorld(s.world);
        E.validateQuery(s.query, s.world);
        applyWorld(s.world);
        renderGraph(s.query);
        put('budget', s.economy ? 'economy' : 'standard');
        el('advanced').open = !!s.advanced || s.query.nodes.length > 1;
        el('remember').checked = true;
        ok = true;
      }
    } catch {
      /* Unavailable storage or a stale version never prevents local work. */
    }
    if (!ok) {
      applyWorld(example);
      renderGraph(initial());
    }
    estimate();
  }
  function remember() {
    try {
      if (!el('remember').checked) {
        localStorage.removeItem(storageKey);
        el('privacy').textContent = 'Each scan runs in this browser. No seed is saved.';
        return;
      }
      const world = readWorld();
      const query = E.validateQuery(readGraph(), world);
      localStorage.setItem(
        storageKey,
        JSON.stringify({ world, query, economy: economy(), advanced: el('advanced').open }),
      );
      el('privacy').textContent = 'Saved in this browser. Uncheck to erase the seed and settings.';
    } catch {
      el('privacy').textContent = 'Could not save these settings. Check the fields and browser storage.';
    }
  }
  el('remember').addEventListener('change', remember);
  restore();

  function colorize() {
    if (!image) return;
    const { g, samples, ids, matches } = image;
    const chosen = matches?.[selection];
    const keys = new Map(chosen?.parts.map((p, i) => [p.key, i]) || []);
    raster = document.createElement('canvas');
    raster.width = g.width;
    raster.height = g.height;
    const buffer = raster.getContext('2d');
    const pixels = buffer.createImageData(g.width, g.height);
    edges = Array.from(keys, () => new Path2D());
    for (let i = 0; i < samples.length; i++) {
      const rgb = colors[samples[i]];
      const part = chosen ? keys.get(ids[i]) : undefined;
      const factor = chosen && part === undefined ? 0.48 : 1;
      const k = 4 * i;
      pixels.data[k] = rgb[0] * factor;
      pixels.data[k + 1] = rgb[1] * factor;
      pixels.data[k + 2] = rgb[2] * factor;
      pixels.data[k + 3] = 255;
      if (part === undefined) continue;
      const x = i % g.width,
        z = Math.floor(i / g.width),
        path = edges[part];
      const left = x * g.step,
        top = z * g.step,
        right = Math.min(left + g.step, g.x1 - g.x0 + 1),
        bottom = Math.min(top + g.step, g.z1 - g.z0 + 1);
      if (!x || ids[i - 1] !== ids[i]) {
        path.moveTo(left, top);
        path.lineTo(left, bottom);
      }
      if (x === g.width - 1 || ids[i + 1] !== ids[i]) {
        path.moveTo(right, top);
        path.lineTo(right, bottom);
      }
      if (!z || ids[i - g.width] !== ids[i]) {
        path.moveTo(left, top);
        path.lineTo(right, top);
      }
      if (z === g.height - 1 || ids[i + g.width] !== ids[i]) {
        path.moveTo(left, bottom);
        path.lineTo(right, bottom);
      }
    }
    buffer.putImageData(pixels, 0, 0);
    draw();
  }
  function draw() {
    const { w, h } = viewSize();
    if (!w || !h || !isVisible) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#101b21';
    ctx.fillRect(0, 0, w, h);
    if (!raster || !image) {
      transform = null;
      return;
    }
    const { g, world, matches } = image;
    const width = g.x1 - g.x0 + 1,
      depth = g.z1 - g.z0 + 1;
    const k = Math.min((w - 12) / width, (h - 12) / depth);
    const l = (w - width * k) / 2 + moveX,
      t = (h - depth * k) / 2 + moveZ;
    transform = { l, t, k };
    const x = (n) => l + (n - g.x0 + 0.5) * k;
    const z = (n) => t + (n - g.z0 + 0.5) * k;
    ctx.save();
    ctx.beginPath();
    ctx.rect(l, t, width * k, depth * k);
    ctx.clip();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(raster, l, t, g.width * g.step * k, g.height * g.step * k);
    const gridStep = 2 ** Math.ceil(Math.log2(84 / k));
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(12,22,30,.18)';
    ctx.beginPath();
    for (let i = Math.ceil(g.x0 / gridStep) * gridStep; i <= g.x1; i += gridStep) {
      ctx.moveTo(x(i), t);
      ctx.lineTo(x(i), t + depth * k);
    }
    for (let i = Math.ceil(g.z0 / gridStep) * gridStep; i <= g.z1; i += gridStep) {
      ctx.moveTo(l, z(i));
      ctx.lineTo(l + width * k, z(i));
    }
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = g.explicit?.some(Boolean) ? '#e6b985' : '#63777f';
    ctx.lineWidth = 1;
    ctx.strokeRect(l, t, width * k, depth * k);
    ctx.save();
    ctx.translate(l, t);
    ctx.scale(k, k);
    for (const [i, p] of edges.entries()) {
      ctx.lineWidth = 3.8 / k;
      ctx.strokeStyle = '#071116';
      ctx.stroke(p);
      ctx.lineWidth = 2.1 / k;
      ctx.strokeStyle = inks[i];
      ctx.stroke(p);
    }
    ctx.restore();
    if (E.offset(g, world.x, world.z) >= 0) {
      const cx = x(world.x),
        cz = z(world.z);
      for (const [width, color] of [
        [3.5, '#121925'],
        [1.5, '#fff'],
      ]) {
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.moveTo(cx - 8, cz);
        ctx.lineTo(cx + 8, cz);
        ctx.moveTo(cx, cz - 8);
        ctx.lineTo(cx, cz + 8);
        ctx.stroke();
      }
    }
    for (const [i, p] of (matches?.[selection]?.parts || []).entries()) {
      ctx.fillStyle = inks[i];
      ctx.strokeStyle = '#101b21';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x(p.x), z(p.z), 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#101b21';
      ctx.font = 'bold 12px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(letter(i), x(p.x), z(p.z));
    }
    if (pin) {
      ctx.strokeStyle = '#111c22';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x(pin.x), z(pin.z), 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#fafefa';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    const length = gridStep * k;
    ctx.fillStyle = '#0c161ce6';
    ctx.fillRect(9, h - 43, length + 16, 34);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#f0f5e7';
    ctx.font = '12px monospace';
    ctx.fillText(fmt(gridStep) + ' blocks', 17, h - 26);
    ctx.fillRect(17, h - 20, length, 2);
  }
  function point(clientX, clientY) {
    if (!transform || !image) return null;
    const rect = canvas.getBoundingClientRect(),
      g = image.g;
    const x = g.x0 + Math.floor((clientX - rect.left - transform.l) / transform.k);
    const z = g.z0 + Math.floor((clientY - rect.top - transform.t) / transform.k);
    if (E.offset(g, x, z) < 0) return null;
    return { x, z };
  }
  function inspect(p) {
    if (!image || !p) return;
    const i = E.offset(image.g, p.x, p.z);
    if (i < 0) return;
    cursor = { x: p.x, y: image.world.y, z: p.z };
    el('coordinate').textContent = 'X ' + p.x + '   Y ' + cursor.y + '   Z ' + p.z;
    el('hover').textContent =
      (pin ? 'Pinned · ' : '') + E.LABELS[image.samples[i]] + (image.g.step > 1 ? ' · estimate' : '');
    el('copy').disabled = false;
  }
  async function copy(p, b) {
    const value = [p.x, p.y, p.z].join(' ');
    const before = b.textContent;
    try {
      await navigator.clipboard.writeText(value);
      b.textContent = 'Copied';
      setTimeout(() => {
        if (b.textContent === 'Copied') b.textContent = before;
      }, 1400);
    } catch {
      el('progress').textContent = 'Copy these coordinates manually — ' + value;
    }
  }
  el('copy').onclick = () => cursor && copy(cursor, el('copy'));
  function legend() {
    const list = el('legend');
    const ids = [...new Set(image.samples)].sort((a, b) => E.LABELS[a].localeCompare(E.LABELS[b]));
    list.replaceChildren();
    for (const id of ids) {
      const b = button(E.LABELS[id], () => {
        if (!image) return;
        const target = image.world;
        applyWorld(target);
        renderGraph({ ...initial(), nodes: [node(id)] });
        el('advanced').open = false;
        if (!locator) $('seedLocateTab').click();
        launch();
      });
      const swatch = title('i', '');
      swatch.style.backgroundColor = '#' + E.COLORS[id];
      b.prepend(swatch);
      list.append(b);
    }
    el('legend-card').hidden = false;
  }
  function explainResult() {
    const { g, world, matches, limited, found, focus } = image;
    const approximate = g.step !== 1;
    const chosen = matches[selection];
    el('results').hidden = false;
    el('result-count').textContent =
      (!found ? '0' : fmt(matches.length) + ' of ' + fmt(found) + (limited ? '+' : '')) +
      (focus ? ' · verification' : approximate ? ' · estimated' : ' · 1 block/cell');
    const notes = [];
    if (!found) notes.push('No match found at this resolution in the scanned area.');
    if (approximate) notes.push(g.step + ' × ' + g.step + ' cells can join or miss narrow regions.');
    if (chosen?.clipped)
      notes.push(
        'Incomplete at the scan edge. Area and boundary shares describe only the visible portion.',
      );
    if (chosen?.border) notes.push('Measured to your chosen world border.');
    if (limited)
      notes.push(
        'Search cap reached. Results and ranking are partial. Reduce the radius or add stricter rules.',
      );
    if (focus)
      notes.push(
        'Checking the same sampled regions in a smaller window. A region can split or extend beyond it.',
      );
    el('result-note').textContent = notes.join(' ');
    const list = el('candidates');
    list.replaceChildren();
    for (const [i, m] of matches.entries()) {
      const b = button(i + 1 + ' · ' + fmt(m.distance) + ' b', () => {
        selection = i;
        pin = null;
        colorize();
        explainResult();
        inspect(m.parts[0]);
      });
      b.title =
        'Rank ' + (i + 1) + ' · ' + fmt(m.area) + ' blocks² · ' + fmt(m.shared) + ' shared edges';
      b.setAttribute('aria-pressed', String(selection === i));
      list.append(b);
    }
    const details = el('details');
    details.replaceChildren();
    if (chosen) {
      for (const [i, p] of chosen.parts.entries()) {
        const item = title('div', '', 'seed-part');
        const name = title('strong', letter(i) + ' · ' + E.LABELS[p.id]);
        name.style.color = inks[i];
        const coords = title('span', 'X ' + p.x + '   Y ' + world.y + '   Z ' + p.z);
        const b = button('Copy ' + letter(i), () => copy({ x: p.x, y: world.y, z: p.z }, b));
        const area =
          (approximate ? '≈ ' : '') +
          fmt(p.area) +
          ' blocks² · ' +
          fmt(p.width) +
          ' × ' +
          fmt(p.depth) +
          ' · perimeter ' +
          fmt(p.perimeter) +
          (p.clipped ? ' · incomplete' : '') +
          (p.border ? ' · border' : '');
        const nearest = title(
          'span',
          'Nearest sample · X ' +
            p.nearX +
            '   Z ' +
            p.nearZ +
            ' · ' +
            fmt(p.distance) +
            ' blocks from center',
          'seed-muted',
        );
        const jump = button('Copy nearest', () => copy({ x: p.nearX, y: world.y, z: p.nearZ }, jump));
        item.append(name, coords, b, title('span', area), nearest, jump);
        details.append(item);
      }
      for (const r of chosen.links) {
        const a = letter(r.a),
          b = letter(r.b);
        const message =
          a +
          ' – ' +
          b +
          ' · ' +
          fmt(r.shared) +
          ' shared blocks · ' +
          a +
          ' ' +
          pct(r.pctA) +
          ' / ' +
          b +
          ' ' +
          pct(r.pctB) +
          (r.type === 'near' ? ' · ' + (r.gap === null ? 'outside gap' : 'gap ' + fmt(r.gap)) : '') +
          ' · ' +
          (r.pass ? 'passes' : 'fails');
        details.append(title('p', message, 'seed-relationship'));
      }
      if (approximate && !focus) {
        const canCheck = E.refineWindow(g, chosen, image.economy);
        if (canCheck) details.append(button('Check this group at 1 block', () => launch(chosen)));
        else
          details.append(
            title(
              'p',
              'This group exceeds the one-block window. Zoom in or narrow the search.',
              'seed-muted',
            ),
          );
      }
    }
    if (focus && mainResult)
      details.append(
        button('Back to full scan', () => {
          const old = mainResult;
          mainResult = null;
          display(old.image, old.selection);
          el('progress').textContent = old.progress;
        }),
      );
  }
  function display(data, index = 0) {
    image = data;
    selection = index;
    pin = null;
    const { g, world } = data;
    el('awaiting').hidden = true;
    el('scale').textContent =
      'Java ' +
      E.versionName(world.version) +
      ' · ' +
      ['Nether', 'Overworld', 'End'][world.dim + 1] +
      ' · Y ' +
      world.y +
      ' · ' +
      (g.step === 1 ? '1 block/cell' : g.step + ' × ' + g.step + ' estimate');
    el('results').hidden = !data.matches;
    el('legend-card').hidden = true;
    colorize();
    if (data.type === 'result') legend();
    if (data.matches) explainResult();
    inspect(
      data.matches?.[selection]?.parts[0] ||
        (E.offset(g, world.x, world.z) >= 0 ? world : E.center(g, 0)),
    );
  }

  function controls(on) {
    el('pause').hidden = el('cancel').hidden = el('bar').hidden = !on;
    el('pause').textContent = 'Pause';
    el('pause').disabled = false;
    paused = false;
    el('run').disabled = on;
    if (on) {
      el('bar').value = 0;
      lastProgress = 'Loading the browser generator…';
      el('progress').textContent = lastProgress;
    }
  }
  function stop(message = '') {
    clearTimeout(panTimer);
    panTimer = null;
    if (worker) worker.terminate();
    worker = null;
    job = null;
    controls(false);
    if (message) el('progress').textContent = message;
  }
  function changed() {
    dirty = true;
    stop();
    showError();
    estimate();
    mainResult = null;
    if (image?.matches) {
      image = { type: 'result', world: image.world, g: image.g, samples: image.samples };
      colorize();
    }
    el('results').hidden = true;
    el('legend-card').hidden = true;
    el('progress').textContent = image
      ? 'Previous map. Apply your changes to refresh.'
      : 'Apply the settings to begin.';
  }
  function launch(focus = null, scroll = true, mapOnly = false) {
    stop();
    showError();
    let world, query;
    try {
      world = readWorld();
      query = locator && !mapOnly ? E.validateQuery(readGraph(), world) : null;
    } catch (err) {
      showError(err.message);
      return;
    }
    if (focus) mainResult = { image, selection, progress: el('progress').textContent };
    else mainResult = null;
    if (!('Worker' in window) || !('WebAssembly' in window)) {
      showError('This browser needs Web Workers and WebAssembly to run the map.');
      return;
    }
    try {
      worker = new Worker('./seed-worker.js');
    } catch {
      showError('Local map worker unavailable. Open the site over HTTPS or localhost.');
      return;
    }
    const active = worker;
    job = { world, query, economy: economy(), focus };
    el('caption').textContent =
      (world.seed === example.seed ? 'Example seed · ' : '') +
      (query
        ? 'Adjacent blocks share an edge. Select a result to outline its regions.'
        : 'Horizontal biome slice. Terrain height and structures are not shown.');
    estimate();
    if (el('remember').checked) remember();
    controls(true);
    dirty = false;
    el('results').hidden = true;
    el('legend-card').hidden = true;
    if (!image) {
      el('awaiting').hidden = false;
      el('awaiting').textContent = 'Generating the biome map…';
    }
    if (scroll && narrow()) el('heading').scrollIntoView({ block: 'start' });
    const fail = (message) => {
      if (active !== worker) return;
      stop();
      showError(message);
      dirty = true;
      if (!image) el('awaiting').textContent = 'Map unavailable. See the message below.';
      if (mainResult) {
        const prev = mainResult;
        mainResult = null;
        display(prev.image, prev.selection);
      }
    };
    active.onerror = (e) => {
      e.preventDefault();
      fail('The local generator could not start. Refresh the page and try again.');
    };
    active.onmessage = ({ data }) => {
      if (worker !== active) return;
      if (data.type === 'error') {
        fail(data.message);
        return;
      }
      if (data.type === 'paused') {
        if (!paused) return;
        el('pause').textContent = 'Resume';
        el('pause').disabled = false;
        el('progress').textContent = 'Paused. Progress is kept in this tab.';
        return;
      }
      if (data.type === 'progress') {
        el('bar').value = data.progress;
        lastProgress =
          data.phase +
          (data.count
            ? ' · ' +
              Math.floor(data.progress * 100) +
              '% · ' +
              fmt(data.count) +
              ' / ' +
              fmt(data.total) +
              ' cells'
            : '');
        if (!paused) el('progress').textContent = lastProgress;
        return;
      }
      if (!['overview', 'result'].includes(data.type)) return;
      const { g } = data;
      const shown = { ...data, world, query, economy: job.economy };
      if (data.type === 'overview') {
        display(shown);
        el('progress').textContent = fmt(data.patches) + ' provisional patches. Refining the scan…';
        return;
      }
      stop();
      display(shown);
      el('progress').textContent =
        fmt(g.width * g.height) +
        ' cells · ' +
        (g.step === 1 ? 'block resolution' : g.step + '-block estimate') +
        (g.clipped ? ' · clipped by border or coordinate limit' : '') +
        (locator && !query ? ' · choose Find regions to search here' : '');
    };
    active.postMessage({ type: 'run', ...job });
  }
  form.addEventListener('input', (event) => {
    if (event.target !== el('remember')) changed();
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    launch();
  });
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('input[type=number],input[type=text]')) {
      e.preventDefault();
      launch();
    }
  });
  el('example').onclick = () => {
    applyWorld(example);
    renderGraph(initial());
    el('advanced').open = false;
    launch();
  };
  el('pause').onclick = () => {
    if (!worker) return;
    if (paused) {
      paused = false;
      worker.postMessage({ type: 'resume' });
      el('pause').textContent = 'Pause';
      el('progress').textContent = lastProgress;
    } else {
      paused = true;
      worker.postMessage({ type: 'pause' });
      el('pause').disabled = true;
      el('progress').textContent = 'Pausing after this tile…';
    }
  };
  el('cancel').onclick = () => {
    stop('Cancelled. No further blocks will be sampled.');
    if (!image) el('awaiting').textContent = 'Choose Draw map or Find regions to start again.';
    else if (mainResult) {
      const prev = mainResult;
      mainResult = null;
      display(prev.image, prev.selection);
    } else if (image.type === 'overview')
      el('progress').textContent = 'Cancelled. Showing the preliminary overview only.';
    else {
      el('progress').textContent = 'Cancelled. Previous map retained.';
      if (image.matches) explainResult();
    }
    dirty = true;
  };
  el('settings-link').onclick = () => {
    form.scrollIntoView({ block: 'start' });
    el('number').focus({ preventScroll: true });
  };
  function pan(x, z, r, wait = 190) {
    const b = el('has-border').checked
      ? { x: getNum('bx'), z: getNum('bz'), r: getNum('br') }
      : { x: 0, z: 0, r: E.LIMIT };
    const before = [getNum('x'), getNum('z'), getNum('radius')];
    if (![x, z, r, b.x, b.z, b.r].every(Number.isFinite)) return;
    put('x', slider(Math.round(x), Math.max(-E.LIMIT, b.x - b.r), Math.min(E.LIMIT, b.x + b.r)));
    put('z', slider(Math.round(z), Math.max(-E.LIMIT, b.z - b.r), Math.min(E.LIMIT, b.z + b.r)));
    put('radius', slider(Math.round(r), 8, E.MAX_RADIUS));
    if (before[0] === getNum('x') && before[1] === getNum('z') && before[2] === getNum('radius')) {
      draw();
      return;
    }
    changed();
    panTimer = setTimeout(() => launch(null, false, true), wait);
  }
  function zoom(factor, p = null) {
    const old = getNum('radius'),
      radius = slider(Math.round(old * factor), 8, E.MAX_RADIUS);
    if (old === radius) return;
    const x = getNum('x'),
      z = getNum('z'),
      zoom = (2 * radius + 1) / (2 * old + 1);
    pan(p ? p.x + (x - p.x) * zoom : x, p ? p.z + (z - p.z) * zoom : z, radius);
  }
  el('minus').onclick = () => zoom(2);
  el('plus').onclick = () => zoom(0.5);
  el('origin').onclick = () => pan(0, 0, getNum('radius'));
  const fingers = new Map();
  let anchor = null,
    pinch = null;
  const separation = () => {
    const [a, b] = [...fingers.values()];
    return Math.hypot(a.x - b.x, a.z - b.z);
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (!image || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, z: e.clientY });
    if (fingers.size === 1) anchor = { x: e.clientX, z: e.clientY, k: transform.k };
    else if (fingers.size === 2) {
      pinch = { distance: Math.max(1, separation()), scale: 1 };
      anchor = null;
      moveX = moveZ = 0;
      draw();
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!image) return;
    if (!fingers.has(e.pointerId)) {
      if (!pin) inspect(point(e.clientX, e.clientY));
      return;
    }
    fingers.set(e.pointerId, { x: e.clientX, z: e.clientY });
    if (pinch && fingers.size === 2) {
      pinch.scale = slider(separation() / pinch.distance, 0.25, 4);
      canvas.style.transform = 'scale(' + pinch.scale + ')';
    } else if (anchor) {
      moveX = e.clientX - anchor.x;
      moveZ = e.clientY - anchor.z;
      draw();
    }
  });
  function finish(e) {
    if (!fingers.has(e.pointerId)) return;
    fingers.delete(e.pointerId);
    if (pinch && fingers.size < 2) {
      canvas.style.transform = '';
      if (e.type === 'pointerup') zoom(1 / pinch.scale);
      pinch = null;
      anchor = null;
    } else if (anchor && fingers.size === 0) {
      const dx = moveX,
        dz = moveZ;
      moveX = moveZ = 0;
      if (e.type === 'pointerup' && Math.hypot(dx, dz) > 4)
        pan(getNum('x') - dx / anchor.k, getNum('z') - dz / anchor.k, getNum('radius'));
      else if (e.type === 'pointerup') {
        draw();
        const p = point(e.clientX, e.clientY);
        pin = pin && p && p.x === pin.x && p.z === pin.z ? null : p;
        inspect(p || image.world);
      }
      draw();
      anchor = null;
    }
  }
  canvas.addEventListener('pointerup', finish);
  canvas.addEventListener('pointercancel', finish);
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!image || !e.deltaY) return;
      e.preventDefault();
      zoom(e.deltaY > 0 ? 1.4 : 1 / 1.4, point(e.clientX, e.clientY));
    },
    { passive: false },
  );
  canvas.addEventListener('keydown', (e) => {
    const step = Math.max(1, Math.round(getNum('radius') / 3));
    const offset = {
      ArrowRight: [step, 0],
      ArrowLeft: [-step, 0],
      ArrowDown: [0, step],
      ArrowUp: [0, -step],
    }[e.key];
    if (offset) pan(getNum('x') + offset[0], getNum('z') + offset[1], getNum('radius'));
    else if (e.key === '+' || e.key === '=') zoom(0.5);
    else if (e.key === '-') zoom(2);
    else if (e.key === 'Escape' && image) {
      pin = null;
      inspect(image.world);
      draw();
    } else return;
    e.preventDefault();
  });
  new ResizeObserver(draw).observe(canvas);
  document.addEventListener('workbench-tab', (event) => {
    const page = event.detail;
    isVisible = page === 'seedMapPage' || page === 'seedLocatePage';
    document.body.classList.toggle('in-seed', isVisible);
    if (!isVisible) {
      if (worker) {
        stop('Stopped when leaving the map.');
        dirty = true;
      }
      clearTimeout(panTimer);
      activeTab = '';
      return;
    }
    if (activeTab === page) return;
    activeTab = page;
    locator = page === 'seedLocatePage';
    $(page).append(panel);
    el('heading').textContent = locator ? 'Seed Locator' : 'Seed Map';
    el('locator').hidden = !locator;
    el('run').textContent = locator ? 'Find regions' : 'Draw map';
    if (!locator) el('results').hidden = true;
    if (!locator && image?.matches) {
      image = { type: 'result', world: image.world, g: image.g, samples: image.samples };
      colorize();
    }
    if (locator && image?.matches && !dirty) el('results').hidden = false;
    if (worker) stop();
    estimate();
    if (firstVisit || !image || image.type === 'overview') {
      firstVisit = false;
      launch(null, false, !locator);
    } else {
      const sample = image.world.seed === example.seed ? 'Example seed · ' : '';
      el('caption').textContent =
        sample +
        (locator
          ? 'Set a biome and area, then choose Find regions.'
          : 'Horizontal biome slice. Terrain height and structures are not shown.');
      if (!dirty)
        el('progress').textContent =
          locator && !image.matches
            ? 'Choose Find regions to scan this area.'
            : 'Point or tap to inspect a coordinate.';
      requestAnimationFrame(draw);
    }
  });
  window.addEventListener('pagehide', () => stop());
})();
