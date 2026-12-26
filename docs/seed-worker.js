'use strict';
importScripts('./seed-engine.js');

const E = self.SeedEngine;
let busy = false,
  paused = false,
  wake = null;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function checkpoint(economy) {
  await delay(economy ? 14 : 0);
  if (paused) {
    postMessage({ type: 'paused' });
    await new Promise((resolve) => {
      wake = resolve;
    });
    wake = null;
  }
}

async function generate(wasm, world, g, phase, lo, hi, economy) {
  const samples = new Uint8Array(g.width * g.height);
  const allowed = new Set(E.biomes(world.version, world.dim));
  const side = world.dim === 1 && g.step > 16 ? Math.max(8, Math.floor(1984 / g.step)) : 64;
  let processed = 0,
    update = -1000,
    last = performance.now();
  for (const t of E.tiles(g, side)) {
    const pos = wasm.tile(t.worldX, world.y, t.worldZ, g.step, t.w, t.h, g.x1, g.z1);
    if (!pos) throw Error('A biome tile is outside supported bounds.');
    const block = new Uint8Array(wasm.memory.buffer, pos, t.w * t.h);
    for (let i = 0; i < block.length; i++)
      if (!allowed.has(block[i])) throw Error('Unexpected biome for this version and dimension.');
    E.copyTile(samples, g, t, block);
    processed += block.length;
    const now = performance.now();
    if (now - update > 95 || processed === samples.length) {
      update = now;
      postMessage({
        type: 'progress',
        phase,
        step: g.step,
        count: processed,
        total: samples.length,
        progress: lo + ((hi - lo) * processed) / samples.length,
      });
    }
    if (now - last > (economy ? 9 : 22)) {
      await checkpoint(economy);
      last = performance.now();
    }
  }
  return samples;
}

async function run({ world, query, economy = false, focus = null }) {
  E.validateWorld(world);
  if (query) E.validateQuery(query, world);
  const plan = E.plan(world, !!query, economy);
  if (focus) {
    if (!query || !Array.isArray(focus.parts) || focus.parts.length !== query.nodes.length)
      throw Error('Select a group first.');
    const g = E.refineWindow(plan.at(-1), focus, economy);
    if (!g) throw Error('Group is too wide for a one-block scan. Reduce the radius.');
    plan.splice(0, plan.length, g);
  }
  postMessage({ type: 'progress', phase: 'Loading local generator', progress: 0 });
  const response = await fetch('./biomes.wasm', { credentials: 'same-origin', redirect: 'error' });
  if (!response.ok) throw Error('The local generator did not load. Reopen the page and try again.');
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), {});
  const wasm = instance.exports;
  if (!wasm.configure(world.version, world.dim, E.seed(world.seed)))
    throw Error('Unsupported Java configuration.');
  for (let i = 0; i < plan.length; i++) {
    const g = plan[i],
      coarse = i + 1 < plan.length;
    const phase = coarse
      ? 'Overview'
      : focus
        ? 'Checking the selected group'
        : query
          ? 'Scanning the area'
          : 'Drawing the map';
    const samples = await generate(
      wasm,
      world,
      g,
      phase,
      i ? 0.1 : 0,
      coarse ? 0.1 : query ? 0.92 : 1,
      economy,
    );
    await checkpoint(false);
    if (coarse) {
      // Never prune a finer cell based on this approximation.
      const patches = E.components(samples, g, query.nodes, world).patches.length - 1;
      postMessage({ type: 'overview', g, samples, patches }, [samples.buffer]);
      continue;
    }
    if (!query) {
      postMessage({ type: 'result', g, samples }, [samples.buffer]);
      return;
    }
    postMessage({
      type: 'progress',
      phase: 'Joining patches and checking boundaries',
      progress: 0.95,
      step: g.step,
    });
    await checkpoint(false);
    const result = E.match(samples, g, world, query, focus ? { anchors: focus.parts } : {});
    // Only the twelve ranked groups go to the UI, plus compact raster IDs.
    postMessage({ type: 'result', g, samples, ...result, focus: !!focus }, [
      samples.buffer,
      result.ids.buffer,
    ]);
  }
}

self.onmessage = async ({ data }) => {
  if (data.type === 'pause') {
    paused = true;
    return;
  }
  if (data.type === 'resume') {
    paused = false;
    wake?.();
    return;
  }
  if (data.type === 'cancel') {
    self.close();
    return;
  }
  if (data.type !== 'run' || busy) return;
  busy = true;
  try {
    await run(data);
  } catch (error) {
    postMessage({ type: 'error', message: error.message || 'The scan stopped unexpectedly.' });
  } finally {
    busy = false;
  }
};
