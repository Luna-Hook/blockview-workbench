'use strict';
((G) => {
  const MAX_BYTES = 125_000_000,
    MAX_CELLS = 65_000_000,
    MAX_BLOCKS = 550_000,
    AIR = new Set([
      'minecraft:air',
      'minecraft:cave_air',
      'minecraft:void_air',
      'minecraft:structure_void',
      'air',
    ]);
  const rgba = (hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const look = [
    [/snow|quartz|calcite|bone|white_/, 'dce8e5'],
    [/amethyst|purple_|chorus/, '8261a1'],
    [/water|ice|blue_/, '86adbd'],
    [/red_nether|crimson|red_|brick[^_]/, '985956'],
    [/blackstone|black_|obsidian|deepslate/, '50535c'],
    [/prismarine|cyan/, '6aa6a2'],
    [/grass|moss|leaves|fern/, '648463'],
    [/spruce|dark_oak/, '8b6847'],
    [/sand|bamboo|birch/, 'c6ae80'],
    [/lantern|froglight|gold|copper/, 'c89757'],
    [/oak|wood|planks|log/, '9f7e61'],
    [/glass/, '86a4ad'],
    [/tuff|andesite|stone|diorite/, '9ba1a2'],
    [/dirt|soil/, '88624d'],
  ];
  function color(name) {
    const v = look.find(([r]) => r.test(name));
    if (v) return rgba(v[1]);
    let h = 0;
    for (const x of name) h = (h * 33 + x.charCodeAt(0)) | 0;
    return [99 + ((h >>> 3) & 47), 98 + ((h >>> 7) & 47), 102 + ((h >>> 12) & 47)];
  }
  function NBT(buffer) {
    const d = new DataView(buffer),
      raw = new Uint8Array(buffer),
      decoder = new TextDecoder();
    let i = 0;
    const get = (fn, w) => {
      if (i + w > d.byteLength) throw Error('Truncated binary file.');
      const a = d[fn](i, false);
      i += w;
      return a;
    };
    const bytes = (n) => {
      if (n < 0 || i + n > raw.length) throw Error('Invalid binary length.');
      const a = raw.subarray(i, i + n);
      i += n;
      return a;
    };
    const str = () => decoder.decode(bytes(get('getUint16', 2)));
    const read = (type, k = 0) => {
      if (k > 36) throw Error('Too much tag nesting.');
      switch (type) {
        case 1:
          return get('getInt8', 1);
        case 2:
          return get('getInt16', 2);
        case 3:
          return get('getInt32', 4);
        case 4:
          return get('getBigInt64', 8);
        case 5:
          return get('getFloat32', 4);
        case 6:
          return get('getFloat64', 8);
        case 7:
          return bytes(get('getInt32', 4));
        case 8:
          return str();
        case 9: {
          const t = get('getUint8', 1),
            l = get('getInt32', 4);
          if (l < 0 || l > 2e6) throw Error('Invalid list length.');
          return Array.from({ length: l }, () => read(t, k + 1));
        }
        case 10: {
          const out = Object.create(null);
          for (let q = 0; ; q++) {
            const t = get('getUint8', 1);
            if (!t) return out;
            if (q > 50000) throw Error('Too many tags.');
            out[str()] = read(t, k + 1);
          }
        }
        case 11: {
          let n = get('getInt32', 4);
          const a = bytes(n * 4),
            z = new DataView(a.buffer, a.byteOffset, a.length);
          return Array.from({ length: n }, (_, q) => z.getInt32(q * 4, false));
        }
        case 12: {
          let n = get('getInt32', 4);
          return bytes(n * 8);
        }
        default:
          throw Error('Unsupported binary tag: ' + type);
      }
    };
    if (get('getUint8', 1) !== 10) throw Error('Not a Java NBT schematic.');
    str();
    return read(10);
  }
  async function unpack(file, force) {
    const h = new Uint8Array(await file.slice(0, 2).arrayBuffer());
    if (!force && (h[0] !== 31 || h[1] !== 139)) return file.arrayBuffer();
    if (!G.DecompressionStream) throw Error('Compressed imports need a current browser.');
    let stream = file.stream().pipeThrough(new DecompressionStream('gzip')),
      reader = stream.getReader(),
      chunks = [],
      size = 0;
    for (;;) {
      let { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BYTES) {
        await reader.cancel();
        throw Error('Build exceeds the current browser import budget.');
      }
      chunks.push(value);
    }
    let buf = new Uint8Array(size),
      at = 0;
    for (const c of chunks) {
      buf.set(c, at);
      at += c.length;
    }
    return buf.buffer;
  }
  function build(name, dim, palette, grid, origin = [0, 0, 0]) {
    return { name, dim, palette, grid, origin, cells: dim.reduce((a, b) => a * b, 1) };
  }
  const checkDim = (dim) => {
    if (
      dim.some((n) => !Number.isInteger(n) || n < 1 || n > 2048) ||
      dim.reduce((a, b) => a * b, 1) > MAX_CELLS
    )
      throw Error('This selection exceeds the 65 million-cell browser import budget.');
  };
  function fromNBT(n, file) {
    if (n.Regions) {
      let rs = Object.values(n.Regions),
        lo = [Infinity, Infinity, Infinity],
        hi = [-Infinity, -Infinity, -Infinity],
        axes = ['x', 'y', 'z'];
      if (!rs.length) throw Error('No Litematica regions.');
      let regions = rs.map((r) => {
        const pos = axes.map((k) => r.Position[k]),
          len = axes.map((k) => Math.abs(r.Size[k])),
          sta = axes.map((k, i) => pos[i] + (r.Size[k] < 0 ? 1 + r.Size[k] : 0));
        checkDim(len);
        sta.forEach((v, i) => {
          lo[i] = Math.min(lo[i], v);
          hi[i] = Math.max(hi[i], v + len[i]);
        });
        return { r, len, sta };
      });
      let dims = hi.map((v, i) => v - lo[i]);
      checkDim(dims);
      const p = ['minecraft:air'],
        ids = new Map([[p[0], 0]]),
        A = new Uint16Array(dims[0] * dims[1] * dims[2]);
      let occupied = 0;
      for (const { r, len, sta } of regions) {
        const pal = r.BlockStatePalette,
          src = r.BlockStates;
        if (!pal?.length || !src || pal.length > 10000) throw Error('Invalid Litematica palette.');
        const bits = Math.max(2, Math.ceil(Math.log2(pal.length))),
          mask = (1 << bits) - 1;
        const lut = pal.map((q) => {
          if (AIR.has(q.Name)) return 0;
          let props = Object.entries(q.Properties ?? {}),
            k = q.Name + (props.length ? '[' + props.map((k) => k.join('=')).join(',') + ']' : '');
          if (!ids.has(k)) {
            if (p.length >= 65536) throw Error('Invalid Litematica palette size.');
            ids.set(k, p.length);
            p.push(k);
          }
          return ids.get(k);
        });
        const v = new DataView(src.buffer, src.byteOffset, src.byteLength),
          words = new Uint32Array(Math.floor(src.length / 4));
        for (let i = 0; i < words.length; i += 2) {
          words[i] = v.getUint32(i * 4 + 4);
          words[i + 1] = v.getUint32(i * 4);
        }
        const [w, h, d] = len,
          [dx, dy, dz] = sta.map((q, i) => q - lo[i]);
        let i = 0;
        for (let y = 0; y < h; y++)
          for (let z = 0; z < d; z++)
            for (let x = 0; x < w; x++, i++) {
              const j = i * bits,
                q = j % 32,
                k = (j - q) / 32;
              if (k >= words.length || (q + bits > 32 && k + 1 >= words.length))
                throw Error('Litematica block array is incomplete.');
              const id = lut[((words[k] >>> q) | (q + bits > 32 ? words[k + 1] << (32 - q) : 0)) & mask];
              if (id === undefined) throw Error('Invalid Litematica state index.');
              if (id) {
                const at = ((y + dy) * dims[2] + z + dz) * dims[0] + x + dx;
                if (!A[at] && ++occupied > MAX_BLOCKS)
                  throw Error('Build exceeds the 550,000-block viewer budget.');
                A[at] = id;
              }
            }
      }
      return build(n.Metadata?.Name?.trim() || file, dims, p, A, lo);
    }
    const root = n.Schematic ?? n,
      dim = [root.Width, root.Height, root.Length];
    checkDim(dim);
    const b = root.Blocks ?? root,
      p = b.Palette,
      bytes = b.Data ?? b.BlockData;
    if (!p || !bytes) throw Error('Expected a Sponge v2/v3 .schem file.');
    let palette = ['minecraft:air'],
      lookup = [];
    for (const [name, id] of Object.entries(p)) {
      if (!Number.isInteger(id) || id < 0 || id >= 65535) throw Error('Invalid block palette.');
      if (AIR.has(name)) lookup[id] = 0;
      else {
        lookup[id] = palette.length;
        palette.push(name);
      }
    }
    const grid = new Uint16Array(dim.reduce((a, b) => a * b, 1));
    let j = 0,
      i = 0,
      occupied = 0;
    while (i < bytes.length) {
      let id = 0,
        o = 0,
        v;
      do {
        if (i >= bytes.length || o > 28) throw Error('Invalid Sponge block data.');
        v = bytes[i++];
        id |= (v & 127) << o;
        o += 7;
      } while (v & 128);
      if (j >= grid.length || lookup[id] === undefined)
        throw Error('Unexpected Sponge palette entry or block count.');
      grid[j++] = lookup[id];
      if (lookup[id] && ++occupied > MAX_BLOCKS)
        throw Error('Build exceeds the 550,000-block viewer budget.');
    }
    if (j !== grid.length) throw Error('Sponge block array is incomplete.');
    const model = build(
      root.Metadata?.Name || file,
      dim,
      palette,
      grid,
      Array.isArray(root.Offset) && root.Offset.length === 3 ? root.Offset : [0, 0, 0],
    );
    // Sponge v3 wall frames occupy air. Keep them separate from block counts,
    // the palette, comparisons and section drawings.
    const frames = [],
      frameCells = new Set();
    for (const ent of Array.isArray(root.Entities) ? root.Entities.slice(0, 4096) : []) {
      const kind = ent?.Id,
        d = ent?.Data,
        pos = ent?.Pos;
      if (!['minecraft:item_frame', 'minecraft:glow_item_frame'].includes(kind) || !d || d.Invisible)
        continue;
      if (
        !Array.isArray(pos) ||
        pos.length !== 3 ||
        !pos.every((n, i) => Number.isFinite(n) && n >= 0 && n < dim[i])
      )
        continue;
      const [x, y, z] = pos.map(Math.floor),
        index = (y * dim[2] + z) * dim[0] + x;
      if (grid[index] || frameCells.has(index) || ![2, 3, 4, 5].includes(d.Facing)) continue;
      const name = kind.slice(10),
        facing = ['', '', 'north', 'south', 'west', 'east'][d.Facing];
      const item =
        typeof d.Item?.id === 'string' && /^minecraft:[a-z0-9_]{1,80}$/.test(d.Item.id)
          ? d.Item.id.slice(10)
          : '';
      frames.push({ name, x, y, z, index, facing, item, rotation: (d.ItemRotation || 0) & 7 });
      frameCells.add(index);
      if (frames.length >= 256) break;
    }
    if (frames.length) model.frames = frames;
    return model;
  }
  function fromBlockview(data, name) {
    const raw = new Uint8Array(data),
      d = new DataView(data);
    if (raw.length < 6) throw Error('Invalid Blockview metadata.');
    const l = d.getUint32(0, true);
    if (l < 2 || l > 262144 || l + 4 > raw.length) throw Error('Invalid Blockview metadata.');
    const m = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + l)));
    if (m.kind !== 'castle')
      throw Error(
        'This Blockview file has surface data only. Open a full .schem or .litematic for interior slicing.',
      );
    const [y, z, x] = m.shape,
      dim = [x, y, z];
    checkDim(dim);
    if (!Array.isArray(m.palette) || !m.palette.length || m.palette.length > 65536)
      throw Error('Invalid Blockview palette.');
    if (!Array.isArray(m.origin) || m.origin.length !== 3 || !m.origin.every(Number.isSafeInteger))
      throw Error('Invalid Blockview origin.');
    const bp = m.palette.map((x) => {
      if (typeof x?.Name !== 'string' || !x.Name) throw Error('Invalid Blockview palette entry.');
      const props = Object.entries(x.Properties ?? {});
      return x.Name + (props.length ? '[' + props.map((t) => t.join('=')).join(',') + ']' : '');
    });
    // Normalize air to slot zero, matching the other local importers.
    const p = ['minecraft:air'],
      lut = bp.map((state, i) => {
        if (AIR.has(m.palette[i].Name)) return 0;
        p.push(state);
        return p.length - 1;
      });
    const a = new Uint16Array(x * y * z);
    if (a.length * 2 + l + 4 !== raw.length) throw Error('Blockview block count mismatch.');
    for (let i = 0, c = 0; i < a.length; i++) {
      const id = lut[d.getUint16(l + 4 + i * 2, true)];
      if (id === undefined || id > 65535) throw Error('Invalid Blockview state index.');
      a[i] = id;
      if (id && ++c > MAX_BLOCKS) throw Error('Build exceeds the 550,000-block viewer budget.');
    }
    return build(typeof m.name === 'string' ? m.name : name, dim, p, a, m.origin);
  }
  async function load(file) {
    if (!file || file.size > 30_000_000) throw Error('Select a Java schematic under 30 MB.');
    const name = file.name.replace(/\.[^.]+$/, '');
    if (/\.blockview$/i.test(file.name)) return fromBlockview(await unpack(file, false), name);
    return fromNBT(NBT(await unpack(file, false)), name);
  }
  async function loadLinked(payload) {
    if (!payload || payload.size < 4 || payload.size > 4 * 1024 * 1024)
      throw Error('Invalid linked schematic size.');
    const data = await unpack(payload, false),
      bytes = new Uint8Array(data);
    if (bytes.length >= 6 && bytes[4] === 123) {
      const length = new DataView(data).getUint32(0, true);
      if (length >= 2 && length <= 262144 && length + 4 <= bytes.length)
        return { model: fromBlockview(data, 'Linked build'), extension: 'blockview' };
    }
    if (bytes[0] === 10) {
      const entry = NBT(data);
      if (entry.Regions)
        throw Error('This link must contain a Sponge schematic or a full Blockview model.');
      return { model: fromNBT(entry, 'Linked schematic'), extension: 'schem' };
    }
    throw Error('This link must contain a Sponge schematic or a full Blockview model.');
  }
  function sample() {
    let d = [38, 22, 32],
      p = [
        'minecraft:air',
        'minecraft:snow_block',
        'minecraft:stone_bricks',
        'minecraft:spruce_planks',
        'minecraft:dark_oak_log[axis=y]',
        'minecraft:deepslate_tiles',
        'minecraft:light_blue_stained_glass',
        'minecraft:lantern[hanging=true,waterlogged=false]',
        'minecraft:purple_wool',
        'minecraft:spruce_leaves[distance=1,persistent=true,waterlogged=false]',
        'minecraft:packed_ice',
        'minecraft:cobbled_deepslate',
        'minecraft:deepslate_tile_stairs[facing=east,half=bottom,shape=straight,waterlogged=false]',
        'minecraft:deepslate_tile_stairs[facing=west,half=bottom,shape=straight,waterlogged=false]',
        'minecraft:spruce_log[axis=y]',
        'minecraft:oak_wall_sign[facing=south,waterlogged=false]',
        'minecraft:spruce_stairs[facing=south,half=bottom,shape=straight,waterlogged=false]',
        'minecraft:deepslate_tile_slab[type=top,waterlogged=false]',
      ];
    let a = new Uint16Array(d.reduce((a, b) => a * b, 1));
    const put = (x, y, z, k) => (a[(y * d[2] + z) * d[0] + x] = k);
    const box = (x, y, z, X, Y, Z, k) => {
      for (let j = y; j <= Y; j++)
        for (let l = z; l <= Z; l++) for (let i = x; i <= X; i++) put(i, j, l, k);
    };
    box(1, 1, 1, 36, 2, 30, 11);
    box(1, 3, 1, 36, 3, 30, 1);
    box(7, 3, 7, 30, 5, 24, 2);
    box(9, 3, 9, 28, 3, 22, 11);
    box(9, 4, 9, 28, 4, 22, 0);
    box(8, 5, 8, 29, 5, 23, 3);
    box(8, 6, 8, 29, 12, 23, 2);
    box(9, 6, 9, 28, 12, 22, 0);
    for (const x of [8, 29]) for (const z of [8, 23]) box(x, 6, z, x, 13, z, 4);
    box(10, 8, 23, 13, 10, 23, 6);
    box(24, 8, 23, 27, 10, 23, 6);
    box(17, 6, 23, 20, 9, 23, 0);
    box(8, 8, 12, 8, 10, 15, 6);
    box(29, 8, 12, 29, 10, 15, 6);
    box(8, 10, 13, 29, 10, 13, 4);
    box(9, 10, 16, 28, 10, 22, 3);
    box(17, 10, 19, 20, 10, 22, 0);
    for (let i = 0; i < 5; i++) {
      if (i > 0) box(17, 6, 16 + i, 18, 5 + i, 16 + i, 3);
      box(17, 6 + i, 16 + i, 18, 6 + i, 16 + i, 16);
    }
    for (let i = 0; i <= 7; i++) {
      box(7 + i, 13 + i, 7, 7 + i, 13 + i, 24, 12);
      box(30 - i, 13 + i, 7, 30 - i, 13 + i, 24, 13);
      if (i < 7) {
        box(8 + i, 13 + i, 8, 29 - i, 13 + i, 8, 3);
        box(8 + i, 13 + i, 23, 29 - i, 13 + i, 23, 3);
      }
    }
    box(15, 20, 7, 22, 20, 24, 17);
    box(24, 13, 12, 26, 19, 14, 2);
    box(24, 20, 12, 26, 20, 14, 11);
    box(17, 3, 25, 20, 3, 30, 2);
    box(7, 3, 25, 12, 3, 28, 10);
    for (const x of [5, 33])
      for (const z of [5, 19, 26]) {
        box(x, 4, z, x, 7, z, 14);
        box(x - 1, 6, z - 1, x + 1, 6, z + 1, 9);
        put(x, 6, z, 14);
        put(x, 7, z, 14);
        put(x, 8, z, 9);
      }
    for (const x of [15, 22]) {
      put(x, 8, 24, 7);
      put(x, 9, 24, 4);
    }
    put(16, 7, 24, 15);
    box(10, 6, 17, 15, 6, 21, 8);
    box(24, 6, 9, 28, 6, 13, 8);
    box(10, 6, 9, 13, 7, 10, 4);
    return build('Frostgate lodge', d, p, a);
  }
  function pattern(shape, r, ry, h, fill, thick) {
    const vol = ['Cylinder', 'Sphere', 'Dome'].includes(shape),
      R = shape === 'Rectangle' || shape === 'Ellipse' ? ry : r;
    const len = shape === 'Sphere' ? 2 * r + 1 : shape === 'Dome' ? r + 1 : shape === 'Cylinder' ? h : 1,
      num = [];
    let total = 0;
    const t = Math.max(1, thick);
    for (let y = 0; y < len; y++) {
      const cells = [];
      let dy = shape === 'Sphere' ? y - r : shape === 'Dome' ? y : 0;
      const inside = (x, z, d, shrink = 0) => {
        const A = r + 0.45 - shrink,
          B = R + 0.45 - shrink;
        if (A <= 0 || B <= 0) return false;
        if (shape === 'Rectangle') return Math.abs(x) <= A && Math.abs(z) <= B;
        return (x * x) / (A * A) + (z * z) / (B * B) + (d * d) / (A * A) <= 1;
      };
      for (let z = -R; z <= R; z++)
        for (let x = -r; x <= r; x++) {
          if (!inside(x, z, dy)) continue;
          const boundary =
            shape === 'Rectangle'
              ? Math.max(Math.abs(x) - r, Math.abs(z) - R) > -t
              : !inside(x, z, dy, t);
          if (fill || boundary) {
            cells.push([x, z]);
            total++;
          }
        }
      num.push(cells);
    }
    return { r, R, len, vol, num, total, shape };
  }
  function shapeModel(o) {
    let d = [2 * o.r + 1, o.len, 2 * o.R + 1];
    let a = new Uint16Array(d.reduce((a, b) => a * b, 1));
    for (let y = 0; y < o.len; y++)
      for (const [x, z] of o.num[y]) a[(y * d[2] + z + o.R) * d[0] + x + o.r] = 1;
    return build(o.shape + ' pattern', d, ['minecraft:air', 'minecraft:polished_andesite'], a, [
      -o.r,
      0,
      -o.R,
    ]);
  }
  G.BlockCore = {
    color,
    load,
    loadLinked,
    fromNBT,
    NBT,
    build,
    sample,
    pattern,
    shapeModel,
    MAX_BLOCKS,
  };
})(typeof window === 'undefined' ? globalThis : window);
