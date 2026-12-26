'use strict';
const cv = document.querySelector('#scene'),
  gl = cv.getContext('webgl', { alpha: true, antialias: true, powerPreference: 'low-power' });
const err = document.querySelector('#error');
const assetsStatus = document.querySelector('#asset-status'),
  file = document.querySelector('#vanilla-file');
let initialized = false;
async function start(source) {
  const family = await BlockviewVanilla.provider(source);
  if (initialized) return;
  initialized = true;
  assetsStatus.textContent = source
    ? 'Java 1.21.11 · Local client'
    : 'Java 1.21.11 · Models and textures from Mojang';
  document.querySelector('#asset-detail').open = false;
  err.hidden = true;
  // Lighting and fog read cleanly even when zoomed to individual pixels.
  const vs =
    'attribute vec3 p;attribute vec2 uv;attribute float sh;uniform vec3 eye,rt,up,fw;uniform vec2 scale,clip; varying vec2 v;varying float shade,dep;void main(){vec3 q=p-eye;float z=dot(q,fw);gl_Position=vec4(dot(q,rt)*scale.x,dot(q,up)*scale.y,z*clip.x-clip.y,z);v=uv;shade=sh;dep=z;}';
  const fs =
    'precision mediump float;uniform sampler2D atlas;uniform vec2 fogrange;varying vec2 v;varying float shade,dep;void main(){vec4 tx=texture2D(atlas,v);if(tx.a<.47)discard;vec3 rgb=tx.rgb*(shade*.87+.13);float fog=smoothstep(fogrange.x,fogrange.y,dep)*.36;gl_FragColor=vec4(mix(rgb,vec3(.49,.62,.61),fog),1.);}';
  function shader(source, type) {
    let s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    return s;
  }
  const p = gl.createProgram();
  gl.attachShader(p, shader(vs, gl.VERTEX_SHADER));
  gl.attachShader(p, shader(fs, gl.FRAGMENT_SHADER));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
  gl.useProgram(p);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  const attribs = [
    ['p', 3, 0],
    ['uv', 2, 12],
    ['sh', 1, 20],
  ].map(([n, num, off]) => [gl.getAttribLocation(p, n), num, off]);
  for (const [loc] of attribs) gl.enableVertexAttribArray(loc);
  const BATCH = 16383,
    element = gl.createBuffer(),
    tri = new Uint16Array(BATCH * 6);
  for (let i = 0, j = 0; i < BATCH; i++, j += 6) {
    const v = i * 4;
    tri[j] = v;
    tri[j + 1] = v + 1;
    tri[j + 2] = v + 2;
    tri[j + 3] = v;
    tri[j + 4] = v + 2;
    tri[j + 5] = v + 3;
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, element);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, tri, gl.STATIC_DRAW);
  const baseAtlas = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, baseAtlas);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.uniform1i(gl.getUniformLocation(p, 'atlas'), 0);
  let quadCount = 0,
    exactGPU = null;
  function upload(raw, atlas) {
    const a = raw instanceof Float32Array ? raw : new Float32Array(raw);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, a, gl.STATIC_DRAW);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, baseAtlas);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
    quadCount = Math.floor(a.length / 24);
  }
  const U = Object.fromEntries(
    ['eye', 'rt', 'fw', 'up', 'scale', 'clip', 'fogrange'].map((n) => [n, gl.getUniformLocation(p, n)]),
  );
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.clearColor(0, 0, 0, 0);
  const controlIds = ['orbit', 'low', 'above', 'detail', 'entrance'];
  let views = {},
    maxDist = 82,
    kind = 'terrain';
  let yaw,
    pitch,
    dist,
    target,
    frame = 0,
    mode = 'orbit';
  const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const norm = (a) => {
    const v = Math.hypot(...a);
    return a.map((t) => t / v);
  };
  const calc = () => {
    let v = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)],
      fw = v.map((t) => -t),
      rt = norm(cross(fw, [0, 1, 0])),
      up = cross(rt, fw);
    return { v, rt, up, fw };
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function zoom(f) {
    dist = clamp(dist * f, kind === 'terrain' ? 8 : 2.65, maxDist);
    request();
  }
  function orbit(dx, dy) {
    yaw -= dx * 0.0081;
    pitch = clamp(pitch + dy * 0.0081, -0.09, 1.46);
    request();
  }
  function pan(dx, dy) {
    let { rt, up } = calc(),
      s = (dist / cv.clientHeight) * 0.74;
    target = target.map((v, i) => v + s * (-dx * rt[i] + dy * up[i]));
    request();
  }
  function set(id) {
    if (!views[id]) return;
    mode = id;
    let v = views[id];
    yaw = v.yaw;
    pitch = v.pitch;
    dist = v.d;
    target = [...v.t];
    document.querySelector('#viewname').textContent = v.label;
    for (const k of controlIds) {
      let b = document.querySelector('#' + k);
      b.hidden = !views[k];
      if (views[k]) b.textContent = views[k].button ?? k;
      b.classList.toggle('selected', k === id);
      b.setAttribute('aria-pressed', String(k === id));
    }
    request();
  }
  function request() {
    if (target && !frame) frame = requestAnimationFrame(render);
  }
  function render() {
    frame = 0;
    const aspect = cv.clientWidth / Math.max(1, cv.clientHeight),
      ratio = Math.min(devicePixelRatio || 1, 1.3),
      w = Math.round(cv.clientWidth * ratio),
      h = Math.round(cv.clientHeight * ratio);
    if (w !== cv.width || h !== cv.height) {
      cv.width = w;
      cv.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const axes = calc(),
      { v, rt, up, fw } = axes,
      eye = target.map((t, i) => t + v[i] * dist);
    const f = 2.14 * Math.min(1, aspect * 1.19),
      scales = [f / aspect, f],
      near = clamp(dist * 0.004, 0.08, 2),
      far = maxDist * 3 + 30;
    const clip = [(far + near) / (far - near), (2 * far * near) / (far - near)],
      fog = [far * 0.3, far * 0.7];
    if (exactGPU) {
      cv.dataset.faces = String(exactGPU.draw(eye, axes, scales, clip, fog));
    } else {
      gl.useProgram(p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, baseAtlas);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, element);
      for (const [loc] of attribs) gl.enableVertexAttribArray(loc);
      gl.uniform3fv(U.eye, eye);
      gl.uniform3fv(U.rt, rt);
      gl.uniform3fv(U.up, up);
      gl.uniform3fv(U.fw, fw);
      gl.uniform2fv(U.scale, scales);
      gl.uniform2fv(U.clip, clip);
      gl.uniform2fv(U.fogrange, fog);
      for (let q = 0; q < quadCount; q += BATCH) {
        for (const [loc, num, off] of attribs)
          gl.vertexAttribPointer(loc, num, gl.FLOAT, false, 24, off + q * 96);
        gl.drawElements(gl.TRIANGLES, Math.min(BATCH, quadCount - q) * 6, gl.UNSIGNED_SHORT, 0);
      }
      for (const [loc] of attribs) gl.disableVertexAttribArray(loc);
    }
    cv.dataset.ready = 'true';
    cv.dataset.yaw = yaw.toFixed(4);
    cv.dataset.distance = dist.toFixed(4);
    cv.dataset.mode = mode;
  }
  // Pointer Events keep one-finger orbit and two-finger pinch/pan distinct.
  const touches = new Map();
  const gesture = () => {
    const a = [...touches.values()];
    return {
      x: (a[0].x + a[1].x) / 2,
      y: (a[0].y + a[1].y) / 2,
      d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y),
    };
  };
  cv.addEventListener('pointerdown', (e) => {
    cv.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY, shift: e.shiftKey || e.button === 2 });
  });
  cv.addEventListener('pointermove', (e) => {
    const old = touches.get(e.pointerId);
    if (!old) return;
    let before = touches.size >= 2 ? gesture() : null;
    touches.set(e.pointerId, { ...old, x: e.clientX, y: e.clientY });
    if (before) {
      let after = gesture();
      if (before.d > 4 && after.d > 4) zoom(before.d / after.d);
      pan(after.x - before.x, after.y - before.y);
    } else {
      (old.shift ? pan : orbit)(e.clientX - old.x, e.clientY - old.y);
    }
  });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture'])
    cv.addEventListener(n, (e) => touches.delete(e.pointerId));
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  cv.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoom(Math.exp(clamp(e.deltaY, -130, 130) * 0.005));
    },
    { passive: false },
  );
  cv.addEventListener('keydown', (e) => {
    let fn = {
      ArrowLeft: () => orbit(18, 0),
      ArrowRight: () => orbit(-18, 0),
      ArrowUp: () => orbit(0, -18),
      ArrowDown: () => orbit(0, 18),
      '+': () => zoom(0.83),
      '=': () => zoom(0.83),
      '-': () => zoom(1.21),
      Home: () => set('orbit'),
    }[e.key];
    if (fn) {
      e.preventDefault();
      fn();
    }
  });
  for (const id of controlIds) document.querySelector('#' + id).addEventListener('click', () => set(id));
  document.querySelector('#reset').addEventListener('click', () => set('orbit'));
  document.querySelector('#in').addEventListener('click', () => zoom(0.81));
  document.querySelector('#out').addEventListener('click', () => zoom(1.23));
  cv.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    cover('Interactive graphics stopped on this device. Try opening fewer details or reload.');
  });
  const picker = document.querySelector('#build-file'),
    hg = document.querySelector('#workbench-return'),
    sceneStatus = document.querySelector('#build-status');
  // The file remains in the browser. Geometry and names are never posted to the site.
  let requestId = 0;
  async function loadBuild(source, { remember = false } = {}) {
    if (!source) return;
    const id = ++requestId;
    picker.disabled = true;
    sceneStatus.textContent = 'Preparing this build on your device…';
    try {
      const file = await source();
      const linked = await BlockviewExact.openLocal(file);
      if (linked) {
        if (remember && !(await BlockviewExact.checkLocalSections(linked, () => id === requestId)))
          return false;
        await loadExact(linked);
        if (remember) void savedLibrary?.remember(file, linked.manifest.name, { format: 'BVT3' });
        return true;
      }
      const contents = await BlockviewImport.read(file);
      const meta =
        contents.kind === 'castle'
          ? BlockviewImport.castle(contents)
          : BlockviewImport.terrain(contents);
      const { canvas, verts: mesh } = await BlockviewVanilla.bakeScene(meta, family, { document });
      if (id !== requestId) return;
      exactGPU?.dispose();
      exactGPU = null;
      upload(mesh, canvas);
      kind = contents.kind;
      const [w, h, d] = meta.bounds,
        radius = Math.hypot(w, h, d),
        center = [w / 2, h * 0.48, d / 2];
      maxDist = Math.max(95, radius * 4);
      views = {
        orbit: {
          yaw: 0.68,
          pitch: 0.55,
          d: radius * 1.03,
          t: center,
          label: meta.exact ? 'Exact blocks · Orbit' : 'Terrain overview · Orbit',
          button: 'Orbit',
        },
        low: {
          yaw: 0.88,
          pitch: 0.16,
          d: radius * 0.73,
          t: [w / 2, h * 0.25, d / 2],
          label: 'Low angle',
          button: 'Low angle',
        },
        above: {
          yaw: 0.11,
          pitch: 1.42,
          d: radius * 1.12,
          t: center,
          label: 'From above',
          button: 'From above',
        },
      };
      document.querySelector('#exact-title').textContent = contents.name;
      cv.dataset.build = kind;
      sceneStatus.textContent = meta.exact
        ? 'Exact saved block states. Browser lighting differs from Minecraft. File is only open on this device.'
        : 'Terrain overview: a measured column per ' +
          meta.step +
          ' × ' +
          meta.step +
          ' block tile, with vanilla textures. Not full block, tunnel, or interior geometry.';
      hg.hidden = false;
      set('orbit');
      stageCover.hidden = true;
      if (remember) void savedLibrary?.remember(file, contents.name);
      return true;
    } catch (e) {
      if (id === requestId || id + 1 === requestId)
        sceneStatus.textContent = e.message || 'Could not open this build.';
      return false;
    } finally {
      picker.disabled = false;
    }
  }
  async function loadExact(src) {
    const id = ++requestId,
      { manifest: m } = src;
    picker.disabled = true;
    sceneStatus.textContent = 'Preparing vanilla block models for this build…';
    const palette = m.palette.map((b) => {
      const name = b.Name.slice(10);
      return { name, p: BlockviewImport.defaultProperties(name, b.Properties) };
    });
    const { canvas, models } = await BlockviewVanilla.bakeScene({ palette, used: m.used }, family, {
      document,
      templatesOnly: true,
    });
    if (id !== requestId) return;
    exactGPU?.dispose();
    exactGPU = null;
    const templates = BlockviewExact.compiledTemplates(models, palette),
      gpu = BlockviewExactGPU.create(gl, canvas, templates.table, templates.shape);
    exactGPU = gpu;
    kind = 'terrain';
    cv.dataset.build = 'exact-terrain';
    delete cv.dataset.exactComplete;
    const [w, h, d] = m.shapeXYZ,
      radius = Math.hypot(w, h, d),
      center = [w / 2, h * 0.48, d / 2];
    maxDist = Math.max(95, radius * 4);
    views = {
      orbit: {
        yaw: 0.68,
        pitch: 0.55,
        d: radius * 1.03,
        t: center,
        label: 'Exact terrain · Orbit',
        button: 'Orbit',
      },
      low: {
        yaw: 0.88,
        pitch: 0.16,
        d: radius * 0.73,
        t: [w / 2, h * 0.25, d / 2],
        label: 'Exact terrain · Low angle',
        button: 'Low angle',
      },
      above: {
        yaw: 0.11,
        pitch: 1.42,
        d: radius * 1.12,
        t: center,
        label: 'Exact terrain · From above',
        button: 'From above',
      },
      detail: {
        yaw: 0.07,
        pitch: 0.19,
        d: radius * 0.46,
        t: [w / 2, h * 0.36, d / 2],
        label: 'Exact terrain · Close-up',
        button: 'Detail',
      },
    };
    const cam = m.entranceCamera;
    if (
      cam &&
      Number.isFinite(cam.yaw) &&
      Number.isFinite(cam.pitch) &&
      cam.d >= 8 &&
      cam.d < maxDist &&
      Array.isArray(cam.t) &&
      cam.t.length === 3 &&
      cam.t.every((n, i) => Number.isFinite(n) && n >= 0 && n < m.shapeXYZ[i])
    ) {
      views.entrance = {
        yaw: cam.yaw,
        pitch: cam.pitch,
        d: cam.d,
        t: cam.t,
        label: 'Main entrance',
        button: 'Main entrance',
      };
    }
    document.querySelector('#exact-title').textContent = m.name;
    hg.hidden = false;
    set(
      views.entrance && new URLSearchParams(location.search).get('camera') === 'entrance'
        ? 'entrance'
        : 'orbit',
    );
    const distance = (t) =>
      ((t.bounds[0] + t.bounds[3]) / 2 - center[0]) ** 2 +
      ((t.bounds[2] + t.bounds[5]) / 2 - center[2]) ** 2;
    const pending = [...m.tiles].sort((a, b) => distance(a) - distance(b));
    let cursor = 0,
      loaded = 0,
      halt = false;
    const paint = () => new Promise((resolve) => requestAnimationFrame(resolve));
    try {
      await Promise.all(
        Array.from({ length: 4 }, async () => {
          while (cursor < pending.length && !halt && id === requestId) {
            const t = pending[cursor++],
              raw = await src.tile(t);
            if (halt || id !== requestId) return;
            gpu.add(t, BlockviewExact.packTile(raw, t, templates));
            loaded++;
            sceneStatus.textContent =
              'Loading original blocks: ' + loaded + ' / ' + pending.length + ' terrain sections.';
            cv.dataset.exactLoaded = String(loaded);
            if (!src.local) request();
            if ((loaded & 3) === 0) {
              coverStatus.textContent =
                'Opening 3D details: ' + loaded + ' of ' + pending.length + ' sections.';
              await paint();
            }
          }
        }),
      );
      if (id !== requestId) return;
      cv.dataset.exactComplete = 'true';
      request();
      requestAnimationFrame(() => {
        if (!gl.isContextLost()) stageCover.hidden = true;
      });
      sceneStatus.textContent = src.local
        ? 'Saved local Blockview preview. A surface model is not a live-world schematic.'
        : 'Full block resolution. No terrain smoothing or sampled columns. Browser lighting may differ from Minecraft.';
    } catch (e) {
      halt = true;
      if (src.local && id === requestId)
        sceneStatus.textContent = e.message || 'This review file could not be loaded.';
      throw e;
    } finally {
      picker.disabled = false;
    }
  }
  const savedLibrary = window.WorkbenchSavedUI?.mount(document.querySelector('#saved-builds'), {
    open: async (f, record) => {
      if (!(await WorkbenchSavedBuilds.isExact(f))) {
        location.assign(
          '../?saved=' + encodeURIComponent(record.id) + (privateAssets ? '&assets=local' : ''),
        );
        return true;
      }
      return loadBuild(() => f);
    },
  });
  picker.onchange = () => {
    const picked = picker.files?.[0];
    picker.value = '';
    return (
      picked &&
      loadBuild(() => picked, { remember: true }).catch((e) => {
        sceneStatus.textContent = e.message || 'Could not open this build.';
        picker.disabled = false;
      })
    );
  };
  hg.onclick = () => location.assign(backLink.href);
  new ResizeObserver(() => {
    if (target) request();
  }).observe(cv);
  (async () => {
    if (!wantedId) {
      cover('Choose a saved file from this browser, or return to Workbench.');
      return;
    }
    cover('Opening the saved Blockview model…');
    const f = await savedLibrary?.store.get(wantedId);
    if (!f) {
      cover('This file is not saved in this browser. Go back to Workbench to add it.');
      return;
    }
    const source = await BlockviewExact.openLocal(f);
    if (!source) throw Error('This entry is not an exact Blockview scene.');
    await loadExact(source);
  })().catch((e) => cover(e.message || 'This build could not be opened.'));
}

