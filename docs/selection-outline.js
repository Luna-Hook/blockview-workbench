'use strict';
((G) => {
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const format = (n) => String(Math.round(n * 100) / 100);
  const corners = Array.from({ length: 8 }, (_, n) => [n & 1, (n >> 1) & 1, n >> 2]);
  const edges = [];
  for (let n = 0; n < 8; n++)
    for (let i = 0; i < 3; i++) if (!corners[n][i]) edges.push([n, n | (1 << i), i]);
  function firstVoxel(o, f, limits, reach, occupied) {
    let enter = 0,
      exit = reach;
    for (let i = 0; i < 3; i++) {
      const [lo, hi] = limits[i];
      if (Math.abs(f[i]) < 1e-9) {
        if (o[i] < lo || o[i] >= hi + 1) return null;
        continue;
      }
      const a = (lo - o[i]) / f[i],
        b = (hi + 1 - o[i]) / f[i];
      enter = Math.max(enter, Math.min(a, b));
      exit = Math.min(exit, Math.max(a, b));
    }
    if (exit <= enter) return null;
    const at = o.map((v, i) => Math.floor(v + f[i] * (enter + 1e-7)));
    const step = f.map((v) => (Math.abs(v) < 1e-9 ? 0 : Math.sign(v))),
      delta = f.map((v, i) => (step[i] ? Math.abs(1 / v) : Infinity));
    const next = at.map((v, i) => (step[i] ? (v + (step[i] > 0 ? 1 : 0) - o[i]) / f[i] : Infinity));
    const cap = limits.reduce((sum, [lo, hi]) => sum + hi - lo + 1, 4);
    for (let n = 0; n < cap; n++) {
      if (occupied(...at)) return at;
      const t = Math.min(...next);
      if (t >= exit || !Number.isFinite(t)) break;
      for (let i = 0; i < 3; i++)
        if (next[i] - t < 1e-8) {
          at[i] += step[i];
          next[i] += delta[i];
        }
    }
    return null;
  }
  function orbit({ cell, cam, pan, width, height, limits, occupied, reach }) {
    if (!cell || width < 1 || height < 1) return '';
    const cube = corners.map((c) => c.map((v, i) => v + cell[i])),
      center = cell.map((v) => v + 0.5);
    const project = (p) => {
      const q = p.map((v, i) => v - cam.t[i]);
      return [
        ((1 + dot(cam.r, q) * cam.s[0] + pan[0]) * width) / 2,
        ((1 - dot(cam.u, q) * cam.s[1] - pan[1]) * height) / 2,
      ];
    };
    const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
    const visible = (p) => {
      // Cast from the rendering side and a hair inside the cell to avoid ambiguous shared faces.
      const o = mix(p, center, 0.012).map((v, i) => v - cam.f[i] * reach);
      const hit = firstVoxel(o, cam.f, limits, reach + 0.05, occupied);
      return hit && hit.every((v, i) => v === cell[i]);
    };
    const commands = [];
    for (const [a, b, axis] of edges) {
      if (
        !corners[a].some((v, i) => i !== axis && Math.abs(cam.f[i]) > 1e-7 && v === Number(cam.f[i] < 0))
      )
        continue;
      const start = cube[a],
        end = cube[b];
      const [x, y] = project(start),
        [X, Y] = project(end);
      if (
        Math.max(x, X) < -8 ||
        Math.min(x, X) > width + 8 ||
        Math.max(y, Y) < -8 ||
        Math.min(y, Y) > height + 8
      )
        continue;
      const length = Math.hypot(X - x, Y - y);
      if (length < 0.65) continue;
      const sections = Math.max(1, Math.min(8, Math.ceil(length / 8)));
      let active = null;
      for (let p = 0; p <= sections; p++) {
        const on = p < sections && visible(mix(start, end, (p + 0.5) / sections));
        if (on && active === null) active = p;
        if (!on && active !== null) {
          const t = active / sections,
            s = p / sections;
          commands.push(
            'M' +
              format(x + (X - x) * t) +
              ',' +
              format(y + (Y - y) * t) +
              'L' +
              format(x + (X - x) * s) +
              ',' +
              format(y + (Y - y) * s),
          );
          active = null;
        }
      }
    }
    return commands.join('');
  }
  function section(cell, layer, ax, g) {
    if (!cell || cell[ax] !== layer) return '';
    const x = g.sx + (cell[g.i] - g.i0) * g.cell,
      y = g.sy + (g.flip ? g.j1 - cell[g.j] : cell[g.j] - g.j0) * g.cell;
    const endX = x + g.cell,
      endY = y + g.cell;
    if (endX < 0 || endY < 0 || x > g.w || y > g.h) return '';
    return (
      'M' + format(x) + ',' + format(y) + 'H' + format(endX) + 'V' + format(endY) + 'H' + format(x) + 'Z'
    );
  }
  const api = { firstVoxel, orbit, section };
  if (typeof module === 'object') module.exports = api;
  else G.WorkbenchOutline = api;
})(typeof globalThis === 'object' ? globalThis : this);
