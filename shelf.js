/* One more book on a full shelf.

   The books follow a small quasi-static model in the spirit of the book-insertion paper: the hand pulls the new
   book through a spring, springs hold the neighbours in place, and bodies push each other apart where they touch.
   Every frame looks for the point where all of these balance.

   State q = [x, y, tilt, shiftL, shiftR]
   x, y, tilt: centre and angle of the new book. y points into the shelf, y = 0 is the shelf front. */
(function () {
  'use strict';
  const G = window.GL3;
  if (!G) return;

  const W = 56, L = 170;              // new book: thickness, depth
  const GAP = W / 2;                  // free space between the neighbours
  const DEPTH = 188;                  // back wall
  const BW = 48, BH = 172;            // neighbouring book
  const ROOM = 46;                    // how far a neighbour can be pushed aside
  const R = 4;                        // corner radius
  const K = { hand: 2, twist: 60000, shelf: 0.24, contact: 50 };
  const DAMP = [0.08, 0.08, 2600, 0.02, 0.02];
  const PULL = 60;                    // the hand is never further than this from the book: a force limit
  const AIM = 0.79 * Math.PI / 180;   // tilt per unit of sideways hand motion, once it is past half the gap
  const HW = W / 2, HL = L / 2, N = 5;
  const REST = { x: 0, y: -196 }, HOME = { x: 0, y: -24 };

  /* ---------- model ---------- */

  function boxDist(px, py, hx, hy) {  // signed distance to a rounded box and its outward normal
    const qx = Math.abs(px) - hx + R, qy = Math.abs(py) - hy + R;
    const sx = px < 0 ? -1 : 1, sy = py < 0 ? -1 : 1;
    if (qx > 0 && qy > 0) { const l = Math.hypot(qx, qy); return [l - R, sx * qx / l, sy * qy / l]; }
    return qx > qy ? [qx - R, sx, 0] : [qy - R, 0, sy];
  }

  function arc(cx, cy, from, to) {    // points along a rounded corner
    const out = [];
    for (let i = 0; i <= 8; i++) {
      const a = (from + (to - from) * i / 8) * Math.PI / 180;
      out.push([cx + R * Math.cos(a), cy + R * Math.sin(a)]);
    }
    return out;
  }

  // Only corners are sampled: between straight-edged bodies every contact involves a corner of one of them.
  const bookPts = [...arc(HW - R, HL - R, 0, 90), ...arc(R - HW, HL - R, 90, 180)];
  const innerCorner = s => arc(s * (R - BW / 2), R - BH / 2, s < 0 ? -90 : 180, s < 0 ? 0 : 270);
  const SIDES = [{ s: -1, i: 3, pts: innerCorner(-1) }, { s: 1, i: 4, pts: innerCorner(1) }];

  // Energy at q. With H and g given, also adds the gradient and the (Gauss-Newton) Hessian.
  function energy(q, hand, tilt, prev, dt, H, g, touch) {
    let E = 0;
    const J = new Float64Array(N);
    const add = (r, k) => {
      E += 0.5 * k * r * r;
      if (!H) return;
      for (let i = 0; i < N; i++) {
        if (!J[i]) continue;
        g[i] += k * r * J[i];
        for (let j = 0; j < N; j++) H[i * N + j] += k * J[i] * J[j];
      }
    };
    const single = (i, r, k) => { J.fill(0); J[i] = 1; add(r, k); };

    const c = Math.cos(q[2]), s = Math.sin(q[2]);
    for (let i = 0; i < N; i++) single(i, q[i] - prev[i], DAMP[i] / dt);
    J.fill(0); J[0] = 1; J[2] = HL * c; add(q[0] + HL * s - hand.x, K.hand);
    J.fill(0); J[1] = 1; J[2] = HL * s; add(q[1] - HL * c - hand.y, K.hand);
    single(2, q[2] - tilt, K.twist);

    for (const b of SIDES) {
      single(b.i, q[b.i], K.shelf);
      const over = Math.abs(q[b.i]) - ROOM;
      if (over > 0) single(b.i, Math.sign(q[b.i]) * over, K.contact);

      const bx = b.s * (GAP + BW) / 2 + q[b.i], by = BH / 2;
      let fx = 0, fy = 0, wx = 0, wy = 0, w = 0;
      const hit = (px, py, nx, ny, depth, m) => {   // n: outward normal of the body that is entered
        const rx = px - q[0], ry = py - q[1], f = K.contact * depth;
        J.fill(0);
        J[0] = m * nx; J[1] = m * ny; J[2] = m * (ny * rx - nx * ry); J[b.i] = -m * nx;
        add(depth, K.contact);
        fx -= m * nx * f; fy -= m * ny * f; wx += px * f; wy += py * f; w += f;
      };
      for (const p of bookPts) {      // corners of the new book inside the neighbour
        const px = q[0] + c * p[0] - s * p[1], py = q[1] + s * p[0] + c * p[1];
        const d = boxDist(px - bx, py - by, BW / 2, BH / 2);
        if (d[0] < 0) hit(px, py, d[1], d[2], -d[0], -1);
      }
      for (const p of b.pts) {        // corner of the neighbour inside the new book
        const px = bx + p[0], py = by + p[1], ux = px - q[0], uy = py - q[1];
        const d = boxDist(c * ux + s * uy, c * uy - s * ux, HW, HL);
        if (d[0] < 0) hit(px, py, c * d[1] - s * d[2], s * d[1] + c * d[2], -d[0], 1);
      }
      if (touch) touch.push(w > 0 ? { x: wx / w, y: wy / w, fx, fy } : null);   // force on the new book
    }

    for (const p of bookPts) {        // back wall
      const over = q[1] + s * p[0] + c * p[1] - DEPTH;
      if (over > 0) { J.fill(0); J[1] = 1; J[2] = c * p[0] - s * p[1]; add(over, K.contact); }
    }
    return E;
  }

  function solve(H, g) {              // H d = -g by Cholesky
    const l = new Float64Array(N * N), d = new Float64Array(N);
    for (let i = 0; i < N; i++) for (let j = 0; j <= i; j++) {
      let v = H[i * N + j];
      for (let k = 0; k < j; k++) v -= l[i * N + k] * l[j * N + k];
      l[i * N + j] = i === j ? Math.sqrt(Math.max(v, 1e-9)) : v / l[j * N + j];
    }
    for (let i = 0; i < N; i++) { let v = -g[i]; for (let k = 0; k < i; k++) v -= l[i * N + k] * d[k]; d[i] = v / l[i * N + i]; }
    for (let i = N - 1; i >= 0; i--) { let v = d[i]; for (let k = i + 1; k < N; k++) v -= l[k * N + i] * d[k]; d[i] = v / l[i * N + i]; }
    return d;
  }

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  // Near the middle the book stays straight; further out it tilts, so that its front corner points into the gap.
  const aim = x => Math.sign(x) * clamp(AIM * (Math.abs(x) - GAP / 2), 0, 0.58);
  const start = () => [REST.x, REST.y + HL, 0, 0, 0];
  const grip = q => ({ x: q[0] + HL * Math.sin(q[2]), y: q[1] - HL * Math.cos(q[2]) });

  // Move the balance one frame on. `want` is where the hand would like to be.
  function step(q, want, dt) {
    const from = grip(q), far = Math.hypot(want.x - from.x, want.y - from.y), u = Math.min(1, PULL / (far || 1));
    const hand = { x: from.x + (want.x - from.x) * u, y: from.y + (want.y - from.y) * u };
    const prev = q.slice(), tilt = aim(hand.x);
    for (let it = 0; it < 12; it++) {
      const H = new Float64Array(N * N), g = new Float64Array(N);
      const E = energy(q, hand, tilt, prev, dt, H, g);
      const d = solve(H, g);
      const big = Math.max(Math.abs(d[0]), Math.abs(d[1]), Math.abs(d[2]) * HL, Math.abs(d[3]), Math.abs(d[4]));
      let a = Math.min(1, 6 / big), next = q;
      for (let k = 0; k < 6; k++, a /= 2) {
        next = q.map((v, i) => v + a * d[i]);
        if (energy(next, hand, tilt, prev, dt) <= E) break;
      }
      q = next;
      if (big < 1e-3) break;
    }
    const touch = [];
    energy(q, hand, tilt, prev, dt, null, null, touch);
    const at = grip(q);
    return { q, hand, touch, grip: at, force: K.hand * Math.hypot(hand.x - at.x, hand.y - at.y) };
  }

  const inserted = q => q[1] - HL > HOME.y - 8 && Math.abs(q[2]) < 0.05;

  // Smooth curve through [time, x, y] waypoints.
  function along(path, t) {
    const n = path.length;
    if (t <= path[0][0]) return { x: path[0][1], y: path[0][2] };
    if (t >= path[n - 1][0]) return { x: path[n - 1][1], y: path[n - 1][2] };
    let i = 0; while (t > path[i + 1][0]) i++;
    const a = path[i], b = path[i + 1], h = b[0] - a[0], u = (t - a[0]) / h;
    const slope = (k, c) => (k === 0 || k === n - 1) ? 0 : (path[k + 1][c] - path[k - 1][c]) / (path[k + 1][0] - path[k - 1][0]);
    const at = c => (2 * u ** 3 - 3 * u ** 2 + 1) * a[c] + (u ** 3 - 2 * u ** 2 + u) * h * slope(i, c)
      + (3 * u ** 2 - 2 * u ** 3) * b[c] + (u ** 3 - u ** 2) * h * slope(i + 1, c);
    return { x: at(1), y: at(2) };
  }

  const STRAIGHT = [[0, 0, -196], [1.2, 0, -110], [2.5, 0, -110], [3.3, 0, -196]];
  const WEDGE = [[0, 0, -196], [0.9, 42, -188], [1.8, 42, -160], [3.0, 15, -157], [3.8, 8, -120], [4.9, 0, -24]];

  /* ---------- the set: 40 of the model's units are 1 here, as in the opening scene ---------- */

  const { add, scale, norm, at, rotX, rotY, rotZ, chain, along: aim3, basis, point, lathe, extrude, join, roundRect } = G;
  const U = 1 / 40, RAD = Math.PI / 180, FLOOR = 0.25, TOP = 5.32, TALL = 4.9, SLACK = 44, HOLD = 2.6;
  const mix = (a, b, t) => a + (b - a) * t, srgb = s => [1, 3, 5].map(i => Math.pow(parseInt(s.slice(i, i + 2), 16) / 255, 2.2));
  const world = (x, y, h) => [x * U, h, -y * U];
  /* the other books: thickness, depth, height, cover, label. The first three on each side lean and make room, the rest stand. */
  const ROWS = [
    [[28, 164, 188, '#c9b79c', '#7a6040'], [40, 170, 176, '#8397a3', '#dfe6ea'], [30, 158, 196, '#e3ded2', '#8d8a80'], [36, 170, 184, '#59707f', '#c8d3da'], [50, 166, 170, '#d8c9ab', '#857049'], [32, 172, 192, '#a9b4b8', '#4f5b62']],
    [[34, 168, 184, '#a3b1b8', '#51606a'], [26, 160, 194, '#ddd2bb', '#8a744f'], [38, 172, 178, '#6b7f8c', '#d9e1e6'], [40, 164, 190, '#e6e1d6', '#928d80'], [28, 170, 174, '#b9a689', '#6b5536'], [46, 168, 186, '#8b9ea9', '#e2e8eb']]
  ];
  const BY = [['#dcd6c8', '#8a857a'], ['#93a5af', '#e4eaed']];      // the two next to the gap
  const TOOL = '#1d5fe0', PAPER = [0.60, 0.535, 0.41];

  function bookMeshes(R, w, l, h) {
    const x = w * U / 2, y = l * U / 2, c = 0.07, r = Math.min(0.13, x * 0.4), H = h * U;
    const spine = (x, y, r) => Array.from({ length: 9 }, (_, i) => { const a = (i / 8 - 0.5) * Math.PI; return [x * Math.sin(a), -y + r * (1 - Math.cos(a))]; });      // slightly round
    const inner = spine(x - c, y - c, r).reverse();
    const cover = [[-x, y], ...spine(x, y, r), [x, y], [x - c, y], ...inner, [-x + c, y]];
    const band = (y0, y1) => { const k = 0.012, o = spine(x + k, y + k, r); return extrude([...o, ...spine(x - c, y - c, r).reverse()], y0, y1, 0, 0.9); };
    return {
      cover: R.mesh(extrude(cover, 0, H, 0, 0.7)),
      pages: R.mesh(extrude([[-x + c, -y + r + c], [x - c, -y + r + c], [x - c, y - 0.1], [-x + c, y - 0.1]], 0.06, H - 0.11, 0)),
      trim: R.mesh(join(band(H * 0.62, H * 0.84), band(H * 0.12, H * 0.15), band(H * 0.9, H * 0.915)))
    };
  }

  function ShelfScene(canvas, options = {}) {
    const R = G.Renderer(canvas);
    if (!R) return null;
    const book = ([w, l, h, color, ink]) => ({ w, l, h, color: srgb(color), ink: srgb(ink), mesh: bookMeshes(R, w, l, h) });
    const rows = ROWS.map(r => r.map(book)), by = BY.map(c => book([BW, BH, TALL / U, ...c])), mine = book([W, L, TALL / U, TOOL, '#ffffff']);
    const wide = ROWS.map(r => r.reduce((s, b) => s + b[0], GAP / 2 + BW + SLACK + 8)), M = {};
    const box = (x0, x1, y0, y1, z0, z1) => extrude([[x0, -z1], [x1, -z1], [x1, -z0], [x0, -z0]], y0, y1, 0.025);
    const [XL, XR] = wide.map(v => v * U), BACK = (DEPTH + 4) * U, SIDE = 5.55;
    M.table = R.mesh(extrude([[-24, -24], [24, -24], [24, 20], [-24, 20]], -0.3, 0, 0));
    M.case = R.mesh(join(box(-XL - 0.16, XR + 0.16, 0, FLOOR, -BACK, 0.12), box(-XL - 0.16, XR + 0.16, FLOOR, SIDE, -BACK - 0.16, -BACK), box(-XL - 0.16, -XL, FLOOR, SIDE, -BACK, 0.12), box(XR, XR + 0.16, FLOOR, SIDE, -BACK, 0.12)));
    /* the hand: x across the book, z away from its spine, held at half height */
    M.palm = R.mesh(join(extrude(roundRect(-0.82, -1.3, 0.82, -0.62, 0.2, 5), HOLD - 0.42, HOLD + 0.42, 0.05),
      ...[-1, 1].map(s => box(...[s * 0.73, s * 1.0].sort((a, b) => a - b), HOLD - 0.3, HOLD + 0.3, -0.85, 0.95))));
    M.wrist = R.mesh(lathe([[0, 0], [0.46, 0], [0.5, 0.05], [0.5, 1.1], [0.46, 1.25], [0, 1.25]], 48));
    M.band = R.mesh(lathe([[0, 0], [0.5, 0], [0.54, 0.03], [0.54, 0.19], [0.5, 0.22], [0, 0.22]], 48));
    M.line = R.mesh(lathe([[0.53, 0.08], [0.55, 0.085], [0.55, 0.14], [0.53, 0.145]], 48));
    M.joint = R.mesh(lathe([[0, -0.6], [0.5, -0.6], [0.56, -0.57], [0.59, -0.5], [0.59, 0.5], [0.56, 0.57], [0.5, 0.6], [0.4, 0.6], [0.4, 0.55], [0, 0.55]], 48));
    M.cap = R.mesh(lathe([[0, 0], [0.38, 0], [0.38, 0.03], [0.36, 0.05], [0, 0.05]], 40));
    M.seam = R.mesh(lathe([[0.98, -0.035], [1.004, -0.03], [1.004, 0.03], [0.98, 0.035]], 48));
    M.fore = R.mesh(lathe([[0.5, 0], [0.56, 4], [0.62, 12]], 48));
    const WHITE = [0.80, 0.815, 0.83], DARK = [0.035, 0.045, 0.06], BOARD = [0.80, 0.80, 0.785], WOOD = [0.62, 0.40, 0.215];
    const ELBOW = [4.6, 7.2, 14.5];

    /* ---------- state ---------- */

    const st = { q: start(), want: { ...REST }, hand: { ...REST }, res: null, queue: [], step: '', own: false, held: false, idle: 0, t: 0, plan: 0, side: 1, done: 0, spots: [0, 1].map(() => ({ x: 0, y: 0, a: 0 })), still: 0 };
    const DOTS = Array.from({ length: 400 }, (_, i) => along(WEDGE, i / 399 * 4.9)).reduce((a, p) => { const l = a[a.length - 1]; if (!l || Math.hypot(p.x - l.x, p.y - l.y) > 12) a.push(p); return a; }, []);
    const tell = (step, anyway) => { if (anyway || st.step !== step) { st.step = step; if (options.onChange) options.onChange(step, st.own); } };
    const stay = (p, s) => ({ path: [[0, p.x, p.y], [s, p.x, p.y]] });
    const home = () => Math.hypot(st.hand.x - REST.x, st.hand.y - REST.y) > 3 ? [{ quiet: true, path: [[0, st.hand.x, st.hand.y], [0.9, REST.x, REST.y]] }] : [];
    const wedge = () => ({ path: WEDGE, start() { st.plan = 1; st.side = 1; st.done = 0; tell('plan'); } });
    const waits = () => ({ ...stay(REST, 0.1), start() { st.own = true; st.idle = 0; st.plan = 0; tell('turn', true); } });

    /* the robot's round: straight in fails, so one corner first */
    function robot(short) {
      st.own = false; st.held = false; st.plan = 0; st.still = 0;
      st.queue = [...home(), ...(short ? [] : [{ ...stay(REST, 1.6), start() { tell('ask', true); } }, { path: STRAIGHT }, stay(REST, 0.6)]), wedge(), stay(HOME, 2.8), { quiet: true, path: [[0, HOME.x, HOME.y], [1, REST.x, REST.y]] }, waits()];
    }

    function judge(r) {
      const q = st.q, lead = q[1] + Math.cos(q[2]) * L / 2 + Math.abs(Math.sin(q[2])) * W / 2;      // the foremost corner
      if (inserted(q)) { if (st.step !== 'in') { tell('in'); st.plan = 0; } }
      else if (st.step === 'in') { if (st.own && lead < DEPTH - 40) tell('open'); }
      else if (lead > 5) { const now = Math.abs(q[2]) > 0.05 ? 'corner' : 'open'; if (st.step !== now) tell(now); }
      else if (lead < -12 && (st.step === 'corner' || st.step === 'open')) tell(st.own ? 'turn' : 'plan');
      else if (r.force > 50 && lead < 8 && (st.own || !st.plan)) { if (st.own && !st.plan) { st.plan = 1; st.done = 0; st.side = st.hand.x < -4 ? -1 : 1; } tell('stuck'); }
    }

    function advance(dt) {
      st.t += dt;
      if (st.own && !st.held) st.idle += dt; else st.idle = 0;
      if (st.own && st.idle > 11 && options.demo !== false) robot();
      const n = Math.max(1, Math.ceil(dt / 0.017));
      let r, moved = 0;
      for (let i = 0; i < n; i++) {
        const job = st.queue[0];
        if (job) {
          if (job.t === undefined) { job.t = 0; if (job.start) job.start(); }
          job.t += dt / n;
          st.want = along(job.path, job.t);
          if (job.path === WEDGE) st.done = DOTS.findIndex(p => p.y > -24.5 || Math.hypot(p.x - st.want.x, p.y - st.want.y) < 9) + 1;
          if (job.t >= job.path[job.path.length - 1][0]) st.queue.shift();
        }
        r = step(st.q, st.want, dt / n);
        moved = Math.max(moved, ...r.q.map((v, k) => Math.abs(v - st.q[k]) * (k === 2 ? 60 : 1)));
        st.q = r.q; st.hand = r.hand;
        if (!st.held && !st.queue.length) st.want = r.hand;
        if (!job || !job.quiet) judge(r);
      }
      if (st.own && st.plan) for (let i = DOTS.length - 1; i >= st.done; i--) if (Math.hypot(DOTS[i].x * st.side - st.hand.x, DOTS[i].y - st.hand.y) < 11 && i < st.done + 8) { st.done = i + 1; break; }
      st.res = r;
      let glow = 0;
      st.spots.forEach((s, i) => {                            // where the new book presses on the others
        const c = r.touch[i], f = c ? Math.hypot(c.fx, c.fy) : 0, k = 1 - Math.exp(-dt * 16);
        if (f > 1.2) { if (s.a < 0.05) { s.x = c.x; s.y = c.y; } s.x += (c.x - s.x) * k; s.y += (c.y - s.y) * k; }
        const to = f > 1.2 ? Math.min(1, 0.8 + f / 160) : 0;
        glow = Math.max(glow, Math.abs(to - s.a)); s.a += (to - s.a) * k;
      });
      st.still = moved < 0.004 && glow < 0.01 && !st.queue.length && !st.held ? st.still + 1 : 0;
      return st.still < 6;
    }

    /* ---------- picture ---------- */

    let VW = 1, VH = 1, cam = null, quality = 1;
    const EL = 54 * RAD, AZ = -4 * RAD, FOV = 24 * RAD, MID = [0, 2.4, 0.4];
    const SEEN = [[-112, 192, 5.6], [112, 192, 5.6], [-100, -198, TOP], [100, -198, TOP], [0, -262, HOLD], [-70, -262, HOLD - 0.4], [70, -262, HOLD - 0.4]].map(p => world(...p));
    function view(dist, sx, sy) {
      const eye = add(MID, scale([Math.sin(AZ) * Math.cos(EL), Math.sin(EL), Math.cos(AZ) * Math.cos(EL)], dist)), v = G.lookAt(eye, MID);
      return { eye, v, sx, sy, vp: G.mul(G.perspective(FOV, VW / VH, Math.max(1, dist - 18), dist + 26, sx, sy), v) };
    }
    function fit() {                                          // as close as possible with everything that moves still in the picture
      let a = 8, b = 90, box = null;
      const look = d => { const c = view(d, 0, 0), p = SEEN.map(q => point(c.vp, q)), x = p.map(q => q[0]), y = p.map(q => q[1]); return [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)]; };
      for (let i = 0; i < 24; i++) { const d = (a + b) / 2; box = look(d); if (box[1] - box[0] > 1.94 || box[3] - box[2] > 1.94) a = d; else b = d; }
      box = look(b);
      cam = view(b, -(box[0] + box[1]) / 2, -(box[2] + box[3]) / 2);
    }
    function resize() {
      const r = canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
      VW = Math.max(1, r.width); VH = Math.max(1, r.height);
      const k = Math.max(1, Math.max(dpr, R.small ? 1 : 1.5) * quality), w = Math.round(VW * k), h = Math.round(VH * k);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      fit(); st.still = 0;
    }
    const px = p => { const q = point(cam.vp, p); return [(q[0] + 1) / 2 * VW, (1 - q[1]) / 2 * VH]; };
    const facing = (p, r) => { const v = cam.v; return chain(basis([v[0], v[4], v[8]], [v[1], v[5], v[9]], [v[2], v[6], v[10]], p), G.size(r, r, r)); };
    const lying = (x, z, y, rx, rz, a = 0) => chain(at(x, y, z), rotY(a), rotX(-Math.PI / 2), G.size(rx, rz, 1));

    function draw() {
      const q = st.q, solids = [], glows = [], ORANGE = [1, 0.478, 0.102];
      const put = (mesh, m, color, look, more) => solids.push({ mesh, m, color, mat: look, ...more });
      const place = (b, m) => { put(b.mesh.cover, m, b.color, [0.5, 0]); put(b.mesh.pages, m, PAPER, [0.8, 0]); put(b.mesh.trim, m, b.ink, [0.5, 0]); };
      put(M.table, at(0, 0, 0), WOOD, [0.62, 0, 0.3], { cast: false });
      put(M.case, at(0, 0, 0), BOARD, [0.55, 0]);

      /* the new book and the two that have to make room */
      const new3 = chain(at(q[0] * U, 0.32, -q[1] * U), rotY(q[2]));
      place(mine, new3);
      by.forEach((b, i) => place(b, at(((i ? 1 : -1) * (GAP + BW) / 2 + q[3 + i]) * U, FLOOR, -BH / 2 * U)));
      /* behind them books lean, and stand up as they are pushed */
      rows.forEach((row, i) => {
        const s = i ? 1 : -1, shift = q[3 + i] * s, lean = Math.asin(Math.max(0, Math.min(1, (SLACK - shift) / row[0].h)));
        let x = GAP / 2 + BW + Math.max(SLACK, shift);
        row.forEach((b, k) => {
          const tip = k < 3;
          if (k === 3) x = GAP / 2 + BW + SLACK + 4 + row[0].w + row[1].w + row[2].w;
          const a = tip ? lean : 0;
          place(b, chain(at(s * x * U, FLOOR, -b.l / 2 * U), rotZ(s * a), at(s * b.w / 2 * U, 0, 0)));
          x += b.w / Math.cos(a);
        });
      });

      /* the hand and the arm */
      const g = grip(q), hm = chain(at(g.x * U, 0, -g.y * U), rotY(q[2])), hot = Math.min(1, (st.res ? st.res.force : 0) / 60) * Math.max(st.spots[0].a, st.spots[1].a);
      const pipe = chain(hm, at(0, HOLD, 1.28), rotX(Math.PI / 2)), W3 = point(hm, [0, HOLD, 2.95]);
      put(M.palm, hm, DARK, [0.42, 0]);
      put(M.band, pipe, DARK, [0.4, 0]);
      put(M.line, pipe, [0.80, 0.26, 0.02], [0.5, 0], { glow: [1, 0.42, 0.06], pulse: [99, 0, 0, hot * 0.7] });
      put(M.wrist, chain(pipe, at(0, 0.22, 0)), WHITE, [0.36, 0]);
      const fore = aim3(W3, ELBOW, [1, 0, 0]);
      put(M.joint, at(...W3), WHITE, [0.36, 0]); put(M.cap, at(W3[0], W3[1] + 0.55, W3[2]), [0.66, 0.70, 0.735], [0.4, 0]);
      put(M.fore, fore, WHITE, [0.36, 0]); put(M.seam, chain(fore, at(0, 1.5, 0), G.size(0.523, 1, 0.523)), [0.42, 0.46, 0.50], [0.6, 0]);

      /* soft shade in the gap and under the book */
      const free = (GAP + q[4] - q[3]) * U, mid = (q[3] + q[4]) / 2 * U, dark = (m, a) => glows.push({ m, tint: [0.02, 0.03, 0.04, a], shape: [3, 0, 0] });
      dark(lying(mid, -BH / 2 * U, FLOOR + 0.01, free * 1.1, BH * U * 0.8), 0.75);
      glows.push({ m: lying(q[0] * U, -q[1] * U, 0.012, 1.35, 2.9, q[2]), tint: [0.06, 0.03, 0.01, q[1] < 0 ? 0.5 : 0], shape: [3, 0, 0] });

      /* the plan, and the places where the books press on each other */
      if (st.plan) DOTS.forEach((p, i) => { if (i >= st.done) glows.push({ m: facing(world(p.x * st.side, p.y, TOP), 0.115), tint: [1, 1, 1, 0.95], shape: [4, 0, 0], top: true }, { m: facing(world(p.x * st.side, p.y, TOP), 0.082), tint: [0.09, 0.13, 0.18, 1], shape: [4, 0, 0], top: true }); });
      st.spots.forEach(s => {
        if (s.a < 0.02) return;
        const p = world(s.x, s.y, TOP), one = (r, c, a) => glows.push({ m: facing(p, r), tint: [...c, a], shape: [4, 0, 0], top: true });
        one(0.44 * (0.7 + 0.3 * s.a), ORANGE, 0.28 * s.a); one(0.235, [1, 1, 1], s.a); one(0.18, ORANGE, s.a);
      });

      const far = [999, 999, 999, 0.01], capA = [], capB = [], cap = (a, b, r) => { capA.push(...a, r); capB.push(...b, r); };
      cap(point(hm, [0, HOLD, 1.3]), W3, 0.52); cap(W3, ELBOW, 0.56);
      cap(point(new3, [0, 0.9, -L / 2 * U + 0.7]), point(new3, [0, 0.9, L / 2 * U - 0.7]), 0.7);
      while (capA.length < 24) { capA.push(...far); capB.push(999, 998, 999, 0.01); }
      R.draw({
        solids, glows, eye: cam.eye, vp: cam.vp, key: norm([-0.42, 0.86, 0.5]), light: 1, keyPower: 2.75, sun: { c: [0.4, 2, -0.6], r: 11 },
        caps: { a: capA, b: capB }, box: [-XL, -BACK, XR, 0.1], spot: { p: [0, 9, 0], c: [0, 0, 0] }, feel: { p: [0, 9, 0], c: [0, 0, 0] },
        sky: [0.50, 0.545, 0.60], ground: [0.33, 0.29, 0.25], rim: [0, 0, 0]
      });
      if (options.onFrame) options.onFrame(api);
    }

    /* ---------- running ---------- */

    let raf = 0, before = 0, sum = 0, n = 0, settled = false;
    function tick(now) {
      raf = requestAnimationFrame(tick);
      if (!R.ready()) { before = now; return; }
      const gap = (now - before) / 1000 || 0;
      before = now;
      if (!settled && gap < 0.2 && st.still === 0) { sum += gap; if (++n === 50) { if (sum / n > 0.026 && quality > 0.6) { quality *= 0.75; resize(); } else settled = true; sum = n = 0; } }      // a slow machine draws fewer pixels
      if (advance(Math.min(0.1, Math.max(0.004, gap)))) draw();
    }
    /* where the pointer's line of sight crosses the height h, in the model's units */
    function ray(x, y, h) {
      const v = cam.v, f = Math.tan(FOV / 2), dx = (x / VW * 2 - 1 - cam.sx) * (VW / VH) * f, dy = (1 - y / VH * 2 - cam.sy) * f;
      const d = [0, 1, 2].map(i => dx * v[i * 4] + dy * v[i * 4 + 1] - v[i * 4 + 2]), k = (h - cam.eye[1]) / d[1];
      return { x: (cam.eye[0] + d[0] * k) / U, y: -(cam.eye[2] + d[2] * k) / U };
    }
    const reach = p => { st.want = { x: clamp(p.x, -84, 84), y: clamp(p.y, REST.y, HOME.y + 4) }; st.still = 0; };
    let off = null;
    const api = {
      ready: R.ready, state: st, resize() { resize(); if (R.ready()) { advance(0.004); draw(); } },
      play() { if (!raf) { before = performance.now(); raf = requestAnimationFrame(tick); } },
      pause() { cancelAnimationFrame(raf); raf = 0; },
      step(dt) { advance(dt); draw(); },
      robot, get handle() { const g = grip(st.q); return px(world(g.x, g.y, TOP)); },
      /* is there something to hold at this place of the picture? */
      hits(x, y, room = 12) {
        if (!cam) return false;
        const c = Math.cos(st.q[2]), s = Math.sin(st.q[2]), h = api.handle;
        return Math.hypot(h[0] - x, h[1] - y) < 40 || [TOP, 4, 2.6, 1.2, 0.3].some(z => { const p = ray(x, y, z), u = p.x - st.q[0], v = p.y - st.q[1], a = c * u + s * v, b = c * v - s * u; return Math.abs(a) < HW + room && b < HL + room && b > -HL - 60; });
      },
      grab(x, y) {
        if (!st.own || st.queue.length) { st.own = true; st.plan = 0; tell(['corner', 'open', 'in'].includes(st.step) ? st.step : 'turn', true); }
        const p = ray(x, y, TOP);
        st.queue = []; st.held = true; st.idle = 0; st.still = 0; off = { x: st.hand.x - p.x, y: st.hand.y - p.y };
      },
      move(x, y) { if (st.held) { const p = ray(x, y, TOP); reach({ x: p.x + off.x, y: p.y + off.y }); } },
      release() {
        if (!st.held) return;
        st.held = false; st.still = 0;
        if (inserted(st.q)) st.queue = [{ path: [[0, st.hand.x, st.hand.y], [0.35, HOME.x, HOME.y]] }]; else st.want = grip(st.q);      // the hand relaxes: the book stays where it is
      },
      nudge(dx, dy) { if (!st.own) api.take(); st.queue = []; st.idle = 0; reach({ x: st.want.x + dx, y: st.want.y + dy }); },
      take() { st.held = false; st.own = true; st.plan = 0; st.still = 0; st.queue = [...home(), waits()]; },
      get inside() { return inserted(st.q); }
    };
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); api.pause(); if (options.onLost) options.onLost(); });
    resize();
    if (options.demo === false) { st.own = true; tell('turn'); } else robot();
    return api;
  }
  window.ShelfScene = ShelfScene;
})();
