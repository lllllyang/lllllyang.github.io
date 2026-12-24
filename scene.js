/* The opening scene: a robot arm loosens a bolt that nobody can see.
   Eyes open: what you would see. Eyes closed: what the robot feels.
   Everything is worked out from the outlines: the spanner stops where it hits the bolt, and a guess
   only survives if a bolt of that shape could sit there. 1 unit = 10 cm. */
(function () {
  'use strict';
  const G = window.GL3;
  if (!G) return;
  const { add, sub, scale, norm, at, rotX, rotY, rotZ, chain, along, basis, point, lathe, extrude, wire, join, moved, roundRect, TAU } = G;
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const ease = x => { x = clamp(x); return x * x * x * (x * (6 * x - 15) + 10); };
  const ramp = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => a + (b - a) * t;
  const mix3 = (a, b, t) => [0, 1, 2].map(i => mix(a[i], b[i], t));
  const RAD = Math.PI / 180, NEVER = Infinity;

  /* ---------- outlines, seen from above: u to the right, v away from the viewer ---------- */

  const HEAD = 0.42, SLOT = 0.86;
  const ring = (n, f) => Array.from({ length: n }, (_, i) => { const a = i / n * TAU, r = f(a); return [r * Math.cos(a), r * Math.sin(a)]; });
  const OUTLINE = {
    hex: ring(6, () => 0.8 / Math.sqrt(3)),
    rect: roundRect(-0.54, -0.4, 0.54, 0.4, 0.05, 2),
    flower: ring(72, a => 0.402 + 0.052 * Math.cos(6 * a))
  };
  const curve = (a, c, b, n = 7) => Array.from({ length: n }, (_, i) => {
    const t = (i + 1) / n, s = 1 - t;
    return [s * s * a[0] + 2 * s * t * c[0] + t * t * b[0], s * s * a[1] + 2 * s * t * c[1] + t * t * b[1]];
  });
  const REACH = 2.9;                                   // from the middle of the jaw to the wrist
  const SPANNER = (() => {
    const w = SLOT / 2, low = [];
    const rim = a => [-0.1 + Math.cos(a), Math.sin(a)];
    low.push([-REACH - 0.42, -0.2], [-1.75, -0.17]);
    low.push(...curve([-1.75, -0.17], [-1.173, -0.17], rim(-148 * RAD)));
    for (let a = -140; a <= -44; a += 8) low.push(rim(a * RAD));
    low.push(...curve(rim(-44 * RAD), [0.84, -0.47], [0.56, -w], 5));
    low.push([-0.58, -w], ...curve([-0.58, -w], [-0.7, -w], [-0.7, -w + 0.14], 4));
    return low.concat(low.slice().reverse().map(p => [p[0], -p[1]]));
  })();

  const place2 = (pts, u, v, a) => { const c = Math.cos(a), s = Math.sin(a); return pts.map(p => [u + c * p[0] - s * p[1], v + s * p[0] + c * p[1]]); };
  const inside = (p, poly) => {
    let odd = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) odd = !odd;
    }
    return odd;
  };
  const toEdge = (p, poly) => {
    let best = 1e9, q = null;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[j], b = poly[i], dx = b[0] - a[0], dy = b[1] - a[1], t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1));
      const x = a[0] + dx * t, y = a[1] + dy * t, d = (p[0] - x) ** 2 + (p[1] - y) ** 2;
      if (d < best) { best = d; q = [x, y]; }
    }
    return { d: Math.sqrt(best), q };
  };
  /* Gap between two outlines (negative: they overlap), the place where they are closest, and the way to push B away from A. */
  function gap(A, B) {
    let best = { d: 1e9 }, deep = { d: 0 };
    const scan = (P, Q, flip) => P.forEach(p => {
      const e = toEdge(p, Q), hit = inside(p, Q);
      const n = [p[0] - e.q[0], p[1] - e.q[1]], l = Math.hypot(n[0], n[1]) || 1, s = (flip ? 1 : -1) * (hit ? -1 : 1);
      const r = { d: hit ? -e.d : e.d, at: [(p[0] + e.q[0]) / 2, (p[1] + e.q[1]) / 2], n: [n[0] / l * s, n[1] / l * s] };
      if (hit) { if (r.d < deep.d) deep = r; } else if (r.d < best.d) best = r;
    });
    scan(A, B, false);
    scan(B, A, true);
    return deep.d < 0 ? deep : best;
  }

  /* ---------- one round of the robot ----------
     It tries to slip the spanner on where it thinks the bolt is. When something is in the way, every guess
     that does not explain this is out, and it tries the next best one. These rounds were worked out from the
     outlines above and checked. Angles are in degrees.
       turn   angle of the bolt          off    where it sits
       tries  where the spanner was stopped: u, v, angle, and the spot it hit
       could  the wrong guesses: shape, u, v, angle, and the try that rules it out; the first of each kind is the one it tries */
  const ORDER = ['hex', 'flower', 'rect'], NOT = { hex: ['rect', 'flower'], flower: ['rect', 'hex'], rect: ['flower', 'hex'] };
  const ROUNDS = {
    hex: [
      { turn: 24, off: [0, 0], tries: [[-1.134, -0.341, -3, -0.388, 0.165], [-1.195, 0.353, 5.94, -0.42, -0.116], [-0.946, -0.329, 27.945, -0.092, -0.431]],
        could: [['rect', 0.118, 0.489, 5.9, 1], ['flower', -0.414, -0.367, 51.4, 1], ['hex', -0.18, -0.22, 91.2, 1], ['flower', -0.043, 0.15, 87.9, 2], ['hex', -0.171, -0.507, 166.4, 2]] },
      { turn: 38, off: [0.1, 0.35], tries: [[-1.154, 0.189, 6, -0.375, -0.277], [-1.183, -0.398, -5.117, -0.418, 0.081], [-0.98, 0.188, -20.694, -0.146, 0.397]],
        could: [['rect', 0.136, -0.516, 174.9, 1], ['flower', 0.046, -0.394, 174.2, 1], ['hex', -0.408, 0.204, 112.7, 1], ['flower', -0.038, -0.167, 39.3, 2], ['hex', -0.181, 0.51, 177.7, 2]] },
      { turn: 30, off: [-0.08, -0.4], tries: [[-1.19, -0.183, -7.5, -0.409, 0.234], [-1.19, 0.395, 7.981, -0.403, -0.045], [-1.026, -0.14, 20.054, -0.194, -0.356]],
        could: [['rect', 0.093, 0.575, 8.0, 1], ['flower', -0.243, -0.438, 159.0, 1], ['hex', 0.04, 0.372, 73.7, 1], ['flower', -0.049, 0.217, 140.1, 2], ['hex', -0.18, -0.567, 136.8, 2]] },
      { turn: 31, off: [0.05, 0.15], tries: [[-1.19, 0.213, 7.5, -0.403, -0.233], [-1.081, 0.169, -24.081, -0.236, 0.328], [-1.318, -0.166, -29.093, -0.41, 0.035]],
        could: [['rect', 0.132, -0.373, 155.9, 1], ['flower', -0.162, 0.65, 112.5, 1], ['hex', -0.16, 0.732, 143.0, 1], ['flower', -0.234, -0.769, 90.9, 2], ['hex', -0.204, -0.708, 40.8, 2]] }
    ],
    flower: [
      { turn: 40, off: [0.08, 0.25], tries: [[-1.126, 0.221, 4.5, -0.369, -0.257], [-1.282, -0.236, -17.951, -0.435, 0.115], [-0.952, 0.31, -25.438, -0.103, 0.445]],
        could: [['rect', 0.066, -0.673, 162.0, 1], ['hex', 0.055, -0.328, 64.4, 1], ['flower', -0.021, -0.339, 80.5, 1], ['hex', -0.013, -0.137, 94.6, 2], ['flower', -0.141, 0.497, 69.0, 2]] },
      { turn: 22, off: [0, -0.3], tries: [[-1.131, -0.221, -4.5, -0.378, 0.244], [-1.182, 0.464, 6.528, -0.42, -0.07], [-0.984, -0.147, 19.158, -0.155, -0.378]],
        could: [['rect', 0.13, 0.615, 6.5, 1], ['hex', -0.024, -0.667, 79.4, 1], ['flower', 0.077, 0.212, 173.2, 1], ['hex', 0.013, 0.2, 139.2, 2], ['flower', -0.162, -0.45, 93.9, 2]] },
      { turn: 33, off: [0.1, 0.1], tries: [[-1.165, -0.218, -6, -0.407, 0.207], [-1.262, 0.18, 25.513, -0.397, -0.167], [-0.966, -0.283, 29.05, -0.086, -0.395]],
        could: [['rect', -0.033, 0.766, 25.5, 1], ['hex', -0.055, -0.741, 124.8, 1], ['flower', -0.117, 0.559, 180.0, 1], ['hex', -0.002, 0.253, 89.0, 2], ['flower', -0.193, -0.64, 114.8, 2]] },
      { turn: 28, off: [-0.05, 0.4], tries: [[-1.156, 0.219, 4.5, -0.408, -0.215], [-1.259, -0.189, -22.6, -0.387, 0.117], [-0.948, 0.235, -24.662, -0.094, 0.394]],
        could: [['rect', 0.004, -0.715, 157.4, 1], ['hex', -0.495, 0.234, 119.9, 1], ['flower', 0.02, -0.402, 116.7, 1], ['hex', -0.003, -0.199, 35.3, 2], ['flower', -0.175, 0.599, 64.4, 2]] }
    ],
    rect: [
      { turn: 29, off: [0, -0.2], tries: [[-1.286, 0.333, 3, -0.554, -0.12], [-1.074, -0.344, 17.288, -0.274, -0.595], [-1.025, 0.285, -29.244, -0.169, 0.367]],
        could: [['flower', -0.108, -0.043, 17.3, 1], ['hex', -0.238, -0.474, 172.5, 1], ['rect', -0.22, 0.217, 102.7, 1], ['hex', -0.139, -0.211, 30.8, 2], ['rect', -0.133, 0.592, 142.6, 2]] },
      { turn: 24, off: [0.08, 0.3], tries: [[-1.238, -0.18, -6, -0.541, 0.2], [-1.263, 0.187, 7.165, -0.5, -0.212], [-1.137, -0.29, 15.351, -0.326, -0.572]],
        could: [['flower', -0.018, 0.344, 67.2, 1], ['hex', -0.133, 0.542, 3.4, 1], ['rect', 0.064, 0.628, 158.3, 1], ['hex', -0.134, -0.015, 75.4, 2], ['rect', -0.087, 0.229, 90.5, 2]] },
      { turn: 20, off: [0.05, -0.35], tries: [[-1.276, 0.27, 4.5, -0.526, -0.162], [-1.162, 0.939, -12.746, -0.624, 0.188], [-1.225, -0.295, 20.201, -0.39, -0.515]],
        could: [['flower', -0.169, 0.715, 47.3, 1], ['hex', -0.087, -0.294, 60.7, 1], ['rect', 0.112, -0.244, 136.8, 1], ['hex', -0.207, 0.079, 140.2, 2], ['rect', -0.068, 0.494, 9.8, 2]] },
      { turn: 33, off: [-0.05, 0.1], tries: [[-1.269, -0.233, -7.5, -0.504, 0.157], [-1.069, 0.38, -12.465, -0.485, -0.25], [-1.089, -0.43, 23.234, -0.247, -0.602]],
        could: [['flower', -0.045, 0.154, 47.5, 1], ['hex', -0.405, -0.465, 130.6, 1], ['rect', 0.016, -0.774, 147.1, 1], ['hex', -0.116, -0.013, 83.2, 2], ['rect', -0.129, -0.551, 79.5, 2]] }
    ]
  };
  const NAMES = ['hex', 'rect', 'flower'];
  const P = (u, v, deg) => ({ u, v, a: deg * RAD });
  const HOME = P(-2.3, 0.85, 8);                        // the spanner waits at the far end of the slot, so that a loose bolt can drop out at the near end
  const outline = g => place2(OUTLINE[g.shape], g.u, g.v, g.a);
  const body = p => place2(SPANNER, p.u, p.v, p.a);
  const random = seed => { let s = seed * 7919; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };
  const behind = (d, a, p = { u: 0, v: 0 }) => ({ u: p.u - Math.cos(a) * d, v: p.v - Math.sin(a) * d, a });      // in line with the bolt (or with p), d away from it

  /* Collects moves of the spanner along the time line. */
  function track(time) {
    const moves = [];
    return {
      moves, now: () => time,
      go(len, ...pts) { moves.push({ t0: time, t1: time += len, pts }); },
      wait(len, p) { moves.push({ t0: time, t1: time += len, pts: [p, p] }); },
      swing(a) { moves.push({ t0: time, t1: time += 0.96, swing: a }); }
    };
  }

  function plan(shape, n) {
    const d = ROUNDS[shape][n % 4], A = d.turn * RAD, end = A - 60 * RAD, home = { u: HOME.u - d.off[0], v: HOME.v - d.off[1], a: HOME.a };
    const T = d.tries.map(([u, v, a, x, y]) => ({ ...P(u, v, a), at: [x, y] })), before = (t, l) => behind(l, t.a, t), mark = { touch: [], turn: [] }, tr = track(0);
    const touch = (t, rest) => { mark.touch.push(tr.now()); tr.wait(rest, t); };
    tr.wait(0.9, home);
    tr.go(1.9, home, before(T[0], 0.55));
    mark.shut = 3.6;
    tr.wait(3.3, before(T[0], 0.55));
    tr.go(0.4, before(T[0], 0.55), T[0]); touch(T[0], 1.9);
    tr.go(1.1, T[0], before(T[0], 0.55), before(T[1], 0.75)); tr.wait(0.25, before(T[1], 0.75));
    tr.go(0.4, before(T[1], 0.75), T[1]); touch(T[1], 1.2);
    tr.go(1.1, T[1], before(T[1], 0.6), before(T[2], 0.75)); tr.wait(0.25, before(T[2], 0.75));
    tr.go(0.4, before(T[2], 0.75), T[2]); mark.know = tr.now() + 0.3; touch(T[2], 1.6);
    tr.go(1.1, T[2], before(T[2], 0.7), behind(1.75, A));
    mark.fit = tr.now();
    tr.go(0.75, behind(1.75, A), behind(0, A)); tr.wait(0.15, behind(0, A));
    mark.turn.push(tr.now()); tr.swing(A); tr.wait(0.1, behind(0, end));
    if (shape !== 'rect') {                             // a rectangle looks different after a sixth of a turn
      tr.go(0.5, behind(0, end), behind(1.6, end));
      tr.go(0.6, behind(1.6, end), behind(1.75, A - 30 * RAD), behind(1.6, A));
      tr.go(0.5, behind(1.6, A), behind(0, A)); tr.wait(0.1, behind(0, A));
      mark.turn.push(tr.now()); tr.swing(A); tr.wait(0.1, behind(0, end));
    }
    mark.open = tr.now();                               // the spanner leaves, then the loose bolt drops out
    tr.go(1.3, behind(0, end), behind(1.7, end), home);
    mark.free = tr.now() - 0.35;
    mark.real = mark.open + 3.6;                        // time to look at the real robot
    tr.wait(5.7, home);
    const guesses = [{ shape, u: 0, v: 0, a: A, gone: NEVER }].concat(d.could.map(([name, u, v, a, k]) => ({ shape: name, ...P(u, v, a), gone: mark.touch[k] + 0.42 })));
    const aims = [behind(-1.1, T[0].a, T[0]), guesses[1], guesses.find(g => g.gone > mark.touch[2] && g.gone < NEVER), guesses[0]];      // what each try goes for
    return { shape, not: NOT[shape], turn: A, off: d.off, touches: T, dots: [], guesses, aims, moves: tr.moves, mark, length: tr.now() };
  }

  function toolAt(rd, t) {
    const m = rd.moves.find(k => t < k.t1) || rd.moves[rd.moves.length - 1];
    if (m.swing !== undefined) return { u: 0, v: 0, a: m.swing - 60 * RAD * ease((t - m.t0) / (m.t1 - m.t0)) };
    const e = ease((t - m.t0) / (m.t1 - m.t0)), p = m.pts, n = p.length - 1, L = [0];
    for (let i = 0; i < n; i++) L.push(L[i] + 0.001 + Math.hypot(p[i + 1].u - p[i].u, p[i + 1].v - p[i].v) + 0.6 * Math.abs(p[i + 1].a - p[i].a));
    const x = e * L[n];
    let i = 0;
    while (i < n - 1 && x > L[i + 1]) i++;
    const f = (x - L[i]) / (L[i + 1] - L[i]), a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(n, i + 2)];
    const cr = k => 0.5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f * f * f);
    return { u: cr('u'), v: cr('v'), a: cr('a') };
  }

  /* ---------- the visitor's round: a hidden bolt, a spanner, and nothing to see ---------- */

  function visit(k) {
    const rnd = random(101 + k * 37), shape = NAMES[(k * 2 + 2) % 3], turn = (16 + rnd() * 20) * RAD, off = [(rnd() - 0.5) * 0.7, (rnd() - 0.5) * 0.9];
    const start = { u: HOME.u - off[0], v: HOME.v - off[1], a: HOME.a };
    return {
      visit: true, shape, not: [], turn, off, bolt: place2(OUTLINE[shape], 0, 0, turn), touches: [], dots: [], guesses: [{ shape, u: 0, v: 0, a: turn, gone: NEVER }],
      moves: [], tool: { ...start }, goal: { ...start }, sides: new Set(), stage: 'search', swing: 0, idle: 0, answer: null,
      mark: { touch: [], know: NEVER, fit: NEVER, turn: [], free: NEVER, open: NEVER, shut: 0 }, length: NEVER
    };
  }
  const clearOf = (rd, p) => {                          // the spanner cannot pass through the bolt; returns the contact, if any
    let hit = null;
    for (let i = 0; i < 5; i++) {
      const g = gap(body(p), rd.bolt);
      if (g.d > 0.004) break;
      hit = g; p.u += g.n[0] * (g.d - 0.005); p.v += g.n[1] * (g.d - 0.005);
    }
    return hit;
  };
  function search(rd, t, dt) {
    const p = rd.tool, q = rd.goal;
    let left = dt * 6, hit = null;
    while (left > 1e-4) {
      const du = q.u - p.u, dv = q.v - p.v, l = Math.hypot(du, dv), step = Math.min(0.03, left, l);
      if (l < 1e-3) break;
      left -= step;
      p.u += du / l * step; p.v += dv / l * step; p.a += (clamp((p.v + rd.off[1]) * 5, -8, 8) * RAD - p.a) * 0.12;
      const h = clearOf(rd, p);
      if (h && rd.dots.length < 90 && rd.dots.every(d => Math.hypot(d.at[0] - h.at[0], d.at[1] - h.at[1]) > 0.065)) {
        rd.dots.push({ at: h.at, t });
        rd.sides.add(Math.floor((Math.atan2(h.at[1], h.at[0]) + Math.PI) / TAU * 11.99));
      }
      hit = h || hit;
    }
    const fresh = hit && !rd.pressed && t - (rd.last || -9) > 0.3;
    rd.pressed = !!hit;
    if (fresh) { rd.last = t; rd.touches.push({ at: hit.at }); rd.mark.touch.push(t); }
    return fresh;
  }

  /* ---------- the set ---------- */

  const BOLT = [0.75, 2.62, 0], TOOL_Y = 2.41, DEEP = 2.99, TOP = 3.46;
  const BASE = [-6.35, 0, -0.35], SHOULDER = 2.2, UPPER = 3.55, FORE = 3.35, LAST = 1.5, PARK = [-4.9, 4.7, -1.9];
  const FLOOR = 1.62;                                    // the slot the spanner has to work in: from here up to the bolt's plate
  const SHELF = [                                        // x0, x1, y0, y1, z0, z1, colour, how strongly its edges show with closed eyes
    [-0.95, 3.05, 3.3, TOP, -DEEP, DEEP, 'board', 0.7], [2.89, 3.05, 0, 3.3, -DEEP, DEEP, 'board', 0.4],
    [-0.95, 2.89, 0, 3.3, -DEEP, -DEEP + 0.14, 'board', 0.4], [-0.95, 2.89, 0, 3.3, DEEP - 0.14, DEEP, 'board', 0.4],
    [-0.95, -0.81, 0, FLOOR - 0.14, -DEEP + 0.14, DEEP - 0.14, 'board', 0], [-0.95, -0.81, 2.66, 3.3, -DEEP + 0.14, DEEP - 0.14, 'board', 0.25],
    [-0.93, 2.89, FLOOR - 0.14, FLOOR, -DEEP + 0.14, DEEP - 0.14, 'inside', 0], [-0.15, 2.3, 2.76, 3.3, -1.6, 1.6, 'block', 0], [-0.81, 2.89, 2.62, 2.76, -DEEP + 0.14, DEEP - 0.14, 'inside', 0]
  ];
  /* One rule for the whole page: blue is the tool, orange is a touch, dots are the plan. */
  const COLOR = {
    white: [0.80, 0.815, 0.83], cap: [0.66, 0.70, 0.735], seam: [0.42, 0.46, 0.50], dark: [0.035, 0.045, 0.06], tool: [0.012, 0.155, 0.70], groove: [0.008, 0.085, 0.42], steel: [0.36, 0.38, 0.41],
    wood: [0.62, 0.40, 0.215], board: [0.80, 0.80, 0.785], block: [0.30, 0.31, 0.33], inside: [0.10, 0.11, 0.125], mug: [0.05, 0.085, 0.13], tea: [0.20, 0.075, 0.015],
    pot: [0.74, 0.72, 0.68], leaf: [0.075, 0.24, 0.10]
  };
  const TOUCH = [1, 0.42, 0.06], TOOL = [0.05, 0.34, 1], GUESS = [0.74, 0.88, 1];

  function BoltScene(canvas, options = {}) {
    const R = G.Renderer(canvas);
    if (!R) return null;
    const M = {};
    const drum = (r, h) => lathe([[0, -h + 0.05], [r * 0.7, -h + 0.05], [r * 0.7, -h], [r - 0.09, -h], [r - 0.026, -h + 0.026], [r, -h + 0.09], [r, h - 0.09], [r - 0.026, h - 0.026], [r - 0.09, h], [r * 0.7, h], [r * 0.7, h - 0.05], [0, h - 0.05]], 56);
    const disc = (r, h) => lathe([[0, 0], [r, 0], [r, h - 0.02], [r - 0.02, h], [0, h]], 48);
    const circle = (r, n = 28, f = a => [Math.cos(a), Math.sin(a), 0]) => Array.from({ length: n }, (_, i) => scale(f(i / n * TAU), r));
    M.table = R.mesh(extrude(roundRect(-7.6, -3.45, 3.6, 3.4, 0.45, 8), -0.3, 0, 0.05));
    M.foot = R.mesh(lathe([[0, 0], [1.0, 0], [1.0, 0.13], [0.96, 0.17], [0, 0.17]], 64));
    M.studs = R.mesh(join(...Array.from({ length: 8 }, (_, i) => moved(disc(0.085, 0.09), at(0.82 * Math.cos(i / 8 * TAU + 0.2), 0.165, 0.82 * Math.sin(i / 8 * TAU + 0.2))))));
    M.column = R.mesh(lathe([[0.66, 0.17], [0.64, 0.3], [0.6, 1.5], [0.6, 1.9], [0.57, 2.1], [0.48, 2.3], [0.3, 2.42], [0, 2.45]], 56));
    M.shoulder = R.mesh(drum(0.66, 0.74)); M.elbow = R.mesh(drum(0.58, 0.66)); M.wrist = R.mesh(drum(0.48, 0.55));
    M.capS = R.mesh(disc(0.44, 0.045)); M.capE = R.mesh(disc(0.385, 0.045)); M.capW = R.mesh(disc(0.315, 0.045));
    M.upper = R.mesh(lathe([[0.52, 0], [0.5, UPPER * 0.35], [0.47, UPPER * 0.75], [0.47, UPPER]], 48));
    M.fore = R.mesh(lathe([[0.47, 0], [0.44, FORE * 0.3], [0.39, FORE * 0.8], [0.39, FORE]], 48));
    M.last = R.mesh(lathe([[0.36, 0], [0.38, 0.05], [0.38, 0.75], [0.37, LAST]], 48));
    M.band = R.mesh(lathe([[0.98, -0.035], [1.004, -0.03], [1.004, 0.03], [0.98, 0.035]], 56));
    M.sensor = R.mesh(lathe([[0, 0], [0.4, 0], [0.44, 0.03], [0.44, 0.17], [0.4, 0.2], [0, 0.2]], 56));
    M.sensorLine = R.mesh(lathe([[0.43, 0.07], [0.448, 0.075], [0.448, 0.125], [0.43, 0.13]], 56));
    M.clamp = R.mesh(extrude(roundRect(-0.52, -0.42, 0.5, 0.42, 0.16, 6), -0.17, 0.2, 0.04));
    M.spanner = R.mesh(extrude(SPANNER, -0.1, 0.1, 0.03));
    M.groove = R.mesh(extrude(roundRect(-REACH + 0.72, -0.07, -1.5, 0.07, 0.069, 6), 0.1, 0.104, 0));
    M.grip = R.mesh(wire(circle(0.5, 40, a => [Math.cos(a), 0, Math.sin(a)]), 0.03, true, 8));
    const thread = [[0, 0], [0.2, 0]];
    for (let y = 0; y < 0.56; y += 0.07) thread.push([0.225, y + 0.02], [0.185, y + 0.055]);
    thread.push([0.165, 0.64], [0, 0.64]);
    const shank = lathe(thread, 28, 0.2);
    M.bolt = {}; M.head = {}; M.ghost = {}; M.ghostLow = {}; M.ghostFill = {};
    NAMES.forEach(k => {
      M.head[k] = R.mesh(extrude(OUTLINE[k], -HEAD, 0, 0.045));
      M.bolt[k] = R.mesh(join(extrude(OUTLINE[k], -HEAD, 0, 0.045), shank));
      const o = OUTLINE[k], low = o.map(p => [p[0], -HEAD, -p[1]]), top = o.map(p => [p[0], 0, -p[1]]);
      const posts = k === 'hex' ? o : k === 'rect' ? [1, 4, 7, 10].map(i => o[i]) : [];
      M.ghost[k] = R.mesh(wire(top, 0.013, true));
      M.ghostLow[k] = R.mesh(join(wire(low, 0.009, true), ...posts.map(p => wire([[p[0], -HEAD, -p[1]], [p[0], 0, -p[1]]], 0.008, false))));
      M.ghostFill[k] = R.mesh(extrude(o, -HEAD, 0, 0));
    });
    /* a crossed-out eye on the front of the box: nobody can look inside */
    const lid = s => Array.from({ length: 25 }, (_, i) => { const x = -0.8 + i / 24 * 1.6; return [x, s * 0.42 * (1 - (x / 0.8) ** 2) ** 0.8, 0]; });
    M.eye = R.mesh(join(wire(lid(1), 0.032, false, 8), wire(lid(-1), 0.032, false, 8), wire(circle(0.2), 0.032, true, 8), wire([[-0.62, -0.62, 0.02], [0, 0, 0.02], [0.62, 0.62, 0.02]], 0.032, false, 8)));
    /* a mug and a plant on top: all that moves for somebody who only looks */
    M.mug = R.mesh(join(lathe([[0, 0], [0.3, 0], [0.34, 0.03], [0.36, 0.1], [0.36, 0.76], [0.345, 0.79], [0.32, 0.77], [0.31, 0.6], [0.31, 0.2]], 48),
      wire(Array.from({ length: 15 }, (_, i) => { const a = (-80 + i * 160 / 14) * RAD; return [0.34 + 0.24 * Math.cos(a), 0.4 + 0.24 * Math.sin(a), 0]; }), 0.05, false, 10)));
    M.tea = R.mesh(disc(0.315, 0.63));
    M.pot = R.mesh(lathe([[0, 0], [0.27, 0], [0.31, 0.03], [0.38, 0.46], [0.38, 0.5], [0.33, 0.5], [0.32, 0.42], [0, 0.42]], 40));
    const leaf = lathe(Array.from({ length: 11 }, (_, i) => { const k = i / 10; return [0.105 * Math.sin(Math.PI * Math.pow(k, 0.75)) ** 0.8 + 0.0001, k * 0.62]; }), 10, 1.2);
    M.leaves = R.mesh(join(...Array.from({ length: 17 }, (_, i) => { const r = i < 9 ? 62 : i < 14 ? 38 : 14, s = i < 9 ? 1 : i < 14 ? 0.95 : 0.8; return moved(leaf, chain(at(0, 0.4, 0), rotY(i * 2.4), rotZ(-(r + (i * 37) % 9) * RAD), G.size(s, s, s * 0.5))); })));
    const box = ([x0, x1, y0, y1, z0, z1]) => { const h = [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2]; return { h, mesh: R.mesh(extrude([[-h[0], -h[2]], [h[0], -h[2]], [h[0], h[2]], [-h[0], h[2]]], -h[1], h[1], 0)), m: at((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2) }; };
    const shelf = SHELF.map(b => ({ ...box(b), color: COLOR[b[6]], line: b[7] }));

    const made = {}, hidden = { hex: 1, rect: 1, flower: 1 };
    const roundOf = (shape, n) => made[shape + n % 4] || (made[shape + n % 4] = plan(shape, n));

    /* ---------- the arm: shoulder and elbow follow from where the hand has to be ---------- */

    function arm(tool, B, park) {
      const held = [B[0] + tool.u - REACH * Math.cos(tool.a), TOOL_Y, B[2] - tool.v + REACH * Math.sin(tool.a)], hand = mix3(held, PARK, park);
      const W = add(hand, [0, 0.4 + LAST, 0]), S = [BASE[0], SHOULDER, BASE[2]];
      const dx = W[0] - S[0], dz = W[2] - S[2], r = Math.hypot(dx, dz), dir = [dx / r, 0, dz / r], side = [-dir[2], 0, dir[0]];
      const h = W[1] - S[1], d = Math.min(Math.hypot(r, h), UPPER + FORE - 0.01);
      const lift = Math.atan2(h, r) + Math.acos(clamp((UPPER * UPPER + d * d - FORE * FORE) / (2 * UPPER * d), -1, 1));
      const E = add(S, add(scale(dir, UPPER * Math.cos(lift)), [0, UPPER * Math.sin(lift), 0]));
      return { hand, W, S, E, side, dir, a: mix(tool.a, 0.25, park) };
    }

    /* ---------- state ---------- */

    const st = {
      rd: roundOf(ORDER[0], 0), count: 0, serial: 0, hidden: false, loose: [],      // loose: the bolts on the table
      t: 0, visit: null, park: 0,                         // park: the robot has stepped back and the visitor holds the spanner
      eyes: 1, goal: 1, own: false, blink: 1,             // eyes 1 open, 0 closed; blink: progress of the change
      zoom: 1, yaw: 0, pitch: 0, wantYaw: 0, wantPitch: 0, key: '', from: null, glide: 1, tool: HOME
    };
    if (options.glideIn) { st.yaw = 26; st.pitch = 5; }   // the first look: the camera comes round slowly
    let W = 1, H = 1, frame = { x: 0.5, y: 0.5, w: 1, h: 1 }, view = null;
    const current = () => st.visit || st.rd;
    const originOf = rd => [BOLT[0] + rd.off[0], BOLT[1], BOLT[2] - rd.off[1]];

    function resize() {
      const r = canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = Math.max(1, r.width); H = Math.max(1, r.height);
      let k = Math.max(dpr, options.minScale || (R.small ? 1 : 1.5)) * (st.quality || 1);
      k = Math.min(Math.max(k, 1), Math.sqrt(3.4e6 / (W * H)));
      const w = Math.round(W * k), h = Math.round(H * k);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      if (options.frame) frame = options.frame(W, H);
    }

    function camera() {
      const k = ease(st.zoom), own = ease(st.park), f = { x: -0.62, w: 7.6, h: 5.2, ...frame.close }, g = { ...f, ...frame.own };      // own: the visitor holds the spanner
      const wide = { az: -23, el: 18, t: [-2.2, 2.55, 0], w: 13.7, h: 9.9 }, close = { az: -13, el: 54, t: [mix(f.x, g.x, own), 2.2, 0], w: mix(f.w, g.w, own), h: mix(f.h, g.h, own) };
      const az = (mix(close.az, wide.az, k) + st.yaw) * RAD, el = clamp(mix(close.el, wide.el, k) + st.pitch, 4, 80) * RAD;
      const target = mix3(close.t, wide.t, k), fov = 24 * RAD;
      const need = (w, h) => Math.max(w / (frame.w * W), h / (frame.h * H));             // units per pixel
      const perPx = mix(need(close.w, close.h), need(wide.w, wide.h), k), dist = perPx * H / 2 / Math.tan(fov / 2);
      const eye = add(target, scale([Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)], dist)), v = G.lookAt(eye, target);
      return { eye, vp: G.mul(G.perspective(fov, W / H, Math.max(1, dist - 16), dist + 24, frame.x * 2 - 1, 1 - frame.y * 2), v), view: v, f: 1 / Math.tan(fov / 2) };
    }
    const flat = (p, r) => chain(at(...p), rotX(-Math.PI / 2), G.size(r, r, r));
    const facing = (p, r, v) => chain(basis([v[0], v[4], v[8]], [v[1], v[5], v[9]], [v[2], v[6], v[10]], p), G.size(r, r, r));

    /* The loose bolt drops, tips over, slides out of the slot and ends up standing on the table. */
    function falling(t, slot, B) {
      const lie = FLOOR + 0.47, z = B[2], out = 1 + z * 0.2;                    // time, x, y, z, angle, height of the hop on the way there
      const path = [[0, B[0], 2.5, z, 0, 0], [0.18, B[0] - 0.03, FLOOR + HEAD, z, 0, 0], [0.44, B[0] - 0.4, lie, z, 90, 0.02], [0.82, -1.1, lie, out, 90, 0],
        [1.2, slot[0] + 0.24, HEAD, slot[2] - 0.1, 360, 0], [1.44, slot[0] + 0.03, HEAD, slot[2], 360, 0.15], [1.6, slot[0], HEAD, slot[2], 360, 0.05]];
      if (t >= 1.6) return chain(at(slot[0], HEAD, slot[2]), rotY(0.6));
      let i = 0;
      while (t > path[i + 1][0]) i++;
      const a = path[i], b = path[i + 1], f = (t - a[0]) / (b[0] - a[0]), drop = i === 0 || i === 3 ? f * f : f;
      return chain(at(mix(a[1], b[1], f), mix(a[2], b[2], drop) + 4 * f * (1 - f) * b[5], mix(a[3], b[3], f)), rotZ(mix(a[4], b[4], f) * RAD), rotY(0.6 * clamp(t / 1.2)));
    }
    const SLOTS = [[-2.05, 0, 1.75], [-2.95, 0, 1.95], [-3.85, 0, 1.75]];

    function toolNow(rd, t) {
      let p;
      if (!rd.visit) p = toolAt(rd, t);
      else if (rd.stage === 'search') p = rd.tool;
      else if (rd.stage === 'turn') p = { u: 0, v: 0, a: rd.turn - 60 * RAD * rd.swing + (rd.lean || 0) };
      else { p = toolAt(rd, t); if (rd.stage === 'fit' && t < rd.mark.fit) clearOf(rd, p); }
      if (st.glide >= 1) return p;
      const k = ease(st.glide), f = st.from;                // on the way from one hand to the other
      return { u: mix(f.u - rd.off[0], p.u, k), v: mix(f.v - rd.off[1], p.v, k), a: mix(f.a, p.a, k) };
    }

    /* The plan as a line of dots: to the guess it will try next, or the way the hand will turn. */
    function route(rd, t, tool) {
      const m = rd.mark, out = [], arc = (from, to) => { for (let a = from; a > to; a -= 5 * RAD) out.push([-REACH * Math.cos(a), -REACH * Math.sin(a)]); };
      if (rd.visit) { if (rd.stage === 'turn') arc(rd.turn - 60 * RAD * rd.swing - 0.06, rd.turn - 62 * RAD); return out; }
      const turning = rd.moves.find(k => k.swing !== undefined && t >= k.t0 - 0.2 && t < k.t1);
      if (turning) { arc(Math.min(tool.a, turning.swing) - 0.06, turning.swing - 62 * RAD); return out; }
      const n = m.touch.filter(k => t >= k + (k === m.touch[0] ? 1 : 0.9)).length, to = rd.aims[n];
      if (t < m.shut || t >= m.fit + 0.75) return out;
      const du = tool.u - to.u, dv = tool.v - to.v, l = Math.hypot(du, dv);
      for (let k = 0; k < l - 0.1; k += 0.2) out.push([to.u + du / l * k, to.v + dv / l * k]);
      return out;
    }

    function stepOf(rd, t) {
      const m = rd.mark;
      if (rd.visit) return t >= m.open ? 'yours-done' : rd.stage === 'search' ? (!rd.dots.length ? 'yours' : rd.sides.size < 4 ? 'yours-found' : 'yours-ask') : rd.stage === 'turn' && rd.wrong ? 'yours-wrong' : 'yours-' + rd.stage;
      if (t >= m.open) return t >= m.real ? 'real' : 'done';
      if (t >= m.fit) return 'turn';
      if (t >= m.know) return 'know';
      const n = m.touch.filter(k => t >= k + 0.3).length;
      return n ? 'feel' + Math.min(n, 2) : t < m.shut ? 'look' : 'dark';
    }

    function render() {
      const rd = current(), t = st.t, L = st.eyes, dark = 1 - L, m = rd.mark, B = originOf(rd), park = ease(st.park);
      const tool = toolNow(rd, t), A = arm(tool, B, park), cam = camera(), solids = [], glows = [];
      view = cam; st.tool = tool;
      const put = (mesh, mat, color, look, more) => solids.push({ mesh, m: mat, color, mat: look, ...more });
      const PLASTIC = [0.36, 0], MATT = [0.55, 0], METAL = [0.3, 1];

      /* what a touch looks like: it runs along the spanner into the hand */
      const since = m.touch.map(k => t - k), hit = since.filter(k => k >= 0).length, last = hit ? since[hit - 1] : 99, know = t - m.know, free = t - m.free;
      const pulse = last < 0.6 ? [mix(0.2, -REACH, clamp(last / 0.42)), dark * (1 - ramp(0.4, 0.6, last))] : [99, 0];
      const felt = last < 2 ? dark * ramp(0.3, 0.45, last) * (1 - ramp(0.55, 1.5, last)) : 0;
      const strain = (rd.visit ? (rd.stage === 'turn' && rd.moving ? 1 : 0) : m.turn.reduce((s, k) => Math.max(s, ramp(0, 0.25, t - k) * (1 - ramp(0.75, 1.05, t - k))), 0)) * dark;

      /* table, shelf */
      put(M.table, at(0, 0, 0), COLOR.wood, [0.62, 0, 1], { cast: false });
      shelf.forEach(b => { if (L || b.line) put(b.mesh, b.m, b.color, MATT, { glass: dark, half: b.h, line: b.line }); });
      if (L) {
        const shake = last < 1 && !rd.visit ? Math.exp(-last * 6) * Math.sin(last * 70) : 0;
        put(M.eye, chain(at(1.05, 1.66, DEEP + 0.004), G.size(1.05, 1.05, 0.12)), [0.13, 0.19, 0.25], [0.7, 0], { cast: false });
        const mug = chain(at(0.15 + shake * 0.012, TOP, -1.55), rotY(0.75), rotZ(shake * 0.03));
        put(M.mug, mug, COLOR.mug, [0.3, 0]); put(M.tea, mug, COLOR.tea, [0.12, 0], { cast: false });
        put(M.pot, at(2.1, TOP, -1.7), COLOR.pot, MATT);
        put(M.leaves, chain(at(2.1, TOP, -1.7), rotZ(shake * 0.05)), COLOR.leaf, [0.45, 0]);
      }

      /* the arm */
      const base = at(...BASE), turnBase = chain(base, rotY(Math.atan2(-A.dir[2], A.dir[0])));
      put(M.foot, base, COLOR.dark, [0.45, 0]);
      put(M.studs, base, COLOR.cap, [0.4, 0]);
      put(M.column, turnBase, COLOR.white, PLASTIC);
      const joint = (mesh, cap, p, h) => {
        const j = along(p, add(p, A.side), [0, 1, 0]);
        put(mesh, j, COLOR.white, PLASTIC);
        put(cap, chain(j, at(0, h - 0.055, 0)), COLOR.cap, [0.4, 0]);
        put(cap, chain(j, rotX(Math.PI), at(0, h - 0.055, 0)), COLOR.cap, [0.4, 0]);
      };
      const seam = (m0, y, r) => put(M.band, chain(m0, at(0, y, 0), G.size(r, 1, r)), COLOR.seam, [0.6, 0]);
      const up = along(A.S, A.E, A.side), fo = along(A.E, A.W, A.side), la = at(A.hand[0], A.hand[1] + 0.4, A.hand[2]);
      put(M.upper, up, COLOR.white, PLASTIC); seam(up, UPPER * 0.3, 0.502); seam(up, UPPER * 0.72, 0.473);
      put(M.fore, fo, COLOR.white, PLASTIC); seam(fo, FORE * 0.3, 0.44); seam(fo, FORE * 0.68, 0.405);
      put(M.last, la, COLOR.white, PLASTIC); seam(la, 0.78, 0.38);
      seam(turnBase, 1.35, 0.608);
      joint(M.shoulder, M.capS, A.S, 0.74); joint(M.elbow, M.capE, A.E, 0.66); joint(M.wrist, M.capW, A.W, 0.55);
      const wrist = at(A.hand[0], A.hand[1] + 0.2, A.hand[2]), mine = 1 - park;
      put(M.sensor, wrist, COLOR.dark, [0.4, 0]);
      put(M.sensorLine, wrist, [0.80, 0.26, 0.02], [0.5, 0], { glow: TOUCH, pulse: [99, 0, 0, (0.12 * dark + felt * 1.8 + strain * 0.9) * mine] });
      put(M.clamp, chain(at(...A.hand), rotY(A.a)), COLOR.dark, [0.42, 0]);

      /* the spanner, and a ring to hold it by in the visitor's round */
      const tm = chain(at(B[0] + tool.u, TOOL_Y, B[2] - tool.v), rotY(tool.a)), glowing = { glow: TOOL, pulse: [pulse[0], pulse[1], 0, dark * 0.36] };
      put(M.spanner, tm, COLOR.tool, [0.34, 0], glowing);
      put(M.groove, tm, COLOR.groove, [0.5, 0], glowing);
      if (rd.visit && park > 0.02 && free < 0) {
        const rm = chain(tm, at(-REACH, 0, 0)), breathe = rd.held ? 1 : 0.7 + 0.3 * Math.sin(performance.now() / 260);
        glows.push({ mesh: M.grip, m: rm, tint: [1, 1, 1, 0.9 * park * breathe] }, { mesh: M.grip, m: rm, tint: [1, 1, 1, 0.14 * park * breathe], grow: 0.05 });
      }

      /* the bolt: with closed eyes it only shows once its shape is known */
      const turned = rd.visit ? rd.swing : m.turn.reduce((sum, k) => sum + ease((t - k) / 0.96), 0), sure = ramp(0, 0.35, know);
      const pose = free < 0 ? chain(at(B[0], B[1] - turned * 0.06, B[2]), rotY(rd.turn - turned * 60 * RAD)) : falling(free, SLOTS[st.loose.length % 3], B);
      put((L ? M.bolt : M.head)[rd.shape], pose, COLOR.steel, METAL, { alpha: L ? 1 : ramp(0, 0.5, know), glow: GUESS, pulse: [99, 0, 0, dark * (0.13 + 0.45 * ramp(0, 0.3, know) * (1 - ramp(0.4, 1.4, know)))] });
      st.loose.forEach((name, i) => put(M.bolt[name], chain(at(SLOTS[i][0], HEAD, SLOTS[i][2]), rotY(0.6)), COLOR.steel, METAL));

      /* what it could be: every touch leaves fewer */
      if (dark) rd.guesses.forEach((g, i) => {
        const gone = g.gone === NEVER ? 0 : ramp(g.gone, g.gone + 0.7, t), s = i === 0 ? sure : 0, spot = rd.visit ? null : rd.touches[0].at;
        const born = rd.visit ? 1 : ease((since[0] - 0.3 - i * 0.05) / 0.6);
        const a = (rd.visit ? sure : born) * (1 - gone) * (i === 0 ? mix(1, 0.45, ramp(0.9, 2.0, know)) * (free < 0 ? 1 : 0) : 1);
        if (a < 0.01) return;
        const by = i === 0 ? turned : 0, u = spot ? mix(spot[0], g.u, born) : g.u, v = spot ? mix(spot[1], g.v, born) : g.v;
        const gm = chain(at(B[0] + u, B[1] - by * 0.06 - gone * gone * 0.9, B[2] - v), rotY(g.a - by * 60 * RAD), rotX(gone * (i % 2 ? 0.7 : -0.7)));
        const best = s || (g === rd.aims[hit] ? ramp(0.7, 1.1, last) : 0);
        glows.push({ mesh: M.ghostFill[g.shape], m: gm, tint: [...GUESS, a * mix(0.022, 0.13, best)] }, { mesh: M.ghost[g.shape], m: gm, tint: [...GUESS, a * mix(0, 0.16, best)], grow: 0.03 });
        glows.push({ mesh: M.ghost[g.shape], m: gm, tint: [...GUESS, a * mix(0.26, 1.1, best)] });
        if (s) glows.push({ mesh: M.ghostLow[g.shape], m: gm, tint: [...GUESS, a * 0.55 * s] });
      });

      /* touches: a flash, a ring, and a mark that stays */
      const spot = { p: [B[0], TOOL_Y, B[2]], c: [0, 0, 0] }, keep = 1 - ramp(0.2, 1.2, know);
      if (dark) {
        rd.touches.forEach((k, i) => {
          if (since[i] < 0) return;
          const p = [B[0] + k.at[0], TOOL_Y, B[2] - k.at[1]], s = since[i], flash = Math.exp(-s * 3.2);
          glows.push({ m: facing(p, 0.5 + 0.35 * flash, cam.view), tint: [1, 0.5, 0.1, flash * 1.5 + (rd.visit ? 0 : 0.5 * keep)], shape: [1, 0, 0], top: true });
          glows.push({ m: flat(p, 1.5), tint: [1, 0.55, 0.15, Math.exp(-s * 3.4) * 1.1], shape: [2, clamp(0.08 + s * 1.15), 0.05], top: true });
          if (i === hit - 1) { spot.p = add(p, [0, 0.25, 0]); spot.c = scale(TOUCH, flash * 3.2 + 0.25 * keep); }
        });
        if (free < 0) rd.dots.forEach(d => {
          const p = [B[0] + d.at[0], TOOL_Y + 0.1, B[2] - d.at[1]], a = 1 - 0.6 * ramp(0.8, 2, know);
          glows.push({ m: facing(p, 0.24 + 0.16 * Math.exp((d.t - t) * 4), cam.view), tint: [1, 0.5, 0.1, 0.7 * a], shape: [1, 0, 0], top: true }, { m: facing(p, 0.055, cam.view), tint: [1, 0.74, 0.36, a], shape: [4, 0, 0], top: true });
        });
        if (strain > 0.01) [[0.3, 0.4], [-0.3, -0.4]].forEach(([x, y]) => {
          const c = Math.cos(tool.a), s = Math.sin(tool.a);
          glows.push({ m: facing([B[0] + c * x - s * y, TOOL_Y + 0.05, B[2] - s * x - c * y], 0.42, cam.view), tint: [1, 0.5, 0.1, strain * 0.95], shape: [1, 0, 0], top: true });
        });
        if (felt > 0.01) glows.push({ m: facing(rd.visit ? [B[0] + tool.u - REACH * Math.cos(tool.a), TOOL_Y, B[2] - tool.v + REACH * Math.sin(tool.a)] : [A.hand[0], TOOL_Y + 0.3, A.hand[2]], 1.0, cam.view), tint: [1, 0.5, 0.1, felt * 0.3], shape: [1, 0, 0], top: true });
        route(rd, t, tool).forEach((p, i) => glows.push({ m: facing([B[0] + p[0], TOOL_Y + 0.12, B[2] - p[1]], 0.062, cam.view), tint: [1, 1, 1, i ? 0.8 : 1], shape: [4, 0, 0], top: true }));
      }
      const under = L ? [{ m: chain(at(-2, -0.95, 0), rotX(-Math.PI / 2), G.size(7.8, 5, 1)), tint: [0.02, 0.05, 0.08, 0.34], shape: [3, 0, 0] }] : [];

      const cp = (p, r) => [p[0], p[1], p[2], r], capA = [], capB = [];
      [[[BASE[0], 0, BASE[2]], A.S, 0.62, 0.62], [A.S, A.E, 0.52, 0.47], [A.E, A.W, 0.46, 0.4], [A.W, add(A.hand, [0, 0.1, 0]), 0.4, 0.42],
        [[B[0] + tool.u - 2.6 * Math.cos(tool.a), TOOL_Y, B[2] - tool.v + 2.6 * Math.sin(tool.a)], [B[0] + tool.u - Math.cos(tool.a), TOOL_Y, B[2] - tool.v + Math.sin(tool.a)], 0.3, 0.3], [[2.1, TOP, -1.7], [2.1, TOP + 0.5, -1.7], 0.36, 0.36]
      ].forEach(([a, b, ra, rb]) => { capA.push(...cp(a, ra)); capB.push(...cp(b, rb)); });
      R.draw({
        solids, glows, under, eye: cam.eye, vp: cam.vp, key: norm([-0.42, 0.86, 0.5]), light: L, keyPower: L ? 2.75 : 0.045,
        caps: { a: capA, b: capB }, box: [-0.95, -DEEP, 3.05, DEEP], spot, feel: { p: [B[0], 3.0, B[2] + 0.1], c: scale([0.26, 0.40, 0.55], dark * (0.24 + 0.9 * ramp(0, 0.3, know) * (1 - ramp(0.6, 2, know)))) },
        sky: L ? [0.50, 0.545, 0.60] : [0.025, 0.038, 0.057], ground: L ? [0.33, 0.29, 0.25] : [0.010, 0.012, 0.016], rim: scale([0.13, 0.27, 0.42], dark * 1.25)
      });

      const step = stepOf(rd, t), key = step + st.serial;
      if (key !== st.key) { st.key = key; if (options.onStep) options.onStep(step, { shape: rd.shape, not: rd.not, right: rd.answer === rd.shape, hidden: st.hidden && !rd.visit }); }
      if (options.onLids) {                                  // the page draws the eyelids over the picture
        const b = st.blink, closing = st.goal === 0;
        if (b >= 1) options.onLids(0, 0);
        else if (closing) options.onLids(clamp(b / 0.42), b < 0.42 ? 1 : 1 - ramp(0.42, 1, b));
        else options.onLids(b < 0.3 ? 1 : 1 - ease((b - 0.3) / 0.7), b < 0.3 ? ramp(0, 0.3, b) : 1);
      }
      if (options.onFrame) options.onFrame(api);
    }

    /* ---------- running ---------- */

    /* On a slow machine, draw fewer pixels. If that does not help, the pixels were not the reason: take the sharp picture back. */
    let raf = 0, before = 0, sum = 0, n = 0, base = 0, sharp = 1, settled = false, late = 0, eyes = 1;
    function pace(mean) {
      const q = st.quality || 1;
      if (base && mean > base * 0.88) { st.quality = sharp; settled = true; resize(); }
      else if (mean > 0.025 && q > 0.6) { base = mean; sharp = q; st.quality = q * 0.75; resize(); }
      else base = 0;
    }
    function tick(now) {
      raf = requestAnimationFrame(tick);
      const gap = (now - before) / 1000 || 0, dt = clamp(gap, 0, 0.1);
      before = now;
      late = gap < 0.1 ? 0 : late + 1;                      // one long gap is a hiccup or another tab, several in a row are a slow machine
      if (st.eyes !== eyes) { eyes = st.eyes; sum = n = base = 0; }      // the dark picture takes longer: only compare like with like
      if (!settled && (!late || late > 5)) { sum += gap; if (++n === 50 || sum > 2.5) { pace(sum / n); sum = n = 0; } }
      advance(dt);
      render();
    }
    function look(open) { if (st.goal !== open) { st.goal = open; st.blink = 0; } }
    function collect(shape) { st.loose = (st.loose.length < 3 ? st.loose : []).concat(shape); }
    function begin(rd, mine) { st.rd = rd; st.hidden = mine; st.own = false; st.serial++; if (st.loose.length > 2) st.loose = []; }
    const end = () => { const B = originOf(current()), p = st.tool; return [B[0] + p.u - REACH * Math.cos(p.a), TOOL_Y, B[2] - p.v + REACH * Math.sin(p.a)]; };      // the end of the spanner that is held
    function advance(dt) {
      st.park = clamp(st.park + (st.visit ? dt : -dt) / 1.0);
      st.glide = Math.min(1, st.glide + dt / 0.9);
      const k = 1 - Math.exp(-dt * (options.glideIn && !st.serial && st.t < 3 ? 1.5 : 7));
      st.yaw += (st.wantYaw - st.yaw) * k; st.pitch += (st.wantPitch - st.pitch) * k;
      let rd = current();
      if (rd.visit) { play(rd, dt); rd = current(); }
      else if (st.park === 0) {                             // the robot starts once it has its spanner back
        st.t += dt;
        if (st.t >= rd.length) { collect(rd.shape); st.t = 0; st.count++; begin(roundOf(ORDER[st.count % 3], Math.floor(st.count / 3)), false); rd = st.rd; }
      }
      if (!st.own) look(st.t >= rd.mark.shut && st.t < rd.mark.open ? 0 : 1);
      if (st.blink < 1) {
        const was = st.blink;
        st.blink = Math.min(1, was + dt / 0.9);
        if (was < 0.42 && st.blink >= 0.42 && !st.goal) st.eyes = 0;
        if (was < 0.3 && st.blink >= 0.3 && st.goal) { st.eyes = 1; st.zoom = 1; }
      } else if (st.eyes !== st.goal) { st.eyes = st.goal; st.zoom = st.goal; }
      if (!st.eyes) st.zoom = Math.max(0, st.zoom - dt / 1.5);
    }
    function play(rd, dt) {
      st.t += dt;
      const t = st.t, m = rd.mark;
      if (rd.until && t > rd.until) { rd.until = 0; rd.goal = { ...rd.tool }; }      // let go: it only finishes the last bit of the way
      if (rd.stage === 'search' && st.glide >= 1) { if (search(rd, t, dt) && options.onTouch) options.onTouch(); }
      if (rd.stage === 'fit' && t >= m.fit + 0.8) { rd.stage = 'turn'; rd.idle = 0; }
      if (rd.stage === 'turn') {
        rd.idle += dt;
        rd.moving = false;
        rd.lean = mix(rd.lean || 0, rd.held && rd.wrong ? 0.05 : 0, clamp(dt * 12));      // it gives a little and stops: loosening goes the other way
        if (rd.idle > 3.5) { rd.want = 1; rd.wrong = false; }      // nobody gets stuck: it finishes by itself
        if ((rd.want || 0) > rd.swing) { rd.swing = Math.min(rd.want, rd.swing + dt / 0.8); rd.moving = true; }
        if (rd.swing >= 0.98) {
          const end = rd.turn - 60 * RAD * rd.swing, tr = track(t + 0.1), home = { u: HOME.u - rd.off[0], v: HOME.v - rd.off[1], a: HOME.a };
          rd.stage = 'free'; m.free = t + 1.25; m.open = t;
          tr.go(1.5, behind(0, end), behind(1.5, end), home); tr.wait(1, home);
          rd.moves = tr.moves; rd.length = t + 3;
        }
      }
      if (t >= rd.length) rd.over = true;
      if (t >= rd.length + 2) api.give();                   // the robot goes on by itself
    }
    function handOver() {                                   // remember where the spanner is, to glide from there
      const rd = current(), p = st.tool;
      st.from = { u: p.u + rd.off[0], v: p.v + rd.off[1], a: p.a };
      st.glide = 0; st.t = 0; st.own = false;
    }
    /* Where a point of the picture lies in the plane of the spanner, seen from the bolt. */
    function onPlane(x, y) {
      const v = view.view, dx = ((x / W * 2 - 1) - (frame.x * 2 - 1)) * (W / H) / view.f, dy = ((1 - y / H * 2) - (1 - frame.y * 2)) / view.f, B = originOf(current());
      const d = [0, 1, 2].map(i => dx * v[i * 4] + dy * v[i * 4 + 1] - v[i * 4 + 2]), k = (TOOL_Y - view.eye[1]) / d[1];
      return { u: view.eye[0] + d[0] * k - B[0], v: B[2] - (view.eye[2] + d[2] * k) };
    }
    const around = p => Math.atan2(-p.v, -p.u);
    let grip = null;
    const aim = (rd, u, v) => { rd.goal = { u: clamp(u + rd.off[0], -2.35, 0.65) - rd.off[0], v: clamp(v + rd.off[1], -1.78, 1.78) - rd.off[1] }; };
    const swingTo = (rd, a) => {
      const k = (rd.turn - a) / (60 * RAD);
      if (k > (rd.want || 0)) rd.want = clamp(k);
      rd.ref = rd.wrong ? Math.min(rd.ref, k) : Math.max(rd.ref, k);
      if (rd.wrong ? k > rd.ref + 0.06 : k < rd.ref - 0.12) { rd.wrong = !rd.wrong; rd.ref = k; }      // clearly pulled the other way
      rd.idle = 0;
    };

    const api = {
      ready: R.ready,
      play() { if (!raf) { before = performance.now(); raf = requestAnimationFrame(tick); } },
      pause() { cancelAnimationFrame(raf); raf = 0; },
      get playing() { return !!raf; },
      /* eyes open or closed, when somebody presses the button */
      eyes(open) { st.own = true; if (raf) look(open ? 1 : 0); else { st.goal = st.eyes = st.zoom = open ? 1 : 0; st.blink = 1; render(); } },
      get open() { return st.goal === 1; },
      turn(yaw, pitch) { st.wantYaw = clamp(yaw, -10, 38); st.wantPitch = clamp(pitch, -14, 24); },
      /* the visitor's round */
      take(k) { api.give(); handOver(); st.visit = visit(k); st.serial++; },
      give() {
        if (!st.visit) return;
        handOver();
        if (st.visit.over) collect(st.visit.shape);
        st.visit = null; begin(roundOf(ORDER[++st.count % 3], Math.floor(st.count / 3)), false);
      },
      /* the visitor hides a bolt and the robot finds it by itself */
      hide(shape) { api.give(); handOver(); begin(roundOf(shape, hidden[shape]++), true); st.t = 1.2; },
      get visiting() { return !!st.visit; },
      grab(x, y) {
        const rd = st.visit;
        if (!rd) return;
        const p = onPlane(x, y);
        rd.held = true; rd.until = 0; rd.wrong = false; rd.ref = rd.swing;
        grip = rd.stage === 'turn' ? { a: rd.turn - 60 * RAD * rd.swing - around(p) } : { u: rd.tool.u - p.u, v: rd.tool.v - p.v };
      },
      move(x, y) {
        const rd = st.visit;
        if (!rd || !grip) return;
        const p = onPlane(x, y);
        if (rd.stage === 'search' && grip.a === undefined) aim(rd, p.u + grip.u, p.v + grip.v);
        else if (rd.stage === 'turn') { if (grip.a === undefined) api.grab(x, y); else swingTo(rd, around(p) + grip.a); }
      },
      release() { grip = null; const rd = st.visit; if (rd) { rd.held = rd.wrong = false; if (rd.stage === 'search') rd.until = st.t + 0.3; } },
      nudge(du, dv) { const rd = st.visit; if (!rd) return; if (rd.stage === 'turn') { rd.want = Math.min(1, (rd.want || rd.swing) + 0.2); rd.idle = 0; } else if (rd.stage === 'search') aim(rd, rd.goal.u + du, rd.goal.v + dv); },
      answer(shape) {
        const rd = st.visit;
        if (!rd || rd.stage !== 'search' || !rd.dots.length) return;
        const A = rd.turn, from = { ...rd.tool }, tr = track(st.t + 1.5);
        rd.answer = shape; rd.stage = 'fit'; rd.mark.know = st.t + 0.1; grip = null;
        tr.go(1.3, from, { u: Math.min(from.u - 0.9, -1.75), v: from.v * 0.75, a: from.a / 2 }, behind(1.75, A));
        rd.mark.fit = tr.now();
        tr.go(0.75, behind(1.75, A), behind(0, A)); tr.wait(9, behind(0, A));
        rd.moves = tr.moves;
      },
      show(shape, n, t, open) { begin(roundOf(shape, n), false); st.t = t; st.own = true; if (open !== undefined) { st.goal = st.eyes = st.zoom = open; st.blink = 1; } resize(); render(); },
      step(dt) { advance(dt); render(); },
      resize() { resize(); render(); },
      round: roundOf,
      where(p) { const q = point(view.vp, p); return [(q[0] * 0.5 + 0.5) * W, (0.5 - q[1] * 0.5) * H]; },
      get handle() { return api.where(end()); },
      get edge() { const p = end(); p[2] += 0.5; return api.where(p)[1]; },      // how far down the ring around it goes
      state: st
    };
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); api.pause(); if (options.onLost) options.onLost(); });
    return api;
  }
  window.BoltScene = BoltScene;
})();
