'use strict';
(function (G) {
  const URL =
    'https://piston-data.mojang.com/v1/objects/ba2df812c2d12e0219c489c4cd9a5e1f0760f5bd/client.jar';
  const LEN = 31152600,
    PAGE = 32768;
  const rot = (p, o, k, d, r = false) => {
    const a = p.map((x, i) => x - o[i]),
      c = Math.cos((d * Math.PI) / 180),
      s = Math.sin((d * Math.PI) / 180);
    let [i, j] = k === 'x' ? [1, 2] : k === 'y' ? [2, 0] : [0, 1],
      q = a.slice(),
      scale = r ? 1 / Math.abs(c) : 1;
    q[i] = (a[i] * c - a[j] * s) * scale;
    q[j] = (a[i] * s + a[j] * c) * scale;
    return q.map((x, i) => x + o[i]);
  };
  const tiers = [1, 2, 4, 8, 16],
    linear = new Float64Array(256);
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    linear[i] = x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  }
  const gamma = (x) => 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
  function textureMip(bytes, detail, tint = null) {
    if (!tiers.includes(detail) || bytes?.length !== 1024)
      throw Error('Expected 16 by 16 RGBA and supported texture detail.');
    const out = new Uint8ClampedArray(detail * detail * 4),
      step = 16 / detail,
      area = step * step;
    if (step === 1 && !tint) {
      out.set(bytes);
      return out;
    }
    for (let y = 0; y < detail; y++)
      for (let x = 0; x < detail; x++) {
        const j = (y * detail + x) * 4;
        let a = 0,
          r = 0,
          g = 0,
          b = 0;
        for (let k = 0; k < step; k++)
          for (let l = 0; l < step; l++) {
            const i = ((y * step + k) * 16 + x * step + l) * 4,
              alpha = bytes[i + 3];
            if (!alpha) continue;
            a += alpha;
            r += alpha * linear[tint ? Math.round((bytes[i] * tint[0]) / 255) : bytes[i]];
            g += alpha * linear[tint ? Math.round((bytes[i + 1] * tint[1]) / 255) : bytes[i + 1]];
            b += alpha * linear[tint ? Math.round((bytes[i + 2] * tint[2]) / 255) : bytes[i + 2]];
          }
        if (a) {
          out[j] = gamma(r / a);
          out[j + 1] = gamma(g / a);
          out[j + 2] = gamma(b / a);
        }
        out[j + 3] = a / area;
      }
    return out;
  }
  const canon = (s) => s.replace(/^minecraft:/, '');
  const direc = {
    east: [1, 0, 0],
    west: [-1, 0, 0],
    up: [0, 1, 0],
    down: [0, -1, 0],
    south: [0, 0, 1],
    north: [0, 0, -1],
  };
  const F = {
    east: [
      [1, 0, 0],
      [1, 0, 1],
      [1, 1, 1],
      [1, 1, 0],
    ],
    west: [
      [0, 0, 1],
      [0, 0, 0],
      [0, 1, 0],
      [0, 1, 1],
    ],
    up: [
      [0, 1, 0],
      [1, 1, 0],
      [1, 1, 1],
      [0, 1, 1],
    ],
    down: [
      [0, 0, 1],
      [1, 0, 1],
      [1, 0, 0],
      [0, 0, 0],
    ],
    south: [
      [1, 0, 1],
      [0, 0, 1],
      [0, 1, 1],
      [1, 1, 1],
    ],
    north: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 0],
      [0, 1, 0],
    ],
  };
  const shade = { east: 0.8, west: 0.8, up: 1, down: 0.51, south: 0.9, north: 0.9 };
  function factors(dir, [x, y, z]) {
    return {
      east: [1 - z, 1 - y],
      west: [z, 1 - y],
      north: [1 - x, 1 - y],
      south: [x, 1 - y],
      up: [x, z],
      down: [x, 1 - z],
    }[dir];
  }
  function defaultUV(d, [x, y, z], [X, Y, Z]) {
    return {
      east: [16 - Z, 16 - Y, 16 - z, 16 - y],
      west: [z, 16 - Y, Z, 16 - y],
      north: [16 - X, 16 - Y, 16 - x, 16 - y],
      south: [x, 16 - Y, X, 16 - y],
      up: [x, z, X, Z],
      down: [x, 16 - Z, X, 16 - z],
    }[d];
  }
  const cond = (c, p) =>
    !c ||
    Object.entries(c).every(([k, v]) =>
      k === 'OR'
        ? v.some((x) => cond(x, p))
        : k === 'AND'
          ? v.every((x) => cond(x, p))
          : String(v).split('|').includes(p[k]),
    );
  const main = (v) => (Array.isArray(v) ? v[0] : v);
  function dispatch(state, p, seed = 0) {
    if (state.multipart) return state.multipart.filter((x) => cond(x.when, p)).map((x) => main(x.apply));
    const k = Object.keys(state.variants).find(
      (k) =>
        k === '' ||
        k.split(',').every((v) => {
          const [a, b] = v.split('=');
          return p[a] === b;
        }),
    );
    if (k === undefined) throw Error('Missing vanilla blockstate: ' + JSON.stringify(p));
    const v = state.variants[k];
    return [Array.isArray(v) ? v[Math.abs(seed) % v.length] : v];
  }
  function blockTransform(p, v, origin) {
    let q = p;
    for (const a of 'xyz') if (v[a]) q = rot(q, origin, a, -v[a]);
    return q;
  }
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  function dirAfter(k, v) {
    const q = blockTransform(direc[k], v, [0, 0, 0]);
    return Object.keys(direc).reduce((a, b) => (dot(q, direc[a]) >= dot(q, direc[b]) ? a : b));
  }
  async function unzip(bytes, kind, expected) {
    if (kind === 0) {
      if (bytes.length !== expected) throw Error('Asset length mismatch');
      return bytes;
    }
    if (kind !== 8 || expected > 4 * 1024 * 1024) throw Error('Unsupported asset format');
    const data = await new Response(
      new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')),
    ).arrayBuffer();
    if (data.byteLength !== expected) throw Error('Asset length mismatch');
    return new Uint8Array(data);
  }
  // Read the central directory at runtime. A release contains no game files,
  // extracted textures, models, offsets, or precomputed texture colors.
  function archiveIndex(directory, entries, offset) {
    const dv = new DataView(directory.buffer, directory.byteOffset, directory.byteLength);
    const str = new TextDecoder('utf-8', { fatal: true }),
      index = Object.create(null);
    let p = 0;
    for (let n = 0; n < entries; n++) {
      if (p + 46 > directory.length || dv.getUint32(p, true) !== 0x02014b50)
        throw Error('Invalid client directory.');
      const nameLen = dv.getUint16(p + 28, true),
        next = p + 46 + nameLen + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
      if (next > directory.length) throw Error('Incomplete client directory.');
      const name = str.decode(directory.subarray(p + 46, p + 46 + nameLen));
      if (
        /^assets\/minecraft\/(?:(?:blockstates|models)\/[-a-z0-9_./]+\.json|textures\/[-a-z0-9_./]+\.png)$/.test(
          name,
        )
      ) {
        const start = dv.getUint32(p + 42, true),
          compressed = dv.getUint32(p + 20, true),
          size = dv.getUint32(p + 24, true);
        if (start + 30 + compressed > offset || compressed > 4194304 || size > 4194304)
          throw Error('Invalid asset size.');
        index[name.slice(17)] = [start, compressed, size, dv.getUint16(p + 10, true)];
      }
      p = next;
    }
    if (p !== directory.length) throw Error('Invalid client directory size.');
    return index;
  }
  async function provider(file) {
    const requests = new Map(),
      assets = new Map();
    let net = 0,
      full = null;
    async function checked(bytes) {
      if (bytes.byteLength !== LEN) throw Error('Use the original Minecraft Java 1.21.11 client.jar');
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-1', bytes));
      if (
        [...hash].map((x) => x.toString(16).padStart(2, '0')).join('') !==
        'ba2df812c2d12e0219c489c4cd9a5e1f0760f5bd'
      )
        throw Error('Not the original Java 1.21.11 client');
      return new Uint8Array(bytes);
    }
    if (file) {
      if (file.size !== LEN) throw Error('Use the original Minecraft Java 1.21.11 client.jar');
      full = await checked(await file.arrayBuffer());
    }
    async function range(lo, hi) {
      if (!Number.isSafeInteger(lo) || !Number.isSafeInteger(hi) || lo < 0 || lo > hi || hi >= LEN)
        throw Error('Asset range exceeds the client archive.');
      if (full) return full.subarray(lo, hi + 1);
      const controller = new AbortController(),
        timer = setTimeout(() => controller.abort(), 18000);
      try {
        const r = await fetch(URL + '?blockview_range=' + lo + '-' + hi, {
          headers: { Range: 'bytes=' + lo + '-' + hi },
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          signal: controller.signal,
        });
        if (r.status === 200) {
          if (!full) {
            full = await checked(await r.arrayBuffer());
            net += LEN;
          } else await r.body?.cancel();
          return full.subarray(lo, hi + 1);
        }
        if (r.status !== 206) throw Error('Minecraft asset server returned ' + r.status + '.');
        const v = new Uint8Array(await r.arrayBuffer());
        net += v.length;
        if (v.length !== hi - lo + 1) throw Error('Unexpected asset byte range.');
        return v;
      } finally {
        clearTimeout(timer);
      }
    }
    // The pinned Java client has a standard ZIP end record with no comment.
    const tail = await range(LEN - 22, LEN - 1),
      footer = new DataView(tail.buffer, tail.byteOffset, 22);
    if (footer.getUint32(0, true) !== 0x06054b50) throw Error('Incorrect Java client archive.');
    const offset = footer.getUint32(16, true),
      bytes = footer.getUint32(12, true);
    if (offset + bytes !== LEN - 22 || bytes > 5 * 1024 * 1024)
      throw Error('Invalid client directory bounds.');
    const index = archiveIndex(await range(offset, LEN - 23), footer.getUint16(10, true), offset);
    async function part(start, size) {
      if (full) return full.subarray(start, start + size);
      const first = Math.floor(start / PAGE),
        last = Math.floor((start + size - 1) / PAGE);
      const pages = await Promise.all(
        Array.from({ length: last - first + 1 }, (_, j) => {
          const i = first + j;
          if (!requests.has(i)) requests.set(i, range(i * PAGE, Math.min(LEN, (i + 1) * PAGE) - 1));
          return requests.get(i);
        }),
      );
      const out = new Uint8Array(size);
      for (let j = 0; j < pages.length; j++) {
        const lo = (first + j) * PAGE;
        out.set(
          pages[j].subarray(Math.max(0, start - lo), Math.min(PAGE, start + size - lo)),
          Math.max(0, lo - start),
        );
      }
      return out;
    }
    function read(n) {
      if (!assets.has(n))
        assets.set(
          n,
          (async () => {
            const r = index[n];
            if (!r) throw Error('Vanilla asset not found: ' + n);
            const [off, s, u, kind] = r,
              head = await part(off, 30),
              dv = new DataView(head.buffer, head.byteOffset, 30);
            if (dv.getUint32(0, true) !== 0x04034b50 || dv.getUint16(8, true) !== kind)
              throw Error('Invalid asset header.');
            const start = off + 30 + dv.getUint16(26, true) + dv.getUint16(28, true);
            if (start + s > offset) throw Error('Invalid client entry.');
            return unzip(await part(start, s), kind, u);
          })(),
        );
      return assets.get(n);
    }
    return {
      read,
      json: async (n) => JSON.parse(new TextDecoder().decode(await read(n))),
      bytes: () => net,
      index,
    };
  }
  function resolveTexture(model, t) {
    for (let i = 0; t.startsWith('#') && i < 24; i++) t = model.textures[t.slice(1)] ?? '';
    if (!t || t.startsWith('#')) throw Error('Missing model texture');
    return canon(t);
  }
  // A neighbor hides a cube face only when every render variant is a
  // full, opaque cube. Model geometry determines this, not block-name heuristics.
  function closedModels(models, opaque) {
    const result = new Set();
    const wholeFace = (q) => {
      if (!opaque.has(q.tex)) return false;
      const normal = direc[q.worlddir],
        axis = normal.findIndex((n) => n !== 0);
      const plane = normal[axis] > 0 ? 1 : 0,
        corners = new Set();
      for (const point of q.local) {
        if (Math.abs(point[axis] - plane) > 1e-6) return false;
        const u = point[(axis + 1) % 3],
          v = point[(axis + 2) % 3];
        if (
          Math.min(Math.abs(u), Math.abs(1 - u)) > 1e-6 ||
          Math.min(Math.abs(v), Math.abs(1 - v)) > 1e-6
        )
          return false;
        corners.add(Math.round(u) + 2 * Math.round(v));
      }
      return corners.size === 4;
    };
    for (const [i, variants] of models) {
      if (
        variants.length &&
        variants.every((qs) => new Set(qs.filter(wholeFace).map((q) => q.worlddir)).size === 6)
      )
        result.add(i);
    }
    return result;
  }
  async function bake(cells, assets, { cubes, key, document }) {
    const m = new Map(),
      palette = [],
      ids = new Map();
    for (const b of cells.values()) {
      const k = b.name + JSON.stringify(b.p);
      if (!ids.has(k)) {
        ids.set(k, palette.length);
        palette.push(b);
      }
      m.set(b, ids.get(k));
    }
    return bakeScene(
      {
        palette,
        used: palette.map((_, i) => i),
        exact: true,
        obscured: (x, y, z) => {
          const n = cells.get(key(x, y, z));
          return n && cubes.has(n.name);
        },
        each(fn) {
          for (const b of cells.values()) fn(b.x, b.y, b.z, m.get(b), null);
        },
      },
      assets,
      { document },
    );
  }
  async function bakeScene(scene, assets, { document, templatesOnly = false, detail = 16 }) {
    if (!tiers.includes(detail)) throw Error('Texture detail must be 1, 2, 4, 8 or 16 pixels per tile.');
    const { palette, used } = scene,
      modelCache = new Map(),
      states = new Map(),
      g = G;
    function model(n) {
      n = canon(n);
      if (!modelCache.has(n))
        modelCache.set(
          n,
          (async () => {
            const m = await assets.json('models/' + n + '.json');
            const pa = m.parent ? await model(m.parent) : { textures: {} };
            return { ...pa, ...m, textures: { ...pa.textures, ...m.textures } };
          })(),
        );
      return modelCache.get(n);
    }
    await Promise.all(
      [...new Set(used.map((i) => palette[i].name))].map(async (n) =>
        states.set(n, await assets.json('blockstates/' + n + '.json')),
      ),
    );
    const textureKeys = new Map(),
      prepared = new Map(),
      unverifiedTints = new Set(),
      MAX_QUADS = 900000;
    const grassBlocks = new Set([
      'grass_block',
      'short_grass',
      'tall_grass',
      'fern',
      'large_fern',
      'potted_fern',
      'sugar_cane',
      'pink_petals',
      'wildflowers',
      'water_cauldron',
    ]);
    function tintFor(b, t) {
      if (['block/water_still', 'block/water_flow'].includes(t)) return 'water';
      if (t === 'block/lily_pad') return 'lily';
      if (b.name === 'spruce_leaves') return 'spruce';
      if (b.name === 'birch_leaves') return 'birch';
      if (b.name === 'mangrove_leaves') return 'mangrove';
      if (b.name.endsWith('_leaves') || b.name === 'vine') return 'foliage';
      if (b.name === 'redstone_wire') {
        const power = Number(b.p.power);
        if (Number.isInteger(power) && power >= 0 && power <= 15) return 'redstone' + power;
      }
      if (grassBlocks.has(b.name)) return b.name === 'water_cauldron' ? 'water' : 'grass';
      unverifiedTints.add(b.name);
      return ''; // Preserve actual source PNG; do not apply the wrong biome tint.
    }
    const getKey = (m, f, b) => {
      const t = resolveTexture(m, f.texture);
      const tint = f.tintindex === undefined && !t.startsWith('block/water_') ? '' : tintFor(b, t);
      const k = t + '|' + tint;
      if (!textureKeys.has(k)) textureKeys.set(k, textureKeys.size);
      return textureKeys.get(k);
    };
    // These vanilla block entities and fluids have particle-only JSON models.
    // Construct the saved-state geometry with Mojang's original entity textures.
    function special(b) {
      const n = b.name,
        p = b.p,
        facing = { north: 0, east: 90, south: 180, west: 270 }[p.facing] ?? 0;
      const all = Object.keys(direc),
        box = (from, to, texture, model = {}, cut = false, exclude = []) =>
          all
            .filter((d) => !exclude.includes(d))
            .map((d) => {
              const e = { from, to },
                f = {
                  texture: typeof texture === 'string' ? texture : texture[d],
                  uv: [0, 0, 16, 16],
                  ...(cut ? { cullface: d } : {}),
                };
              return { v: model, e, d, f, tex: getKey({ textures: {} }, f, b) };
            });
      const crop = (t, x, y, w, h) => t + '@' + [x, y, w, h].join(':');
      if (n === 'water' || n === 'bubble_column' || n === 'lava') {
        const level = Number(p.level || 0),
          height = level >= 8 || n === 'bubble_column' ? 16 : (16 * (8 - level)) / 9,
          texture = 'block/' + (n === 'lava' ? 'lava_still' : 'water_still');
        return box([0, 0, 0], [16, height, 16], texture, {}, true);
      }
      if (n.endsWith('_wall_sign') && !n.includes('_hanging_')) {
        const t = 'entity/signs/' + n.slice(0, -10);
        return box(
          [0, 4.5, 14],
          [16, 12.5, 16],
          {
            north: crop(t, 2, 2, 24, 12),
            south: crop(t, 28, 2, 24, 12),
            east: crop(t, 26, 2, 2, 12),
            west: crop(t, 0, 2, 2, 12),
            up: crop(t, 2, 0, 24, 2),
            down: crop(t, 26, 0, 24, 2),
          },
          { y: facing },
        );
      }
      if (n.endsWith('_sign') && !n.includes('_hanging_') && !n.includes('_wall_')) {
        const t = 'entity/signs/' + n.slice(0, -5),
          y = -22.5 * (Number(p.rotation) || 0),
          v = { y };
        const board = {
          north: crop(t, 2, 2, 24, 12),
          south: crop(t, 28, 2, 24, 12),
          east: crop(t, 26, 2, 2, 12),
          west: crop(t, 0, 2, 2, 12),
          up: crop(t, 2, 0, 24, 2),
          down: crop(t, 26, 0, 24, 2),
        };
        const post = {
          north: crop(t, 2, 16, 2, 14),
          south: crop(t, 6, 16, 2, 14),
          east: crop(t, 4, 16, 2, 14),
          west: crop(t, 0, 16, 2, 14),
          up: crop(t, 2, 14, 2, 2),
          down: crop(t, 4, 14, 2, 2),
        };
        return [
          ...box([0, 9.25, 7.333], [16, 17.25, 8.667], board, v),
          ...box([7.333, 0, 7.333], [8.667, 9.25, 8.667], post, v),
        ];
      }
      if (n === 'chest') {
        const t =
          'entity/chest/normal' + (p.type === 'left' ? '_left' : p.type === 'right' ? '_right' : '');
        const from = p.type === 'left' ? 0 : 1,
          to = p.type === 'right' ? 16 : 15,
          v = { y: facing };
        const sides = (y, h) => ({
          north: crop(t, 14, y, 14, h),
          south: crop(t, 42, y, 14, h),
          west: crop(t, 0, y, 14, h),
          east: crop(t, 28, y, 14, h),
          up: crop(t, 14, y - h, 14, 14),
          down: crop(t, 28, y - h, 14, 14),
        });
        return [
          ...box([from, 0, 1], [to, 10, 15], sides(33, 10), v),
          ...box([from, 10, 1], [to, 14, 15], sides(14, 4), v, false, ['down']),
          ...box([7, 7, 0], [9, 11, 2], crop(t, 0, 0, 4, 5), v),
        ];
      }
      if (n.endsWith('_bed')) {
        const t = 'entity/bed/' + n.slice(0, -4),
          head = p.part === 'head',
          v = { y: facing };
        const material = {
          north: crop(t, 28, head ? 6 : 28, 16, 6),
          south: crop(t, 28, head ? 6 : 28, 16, 6),
          west: crop(t, 0, head ? 6 : 28, 6, 16),
          east: crop(t, 22, head ? 6 : 28, 6, 16),
          up: crop(t, 6, head ? 6 : 28, 16, 16),
          down: crop(t, 6, head ? 6 : 28, 16, 16),
        };
        const z = head ? 0 : 13;
        return [
          ...box([0, 3, 0], [16, 9, 16], material, v),
          ...box([0, 0, z], [3, 3, z + 3], crop(t, 0, 50, 3, 3), v),
          ...box([13, 0, z], [16, 3, z + 3], crop(t, 0, 50, 3, 3), v),
        ];
      }
      return null;
    }
    await Promise.all(
      used.map(async (i) => {
        const b = palette[i],
          state = states.get(b.name);
        try {
          if (b.frame) {
            const { facing, item, rotation } = b.frame,
              v = { y: { north: 0, east: 90, south: 180, west: 270 }[facing] };
            const m = await model('block/' + b.name);
            const qs = m.elements.flatMap((e) =>
              Object.entries(e.faces).map(([d, f]) => ({ v, e, d, f, tex: getKey(m, f, b) })),
            );
            // Use the item icon, falling back to the side texture for a block.
            // This is a reference, not a simulation of the full entity renderer.
            const tex = ['item/', 'block/']
              .map((s) => s + item)
              .find((t) => item && assets.index['textures/' + t + '.png']);
            if (tex) {
              const e = {
                from: [4, 4, 14.95],
                to: [12, 12, 14.95],
                shade: false,
                rotation: { origin: [8, 8, 14.95], axis: 'z', angle: rotation * 45, rescale: false },
              };
              const f = { texture: tex, uv: [0, 0, 16, 16] };
              qs.push({ v, e, d: 'north', f, tex: getKey({ textures: {} }, f, b) });
            }
            prepared.set(i, [qs]);
            return;
          }
          const custom = special(b);
          if (custom) {
            prepared.set(i, [custom]);
            return;
          }
          const count = state.variants
            ? Math.max(...Object.values(state.variants).map((v) => (Array.isArray(v) ? v.length : 1)))
            : 1;
          if (count > 64) throw Error('too many model variants');
          const options = await Promise.all(
            Array.from({ length: count }, (_, j) =>
              Promise.all(
                dispatch(state, b.p, j).map(async (v) => {
                  const m = await model(v.model);
                  if (!m.elements) throw Error('no renderable geometry');
                  return m.elements.flatMap((e) =>
                    Object.entries(e.faces).map(([d, f]) => ({ v, e, d, f, tex: getKey(m, f, b) })),
                  );
                }),
              ).then((xs) => xs.flat()),
            ),
          );
          if (!options.length || !options[0].length) throw Error('no matching model faces');
          prepared.set(i, options);
        } catch (e) {
          throw Error('Cannot render vanilla block ' + b.name + ': ' + e.message);
        }
      }),
    );
    const TS = detail,
      STRIDE = TS + 2,
      SIZE = 2 ** Math.ceil(Math.log2(Math.ceil(Math.sqrt(textureKeys.size)) * STRIDE)),
      COLUMNS = Math.floor(SIZE / STRIDE);
    if (!Number.isFinite(SIZE) || SIZE < 1 || SIZE > 4096)
      throw Error(
        'This scene needs too many vanilla texture tiles; use a lower texture tier or a smaller cut.',
      );
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    const cx = canvas.getContext('2d', { willReadFrequently: true });
    cx.imageSmoothingEnabled = false;
    function tile(i) {
      return [(i % COLUMNS) * STRIDE + 1, Math.floor(i / COLUMNS) * STRIDE + 1];
    }
    const bm = async (bytes) => await g.createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const mapTint = async (key) => {
      if (![...textureKeys.keys()].some((x) => x.endsWith('|' + key))) return null;
      const bitmap = await bm(await assets.read('textures/colormap/' + key + '.png'));
      const sample = document.createElement('canvas');
      sample.width = sample.height = 256;
      const ctx = sample.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      return ctx.getImageData(51, 173, 1, 1).data; // plains: temperature .8, rain .4
    };
    const [grassTint, foliageTint] = await Promise.all([mapTint('grass'), mapTint('foliage')]);
    const tints = {
      grass: grassTint,
      foliage: foliageTint,
      spruce: [97, 153, 97],
      birch: [128, 167, 85],
      mangrove: [141, 177, 39],
      water: [63, 118, 228],
      lily: [32, 128, 48],
    };
    for (let i = 0; i < 16; i++) {
      const f = i / 15;
      tints['redstone' + i] = [
        Math.round((i ? f * 0.6 + 0.4 : 0.3) * 255),
        Math.round(Math.max(0, f * f * 0.7 - 0.5) * 255),
        Math.round(Math.max(0, f * f * 0.6 - 0.7) * 255),
      ];
    }
    const decoded = new Map();
    async function png(n) {
      if (!decoded.has(n))
        decoded.set(
          n,
          (async () => {
            const [base, cropSpec] = n.split('@'),
              b = await bm(await assets.read('textures/' + base + '.png'));
            const c = document.createElement('canvas');
            c.width = c.height = 16;
            const d = c.getContext('2d', { willReadFrequently: true });
            d.imageSmoothingEnabled = false;
            const area = cropSpec
              ? cropSpec.split(':').map(Number)
              : [0, 0, b.width, Math.min(b.height, b.width)];
            d.drawImage(b, ...area, 0, 0, 16, 16);
            b.close();
            return d.getImageData(0, 0, 16, 16);
          })(),
        );
      return decoded.get(n);
    }
    const opaque = new Set();
    await Promise.all(
      [...textureKeys].map(async ([k, i]) => {
        const [n, t] = k.split('|'),
          [a, b] = tile(i),
          src = await png(n);
        let solid = true;
        for (let j = 3; j < src.data.length; j += 4)
          if (src.data[j] !== 255) {
            solid = false;
            break;
          }
        if (solid) opaque.add(i);
        const mip = textureMip(src.data, TS, tints[t]);
        const out = cx.createImageData(STRIDE, STRIDE);
        for (let y = 0; y < STRIDE; y++)
          for (let x = 0; x < STRIDE; x++) {
            const at =
                (Math.min(TS - 1, Math.max(0, y - 1)) * TS + Math.min(TS - 1, Math.max(0, x - 1))) * 4,
              j = (y * STRIDE + x) * 4;
            for (let c = 0; c < 4; c++) out.data[j + c] = mip[at + c];
          }
        cx.putImageData(out, a - 1, b - 1);
      }),
    );
    const corners = [0, 1, 2, 0, 2, 3],
      xyz0 = [8, 8, 8];
    function compile(q) {
      const { v, e, d, f, tex } = q,
        worlddir = dirAfter(d, v);
      const [l, t, r, bot] = f.uv ?? defaultUV(d, e.from, e.to),
        [ax, ay] = tile(tex);
      const local = F[d].map((c) => {
        const point = c.map((k, j) => (k ? e.to[j] : e.from[j]));
        let p = point;
        let uv = v.uvlock ? factors(worlddir, blockTransform(c, v, [0.5, 0.5, 0.5])) : factors(d, c);
        if (f.rotation) for (let k = 0; k < f.rotation / 90; k++) uv = [uv[1], 1 - uv[0]];
        if (e.rotation) {
          let { origin, axis, angle, rescale } = e.rotation;
          p = rot(p, origin, axis, angle, rescale);
        }
        p = blockTransform(p, v, xyz0);
        return [
          p[0] / 16,
          p[1] / 16,
          p[2] / 16,
          (ax + (TS * (l + (r - l) * uv[0])) / 16) / SIZE,
          (ay + (TS * (t + (bot - t) * uv[1])) / 16) / SIZE,
          e.shade === false ? 1 : shade[worlddir],
        ];
      });
      return {
        local,
        neigh: f.cullface ? direc[dirAfter(f.cullface, v)] : null,
        worlddir,
        tex,
        span: TS / SIZE,
      };
    }
    const models = new Map([...prepared].map(([k, ps]) => [k, ps.map((qs) => qs.map(compile))]));
    if (scene.setOccluders) scene.setOccluders(closedModels(models, opaque));
    if (templatesOnly)
      return {
        canvas,
        models,
        stats: {
          states: states.size,
          models: modelCache.size,
          textures: textureKeys.size,
          detail,
          atlasSize: SIZE,
          unverifiedTints: [...unverifiedTints],
          sourceBytes: assets.bytes(),
        },
      };
    function option(x, y, z, k) {
      const a = models.get(k);
      return a[Math.abs((x * 31 + z * 17 + y * 11) | 0) % a.length];
    }
    const directions = ['east', 'west', 'south', 'north'];
    const visible = (x, y, z, n) => !n || !scene.obscured(x + n[0], y + n[1], z + n[2]);
    let quads = 0;
    scene.each((x, y, z, k, t) => {
      if (t) {
        quads += 1 + t.lower.reduce((n, l) => n + Number(l < y), 0);
        return;
      }
      for (const q of option(x, y, z, k)) if (visible(x, y, z, q.neigh)) quads++;
    });
    if (quads > MAX_QUADS)
      throw Error(
        'This detailed scene is too large for the phone viewer (' +
          quads +
          ' faces). Open its schematic in Minecraft instead.',
      );
    if (!quads) throw Error('The build has no renderable blocks.');
    const verts = new Float32Array(quads * 24);
    let pos = 0;
    const atlasUV = (tex, a, b) => {
      const [u, v] = tile(tex);
      return [(u + a * TS) / SIZE, (v + b * TS) / SIZE];
    };
    function relief(qs, x, y, z, t) {
      // Flatten a measured terrain column for overview only, using a face from its genuine vanilla model.
      const top =
        qs.filter((q) => q.worlddir === 'up').sort((a, b) => b.local[0][1] - a.local[0][1])[0] ?? qs[0];
      const plate = (d, low, tex) => {
        const corners0 = F[d].map((p) => {
          const [u, v] = factors(d, p),
            [u0, v0] = atlasUV(tex, u, v);
          return [p[0] * t.w, (p[1] ? y : low) - y, p[2] * t.d, u0, v0, shade[d]];
        });
        write(corners0, x, y, z);
      };
      plate('up', y, top.tex);
      directions.forEach((d, i) => {
        if (t.lower[i] >= y) return;
        const side = qs.find((q) => q.worlddir === d) ?? top;
        plate(d, t.lower[i], side.tex);
      });
    }
    function write(local, x, y, z) {
      for (const p of local) {
        verts[pos++] = x + p[0];
        verts[pos++] = y + p[1];
        verts[pos++] = z + p[2];
        verts[pos++] = p[3];
        verts[pos++] = p[4];
        verts[pos++] = p[5];
      }
    }
    scene.each((x, y, z, k, t) => {
      const qs = option(x, y, z, k);
      if (t) {
        relief(qs, x, y, z, t);
        return;
      }
      for (const q of qs) if (visible(x, y, z, q.neigh)) write(q.local, x, y, z);
    });
    return {
      canvas,
      verts,
      models,
      stats: {
        states: states.size,
        models: modelCache.size,
        textures: textureKeys.size,
        detail,
        atlasSize: SIZE,
        unverifiedTints: [...unverifiedTints],
        quads,
        sourceBytes: assets.bytes(),
      },
    };
  }
  const api = {
    closedModels,
    archiveIndex,
    provider,
    bake,
    bakeScene,
    dispatch,
    rot,
    dirAfter,
    blockTransform,
    textureMip,
    URL,
    LEN,
  };
  if (typeof module === 'object') module.exports = api;
  else G.BlockviewVanilla = api;
})(typeof globalThis === 'object' ? globalThis : this);
