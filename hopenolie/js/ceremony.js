'use strict';
/*
 * HopeNoLie — the reading ceremony.
 * A full-screen astrolabe that draws itself while the text is read, gold dust that drifts and
 * gathers, and the reveal: a thread of light traces the dial while the score counts up, then a slow ripple.
 * Everything is built with createElement / textContent (Trusted Types safe). Click or press any key
 * during the reveal to skip ahead. Honors prefers-reduced-motion.
 */
window.Candor = window.Candor || {};

Candor.Ceremony = (() => {
  const SVGNS = 'http://www.w3.org/2000/svg';
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const outQuart = (t) => 1 - Math.pow(1 - t, 4);

  function mk(ns, tag, attrs, kids) {
    const e = ns ? document.createElementNS(ns, tag) : document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined) continue;
      if (k === 'text') e.textContent = v; else e.setAttribute(k, String(v));
    }
    (kids || []).forEach((c) => c && e.appendChild(c));
    return e;
  }
  const H = (t, a, k) => mk(null, t, a, k);
  const S = (t, a, k) => mk(SVGNS, t, a, k);

  function isDark() {
    const m = getComputedStyle(document.body).backgroundColor.match(/\d+(\.\d+)?/g);
    if (!m) return false;
    const [r, g, b] = m.map(Number);
    return (0.299 * r + 0.587 * g + 0.114 * b) < 110;
  }

  /* ---------------- gold dust (canvas) ---------------- */
  class Dust {
    constructor(canvas) {
      this.c = canvas; this.x = canvas.getContext('2d');
      this.dark = isDark();
      // dark: soft glowing motes, added as light. light: crisp gold-leaf flecks with a bright core.
      const cols = this.dark ? ['#eef2ff', '#ece4cc', '#d6dcff', '#e6dcc2'] : ['#e0a92e', '#d4982a', '#eebc4a', '#c98a1e'];
      this.sprites = cols.map((col) => {
        const s = document.createElement('canvas'); s.width = s.height = 64;
        const g = s.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        if (this.dark) { gr.addColorStop(0, col); gr.addColorStop(0.25, col); gr.addColorStop(1, 'rgba(0,0,0,0)'); }
        else { gr.addColorStop(0, '#fff8dc'); gr.addColorStop(0.12, col); gr.addColorStop(0.32, col + 'aa'); gr.addColorStop(0.6, col + '22'); gr.addColorStop(1, col + '00'); }
        g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return s;
      });
      this.k = this.dark ? 5 : 3.6;
      this.motes = []; this.sparks = []; this.ripples = []; this.mode = 'drift'; this.cx = 0; this.cy = 0; this.alive = true;
      this.resize(); addEventListener('resize', this.onResize = () => this.resize());
      const n = Math.min(170, Math.round(this.w * this.h / 8500));
      for (let i = 0; i < n; i++) this.motes.push(this.mote(true));
      this.last = performance.now(); requestAnimationFrame((t) => this.frame(t));
    }
    resize() {
      const d = Math.min(2, devicePixelRatio || 1);
      this.w = innerWidth; this.h = innerHeight;
      this.c.width = this.w * d; this.c.height = this.h * d; this.x.setTransform(d, 0, 0, d, 0, 0);
    }
    mote(anywhere) {
      return { x: Math.random() * this.w, y: anywhere ? Math.random() * this.h : this.h + 10,
        vx: 0, vy: -(0.12 + Math.random() * 0.45), rise: -(0.12 + Math.random() * 0.45), r: 0.6 + Math.random() * 2.2, ph: Math.random() * 6.28,
        sp: Math.random() * 3 | 0, tw: 0.6 + Math.random() * 1.6 };
    }
    burst() { /* the ripples were removed at the user's request (2026-12-07) */ }
    scatter() {   // an exhale: the gathered motes drift slowly back out into the dark
      this.mode = 'drift';
      for (const m of this.motes) {
        const a = Math.atan2(m.y - this.cy, m.x - this.cx) + (Math.random() - 0.5) * 0.5, v = 0.5 + Math.random() * 1.6;
        m.vx = Math.cos(a) * v; m.vy = Math.sin(a) * v;
      }
    }
    trail(x, y) {
      this.sparks.push({ x, y, vx: 0, vy: 0, r: 0.9, life: 0.7, decay: 0.006, sp: 0 });   // a thin thread of light, slowly fading
    }
    frame(t) {
      if (!this.alive) return;
      const dt = Math.min(3, (t - this.last) / 16.67); this.last = t;
      const X = this.x; X.clearRect(0, 0, this.w, this.h);
      X.globalCompositeOperation = this.dark ? 'lighter' : 'source-over';
      for (const m of this.motes) {
        if (this.mode === 'gather') {
          m.vx += (this.cx - m.x) * 0.0016 * dt; m.vy += (this.cy - m.y) * 0.0016 * dt;
          m.vx *= Math.pow(0.9, dt); m.vy *= Math.pow(0.9, dt);
        } else {
          m.vx += Math.sin(t / 1400 + m.ph) * 0.004 * dt; m.vx *= Math.pow(0.975, dt);
          const k = Math.pow(0.972, dt); m.vy = m.vy * k + m.rise * (1 - k);
        }
        m.x += m.vx * dt; m.y += m.vy * dt;
        if (m.y < -12 || m.x < -20 || m.x > this.w + 20) Object.assign(m, this.mote(false));
        const near = this.mode === 'gather' ? Math.min(1, Math.hypot(m.x - this.cx, m.y - this.cy) / 140) : 1;
        X.globalAlpha = (0.65 + 0.35 * (0.5 + 0.5 * Math.sin(t / 1800 * m.tw + m.ph))) * (this.dark ? 0.9 : 0.55) * near;
        const s = m.r * this.k; X.drawImage(this.sprites[m.sp], m.x - s / 2, m.y - s / 2, s, s);
      }
      for (let i = this.sparks.length - 1; i >= 0; i--) {
        const p = this.sparks[i];
        p.vx *= Math.pow(0.985, dt); p.vy *= Math.pow(0.985, dt);
        p.x += p.vx * dt; p.y += p.vy * dt; p.life -= p.decay * dt;
        if (p.life <= 0) { this.sparks.splice(i, 1); continue; }
        X.globalAlpha = Math.min(1, p.life * 1.3) * (this.dark ? 1 : 0.8);
        const s = p.r * this.k * 1.2 * (0.5 + p.life * 0.5); X.drawImage(this.sprites[p.sp % this.sprites.length], p.x - s / 2, p.y - s / 2, s, s);
      }
      const hue = this.dark ? ['208,220,255', '238,224,190', '200,186,255'] : ['112,96,72', '150,118,66', '104,104,140'];
      for (let i = this.ripples.length - 1; i >= 0; i--) {
        const q = this.ripples[i]; q.t += dt / 60; if (q.t < 0) continue;
        const p = q.t / q.dur; if (p >= 1) { this.ripples.splice(i, 1); continue; }
        X.globalAlpha = Math.pow(1 - p, 1.8) * Math.min(1, p / 0.06) * (this.dark ? 0.6 : 0.45);
        X.strokeStyle = `rgb(${hue[q.k]})`; X.lineWidth = q.k ? 0.6 : 0.9;
        X.beginPath(); X.arc(q.x, q.y, 4 + q.R * (1 - Math.pow(1 - p, 4)), 0, 6.2832); X.stroke();
      }
      X.globalAlpha = 1;
      requestAnimationFrame((tt) => this.frame(tt));
    }
    stop() { this.alive = false; removeEventListener('resize', this.onResize); }
  }

  /* ---------------- the astrolabe (SVG) ---------------- */
  const R_DIAL = 150, C_DIAL = 2 * Math.PI * R_DIAL;
  function orb(words) {
    const defs = S('defs', {}, [
      S('linearGradient', { id: 'rite-gold', x1: '0', y1: '0', x2: '1', y2: '1' }, [
        S('stop', { offset: '0', class: 'rs-1' }), S('stop', { offset: '0.45', class: 'rs-2' }),
        S('stop', { offset: '0.7', class: 'rs-3' }), S('stop', { offset: '1', class: 'rs-1' })]),
      S('radialGradient', { id: 'rite-core' }, [S('stop', { offset: '0', class: 'rc-1' }), S('stop', { offset: '1', class: 'rc-2' })]),
      S('filter', { id: 'rite-glow', x: '-50%', y: '-50%', width: '200%', height: '200%' }, [
        S('feGaussianBlur', { stdDeviation: '3.2', result: 'b' }),
        S('feMerge', {}, [S('feMergeNode', { in: 'b' }), S('feMergeNode', { in: 'SourceGraphic' })])]),
      S('path', { id: 'rite-wordpath', d: 'M0,-174a174,174 0 1,1 0,348a174,174 0 1,1 0,-348' }),
    ]);
    const ticks = [];
    for (let i = 0; i < 120; i++) {
      const a = i * 3 * Math.PI / 180, long = i % 10 === 0, mid = i % 5 === 0;
      const r1 = 198, r2 = long ? 184 : mid ? 189 : 193;
      ticks.push(S('line', { x1: (Math.sin(a) * r1).toFixed(2), y1: (-Math.cos(a) * r1).toFixed(2), x2: (Math.sin(a) * r2).toFixed(2), y2: (-Math.cos(a) * r2).toFixed(2), class: long ? 'tk-l' : 'tk' }));
    }
    const gems = [];
    for (let i = 0; i < 12; i++) gems.push(S('path', { d: 'M0,-207 3.2,-203 0,-199 -3.2,-203Z', transform: `rotate(${i * 30})`, class: 'gem' }));
    const petals = [], sepals = [];
    for (let i = 0; i < 12; i++) {
      petals.push(S('path', { d: 'M0,0C24,-38 26,-92 0,-132C-26,-92 -24,-38 0,0', transform: `rotate(${i * 30})`, pathLength: 1, class: 'petal', style: null }));
      sepals.push(S('path', { d: 'M0,-40C10,-58 10,-74 0,-86C-10,-74 -10,-58 0,-40', transform: `rotate(${i * 30 + 15})`, pathLength: 1, class: 'sepal' }));
    }
    petals.forEach((p, i) => p.style.setProperty('--i', i));
    sepals.forEach((p, i) => p.style.setProperty('--i', i));
    let w = words.length ? words : ['reading'];
    let line = ''; while (line.length < 190) line += w.join('  ·  ') + '  ·  ';
    const text = S('text', { class: 'rite-words' }, [S('textPath', { href: '#rite-wordpath', text: line.slice(0, 190) })]);
    const star = S('path', { class: 'rite-star', d: 'M0,-22 5,-5 22,0 5,5 0,22 -5,5 -22,0 -5,-5Z' });
    const arc = S('circle', { class: 'rite-arc', r: R_DIAL, transform: 'rotate(-90)', 'stroke-dasharray': C_DIAL.toFixed(2), 'stroke-dashoffset': C_DIAL.toFixed(2) });
    const comet = S('g', { class: 'rite-comet' }, [S('circle', { r: 11, class: 'cm-halo' }), S('circle', { r: 4.2, class: 'cm-core' })]);
    const svg = S('svg', { class: 'rite-orb', viewBox: '-215 -215 430 430', 'aria-hidden': 'true' }, [
      defs,
      S('circle', { class: 'rite-core', r: 205 }),
      S('g', { class: 'rg-outer' }, [S('circle', { r: 202, class: 'hair' }), S('circle', { r: 180, class: 'hair faint' }), ...ticks, ...gems]),
      S('g', { class: 'rg-words' }, [text]),
      S('g', { class: 'rg-inner' }, [S('circle', { r: 160, class: 'dots' }), S('circle', { r: 142, class: 'hair faint' })]),
      S('g', { class: 'rg-rose' }, [...petals, ...sepals, S('circle', { r: 40, class: 'hair', pathLength: 1 }), S('circle', { r: 28, class: 'hair faint' }), star]),
      S('g', { class: 'rg-dial' }, [S('circle', { class: 'rite-track', r: R_DIAL }), arc, S('circle', { class: 'rite-shock', r: R_DIAL }), comet]),
    ]);
    return { svg, arc, comet };
  }

  /* ---------------- begin ---------------- */
  function begin({ title, steps, words }) {
    const calm = reduced();
    const canvas = H('canvas', { class: 'rite-dust', 'aria-hidden': 'true' });
    const { svg, arc, comet } = orb(words || []);
    const num = H('span', { class: 'rn-n', text: '0' });
    const numWrap = H('div', { class: 'rite-num', 'aria-hidden': 'true' }, [H('div', { class: 'rn-row' }, [num, H('span', { class: 'rn-u', text: '%' })]), H('div', { class: 'rn-l', text: 'AI score' })]);
    const titleEl = H('p', { class: 'rite-title', text: title });
    const chipEl = H('p', { class: 'rite-chip' });
    const items = steps.map((t) => H('li', {}, [H('span', { class: 'sc-mark', 'aria-hidden': 'true' }), H('span', { class: 'sc-text', text: t })]));
    const list = H('ol', { class: 'rite-steps' }, items);
    const time = H('p', { class: 'rite-time', 'aria-hidden': 'true' });
    const subEl = H('p', { class: 'rite-sub' });
    const hint = H('p', { class: 'rite-hint', text: matchMedia('(pointer: coarse)').matches ? 'Tap anywhere to continue' : 'Click anywhere to continue' });
    const root = H('div', { class: 'rite', role: 'status', 'aria-live': 'polite' }, [
      canvas, H('div', { class: 'rite-veil', 'aria-hidden': 'true' }), H('div', { class: 'rite-flash', 'aria-hidden': 'true' }),
      H('div', { class: 'rite-stage' }, [H('div', { class: 'rite-orbwrap' }, [svg, numWrap]), chipEl, titleEl, subEl, list, time, hint]),
    ]);
    if (calm) root.classList.add('is-calm');
    document.body.appendChild(root);
    const dust = calm ? null : new Dust(canvas);
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('is-on')));

    const t0 = performance.now(); let timer = null; let skip = null; let skipped = false;
    const onSkip = (e) => { if (!skip) return; if (e.type === 'keydown' && e.key === 'Tab') return; skipped = true; skip(); };
    root.addEventListener('pointerdown', onSkip); addEventListener('keydown', onSkip);
    const pause = (ms) => (skipped ? Promise.resolve() : Promise.race([wait(ms), new Promise((r) => { skip = r; })]));
    const centre = () => { const b = svg.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, k: b.width / 430 }; };

    const api = {
      step(i, label) {
        items.forEach((li, j) => { li.className = j < i ? 'is-done' : j === i ? 'is-active' : ''; });
        if (label) items[i].querySelector('.sc-text').textContent = label;
      },
      ticking(on) {
        clearInterval(timer); time.textContent = '';
        if (on) { const s0 = performance.now(); timer = setInterval(() => { time.textContent = `${Math.round((performance.now() - s0) / 1000)} s`; }, 500); }
      },
      /* The score reveal. p: 0..1, show: false for "too short", band: human|mid|ai */
      async reveal({ p, show, band, title: vTitle, chip, sub }) {
        clearInterval(timer); time.textContent = '';
        items.forEach((li) => { li.className = 'is-done'; });
        const minLeft = 1600 - (performance.now() - t0);
        if (minLeft > 0) await wait(minLeft);
        root.classList.add(`band-${band}`);
        const pct = Math.round(Math.max(0, Math.min(1, p)) * 100);
        // 1. the rose folds inward, the dust gathers to the centre
        root.classList.add('is-gathering');
        if (dust) { const c = centre(); dust.cx = c.x; dust.cy = c.y; dust.mode = 'gather'; }
        await pause(calm ? 0 : 750);
        // 2. a flash of light; the dial appears
        root.classList.add('is-flash', 'is-dial');
        if (dust) { const c = centre(); dust.cx = c.x; dust.cy = c.y; dust.scatter(); dust.burst(c.x, c.y, 60, 0.9); }
        await pause(calm ? 0 : 320);
        // 3. the comet traces the dial while the number counts up
        if (show) {
          const dur = calm || skipped ? 0 : 1500 + 900 * (pct / 100);
          const s0 = performance.now();
          await new Promise((done) => {
            const tick = (now) => {
              const t = dur ? Math.min(1, (now - s0) / dur) : 1;
              const e = skipped ? 1 : outQuart(t);
              const cur = pct * e;
              arc.setAttribute('stroke-dashoffset', (C_DIAL * (1 - cur / 100)).toFixed(2));
              num.textContent = String(Math.round(cur));
              const a = (cur / 100) * 2 * Math.PI;
              const x = Math.sin(a) * R_DIAL, y = -Math.cos(a) * R_DIAL;
              comet.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
              if (dust && t < 1 && !skipped) { const c = centre(); dust.trail(c.x + x * c.k, c.y + y * c.k); }
              if (t < 1 && !skipped) requestAnimationFrame(tick); else done();
            };
            requestAnimationFrame(tick);
          });
          // 4. it lands: sparks, a ripple of light, the verdict
          if (dust) { const c = centre(); const a = (pct / 100) * 2 * Math.PI; dust.burst(c.x + Math.sin(a) * R_DIAL * c.k, c.y - Math.cos(a) * R_DIAL * c.k, 90, 1); }
        } else {
          num.textContent = '—'; root.classList.add('no-score');
        }
        root.classList.add('is-landed');
        titleEl.textContent = vTitle;
        chipEl.textContent = chip && chip.toLowerCase() !== (vTitle || '').toLowerCase() ? chip : '';
        subEl.textContent = sub || '';
        // the quill writes the verdict (js/illumination.js); wait for it before moving on
        const writeMs = !calm && !skipped && window.Lum && Lum.quill ? Lum.quill(titleEl, root) : 0;
        await pause(calm ? 900 : 2000 + writeMs);
      },
      async close(fast) {
        clearInterval(timer);
        root.removeEventListener('pointerdown', onSkip); removeEventListener('keydown', onSkip);
        root.classList.add('is-closing');
        await wait(fast ? 250 : 800);
        if (dust) dust.stop();
        root.remove();
      },
    };
    api.step(0);
    return api;
  }

  function wordsOf(text) {
    const seen = new Set(), out = [];
    for (const w of (text.match(/[A-Za-zÀ-ÿ’']{4,}/g) || [])) {
      const k = w.toLowerCase(); if (seen.has(k)) continue; seen.add(k); out.push(w);
      if (out.length >= 40) break;
    }
    return out;
  }

  return { begin, wordsOf };
})();
