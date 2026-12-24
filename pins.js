/* A bed of pins with something hidden underneath. Press the pins down: the ones that hit it stop and light up. */
(function () {
  'use strict';
  const G = window.GL3;
  if (!G) return;
  const { lathe, lookAt, perspective, mul, point } = G;
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), mix = (a, b, t) => a + (b - a) * t;
  const TAU = Math.PI * 2, UP = 6.4, LOW = 0.7, HIGH = 8, ROW = Math.sqrt(3) / 2;       // heights, measured in gaps between pins

  /* ---------- what can be hidden: outlines, about 200 wide and 110 deep, seen from above ---------- */

  const line = (c, x0, y0, x1, y1, r) => { c.lineCap = 'round'; c.lineWidth = r * 2; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); };
  const oval = (c, x, y, rx, ry = rx, a = 0) => { c.beginPath(); c.ellipse(x, y, rx, ry, a, 0, TAU); c.fill(); };
  const poly = (c, ...p) => { c.beginPath(); p.forEach(q => c.lineTo(q[0], q[1])); c.closePath(); c.fill(); };
  const hole = (c, f) => { c.globalCompositeOperation = 'destination-out'; f(); c.globalCompositeOperation = 'source-over'; };
  const THINGS = {
    key(c) { oval(c, -58, 0, 36); c.fillRect(-30, -9, 122, 18); c.fillRect(42, 0, 15, 34); c.fillRect(70, 0, 17, 28); hole(c, () => oval(c, -64, 0, 14)); },
    duck(c) { oval(c, -8, 22, 52, 31); poly(c, [-58, 24], [-76, -12], [-30, -4]); oval(c, 30, -22, 30); oval(c, 63, -14, 15, 8.5, 0.12); hole(c, () => oval(c, 40, -30, 4.6)); },
    mug(c) { poly(c, [-48, -46], [28, -46], [24, 46], [-44, 46]); c.lineWidth = 14; c.beginPath(); c.arc(27, -2, 27, -1.45, 1.45); c.stroke(); },
    hand(c) { oval(c, 0, 30, 32, 27); line(c, -22, 18, -44, -20, 8); line(c, -9, 10, -17, -44, 8); line(c, 9, 10, 14, -45, 8); line(c, 23, 16, 43, -29, 8); line(c, 22, 40, 58, 22, 8.5); },
    spanner(c) { c.fillRect(-78, -12, 120, 24); oval(c, -80, 0, 26); oval(c, 58, 0, 40); hole(c, () => { oval(c, -80, 0, 12); c.save(); c.translate(58, 0); c.rotate(-0.26); c.fillRect(-14, -17, 70, 34); c.restore(); }); }
  };
  const ORDER = Object.keys(THINGS);

  const VS = `#version 300 es
  layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec4 pin;
  uniform mat4 vp; uniform vec4 tip; out vec3 w, N; out float g, y;
  void main(){ w = tip.w > 0.5 ? p + tip.xyz : p + vec3(pin.x, pin.z, pin.y); N = n; g = pin.w; y = p.y; gl_Position = vp * vec4(w, 1.0); }`;
  const FS = `#version 300 es
  precision highp float;
  in vec3 w, N; in float g, y; out vec4 o;
  uniform sampler2D map; uniform vec2 bed; uniform vec3 eye, back, hand; uniform vec4 tip; uniform float shown;
  vec4 look(vec2 q){ return texture(map, q / bed * 0.5 + 0.5); }
  void main(){
    vec3 n = normalize(N), v = normalize(eye - w), L = normalize(vec3(-0.55, 0.78, -0.18)), h = normalize(L + v);
    bool finger = tip.w > 0.5;
    vec4 m = look(w.xz);
    float hid = 0.0;
    if (!finger) for (int k = 0; k < 5; k++) { vec3 q = w + L * (1.3 + float(k) * 1.5); hid = max(hid, clamp((look(q.xz).r * ${HIGH.toFixed(1)} - q.y) * 0.55, 0.0, 1.0)); }
    vec2 d = w.xz - hand.xz - L.xz / L.y * min(0.0, w.y - hand.y - 1.5);
    float under = finger ? 1.0 : 1.0 - 0.75 * shown * (1.0 - smoothstep(0.8, 3.4, length(d)));
    float deep = finger ? 1.0 : smoothstep(-4.6, 0.4, w.y - m.b * ${HIGH.toFixed(1)});
    vec3 c = finger ? (y > 3.1 && y < 3.75 ? vec3(0.03, 0.04, 0.055) : vec3(0.80, 0.82, 0.84)) : vec3(0.80, 0.815, 0.82);
    float lit = max(dot(n, L), 0.0) * (1.0 - hid) * under;
    vec3 col = c * (vec3(1.02, 1.0, 0.96) * lit * 0.98 + vec3(0.30, 0.36, 0.44) * (0.62 + 0.38 * n.y) * deep * mix(1.0, under, 0.6) * (finger ? 1.9 : 1.0));
    col += vec3(0.5) * pow(max(dot(n, h), 0.0), 42.0) * (1.0 - hid) * under * deep;
    if (!finger) {
      col = mix(col, vec3(1.0, 0.30, 0.035) * (0.62 + 0.5 * max(dot(n, L), 0.0)) * (1.0 + 0.7 * max(g - 0.8, 0.0)), clamp(g, 0.0, 1.0) * smoothstep(-2.6, -0.1, y));
      col += vec3(1.0, 0.33, 0.05) * m.a * 0.42 * deep * (1.0 - clamp(g, 0.0, 1.0));
      vec2 e = smoothstep(vec2(0.0), vec2(bed.x * 0.16, bed.y * 0.22), bed - abs(w.xz));
      col = mix(back, col, e.x * e.y);
    } else col += vec3(1.0, 0.33, 0.05) * m.a * 0.35 * (1.0 - smoothstep(0.0, 3.0, y));
    o = vec4(pow(max(col, 0.0), vec3(0.4545)), 1.0) * (finger ? shown : 1.0);
  }`;

  function PinBed(canvas, options = {}) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true });
    if (!gl) return null;
    const prog = gl.createProgram();
    [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]].forEach(([type, src]) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s);
    });
    gl.linkProgram(prog);
    const background = gl.getExtension('KHR_parallel_shader_compile');
    let U = null;
    function ready() {                                        // the shaders are made in the background
      if (U) return true;
      if (background && !gl.getProgramParameter(prog, background.COMPLETION_STATUS_KHR)) return false;
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { api.pause(); if (options.onLost) options.onLost(); return false; }
      U = {};
      ['vp', 'tip', 'map', 'bed', 'eye', 'back', 'hand', 'shown'].forEach(k => { U[k] = gl.getUniformLocation(prog, k); });
      return true;
    }

    const buffer = (type, data, usage) => { const b = gl.createBuffer(); gl.bindBuffer(type, b); gl.bufferData(type, data, usage); return b; };
    function solid(g, pins) {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      [[0, g.p], [1, g.n]].forEach(([i, d]) => { buffer(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 0, 0); });
      if (pins) { gl.bindBuffer(gl.ARRAY_BUFFER, pins); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(2, 1); }
      buffer(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(g.i), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      return { vao, n: g.i.length };
    }

    /* ---------- the bed: rebuilt when the picture changes between wide and tall ---------- */

    let NX = 0, NZ = 27, n = 0, X, Z, top, want, glow, under, pins, data, map, tex, pinMesh, half = [1, 1];
    const fingerMesh = solid(lathe([[0, 0], [0.6, 0.1], [1.1, 0.42], [1.42, 0.95], [1.5, 1.6], [1.5, 3.1], [1.52, 3.12], [1.52, 3.75], [1.5, 3.77], [1.5, 5], [1.7, 6], [1.7, 19]], 40));
    tex = gl.createTexture();
    function build(nx) {
      NX = nx; n = NX * NZ; half = [NX / 2, NZ * ROW / 2];
      X = new Float32Array(n); Z = new Float32Array(n); top = new Float32Array(n).fill(UP); want = new Float32Array(n).fill(UP); glow = new Float32Array(n); under = new Float32Array(n);
      data = new Float32Array(n * 4); map = new Uint8Array(n * 4);
      for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { const k = j * NX + i; X[k] = i - (NX - 1) / 2 + (j % 2 ? 0.25 : -0.25); Z[k] = (j - (NZ - 1) / 2) * ROW; data[k * 4] = X[k]; data[k * 4 + 1] = Z[k]; }
      pins = buffer(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      pinMesh = solid(lathe([[0.4, -9], [0.4, -0.3], [0.37, -0.13], [0.27, -0.02], [0.13, 0.03], [0, 0.04]], 12, 1.2), pins);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(([a, b]) => gl.texParameteri(gl.TEXTURE_2D, a, b));
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, NX, NZ, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }

    /* Puts a thing under the pins: inside its outline they stop higher up, rounded towards the edge. */
    function hide(name) {
      const q = 6, w = Math.ceil(half[0] * 2 * q), h = Math.ceil(half[1] * 2 * q), c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      c.canvas.width = w; c.canvas.height = h;
      const k = Math.min(half[0] * 2 * 0.86 / 200, half[1] * 2 * 0.84 / 110) * q;
      c.translate(w / 2, h / 2); c.scale(k, k); c.fillStyle = c.strokeStyle = '#fff';
      THINGS[name](c);
      const px = c.getImageData(0, 0, w, h).data, d = new Float32Array(w * h);
      for (let i = 0; i < d.length; i++) d[i] = px[i * 4 + 3] > 127 ? 1e4 : 0;
      for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; d[i] = Math.min(d[i], d[i - 1] + 1, d[i - w] + 1, d[i - w - 1] + 1.41, d[i - w + 1] + 1.41); }
      for (let y = h - 2; y > 0; y--) for (let x = w - 2; x > 0; x--) { const i = y * w + x; d[i] = Math.min(d[i], d[i + 1] + 1, d[i + w] + 1, d[i + w + 1] + 1.41, d[i + w - 1] + 1.41); }
      let size = 0, x0 = 99, x1 = -99, z0 = 99, z1 = -99;
      for (let i = 0; i < n; i++) {
        const e = d[Math.round((Z[i] + half[1]) * q) * w + Math.round((X[i] + half[0]) * q)] / q || 0;
        under[i] = e > 0.12 ? 3.3 + 1.1 * Math.sin(Math.min(1, e / 2) * Math.PI / 2) : 0;
        if (under[i]) { size++; x0 = Math.min(x0, X[i]); x1 = Math.max(x1, X[i]); z0 = Math.min(z0, Z[i]); z1 = Math.max(z1, Z[i]); }
      }
      st.name = name; st.size = size; st.found = 0; st.done = 0; st.stage = 'feel'; st.rise = 0;
      const y = [], gap = 3.7, rows = Math.max(2, Math.round((z1 - z0 + 1) / gap) + 1);          // the robot's way over the bed
      for (let r = 0; r < rows; r++) { const z = mix(z0 - 0.3, z1 + 0.3, r / (rows - 1)), a = [x0 - 3, z], b = [x1 + 3, z]; y.push(...(r % 2 ? [b, a] : [a, b])); }
      st.path = y; st.leg = 0;
      if (options.onChange) options.onChange('hidden', name);
    }

    const st = { k: 0, name: '', size: 1, found: 0, done: 0, stage: 'feel', rise: 0, path: [], leg: 0, x: -20, z: 0, y: 8, shown: 0, own: false, idle: 99, down: false, touched: false, t: 0 };

    /* ---------- pressing ---------- */

    const REACH = 3.1;
    function press(x, z) {
      let fresh = false;
      for (let i = 0; i < n; i++) {
        const d2 = (X[i] - x) ** 2 + (Z[i] - z) ** 2;
        if (d2 > REACH * REACH) continue;
        const low = LOW + (1 - Math.sqrt(1 - d2 / (REACH * REACH))) * 4.2;
        if (low >= want[i]) continue;
        if (under[i] && low <= under[i]) { if (want[i] > under[i] + 1e-4) { want[i] = under[i]; glow[i] = 1.9; st.found++; fresh = true; } } else want[i] = low;
      }
      if (fresh && !st.touched) { st.touched = true; if (options.onChange) options.onChange('hit', st.name); }
      if (st.stage === 'feel' && st.found >= st.size * 0.8) {
        st.stage = 'show'; st.done = 0; st.fx = x; st.fz = z;
        if (options.onChange) options.onChange('found', st.name);
      }
    }
    function sweep(x, z) {                                  // from where the finger was to where it goes, without gaps
      const l = Math.hypot(x - st.x, z - st.z), s = Math.max(1, Math.ceil(l / 1.2)), a = st.x, b = st.z;
      for (let i = 1; i <= s; i++) press(mix(a, x, i / s), mix(b, z, i / s));
      st.x = x; st.z = z;
    }

    function advance(dt) {
      st.t += dt; st.idle += dt;
      if (st.stage === 'feel') {
        if (st.own && st.idle > 7 && !st.down) st.own = false;       // nobody there any more: the robot goes on
        if (!st.own && options.demo !== false && st.path.length) {
          const to = st.path[st.leg], l = Math.hypot(to[0] - st.x, to[1] - st.z), step = (NX > 50 ? 20 : 15) * dt;
          if (l <= step) { sweep(to[0], to[1]); st.leg = (st.leg + 1) % st.path.length; } else sweep(st.x + (to[0] - st.x) / l * step, st.z + (to[1] - st.z) / l * step);
        }
      } else if (st.stage === 'show') {                    // enough has been felt: everything else sinks and the thing stands out
        st.done += dt;
        const r = st.done * 42;
        for (let i = 0; i < n; i++) if (Math.hypot(X[i] - st.fx, Z[i] - st.fz) < r) { if (under[i]) { if (want[i] > under[i]) { want[i] = under[i]; glow[i] = 1.5; } } else want[i] = LOW; }
        if (st.done > (st.own ? 9 : 5)) next();
      } else if (st.stage === 'rise') {
        st.rise += dt;
        for (let i = 0; i < n; i++) if (X[i] + half[0] < st.rise * NX * 1.7) want[i] = UP + 0.6 * Math.max(0, 1 - Math.abs(st.rise * NX * 1.7 - X[i] - half[0]) / 7);
        if (st.rise > 0.95) { want.fill(UP); st.touched = false; hide(ORDER[st.k % ORDER.length]); }
      }
      let busy = st.stage !== 'feel' || !st.own || st.idle < 1.5;
      const down = 1 - Math.exp(-dt * 24), up = 1 - Math.exp(-dt * 9);
      for (let i = 0; i < n; i++) {
        const d = want[i] - top[i];
        if (Math.abs(d) > 1e-3) { top[i] += d * (d < 0 ? down : up); busy = true; }
        const g = st.stage === 'rise' && want[i] >= UP ? 0 : glow[i] > 0 ? 0.92 : 0;
        if (glow[i] > g) { glow[i] = Math.max(g, glow[i] - dt * (g ? 2.2 : 5)); busy = true; }
      }
      const near = st.stage === 'feel' && (st.own ? st.idle < 6 || st.down : options.demo !== false), k = clamp(dt * 7);
      st.shown += ((near ? 1 : 0) - st.shown) * k;
      let floor = LOW;                                       // the finger rides over the thing
      for (let i = 0; i < n; i++) if (under[i] && (X[i] - st.x) ** 2 + (Z[i] - st.z) ** 2 < 3) floor = Math.max(floor, under[i]);
      st.y += (floor + 0.1 + (near ? 0 : 5) - st.y) * clamp(dt * 14);
      return busy || st.shown > 0.01;
    }
    function next() { if (st.stage === 'rise') return; st.stage = 'rise'; st.rise = 0; st.k++; if (options.onChange) options.onChange('rise', ''); }

    /* ---------- picture ---------- */

    let W = 1, H = 1, view = null;
    function resize() {
      const r = canvas.getBoundingClientRect(), k = Math.min(Math.max(window.devicePixelRatio || 1, 1.25), 2);
      W = Math.max(1, r.width); H = Math.max(1, r.height);
      const w = Math.round(W * k), h = Math.round(H * k), nx = W / H > 1.45 ? 54 : W / H > 1.05 ? 42 : 32;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      if (nx !== NX) { build(nx); hide(ORDER[st.k % ORDER.length]); }
      const fov = 26 * Math.PI / 180, el = 50 * Math.PI / 180, dist = Math.max((half[0] * 1.72) / (W / H), half[1] * 1.72) / 2 / Math.tan(fov / 2) * 1.06;
      const target = [0, 2.2, 0.4], eye = [0, target[1] + Math.sin(el) * dist, target[2] + Math.cos(el) * dist];
      view = { eye, vp: mul(perspective(fov, W / H, 1, dist * 3, 0, 0), lookAt(eye, target)), fov, target };
    }
    function blur(src, a) {                                   // soft average over the neighbours
      const out = new Float32Array(n), r = 2;
      for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
        let s = 0, c = 0;
        for (let y = Math.max(0, j - r); y <= Math.min(NZ - 1, j + r); y++) for (let x = Math.max(0, i - r); x <= Math.min(NX - 1, i + r); x++) { const q = 1 / (1 + (x - i) ** 2 + (y - j) ** 2); s += src[y * NX + x] * q; c += q; }
        out[j * NX + i] = s / c * a;
      }
      return out;
    }
    function draw() {
      const soft = blur(top, 255 / HIGH), warm = blur(glow, 150);
      for (let i = 0; i < n; i++) {
        data[i * 4 + 2] = top[i]; data[i * 4 + 3] = glow[i];
        map[i * 4] = clamp(top[i] / HIGH) * 255; map[i * 4 + 1] = 0; map[i * 4 + 2] = Math.min(255, soft[i]); map[i * 4 + 3] = Math.min(255, warm[i]);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, pins); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
      gl.bindTexture(gl.TEXTURE_2D, tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, NX, NZ, gl.RGBA, gl.UNSIGNED_BYTE, map);
      const b = options.back || [0.00099, 0.0037, 0.00838];
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(...b.map(c => c ** 0.4545), 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.useProgram(prog);
      gl.uniformMatrix4fv(U.vp, false, view.vp); gl.uniform1i(U.map, 0); gl.uniform2f(U.bed, half[0], half[1]); gl.uniform3f(U.eye, ...view.eye); gl.uniform3f(U.back, ...b);
      gl.uniform3f(U.hand, st.x, st.y, st.z); gl.uniform1f(U.shown, st.shown); gl.uniform4f(U.tip, 0, 0, 0, 0);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(pinMesh.vao); gl.drawElementsInstanced(gl.TRIANGLES, pinMesh.n, gl.UNSIGNED_SHORT, 0, n);
      if (st.shown > 0.01) {
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.enable(gl.CULL_FACE); gl.cullFace(options.flip ? gl.FRONT : gl.BACK);
        gl.uniform4f(U.tip, st.x, st.y, st.z, 1); gl.vertexAttrib4f(2, 0, 0, 0, 0);
        gl.bindVertexArray(fingerMesh.vao); gl.drawElements(gl.TRIANGLES, fingerMesh.n, gl.UNSIGNED_SHORT, 0);
        gl.disable(gl.CULL_FACE);
      }
      gl.bindVertexArray(null);
    }

    /* ---------- running ---------- */

    let raf = 0, before = 0;
    function tick(now) {
      raf = requestAnimationFrame(tick);
      if (!ready()) return;
      const dt = clamp((now - before) / 1000 || 0, 0, 0.05);
      before = now;
      if (advance(dt)) draw();
    }
    function onBed(e) {
      const r = canvas.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width * 2 - 1) * (W / H), y = 1 - (e.clientY - r.top) / r.height * 2, f = Math.tan(view.fov / 2);
      const m = lookAt(view.eye, view.target), d = [0, 1, 2].map(i => x * f * m[i * 4] + y * f * m[i * 4 + 1] - m[i * 4 + 2]), k = (2.6 - view.eye[1]) / d[1];
      return [clamp(view.eye[0] + d[0] * k, -half[0] + 1, half[0] - 1), clamp(view.eye[2] + d[2] * k, -half[1] + 1, half[1] - 1)];
    }
    function mine(x, z) {
      if (!st.own) { st.own = true; if (st.stage === 'feel') { st.x = x; st.z = z; } }
      st.idle = 0;
      if (st.stage === 'feel') sweep(x, z); else { st.x = x; st.z = z; }
    }
    canvas.addEventListener('pointerdown', e => { st.down = true; if (e.pointerType !== 'mouse') { st.own = false; } try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* already gone */ } mine(...onBed(e)); });
    canvas.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' || st.down) mine(...onBed(e)); });
    ['pointerup', 'pointercancel'].forEach(k => canvas.addEventListener(k, () => { st.down = false; }));
    canvas.addEventListener('keydown', e => {
      const d = { ArrowUp: [0, -1.6], ArrowDown: [0, 1.6], ArrowLeft: [-1.6, 0], ArrowRight: [1.6, 0] }[e.key];
      if (!d || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      mine(clamp(st.x + d[0], -half[0] + 1, half[0] - 1), clamp(st.z + d[1], -half[1] + 1, half[1] - 1));
    });
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); api.pause(); if (options.onLost) options.onLost(); });

    const api = {
      play() { if (!raf) { before = performance.now(); raf = requestAnimationFrame(tick); } },
      pause() { cancelAnimationFrame(raf); raf = 0; },
      resize() { resize(); if (ready()) draw(); },
      next, state: st,
      step(dt) { advance(dt); draw(); },
      quiet: advance,
      show(name) { st.k = ORDER.indexOf(name); want.fill(UP); top.fill(UP); glow.fill(0); st.t = 0; st.touched = st.own = false; hide(name); }
    };
    resize();
    return api;
  }
  window.PinBed = PinBed;
})();
