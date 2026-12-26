'use strict';
(function (G) {
  const EMPTY = -32768,
    MAX_BODY = 32 * 1024 * 1024,
    MAX_HEADER = 256 * 1024;
  const collidable = new Set([
    'polished_deepslate',
    'blackstone',
    'chiseled_polished_blackstone',
    'deepslate_tiles',
    'polished_blackstone',
    'polished_blackstone_bricks',
    'cracked_polished_blackstone_bricks',
    'crying_obsidian',
    'obsidian',
    'polished_basalt',
    'purple_terracotta',
    'black_terracotta',
    'stone_bricks',
    'cobblestone',
    'stone',
    'dirt',
    'grass_block',
    'spruce_log',
  ]);
  function defaultProperties(name, p) {
    const defaults = {};
    if (name.endsWith('_stairs'))
      Object.assign(defaults, {
        facing: 'north',
        half: 'bottom',
        shape: 'straight',
        waterlogged: 'false',
      });
    if (name.endsWith('_slab')) Object.assign(defaults, { type: 'bottom', waterlogged: 'false' });
    if (name.endsWith('_wall'))
      Object.assign(defaults, {
        east: 'none',
        north: 'none',
        west: 'none',
        south: 'none',
        up: 'true',
        waterlogged: 'false',
      });
    if (
      name.endsWith('_log') ||
      name.endsWith('_wood') ||
      name.endsWith('_basalt') ||
      name.endsWith('_chain')
    )
      defaults.axis = 'y';
    if (name === 'lantern' || name === 'soul_lantern')
      Object.assign(defaults, { hanging: 'false', waterlogged: 'false' });
    if (name.endsWith('_pane'))
      Object.assign(defaults, {
        east: 'false',
        north: 'false',
        west: 'false',
        south: 'false',
        waterlogged: 'false',
      });
    if (name === 'snow') defaults.layers = '1';
    if (name === 'grass_block' || name === 'podzol' || name === 'mycelium') defaults.snowy = 'false';
    if (name.endsWith('_door') && !name.endsWith('_trapdoor'))
      Object.assign(defaults, {
        facing: 'north',
        half: 'lower',
        hinge: 'left',
        open: 'false',
        powered: 'false',
      });
    if (name === 'ladder' || name === 'wall_torch' || name === 'stonecutter') defaults.facing = 'north';
    if (name === 'furnace' || name === 'blast_furnace' || name === 'smoker')
      Object.assign(defaults, { facing: 'north', lit: 'false' });
    if (name === 'pointed_dripstone')
      Object.assign(defaults, { vertical_direction: 'up', thickness: 'tip', waterlogged: 'false' });
    if (name === 'tall_grass') defaults.half = 'lower';
    if (name.endsWith('_pressure_plate')) defaults.powered = 'false';
    if (name === 'hay_block') defaults.axis = 'y';
    return { ...defaults, ...p };
  }
  function parse(bytes) {
    if (bytes.byteLength < 4 || bytes.byteLength > MAX_BODY)
      throw Error('This build file is too large or incomplete.');
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      n = data.getUint32(0, true);
    if (n < 1 || n > MAX_HEADER || n + 4 > bytes.length) throw Error('Invalid Blockview header.');
    let h;
    try {
      h = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(4, n + 4)));
    } catch {
      throw Error('Invalid Blockview metadata.');
    }
    if (
      h?.version !== 1 ||
      !['castle', 'terrain'].includes(h.kind) ||
      typeof h.name !== 'string' ||
      h.name.length > 75 ||
      !h.name.trim()
    )
      throw Error('Unsupported Blockview file.');
    const shape = h.shape,
      dim = h.kind === 'castle' ? 3 : 2;
    if (
      !Array.isArray(shape) ||
      shape.length !== dim ||
      !shape.every((v) => Number.isInteger(v) && v > 0 && v <= 4096)
    )
      throw Error('Invalid build dimensions.');
    const count = shape.reduce((a, v) => a * v, 1);
    if ((h.kind === 'castle' && count > 6_000_000) || (h.kind === 'terrain' && count > 3_000_000))
      throw Error('This build exceeds the mobile viewer limit.');
    if (
      !Array.isArray(h.origin) ||
      h.origin.length !== 3 ||
      !h.origin.every((v) => Number.isInteger(v) && Math.abs(v) <= 30_000_000)
    )
      throw Error('Invalid build origin.');
    if (!Array.isArray(h.palette) || !h.palette.length || h.palette.length > 4096)
      throw Error('Invalid block palette.');
    const palette = h.palette.map((b) => {
      if (
        !b ||
        typeof b.Name !== 'string' ||
        !/^minecraft:[a-z0-9_]{1,100}$/.test(b.Name) ||
        !b.Properties ||
        Array.isArray(b.Properties) ||
        typeof b.Properties !== 'object'
      )
        throw Error('Unrecognized vanilla block identifier.');
      for (const [k, v] of Object.entries(b.Properties))
        if (!/^[a-z0-9_]{1,40}$/.test(k) || typeof v !== 'string' || !/^[a-z0-9_-]{1,40}$/.test(v))
          throw Error('Invalid block state.');
      const name = b.Name.slice(10);
      return { name, p: defaultProperties(name, b.Properties) };
    });
    if (palette[0].name !== 'air') throw Error('Expected air at palette entry zero.');
    const parts = h.kind === 'castle' ? 1 : 4;
    if (n + 4 + 2 * parts * count !== bytes.byteLength) throw Error('Build data length is incorrect.');
    const fields = [];
    for (let part = 0; part < parts; part++) {
      const elev = h.kind === 'terrain' && part % 2 === 0,
        field = elev ? new Int16Array(count) : new Uint16Array(count);
      for (let i = 0, at = n + 4 + part * count * 2; i < count; i++, at += 2) {
        const value = elev ? data.getInt16(at, true) : data.getUint16(at, true);
        if (
          (!elev && value >= palette.length) ||
          (elev && value !== EMPTY && (value < -2048 || value > 4096))
        )
          throw Error('Out-of-range build data.');
        field[i] = value;
      }
      fields.push(field);
    }
    return { name: h.name.trim(), kind: h.kind, shape, origin: h.origin, palette, fields };
  }
  async function read(file) {
    if (!file || file.size < 12 || file.size > MAX_BODY)
      throw Error('This build file is too large or incomplete.');
    if (!G.DecompressionStream)
      throw Error('Open this file in a recent version of Safari, Chrome, or Firefox.');
    const stream = file.stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    const chunks = [];
    let n = 0;
    try {
      for (;;) {
        const { done, value } = await stream.read();
        if (done) break;
        n += value.length;
        if (n > MAX_BODY) {
          await stream.cancel();
          throw Error('Build expands beyond the browser limit.');
        }
        chunks.push(value);
      }
    } finally {
      stream.releaseLock();
    }
    const body = new Uint8Array(n);
    let cursor = 0;
    for (const c of chunks) {
      body.set(c, cursor);
      cursor += c.length;
    }
    return parse(body);
  }
  function castle(scene) {
    const [h, d, w] = scene.shape,
      [array] = scene.fields,
      plane = d * w,
      palette = scene.palette;
    const opaque = new Uint8Array(palette.map((b) => (collidable.has(b.name) ? 1 : 0)));
    const used = new Set(array);
    used.delete(0);
    const vd = [];
    // Exposed geometry only; neighbor queries still use the complete exact voxel grid.
    for (let y = 0, i = 0; y < h; y++)
      for (let z = 0; z < d; z++)
        for (let x = 0; x < w; x++, i++) {
          const k = array[i];
          if (k === 0) continue;
          if (
            x > 0 &&
            x < w - 1 &&
            y > 0 &&
            y < h - 1 &&
            z > 0 &&
            z < d - 1 &&
            opaque[array[i - 1]] &&
            opaque[array[i + 1]] &&
            opaque[array[i - w]] &&
            opaque[array[i + w]] &&
            opaque[array[i - plane]] &&
            opaque[array[i + plane]]
          )
            continue;
          vd.push(i);
        }
    return {
      exact: true,
      palette,
      used: [...used],
      obscured: (x, y, z) =>
        x >= 0 && x < w && z >= 0 && z < d && y >= 0 && y < h && opaque[array[(y * d + z) * w + x]],
      each(fn) {
        for (const i of vd) {
          const x = i % w,
            q = (i - x) / w,
            z = q % d,
            y = (q - z) / d,
            k = array[i];
          fn(x, y, z, k, null);
        }
      },
      bounds: [w, h, d],
    };
  }
  function terrain(scene, maxCells = 38_000) {
    const [d, w] = scene.shape,
      [elev, states] = scene.fields,
      palette = scene.palette;
    const step = Math.max(1, Math.ceil(Math.sqrt((d * w) / maxCells)));
    let min = Infinity,
      max = -Infinity;
    const d2 = Math.ceil(d / step),
      w2 = Math.ceil(w / step),
      tiles = new Array(d2 * w2),
      used = new Set();
    for (let z = 0; z < d2; z++)
      for (let x = 0; x < w2; x++) {
        // Pick the nearest measured column to the tile center. No averaged or invented evidence.
        const X = Math.min(x * step + (step >> 1), w - 1),
          Z = Math.min(z * step + (step >> 1), d - 1),
          i = Z * w + X;
        let pick = i,
          dist = Infinity;
        if (elev[i] === EMPTY)
          for (let zz = z * step; zz < Math.min((z + 1) * step, d); zz++)
            for (let xx = x * step; xx < Math.min((x + 1) * step, w); xx++) {
              const j = zz * w + xx,
                q = (xx - X) ** 2 + (zz - Z) ** 2;
              if (elev[j] !== EMPTY && q < dist) {
                pick = j;
                dist = q;
              }
            }
        if (elev[pick] !== EMPTY) {
          const y = elev[pick] + 1;
          min = Math.min(min, y);
          max = Math.max(max, y);
          tiles[z * w2 + x] = { y, k: states[pick] };
          used.add(states[pick]);
        }
      }
    if (min === Infinity) throw Error('The terrain file has no measured columns.');
    function low(x, z, top) {
      const n = x >= 0 && x < w2 && z >= 0 && z < d2 ? tiles[z * w2 + x] : undefined;
      return n ? Math.min(n.y, top) : Math.max(min - 2, top - 4);
    }
    return {
      exact: false,
      palette,
      used: [...used],
      obscured: () => false,
      step,
      each(fn) {
        for (let z = 0; z < d2; z++)
          for (let x = 0; x < w2; x++) {
            const t = tiles[z * w2 + x];
            if (!t) continue;
            fn(x * step, t.y - min, z * step, t.k, {
              w: Math.min(w - x * step, step),
              d: Math.min(d - z * step, step),
              lower: [
                low(x + 1, z, t.y) - min,
                low(x - 1, z, t.y) - min,
                low(x, z + 1, t.y) - min,
                low(x, z - 1, t.y) - min,
              ],
            });
          }
      },
      bounds: [w, max - min + 1, d],
    };
  }
  const api = { read, parse, castle, terrain, defaultProperties };
  if (typeof module === 'object') module.exports = api;
  else G.BlockviewImport = api;
})(typeof globalThis === 'object' ? globalThis : this);
