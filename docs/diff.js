'use strict';
((G) => {
  const MAX_CELLS = 12_000_000,
    MAX_CHANGES = 100000,
    DEFAULT_CHANGES = 4000,
    MAX_PALETTE = 65536;
  const AIR = new Set([
    'air',
    'minecraft:air',
    'minecraft:cave_air',
    'minecraft:void_air',
    'minecraft:structure_void',
  ]);
  const directions = ['north', 'east', 'south', 'west'];
  const turn = (d, r) => (directions.includes(d) ? directions[(directions.indexOf(d) + r) % 4] : d);
  const curve = ['north_east', 'south_east', 'south_west', 'north_west'];
  function state(raw, r = 0) {
    if (!raw || AIR.has(raw)) return '';
    const i = raw.indexOf('[');
    if (i < 0 || !raw.endsWith(']')) return raw;
    const base = raw.slice(0, i),
      fields = raw
        .slice(i + 1, -1)
        .split(',')
        .map((k) => k.split('=', 2));
    for (const f of fields) {
      const [k, v] = f;
      if (directions.includes(k)) f[0] = turn(k, r);
      if (k === 'facing' || k === 'horizontal_facing') f[1] = turn(v, r);
      if (k === 'axis' && r % 2) f[1] = v === 'x' ? 'z' : v === 'z' ? 'x' : v;
      if (k === 'rotation' && /^(?:[0-9]|1[0-5])$/.test(v)) f[1] = String((Number(v) + 4 * r) % 16);
      if (k === 'orientation' && typeof v === 'string')
        f[1] = v
          .split('_')
          .map((x) => turn(x, r))
          .join('_');
      if (k === 'shape' && typeof v === 'string') {
        if (curve.includes(v)) f[1] = curve[(curve.indexOf(v) + r) % 4];
        else if (v === 'north_south' && r % 2) f[1] = 'east_west';
        else if (v === 'east_west' && r % 2) f[1] = 'north_south';
        else if (v.startsWith('ascending_')) f[1] = 'ascending_' + turn(v.slice(10), r);
      }
    }
    return (
      base +
      '[' +
      fields
        .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
        .map((k) => k.join('='))
        .join(',') +
      ']'
    );
  }
  const safeXYZ = (a) =>
    Array.isArray(a) &&
    a.length === 3 &&
    a.every((n) => Number.isSafeInteger(n) && Math.abs(n) <= 30_000_000);
  function check(m, label) {
    if (!m || !safeXYZ(m.dim) || m.dim.some((n) => n < 1 || n > 2048))
      throw Error(label + ' has invalid voxel dimensions.');
    const n = m.dim.reduce((a, b) => a * b, 1);
    if (n > MAX_CELLS)
      throw Error('Comparison exceeds the 12 million combined-cell budget; export a smaller region.');
    if (!(m.grid instanceof Uint16Array) || m.grid.length !== n)
      throw Error(label + ' has an invalid voxel grid.');
    if (
      !Array.isArray(m.palette) ||
      !m.palette.length ||
      m.palette.length > MAX_PALETTE ||
      m.palette.some((s) => typeof s !== 'string' || s.length > 4096)
    )
      throw Error(label + ' has an invalid block palette.');
    const o = m.origin ?? [0, 0, 0];
    if (!safeXYZ(o)) throw Error(label + ' has an invalid coordinate origin.');
    return o;
  }
  function compare(base, next, offset = [0, 0, 0], options = {}) {
    const bo = check(base, 'Base'),
      no = check(next, 'Revision');
    if (base.grid.length + next.grid.length > MAX_CELLS)
      throw Error('Comparison exceeds the 12 million combined-cell budget; export a smaller region.');
    if (!safeXYZ(offset)) throw Error('Use a valid integer X/Y/Z translation.');
    const r = options.rotation ?? 0,
      max = options.maxChanges ?? DEFAULT_CHANGES;
    if (!Number.isInteger(r) || r < 0 || r > 3)
      throw Error('Rotation must be 0–3 clockwise quarter turns about Y.');
    if (!Number.isInteger(max) || max < 0 || max > MAX_CHANGES)
      throw Error('Change list limit must be 0–100,000.');
    const [ox, oy, oz] = no.map((v, i) => v + offset[i]);
    const [bw, bh, bd] = base.dim,
      [nw, nh, nd] = next.dim;
    const bp = base.palette.map((s) => state(s)),
      np = next.palette.map((s) => state(s, r));
    const changes = [],
      material = new Map(),
      counts = { added: 0, removed: 0, replaced: 0, unchanged: 0, total: 0 };
    const bounds = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    function valid(p, i) {
      if (i >= p.length || p[i] === undefined) throw Error('Voxel references a missing palette state.');
      return p[i];
    }
    function addMaterial(s, a) {
      const name = s.split('[')[0];
      let q = material.get(name);
      if (!q) {
        q = { name, added: 0, removed: 0, net: 0 };
        material.set(name, q);
      }
      q[a]++;
      q.net = q.added - q.removed;
    }
    function record(type, x, y, z, b, n) {
      counts[type]++;
      counts.total++;
      if (b) addMaterial(b, 'removed');
      if (n) addMaterial(n, 'added');
      if (changes.length < max) changes.push({ type, x, y, z, before: b || null, after: n || null });
      const at = [x, y, z];
      for (let i = 0; i < 3; i++) {
        if (at[i] < bounds.min[i]) bounds.min[i] = at[i];
        if (at[i] > bounds.max[i]) bounds.max[i] = at[i];
      }
    }
    function nextAt(x, y, z) {
      const X = x - ox,
        Z = z - oz,
        Y = y - oy;
      const a = r === 0 ? X : r === 1 ? Z : r === 2 ? -X : -Z,
        b = r === 0 ? Z : r === 1 ? -X : r === 2 ? -Z : X;
      return a >= 0 && a < nw && Y >= 0 && Y < nh && b >= 0 && b < nd
        ? valid(np, next.grid[(Y * nd + b) * nw + a])
        : '';
    }
    function baseAt(x, y, z) {
      const a = x - bo[0],
        b = z - bo[2],
        c = y - bo[1];
      return a >= 0 && a < bw && c >= 0 && c < bh && b >= 0 && b < bd
        ? valid(bp, base.grid[(c * bd + b) * bw + a])
        : '';
    }
    let i = 0;
    for (let y = 0; y < bh; y++)
      for (let z = 0; z < bd; z++)
        for (let x = 0; x < bw; x++, i++) {
          const b = valid(bp, base.grid[i]);
          if (!b) continue;
          const X = x + bo[0],
            Y = y + bo[1],
            Z = z + bo[2],
            n = nextAt(X, Y, Z);
          if (!n) record('removed', X, Y, Z, b, n);
          else if (n !== b) record('replaced', X, Y, Z, b, n);
          else counts.unchanged++;
        }
    i = 0;
    for (let y = 0; y < nh; y++)
      for (let z = 0; z < nd; z++)
        for (let x = 0; x < nw; x++, i++) {
          const n = valid(np, next.grid[i]);
          if (!n) continue;
          const X = ox + (r === 0 ? x : r === 1 ? -z : r === 2 ? -x : z),
            Y = oy + y,
            Z = oz + (r === 0 ? z : r === 1 ? x : r === 2 ? -z : -x);
          if (!baseAt(X, Y, Z)) record('added', X, Y, Z, '', n);
        }
    return {
      counts,
      changes,
      truncated: counts.total > changes.length,
      materials: [...material.values()].sort(
        (a, b) => Math.abs(b.net) - Math.abs(a.net) || a.name.localeCompare(b.name),
      ),
      bounds: counts.total ? bounds : null,
      offset: offset.slice(),
      rotation: r,
    };
  }
  G.BlockDiff = { compare, MAX_CELLS, MAX_CHANGES, DEFAULT_CHANGES };
})(typeof window === 'undefined' ? globalThis : window);
