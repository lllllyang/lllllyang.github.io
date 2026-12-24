(function () {
  'use strict';

  const root = document.documentElement, $ = id => document.getElementById(id);
  const isZh = () => root.classList.contains('zh'), say = pair => pair[isZh() ? 1 : 0];
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches || !!(navigator.connection && navigator.connection.saveData);
  const onLang = [];                                        // called whenever the language changes
  const watch = (node, f, threshold = 0.05) => new IntersectionObserver(es => f(es[es.length - 1].isIntersecting), { threshold }).observe(node);

  /* ---------- language ---------- */

  const langBtn = $('lang'), title = { en: document.title, zh: '杨霖 Lin Yang · 让机器人靠触觉干活' };
  const labelled = [...document.querySelectorAll('[data-zh]')].map(node => ({ node, name: 'aria-label', en: node.getAttribute('aria-label'), zh: node.dataset.zh }))
    .concat([...document.querySelectorAll('[data-alt-zh]')].map(node => ({ node, name: 'alt', en: node.alt, zh: node.dataset.altZh })));

  function setLang(zh) {
    root.classList.toggle('zh', zh);
    root.lang = zh ? 'zh-CN' : 'en';
    document.title = zh ? title.zh : title.en;
    langBtn.textContent = zh ? 'EN' : '中文';
    langBtn.lang = zh ? 'en-GB' : 'zh-Hans';
    langBtn.setAttribute('aria-label', zh ? 'Switch to English' : '切换到中文');
    labelled.forEach(l => l.node.setAttribute(l.name, zh ? l.zh : l.en));
    onLang.forEach(f => f());
  }
  langBtn.addEventListener('click', () => {
    setLang(!isZh());
    try { localStorage.setItem('lang', isZh() ? 'zh' : 'en'); } catch (e) { /* private mode */ }
  });

  /* ---------- opening scene ---------- */

  const NAME = { hex: ['a hexagon', '六角'], rect: ['a rectangle', '长方形'], flower: ['a flower', '花形'] };
  const FOUND = { hex: ['Six sides, right here.', '是六角的，就在这儿。'], rect: ['A rectangle, right here.', '是长方形的，就在这儿。'], flower: ['A flower, right here.', '是花形的，就在这儿。'] };
  const GUESS = { hex: ["It's the hexagon, right?", '是六角的，对吧？'], rect: ["It's the rectangle, right?", '是长方形的，对吧？'], flower: ["It's the flower, right?", '是花形的，对吧？'] };
  const both = (en, zh) => [en, zh];
  const SAY = {
    look: i => i.hidden ? both("It doesn't know which one you hid.", '它不知道你藏的是哪一颗。') : both("There's a bolt in this box. You can't see it. Neither can the robot.", '柜子里有颗螺丝。你看不见，机器人也看不见。'),
    dark: () => both('Eyes closed. Now you see what haptics tells it: nothing yet.', '闭上眼。现在你看到的，就是它摸到的：还什么都没有。'),
    feel1: () => both('A touch! Now it has to guess: hexagon, rectangle or flower?', '碰到了！它得猜：六角、长方，还是花形？'),
    feel2: i => both(`It tried ${NAME[i.not[0]][0]}. Blocked, so it isn't one.`, `按${NAME[i.not[0]][1]}去套，顶住了，那就不是。`),
    know: i => { const n = NAME[i.not[1]]; return i.hidden ? both(`Not ${n[0]} either. ${GUESS[i.shape][0]}`, `${n[1]}也不对。${GUESS[i.shape][1]}`) : both(`Not ${n[0]} either. ${FOUND[i.shape][0]}`, `${n[1]}也不对。${FOUND[i.shape][1]}`); },
    turn: () => both('On it goes. Now turn.', '套上了，拧。'),
    done: () => both("And it's loose. You can open your eyes. The robot never had to.", '拧松了。你可以睁开眼了，机器人用不着。'),
    real: () => both('That was haptic SLAM as an animation. The real robot is just below.', '刚才是 haptic SLAM 的动画，真机就在下面。'),
    'yours': () => byKeys ? both('Your turn. Move the spanner with the arrow keys and poke around in the dark.', '换你了。用方向键移动扳手，在黑暗里碰碰看。') : both('Your turn. Drag the spanner and poke around in the dark.', '换你了。拖着扳手，在黑暗里碰碰看。'),
    'yours-found': () => both("There's something. Touch it from all sides.", '碰到东西了，绕着它多碰几下。'),
    'yours-ask': () => both('Any idea what it is? Take a guess.', '摸出来了吗？猜猜看。'),
    'yours-fit': i => i.right ? both('Yes! Now the spanner fits.', '对了！扳手这就套上。') : both(`It's ${NAME[i.shape][0]}. Easy to mix up in the dark. On it goes.`, `是${NAME[i.shape][1]}的，摸黑很容易弄混。扳手这就套上。`),
    'yours-turn': () => byKeys ? both('Now press an arrow key a few times to turn it along the dots.', '多按几下方向键，沿白点转过去。') : both('Now pull the ring along the dots.', '拉着圈，沿白点转过去。'),
    'yours-wrong': () => both('Other way round. Follow the dots.', '反了，顺着白点转。'),
    'yours-done': () => both("And it's loose. Harder than it looks, isn't it?", '松了。没看上去那么容易，对吧？')
  };
  const LIT = { look: 'tool', dark: 'plan', feel1: 'touch', feel2: 'touch', know: 'plan', turn: 'tool', done: 'tool', real: 'tool' };

  const hero = $('top'), canvas = $('scene'), sayEl = $('say'), take = $('take'), eye = $('eye'), hold = $('hold'), pull = $('pull');
  const shapes = [...document.querySelectorAll('#pick button')], marks = [...document.querySelectorAll('[data-mark]')], lids = [...$('lids').children];
  const theme = document.querySelector('meta[name="theme-color"]');
  const below = document.querySelector('.below');
  const mouse = matchMedia('(any-hover: hover)');           // without one there are no arrow keys to talk about either
  let byKeys = false, scene = null, live = false, now = ['look', { shape: 'hex', not: ['rect', 'flower'] }], stopped = calm, seen = true, k = 0, dark = null, area = null;

  $('flower').setAttribute('d', 'M' + Array.from({ length: 48 }, (_, i) => { const a = i / 24 * Math.PI, r = 11.6 + 1.9 * Math.cos(6 * a); return (r * Math.cos(a)).toFixed(2) + ' ' + (r * Math.sin(a)).toFixed(2); }).join('L') + 'Z');

  function tell(fresh) {
    const [step, info] = now, mine = step.startsWith('yours'), end = step === 'done' || step === 'real', text = say(SAY[step](info));
    if (step === 'real') { const a = document.createElement('a'); a.href = '#tools'; a.textContent = text; sayEl.replaceChildren(a); } else sayEl.textContent = text;
    if (fresh) { sayEl.classList.remove('new'); void sayEl.offsetWidth; sayEl.classList.add('new'); }
    sayEl.setAttribute('aria-live', mine || info.hidden ? 'polite' : 'off');
    const over = step === 'yours-done', asked = step === 'yours-found' || step === 'yours-ask';
    $('ask').textContent = say(over || (info.hidden && end) ? ['Hide another one:', '再藏一颗：'] : step === 'yours' ? ['Which one is it? Touch first.', '是哪一种？先摸摸看。'] : mine ? ['Which one is it?', '是哪一种？'] : ['Pick a bolt to hide:', '换你来藏一颗：']);
    take.textContent = say(mine ? ['Give the spanner back', '把扳手还给它'] : ['Or try it yourself', '或者自己上手摸一颗']);
    marks.forEach(m => m.classList.toggle('lit', m.dataset.mark === (LIT[step] || 'touch')));
    const out = mine ? [] : step === 'feel2' ? [info.not[0]] : step === 'know' || step === 'turn' ? info.not : [];      // ruled out so far
    const is = !mine && (step === 'know' || step === 'turn' || end) ? info.shape : mine && /fit|turn|wrong|done/.test(step) ? info.shape : '';
    shapes.forEach(b => {
      const s = b.dataset.shape;
      b.classList.toggle('out', out.includes(s)); b.classList.toggle('is', s === is); b.disabled = mine && !over && !asked;
      b.setAttribute('aria-label', mine && !over ? say([`It is ${NAME[s][0]}`, `是${NAME[s][1]}`]) : say([`Hide a bolt: ${NAME[s][0]}`, `藏一颗${NAME[s][1]}螺丝`]));
    });
    hero.classList.toggle('playing-self', mine && !over);
  }
  function knobs() {
    const open = !scene || scene.open;
    eye.classList.toggle('off', !open); hold.classList.toggle('off', stopped);
    eye.setAttribute('aria-label', say(open ? ['Close your eyes', '闭上眼'] : ['Open your eyes', '睁开眼']));
    hold.setAttribute('aria-label', say(stopped ? ['Play', '播放'] : ['Pause', '暂停']));
  }
  function shade(text, picture) {                           // light text on closed lids; the picture behind them changes when nobody sees it
    const key = `${text} ${picture}`;
    if (key === dark) return;
    dark = key;
    hero.classList.toggle('dark', text); hero.classList.toggle('shut', picture);
    if (theme) theme.content = text ? '#0b141d' : '#f3f1ec';
  }
  const almond = (shut, k) => { const r = Math.max(0, 1 - shut) * 130 * k, w = 75 * (0.7 + 0.3 * k); return `M-5-5H105V105H-5Z M${50 - w} 50Q50 ${50 - 2 * r} ${50 + w} 50Q50 ${50 + 2 * r} ${50 - w} 50Z`; };
  const cover = i => { const t = 1 - i / lids.length; return t * t * (3 - 2 * t); };      // how dark the edge of the lids is, from the lid (1) inwards (0)
  lids.forEach((p, i) => { p.style.fillOpacity = i ? 1 - (1 - cover(i)) / (1 - cover(i + 1)) : 1; });
  function blink(shut, alpha) {
    $('lids').style.opacity = alpha;
    if (alpha) lids.forEach((p, i) => p.setAttribute('d', almond(shut, 1 - i * 0.03)));
    const closed = !!scene && !scene.state.eyes;
    hero.classList.toggle('blinking', shut > 0 && shut < 1);
    shade(closed || shut >= 1, closed);
  }

  /* where the picture goes: beside the text, or between the text on a phone */
  function room(W, H) {
    const b = hero.getBoundingClientRect(), a = $('hello').getBoundingClientRect(), s = $('story').getBoundingClientRect(), wide = !matchMedia('(max-width: 860px)').matches;
    const x0 = wide ? Math.max(a.right, s.right) - b.left - W * 0.03 : W * 0.01, x1 = wide ? W * 0.985 : W * 0.99;
    const y0 = wide ? 70 : a.bottom - b.top + 4, y1 = wide ? H - 26 : s.top - b.top - 6;
    area = { x: (x0 + x1) / 2 / W, y: (y0 + y1) / 2 / H, w: (x1 - x0) / W, h: Math.max(0.2, (y1 - y0) / H), close: wide ? { w: 7.4, h: 5.3 } : { w: 6.0, h: 4.4 }, own: wide ? { x: -1.1, w: 7.9 } : { x: -1.85, w: 7.9 }, low: wide ? H - 50 : s.top - b.top - 38 };      // own: the ring to drag stays clear of the edge, where phones swipe back
    return area;
  }
  function flat() {                                         // no 3D: show the still picture instead
    const still = $('still');
    live = false; scene = window.scene = null;
    still.src = still.dataset.src; still.hidden = false; canvas.hidden = true;
    hero.classList.add('flat'); pull.classList.remove('on'); marks.forEach(m => m.classList.remove('lit')); blink(0, 0);
  }
  const run = () => { if (!live) return; if (seen && !stopped) scene.play(); else scene.pause(); };
  const go = () => { stopped = false; knobs(); run(); };
  const onCalm = f => matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', e => { if (e.matches) f(); });      // switched on while the page is open
  onCalm(() => { stopped = true; knobs(); run(); });

  function start() {
    try {
      scene = window.scene = window.BoltScene ? window.BoltScene(canvas, {
        frame: room, onLids: blink, onLost: flat, glideIn: !calm,
        onStep(step, info) { if (step === 'real' && below.offsetWidth) step = 'done'; const fresh = step !== now[0] || info.shape !== now[1].shape; now = [step, info]; tell(fresh && !calm); },
        onFrame(api) {
          const idle = api.visiting && !api.state.visit.held && api.state.visit.stage === 'search' && !api.state.visit.dots.length;
          pull.classList.toggle('on', idle && api.state.glide >= 1);
          if (idle) pull.style.transform = `translate(${Math.max(52, api.handle[0])}px, ${Math.min(api.edge + 10, area.low)}px) translateX(-50%)`;
          if (eye.classList.contains('off') === api.open) knobs();
        }
      }) : null;
    } catch (e) { scene = null; }
    (function wait() {                                      // the page is there at once; the picture fades in when it is ready
      if (!scene) return flat();
      try {
        if (!scene.ready()) return setTimeout(wait, 40);
        live = true; scene.resize();
      } catch (e) { return flat(); }
      canvas.classList.add('on'); run();
    })();
  }

  new ResizeObserver(() => { if (live) scene.resize(); }).observe(hero);
  watch(hero, on => { seen = on; run(); });
  hold.addEventListener('click', () => { if (live) { stopped = !stopped; knobs(); run(); } });
  eye.addEventListener('click', () => { if (live) { scene.eyes(!scene.open); knobs(); } });
  take.addEventListener('click', e => { if (!live) return; byKeys = !e.detail && mouse.matches; if (scene.visiting) scene.give(); else scene.take(k++); go(); });
  shapes.forEach(b => b.addEventListener('click', e => {
    if (!live) return;
    if (scene.visiting && now[0] !== 'yours-done') { scene.answer(b.dataset.shape); if (!e.detail) take.focus(); }      // the three are switched off now: keep the keyboard's place
    else scene.hide(b.dataset.shape);
    go();
  }));

  const place = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  let drag = null;
  canvas.addEventListener('pointerdown', e => {
    if (e.button || !live || (drag && !e.isPrimary)) return;      // one finger holds the spanner; others are ignored
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, yaw: scene.state.wantYaw, pitch: scene.state.wantPitch };
    if (scene.visiting) { if (stopped) go(); scene.grab(...place(e)); try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* already gone */ } }
  });
  addEventListener('pointermove', e => {
    if (!live || !seen || (drag && drag.id !== e.pointerId)) return;
    if (scene.visiting) { if (drag) scene.move(...place(e)); return; }
    if (drag) scene.turn(drag.yaw + (drag.x - e.clientX) * 0.12, drag.pitch + (e.clientY - drag.y) * 0.1);
    else if (e.pointerType === 'mouse' && !calm) scene.turn((0.5 - e.clientX / innerWidth) * 9, (e.clientY / innerHeight - 0.5) * 5);
  });
  ['pointerup', 'pointercancel'].forEach(t => addEventListener(t, e => { if (!drag || drag.id !== e.pointerId) return; if (live) scene.release(); drag = null; }));
  addEventListener('keydown', e => {
    const d = { ArrowUp: [0, 0.12], ArrowDown: [0, -0.12], ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0] }[e.key];
    if (!d || !live || !byKeys || !scene.visiting || now[0] === 'yours-done' || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || scrollY > innerHeight / 2) return;      // otherwise the arrow keys scroll as always
    e.preventDefault(); scene.nudge(...d);
  });
  onLang.push(() => { tell(); knobs(); if (live) scene.resize(); });
  canvas.addEventListener('webglcontextrestored', () => { $('still').hidden = true; canvas.hidden = false; hero.classList.remove('flat'); start(); });
  let begun = false;                                        // first the words, then the 3D: it keeps the graphics card busy for a moment
  const begin = () => { if (!begun) { begun = true; start(); } };
  try { new PerformanceObserver(begin).observe({ type: 'paint', buffered: true }); } catch (e) { /* older browser: the timer does it */ }
  setTimeout(begin, 500);

  /* ---------- clips: play while on screen, with a dot where the robot presses ---------- */

  const every = (video, f) => {                             // call f with the time of each frame that is shown
    if (video.requestVideoFrameCallback) { const g = (_, m) => { f(m.mediaTime); video.requestVideoFrameCallback(g); }; video.requestVideoFrameCallback(g); } else {
      let raf = 0;
      const g = () => { f(video.currentTime); raf = requestAnimationFrame(g); };
      video.addEventListener('play', () => { cancelAnimationFrame(raf); g(); });
      video.addEventListener('pause', () => cancelAnimationFrame(raf));
    }
  };
  const SVG = 'http://www.w3.org/2000/svg', make = (tag, parent, at = {}) => { const n = document.createElementNS(SVG, tag); Object.keys(at).forEach(a => n.setAttribute(a, at[a])); return parent.appendChild(n); };

  function clip(boxes) {
    const vids = boxes.map(b => b.querySelector('video')), lead = vids[0];
    let paused = calm, visible = false;
    const btns = boxes.map(b => { const n = document.createElement('button'); n.type = 'button'; n.className = 'pp'; b.append(n); return n; });
    const paint = () => btns.forEach(b => { b.classList.toggle('on', !paused); b.setAttribute('aria-label', say(paused ? ['Play clip', '播放短片'] : ['Pause clip', '暂停短片'])); });
    const apply = () => vids.forEach(v => { if (visible && !paused) { const p = v.play(); if (p) p.catch(e => { if (e.name === 'NotAllowedError') { paused = true; paint(); } }); } else v.pause(); });      // some phones only play after a tap
    btns.forEach(b => b.addEventListener('click', () => { paused = !paused; visible = true; paint(); apply(); }));
    onLang.push(paint); onCalm(() => { paused = true; paint(); apply(); });
    lead.addEventListener('timeupdate', () => vids.slice(1).forEach(v => {      // keep them in step: jump if far apart and possible, else play a little faster or slower
      const long = lead.duration || 1, d = ((lead.currentTime - v.currentTime) % long + long * 1.5) % long - long / 2, far = Math.abs(d);
      if (far > 0.8 && v.seekable.length && v.seekable.end(0) > 1) v.currentTime = lead.currentTime;
      else v.playbackRate = far < 0.05 ? 1 : Math.max(0.5, Math.min(2, 1 + d));
    }));
    watch(boxes[1] ? boxes[0].closest('[data-together]') : boxes[0].parentNode, on => { visible = on; apply(); }, boxes[1] ? 0.1 : 0.2);
  }
  document.querySelectorAll('[data-together]').forEach(g => clip([...g.querySelectorAll('.film')]));
  document.querySelectorAll('.film').forEach(f => { if (!f.closest('[data-together]')) clip([f]); });

  /* window.SPOTS: for every clip a list of hands, each a list of [time, x, y, pressing] in pixels of the clip */
  Object.entries(window.SPOTS || {}).forEach(([name, hands]) => {
    const film = document.querySelector(`[data-clip="${name}"]`);
    if (!film) return;
    const video = film.querySelector('video'), w = +video.getAttribute('width'), svg = make('svg', film, { class: 'spots', preserveAspectRatio: name === 'spanner' ? 'xMaxYMid slice' : 'xMidYMid slice', viewBox: `0 0 ${w} ${video.getAttribute('height')}`, 'aria-hidden': 'true' });
    const r = w / 62, nodes = hands.map(() => { const g = make('g', svg, { opacity: 0 }); make('circle', g, { r }); make('circle', g, { r: r * 1.9 }); if (name === 'spanner') [['en', 'Senses it here'], ['zh', '触觉从这儿来']].forEach(([lang, text]) => { make('text', g, { lang, x: -r * 2.5, y: r * 0.55 }).textContent = text; }); return g; });
    const show = t => hands.forEach((p, i) => {
      let a = p[0], b = a;
      for (const q of p) { if (q[0] <= t) a = q; b = q; if (q[0] > t) break; }
      const f = b[0] > a[0] ? Math.min(1, (t - a[0]) / (b[0] - a[0])) : 0;
      nodes[i].setAttribute('transform', `translate(${(a[1] + (b[1] - a[1]) * f).toFixed(1)} ${(a[2] + (b[2] - a[2]) * f).toFixed(1)})`);
      nodes[i].setAttribute('opacity', a[3] ? 1 : 0);
    });
    show(0); every(video, show);
  });

  /* how sure the robot was in this run, read from the recording: 36 mm, 34 mm, square */
  const ODDS = [[0, 0.33, 0.33, 0.33], [2.57, 0.34, 0.38, 0.26], [6.73, 0.18, 0.76, 0.05], [7.43, 0.11, 0.87, 0], [7.87, 0.08, 0.89, 0], [8.17, 0, 0.96, 0]];
  const bars = [...$('odds').children].map(li => li.querySelector('i'));
  every(document.querySelector('.feels video'), t => { const row = ODDS.filter(o => o[0] <= t + 0.02).pop() || ODDS[0]; bars.forEach((b, i) => b.style.setProperty('--p', row[i + 1])); });

  /* ---------- pins ---------- */

  const THING = { key: ["It's a key.", '是一把钥匙。'], duck: ["It's a rubber duck.", '是一只小黄鸭。'], mug: ["It's a mug.", '是一个杯子。'], hand: ["It's a hand. Hello!", '是一只手，你好！'], spanner: ["It's a spanner, of course.", '当然是扳手。'] };
  let pinNow = ['hidden', ''], pins = null;
  const pinSay = () => { $('pin-say').textContent = pinNow[0] === 'found' ? say(THING[pinNow[1]]) : pinNow[0] === 'hit' ? say(["There's something. Keep pressing.", '有东西，接着摸。']) : say(["What's under the pins?", '底下藏着什么？']); };
  function lay() {
    const gone = () => { pins = window.pins = null; $('bed').hidden = true; };
    try { pins = window.pins = window.PinBed($('pins'), { demo: !calm, onChange(kind, name) { pinNow = [kind, name]; pinSay(); }, onLost: gone }); } catch (e) { pins = null; }
    if (!pins) return gone();
    $('pins').addEventListener('webglcontextrestored', e => {      // the graphics card is back: start again on a fresh canvas
      const c = e.target.cloneNode(); e.target.replaceWith(c); labelled.find(l => l.node === e.target).node = c; $('bed').hidden = false; lay();
    }, { once: true });
    ['pointerdown', 'keydown'].forEach(t => $('pins').addEventListener(t, () => $('pin-say').setAttribute('aria-live', 'polite')));
    $('pins').addEventListener('blur', () => $('pin-say').setAttribute('aria-live', 'off'));
    new ResizeObserver(() => pins && pins.resize()).observe($('pins'));
    watch($('bed'), on => { if (pins) { if (on) pins.play(); else pins.pause(); } });
  }
  onLang.push(pinSay);
  $('pin-next').addEventListener('click', () => pins && pins.next());
  if (window.PinBed) {                                      // made shortly before it comes into view
    const near = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { near.disconnect(); lay(); } }, { rootMargin: '1200px 0px' });
    near.observe($('bed'));
  } else $('bed').hidden = true;

  /* ---------- one more book on a full shelf ---------- */

  const ROBOT = { ask: ['One more book, but the gap is only half as wide.', '还要放一本，可缝只有书的一半宽。'], stuck: ["Straight in doesn't work.", '直着推，进不去。'], plan: ['So it plans a way round: one corner first.', '那就换条路，先进一个角。'], corner: ['Then it straightens up, and the others make room.', '再扶正，旁边的书就让开了。'], open: ['Now it pushes on.', '接着往里推。'], in: ["It's in.", '放进去了。'] };
  const YOURS = { turn: ['Your turn. Drag the blue book.', '换你了，拖动蓝色的书。'], stuck: ['Stuck. Follow the dots: one corner first.', '卡住了。沿着点走，先进一个角。'], corner: ['One corner is in. Now back to the middle.', '进去一个角了，再往中间扶正。'], open: ['They make room. Push on.', '它们让开了，接着往里推。'], in: ["It's in, and the others made room.", '放进去了，旁边的书都让了让。'] };
  let bookNow = ['ask', false], shelf = null;
  const ringEl = $('shelf-ring'), pullEl = $('shelf-pull');
  function bookSay() {
    const [step, own] = bookNow;
    $('shelf-say').textContent = say((own ? YOURS : ROBOT)[step] || YOURS.turn);
    $('shelf-say').setAttribute('aria-live', own ? 'polite' : 'off');
    $('shelf-do').textContent = say(!own ? ['Let me try', '我来试试'] : step === 'in' ? ['Take it out again', '拿出来再试'] : ['Show me how', '看它怎么做']);
  }
  onLang.push(bookSay);
  function stack() {
    const gone = () => { if (shelf) shelf.pause(); shelf = window.shelf = null; $('books').classList.add('alone'); }, c = $('shelf');
    try {
      shelf = window.shelf = window.ShelfScene(c, {
        demo: !calm, onLost: gone, onChange(step, own) { bookNow = [step, own]; bookSay(); },
        onFrame(api) {
          const s = api.state, on = s.own && !s.held && !s.queue.length && !api.inside, [x, y] = api.handle;
          ringEl.classList.toggle('on', on); pullEl.classList.toggle('on', on && bookNow[0] === 'turn');
          ringEl.style.transform = `translate(${x}px, ${y}px)`; pullEl.style.transform = `translate(${x}px, ${y + 34}px) translateX(-50%)`;
        }
      });
    } catch (e) { shelf = null; }
    if (!shelf) return gone();
    $('books').classList.remove('alone');
    const spot = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    let held = null;
    c.addEventListener('touchstart', e => { if (shelf && e.touches.length === 1 && shelf.hits(...spot(e.touches[0]))) e.preventDefault(); }, { passive: false });      // a finger on the book moves the book, anywhere else it scrolls the page
    c.addEventListener('pointerdown', e => {
      if (e.button || held !== null || !shelf || !shelf.hits(...spot(e))) return;
      held = e.pointerId; shelf.grab(...spot(e)); c.classList.add('held');
      try { c.setPointerCapture(e.pointerId); } catch (err) { /* already gone */ }
    });
    c.addEventListener('pointermove', e => { if (!shelf) return; if (held === e.pointerId) shelf.move(...spot(e)); else if (e.pointerType === 'mouse' && held === null) c.classList.toggle('over', shelf.hits(...spot(e))); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => c.addEventListener(t, e => { if (held !== e.pointerId) return; held = null; c.classList.remove('held'); if (shelf) shelf.release(); }));
    c.addEventListener('keydown', e => {
      const d = { ArrowUp: [0, 7], ArrowDown: [0, -7], ArrowLeft: [-6, 0], ArrowRight: [6, 0] }[e.key];
      if (!d || !shelf || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault(); shelf.nudge(...d);
    });
    c.addEventListener('webglcontextrestored', () => { const n = c.cloneNode(); c.replaceWith(n); labelled.find(l => l.node === c).node = n; stack(); }, { once: true });
    new ResizeObserver(() => shelf && shelf.resize()).observe(c);
    watch($('books'), on => { if (shelf) { if (on) shelf.play(); else shelf.pause(); } }, 0.25);
  }
  $('shelf-do').addEventListener('click', () => { if (!shelf) return; if (!bookNow[1] || bookNow[0] === 'in') shelf.take(); else shelf.robot(true); });
  if (window.ShelfScene) {
    const near = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { near.disconnect(); stack(); } }, { rootMargin: '1200px 0px' });
    near.observe($('books'));
  } else $('books').classList.add('alone');

  /* ---------- email ---------- */

  document.querySelectorAll('.copy').forEach(b => {
    const mail = b.previousElementSibling.textContent;
    let done = 0;
    const label = () => { b.textContent = say(done ? ['Copied', '已复制'] : ['Copy', '复制']); b.setAttribute('aria-label', `${b.textContent} ${mail}`); };
    onLang.push(label);
    b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(mail); } catch (e) {
        const t = document.createElement('textarea');
        t.value = mail; document.body.append(t); t.select(); document.execCommand('copy'); t.remove();
      }
      clearTimeout(done); done = setTimeout(() => { done = 0; label(); }, 2500); label();
    });
  });

  setLang(isZh());
})();
