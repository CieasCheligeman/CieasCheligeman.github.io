'use strict';
/*
 * HopeNoLie — vines: an illuminated-manuscript border that grows around the reader.
 *
 * Gold stems climb the outside of the reader card from its corners, sprouting curling tendrils, sage and
 * gold leaves, gold berries and the odd rubric-red flower. They grow in when the reader first comes into
 * view, and a little further with every few words typed (a paste is a growth spurt), until the border is
 * complete. Leaves sway. Everything is generated from a fixed seed, so the border is the same each visit and
 * survives resizing. Decorative only: aria-hidden, pointer-events: none, off under reduced motion, and only
 * drawn where there is real margin beside the card.
 */
(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const card = document.querySelector('.reader');
  const ta = document.getElementById('textInput');
  if (!card) return;
  const NS = 'http://www.w3.org/2000/svg';
  const S = (tag, attrs = {}, kids = []) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); kids.forEach((c) => n.appendChild(c)); return n; };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  /* smooth path through points (Catmull–Rom → cubic Bézier) */
  function smooth(pts) {
    let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      d += ` C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
    }
    return d;
  }

  const svg = S('svg', { class: 'lum-vines', 'aria-hidden': 'true', focusable: 'false' });
  const defs = S('defs', {}, [
    S('radialGradient', { id: 'lv-berry', cx: '35%', cy: '30%', r: '70%' }, [S('stop', { offset: '0', class: 'lvb-1' }), S('stop', { offset: '0.45', class: 'lvb-2' }), S('stop', { offset: '1', class: 'lvb-3' })]),
    S('linearGradient', { id: 'lv-gold', x1: '0', y1: '0', x2: '1', y2: '1' }, [S('stop', { offset: '0', class: 'lvg-1' }), S('stop', { offset: '0.5', class: 'lvg-2' }), S('stop', { offset: '1', class: 'lvg-1' })]),
  ]);
  card.appendChild(svg);

  let parts = [];   // { at, el, kind, len }
  let G = 0, target = 0, running = false, last = 0;

  const LEAF = 'M0 0 C 4 -5.5, 11 -6.5, 18 -1.5 C 19.5 -0.6, 19.5 0.6, 18 1.5 C 11 6.5, 4 5.5, 0 0 Z';
  const VEIN = 'M1.5 0 C 7 -0.4, 12 -0.4, 17 0';

  function build() {
    const rand = rng(1471);
    while (svg.lastChild) svg.removeChild(svg.lastChild);
    svg.appendChild(defs);
    parts = [];
    const r = card.getBoundingClientRect();
    const cw = card.offsetWidth, chh = card.offsetHeight;
    const margin = Math.min(r.left, document.documentElement.clientWidth - r.right);
    if (margin < 34 || cw < 500) { svg.style.display = 'none'; return; }
    svg.style.display = '';
    const reach = clamp(margin - 10, 26, 78);   // how far the vine may wander outward
    const O = 120;                              // svg overhangs the card on every side
    svg.setAttribute('viewBox', `${-O} ${-O} ${cw + 2 * O} ${chh + 2 * O}`);
    svg.style.left = -O + 'px'; svg.style.top = -O + 'px';
    svg.style.width = cw + 2 * O + 'px'; svg.style.height = chh + 2 * O + 'px';
    const gStems = S('g', { class: 'lv-stems' }), gTend = S('g', { class: 'lv-tendrils' }), gLeaf = S('g', { class: 'lv-leaves' }), gFruit = S('g', { class: 'lv-fruit' });
    svg.append(gTend, gStems, gLeaf, gFruit);

    // four vines: each starts at a corner and runs along one long side, then turns along a short stretch of the top or bottom
    const off = 12;
    const runs = [
      { from: [-off, chh + off - 6], dir: [0, -1], len: chh * 0.96, out: [-1, 0], turn: { dir: [1, 0], len: cw * 0.2, out: [0, -1] }, at0: 0 },
      { from: [cw + off, chh + off - 6], dir: [0, -1], len: chh * 0.96, out: [1, 0], turn: { dir: [-1, 0], len: cw * 0.2, out: [0, -1] }, at0: 0.02 },
      { from: [-off + 6, chh + off], dir: [1, 0], len: cw * 0.16, out: [0, 1], at0: 0.08 },
      { from: [cw + off - 6, chh + off], dir: [-1, 0], len: cw * 0.16, out: [0, 1], at0: 0.1 },
    ];
    for (const run of runs) {
      // stem points: along the side with a slow wobble, then (optionally) around the corner
      const pts = []; const step = 26;
      const n = Math.max(3, Math.round(run.len / step));
      for (let i = 0; i <= n; i++) {
        const s = i / n, w = Math.sin(s * Math.PI * (run.len / 120) + rand() * 0.4) * 4.5;
        pts.push([run.from[0] + run.dir[0] * run.len * s + run.out[0] * w, run.from[1] + run.dir[1] * run.len * s + run.out[1] * w]);
      }
      let segs = [{ pts, out: run.out, dir: run.dir }];
      if (run.turn) {
        const end = pts[pts.length - 1];
        const corner = [end[0] + run.dir[0] * 14 + run.out[0] * 2, end[1] + run.dir[1] * 14];
        const tp = [end, corner];
        const m = Math.max(3, Math.round(run.turn.len / step));
        for (let i = 1; i <= m; i++) {
          const s = i / m, w = Math.sin(s * Math.PI * (run.turn.len / 110)) * 3.5;
          tp.push([corner[0] + run.turn.dir[0] * run.turn.len * s + run.turn.out[0] * w, corner[1] + run.turn.dir[1] * run.turn.len * s + run.turn.out[1] * w]);
        }
        pts.push(...tp.slice(1));
        segs = [{ pts, out: run.out, dir: run.dir, turnAt: n, turnOut: run.turn.out }];
      }
      const stem = S('path', { d: smooth(pts), class: 'lv-stem', pathLength: '1' });
      gStems.appendChild(stem);
      const L = stem.getTotalLength();
      const stemSpan = 0.62;                      // a stem finishes growing at G = at0 + stemSpan
      parts.push({ el: stem, kind: 'stem', at: run.at0, span: stemSpan });

      // offshoots along the stem
      let s = 0.05 + rand() * 0.04, side = rand() < 0.5 ? 1 : -1;
      while (s < 0.97) {
        const p = stem.getPointAtLength(L * s), p2 = stem.getPointAtLength(Math.min(L, L * s + 1));
        const tx = p2.x - p.x, ty = p2.y - p.y, tl = Math.hypot(tx, ty) || 1;
        const t = [tx / tl, ty / tl];
        // outward = whichever normal points away from the card centre
        let nrm = [-t[1], t[0]];
        if ((p.x - cw / 2) * nrm[0] + (p.y - chh / 2) * nrm[1] < 0) nrm = [-nrm[0], -nrm[1]];
        const at = run.at0 + stemSpan * s;
        const kind = rand();
        side = -side;
        // a leaf right on the stem, either side, pointing forward
        if (rand() < 0.8) addLeaf(gLeaf, p.x, p.y, Math.atan2(t[1], t[0]) + side * (0.7 + rand() * 0.5), 0.85 + rand() * 0.45, at + 0.01, rand);
        if (kind < 0.55) addTendril(gTend, gLeaf, gFruit, p, t, nrm, reach * (0.55 + rand() * 0.45), at, rand);
        else if (kind < 0.72) addFlower(gFruit, p.x + nrm[0] * 9, p.y + nrm[1] * 9, at + 0.03, rand);
        s += (0.07 + rand() * 0.07) * (420 / Math.max(260, L)) * 1.6;
      }
    }
    apply(true);
  }

  function addLeaf(g, x, y, ang, scale, at, rand) {
    const tone = rand() < 0.55 ? 's' : 'g';
    const inner = S('g', { class: rand() < 0.45 ? 'lv-sway sw' : 'lv-sway' }, [S('path', { d: LEAF, class: `lv-leaf ${tone}` }), S('path', { d: VEIN, class: 'lv-vein' })]);
    inner.style.setProperty('--sd', (-rand() * 6).toFixed(2) + 's');
    inner.style.setProperty('--sa', (2 + rand() * 4).toFixed(1) + 'deg');
    const outer = S('g', { transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${(ang * 180 / Math.PI).toFixed(1)}) scale(${scale.toFixed(2)})` }, [inner]);
    g.appendChild(outer);
    parts.push({ el: inner, kind: 'leaf', at, span: 0.05 });
  }

  function addTendril(gT, gL, gF, p, t, nrm, reach, at, rand) {
    // out from the stem, then a tightening spiral (a logarithmic curl)
    const dirSign = rand() < 0.5 ? 1 : -1;
    const pts = [[p.x, p.y]];
    const ux = nrm[0] * 0.8 + t[0] * 0.6, uy = nrm[1] * 0.8 + t[1] * 0.6;
    const len = reach * 0.55;
    for (let i = 1; i <= 4; i++) pts.push([p.x + ux * len * i / 4 + nrm[0] * Math.sin(i) * 2, p.y + uy * len * i / 4 + nrm[1] * Math.sin(i) * 2]);
    const end = pts[pts.length - 1];
    let a = Math.atan2(uy, ux) - dirSign * Math.PI / 2, rad = reach * 0.22;
    const cx = end[0] - Math.cos(a) * rad, cy = end[1] - Math.sin(a) * rad;
    for (let i = 1; i <= 16; i++) {
      a += dirSign * 0.42; rad *= 0.9;
      pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]);
    }
    const path = S('path', { d: smooth(pts), class: 'lv-tendril', pathLength: '1' });
    gT.appendChild(path);
    parts.push({ el: path, kind: 'line', at, span: 0.07 });
    // leaves along the tendril, berries at the curl
    const mid = pts[2];
    addLeaf(gL, mid[0], mid[1], Math.atan2(uy, ux) + dirSign * 0.9, 0.75 + rand() * 0.35, at + 0.03, rand);
    if (rand() < 0.6) {
      const k = pts[6];
      for (let i = 0; i < 3; i++) {
        const b = S('circle', { cx: (k[0] + (rand() - 0.5) * 7).toFixed(1), cy: (k[1] + (rand() - 0.5) * 7).toFixed(1), r: (2.4 + rand() * 1.6).toFixed(1), class: 'lv-berry' });
        gF.appendChild(b);
        parts.push({ el: b, kind: 'pop', at: at + 0.06 + i * 0.008, span: 0.03 });
      }
    }
  }

  function addFlower(g, x, y, at, rand) {
    const petals = [];
    const n = 5, rot = rand() * 72;
    for (let i = 0; i < n; i++) petals.push(S('path', { d: 'M0 0 C 2.6 -2.2, 6.6 -2.4, 7.6 0 C 6.6 2.4, 2.6 2.2, 0 0 Z', class: 'lv-petal', transform: `rotate(${(rot + i * 360 / n).toFixed(1)})` }));
    const fl = S('g', { class: 'lv-flower' }, [...petals, S('circle', { r: '1.9', class: 'lv-heart' })]);
    g.appendChild(S('g', { transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(1.45)` }, [fl]));
    parts.push({ el: fl, kind: 'pop', at, span: 0.05 });
  }

  /* draw the current growth G */
  function apply(force) {
    for (const p of parts) {
      const u = clamp((G - p.at) / p.span, 0, 1);
      if (!force && p.u === u) continue;
      p.u = u;
      if (p.kind === 'stem' || p.kind === 'line') {
        p.el.style.strokeDashoffset = (1 - u).toFixed(4);
        p.el.style.opacity = u > 0 ? 1 : 0;
      } else {
        const e = u < 1 ? 1 - Math.pow(1 - u, 3) * Math.cos(u * 4.2) : 1;   // ease out with a little overshoot
        p.el.style.scale = u > 0 ? e.toFixed(3) : '0';
        p.el.style.opacity = u > 0 ? Math.min(1, u * 3).toFixed(2) : '0';
      }
    }
  }
  function grow(now) {
    const dt = Math.min(64, now - last) / 1000; last = now;
    G = Math.min(target, G + dt * 0.09);
    apply(false);
    if (G < target) requestAnimationFrame(grow); else running = false;
  }
  function growTo(t) {
    target = clamp(Math.max(target, t), 0, 1.02);
    if (!running && G < target) { running = true; last = performance.now(); requestAnimationFrame(grow); }
  }

  /* when to grow */
  const start = () => {
    build();
    new IntersectionObserver((en, ob) => { if (en[0].isIntersecting) { ob.disconnect(); setTimeout(() => growTo(0.5), 900); } }, { threshold: 0.25 }).observe(card);
  };
  if (ta) {
    let typed = 0;
    ta.addEventListener('input', (e) => {
      if (e.inputType === 'insertFromPaste' || e.inputType === 'insertFromDrop') { growTo(target + 0.22); return; }
      if (e.data === ' ' || e.inputType === 'insertLineBreak') { typed++; growTo(0.5 + typed * 0.012); }
    });
  }
  let rz, lastSize = '';
  new ResizeObserver(() => {
    const k = `${card.offsetWidth}x${card.offsetHeight}x${document.documentElement.clientWidth}`;
    if (k === lastSize) return; lastSize = k;
    clearTimeout(rz); rz = setTimeout(() => { build(); }, 160);
  }).observe(card);
  if (document.readyState === 'complete') start(); else addEventListener('load', start);
})();
