'use strict';
(function (G) {
  const DIR = 'east west up down south north'.split(' ');
  const BITS = { '1,0,0': 1, '-1,0,0': 2, '0,1,0': 4, '0,-1,0': 8, '0,0,1': 16, '0,0,-1': 32 };
  async function bytes(response, cap) {
    if (!response.ok || !response.body) throw Error('An exact terrain section could not be downloaded.');
    return collect(response.body, cap);
  }
  async function collect(stream, cap) {
    const reader = stream.getReader(),
      parts = [];
    let n = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        n += value.length;
        if (n > cap) {
          await reader.cancel();
          throw Error('Terrain data exceeds the safety limit.');
        }
        parts.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const out = new Uint8Array(n);
    let j = 0;
    for (const p of parts) {
      out.set(p, j);
      j += p.length;
    }
    return out;
  }
  function validate(m) {
    const goodInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
    if (
      !m ||
      !Array.isArray(m.shapeXYZ) ||
      m.shapeXYZ.length !== 3 ||
      !m.shapeXYZ.every((n) => goodInt(n, 1, 2048)) ||
      typeof m.name !== 'string' ||
      m.name.length > 100 ||
      !Array.isArray(m.palette) ||
      !m.palette.length ||
      m.palette.length > 4096 ||
      !Array.isArray(m.used) ||
      !m.used.every((k) => goodInt(k, 0, m.palette.length - 1)) ||
      !Array.isArray(m.tiles) ||
      !m.tiles.length ||
      m.tiles.length > 1024
    )
      throw Error('Invalid exact terrain data.');
    const paths = new Set();
    for (const t of m.tiles) {
      if (
        typeof t.file !== 'string' ||
        !/^[-0-9a-z_.]+\.gz$/i.test(t.file) ||
        paths.has(t.file) ||
        !goodInt(t.count, 1, 600000) ||
        !Array.isArray(t.bounds) ||
        t.bounds.length !== 6 ||
        !t.bounds.every((a, i) => goodInt(a, 0, m.shapeXYZ[i % 3])) ||
        t.bounds.slice(0, 3).some((x, i) => x >= t.bounds[i + 3])
      )
        throw Error('Invalid exact terrain section.');
      paths.add(t.file);
    }
    for (const k of m.used) {
      const b = m.palette[k];
      if (
        !b ||
        !/^minecraft:[a-z0-9_]+$/.test(b.Name) ||
        !b.Properties ||
        Object.values(b.Properties).some((x) => typeof x !== 'string')
      )
        throw Error('Invalid block state.');
    }
    return m;
  }
  async function open(hash, fetcher = G.fetch, subtle = G.crypto?.subtle) {
    const match = /^#view=([a-f0-9]{32})\.([A-Za-z0-9_-]{43})$/.exec(hash);
    if (!match || !subtle) return null;
    const [, id, s] = match,
      opt = { credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer' };
    const prefix = 'views/' + id + '.exact/',
      response = await fetcher(prefix + 'index.bin', opt);
    if (response.status === 404) return null;
    const secret = Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='), (c) =>
      c.charCodeAt(0),
    );
    const key = await subtle.importKey('raw', secret, 'AES-GCM', false, ['decrypt']);
    secret.fill(0);
    async function decode(r, name, cap) {
      const data = await bytes(r, cap);
      if (data.length < 29) throw Error('An encrypted terrain section is incomplete.');
      return new Uint8Array(
        await subtle.decrypt(
          {
            name: 'AES-GCM',
            iv: data.subarray(0, 12),
            additionalData: new TextEncoder().encode('blockview-exact-v2/' + id + '/' + name),
          },
          key,
          data.subarray(12),
        ),
      );
    }
    const manifest = validate(
      JSON.parse(
        new TextDecoder('utf-8', { fatal: true }).decode(await decode(response, 'index.bin', 550000)),
      ),
    );
    return {
      manifest,
      async tile(t) {
        const name = t.file + '.bin',
          raw = await decode(await fetcher(prefix + name, opt), name, 4 * 1024 * 1024);
        const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'));
        return collect(stream, 4 + t.count * 10);
      },
    };
  }
  async function openLocal(file) {
    if (!file || file.size < 12 || file.size > 48 * 1024 * 1024) return null;
    const h = new Uint8Array(await file.slice(0, 8).arrayBuffer());
    if (String.fromCharCode(...h.subarray(0, 4)) !== 'BVT3') return null;
    const n = new DataView(h.buffer).getUint32(4, true);
    if (n < 2 || n > 550000 || 8 + n > file.size) throw Error('Invalid local Blockview header.');
    const manifest = validate(
      JSON.parse(
        new TextDecoder('utf-8', { fatal: true }).decode(await file.slice(8, 8 + n).arrayBuffer()),
      ),
    );
    const pos = new Map();
    let p = 8 + n;
    for (const t of manifest.tiles) {
      if (
        !Number.isInteger(t.compressedBytes) ||
        t.compressedBytes < 18 ||
        t.compressedBytes > 4 * 1024 * 1024 ||
        p + t.compressedBytes > file.size
      )
        throw Error('Invalid local Blockview section.');
      pos.set(t.file, p);
      p += t.compressedBytes;
    }
    if (p !== file.size) throw Error('Unexpected data after local Blockview sections.');
    return {
      manifest,
      local: true,
      async tile(t) {
        const p = pos.get(t.file);
        if (p === undefined) throw Error('Missing local Blockview section.');
        return collect(
          file
            .slice(p, p + t.compressedBytes)
            .stream()
            .pipeThrough(new DecompressionStream('gzip')),
          4 + t.count * 10,
        );
      },
    };
  }
  // Check one decompressed section at a time before committing a user's file to
  // the library. This requires no texture downloads, WebGL, or native assets.
  async function checkLocalSections(source, isCurrent = () => true, onProgress = () => {}) {
    const m = source.manifest,
      used = new Set(m.used);
    for (let n = 0; n < m.tiles.length; n++) {
      if (!isCurrent()) return false;
      const t = m.tiles[n];
      let raw;
      try {
        raw = await source.tile(t);
      } catch {
        throw Error(
          'Cannot read section ' +
            (n + 1) +
            ' of ' +
            m.tiles.length +
            '. The Blockview file may be damaged.',
        );
      }
      if (!isCurrent()) return false;
      const v = tileRecords(raw, t),
        b = t.bounds;
      for (let i = 4; i < raw.length; i += 10) {
        const x = v.getUint16(i, true),
          y = v.getUint16(i + 2, true),
          z = v.getUint16(i + 4, true),
          k = v.getUint16(i + 6, true),
          mask = v.getUint16(i + 8, true);
        if (!inSection(x, y, z, b) || !used.has(k) || mask > 63)
          throw Error('Invalid block in terrain section ' + (n + 1) + '.');
      }
      onProgress(n + 1, m.tiles.length);
    }
    return true;
  }
  function tileRecords(raw, t) {
    if (raw.length !== 4 + t.count * 10) throw Error('Malformed terrain section.');
    const v = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    if (v.getUint32(0, true) !== t.count) throw Error('Malformed terrain section.');
    return v;
  }
  function inSection(x, y, z, b) {
    return x >= b[0] && y >= b[1] && z >= b[2] && x < b[3] && y < b[4] && z < b[5];
  }
  function compiledTemplates(models, palette = []) {
    const table = [],
      byState = [],
      shape = [];
    const repeatable = new Set([
      'stone',
      'snow_block',
      'snow',
      'andesite',
      'diorite',
      'granite',
      'tuff',
      'deepslate',
      'dirt',
      'grass_block',
      'gravel',
      'bedrock',
      'packed_ice',
    ]);
    for (const [k, v] of models) {
      byState[k] = v.map((f) =>
        f.map((q) => {
          if (table.length >= 65536) throw Error('Too many distinct model faces.');
          const id = table.length;
          table.push(q.local);
          const xs = q.local[0],
            mins = xs.map((_, i) => Math.min(...q.local.map((p) => p[i]))),
            maxs = xs.map((_, i) => Math.max(...q.local.map((p) => p[i])));
          const ext = maxs.map((v, i) => v - mins[i]),
            constant = [0, 1, 2].filter((d) => ext[d] < 1e-5),
            normal = constant[0];
          const tangent = [0, 1, 2].filter((d) => d !== normal);
          const uMap = tangent.find(
            (a) =>
              q.local.every((p) => Math.abs(p[3] - xs[3] - (p[a] - xs[a]) * ext[3]) < 1e-5) ||
              q.local.every((p) => Math.abs(p[3] - xs[3] + (p[a] - xs[a]) * ext[3]) < 1e-5),
          );
          const vMap = tangent.find((a) => a !== uMap);
          const merge =
            repeatable.has(palette[k]?.name) &&
            constant.length === 1 &&
            tangent.every((a) => Math.abs(ext[a] - 1) < 1e-5 && Math.abs(mins[a]) < 1e-5) &&
            uMap !== undefined &&
            Math.abs(ext[3] - q.span) < 1e-5 &&
            Math.abs(ext[4] - q.span) < 1e-5;
          shape.push(
            merge ? { axes: [uMap, vMap, normal], uv: [mins[3], mins[4], ext[3], ext[4]] } : null,
          );
          return [id, q.neigh ? BITS[q.neigh.join(',')] : 0];
        }),
      );
    }
    return { table, byState, shape };
  }
  function packTile(raw, t, input) {
    const { byState, shape } = input,
      n = t.count,
      b = t.bounds;
    const v = tileRecords(raw, t),
      groups = new Map();
    let a = new Uint16Array(Math.max(6, Math.min(n * 3, 600000) * 6)),
      j = 0;
    const put = (x, y, z, id, du = 1, dv = 1) => {
      if (j === a.length) {
        const q = new Uint16Array(a.length * 2);
        q.set(a);
        a = q;
      }
      a[j++] = x;
      a[j++] = y;
      a[j++] = z;
      a[j++] = id;
      a[j++] = du;
      a[j++] = dv;
    };
    let coords = [0, 0, 0];
    for (let i = 4; i < raw.length; i += 10) {
      const x = v.getUint16(i, true),
        y = v.getUint16(i + 2, true),
        z = v.getUint16(i + 4, true),
        k = v.getUint16(i + 6, true),
        mask = v.getUint16(i + 8, true),
        opt = byState[k];
      if (!inSection(x, y, z, b) || !opt || mask > 63) throw Error('Invalid block in terrain section.');
      coords[0] = x;
      coords[1] = y;
      coords[2] = z;
      for (const [id, bit] of opt[Math.abs((x * 31 + z * 17 + y * 11) | 0) % opt.length])
        if (!(mask & bit)) {
          const q = shape[id];
          if (!q) {
            put(x, y, z, id);
            continue;
          }
          const [u, v, n] = q.axes,
            p = coords[n],
            idx = id * 4096 + p;
          let g = groups.get(idx);
          if (!g) {
            g = { id, axes: q.axes, p, points: new Set() };
            groups.set(idx, g);
          }
          g.points.add(coords[u] + coords[v] * 4096);
        }
    }
    // Merge only identical coplanar full-texel faces. The shader repeats the
    // original face once per block even when many cells share a rectangle.
    for (const { id, axes, p, points } of groups.values()) {
      const [u, v, n] = axes;
      coords[n] = p;
      for (const key of points) {
        const U = key % 4096,
          V = (key - U) / 4096;
        let du = 1,
          dv = 1;
        while (points.has(key + du)) du++;
        grow: for (; ; dv++) {
          for (let i = 0; i < du; i++) if (!points.has(key + dv * 4096 + i)) break grow;
        }
        for (let h = 0; h < dv; h++) for (let w = 0; w < du; w++) points.delete(key + h * 4096 + w);
        coords[u] = U;
        coords[v] = V;
        put(coords[0], coords[1], coords[2], id, du, dv);
      }
    }
    return a.subarray(0, j);
  }
  const api = { open, openLocal, checkLocalSections, validate, compiledTemplates, packTile, DIR };
  if (typeof module === 'object') module.exports = api;
  else G.BlockviewExact = api;
})(typeof globalThis === 'object' ? globalThis : this);
