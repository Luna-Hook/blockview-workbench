'use strict';
((G) => {
  const MAX_GRID = 65_000_000,
    MAX_OCCUPIED = 550_000,
    DIRS = { north: [0, 0, 1], south: [0, 0, -1], east: [-1, 0, 0], west: [1, 0, 0] };
  const AIR = new Set(['air', 'cave_air', 'void_air', 'structure_void']);
  const GAP = new Set([...AIR, 'water', 'lava', 'bubble_column', 'fire', 'soul_fire', 'light']);
  // Deliberately limited to familiar vanilla structural materials. Unknown and
  // ornamental materials can connect a component but do not establish a finding.
  const STRUCTURAL =
    /^(?:(?:polished_|smooth_|cobbled_|chiseled_|cracked_|mossy_|cut_)*(?:stone|cobblestone|deepslate|blackstone|tuff|andesite|diorite|granite|sandstone|red_sandstone|quartz|copper|prismarine|purpur)(?:_(?:bricks?|blocks?|tiles?|pillar|stairs|slab|wall))?|(?:oak|spruce|birch|jungle|acacia|dark_oak|mangrove|cherry|pale_oak|crimson|warped|bamboo)_(?:planks|log|wood|stem|hyphae|stairs|slab)|(?:bricks|nether_bricks|red_nether_bricks|obsidian|crying_obsidian|calcite|basalt|mud_bricks|packed_mud|glass|(?:[a-z_]+_)?terracotta|(?:[a-z_]+_)?concrete))$/;
  const GRAVITY =
    /^(?:sand|red_sand|gravel|anvil|chipped_anvil|damaged_anvil|(?:[a-z_]+)_concrete_powder)$/;
  const FIXTURE = /^(?:(?:soul_|redstone_)?(?:wall_)?torch|(?:soul_)?lantern)$/;
  const EMPTY = () => ({ gravity: 0, fixtures: 0, detached: 0, boundary: 0, duplicates: 0 });
  const LIST = () => ({ gravity: [], fixtures: [], detached: [], boundary: [], duplicates: [] });
  const limit = (n, defaultN, max) =>
    Number.isFinite(n) ? Math.min(max, Math.max(0, Math.floor(n))) : defaultN;
  function block(state) {
    if (typeof state !== 'string')
      return { raw: 'Unknown', material: 'Unknown', name: '?', vanilla: false, props: {} };
    const i = state.indexOf('['),
      m = (i < 0 ? state : state.slice(0, i)).trim(),
      vanilla = !m.includes(':') || m.startsWith('minecraft:');
    const name = m.includes(':') ? m.slice(m.indexOf(':') + 1) : m,
      props = Object.create(null);
    if (i >= 0 && state.endsWith(']'))
      for (const entry of state.slice(i + 1, -1).split(',')) {
        const k = entry.indexOf('=');
        if (k > 0) props[entry.slice(0, k).trim()] = entry.slice(k + 1).trim();
      }
    return { raw: state, material: m, name, vanilla, props };
  }
  function inspect(model, opts = {}) {
    const counts = EMPTY(),
      examples = LIST(),
      notes = [],
      coverage = { direct: false, detached: false, duplicates: false };
    const result = {
      status: 'unsupported',
      counts,
      examples,
      scanned: 0,
      unique: 0,
      truncated: false,
      notes,
      coverage,
      coordinates: 'world',
    };
    const { dim, palette, grid, origin = [0, 0, 0] } = model ?? {};
    if (
      !Array.isArray(dim) ||
      dim.length !== 3 ||
      dim.some((k) => !Number.isSafeInteger(k) || k < 1 || k > 2048) ||
      !Array.isArray(palette) ||
      !palette.length ||
      palette.length > 65536 ||
      !(grid instanceof Uint16Array) ||
      !Array.isArray(origin) ||
      origin.length !== 3 ||
      origin.some((v, i) => !Number.isSafeInteger(v) || !Number.isSafeInteger(v + dim[i] - 1))
    ) {
      notes.push('A full dense block grid and valid origin are required, not a surface-only viewer.');
      return result;
    }
    const [w, h, d] = dim,
      layer = w * d,
      volume = w * h * d;
    if (grid.length !== volume || volume > MAX_GRID) {
      notes.push('This grid does not fit the audit volume budget.');
      return result;
    }
    const maxCells = limit(opts?.maxCells, 400_000, MAX_OCCUPIED),
      cap = limit(opts?.maxExamples, 12, 200);
    const info = palette.map(block),
      occ = info.map((b) => !(b.vanilla && AIR.has(b.name))),
      connected = info.map((b) => !(b.vanilla && GAP.has(b.name))),
      structural = info.map((b) => b.vanilla && STRUCTURAL.test(b.name));
    let invalid = 0;
    function coord(i) {
      const x = i % w,
        y = Math.floor(i / layer),
        z = Math.floor(i / w) % d;
      return [x, y, z];
    }
    function example(i, reason, extra = {}) {
      const local = coord(i),
        [x, y, z] = local.map((n, i) => n + origin[i]);
      return {
        x,
        y,
        z,
        local,
        material: info[grid[i]]?.material ?? 'Unknown',
        state: info[grid[i]]?.raw ?? 'Unknown',
        reason,
        ...extra,
      };
    }
    function add(category, i, reason, extra) {
      counts[category]++;
      if (examples[category].length < cap) examples[category].push(example(i, reason, extra));
    }
    function check(i, dx, dy, dz, kind, dir) {
      const [x, y, z] = coord(i),
        X = x + dx,
        Y = y + dy,
        Z = z + dz;
      if (X < 0 || X >= w || Y < 0 || Y >= h || Z < 0 || Z >= d) {
        add('boundary', i, `The expected support ${dir} is outside this export.`, { kind });
        return;
      }
      const support = info[grid[(Y * d + Z) * w + X]];
      if (support?.vanilla && GAP.has(support.name))
        add(
          kind === 'gravity' ? 'gravity' : 'fixtures',
          i,
          `The support cell ${dir} contains ${support.name.replaceAll('_', ' ')}, not a supporting block.`,
          { kind },
        );
    }
    // The cap counts non-air records, not empty selection space. If cut short,
    // retain only direct observations which have a complete neighbor lookup.
    for (let i = 0; i < volume; i++) {
      const id = grid[i],
        b = info[id];
      if (!b) {
        invalid++;
        continue;
      }
      if (!occ[id]) continue;
      if (result.scanned >= maxCells) {
        result.truncated = true;
        break;
      }
      result.scanned++;
      if (!b.vanilla) continue;
      if (GRAVITY.test(b.name)) check(i, 0, -1, 0, 'gravity', 'below');
      if (!FIXTURE.test(b.name)) continue;
      if (b.name.includes('wall_torch')) {
        const dir = Object.hasOwn(DIRS, b.props.facing) ? DIRS[b.props.facing] : null;
        if (dir) check(i, ...dir, 'fixture', `behind its ${b.props.facing}-facing mount`);
      } else if (b.name.endsWith('lantern')) {
        const hang = b.props.hanging;
        if (hang == null || hang === 'false' || hang === 'true')
          check(
            i,
            0,
            hang === 'true' ? 1 : -1,
            0,
            'fixture',
            hang === 'true' ? 'above its hanging mount' : 'below its standing mount',
          );
      } else check(i, 0, -1, 0, 'fixture', 'below');
    }
    result.unique = result.scanned;
    coverage.direct = true;
    result.status = result.truncated ? 'bounded' : 'ok';
    notes.push(
      'Results describe this export, not a running Minecraft world. Partial or unknown support shapes are not treated as missing support.',
    );
    notes.push('Duplicate source placements cannot be reconstructed after import into one dense grid.');
    if (invalid)
      notes.push(`${invalid} unreadable palette reference(s) were not treated as air or support.`);
    if (result.truncated || invalid) {
      notes.push(
        'Detached-piece checks were skipped because the grid was not fully scanned with known states.',
      );
      return result;
    }
    coverage.detached = true;
    const seen = new Uint8Array(Math.ceil(volume / 8)),
      queue = new Uint32Array(result.scanned);
    const test = (i) => (seen[i >>> 3] & (1 << (i & 7))) !== 0;
    const mark = (i) => {
      seen[i >>> 3] |= 1 << (i & 7);
    };
    let hasFloorBody = false,
      dominant = null;
    const candidates = { detached: [], boundary: [] },
      countC = { detached: 0, boundary: 0 };
    for (let i = 0; i < volume; i++) {
      if (test(i) || !connected[grid[i]]) continue;
      let head = 0,
        tail = 0,
        real = 0,
        first = -1,
        base = false,
        edge = false;
      const put = (j) => {
        if (!test(j) && connected[grid[j]]) {
          mark(j);
          queue[tail++] = j;
        }
      };
      put(i);
      while (head < tail) {
        const u = queue[head++],
          x = u % w,
          y = Math.floor(u / layer),
          z = Math.floor(u / w) % d;
        if (structural[grid[u]]) {
          real++;
          if (first < 0 || u < first) first = u;
        }
        if (y === 0) base = true;
        if (x === 0 || x === w - 1 || z === 0 || z === d - 1 || y === h - 1) edge = true;
        if (x > 0) put(u - 1);
        if (x + 1 < w) put(u + 1);
        if (z > 0) put(u - w);
        if (z + 1 < d) put(u + w);
        if (y > 0) put(u - layer);
        if (y + 1 < h) put(u + layer);
      }
      if (!real) continue;
      if (base) {
        hasFloorBody = true;
        continue;
      }
      const category = edge ? 'boundary' : 'detached',
        item = { first, tail, real, category };
      countC[category]++;
      if (candidates[category].length < cap + 1) candidates[category].push(item);
      if (!dominant || real > dominant.real || (real === dominant.real && tail > dominant.tail))
        dominant = item;
    }
    // If the export includes air under its entire main building, the largest
    // recognized body is the baseline, not an automatically broken structure.
    const skip = hasFloorBody ? null : dominant;
    if (skip)
      notes.push(
        'No structural component touches the exported floor; the largest structural body was treated as the main build.',
      );
    for (const category of ['detached', 'boundary']) {
      counts[category] += countC[category] - (skip?.category === category ? 1 : 0);
      for (const v of candidates[category]) {
        if (v === skip || examples[category].length >= cap) continue;
        const reason =
          category === 'boundary'
            ? 'This separate piece reaches an export edge; omitted blocks could connect it.'
            : 'No face-connected blocks join this piece to terrain or another piece in the export. It may be intentional.';
        examples[category].push(
          example(v.first, reason, { kind: 'component', size: v.tail, structuralBlocks: v.real }),
        );
      }
    }
    return result;
  }
  const exposed = { inspect };
  G.BlockAudit = exposed;
  if (typeof module === 'object' && module.exports) module.exports = exposed;
})(typeof window === 'undefined' ? globalThis : window);
