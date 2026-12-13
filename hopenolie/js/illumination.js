'use strict';
/*
 * HopeNoLie — illumination: the motion layer for the whole page.
 *
 *   • gilded air   — a canvas behind the page: gold motes drifting in a sunbeam (light) or embers rising
 *                    from a candle (dark), with depth parallax on pointer and scroll
 *   • quiet light  — a canvas in front, awake only while something is moving: slow hairline ripples when you
 *                    press or choose something, a brushed ensō of light for the theme switch and the score
 *   • tilt         — tiles and cards tilt gently in 3D under the pointer
 *   • reveals      — headings ink themselves in, rules draw out, seals stamp, cards rise as you scroll
 *   • theme switch — the new theme spreads out from the switch in a widening circle of light
 *   • results      — wait for the reading ceremony to finish, then unfurl and replay the dial
 *
 * Pure decoration: every node is aria-hidden and pointer-events: none. Nothing is stored or sent.
 * Fully disabled under prefers-reduced-motion (the CSS already removes every animation there).
 * Both canvases stop drawing whenever the tab is hidden.
 */
(() => {
  const root = document.documentElement;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarse = matchMedia('(pointer: coarse)').matches;
  const weak = (navigator.hardwareConcurrency || 8) <= 4;
  const DPR = Math.min(window.devicePixelRatio || 1, 1.5);
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const rand = (a, b) => a + Math.random() * (b - a);
  const dark = () => root.getAttribute('data-theme') === 'dark';
  const el = (tag, cls) => { const n = document.createElement(tag); if (cls) n.className = cls; n.setAttribute('aria-hidden', 'true'); return n; };

  root.classList.add(calm ? 'lum-calm' : 'lum');
  window.Lum = { burst() {}, ring() {}, enso() {} };   // no-op API when motion is off
  if (calm) return;

  /* ------------------------------------------------------------------ sprites */
  // Soft round glows, pre-rendered once per palette so each frame is just drawImage calls.
  const PALETTES = {
    light: { dust: ['255,233,170', '236,198,112', '214,160,70'], spark: ['255,241,193', '233,205,132', '185,143,62', '146,44,28'] },
    dark: { dust: ['210,220,255', '236,226,200', '196,188,240'], spark: ['255,243,204', '243,217,149', '219,184,108', '227,141,112'] },
  };
  const spriteCache = new Map();
  function sprite(rgb, hard) {
    const key = rgb + (hard ? 'h' : 's');
    if (spriteCache.has(key)) return spriteCache.get(key);
    const S = 64, c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d'), gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    if (hard) { gr.addColorStop(0, 'rgba(255,255,245,1)'); gr.addColorStop(0.18, `rgba(${rgb},1)`); gr.addColorStop(0.45, `rgba(${rgb},0.35)`); gr.addColorStop(1, `rgba(${rgb},0)`); }
    else { gr.addColorStop(0, `rgba(${rgb},0.9)`); gr.addColorStop(0.35, `rgba(${rgb},0.35)`); gr.addColorStop(1, `rgba(${rgb},0)`); }
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    spriteCache.set(key, c);
    return c;
  }

  function makeCanvas(cls) {
    const c = el('canvas', cls);
    document.body.appendChild(c);
    const ctx = c.getContext('2d');
    const fit = () => { c.width = Math.round(innerWidth * DPR); c.height = Math.round(innerHeight * DPR); ctx.setTransform(DPR, 0, 0, DPR, 0, 0); };
    fit();
    return { c, ctx, fit };
  }

  /* ------------------------------------------------------------------ pointer & scroll state */
  const P = { x: innerWidth / 2, y: innerHeight * 0.4, sx: innerWidth / 2, sy: innerHeight * 0.4, active: false };
  let scrollY = window.scrollY;
  addEventListener('pointermove', (e) => { P.x = e.clientX; P.y = e.clientY; P.active = true; }, { passive: true });
  document.addEventListener('pointerleave', () => { P.active = false; });

  /* ------------------------------------------------------------------ gilded air (behind the page) */
  const air = makeCanvas('lum-air');
  let motes = [];
  function seedMotes() {
    const area = innerWidth * innerHeight;
    const n = Math.round(Math.min(weak ? 18 : 34, area / (weak ? 60000 : 38000)));
    motes = Array.from({ length: n }, () => newMote(true));
  }
  function newMote(anywhere) {
    const z = Math.pow(Math.random(), 1.6);               // depth 0 (far) … 1 (near)
    return {
      x: rand(-20, innerWidth + 20), y: anywhere ? rand(-20, innerHeight + 20) : innerHeight + rand(10, 60),
      z, r: 1.2 + z * 4.2 + (Math.random() < 0.05 ? rand(6, 14) : 0),
      vy: -(0.025 + z * 0.12 + Math.random() * 0.05), sway: rand(0.2, 1.1), ph: rand(0, Math.PI * 2),
      tw: rand(0.4, 1.6), c: (Math.random() * 3) | 0, a: rand(0.25, 0.85),
    };
  }
  seedMotes();

  let airOn = true, airT = performance.now(), lastScroll = scrollY;
  function drawAir(now) {
    const dt = Math.min(50, now - airT) / 16.7; airT = now;
    const g = air.ctx, W = innerWidth, H = innerHeight, D = dark();
    g.clearRect(0, 0, W, H);
    const pal = PALETTES[D ? 'dark' : 'light'].dust;
    const scrollDelta = scrollY - lastScroll; lastScroll = scrollY;
    const px = (P.sx - W / 2) / W, py = (P.sy - H / 2) / H;
    g.globalCompositeOperation = D ? 'lighter' : 'source-over';
    for (const m of motes) {
      m.ph += 0.012 * dt * m.tw;
      m.y += m.vy * dt * (D ? 1.25 : 1) - scrollDelta * (0.15 + m.z * 0.5);
      m.x += Math.sin(m.ph) * 0.18 * m.sway * dt + (D ? Math.sin(m.ph * 0.7 + m.z * 9) * 0.06 : 0);
      if (m.y < -40 || m.y > H + 80 || m.x < -60 || m.x > W + 60) {
        const fellBelow = m.y > H + 80;               // scrolled past: re-enter from the top instead
        Object.assign(m, newMote(false));
        if (fellBelow) m.y = -20;
      }
      // gentle avoidance of the pointer: motes part around it
      let ox = -px * 26 * m.z, oy = -py * 18 * m.z;
      if (P.active) {
        const dx = m.x - P.sx, dy = m.y - P.sy, d2 = dx * dx + dy * dy;
        if (d2 < 16000) { const f = (1 - d2 / 16000) * 22 * (0.4 + m.z); ox += (dx / Math.sqrt(d2 + 1)) * f; oy += (dy / Math.sqrt(d2 + 1)) * f; }
      }
      const twinkle = 0.8 + 0.2 * Math.sin(m.ph * 0.5 + m.z * 5);   // a slow breath, never a twinkle
      g.globalAlpha = m.a * twinkle * (D ? 0.85 : 0.6) * (m.r > 8 ? 0.22 : 1);
      const s = m.r * (D ? 3.2 : 2.6);
      g.drawImage(sprite(pal[m.c]), m.x + ox - s, m.y + oy - s, s * 2, s * 2);
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }

  /* ------------------------------------------------------------------ quiet light (in front of the page) */
  // No sparks. Light here behaves like still water and deep space:
  //   ring()  — a slow ripple of three hairline rings, each a slightly different hue, the way light bends
  //             around a mass; they widen and thin out over a few seconds
  //   burst() — one breath of glow that swells and dissolves, and at most a few motes that float, weightless
  //   enso()  — for the largest moments: a single brushed circle of light, drawn once, then let go
  const fx = makeCanvas('lum-fx');
  let fxRunning = false, fxT = 0;
  const waves = [], breaths = [], drifts = [], ensos = [];
  const tone = () => (dark()
    ? { a: '208,220,255', b: '238,224,190', c: '200,186,255' }      // moonlight, pale gold, a hint of violet
    : { a: '112,96,72', b: '150,118,66', c: '104,104,140' });        // ink, old gold, slate
  function ring() { /* ripples removed at the user's request (2026-12-07); callers keep working */ }
  function burst(x, y, opts = {}) {
    const T = tone(), n = opts.n || 12, jx = opts.jx || 0, jy = opts.jy || 0;
    breaths.push({ x, y, R: Math.min(110, 22 + Math.max(jx, jy) * 0.5 + n * 0.9), t: 0, dur: 2.2, c: T.b });
    const k = Math.min(5, Math.max(1, Math.round(n / 8)));
    for (let i = 0; i < k; i++) {
      drifts.push({ x: x + rand(-jx - 6, jx + 6), y: y + rand(-jy - 4, jy + 4), vx: rand(-4, 4), vy: rand(-14, -4), t: 0, dur: rand(3.2, 5.2), r: rand(0.8, 1.6), c: T.a });
    }
    wakeFx();
  }
  function enso(x, y, R) { ensos.push({ x, y, R, t: 0, a0: rand(0, Math.PI * 2), dur: 4.2, seed: rand(0, 100) }); wakeFx(); }
  function wakeFx() { if (!fxRunning) { fxRunning = true; fxT = performance.now(); requestAnimationFrame(drawFx); } }
  const easeOut = (p) => 1 - Math.pow(1 - p, 4);
  function drawFx(now) {
    const dt = Math.min(0.05, (now - fxT) / 1000); fxT = now;
    const g = fx.ctx; g.clearRect(0, 0, innerWidth, innerHeight);
    const D = dark();
    g.globalCompositeOperation = D ? 'lighter' : 'source-over';
    for (let i = waves.length - 1; i >= 0; i--) {
      const q = waves[i]; q.t += dt; if (q.t < 0) continue;
      const p = q.t / q.dur; if (p >= 1) { waves.splice(i, 1); continue; }
      const a = Math.pow(1 - p, 1.8) * Math.min(1, p / 0.06) * (D ? 0.55 : 0.4);
      g.strokeStyle = `rgba(${q.c},${a})`; g.lineWidth = q.w;
      g.beginPath(); g.arc(q.x, q.y, q.r0 + (q.R - q.r0) * easeOut(p), 0, Math.PI * 2); g.stroke();
    }
    for (let i = breaths.length - 1; i >= 0; i--) {
      const b = breaths[i]; b.t += dt; const p = b.t / b.dur;
      if (p >= 1) { breaths.splice(i, 1); continue; }
      const a = Math.sin(p * Math.PI) * (D ? 0.2 : 0.12), r = b.R * (0.55 + 0.45 * easeOut(p));
      const gr = g.createRadialGradient(b.x, b.y, 0, b.x, b.y, r);
      gr.addColorStop(0, `rgba(${b.c},${a})`); gr.addColorStop(0.5, `rgba(${b.c},${a * 0.35})`); gr.addColorStop(1, `rgba(${b.c},0)`);
      g.fillStyle = gr; g.fillRect(b.x - r, b.y - r, r * 2, r * 2);
    }
    for (let i = drifts.length - 1; i >= 0; i--) {
      const m = drifts[i]; m.t += dt; const p = m.t / m.dur;
      if (p >= 1) { drifts.splice(i, 1); continue; }
      m.x += m.vx * dt; m.y += m.vy * dt; m.vx *= Math.pow(0.6, dt); m.vy *= Math.pow(0.75, dt);
      g.globalAlpha = Math.sin(p * Math.PI) * (D ? 0.8 : 0.5);
      const sz = m.r * 5; g.drawImage(sprite(m.c, false), m.x - sz, m.y - sz, sz * 2, sz * 2);
      g.globalAlpha = 1;
    }
    for (let i = ensos.length - 1; i >= 0; i--) {
      const e = ensos[i]; e.t += dt; const p = e.t / e.dur;
      if (p >= 1) { ensos.splice(i, 1); continue; }
      const draw = easeOut(Math.min(1, e.t / 1.5));                       // one stroke, ~1.5 s
      const fade = e.t < 2.1 ? 1 : 1 - (e.t - 2.1) / (e.dur - 2.1);       // then let go
      // one filled brush shape (outer edge out, inner edge back), so the stroke is a single even wash of light
      const sweep = Math.PI * 2 * 0.9 * draw, steps = Math.max(3, Math.round(160 * draw));
      const wMax = Math.max(1.6, e.R * 0.06), c = tone().b;
      const edge = (k, side) => {
        const u = k / steps, a = e.a0 + sweep * u;
        const taper = Math.pow(Math.sin(Math.PI * Math.min(0.985, Math.max(0.015, u * 0.94 + 0.03))), 0.65);
        const dry = 0.72 + 0.28 * (0.5 + 0.5 * Math.sin(e.seed + u * 19) * Math.sin(e.seed * 1.7 + u * 7));   // the brush thins where it runs dry
        const rr = e.R * (1 + 0.02 * Math.sin(e.seed + u * 6)) + side * wMax * taper * dry * 0.5;
        return [e.x + Math.cos(a) * rr, e.y + Math.sin(a) * rr];
      };
      g.beginPath();
      for (let k = 0; k <= steps; k++) { const [x, y] = edge(k, 1); k ? g.lineTo(x, y) : g.moveTo(x, y); }
      for (let k = steps; k >= 0; k--) { const [x, y] = edge(k, -1); g.lineTo(x, y); }
      g.closePath();
      g.fillStyle = `rgba(${c},${(D ? 0.55 : 0.45) * fade})`; g.fill();
      // a few dry bristle lines trailing along the stroke
      g.lineWidth = 0.5; g.strokeStyle = `rgba(${c},${(D ? 0.22 : 0.18) * fade})`;
      for (const off of [-0.32, 0.36]) {
        g.beginPath(); g.arc(e.x, e.y, e.R + off * wMax, e.a0 + sweep * 0.08, e.a0 + sweep * 0.97); g.stroke();
      }
    }
    g.globalCompositeOperation = 'source-over';
    if (waves.length || breaths.length || drifts.length || ensos.length) requestAnimationFrame(drawFx);
    else { fxRunning = false; g.clearRect(0, 0, innerWidth, innerHeight); }
  }
  /* ------------------------------------------------------------------ the quill writes the verdict */
  // Called by the reading ceremony when the verdict lands. Wraps each letter of the title, then a quill
  // writes them one after another — ink wet and glossy at first, drying as it goes — with the odd drop of
  // ink. Returns how long the writing takes, so the ceremony can wait for it.
  const QUILL = 'M2 58 C 10 44, 20 30, 34 16 C 44 6, 58 0, 70 0 C 64 8, 60 14, 52 22 C 60 20, 66 18, 70 18 C 62 26, 52 32, 42 36 C 46 38, 50 38, 54 38 C 44 46, 32 50, 20 50 C 14 52, 8 56, 2 58 Z';
  function quill(titleEl, stage) {
    const text = titleEl.textContent || '';
    if (!text.trim()) return 0;
    titleEl.setAttribute('aria-label', text);
    titleEl.textContent = '';
    titleEl.classList.add('lum-quilled');
    const chars = [];
    for (const word of text.split(/(\s+)/)) {
      if (!word) continue;
      if (/^\s+$/.test(word)) { titleEl.appendChild(document.createTextNode(word)); continue; }
      const w = document.createElement('span'); w.className = 'qw'; w.setAttribute('aria-hidden', 'true');
      for (const ch of word) { const c = document.createElement('span'); c.className = 'qc'; c.textContent = ch; w.appendChild(c); chars.push(c); }
      titleEl.appendChild(w);
    }
    const n = chars.length, step = Math.max(34, Math.min(70, 1700 / Math.max(1, n))), dur = n * step;
    chars.forEach((c, i) => c.style.setProperty('--qd', (i * step) + 'ms'));
    titleEl.style.setProperty('--qs', step + 'ms');
    (stage || titleEl.parentElement).style.setProperty('--lum-quill-d', (dur + 200) + 'ms');

    // the quill itself
    const NS = 'http://www.w3.org/2000/svg';
    const q = document.createElementNS(NS, 'svg'); q.setAttribute('class', 'lum-quill'); q.setAttribute('viewBox', '0 0 72 60'); q.setAttribute('aria-hidden', 'true');
    const feather = document.createElementNS(NS, 'path'); feather.setAttribute('d', QUILL); feather.setAttribute('class', 'lq-feather');
    const shaft = document.createElementNS(NS, 'path'); shaft.setAttribute('d', 'M1 59 C 20 40, 40 20, 68 2'); shaft.setAttribute('class', 'lq-shaft');
    q.append(feather, shaft);
    document.body.appendChild(q);
    const t0 = performance.now();
    let lastDrop = -1;
    const ink = dark() ? ['243,217,149', '219,184,108'] : ['42,28,17', '90,60,30'];
    const tick = (now) => {
      const t = now - t0;
      if (!q.isConnected || !titleEl.isConnected) { q.remove(); return; }
      const k = Math.min(n - 1, Math.floor(t / step)), u = Math.min(1, (t - k * step) / step);
      const r = chars[k].getBoundingClientRect();
      const x = r.left + r.width * u, y = r.top + r.height * (0.62 - 0.32 * Math.sin(u * Math.PI)) ;
      const lift = t > dur ? Math.min(1, (t - dur) / 500) : 0;
      q.style.transform = `translate(${(x + lift * 60).toFixed(1)}px, ${(y - 58 - lift * 70).toFixed(1)}px) rotate(${(-6 + Math.sin(t / 90) * 4 - lift * 10).toFixed(1)}deg)`;
      q.style.opacity = String(1 - lift);
      if (k !== lastDrop && t < dur) {
        lastDrop = k;
        const endOfWord = !chars[k].nextElementSibling;
        void endOfWord; void ink;
      }
      if (lift < 1) requestAnimationFrame(tick); else q.remove();
    };
    requestAnimationFrame(tick);
    return dur + 500;
  }

  window.Lum = { burst, ring, enso, quill };
  const centerOf = (n) => { const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, r }; };


  /* ------------------------------------------------------------------ main loop */
  let header = $('.site-header'), hero = $('.hero'), wordmark = $('.wordmark');
  let scrolled = null, docH = 1;
  const measure = () => { docH = Math.max(1, document.documentElement.scrollHeight - innerHeight); };
  measure();
  function frame(now) {
    if (!airOn) return;
    P.sx += (P.x - P.sx) * 0.12; P.sy += (P.y - P.sy) * 0.12;
    scrollY = window.scrollY;
    drawAir(now);
    // reading progress: a thread of gold along the header
    const prog = Math.min(1, scrollY / docH);
    header.style.setProperty('--lum-progress', prog.toFixed(4));
    const s = scrollY > 12;
    if (s !== scrolled) { scrolled = s; header.classList.toggle('lum-scrolled', s); }
    // the title page drifts back as you scroll away from it
    if (scrollY < innerHeight * 1.2 && hero) {
      hero.style.setProperty('--lum-par', (scrollY / innerHeight).toFixed(4));
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  document.addEventListener('visibilitychange', () => {
    airOn = !document.hidden;
    if (airOn) { airT = performance.now(); requestAnimationFrame(frame); }
  });
  let rz;
  addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { air.fit(); fx.fit(); seedMotes(); measure(); }, 120); });
  new ResizeObserver(measure).observe(document.body);

  /* ------------------------------------------------------------------ 3D tilt (no light spot) */
  const SHEEN = '.tile, .reader, .verdict-ladder, .questions, .care-card, .flow, .sec-item, .facts li, .results > .card, .check, .signal';
  function addSheen(n) {
    n.classList.add('lum-has-sheen');
  }
  $$(SHEEN).forEach(addSheen);
  document.addEventListener('pointermove', (e) => {
    const n = e.target.closest && e.target.closest('.lum-has-sheen');
    if (!n) return;
    const r = n.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    n.style.setProperty('--gx', (x * 100).toFixed(1) + '%');
    n.style.setProperty('--gy', (y * 100).toFixed(1) + '%');
    if (n.matches('.tile, .care-card, .sec-item') && !coarse) {
      n.style.setProperty('--rx', ((0.5 - y) * 7).toFixed(2) + 'deg');
      n.style.setProperty('--ry', ((x - 0.5) * 9).toFixed(2) + 'deg');
    }
  }, { passive: true });
  document.addEventListener('pointerout', (e) => {
    const n = e.target.closest && e.target.closest('.lum-has-sheen');
    if (n && !n.contains(e.relatedTarget)) { n.style.setProperty('--rx', '0deg'); n.style.setProperty('--ry', '0deg'); }
  });

  /* ------------------------------------------------------------------ the wordmark sheds gold */
  if (wordmark) {
    // once the name has been written in, a single slow ripple moves out from it, like a stone set on water
    setTimeout(() => {
      if (window.scrollY > innerHeight) return;
      const r = wordmark.getBoundingClientRect();
      ring(r.left + r.width / 2, r.top + r.height * 0.55, { r0: r.height * 0.3, R: Math.min(280, r.width * 0.42) });
    }, 2350);
  }

  /* ------------------------------------------------------------------ wax buttons: magnetism + press */
  $$('.btn-primary').forEach((b) => {
    b.appendChild(el('span', 'lum-glint'));
    if (!coarse) {
      b.addEventListener('pointermove', (e) => {
        const r = b.getBoundingClientRect();
        b.style.setProperty('--mx', ((e.clientX - r.left - r.width / 2) * 0.12).toFixed(2) + 'px');
        b.style.setProperty('--my', ((e.clientY - r.top - r.height / 2) * 0.22).toFixed(2) + 'px');
      });
      b.addEventListener('pointerleave', () => { b.style.setProperty('--mx', '0px'); b.style.setProperty('--my', '0px'); });
    }
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('.btn, .link-btn, .file-btn, .icon-btn');
    if (!b || b.disabled) return;
    const { x, y } = centerOf(b);
    const px = e.clientX || x, py = e.clientY || y;
    b.classList.remove('lum-press'); void b.offsetWidth; b.classList.add('lum-press');
    if (b.classList.contains('btn-primary')) ring(px, py, { R: 150 });
    else ring(px, py, { R: 46 });
  });

  /* ------------------------------------------------------------------ the editor: still while typing, one ripple on paste */
  const ta = $('#textInput');
  if (ta) {
    const mirror = el('div', 'lum-mirror'); document.body.appendChild(mirror);
    const COPY = ['boxSizing', 'width', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing', 'wordSpacing', 'textIndent', 'textTransform', 'tabSize'];
    let lastT = 0;
    function caret() {
      const cs = getComputedStyle(ta);
      COPY.forEach((k) => { mirror.style[k] = cs[k]; });
      mirror.textContent = ta.value.slice(0, ta.selectionStart);
      const mark = document.createElement('span'); mark.textContent = '​'; mirror.appendChild(mark);
      const r = ta.getBoundingClientRect();
      return { x: r.left + mark.offsetLeft - ta.scrollLeft, y: r.top + mark.offsetTop - ta.scrollTop + parseFloat(cs.lineHeight) * 0.55, r };
    }
    ta.addEventListener('input', (e) => {
      const now = performance.now();
      if (now - lastT < 55 || ta.value.length > 40000) return; lastT = now;
      const c = caret();
      if (c.y < c.r.top || c.y > c.r.bottom) return;
      const big = e.inputType === 'insertFromPaste' || e.inputType === 'insertFromDrop';
      // typing stays silent; only a paste or a dropped file sends one ripple across the page
      if (big) { const k = centerOf(ta); ring(k.x, k.y, { R: Math.max(k.r.width, k.r.height) * 0.55 }); }
    });
  }

  /* ------------------------------------------------------------------ the theme spreads from the switch */
  const toggle = $('#themeToggle');
  document.addEventListener('click', (e) => {
    if (!toggle || !e.target.closest || e.target.closest('#themeToggle') !== toggle || !document.startViewTransition) return;
    e.stopPropagation();   // capture phase: ui.js’s own handler is replaced by this animated one
    const { x, y } = centerOf(toggle);
    const next = dark() ? 'light' : 'dark';
    const R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.classList.add('lum-theming');
    const vt = document.startViewTransition(() => { root.setAttribute('data-theme', next); });
    vt.ready.then(() => {
      root.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${R}px at ${x}px ${y}px)`] },
        { duration: 1100, easing: 'cubic-bezier(.6,.05,.25,1)', pseudoElement: '::view-transition-new(root)' });
    }).catch(() => {});
    vt.finished.finally(() => root.classList.remove('lum-theming'));
    setTimeout(() => { enso(x, y, 34); ring(x, y, { R: 240 }); }, 60);
  }, true);

  /* ------------------------------------------------------------------ tabs, choices, ticks */
  $$('.tab').forEach((t) => t.addEventListener('click', () => {
    const ink = $('.tab-ink'); if (!ink) return;
  }));
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('.segmented input')) { const sp = t.nextElementSibling; if (sp) { const { x, y } = centerOf(sp); ring(x, y, { R: 36 }); } }
    if (t.matches('.check input') && t.checked) { const c = t.closest('.check'); const { x, y } = centerOf(c); ring(x, y, { R: 80 }); }
  });

  /* ------------------------------------------------------------------ the seal */
  $$('.brand').forEach((b) => b.addEventListener('pointerenter', () => { const s = b.querySelector('.seal'); if (!s) return; const { x, y } = centerOf(s); ring(x, y, { R: 38 }); }));

  /* ------------------------------------------------------------------ scroll reveals */
  const REVEAL = [
    ['.section-head', 'head'],
    ['.tile', 'tile'], ['.verdict-ladder', 'rise'], ['.verdict-ladder li', 'ladder'],
    ['.manifesto > p', 'ink'], ['.facts li', 'fact'], ['.questions', 'rise'], ['.questions li', 'ladder'],
    ['.care-card', 'tile'], ['.flow-step', 'seal'], ['.flow-arrow', 'thread'], ['.sec-item', 'tile'],
    ['.site-footer', 'rise'],
  ];
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      const n = en.target; io.unobserve(n);
      n.classList.add('is-in');
      if (n.dataset.lum === 'seal') setTimeout(() => { const s = n.querySelector('.flow-n'); if (s) { const { x, y } = centerOf(s); ring(x, y, { R: 44 }); } }, 380 + (parseFloat(n.style.getPropertyValue('--d')) || 0) * 1000);
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
  for (const [sel, kind] of REVEAL) {
    const group = new Map();
    $$(sel).forEach((n) => {
      if (n.getBoundingClientRect().top < innerHeight * 0.9 && window.scrollY < 10 && kind !== 'head') return;   // already in view: leave it
      const p = n.parentElement, i = group.get(p) || 0; group.set(p, i + 1);
      n.dataset.lum = kind; n.classList.add('lum-reveal');
      n.style.setProperty('--d', (Math.min(i, 8) * 0.09).toFixed(2) + 's');
      io.observe(n);
    });
  }

  /* ------------------------------------------------------------------ nav: which chapter you’re reading */
  const links = $$('.nav a');
  const spy = new IntersectionObserver((entries) => {
    for (const en of entries) if (en.isIntersecting) links.forEach((a) => a.classList.toggle('is-current', a.getAttribute('href') === '#' + en.target.id));
  }, { rootMargin: '-45% 0px -50% 0px' });
  ['analyze', 'method', 'ethics', 'privacy'].forEach((id) => { const s = document.getElementById(id); if (s) spy.observe(s); });

  /* ------------------------------------------------------------------ results: wait for the ceremony, then unfurl */
  const results = $('#results');
  if (results) {
    let waitT = null;
    const play = () => {
      clearTimeout(waitT);
      results.classList.remove('lum-wait');
      results.classList.remove('lum-play'); void results.offsetWidth; results.classList.add('lum-play');
      $$(SHEEN, results).forEach(addSheen);
      // replay the dial so it is seen, not finished behind the veil
      const ring_ = results.querySelector('.pg-ring');
      const arc = ring_ && ring_.querySelector('.pg-fg'), num = ring_ && ring_.querySelector('.pg-num');
      const m = ring_ && /(\d+) percent/.exec(ring_.getAttribute('aria-label') || '');
      if (arc && num && m) {
        const pct = +m[1], C = parseFloat(arc.getAttribute('stroke-dasharray'));
        arc.style.transition = 'none'; arc.style.strokeDashoffset = String(C); num.textContent = '0';
        void arc.getBoundingClientRect();
        setTimeout(() => {
          arc.style.transition = 'stroke-dashoffset 1.6s cubic-bezier(.22,1,.36,1)';
          arc.style.strokeDashoffset = String(C * (1 - pct / 100));
          const t0 = performance.now(), token = (num.__lumAnim = (num.__lumAnim || 0) + 1);
          const step = (now) => { if (num.__lumAnim !== token) return; const t = Math.min(1, (now - t0) / 1600); num.textContent = String(Math.round(pct * (1 - Math.pow(1 - t, 4)))); if (t < 1) requestAnimationFrame(step); else { const k = centerOf(ring_); enso(k.x, k.y, k.r.width * 0.56); ring(k.x, k.y, { r0: k.r.width * 0.5, R: k.r.width * 1.1 }); } };
          requestAnimationFrame(step);
        }, 520);
      }
      const verdict = results.querySelector('.verdict');
      if (verdict) setTimeout(() => { const chip = verdict.querySelector('.chip'); if (chip) { const { x, y } = centerOf(chip); ring(x, y, { R: 70 }); } }, 420);
    };
    new MutationObserver(() => {
      if (!results.firstElementChild || results.hidden) return;
      if (document.querySelector('.rite')) {
        results.classList.add('lum-wait');
        const gone = new MutationObserver(() => { if (!document.querySelector('.rite')) { gone.disconnect(); play(); } });
        gone.observe(document.body, { childList: true });
        waitT = setTimeout(() => { gone.disconnect(); play(); }, 6000);   // never leave results hidden
      } else play();
    }).observe(results, { childList: true });
  }

  /* ------------------------------------------------------------------ toast: a little gold when it appears */
})();
