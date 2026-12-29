'use strict';
(() => {
  const $ = (id) => document.getElementById(id),
    C = BlockCore,
    cv = $('model'),
    dr = $('drawing'),
    pc = $('pattern');
  const outline = $('block-outline'),
    outlinePaths = outline.querySelectorAll('path');
  const txt = (id, v) => ($(id).textContent = v),
    clamp = (n, a, b) => Math.max(a, Math.min(b, n)),
    fmt = (n) => n.toLocaleString('en-US'),
    clean = (s) => s.split('[')[0].split(':').pop().replaceAll('_', ' ');
  const coords = ['X', 'Y', 'Z'];
  let m,
    blocks,
    all,
    baseNames,
    groups,
    cols,
    limits,
    focus = -1,
    picked = null,
    layer = 6,
    ax = 1,
    mode = 3,
    topTab = 0,
    drawRect,
    zoom = 1,
    cam = [0.73, 0.62],
    pan = [0, 0],
    pattern = null,
    py = 0,
    token = 0,
    workId = 0,
    viewCenter,
    viewRadius,
    sectionZoom = 1,
    sectionPan = [0, 0],
    isolatedCuts = [],
    modelFingerprint = '';
  let frameMap = new Map();
  let linkedCopy = null,
    meshPick = null,
    walkEye = null,
    localAssets = null;
  let localOnly = new URLSearchParams(location.search).get('assets') === 'local';
  function assetMode() {
    $('local-mode').checked = localOnly;
    $('retry-assets').disabled = localOnly;
    txt(
      'asset-source',
      localAssets
        ? 'Local client selected for this tab.'
        : localOnly
          ? 'Local only. Select an original 1.21.11 client for 3D.'
          : 'Models and textures load directly from Mojang.',
    );
  }
  assetMode();
  const hasView = () => {
    try {
      return !!m && !!localStorage.getItem(viewId());
    } catch {
      return false;
    }
  };
  const key = (x, y, z) => (y * m.dim[2] + z) * m.dim[0] + x,
    get = (x, y, z) =>
      x < 0 || x >= m.dim[0] || y < 0 || y >= m.dim[1] || z < 0 || z >= m.dim[2]
        ? 0
        : m.grid[key(x, y, z)];
  const inside = (x, y, z) =>
    x >= limits[0][0] &&
    x <= limits[0][1] &&
    y >= limits[1][0] &&
    y <= limits[1][1] &&
    z >= limits[2][0] &&
    z <= limits[2][1];
  const isVisible = (k, x, y, z) => k > 0 && inside(x, y, z) && (focus < 0 || groups[k] === focus);
  const decoration = (x, y, z) =>
    mode === 3 && focus < 0 && inside(x, y, z) ? frameMap.get(key(x, y, z)) : null;
  const occupied = (x, y, z) => isVisible(get(x, y, z), x, y, z) || !!decoration(x, y, z);
  const bounded = (v, i) => v + m.origin[i];
  const zero = (v) => (Object.is(v, -0) ? 0 : v);
  const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const colorCSS = (a, sh = 1) => 'rgb(' + a.map((x) => Math.round(x * sh)).join(',') + ')';
  function note(t) {
    txt('status', t);
  }
  function visibleError(t) {
    txt('viewport-alert', t);
    $('viewport-alert').hidden = !t;
  }
  const pages = [
    ['viewTab', 'viewPage'],
    ['toolsTab', 'toolsPage'],
    ['compareTab', 'comparePage'],
    ['marksTab', 'marksPage'],
    ['supplyTab', 'supplyPage'],
    ['auditTab', 'auditPage'],
    ['planTab', 'planPage'],
  ];
  const rail = $('viewTab').parentElement,
    nav = rail.parentElement,
    tabMenu = $('workspace-select');
  pages.forEach(([b, p], i) => {
    $(b).setAttribute('aria-controls', p);
    $(b).tabIndex = i === 0 ? 0 : -1;
    $(p).setAttribute('role', 'tabpanel');
    tabMenu.add(new Option($(b).getAttribute('aria-label') || $(b).textContent, String(i)));
  });
  tabMenu.addEventListener('change', () => openTab(Number(tabMenu.value)));
  function revealSelectedTab() {
    // Bring the selection into view with as many complete preceding tabs as fit.
    // Realign after a resize so a wider screen does not retain a cropped first label.
    const bounds = Array.from(rail.children, (tab) => tab.getBoundingClientRect());
    const padding = parseFloat(getComputedStyle(rail).paddingInlineStart);
    const available = rail.clientWidth - 2 * padding;
    const selected = bounds[topTab];
    const first = bounds.find((r) => selected.right - r.left <= available) || selected;
    rail.scrollLeft = Math.round(first.left - bounds[0].left);
  }
  function fitTabs() {
    if (!nav.clientWidth) return;
    const buttons = Array.from(rail.children);
    const natural =
      buttons.reduce((sum, b) => sum + b.getBoundingClientRect().width, 0) +
      parseFloat(getComputedStyle(rail).columnGap) * (buttons.length - 1) +
      2 * (parseFloat(getComputedStyle(rail).paddingInlineStart) + 1);
    tabMenu.parentElement.hidden = natural <= nav.clientWidth;
    revealSelectedTab();
  }
  new ResizeObserver(fitTabs).observe(nav);
  document.fonts?.ready.then(fitTabs);
  function openTab(n) {
    hideMove();
    topTab = n;
    tabMenu.value = String(n);
    for (let i = 0; i < pages.length; i++) {
      const [b, p] = pages[i];
      $(b).setAttribute('aria-selected', i === n);
      $(b).tabIndex = i === n ? 0 : -1;
      $(p).hidden = i !== n;
    }
    revealSelectedTab();
    if (n === 0) {
      schedule();
      requestAnimationFrame(draw);
    }
    if (n === 1) requestAnimationFrame(() => patternDraw());
    document.dispatchEvent(new CustomEvent('workbench-tab', { detail: pages[n][1] }));
  }
  pages.forEach(([b], i) => {
    $(b).onclick = () => openTab(i);
    $(b).onkeydown = (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const j =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? pages.length - 1
            : (i + (e.key === 'ArrowRight' ? 1 : -1) + pages.length) % pages.length;
      openTab(j);
      $(pages[j][0]).focus();
    };
  });
  let gl =
    cv.getContext('webgl', { antialias: true, preserveDrawingBuffer: true }) ??
    cv.getContext('experimental-webgl');
  let P,
    V,
    ub,
    mesh = 0,
    drawingReq = false,
    TProg,
    TBuf,
    TIndex,
    TTex,
    TLoc,
    TAttr,
    quads = 0,
    vanillaToken = 0,
    vanillaTimer = 0,
    vanillaProvider,
    vanillaKey = '',
    vanillaReady = false;
  if (gl)
    try {
      const sh = (type, src) => {
        let s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
        return s;
      };
      P = gl.createProgram();
      gl.attachShader(
        P,
        sh(
          gl.VERTEX_SHADER,
          'attribute vec3 pos;attribute vec3 c;uniform vec3 R,U,F,T;uniform vec3 S;uniform vec2 Pan; varying vec3 Cl; void main(){vec3 p=pos-T; gl_Position=vec4(dot(R,p)*S.x+Pan.x,dot(U,p)*S.y+Pan.y,dot(F,p)*S.z,1.0);Cl=c;}',
        ),
      );
      gl.attachShader(
        P,
        sh(
          gl.FRAGMENT_SHADER,
          'precision mediump float;varying vec3 Cl;void main(){gl_FragColor=vec4(Cl,1.0);}',
        ),
      );
      gl.linkProgram(P);
      if (!gl.getProgramParameter(P, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(P));
      gl.useProgram(P);
      V = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, V);
      for (const [i, n] of ['pos', 'c'].entries()) {
        let a = gl.getAttribLocation(P, n);
        gl.enableVertexAttribArray(a);
        gl.vertexAttribPointer(a, 3, gl.FLOAT, false, 24, i * 12);
      }
      ub = Object.fromEntries(
        ['R', 'U', 'F', 'T', 'S', 'Pan'].map((n) => [n, gl.getUniformLocation(P, n)]),
      );
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      TProg = gl.createProgram();
      gl.attachShader(
        TProg,
        sh(
          gl.VERTEX_SHADER,
          'attribute vec3 pos;attribute vec2 uv;attribute float shade;uniform vec3 R,U,F,T;uniform vec3 S;uniform vec2 Pan;uniform float inside;varying vec2 v;varying float l;void main(){vec3 p=pos-T;float depth=dot(F,p);float w=mix(1.0,depth,inside);float z=mix(depth*S.z,depth*1.0001-0.1,inside);gl_Position=vec4(dot(R,p)*S.x+Pan.x*w,dot(U,p)*S.y+Pan.y*w,z,w);v=uv;l=shade;}',
        ),
      );
      gl.attachShader(
        TProg,
        sh(
          gl.FRAGMENT_SHADER,
          'precision mediump float;varying vec2 v;varying float l;uniform sampler2D A;uniform float cut;void main(){vec4 t=texture2D(A,v);if(t.a<cut)discard;gl_FragColor=vec4(t.rgb*l,1.0);}',
        ),
      );
      gl.linkProgram(TProg);
      if (!gl.getProgramParameter(TProg, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(TProg));
      TLoc = Object.fromEntries(
        ['R', 'U', 'F', 'T', 'S', 'Pan', 'A', 'cut', 'inside'].map((n) => [
          n,
          gl.getUniformLocation(TProg, n),
        ]),
      );
      TAttr = ['pos', 'uv', 'shade'].map((n) => gl.getAttribLocation(TProg, n));
      TBuf = gl.createBuffer();
      TIndex = gl.createBuffer();
      TTex = gl.createTexture();
      const ii = new Uint16Array(16384 * 6);
      for (let i = 0; i < 16384; i++)
        ii.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, TIndex);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ii, gl.STATIC_DRAW);
      cv.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        gl = null;
        vanillaToken++;
        vanillaReady = false;
        vanillaKey = '';
        setMode(2);
        note('3D became unavailable. Section drawing still works. Reload this page to retry 3D.');
      });
    } catch (error) {
      gl = null;
      console.warn('Blockview 3D initialization failed:', error.message);
    }
  const ff = [
    [
      [1, 0, 0],
      [
        [1, 0, 0],
        [1, 1, 0],
        [1, 1, 1],
        [1, 0, 1],
      ],
      0.83,
    ],
    [
      [-1, 0, 0],
      [
        [0, 0, 1],
        [0, 1, 1],
        [0, 1, 0],
        [0, 0, 0],
      ],
      0.73,
    ],
    [
      [0, 1, 0],
      [
        [0, 1, 0],
        [0, 1, 1],
        [1, 1, 1],
        [1, 1, 0],
      ],
      1.08,
    ],
    [
      [0, -1, 0],
      [
        [1, 0, 0],
        [1, 0, 1],
        [0, 0, 1],
        [0, 0, 0],
      ],
      0.51,
    ],
    [
      [0, 0, 1],
      [
        [1, 0, 1],
        [1, 1, 1],
        [0, 1, 1],
        [0, 0, 1],
      ],
      0.91,
    ],
    [
      [0, 0, -1],
      [
        [0, 0, 0],
        [0, 1, 0],
        [1, 1, 0],
        [1, 0, 0],
      ],
      0.75,
    ],
  ];
  function camera() {
    const { width, height } = cv.getBoundingClientRect(),
      a = Math.max(0.12, width / Math.max(height, 1)),
      [yaw, pitch] = cam,
      G = viewRadius ?? Math.hypot(...m.dim) / 2;
    const eye = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
    const r = [Math.cos(yaw), 0, -Math.sin(yaw)],
      u = cross(eye, r);
    if (walkEye) {
      const lens = Math.min(1.32, 1.48 * a) * zoom;
      return { r, u, f: eye.map((k) => -k), a, G, t: walkEye, eye: walkEye, s: [lens / a, lens, 1] };
    }
    return {
      r,
      u,
      f: eye.map((k) => -k),
      a,
      G,
      t: viewCenter ?? m.dim.map((n) => n / 2),
      s: [
        zoom / (G * Math.max(1, a)),
        (zoom * Math.min(1, a)) / G,
        1 / (Math.hypot(...m.dim) / 2 + G + 2),
      ],
    };
  }
  function sizeCanvas(c) {
    const r = c.getBoundingClientRect(),
      dp = Math.min(window.devicePixelRatio || 1, 1.7),
      w = Math.max(1, Math.floor(r.width * dp)),
      h = Math.max(1, Math.floor(r.height * dp));
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    return { w, h };
  }
  function paintOutline(d = '', w = 1, h = 1) {
    outline.toggleAttribute('hidden', !d);
    if (!d) {
      delete outline.dataset.cell;
      return;
    }
    outline.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    outline.dataset.cell = picked.join(',');
    for (const path of outlinePaths) path.setAttribute('d', d);
  }
  function draw() {
    if (!m || topTab !== 0) return;
    if (mode === 2) {
      drawSection();
      return;
    }
    if (!gl || gl.isContextLost()) {
      paintOutline();
      return;
    }
    const { w, h } = sizeCanvas(cv),
      c = camera();
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.15, 0.205, 0.228, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!vanillaReady) {
      paintOutline();
      return;
    }
    gl.useProgram(TProg);
    gl.uniform1f(TLoc.inside, c.eye ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, TTex);
    gl.uniform1i(TLoc.A, 0);
    gl.uniform1f(TLoc.cut, Number($('tex-detail').value) === 16 ? 0.42 : 0.025);
    for (const [n, v] of [
      ['R', c.r],
      ['U', c.u],
      ['F', c.f],
      ['T', c.t],
      ['S', c.s],
    ])
      gl.uniform3fv(TLoc[n], v);
    gl.uniform2fv(TLoc.Pan, pan);
    gl.bindBuffer(gl.ARRAY_BUFFER, TBuf);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, TIndex);
    for (let q = 0; q < quads; q += 16384) {
      const base = q * 96;
      for (const [i, n, off] of [
        [0, 3, 0],
        [1, 2, 12],
        [2, 1, 20],
      ]) {
        gl.enableVertexAttribArray(TAttr[i]);
        gl.vertexAttribPointer(TAttr[i], n, gl.FLOAT, false, 24, base + off);
      }
      gl.drawElements(gl.TRIANGLES, Math.min(16384, quads - q) * 6, gl.UNSIGNED_SHORT, 0);
    }
    paintOutline(
      picked && occupied(...picked)
        ? meshPick.outline({
            cell: picked,
            cam: c,
            pan,
            width: w,
            height: h,
            limits,
            reach: Math.hypot(...m.dim) + c.G + 4,
          })
        : '',
      w,
      h,
    );
  }
  function enqueue() {
    if (!drawingReq) {
      drawingReq = true;
      requestAnimationFrame(() => {
        drawingReq = false;
        draw();
      });
    }
  }
  const drawRes = () => {
    enqueue();
    if (topTab === 1) patternDraw();
  };
  new ResizeObserver(drawRes).observe(cv.parentElement);
  function rebuild() {
    token = 0;
    if (!m) return;
    const list = new Uint32Array(baseNames.length),
      [w, h, d] = m.dim;
    let shown = 0;
    if (picked && (!occupied(...picked) || (mode === 2 && picked[ax] !== layer))) clearSelection();
    for (let i = 0; i < blocks.length; i++) {
      const j = blocks[i],
        x = j % w,
        l = (j - x) / w,
        z = l % d,
        y = (l - z) / d,
        id = m.grid[j];
      if (inside(x, y, z)) {
        list[groups[id]]++;
        if (focus < 0 || groups[id] === focus) shown++;
      }
    }
    if (topTab === 0 && gl && mode === 3 && !gl.isContextLost()) scheduleVanilla(shown);
    SCount = list;
    txt('viewcount', fmt(shown) + ' shown · ' + fmt(blocks.length) + ' total');
    materials();
    enqueue();
  }
  function toState(x) {
    const [raw, props] = x.replace(/\]$/, '').split('[');
    const name = raw.split(':').pop();
    const p = {};
    if (props)
      for (const q of props.split(',')) {
        const i = q.indexOf('=');
        if (i > 0) p[q.slice(0, i)] = q.slice(i + 1);
      }
    return { name, p };
  }
  function scheduleVanilla(shown, immediate = false) {
    const model = m,
      qs = limits.map((x) => [...x]),
      kind = Number($('tex-detail').value),
      key = [model.name, model.grid.length, qs.flat().join(','), focus, kind].join('|');
    if (key === vanillaKey) return;
    vanillaKey = key;
    const id = ++vanillaToken;
    vanillaReady = false;
    clearTimeout(vanillaTimer);
    if (!shown) {
      note('No blocks in this selection.');
      visibleError('No blocks match these cut planes and material filters.');
      enqueue();
      return;
    }
    visibleError('');
    if (localOnly && !localAssets) {
      note('Local assets only. Open Assets to choose a Java 1.21.11 client.');
      visibleError('Choose a local client in Assets for 3D, or use the section drawing.');
      enqueue();
      return;
    }
    note('Loading official Java 1.21.11 models and textures…');
    vanillaTimer = setTimeout(
      async () => {
        try {
          if (topTab !== 0 || mode !== 3 || id !== vanillaToken) {
            if (id === vanillaToken) vanillaKey = '';
            return;
          }
          if (!window.WorkbenchVanilla) throw Error('The vanilla renderer did not load.');
          const selFocus = Number(key.split('|').at(-2)),
            palette = model.palette.map(toState),
            dims = model.dim,
            [w, h, d] = dims,
            refs = blocks,
            geoGroup = groups;
          const ok = (x, y, z) =>
            x >= qs[0][0] &&
            x <= qs[0][1] &&
            y >= qs[1][0] &&
            y <= qs[1][1] &&
            z >= qs[2][0] &&
            z <= qs[2][1];
          const frames = new Map();
          if (selFocus < 0)
            for (const f of model.frames || []) {
              if (!ok(f.x, f.y, f.z)) continue;
              const id = palette.push({ name: f.name, p: { map: 'false' }, frame: f }) - 1;
              frames.set(f.index, { id, ...f });
            }
          const each = (fn) => {
            for (const j of refs) {
              const x = j % w,
                k = (j - x) / w,
                z = k % d,
                y = (k - z) / d,
                i = model.grid[j];
              if (ok(x, y, z) && (selFocus < 0 || geoGroup[i] === selFocus)) fn(x, y, z, i, null);
            }
            for (const f of frames.values()) fn(f.x, f.y, f.z, f.id, null);
          };
          const used = new Set();
          each((x, y, z, i) => used.add(i));
          const idAt = (x, y, z) => {
            if (!ok(x, y, z)) return 0;
            const index = (y * d + z) * w + x,
              i = model.grid[index];
            return i > 0 && (selFocus < 0 || geoGroup[i] === selFocus) ? i : frames.get(index)?.id || 0;
          };
          let opaque = new Set();
          const scene = {
            palette,
            used: [...used],
            bounds: dims,
            each,
            idAt,
            setOccluders(ids) {
              opaque = ids;
            },
            obscured(x, y, z) {
              return opaque.has(idAt(x, y, z));
            },
          };
          vanillaProvider ??= WorkbenchVanilla.load(localAssets);
          const at = await vanillaProvider;
          if (id !== vanillaToken || model !== m || mode !== 3) {
            if (id === vanillaToken) vanillaKey = '';
            return;
          }
          const v = await WorkbenchVanilla.bake(scene, kind, at);
          if (id !== vanillaToken || model !== m || mode !== 3) {
            if (id === vanillaToken) vanillaKey = '';
            return;
          }
          gl.bindBuffer(gl.ARRAY_BUFFER, TBuf);
          gl.bufferData(gl.ARRAY_BUFFER, v.verts, gl.STATIC_DRAW);
          gl.bindTexture(gl.TEXTURE_2D, TTex);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v.canvas);
          if (gl.getError() !== gl.NO_ERROR)
            throw Error('This device ran out of memory for the selected 3D area.');
          const size = v.canvas.width;
          meshPick = WorkbenchPick.create({
            models: v.models,
            idAt,
            obscured: scene.obscured,
            atlas: v.canvas.getContext('2d').getImageData(0, 0, size, size).data,
            size,
            cut: kind === 16 ? 0.42 : 0.025,
          });
          quads = v.verts.length / 24;
          vanillaReady = true;
          visibleError('');
          note('Vanilla Java 1.21.11 · ' + kind + ' × ' + kind + ' textures · ' + fmt(quads) + ' faces');
          enqueue();
        } catch (e) {
          if (id !== vanillaToken) return;
          vanillaProvider = null;
          WorkbenchVanilla.reset();
          vanillaKey = '';
          note('3D could not load.');
          visibleError(e.message + ' Retry under Assets, choose a local client, or use a section.');
        }
      },
      immediate ? 0 : 100,
    );
  }
  function loadAssets(file) {
    localAssets = file;
    vanillaProvider = null;
    vanillaKey = '';
    vanillaToken++;
    WorkbenchVanilla.reset();
    $('assets-panel').open = false;
    assetMode();
    if (m) setMode(3);
  }
  $('local-mode').onchange = (event) => {
    localOnly = event.target.checked;
    const url = new URL(location.href);
    if (localOnly) url.searchParams.set('assets', 'local');
    else url.searchParams.delete('assets');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
    assetMode();
    vanillaKey = '';
    vanillaToken++;
    WorkbenchVanilla.reset();
    vanillaProvider = null;
    if (localOnly && !localAssets && m) setMode(2);
    if (!localOnly && m) setMode(3);
  };
  $('retry-assets').onclick = () => {
    if (!localOnly) loadAssets(null);
  };
  $('client-file').onchange = (e) => {
    const file = e.target.files[0];
    if (file) loadAssets(file);
    e.target.value = '';
  };
  $('tex-detail').onchange = () => {
    vanillaKey = '';
    schedule();
  };
  let SCount = new Uint32Array(0);
  function schedule() {
    cancelAnimationFrame(token);
    token = requestAnimationFrame(rebuild);
  }
  function updateMode() {
    cv.hidden = mode !== 3;
    dr.hidden = mode !== 2;
    $('mode3').setAttribute('aria-pressed', mode === 3);
    $('mode2').setAttribute('aria-pressed', mode === 2);
    txt('stamp', mode === 3 ? (walkEye ? '3D · INTERIOR' : '3D · ORBIT') : coords[ax] + ' · SECTION');
    if (picked && mode === 2 && picked[ax] !== layer) clearSelection();
  }
  function setMode(n) {
    if (n !== mode) {
      if (n === 2 && !vanillaReady) {
        vanillaToken++;
        cancelAnimationFrame(token);
        clearTimeout(vanillaTimer);
        vanillaKey = '';
      }
      if (n === 2) visibleError('');
    }
    if (n === 3 && (!gl || gl.isContextLost())) {
      visibleError('3D unavailable on this device. Section drawings are available.');
      n = 2;
    }
    mode = n;
    updateMode();
    schedule();
  }
  $('mode3').onclick = () => {
    if (walkEye) reset();
    setMode(3);
  };
  $('mode2').onclick = () => setMode(2);
  function buildAxes() {
    const root = $('axes');
    root.textContent = '';
    for (let i = 0; i < 3; i++) {
      let row = document.createElement('div');
      row.className = 'axis';
      let title = document.createElement('strong');
      title.textContent = coords[i];
      row.append(title);
      for (let s = 0; s < 2; s++) {
        const ctl = document.createElement('div');
        ctl.className = 'axis-bound';
        const label = document.createElement('label');
        label.textContent = s ? 'Max' : 'Min';
        label.htmlFor = 'ax' + i + s + 'number';
        ctl.append(label);
        for (const type of ['range', 'number']) {
          const e = document.createElement('input');
          e.type = type;
          e.min = m.origin[i];
          e.max = m.origin[i] + m.dim[i] - 1;
          e.step = 1;
          e.id = 'ax' + i + s + type;
          e.value = bounded(limits[i][s], i);
          e.setAttribute(
            'aria-label',
            coords[i] + (s ? ' maximum' : ' minimum') + (type === 'range' ? ' slider' : ''),
          );
          const change = () => {
            if (e.value === '' || !Number.isFinite(e.valueAsNumber)) {
              syncCuts();
              return;
            }
            cut(i, s, e.valueAsNumber - m.origin[i]);
          };
          if (type === 'range') e.oninput = change;
          else {
            e.onchange = change;
            e.onkeydown = (key) => {
              if (key.key === 'Enter') {
                key.preventDefault();
                e.blur();
              }
            };
          }
          ctl.append(e);
        }
        row.append(ctl);
      }
      root.append(row);
    }
  }
  function syncCuts() {
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 2; j++)
        for (const k of ['range', 'number']) $('ax' + i + j + k).value = bounded(limits[i][j], i);
  }
  function updateCutState() {
    if (picked && (!inside(...picked) || (mode === 2 && picked[ax] !== layer))) clearSelection();
    syncCuts();
    showLayer();
    schedule();
  }
  function cut(i, s, n) {
    let [l, h] = limits[i];
    isolatedCuts[i] = null;
    sectionZoom = 1;
    sectionPan = [0, 0];
    n = clamp(Math.round(n), 0, m.dim[i] - 1);
    limits[i][s] = n;
    if (!s && n > h) limits[i][1] = n;
    if (s && n < l) limits[i][0] = n;
    if (i === ax) layer = clamp(layer, limits[i][0], limits[i][1]);
    updateCutState();
  }
  function clearCuts() {
    clearSelection();
    isolatedCuts = [];
    sectionZoom = 1;
    sectionPan = [0, 0];
    limits = m.dim.map((v) => [0, v - 1]);
    updateCutState();
  }
  $('clearCuts').onclick = clearCuts;
  const planar = () => (ax === 1 ? [0, 2] : ax === 0 ? [2, 1] : [0, 1]);
  function showLayer() {
    txt('layerValue', coords[ax] + ' ' + bounded(layer, ax));
    const [lo, hi] = limits[ax],
      isolated = Boolean(isolatedCuts[ax]);
    $('layerDown').disabled = layer <= lo;
    $('layerUp').disabled = layer >= hi;
    txt('layerOnly', isolated ? 'Restore ' + coords[ax] + ' range' : 'Isolate ' + coords[ax] + ' layer');
    $('layerOnly').disabled = !isolated && lo === hi;
  }
  function changeLayer(n, view = true) {
    layer = clamp(n, limits[ax][0], limits[ax][1]);
    showLayer();
    if (picked && picked[ax] !== layer) clearSelection();
    if (view && mode !== 2) setMode(2);
    else enqueue();
  }
  $('layerAxis').onchange = (e) => {
    ax = Number(e.target.value);
    sectionZoom = 1;
    sectionPan = [0, 0];
    layer = Math.floor((limits[ax][0] + limits[ax][1]) / 2);
    updateMode();
    changeLayer(layer);
  };
  $('layerDown').onclick = () => changeLayer(layer - 1);
  $('layerUp').onclick = () => changeLayer(layer + 1);
  $('layerOnly').onclick = () => {
    if (isolatedCuts[ax]) {
      limits[ax] = isolatedCuts[ax];
      isolatedCuts[ax] = null;
    } else {
      if (limits[ax][0] === limits[ax][1]) return;
      isolatedCuts[ax] = [...limits[ax]];
      limits[ax] = [layer, layer];
    }
    updateCutState();
  };
  function scrollToControl(id) {
    const elt = $(id);
    elt.scrollIntoView({ block: 'start' });
    elt.focus({ preventScroll: true });
  }
  $('jump-cuts').onclick = () => scrollToControl('cut-heading');
  $('jump-view').onclick = () => scrollToControl(mode === 2 ? 'drawing' : 'model');
  function drawSection() {
    const { w, h } = sizeCanvas(dr);
    renderSection(dr, w, h, true);
  }
  function renderSection(can, w, h, active = false) {
    const d = can.getContext('2d'),
      [i, j] = planar(),
      [i0, i1] = limits[i],
      [j0, j1] = limits[j],
      p = i1 - i0 + 1,
      q = j1 - j0 + 1;
    d.fillStyle = '#24333b';
    d.fillRect(0, 0, w, h);
    const margin = Math.min(23, w * 0.13, h * 0.13),
      z = active ? sectionZoom : 1,
      cell = Math.min((w - 2 * margin) / p, (h - 2 * margin) / q) * z,
      sx = (w - p * cell) / 2 + (active ? sectionPan[0] * w : 0),
      sy = (h - q * cell) / 2 + (active ? sectionPan[1] * h : 0),
      flip = ax !== 1;
    const geometry = { sx, sy, cell, i, j, p, q, flip, w, h, i0, j0, j1 };
    if (active) {
      drawRect = geometry;
      txt(
        'stamp',
        coords[ax] +
          ' · SECTION' +
          (sectionZoom > 1.001 ? ' · ' + Math.round(sectionZoom * 100) + '%' : ''),
      );
    }
    d.fillStyle = '#2b3c43';
    d.fillRect(sx, sy, p * cell, q * cell);
    const px0 = clamp(Math.floor(-sx / cell), 0, p),
      px1 = clamp(Math.ceil((w - sx) / cell), 0, p),
      pz0 = clamp(Math.floor(-sy / cell), 0, q),
      pz1 = clamp(Math.ceil((h - sy) / cell), 0, q);
    const pos = [0, 0, 0];
    pos[ax] = layer;
    for (let b = pz0; b < pz1; b++)
      for (let a = px0; a < px1; a++) {
        pos[i] = i0 + a;
        pos[j] = flip ? j1 - b : j0 + b;
        const k = get(...pos),
          x = sx + a * cell,
          y = sy + b * cell;
        if (isVisible(k, ...pos)) {
          d.fillStyle = colorCSS(cols[k]);
          d.fillRect(x, y, cell, cell);
        }
        if (cell > 4) {
          d.strokeStyle = '#14212866';
          d.strokeRect(x + 0.5, y + 0.5, cell, cell);
        }
      }
    d.strokeStyle = '#9eaaa7';
    d.strokeRect(sx + 0.5, sy + 0.5, p * cell, q * cell);
    d.fillStyle = '#e9f2f2';
    d.font = '12px monospace';
    d.fillText(coords[i] + ' →', sx, sy - 8);
    d.fillText(coords[j] + (flip ? ' ↑' : ' ↓'), sx, sy + q * cell + 18);
    const path =
      picked && occupied(...picked) ? WorkbenchOutline.section(picked, layer, ax, geometry) : '';
    if (active) paintOutline(path, w, h);
    else if (path) {
      const highlight = new Path2D(path);
      d.lineWidth = 5;
      d.strokeStyle = '#101010';
      d.stroke(highlight);
      d.lineWidth = 2;
      d.strokeStyle = '#f4f4f4';
      d.stroke(highlight);
    }
  }
  const dl = (name, data) => {
    const a = document.createElement('a');
    a.download = name;
    a.href = URL.createObjectURL(data);
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4500);
  };
  const png = (can, name) =>
    can.toBlob((b) => {
      if (b) dl(name, b);
    });
  const safe = () =>
    m.name
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .slice(0, 60) || 'build';
  $('capture').onclick = () => {
    if (mode === 3) {
      if (!vanillaReady) {
        note('Wait until the 3D view finishes loading, or export a section.');
        return;
      }
      draw();
      png(cv, safe() + '-view.png');
    } else $('layerPNG').click();
  };
  $('layerPNG').onclick = () => {
    const c = document.createElement('canvas'),
      [i, j] = planar();
    c.width = clamp((m.dim[i] + 4) * 16, 620, 2400);
    c.height = clamp((m.dim[j] + 4) * 16, 530, 2400);
    renderSection(c, c.width, c.height);
    png(c, safe() + '-' + coords[ax] + bounded(layer, ax) + '.png');
  };
  function clearSelection() {
    picked = null;
    paintOutline();
    $('copy').disabled = true;
    txt('selection', 'Tap a block in either view.');
  }
  function hit(p) {
    const id = p && get(...p),
      frame = p && decoration(...p);
    picked = id || frame ? p : null;
    $('copy').disabled = !picked;
    if (!picked) {
      clearSelection();
      enqueue();
      return;
    }
    const q = p.map((v, i) => bounded(v, i)),
      r = $('selection');
    r.textContent = '';
    let name = document.createElement('strong');
    name.textContent = frame
      ? clean(frame.name) + (frame.item ? ' · ' + clean(frame.item) : '')
      : clean(m.palette[id]);
    let info = document.createElement('div');
    info.textContent = q.map((v, i) => coords[i] + ' ' + v).join('  ·  ');
    r.append(name, info);
    let props = frame ? [null, 'Entity, facing=' + frame.facing] : m.palette[id].match(/\[(.*)\]/);
    if (props) {
      let e = document.createElement('small');
      e.textContent = props[1].replaceAll(',', ', ');
      r.append(e);
    }
    enqueue();
  }
  $('clearPick').onclick = () => hit(null);
  async function copyText(x) {
    try {
      await navigator.clipboard.writeText(x);
      note('Copied coordinates.');
    } catch {
      note('Coordinates: ' + x);
    }
  }
  $('copy').onclick = () => {
    if (picked && occupied(...picked) && (mode !== 2 || picked[ax] === layer))
      copyText(picked.map((v, i) => bounded(v, i)).join(' '));
  };
  dr.onclick = (e) => {
    if (!drawRect || skipSectionClick) return;
    const b = dr.getBoundingClientRect(),
      g = drawRect,
      x = ((e.clientX - b.left) * g.w) / b.width,
      y = ((e.clientY - b.top) * g.h) / b.height;
    if (g.cell < 1) {
      note('Zoom in to pick an individual block.');
      return;
    }
    const a = Math.floor((x - g.sx) / g.cell),
      q = Math.floor((y - g.sy) / g.cell);
    if (a < 0 || a >= g.p || q < 0 || q >= g.q) return hit(null);
    const xyz = [0, 0, 0];
    xyz[ax] = layer;
    xyz[g.i] = g.i0 + a;
    xyz[g.j] = g.flip ? g.j1 - q : g.j0 + q;
    hit(isVisible(get(...xyz), ...xyz) ? xyz : null);
  };
  function pick3(e) {
    if (!vanillaReady || !meshPick) return;
    const c = camera(),
      box = cv.getBoundingClientRect(),
      x = (2 * (e.clientX - box.left)) / box.width - 1,
      y = 1 - (2 * (e.clientY - box.top)) / box.height;
    const reach = Math.hypot(...m.dim) + c.G + 4;
    const { o, d } = WorkbenchPick.ray(c, pan, x, y, reach);
    hit(meshPick.first(o, d, limits, 2 * reach)?.cell || null);
  }
  const drawingPointers = new Map();
  let drawingStart = null,
    skipSectionClick = false;
  dr.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    dr.setPointerCapture(e.pointerId);
    if (!drawingPointers.size) {
      drawingStart = [e.clientX, e.clientY, ...sectionPan];
      skipSectionClick = false;
    } else skipSectionClick = true;
    drawingPointers.set(e.pointerId, [e.clientX, e.clientY]);
  });
  dr.addEventListener('pointermove', (e) => {
    const last = drawingPointers.get(e.pointerId);
    if (!last) return;
    const [x, y] = [e.clientX, e.clientY],
      dx = x - last[0],
      dy = y - last[1],
      r = dr.getBoundingClientRect();
    if (drawingPointers.size >= 2) {
      const other = [...drawingPointers].find(([id]) => id !== e.pointerId)[1],
        before = Math.max(2, Math.hypot(last[0] - other[0], last[1] - other[1])),
        after = Math.max(2, Math.hypot(x - other[0], y - other[1]));
      sectionZoom = clamp((sectionZoom * after) / before, 1, 48);
      sectionPan[0] += dx / (2 * r.width);
      sectionPan[1] += dy / (2 * r.height);
      enqueue();
    } else if (Math.hypot(x - drawingStart[0], y - drawingStart[1]) > 5 || skipSectionClick) {
      skipSectionClick = true;
      sectionPan = [
        drawingStart[2] + (x - drawingStart[0]) / r.width,
        drawingStart[3] + (y - drawingStart[1]) / r.height,
      ];
      enqueue();
    }
    drawingPointers.set(e.pointerId, [x, y]);
  });
  function drawingEnd(e) {
    drawingPointers.delete(e.pointerId);
    drawingStart =
      drawingPointers.size === 1 ? [...drawingPointers.values().next().value, ...sectionPan] : null;
  }
  dr.addEventListener('pointerup', drawingEnd);
  dr.addEventListener('pointercancel', drawingEnd);
  dr.addEventListener('lostpointercapture', (e) => {
    if (drawingPointers.has(e.pointerId)) drawingEnd(e);
  });
  dr.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zf(Math.exp(-e.deltaY * 0.0014));
    },
    { passive: false },
  );
  dr.onkeydown = (e) => {
    if (e.key === '+' || e.key === '=') zf(1.2);
    else if (e.key === '-') zf(1 / 1.2);
    else if (e.key === 'PageUp' || e.key === 'PageDown')
      changeLayer(layer + (e.key === 'PageUp' ? 1 : -1), false);
    else if (e.key === 'Home') {
      sectionZoom = 1;
      sectionPan = [0, 0];
      enqueue();
    } else if (e.key.startsWith('Arrow')) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
        sectionPan[0] += e.key === 'ArrowLeft' ? 0.06 : -0.06;
      else sectionPan[1] += e.key === 'ArrowUp' ? 0.06 : -0.06;
      enqueue();
    } else return;
    e.preventDefault();
  };
  const ptr = new Map();
  let down = null,
    gesture = false;
  cv.onpointerdown = (e) => {
    cv.setPointerCapture(e.pointerId);
    ptr.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptr.size === 1) {
      down = [e.clientX, e.clientY];
      gesture = false;
    } else gesture = true;
  };
  cv.onpointermove = (e) => {
    const old = ptr.get(e.pointerId);
    if (!old) return;
    const dx = e.clientX - old[0],
      dy = e.clientY - old[1],
      q = [e.clientX, e.clientY];
    if (ptr.size >= 2) {
      const other = [...ptr].find((x) => x[0] !== e.pointerId)[1];
      zoom = clamp(
        (zoom * Math.max(2, Math.hypot(q[0] - other[0], q[1] - other[1]))) /
          Math.max(2, Math.hypot(old[0] - other[0], old[1] - other[1])),
        0.22,
        12,
      );
      let b = cv.getBoundingClientRect();
      pan[0] += dx / b.width;
      pan[1] -= dy / b.height;
    } else if (Math.hypot(q[0] - down[0], q[1] - down[1]) > 5 || gesture) {
      gesture = true;
      if (e.shiftKey || e.buttons === 2) {
        const b = cv.getBoundingClientRect();
        pan[0] += (2 * dx) / b.width;
        pan[1] -= (2 * dy) / b.height;
      } else {
        cam[0] -= dx * 0.008;
        cam[1] = clamp(cam[1] + dy * 0.007, -1.38, 1.51);
      }
    }
    ptr.set(e.pointerId, q);
    enqueue();
  };
  cv.oncontextmenu = (e) => e.preventDefault();
  cv.onpointerup = (e) => {
    const was = ptr.has(e.pointerId);
    ptr.delete(e.pointerId);
    if (was && !gesture && e.button === 0) pick3(e);
  };
  cv.onpointercancel = (e) => ptr.delete(e.pointerId);
  function zf(n) {
    if (mode === 2) sectionZoom = clamp(sectionZoom * n, 1, 48);
    else zoom = clamp(zoom * n, 0.22, 12);
    enqueue();
  }
  $('zoomin').onclick = () => zf(1.23);
  $('zoomout').onclick = () => zf(1 / 1.23);
  cv.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zf(Math.exp(-e.deltaY * 0.0014));
    },
    { passive: false },
  );
  cv.onkeydown = (e) => {
    let used = true;
    if (e.key === 'ArrowLeft') cam[0] -= 0.125;
    else if (e.key === 'ArrowRight') cam[0] += 0.125;
    else if (e.key === 'ArrowUp') cam[1] = clamp(cam[1] + 0.09, -1.38, 1.51);
    else if (e.key === 'ArrowDown') cam[1] = clamp(cam[1] - 0.09, -1.38, 1.51);
    else if (e.key === '+' || e.key === '=') zf(1.2);
    else if (e.key === '-') zf(1 / 1.2);
    else used = false;
    if (used) {
      e.preventDefault();
      enqueue();
    }
  };
  function fit3() {
    walkEye = null;
    viewCenter = limits.map(([lo, hi]) => (lo + hi + 1) / 2);
    viewRadius = Math.max(1, Math.hypot(...limits.map(([lo, hi]) => hi - lo + 1)) / 2);
    zoom = 0.89;
    pan = [0, 0];
  }
  function reset() {
    cam = [0.73, 0.62];
    fit3();
    sectionZoom = 1;
    sectionPan = [0, 0];
    enqueue();
  }
  function frame({ bounds, angles = [0.73, 0.62], eye = null, scale = 0.89, drawing = null } = {}) {
    if (!m) return;
    const ranges = bounds || m.dim.map((n) => [0, n - 1]);
    if (
      !Array.isArray(ranges) ||
      ranges.length !== 3 ||
      ranges.some(
        (r, i) =>
          !Array.isArray(r) ||
          r.length !== 2 ||
          !r.every(Number.isInteger) ||
          r[0] < 0 ||
          r[1] < r[0] ||
          r[1] >= m.dim[i],
      )
    )
      throw Error('View lies outside the schematic.');
    if (eye && (!Array.isArray(eye) || eye.length !== 3 || !eye.every(Number.isFinite)))
      throw Error('Invalid interior viewpoint.');
    if (
      !Array.isArray(angles) ||
      angles.length !== 2 ||
      !angles.every(Number.isFinite) ||
      !Number.isFinite(scale)
    )
      throw Error('Invalid camera settings.');
    clearSelection();
    focus = -1;
    $('unfocus').hidden = true;
    isolatedCuts = [];
    limits = ranges.map((r) => r.slice());
    reset();
    cam = angles.slice();
    walkEye = eye?.slice() || null;
    zoom = clamp(scale, 0.22, 12);
    ax = drawing?.axis ?? 1;
    $('layerAxis').value = String(ax);
    layer = clamp(drawing?.layer ?? Math.floor((limits[ax][0] + limits[ax][1]) / 2), ...limits[ax]);
    updateCutState();
    openTab(0);
    setMode(drawing ? 2 : 3);
  }
  $('reset').onclick = () => {
    clearSelection();
    if (mode === 2) {
      sectionZoom = 1;
      sectionPan = [0, 0];
    } else {
      fit3();
      updateMode();
    }
    enqueue();
  };
  $('top').onclick = () => {
    cam = [0, 1.54];
    fit3();
    setMode(3);
  };
  $('front').onclick = () => {
    cam = [0, 0.08];
    fit3();
    setMode(3);
  };
  function materials() {
    const search = $('searchMaterials').value.trim().toLowerCase(),
      counts = $('sectionCounts').checked ? SCount : all;
    const rows = baseNames
      .map((n, i) => [n, i, counts[i] ?? 0])
      .filter((x) => x[2] && clean(x[0]).toLowerCase().includes(search))
      .sort((a, b) => b[2] - a[2] || a[0].localeCompare(b[0]));
    const root = $('materials');
    root.textContent = '';
    for (const [n, i, c] of rows) {
      const tr = document.createElement('tr'),
        td = document.createElement('td'),
        b = document.createElement('button'),
        sw = document.createElement('span');
      b.className = 'materialrow';
      sw.className = 'swatch';
      sw.style.background = colorCSS(C.color(n));
      b.append(sw, document.createTextNode(clean(n)));
      b.title = 'Focus ' + clean(n);
      b.setAttribute('aria-pressed', focus === i);
      b.onclick = () => {
        focus = focus === i ? -1 : i;
        $('unfocus').hidden = focus < 0;
        schedule();
      };
      td.append(b);
      const val = document.createElement('td');
      val.textContent = fmt(c);
      tr.append(td, val);
      root.append(tr);
    }
  }
  $('searchMaterials').oninput = materials;
  $('sectionCounts').onchange = materials;
  $('unfocus').onclick = () => {
    focus = -1;
    $('unfocus').hidden = true;
    schedule();
  };
  const csv = (rows) =>
    rows
      .map((r) =>
        r
          .map(
            (x) =>
              '"' +
              (typeof x === 'string' && /^[\s]*[=+@-]/.test(x) ? "'" + x : String(x)).replaceAll(
                '"',
                '""',
              ) +
              '"',
          )
          .join(','),
      )
      .join('\n');
  $('exportCSV').onclick = () => {
    const a = $('sectionCounts').checked ? SCount : all;
    dl(
      safe() + '-materials.csv',
      new Blob(
        [
          csv([
            ['block', 'count', 'full_stacks', 'remainder'],
            ...baseNames.map((n, i) => [n, a[i], Math.floor(a[i] / 64), a[i] % 64]).filter((n) => n[1]),
          ]),
        ],
        { type: 'text/csv' },
      ),
    );
  };
  function setBuild(model, isDemo = false, { library = false, linked = false } = {}) {
    vanillaKey = '';
    vanillaToken++;
    m = model;
    frameMap = new Map((model.frames || []).map((f) => [f.index, f]));
    const ids = new Map();
    baseNames = [];
    groups = m.palette.map((s) => {
      const n = s.split('[')[0];
      if (!ids.has(n)) {
        ids.set(n, ids.size);
        baseNames.push(n);
      }
      return ids.get(n);
    });
    cols = m.palette.map((s) => C.color(s.split('[')[0]));
    all = new Uint32Array(baseNames.length);
    let tmp = [],
      sig = 2166136261;
    for (let i = 0; i < m.grid.length; i++) {
      let id = m.grid[i];
      if (id && m.palette[id]) {
        tmp.push(i);
        all[groups[id]]++;
        sig = Math.imul(sig ^ (i * 31 + id), 16777619);
      }
    }
    blocks = Uint32Array.from(tmp);
    modelFingerprint = (sig >>> 0).toString(36);
    isolatedCuts = [];
    if (!blocks.length) throw Error('No renderable blocks found in this file.');
    if (!linked) {
      linkedCopy = null;
      previewState('');
    }
    if (!library) savedLibrary?.clearSelection();
    limits = m.dim.map((v) => [0, v - 1]);
    focus = -1;
    $('unfocus').hidden = true;
    clearSelection();
    layer = isDemo ? 6 : Math.floor(m.dim[1] / 2);
    ax = 1;
    $('layerAxis').value = '1';
    restore.hidden = !hasView();
    txt('title', m.name);
    txt(
      'sub',
      isDemo
        ? 'Demo schematic · ' + m.dim.join(' × ') + ' blocks'
        : 'Schematic · ' + m.dim.join(' × ') + ' blocks',
    );
    txt('dims', m.dim.join(' × ') + ' blocks');
    buildAxes();
    showLayer();
    reset();
    setMode(localOnly && !localAssets ? 2 : 3);
    note(
      localOnly && !localAssets
        ? 'Local only. Choose a client in Assets to enable 3D.'
        : 'Files stay on this device.',
    );
    document.dispatchEvent(new Event('workbench-model'));
  }
  function openStandalone(model, isDemo = false) {
    workId++;
    $('open').disabled = false;
    setBuild(model, isDemo);
  }
  $('open').onclick = () => $('file').click();
  $('sample').onclick = () => {
    openStandalone(C.sample(), true);
    openTab(0);
  };
  const exactURL = (id) =>
    'exact-review/index.html?id=' +
    encodeURIComponent(id) +
    (localOnly || localAssets ? '&assets=local' : '');
  const savedLibrary = window.WorkbenchSavedUI?.mount($('saved-builds'), {
    open: (file, record) => importFile(file, { remember: false, record }),
  });
  function requireOccupied(model) {
    if (!model.grid.some((id) => id > 0)) throw Error('No renderable blocks found.');
  }
  function previewState(state, message = '', canSave = false) {
    const panel = $('link-preview'),
      empty = state === 'loading' || state === 'error';
    panel.hidden = !state;
    panel.dataset.state = state;
    panel.closest('main').classList.toggle('awaiting-build', empty);
    txt('link-status', message);
    $('link-save').hidden = !canSave;
    $('link-save').disabled = false;
    if (empty) {
      txt('title', state === 'loading' ? 'Opening private build…' : 'Private build could not open');
      txt('sub', 'Use the full shared link, open a schematic, or choose Demo.');
    }
  }
  async function openLinked(hash) {
    const id = ++workId;
    linkedCopy = null;
    $('open').disabled = false;
    previewState('loading', 'Unlocking the linked schematic in this browser…');
    try {
      if (!hash.startsWith('#view='))
        throw Error('The private part of this link is missing. Ask for the complete link.');
      const raw = await BlockviewLink.open(hash);
      if (id !== workId) return;
      if (!raw) throw Error('This build link could not be opened.');
      const { model, extension } = await C.loadLinked(raw);
      if (id !== workId) return;
      requireOccupied(model);
      setBuild(model, false, { linked: true });
      linkedCopy = { raw, model, extension };
      openTab(0);
      previewState(
        'ready',
        'Private link opened. The build is not in this browser’s Saved builds.',
        true,
      );
    } catch (e) {
      if (id === workId) previewState('error', e.message || 'The linked build could not be opened.');
    }
  }
  $('link-save').onclick = async () => {
    const source = linkedCopy;
    if (!source) return;
    const { raw, model, extension } = source,
      isCurrent = () => linkedCopy === source;
    $('link-save').disabled = true;
    txt('link-status', 'Saving on this device…');
    const name =
      model.name
        .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ')
        .trim()
        .slice(0, 120) || 'Linked build';
    try {
      const found = await savedLibrary?.remember(raw, model.name, {
        filename: name + '.' + extension,
        isCurrent,
      });
      if (isCurrent())
        previewState(
          'ready',
          found
            ? 'Saved in this browser.'
            : 'Could not save locally. You can still inspect the linked build.',
          !found,
        );
    } catch {
      if (isCurrent())
        previewState('ready', 'Could not save locally. You can still inspect the linked build.', true);
    }
  };
  async function importFile(file, { remember = true, record = null } = {}) {
    if (!file) return false;
    const id = ++workId;
    note('Reading ' + file.name + '…');
    $('open').disabled = true;
    try {
      if (await WorkbenchSavedBuilds.isExact(file)) {
        if (file.size > WorkbenchSavedBuilds.DEFAULTS.maxFileBytes)
          throw Error('This exact scene exceeds the local library file limit.');
        const source = await BlockviewExact.openLocal(file);
        if (!source) throw Error('This exact Blockview file could not be read.');
        if (id !== workId) return false;
        if (
          remember &&
          !(await BlockviewExact.checkLocalSections(
            source,
            () => id === workId,
            (done, total) => {
              if (done === 1 || done === total || done % 8 === 0)
                note('Checking build sections: ' + done + ' / ' + total + '…');
            },
          ))
        )
          return false;
        const e = remember
          ? await savedLibrary?.remember(file, source.manifest.name, {
              format: 'BVT3',
              isCurrent: () => id === workId,
            })
          : record;
        if (!e?.id) throw Error('The detailed build must be saved locally before opening its preview.');
        if (id !== workId) return false;
        location.assign(exactURL(e.id));
        return true;
      }
      const model = await C.load(file);
      if (id !== workId) return false;
      requireOccupied(model);
      setBuild(model, false, { library: !remember });
      openTab(0);
      if (remember) void savedLibrary?.remember(file, model.name, { isCurrent: () => id === workId });
      return true;
    } catch (e) {
      if (id === workId) {
        if ($('link-preview').dataset.state === 'loading' || $('link-preview').dataset.state === 'error')
          previewState('error', 'The local file could not open. ' + e.message);
        else {
          note(e.message);
          visibleError(e.message);
          openTab(0);
        }
      }
      return false;
    } finally {
      if (id === workId) $('open').disabled = false;
      $('file').value = '';
    }
  }
  $('file').onchange = (e) => importFile(e.target.files?.[0]);
  cv.parentElement.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  cv.parentElement.addEventListener('drop', (e) => {
    e.preventDefault();
    importFile(e.dataTransfer.files?.[0]);
  });
  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input,textarea,select') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.toLowerCase() === 'o') $('open').click();
  });
  function viewId() {
    return (
      'blockview-workbench:' +
      m.name +
      ':' +
      m.dim.join('x') +
      ':' +
      m.origin.join(',') +
      ':' +
      modelFingerprint
    );
  }
  $('save-camera').onclick = () => {
    try {
      localStorage.setItem(
        viewId(),
        JSON.stringify({
          cam,
          pan,
          zoom,
          limits,
          mode,
          layer,
          ax,
          viewCenter,
          viewRadius,
          sectionZoom,
          sectionPan,
          walkEye,
        }),
      );
      note('View saved on this device.');
      $('restore').hidden = false;
    } catch {
      note('Local storage is unavailable.');
    }
  };
  const restore = document.createElement('button');
  restore.hidden = true;
  restore.id = 'restore';
  restore.textContent = 'Restore view';
  $('save-camera').after(restore);
  restore.onclick = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(viewId()));
      if (!saved) {
        note('No saved view for this build.');
        return;
      }
      if (
        !Array.isArray(saved.limits) ||
        saved.limits.length !== 3 ||
        !saved.limits.every(
          (o, i) =>
            Array.isArray(o) &&
            o.length === 2 &&
            o.every(Number.isInteger) &&
            o[0] >= 0 &&
            o[1] < m.dim[i] &&
            o[0] <= o[1],
        ) ||
        ![0, 1, 2].includes(saved.ax) ||
        ![2, 3].includes(saved.mode) ||
        !Number.isInteger(saved.layer) ||
        saved.layer < saved.limits[saved.ax][0] ||
        saved.layer > saved.limits[saved.ax][1] ||
        ![saved.cam, saved.pan, saved.sectionPan].every(
          (x) => Array.isArray(x) && x.length === 2 && x.every(Number.isFinite),
        ) ||
        !Array.isArray(saved.viewCenter) ||
        saved.viewCenter.length !== 3 ||
        !saved.viewCenter.every(Number.isFinite) ||
        ![saved.zoom, saved.sectionZoom, saved.viewRadius].every((x) => Number.isFinite(x) && x > 0)
      )
        throw Error('Invalid saved view.');
      ({ cam, pan, zoom, limits, mode, layer, ax, viewCenter, viewRadius, sectionZoom, sectionPan } =
        saved);
      walkEye =
        Array.isArray(saved.walkEye) &&
        saved.walkEye.length === 3 &&
        saved.walkEye.every(Number.isFinite)
          ? saved.walkEye
          : null;
      zoom = clamp(zoom, 0.22, 12);
      sectionZoom = clamp(sectionZoom, 1, 48);
      isolatedCuts = [];
      $('layerAxis').value = String(ax);
      updateCutState();
      setMode(mode);
      note('Restored saved view.');
    } catch {
      note('Could not restore the saved view.');
    }
  };
  function param(id, name, min, max, val) {
    let l = document.createElement('label');
    l.className = 'param';
    let e = document.createElement('input');
    e.type = 'number';
    e.id = id;
    e.min = min;
    e.max = max;
    e.step = 1;
    e.value = val;
    l.append(document.createTextNode(name), e);
    e.oninput = () => {
      if (e.value !== '') makePattern(false);
    };
    e.onchange = () => {
      e.value = clamp(Math.round(Number(e.value)), min, max);
      makePattern(false);
    };
    return l;
  }
  function paramUI() {
    const p = $('parameters');
    p.textContent = '';
    let shape = $('shape').value,
      max = ['Sphere', 'Dome'].includes(shape) ? 32 : 96;
    p.append(param('radius', 'Radius', 1, max, 8));
    if (['Ellipse', 'Rectangle'].includes(shape))
      p.append(param('depthRadius', 'Depth radius', 1, 96, 5));
    if (shape === 'Cylinder') p.append(param('patternHeight', 'Height', 1, 36, 12));
    p.append(param('thickness', 'Outline thickness', 1, 12, 1));
    const layer = param('pLayer', 'Pattern layer', 0, 0, 0);
    layer.hidden = !['Sphere', 'Dome', 'Cylinder'].includes(shape);
    p.append(layer);
    $('pLayer').oninput = () => {
      py = clamp(Math.round(Number($('pLayer').value)), 0, (pattern?.len ?? 1) - 1);
      patternDraw();
    };
    py = 0;
    makePattern(false);
  }
  function makePattern() {
    const S = $('shape').value,
      L = ['Sphere', 'Dome'].includes(S) ? 32 : 96,
      r = clamp(Math.round(Number($('radius').value)), 1, L),
      q = clamp(Math.round(Number($('depthRadius')?.value ?? r)), 1, 96),
      height = clamp(Math.round(Number($('patternHeight')?.value ?? 1)), 1, 36),
      t = clamp(Math.round(Number($('thickness').value)), 1, 12);
    pattern = C.pattern(S, r, q, height, $('filled').checked, t);
    const i = $('pLayer');
    i.max = pattern.len - 1;
    py = clamp(py, 0, pattern.len - 1);
    i.value = py;
    patternDraw();
  }
  $('shape').onchange = paramUI;
  $('filled').onchange = makePattern;
  $('mirror').onchange = () => patternDraw();
  function patternDraw(target = pc) {
    if (!pattern) return;
    const { r, R, len, num, total, shape } = pattern,
      X = 2 * r + 1,
      Z = 2 * R + 1,
      current = num[py];
    target.width = Math.max(400, Math.min(1200, X * 12 + 58));
    target.height = Math.max(380, Math.min(1200, Z * 12 + 58));
    const { width: w, height: h } = target,
      c = target.getContext('2d');
    const sc = Math.min((w - 62) / X, (h - 60) / Z),
      ox = (w - X * sc) / 2,
      oz = (h - Z * sc) / 2;
    c.fillStyle = '#26343a';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#35484e';
    c.fillRect(ox, oz, X * sc, Z * sc);
    c.fillStyle = '#c5dda7';
    for (const [x, z] of current)
      c.fillRect(ox + (x + r) * sc, oz + (z + R) * sc, Math.ceil(sc), Math.ceil(sc));
    c.lineWidth = 1;
    c.strokeStyle = '#132028b8';
    c.beginPath();
    for (let i = 0; i <= X; i++) {
      c.moveTo(ox + i * sc, oz);
      c.lineTo(ox + i * sc, oz + Z * sc);
    }
    for (let j = 0; j <= Z; j++) {
      c.moveTo(ox, oz + j * sc);
      c.lineTo(ox + X * sc, oz + j * sc);
    }
    c.stroke();
    if ($('mirror').checked) {
      c.strokeStyle = '#e1a76e';
      c.beginPath();
      c.setLineDash([3, 3]);
      c.moveTo(ox + (r + 0.5) * sc, oz);
      c.lineTo(ox + (r + 0.5) * sc, oz + Z * sc);
      c.moveTo(ox, oz + (R + 0.5) * sc);
      c.lineTo(ox + X * sc, oz + (R + 0.5) * sc);
      c.stroke();
      c.setLineDash([]);
    }
    c.fillStyle = '#eef5ed';
    c.font = '13px monospace';
    c.fillText('X →', ox, oz - 9);
    c.fillText('Z ↓', ox + X * sc - 32, oz + Z * sc + 18);
    if (target !== pc) return;
    txt('patternReport', ' · ' + fmt(current.length) + ' blocks in layer');
    txt(
      'patternDesc',
      X + ' × ' + Z + ' footprint · ' + fmt(total) + ' total' + (len > 1 ? ' · ' + len + ' layers' : ''),
    );
    txt(
      'instructions',
      shape +
        ': place the center block at X 0, Z 0 as a reference. Start at the lowest row and place the listed X runs. ' +
        (len > 1
          ? 'Repeat for layers Y 0–' + (len - 1) + '.'
          : 'Negative and positive coordinates are mirrored.'),
    );
    const body = $('rowGuide');
    body.textContent = '';
    const map = new Map();
    for (const [x, z] of current) {
      let a = map.get(z) || [];
      a.push(x);
      map.set(z, a);
    }
    for (const [z, xs] of map) {
      const runs = [];
      for (const x of xs) {
        let last = runs.at(-1);
        if (last && last[1] === x - 1) last[1] = x;
        else runs.push([x, x]);
      }
      const tr = document.createElement('tr'),
        a = document.createElement('td'),
        b = document.createElement('td');
      a.textContent = zero(z);
      b.textContent = runs.map(([s, e]) => (s === e ? String(s) : s + ' to ' + e)).join(', ');
      tr.append(a, b);
      body.append(tr);
    }
  }
  $('patternCSV').onclick = () => {
    const data = [['x', 'y', 'z']];
    pattern.num.forEach((layer, y) => layer.forEach(([x, z]) => data.push([x, y, z])));
    dl(pattern.shape.toLowerCase() + '-coordinates.csv', new Blob([csv(data)], { type: 'text/csv' }));
  };
  $('patternPNG').onclick = () => png(pc, pattern.shape.toLowerCase() + '-layer-' + py + '.png');
  $('patternOpen').onclick = () => {
    if (pattern.total > C.MAX_BLOCKS) {
      txt('instructions', 'Pattern is too large for 3D on this device; use the grid or CSV.');
      return;
    }
    openStandalone(C.shapeModel(pattern));
    openTab(0);
  };
  window.Workbench = {
    model: () => m,
    identity: () => viewId(),
    selection: () =>
      picked && occupied(...picked) && (mode !== 2 || picked[ax] === layer)
        ? picked.map((n, i) => bounded(n, i))
        : null,
    counts: () => ({ names: [...baseNames], whole: Array.from(all), cut: Array.from(SCount ?? all) }),
    set: openStandalone,
    frame,
    csv,
    dl,
    tab: openTab,
    openSection,
    openFile: importFile,
    keep: (file, title) => savedLibrary.remember(file, title, { isCurrent: () => m?.name === title }),
    jump: (xyz) => {
      const p = xyz.map((x, i) => x - m.origin[i]);
      if (!p.every((x, i) => Number.isInteger(x) && x >= 0 && x < m.dim[i])) return false;
      openTab(0);
      clearCuts();
      ax = 1;
      $('layerAxis').value = '1';
      layer = p[1];
      showLayer();
      setMode(2);
      hit(p);
      return true;
    },
  };
  // The three former tool URLs point to fixed destinations. Only an explicit
  // click can navigate there. Never append the current query, hash or storage.
  const moved = new Map([
    ['#seed-map', ['Seed Map', 'https://luna-hook.github.io/minecraft-seed-master/#map']],
    ['#seed-locator', ['Seed Locator', 'https://luna-hook.github.io/minecraft-seed-master/#locator']],
    ['#seed-file-lookup', ['Seed File Lookup', 'https://luna-hook.github.io/minecraft-seed-master/#file']],
  ]);
  const migration = $('tool-move');
  const recovery = $('old-seed');
  const oldSeedKey = 'blockview.seed.v1';
  let seedBackup = null;
  function clearSeedDisplay() {
    seedBackup = null;
    $('old-seed-export').hidden = $('old-seed-help').hidden = true;
    txt('old-seed-status', '');
    txt('old-seed-value', '');
    $('old-seed-actions').hidden = true;
    $('old-seed-copy').hidden = true;
  }
  function hideMove() {
    if (migration.hidden) return;
    migration.hidden = true;
    recovery.open = false;
    clearSeedDisplay();
    $('tool-destination').removeAttribute('href');
    if (location.hash === migration.dataset.origin) {
      history.replaceState(history.state, '', location.pathname + location.search);
    }
  }
  function showMove(hash, [name, url]) {
    migration.dataset.origin = hash;
    txt('tool-move-title', name + ' has moved');
    txt(
      'move-context',
      {
        '#seed-map': 'Explore Java biomes in Minecraft Seed Master.',
        '#seed-locator': 'Find biome patches and shared borders in Minecraft Seed Master.',
        '#seed-file-lookup':
          'Convert block, chunk and region coordinates to Anvil filenames in Minecraft Seed Master. No seed required.',
      }[hash],
    );
    txt('tool-destination', 'Open ' + name + ' ↗');
    $('tool-destination').href = url;
    migration.hidden = false;
    $('tool-move-title').focus();
  }
  $('tool-dismiss').onclick = () => {
    openTab(0);
    $('viewTab').focus();
  };
  recovery.ontoggle = () => {
    clearSeedDisplay();
    if (!recovery.open || migration.hidden) return;
    try {
      const saved = localStorage.getItem(oldSeedKey);
      if (saved === null) {
        txt('old-seed-status', 'No Workbench seed is saved in this browser.');
        return;
      }
      $('old-seed-actions').hidden = false;
      const record = JSON.parse(saved);
      const seed = record?.world?.seed;
      if (
        typeof seed !== 'string' ||
        seed.length > 20 ||
        !/^[+-]?\d+$/.test(seed) ||
        BigInt.asIntN(64, BigInt(seed)) !== BigInt(seed)
      ) {
        throw Error('Invalid saved seed');
      }
      txt('old-seed-status', 'Copy this seed and paste it into Minecraft Seed Master.');
      txt('old-seed-value', seed);
      $('old-seed-copy').hidden = false;
      const { world, query, advanced, economy } = record;
      if (Array.isArray(query?.nodes) && Array.isArray(query.edges)) {
        seedBackup = JSON.stringify({ world, query, advanced: !!advanced, economy: !!economy });
        $('old-seed-export').hidden = $('old-seed-help').hidden = false;
      }
    } catch {
      txt('old-seed-status', 'The saved seed could not be read. Check browser storage.');
    }
  };
  $('old-seed-copy').onclick = async () => {
    const seed = $('old-seed-value').textContent;
    if (!seed) return;
    let message = 'Seed copied. Paste it into Minecraft Seed Master.';
    try {
      await navigator.clipboard.writeText(seed);
    } catch {
      message = 'Select the number and copy it manually.';
    }
    if ($('old-seed-value').textContent === seed) txt('old-seed-status', message);
  };
  $('old-seed-export').onclick = () => {
    if (!seedBackup || migration.hidden || !recovery.open) return;
    dl('workbench-settings.json', new Blob([seedBackup], { type: 'application/json' }));
  };
  $('old-seed-remove').onclick = () => {
    if (!confirm('Forget the seed and map settings saved by Workbench in this browser?')) return;
    try {
      localStorage.removeItem(oldSeedKey);
      clearSeedDisplay();
      txt('old-seed-status', 'Workbench seed and map settings removed.');
      recovery.querySelector('summary').focus();
    } catch {
      txt('old-seed-status', 'Could not remove the saved settings. Check browser storage.');
    }
  };
  window.addEventListener('pagehide', () => {
    recovery.open = false;
    clearSeedDisplay();
  });
  window.addEventListener('storage', (event) => {
    if (event.key === null || event.key === oldSeedKey) {
      recovery.open = false;
      clearSeedDisplay();
    }
  });

  // Section links are static. Never serialize a seed, filename or world location.
  function openSection(hash = location.hash) {
    const names = {
      '#inspect': 'viewTab',
      '#patterns': 'toolsTab',
      '#roadmap': 'planTab',
    };
    const destination = moved.get(hash);
    const n = pages.findIndex(([id]) => id === (destination ? 'planTab' : names[hash]));
    if (n >= 0) openTab(n);
    else hideMove();
    if (destination) showMove(hash, destination);
  }
  function visitHash() {
    const hash = location.hash,
      expecting = new URLSearchParams(location.search).get('preview') === '1';
    if (expecting || hash === '#view' || hash.startsWith('#view=')) {
      hideMove();
      void openLinked(hash);
    } else {
      if (!m || $('link-preview').dataset.state) openStandalone(C.sample(), true);
      openSection(hash);
    }
  }
  document.addEventListener('click', (e) => {
    for (const el of document.querySelectorAll('details.flyout[open]'))
      if (!el.contains(e.target)) el.open = false;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape')
      for (const el of document.querySelectorAll('details.flyout[open]')) {
        el.open = false;
        el.querySelector('summary').focus();
      }
  });
  paramUI();
  const wanted = new URLSearchParams(location.search).get('saved');
  if (wanted && /^[a-z0-9-]{3,80}$/i.test(wanted)) {
    history.replaceState(null, '', location.pathname + (localOnly ? '?assets=local' : ''));
    savedLibrary.store
      .get(wanted)
      .then(async (file) => {
        if (!file) throw Error('That file is no longer saved here.');
        if (!(await importFile(file, { remember: false }))) throw Error('Could not reopen that file.');
      })
      .catch((e) => {
        openStandalone(C.sample(), true);
        note(e.message);
      });
  } else if (window.dispatchEvent(new Event('workbench-ready', { cancelable: true }))) visitHash();
  window.addEventListener('hashchange', visitHash);
})();