const privateAssets = new URLSearchParams(location.search).get('assets') === 'local';
const backLink = document.querySelector('#back-link');
if (privateAssets) backLink.href = '../?assets=local';
const wantedId = new URLSearchParams(location.search).get('id');
const stageCover = document.querySelector('#scene-blanket'),
  coverStatus = document.querySelector('#hosted-status');
function cover(text) {
  stageCover.hidden = false;
  coverStatus.textContent = text;
}
function loadAssets(source) {
  if (!gl) return;
  assetsStatus.textContent = 'Loading genuine vanilla Java textures and models…';
  start(source).catch((e) => {
    console.error('Vanilla textures:', e);
    assetsStatus.textContent =
      'Vanilla assets did not load. Retry or choose the original Java 1.21.11 client file.';
    document.querySelector('#asset-detail').open = true;
    cover('The models could not load. Choose a local client or retry below.');
  });
}
if (!gl) {
  cover('This device could not start WebGL. Return to Workbench for section drawings.');
} else {
  document.querySelector('#retry').onclick = () => {
    if (!initialized) loadAssets();
  };
  file.onchange = () => {
    if (!initialized && file.files?.[0]) loadAssets(file.files[0]);
  };
  if (privateAssets) {
    document.querySelector('#retry').hidden = true;
    assetsStatus.textContent = 'Local assets only.';
    document.querySelector('#asset-detail').open = true;
    cover('Choose your original Java 1.21.11 client below to start this exact preview.');
  } else loadAssets();
}
