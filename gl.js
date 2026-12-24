/* A small WebGL2 toolkit for the 3D scene: matrices, shapes and one renderer. No libraries. */
(function () {
  'use strict';

  /* ---------- vectors and matrices (column-major) ---------- */

  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

  const mul = (a, b) => {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  };
  const basis = (x, y, z, o) => new Float32Array([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, o[0], o[1], o[2], 1]);
  const at = (x, y, z) => basis([1, 0, 0], [0, 1, 0], [0, 0, 1], [x, y, z]);
  const rotY = a => { const c = Math.cos(a), s = Math.sin(a); return basis([c, 0, -s], [0, 1, 0], [s, 0, c], [0, 0, 0]); };
  const rotX = a => { const c = Math.cos(a), s = Math.sin(a); return basis([1, 0, 0], [0, c, s], [0, -s, c], [0, 0, 0]); };
  const rotZ = a => { const c = Math.cos(a), s = Math.sin(a); return basis([c, s, 0], [-s, c, 0], [0, 0, 1], [0, 0, 0]); };
  const size = (x, y, z) => basis([x, 0, 0], [0, y, 0], [0, 0, z], [0, 0, 0]);
  const chain = (...m) => m.reduce(mul);
  const point = (m, p) => {
    const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    return [(m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w, (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w, (m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]) / w];
  };
  /* Puts the local y axis along a → b, with x as close to `side` as possible. */
  const along = (a, b, side) => {
    const y = norm(sub(b, a)), z = norm(cross(side, y)), x = cross(y, z);
    return basis(x, y, z, a);
  };
  const lookAt = (eye, target) => {
    const z = norm(sub(eye, target)), x = norm(cross([0, 1, 0], z)), y = cross(z, x);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
  };
  const perspective = (fov, aspect, near, far, shiftX, shiftY) => {      // the shift moves the picture without turning the camera
    const f = 1 / Math.tan(fov / 2);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, -shiftX, -shiftY, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0]);
  };
  const ortho = (r, t, near, far) => new Float32Array([1 / r, 0, 0, 0, 0, 1 / t, 0, 0, 0, 0, 2 / (near - far), 0, 0, 0, (far + near) / (near - far), 1]);

  /* ---------- shapes ---------- */

  const TAU = Math.PI * 2;
  const shape = () => ({ p: [], n: [], i: [] });

  /* Turns a profile [[radius, height], ...] around the y axis, bottom to top. */
  function lathe(profile, seg = 48, crease = 0.7) {
    const g = shape(), N = [];
    for (let i = 0; i < profile.length - 1; i++) {
      const dr = profile[i + 1][0] - profile[i][0], dy = profile[i + 1][1] - profile[i][1], l = Math.hypot(dr, dy) || 1;
      N.push([dy / l, -dr / l]);
    }
    const soft = (a, b) => {
      if (!b || a[0] * b[0] + a[1] * b[1] < Math.cos(crease)) return a;
      const l = Math.hypot(a[0] + b[0], a[1] + b[1]);
      return [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
    };
    for (let i = 0; i < N.length; i++) {
      const n0 = soft(N[i], N[i - 1]), n1 = soft(N[i], N[i + 1]), [r0, y0] = profile[i], [r1, y1] = profile[i + 1], base = g.p.length / 3;
      for (let j = 0; j <= seg; j++) {
        const c = Math.cos(j / seg * TAU), s = Math.sin(j / seg * TAU);
        g.p.push(r0 * c, y0, r0 * s, r1 * c, y1, r1 * s);
        g.n.push(n0[0] * c, n0[1], n0[0] * s, n1[0] * c, n1[1], n1[0] * s);
        if (j < seg) { const k = base + j * 2; g.i.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); }
      }
    }
    return g;
  }

  /* Cuts a simple polygon into triangles. */
  function triangulate(pts) {
    const idx = pts.map((_, i) => i), out = [];
    const area = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    let guard = pts.length * pts.length;
    while (idx.length > 3 && guard-- > 0) {
      for (let i = 0; i < idx.length; i++) {
        const ia = idx[(i + idx.length - 1) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length], a = pts[ia], b = pts[ib], c = pts[ic];
        if (area(a, b, c) <= 1e-9) continue;
        if (idx.some(k => k !== ia && k !== ib && k !== ic && area(a, b, pts[k]) >= 0 && area(b, c, pts[k]) >= 0 && area(c, a, pts[k]) >= 0)) continue;
        out.push(ia, ib, ic);
        idx.splice(i, 1);
        break;
      }
    }
    return out.concat(idx);
  }

  /* Raises an outline into a solid with a small bevel. The outline is a map view: u = x, v = -z, counter-clockwise. */
  function extrude(pts, y0, y1, bevel = 0, crease = 0.6) {
    const g = shape(), n = pts.length, E = [];
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      E.push([(b[1] - a[1]) / l, (a[0] - b[0]) / l]);
    }
    const inset = pts.map((p, i) => {
      const a = E[(i + n - 1) % n], b = E[i], mx = a[0] + b[0], my = a[1] + b[1], k = bevel / Math.max(0.35, 1 + a[0] * b[0] + a[1] * b[1]);
      return [p[0] - mx * k, p[1] - my * k];
    });
    const soft = (a, b) => {
      if (a[0] * b[0] + a[1] * b[1] < Math.cos(crease)) return a;
      const l = Math.hypot(a[0] + b[0], a[1] + b[1]);
      return [(a[0] + b[0]) / l, (a[1] + b[1]) / l];
    };
    const wall = (low, high, ya, yb, tilt) => {
      const flat = Math.sqrt(1 - tilt * tilt);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, na = soft(E[i], E[(i + n - 1) % n]), nb = soft(E[i], E[j]), k = g.p.length / 3;
        g.p.push(low[i][0], ya, -low[i][1], low[j][0], ya, -low[j][1], high[j][0], yb, -high[j][1], high[i][0], yb, -high[i][1]);
        [na, nb, nb, na].forEach(m => g.n.push(m[0] * flat, tilt, -m[1] * flat));
        g.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
      }
    };
    if (bevel) {
      wall(inset, pts, y0, y0 + bevel, -0.7071);
      wall(pts, pts, y0 + bevel, y1 - bevel, 0);
      wall(pts, inset, y1 - bevel, y1, 0.7071);
    } else wall(pts, pts, y0, y1, 0);
    const lid = bevel ? inset : pts, tri = triangulate(lid);
    [[y1, 1], [y0, -1]].forEach(([y, up]) => {
      const k = g.p.length / 3;
      lid.forEach(p => { g.p.push(p[0], y, -p[1]); g.n.push(0, up, 0); });
      for (let i = 0; i < tri.length; i += 3) g.i.push(k + tri[i], k + tri[i + (up > 0 ? 1 : 2)], k + tri[i + (up > 0 ? 2 : 1)]);
    });
    return g;
  }

  /* A thin round wire along points in space. */
  function wire(path, radius, closed, seg = 6) {
    const g = shape(), n = path.length;
    let side = null;
    for (let i = 0; i < n; i++) {
      const prev = path[closed ? (i + n - 1) % n : Math.max(0, i - 1)], next = path[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
      const t = norm(sub(next, prev));
      side = norm(sub(side || (Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]), scale(t, dot(side || (Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]), t))));
      const other = cross(t, side);
      for (let j = 0; j < seg; j++) {
        const a = j / seg * TAU, d = add(scale(side, Math.cos(a)), scale(other, Math.sin(a)));
        g.p.push(...add(path[i], scale(d, radius)));
        g.n.push(...d);
      }
    }
    for (let i = 0; i < (closed ? n : n - 1); i++) for (let j = 0; j < seg; j++) {
      const a = i * seg + j, b = i * seg + (j + 1) % seg, c = ((i + 1) % n) * seg + j, d = ((i + 1) % n) * seg + (j + 1) % seg;
      g.i.push(a, b, c, c, b, d);
    }
    return g;
  }

  const join = (...parts) => {
    const g = shape();
    parts.forEach(s => { const k = g.p.length / 3; for (const v of s.p) g.p.push(v); for (const v of s.n) g.n.push(v); for (const v of s.i) g.i.push(v + k); });
    return g;
  };
  const moved = (s, m) => {
    const g = { p: [], n: [], i: s.i.slice() };
    for (let i = 0; i < s.p.length; i += 3) {
      g.p.push(...point(m, [s.p[i], s.p[i + 1], s.p[i + 2]]));
      const x = s.n[i], y = s.n[i + 1], z = s.n[i + 2];
      g.n.push(...norm([m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z]));
    }
    return g;
  };
  const roundRect = (x0, y0, x1, y1, r, seg = 6) => {
    const out = [];
    [[x1 - r, y1 - r, 0], [x0 + r, y1 - r, 1], [x0 + r, y0 + r, 2], [x1 - r, y0 + r, 3]].forEach(([cx, cy, q]) => {
      for (let i = 0; i <= seg; i++) { const a = (q + i / seg) * Math.PI / 2; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
    });
    return out;
  };

  /* ---------- shaders ---------- */

  const SOLID_VS = `#version 300 es
  layout(location=0) in vec3 aP; layout(location=1) in vec3 aN;
  uniform mat4 uM, uVP;
  out vec3 vP, vN, vL;
  void main(){ vec4 w = uM * vec4(aP, 1.); vP = w.xyz; vL = aP; vN = mat3(uM) * aN; gl_Position = uVP * w; }`;

  const DEPTH_FS = `#version 300 es
  precision mediump float; void main(){}`;

  const SOLID_FS = `#version 300 es
  precision highp float; precision highp sampler2DShadow;
  in vec3 vP, vN, vL; out vec4 o;
  uniform vec3 uEye, uKey, uColor, uGlow, uHalf, uSky, uGround, uSpotP, uSpotC, uFeelP, uFeelC, uRimC;
  uniform vec4 uMat;                 // roughness, metalness, wood, edge lines
  uniform vec4 uPulse;               // where a touch travels along the tool: position, strength, colour mix, flat glow
  uniform float uLight, uAlpha, uGlass, uKeyPower;
  uniform mat4 uSM; uniform sampler2DShadow uShadow; uniform float uTexel; uniform int uTaps;
  uniform vec4 uCapA[6], uCapB[6];   // the arm as capsules, for soft contact shade
  uniform vec4 uBox;                 // footprint of the shelf on the table: x0, z0, x1, z1

  float hash(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
  float rnd(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(rnd(i), rnd(i+vec2(1,0)), f.x), mix(rnd(i+vec2(0,1)), rnd(i+vec2(1,1)), f.x), f.y); }

  float shadow(vec3 p, vec3 n){
    vec4 q = uSM * vec4(p + n * .035, 1.); vec3 c = q.xyz * .5 + .5;
    if (c.x < 0. || c.x > 1. || c.y < 0. || c.y > 1.) return 1.;
    float a0 = hash(gl_FragCoord.xy) * 6.2832, s = 0.;
    for (int i = 0; i < uTaps; i++) {
      float r = sqrt((float(i) + .5) / float(uTaps)), a = float(i) * 2.39996 + a0;
      s += texture(uShadow, vec3(c.xy + vec2(cos(a), sin(a)) * r * uTexel, c.z - .0009));
    }
    return s / float(uTaps);
  }

  float capsule(vec3 p, vec3 n, vec4 a, vec4 b){
    vec3 ab = b.xyz - a.xyz; float h = clamp(dot(p - a.xyz, ab) / dot(ab, ab), 0., 1.);
    vec3 d = a.xyz + ab * h - p; float l = length(d), r = mix(a.w, b.w, h);
    if (l < r * 1.02) return 1.;                                   // the point belongs to this part
    return 1. - clamp(dot(n, d / l) + .12, 0., 1.) * (r * r) / (l * l) * .9;
  }

  vec3 studio(vec3 r, float rough){                                // a soft box above, a strip on the left, a dim floor
    float w = mix(.05, .7, rough);
    float top = smoothstep(.55 - w, .55 + w, r.y) * (1. - smoothstep(.55, .95 + w, abs(r.x * .8 + r.z * .15)));
    float strip = smoothstep(.62 - w, .62 + w, -r.x * .8 + r.z * .45) * (1. - smoothstep(.2, .55 + w, abs(r.y - .15)));
    return mix(uGround, uSky, smoothstep(-.5, .7, r.y)) * .75 + vec3(1., .985, .96) * (top * 1.35 + strip * .8) * uLight;
  }

  void main(){
    vec3 N = normalize(vN), V = normalize(uEye - vP), col = uColor;
    if (!gl_FrontFacing) N = -N;
    float rough = uMat.x, metal = uMat.y;
    if (uMat.z > 0.) {                                             // wood: long grain with boards
      float board = floor(vL.z / 1.36 + .5), g = noise(vec2(vL.x * .55 + board * 17., vL.z * 9. + board * 5.));
      float fine = noise(vec2(vL.x * 2.2 + board * 31., vL.z * 46.));
      col *= .86 + .2 * g + .08 * fine + .05 * rnd(vec2(board, 3.));
      float gap = abs(fract(vL.z / 1.36 + .5) - .5) * 1.36;        // distance to the middle of the board
      col *= 1. - .35 * smoothstep(.668, .68, gap) * uMat.z;
    }
    if (uLight < .5) col = mix(col, vec3(dot(col, vec3(.3, .6, .1))) * vec3(.62, .84, 1.12), .8 - .8 * metal);   // colours go to sleep in the dark
    float ao = 1.;
    for (int i = 0; i < 6; i++) ao *= capsule(vP, N, uCapA[i], uCapB[i]);
    vec2 bd = max(vec2(uBox.x - vP.x, uBox.y - vP.z), vec2(vP.x - uBox.z, vP.z - uBox.w));
    float outside = length(max(bd, 0.));
    if (N.y > .5 && vP.y < .02) ao *= 1. - .5 * exp(-outside * 2.6);
    float nl = max(dot(N, uKey), 0.), sh = nl > 0. ? shadow(vP, N) : 0.;
    vec3 F0 = mix(vec3(.04), col, metal), H = normalize(uKey + V);
    float nv = clamp(dot(N, V), .001, 1.), nh = clamp(dot(N, H), 0., 1.), a = max(rough * rough, .02), a2 = a * a;
    float q = nh * nh * (a2 - 1.) + 1., D = a2 / (3.1416 * q * q), k = (rough + 1.) * (rough + 1.) / 8.;
    float G = nl / (nl * (1. - k) + k) * nv / (nv * (1. - k) + k);
    vec3 F = F0 + (1. - F0) * pow(1. - clamp(dot(H, V), 0., 1.), 5.);
    vec3 spec = F * D * G / (4. * max(nl, .001) * nv);
    vec3 key = vec3(1., .965, .91) * uKeyPower * nl * sh;
    vec3 c = (col * (1. - metal) / 3.1416 + spec) * key;
    c += col * (1. - metal) * mix(uGround, uSky, N.y * .5 + .5) * ao;
    vec3 Fe = F0 + (max(vec3(1. - rough), F0) - F0) * pow(1. - nv, 5.);
    c += studio(reflect(-V, N), rough) * Fe * mix(.55, 1., ao) * (metal > .5 ? 1. : .85);
    c += uRimC * pow(1. - nv, 2.6) * (.35 + .65 * max(dot(N, normalize(vec3(-.35, .55, -.75))), 0.));
    vec3 d1 = uSpotP - vP; float l1 = dot(d1, d1);
    c += (col * .8 + .06) * uSpotC * max(dot(N, d1) / sqrt(l1), 0.) / (.18 + l1);
    vec3 d2 = uFeelP - vP; float l2 = dot(d2, d2);
    c += (col * .8 + .06) * uFeelC * max(dot(N, d2) / sqrt(l2), 0.) / (.5 + l2);
    float x = (vL.x - uPulse.x) * 3.8, band = exp(-x * x) * uPulse.y;   // pow() of a negative number is undefined: grey robots on some chips
    c += uGlow * uPulse.w * (.9 + 2.2 * pow(1. - nv, 1.7)) + vec3(1., .40, .05) * band * 1.5;
    float alpha = uAlpha;
    if (uGlass > 0.) {
      vec3 e = uHalf - abs(vL), an = abs(normalize(vN));
      if (an.x > .5) e.x = 9.; else if (an.y > .5) e.y = 9.; else e.z = 9.;
      float d = min(e.x, min(e.y, e.z)), px = max(fwidth(d) * 1.3, 1e-4);
      float line = 1. - smoothstep(px * .4, px * 1.5, d);
      vec3 gl = vec3(.40, .58, .74);
      c = mix(c, gl * (.08 + .5 * pow(1. - nv, 3.)) + gl * line * .9 * uMat.w, uGlass);
      alpha = mix(alpha, .04 + .08 * pow(1. - nv, 2.) + line * .5 * uMat.w, uGlass);
    }
    vec3 hi = max(c - .6, 0.);                                       // colours stay true, only highlights are rolled off
    c = min(c, .6) + .4 * hi / (hi + .4) * 1.02;
    c = pow(clamp(c, 0., 1.), vec3(1. / 2.2));
    c += (hash(gl_FragCoord.xy + 7.) - .5) / 255.;
    o = vec4(c * alpha, alpha);
  }`;

  const GLOW_VS = `#version 300 es
  layout(location=0) in vec3 aP; layout(location=1) in vec3 aN;
  uniform mat4 uM, uVP; uniform float uGrow; out vec3 vN, vP; out vec2 vU;
  void main(){ vec4 w = uM * vec4(aP + aN * uGrow, 1.); vP = w.xyz; vN = mat3(uM) * aN; vU = aP.xy; gl_Position = uVP * w; }`;
  const GLOW_FS = `#version 300 es
  precision highp float; in vec3 vN, vP; in vec2 vU; out vec4 o;
  uniform vec4 uTint; uniform vec3 uShape;     // kind (0 line, 1 soft spot, 2 ring, 3 soft shadow, 4 dot), radius, width
  void main(){
    float a = 1., r = length(vU);
    if (uShape.x > 3.5) { a = 1. - smoothstep(1. - max(fwidth(r) * 1.5, 1e-4), 1., r); o = vec4(uTint.rgb * uTint.a * a, uTint.a * a); return; }
    if (uShape.x > 2.5) { a = 1. - smoothstep(0., 1., r); a *= a; o = vec4(uTint.rgb * uTint.a * a, uTint.a * a); return; }
    if (uShape.x > 1.5) { float q = (r - uShape.y) / uShape.z; a = exp(-q * q) * (1. - smoothstep(.8, 1., r)); }
    else if (uShape.x > .5) { a = exp(-r * r * 9.) * .75 + exp(-r * r * 60.); a *= 1. - smoothstep(.6, 1., r); }
    o = vec4(uTint.rgb * uTint.a * a, uTint.a * a * .12);
  }`;

  /* ---------- renderer ---------- */

  function Renderer(canvas) {
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
    if (!gl) return null;
    /* Shaders are made in the background: ask ready() first, and the page never stands still for them. */
    const start = (vs, fs) => {
      const p = gl.createProgram(), parts = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(([type, src]) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        gl.attachShader(p, s);
        return s;
      });
      gl.linkProgram(p);
      return { p, parts };
    };
    const finish = ({ p, parts }) => {
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) + parts.map(s => gl.getShaderInfoLog(s)).join(' '));
      const u = {};
      for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
        const name = gl.getActiveUniform(p, i).name;
        u[name.replace('[0]', '')] = gl.getUniformLocation(p, name);
      }
      return { p, u };
    };
    const making = [start(SOLID_VS, SOLID_FS), start(SOLID_VS, DEPTH_FS), start(GLOW_VS, GLOW_FS)], background = gl.getExtension('KHR_parallel_shader_compile');
    const ready = () => !background || making.every(m => gl.getProgramParameter(m.p, background.COMPLETION_STATUS_KHR));
    let solid = null, depth, glow;

    const small = Math.min(screen.width, screen.height) < 700, SIZE = small ? 1024 : 2048;
    const map = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, map);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SIZE, SIZE);
    [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]].forEach(([k, v]) => gl.texParameteri(gl.TEXTURE_2D, k, v));
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, map, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    function mesh(g) {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      [g.p, g.n].forEach((data, i) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 0, 0);
      });
      const big = g.p.length / 3 > 65535;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, big ? new Uint32Array(g.i) : new Uint16Array(g.i), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      return { vao, count: g.i.length, type: big ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT };
    }
    const paint = m => { gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, m.count, m.type, 0); };
    const card = mesh({ p: [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], n: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], i: [0, 1, 2, 0, 2, 3] });

    /* solids: { mesh, m, color, mat: [rough, metal, wood], glow, pulse, alpha, glass, half, cast }
       glows:  { mesh | card, m, tint: [r, g, b, a], shape: [kind, radius, width], grow } */
    function draw({ solids, glows, under, eye, vp, key, light, caps, box, spot, feel, sky, ground, rim, keyPower, sun = { c: [-1.9, 2, -0.3], r: 9.5 } }) {
      if (!solid) [solid, depth, glow] = making.map(finish);
      const w = canvas.width, h = canvas.height, R = sun.r, center = sun.c;      // the part that throws shadows
      const sm = mul(ortho(R, R, 1, 40), lookAt(add(center, scale(key, 20)), center));
      if (light > 0.02) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.viewport(0, 0, SIZE, SIZE);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
        gl.disable(gl.CULL_FACE);
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(1.5, 3);
        gl.useProgram(depth.p);
        gl.uniformMatrix4fv(depth.u.uVP, false, sm);
        solids.forEach(s => { if (s.cast !== false && (s.alpha === undefined || s.alpha > 0.5)) { gl.uniformMatrix4fv(depth.u.uM, false, s.m); paint(s.mesh); } });
        gl.disable(gl.POLYGON_OFFSET_FILL);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);

      const lights = list => {
        gl.useProgram(glow.p);
        gl.uniformMatrix4fv(glow.u.uVP, false, vp);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.disable(gl.CULL_FACE);
        list.forEach(g => {
          if (g.tint[3] < 0.004) return;
          gl.uniformMatrix4fv(glow.u.uM, false, g.m);
          gl.uniform4fv(glow.u.uTint, g.tint);
          gl.uniform3fv(glow.u.uShape, g.shape || [0, 0, 0]);
          gl.uniform1f(glow.u.uGrow, g.grow || 0);
          if (g.top) gl.disable(gl.DEPTH_TEST);
          paint(g.mesh || card);
          if (g.top) gl.enable(gl.DEPTH_TEST);
        });
      };
      lights(under || []);

      const u = solid.u;
      gl.useProgram(solid.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, map);
      gl.uniform1i(u.uShadow, 0);
      gl.uniform1f(u.uTexel, (small ? 3.2 : 5.5) / SIZE);
      gl.uniform1i(u.uTaps, small ? 9 : 16);
      gl.uniformMatrix4fv(u.uVP, false, vp);
      gl.uniformMatrix4fv(u.uSM, false, sm);
      gl.uniform3fv(u.uEye, eye);
      gl.uniform3fv(u.uKey, key);
      gl.uniform1f(u.uLight, light);
      gl.uniform1f(u.uKeyPower, keyPower);
      gl.uniform3fv(u.uSky, sky);
      gl.uniform3fv(u.uGround, ground);
      gl.uniform3fv(u.uRimC, rim);
      gl.uniform3fv(u.uSpotP, spot.p); gl.uniform3fv(u.uSpotC, spot.c);
      gl.uniform3fv(u.uFeelP, feel.p); gl.uniform3fv(u.uFeelC, feel.c);
      gl.uniform4fv(u.uCapA, caps.a); gl.uniform4fv(u.uCapB, caps.b);
      gl.uniform4fv(u.uBox, box);
      const one = s => {
        gl.uniformMatrix4fv(u.uM, false, s.m);
        gl.uniform3fv(u.uColor, s.color);
        gl.uniform4f(u.uMat, s.mat[0], s.mat[1], s.mat[2] || 0, s.line === undefined ? 1 : s.line);
        gl.uniform3fv(u.uGlow, s.glow || [0, 0, 0]);
        gl.uniform4fv(u.uPulse, s.pulse || [99, 0, 0, 1]);
        gl.uniform1f(u.uAlpha, s.alpha === undefined ? 1 : s.alpha);
        gl.uniform1f(u.uGlass, s.glass || 0);
        gl.uniform3fv(u.uHalf, s.half || [1, 1, 1]);
        paint(s.mesh);
      };
      const clear = s => (s.glass || 0) > 0.001 || (s.alpha !== undefined && s.alpha < 0.999);
      gl.disable(gl.BLEND);
      gl.enable(gl.CULL_FACE);
      gl.depthMask(true);
      solids.filter(s => !clear(s)).forEach(one);
      const see = solids.filter(s => clear(s) && !(s.alpha <= 0.004));
      if (see.length) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        see.filter(s => !s.glass).forEach(one);                          // things fading in keep their depth
        gl.depthMask(false);
        gl.disable(gl.CULL_FACE);
        see.filter(s => s.glass).sort((a, b) => dist(b, eye) - dist(a, eye)).forEach(one);
      }
      lights(glows);
      gl.depthMask(true);
      gl.bindVertexArray(null);
    }
    const dist = (s, eye) => Math.hypot(s.m[12] - eye[0], s.m[13] - eye[1], s.m[14] - eye[2]);

    return { gl, mesh, draw, small, ready };
  }

  window.GL3 = {
    add, sub, scale, dot, cross, norm, mul, basis, at, rotX, rotY, rotZ, size, chain, point, along, lookAt, perspective,
    lathe, extrude, wire, join, moved, roundRect, Renderer, TAU
  };
})();
