'use strict';
// Intersect the very same transformed quads that were sent to WebGL. The
// voxel grid is only a spatial index. Air inside stairs and transparent
// texture pixels must let a click reach the block visible behind them.
((G) => {
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const at = (o, d, t) => o.map((v, i) => v + d[i] * t);
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  function ray(c, pan, nx, ny, reach) {
    const a = (nx - pan[0]) / c.s[0],
      b = (ny - pan[1]) / c.s[1];
    const shift = c.r.map((v, i) => v * a + c.u[i] * b);
    if (c.eye) return { o: c.eye, d: c.f.map((v, i) => v + shift[i]) };
    return { o: c.t.map((v, i) => v + shift[i] - reach * c.f[i]), d: c.f };
  }
  function project(p, c, pan, w, h) {
    const q = sub(p, c.eye || c.t),
      z = c.eye ? dot(q, c.f) : 1;
    if (z <= 0.05) return null;
    return [
      ((1 + pan[0] + (dot(q, c.r) * c.s[0]) / z) * w) / 2,
      ((1 - pan[1] - (dot(q, c.u) * c.s[1]) / z) * h) / 2,
    ];
  }
  function create({ models, idAt, obscured, atlas, size, cut }) {
    // Include neighboring cells when a model extends beyond its own block
    // (for example the top of a standing sign).
    const extra = [new Set([0]), new Set([0]), new Set([0])];
    const compiled = new Map();
    for (const [k, variants] of models) {
      compiled.set(
        k,
        variants.map((faces) =>
          faces.map((q) => {
            const [p, b, , a] = q.local,
              u = sub(b, p),
              v = sub(a, p),
              n = cross(u, v);
            for (const pt of q.local)
              for (let i = 0; i < 3; i++) {
                if (pt[i] < -1e-6) extra[i].add(1);
                if (pt[i] > 1 + 1e-6) extra[i].add(-1);
              }
            // Model transforms can include rotation and rescale. Solve the full
            // two-axis system instead of assuming a unit square.
            const uu = dot(u, u),
              uv = dot(u, v),
              vv = dot(v, v);
            return {
              ...q,
              p,
              n,
              u,
              v,
              uu,
              vv,
              uv,
              inv: 1 / (uu * vv - uv * uv),
              du: [b[3] - p[3], b[4] - p[4]],
              dv: [a[3] - p[3], a[4] - p[4]],
            };
          }),
        ),
      );
    }
    const deltas = [];
    for (const x of extra[0]) for (const y of extra[1]) for (const z of extra[2]) deltas.push([x, y, z]);
    const faces = (x, y, z) => {
      const vs = compiled.get(idAt(x, y, z));
      return vs?.[Math.abs((x * 31 + z * 17 + y * 11) | 0) % vs.length];
    };
    const visible = (f, x, y, z) =>
      !f.neigh || !obscured(x + f.neigh[0], y + f.neigh[1], z + f.neigh[2]);
    function first(o, d, limits, reach, through = null) {
      let lo = 0,
        hi = reach;
      for (let i = 0; i < 3; i++) {
        const a = limits[i][0] - Math.max(...extra[i]),
          b = limits[i][1] + 1 - Math.min(...extra[i]);
        if (Math.abs(d[i]) < 1e-10) {
          if (o[i] < a || o[i] >= b) return null;
          continue;
        }
        const t = (a - o[i]) / d[i],
          s = (b - o[i]) / d[i];
        lo = Math.max(lo, Math.min(t, s));
        hi = Math.min(hi, Math.max(s, t));
      }
      if (hi <= lo) return null;
      const cell = at(o, d, lo + 1e-7).map(Math.floor);
      const step = d.map((v) => (Math.abs(v) < 1e-10 ? 0 : Math.sign(v)));
      const next = cell.map((v, i) => (step[i] ? (v + (step[i] > 0 ? 1 : 0) - o[i]) / d[i] : Infinity));
      const delta = d.map((v, i) => (step[i] ? Math.abs(1 / v) : Infinity));
      let best = null,
        dist = hi + 1e-6;
      const cap = limits.reduce((sum, [a, b]) => sum + b - a + 1, 12);
      for (let j = 0; j < cap; j++) {
        for (const [dx, dy, dz] of deltas) {
          const x = cell[0] + dx,
            y = cell[1] + dy,
            z = cell[2] + dz;
          const list = faces(x, y, z);
          if (!list) continue;
          for (const q of list) {
            const den = dot(q.n, d);
            if (Math.abs(den) < 1e-11 || !Number.isFinite(q.inv) || !visible(q, x, y, z)) continue;
            const a = x + q.p[0] - o[0],
              b = y + q.p[1] - o[1],
              c = z + q.p[2] - o[2];
            const t = (q.n[0] * a + q.n[1] * b + q.n[2] * c) / den;
            if (t < lo - 1e-6 || t >= dist) continue;
            const rx = d[0] * t - a,
              ry = d[1] * t - b,
              rz = d[2] * t - c;
            const s = rx * q.u[0] + ry * q.u[1] + rz * q.u[2],
              v = rx * q.v[0] + ry * q.v[1] + rz * q.v[2];
            const U = (s * q.vv - v * q.uv) * q.inv,
              V = (v * q.uu - s * q.uv) * q.inv;
            if (U < -1e-7 || U > 1.0000001 || V < -1e-7 || V > 1.0000001) continue;
            if (atlas && !(through && through[0] === x && through[1] === y && through[2] === z)) {
              const tx = Math.floor(size * (q.p[3] + U * q.du[0] + V * q.dv[0])),
                ty = Math.floor(size * (q.p[4] + U * q.du[1] + V * q.dv[1]));
              if (atlas[4 * (ty * size + tx) + 3] < cut * 255) continue;
            }
            best = [x, y, z];
            dist = t;
          }
        }
        const t = Math.min(...next);
        if (t >= Math.min(hi, dist) - 1e-7 || !Number.isFinite(t)) break;
        for (let k = 0; k < 3; k++)
          if (next[k] - t < 1e-8) {
            next[k] += delta[k];
            cell[k] += step[k];
          }
      }
      return best ? { cell: best, distance: dist } : null;
    }
    function outline({ cell, cam, pan, width, height, limits, reach }) {
      const list = faces(...cell);
      if (!list) return '';
      const fmt = (n) => String(Math.round(n * 100) / 100);
      const seen = new Set(),
        path = [];
      for (const face of list) {
        if (!visible(face, ...cell)) continue;
        const points = face.local.map((p) => cell.map((v, i) => v + p[i]));
        const center = mix(points[0], points[2], 0.5);
        for (let j = 0; j < 4; j++) {
          const a = points[j],
            b = points[(j + 1) % 4],
            id = [a.map(fmt).join(','), b.map(fmt).join(',')].sort().join('|');
          if (seen.has(id)) continue;
          const p = project(a, cam, pan, width, height),
            q = project(b, cam, pan, width, height);
          if (
            !p ||
            !q ||
            Math.max(p[0], q[0]) < 0 ||
            Math.min(p[0], q[0]) > width ||
            Math.max(p[1], q[1]) < 0 ||
            Math.min(p[1], q[1]) > height
          )
            continue;
          const len = Math.hypot(p[0] - q[0], p[1] - q[1]);
          if (len < 0.25) continue;
          const steps = Math.min(6, Math.ceil(len / 16));
          let drawn = false;
          for (let l = 0; l < steps; l++) {
            const point = mix(mix(a, b, (l + 0.5) / steps), center, 0.012);
            const o = cam.eye || at(point, cam.f, -reach),
              d = cam.eye ? sub(point, cam.eye) : cam.f;
            const target = cam.eye ? 1 : reach;
            const result = first(o, d, limits, target + 0.02, cell);
            if (
              !result ||
              !result.cell.every((v, i) => v === cell[i]) ||
              Math.abs(result.distance - target) > (cam.eye ? 0.0005 : 0.012)
            )
              continue;
            const start = project(mix(a, b, l / steps), cam, pan, width, height),
              end = project(mix(a, b, (l + 1) / steps), cam, pan, width, height);
            if (start && end) {
              path.push('M' + start.map(fmt).join(',') + 'L' + end.map(fmt).join(','));
              drawn = true;
            }
          }
          if (drawn) seen.add(id);
        }
      }
      return path.join('');
    }
    return { first, outline };
  }
  const api = { create, ray, project };
  if (typeof module === 'object') module.exports = api;
  else G.WorkbenchPick = api;
})(typeof globalThis === 'object' ? globalThis : this);
