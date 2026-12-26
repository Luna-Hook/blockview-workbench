'use strict';
(function (G) {
  const raw = G.BlockviewVanilla ?? (typeof require === 'function' ? require('./vanilla.js') : null);
  const TIERS = [1, 2, 4, 8, 16];
  let providerPromise = null;
  const load = (file = null) => {
    if (!raw) throw Error('Vanilla renderer is not loaded.');
    if (file) return raw.provider(file);
    return (providerPromise ??= raw.provider().catch((e) => {
      providerPromise = null;
      throw e;
    }));
  };
  function entry(s) {
    if (typeof s === 'object' && s && typeof s.name === 'string' && s.p && typeof s.p === 'object')
      return { ...s, name: s.name.replace(/^minecraft:/, '') };
    if (typeof s !== 'string') throw Error('Invalid saved block state.');
    const m = s.match(/^([a-z0-9_.:/-]+)(?:\[([^\]]*)\])?$/);
    if (!m) throw Error('Invalid saved block state: ' + s);
    const p = Object.create(null);
    for (const field of (m[2] || '').split(',').filter(Boolean)) {
      const [k, v] = field.split('=');
      if (!k || !v) throw Error('Invalid saved block property: ' + field);
      p[k] = v;
    }
    return { name: m[1].replace(/^minecraft:/, ''), p };
  }
  async function bake(scene, detail = 16, provider = null) {
    if (!TIERS.includes(detail)) throw Error('Texture detail must be 1, 2, 4, 8 or 16.');
    if (
      !Array.isArray(scene?.palette) ||
      !scene.used ||
      typeof scene.each !== 'function' ||
      typeof scene.obscured !== 'function'
    )
      throw Error('Invalid Workbench vanilla scene.');
    const used = Array.from(scene.used),
      palette = [];
    if (used.length > 4096) throw Error('Too many distinct block states; open a smaller cut.');
    for (const i of used) {
      if (!Number.isInteger(i) || i < 0 || i >= scene.palette.length)
        throw Error('Invalid saved block palette index.');
      palette[i] = entry(scene.palette[i]);
    }
    const assets = await (provider ?? load());
    const result = await raw.bakeScene({ ...scene, palette, used }, assets, {
      document: G.document,
      detail,
    });
    return result;
  }
  function reset() {
    providerPromise = null;
  }
  const api = { load, bake, TIERS, entry, reset };
  if (typeof module === 'object') module.exports = api;
  else G.WorkbenchVanilla = api;
})(typeof globalThis === 'object' ? globalThis : this);
