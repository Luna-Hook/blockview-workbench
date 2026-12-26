'use strict';
(function (G) {
  const VS = `
 precision highp float;
 attribute float corner;
 attribute vec4 face;
 attribute vec2 repeatFace;
 uniform sampler2D geom;
 uniform vec2 geomSize, scale, clip;
 uniform vec3 eye,rt,up,fw;
 varying vec2 v;
 varying vec4 atlasCell;
 varying float shade,dep;
 vec4 readGeom(float i){return texture2D(geom,(vec2(mod(i,geomSize.x),floor(i/geomSize.x))+.5)/geomSize);}
 void main(){
  float start=face.w*9.0;float i=start+corner*2.0;vec4 a=readGeom(i);vec4 b=readGeom(i+1.0);
  vec3 resize=vec3(1.0); atlasCell=vec4(0.0);
  if(repeatFace.x>1.0||repeatFace.y>1.0){
   if(b.z<1.5)resize.x=repeatFace.x;else if(b.z<2.5)resize.y=repeatFace.x;else resize.z=repeatFace.x;
   if(b.w<1.5)resize.x=repeatFace.y;else if(b.w<2.5)resize.y=repeatFace.y;else resize.z=repeatFace.y;
   atlasCell=readGeom(start+8.0);
  }
  vec3 q=face.xyz+a.xyz*resize-eye;float z=dot(q,fw);
  gl_Position=vec4(dot(q,rt)*scale.x,dot(q,up)*scale.y,z*clip.x-clip.y,z);
  v=vec2(a.w,b.x);if(atlasCell.z>0.0)v=(v-atlasCell.xy)/atlasCell.zw*repeatFace;shade=b.y;dep=z;
 }`;
  const FS = `
 precision highp float;
 uniform sampler2D atlas;uniform vec2 fogrange;
 varying vec2 v;varying vec4 atlasCell;varying float shade,dep;
 void main(){
  vec2 uv=atlasCell.z>0.0?atlasCell.xy+fract(v)*atlasCell.zw:v;
  vec4 tx=texture2D(atlas,uv);if(tx.a<.47)discard;
  float fog=smoothstep(fogrange.x,fogrange.y,dep)*.36;
  gl_FragColor=vec4(mix(tx.rgb*(shade*.87+.13),vec3(.49,.62,.61),fog),1.);
 }`;
  function facing(bounds, eye, axes, scales) {
    const mid = bounds.slice(0, 3).map((v, i) => (v + bounds[i + 3]) / 2 - eye[i]);
    const half = bounds.slice(0, 3).map((v, i) => (bounds[i + 3] - v) / 2 + 1);
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    function outside(a) {
      return dot(a, mid) + dot(a.map(Math.abs), half) < 0;
    }
    if (outside(axes.fw)) return false;
    for (const [d, s] of [
      [axes.rt, scales[0]],
      [axes.up, scales[1]],
    ]) {
      if (outside(axes.fw.map((x, i) => x + d[i] * s)) || outside(axes.fw.map((x, i) => x - d[i] * s)))
        return false;
    }
    return true;
  }
  function split(data) {
    let unit = 0;
    for (let i = 0; i < data.length; i += 6) if (data[i + 4] === 1 && data[i + 5] === 1) unit++;
    const a = new Uint16Array(unit * 4),
      b = new Uint16Array(data.length - unit * 6);
    let x = 0,
      y = 0;
    for (let i = 0; i < data.length; i += 6) {
      if (data[i + 4] === 1 && data[i + 5] === 1) {
        a[x++] = data[i];
        a[x++] = data[i + 1];
        a[x++] = data[i + 2];
        a[x++] = data[i + 3];
      } else for (let j = 0; j < 6; j++) b[y++] = data[i + j];
    }
    return [a, b];
  }
  function create(gl, atlas, table, shapes) {
    const ext = gl.getExtension('ANGLE_instanced_arrays');
    if (
      !ext ||
      !gl.getExtension('OES_texture_float') ||
      gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) < 1
    )
      throw Error('This device cannot draw the full terrain in WebGL.');
    function sh(s, type) {
      const x = gl.createShader(type);
      gl.shaderSource(x, s);
      gl.compileShader(x);
      if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(x));
      return x;
    }
    const p = gl.createProgram(),
      vs = sh(VS, gl.VERTEX_SHADER),
      fs = sh(FS, gl.FRAGMENT_SHADER);
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
    const uni = Object.fromEntries(
      'geom atlas geomSize scale clip eye rt up fw fogrange'
        .split(' ')
        .map((n) => [n, gl.getUniformLocation(p, n)]),
    );
    const ca = gl.getAttribLocation(p, 'corner'),
      fa = gl.getAttribLocation(p, 'face'),
      rp = gl.getAttribLocation(p, 'repeatFace');
    const cb = gl.createBuffer(),
      ib = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, cb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 1, 2, 3]), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0, 1, 2, 0, 2, 3]), gl.STATIC_DRAW);
    const w = Math.min(1024, gl.getParameter(gl.MAX_TEXTURE_SIZE)),
      h = Math.max(1, Math.ceil((table.length * 9) / w));
    if (h > gl.getParameter(gl.MAX_TEXTURE_SIZE))
      throw Error('This device cannot fit the full terrain’s block models.');
    const payload = new Float32Array(w * h * 4);
    let i = 0;
    for (const [k, quad] of table.entries()) {
      const shape = shapes[k];
      for (const v of quad) {
        payload.set(v.slice(0, 4), i);
        payload.set(v.slice(4), i + 4);
        if (shape) {
          payload[i + 6] = shape.axes[0] + 1;
          payload[i + 7] = shape.axes[1] + 1;
        }
        i += 8;
      }
      if (shape) payload.set(shape.uv, i);
      i += 4;
    }
    function tex(unit) {
      gl.activeTexture(unit);
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      for (const [k, v] of [
        [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
        [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      ])
        gl.texParameteri(gl.TEXTURE_2D, k, v);
      return t;
    }
    const tiles = [];
    const gt = tex(gl.TEXTURE1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.FLOAT, payload);
    const at = tex(gl.TEXTURE0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
    function add(tile, data) {
      if (!data.length) return;
      const parts = split(data).flatMap((part, i) => {
        if (!part.length) return [];
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, part, gl.STATIC_DRAW);
        return [{ buf, n: part.length / (i ? 6 : 4), repeated: !!i }];
      });
      tiles.push({ parts, bounds: tile.bounds });
    }
    function draw(eye, axes, s, c, f) {
      gl.useProgram(p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, at);
      gl.uniform1i(uni.atlas, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, gt);
      gl.uniform1i(uni.geom, 1);
      gl.uniform2f(uni.geomSize, w, h);
      gl.uniform2fv(uni.scale, s);
      gl.uniform2fv(uni.clip, c);
      gl.uniform2fv(uni.fogrange, f);
      gl.uniform3fv(uni.eye, eye);
      for (const k of ['rt', 'up', 'fw']) gl.uniform3fv(uni[k], axes[k]);
      gl.enableVertexAttribArray(ca);
      gl.enableVertexAttribArray(fa);
      gl.enableVertexAttribArray(rp);
      gl.bindBuffer(gl.ARRAY_BUFFER, cb);
      gl.vertexAttribPointer(ca, 1, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      ext.vertexAttribDivisorANGLE(fa, 1);
      let drawn = 0;
      for (const { parts, bounds } of tiles)
        if (facing(bounds, eye, axes, s))
          for (const { buf, n, repeated } of parts) {
            gl.bindBuffer(gl.ARRAY_BUFFER, buf);
            gl.vertexAttribPointer(fa, 4, gl.UNSIGNED_SHORT, false, repeated ? 12 : 8, 0);
            if (repeated) {
              gl.enableVertexAttribArray(rp);
              gl.vertexAttribPointer(rp, 2, gl.UNSIGNED_SHORT, false, 12, 8);
              ext.vertexAttribDivisorANGLE(rp, 1);
            } else {
              ext.vertexAttribDivisorANGLE(rp, 0);
              gl.disableVertexAttribArray(rp);
              gl.vertexAttrib2f(rp, 1, 1);
            }
            ext.drawElementsInstancedANGLE(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0, n);
            drawn += n;
          }
      ext.vertexAttribDivisorANGLE(fa, 0);
      ext.vertexAttribDivisorANGLE(rp, 0);
      gl.disableVertexAttribArray(rp);
      gl.disableVertexAttribArray(fa);
      gl.disableVertexAttribArray(ca);
      gl.activeTexture(gl.TEXTURE0);
      return drawn;
    }
    function dispose() {
      for (const t of tiles) for (const q of t.parts) gl.deleteBuffer(q.buf);
      gl.deleteTexture(gt);
      gl.deleteTexture(at);
      gl.deleteBuffer(cb);
      gl.deleteBuffer(ib);
      gl.deleteProgram(p);
    }
    return { add, draw, dispose };
  }
  const api = { create, facing, split };
  if (typeof module === 'object') module.exports = api;
  else G.BlockviewExactGPU = api;
})(typeof globalThis === 'object' ? globalThis : this);
