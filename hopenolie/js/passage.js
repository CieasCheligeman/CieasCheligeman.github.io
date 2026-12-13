'use strict';
/*
 * HopeNoLie — passage: moving between pages turns a leaf of the book.
 *
 * Uses cross-document View Transitions (css/passage.css does the 3D page turn, the light pouring through
 * the gap, and the new page rising out of it). This script decides the direction (forward to the
 * neurodiversity page, back to the reader) and, on the arriving page, opens deep space in the gap between the
 * pages: still stars and slow ripples from the spine, on a canvas that floats above both for the length of the turn.
 *
 * Loaded as a parser-blocking script in <head> so the pagereveal listener exists before first render.
 * Nothing is stored; the direction comes from the Navigation API's own record of where you came from.
 * Browsers without cross-document transitions get a short gilded fade instead. Reduced motion: none of it.
 */
(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ORDER = { index: 0, screen: 1 };
  const pageOf = (u) => { try { return /screen\.html$/.test(new URL(u, location.href).pathname) ? 'screen' : 'index'; } catch (_) { return 'index'; } };
  const dirOf = (from, to) => (ORDER[pageOf(to)] < ORDER[pageOf(from)] ? 'back' : 'forward');
  const crossDocVT = 'onpagereveal' in window && typeof CSSViewTransitionRule !== 'undefined';

  if (reduce) {
    addEventListener('pagereveal', (e) => { if (e.viewTransition) e.viewTransition.skipTransition(); });
    return;
  }

  addEventListener('pageswap', (e) => {
    if (!e.viewTransition || !e.activation || !e.activation.entry) return;
    const to = e.activation.entry.url;
    if (pageOf(to) === pageOf(location.href)) { e.viewTransition.skipTransition(); return; }
    if (e.viewTransition.types) e.viewTransition.types.add(dirOf(location.href, to));
  });

  addEventListener('pagereveal', (e) => {
    if (!e.viewTransition) return;
    const act = window.navigation && navigation.activation;
    const from = act && act.from && act.from.url;
    if (from && pageOf(from) === pageOf(location.href)) { e.viewTransition.skipTransition(); return; }
    // with only two pages, where we landed says which way the leaf turned
    const dir = pageOf(location.href) === 'index' ? 'back' : 'forward';
    if (e.viewTransition.types) e.viewTransition.types.add(dir);
    storm(dir);
  });

  /* ---------------------------------------------------------------- the space between the pages */
  // As the leaf lifts, the gap behind it is not paper but deep space: a field of distant stars, very still,
  // and slow ripples moving out from the spine like waves through spacetime. A thin line of light rides the
  // turning edge. Nothing bursts; everything moves at the pace of breathing.
  function storm(dir) {
    const cv = document.createElement('canvas');
    cv.className = 'gilt-storm';
    cv.setAttribute('aria-hidden', 'true');
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const W = innerWidth, H = innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    (document.body || document.documentElement).appendChild(cv);
    const ctx = cv.getContext('2d');
    ctx.scale(dpr, dpr);
    const root = document.documentElement;
    const dark = root.getAttribute('data-theme') === 'dark' || (!root.getAttribute('data-theme') && matchMedia('(prefers-color-scheme: dark)').matches);
    const C = dark ? { line: '228,234,255', a: '208,220,255', b: '238,224,190', c: '200,186,255', star: '235,240,255' }
                   : { line: '120,100,70', a: '112,96,72', b: '150,118,66', c: '104,104,140', star: '90,80,70' };

    // must match css/passage.css: 1.05s turn, 160vw perspective, 0deg -> 100deg
    const TURN = 1.05, P = 1.6 * W;
    const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
    const spineX = dir === 'forward' ? 0 : W;
    function edgeX(t) {
      const th = ease(Math.min(1, Math.max(0, t / TURN))) * (100 * Math.PI / 180);
      const x = W * Math.cos(th) * P / Math.max(P - W * Math.sin(th), P * 0.25);
      return dir === 'forward' ? x : W - x;
    }
    const stars = Array.from({ length: Math.round(Math.min(220, W * H / 5200)) }, () => ({
      x: Math.random() * W, y: Math.random() * H, r: Math.pow(Math.random(), 3) * 1.4 + 0.3, a: 0.25 + Math.random() * 0.75, d: 0.2 + Math.random() * 0.8,
    }));
    const waves = [];   // ripples from the spine removed at the user's request (2026-12-07)
    const away = dir === 'forward' ? 1 : -1;
    const END = 2.9;

    const t0 = performance.now();
    function tick(now) {
      const t = (now - t0) / 1000;
      ctx.clearRect(0, 0, W, H);
      ctx.globalCompositeOperation = dark ? 'lighter' : 'source-over';
      const ex = edgeX(t);
      const life = Math.min(1, t / 0.5) * (t > END - 1 ? Math.max(0, (END - t) / 1) : 1);

      // the starfield, seen only in the gap the leaf has opened, drifting almost imperceptibly
      for (const s of stars) {
        const sx = s.x + away * t * 6 * s.d;
        const inGap = dir === 'forward' ? sx > ex : sx < ex;
        const vis = t < TURN ? (inGap ? 1 : 0) : 1;
        if (!vis) continue;
        ctx.fillStyle = `rgba(${C.star},${s.a * life * (dark ? 0.9 : 0.45)})`;
        ctx.beginPath(); ctx.arc(sx, s.y, s.r, 0, 6.2832); ctx.fill();
      }

      // ripples from the spine, wide and slow, three hues a breath apart
      for (const w of waves) {
        const tt = t - w.t0; if (tt < 0) continue;
        const p = tt / 2.4; if (p >= 1) continue;
        const r = 20 + Math.hypot(W, H) * 0.9 * (1 - Math.pow(1 - p, 3));
        ctx.strokeStyle = `rgba(${w.c},${Math.pow(1 - p, 1.6) * Math.min(1, p / 0.05) * (dark ? 0.5 : 0.35)})`;
        ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.arc(spineX, H / 2, r, 0, 6.2832); ctx.stroke();
      }

      // a hairline of light along the turning edge
      if (t < TURN + 0.2) {
        const a = Math.sin(Math.min(1, t / (TURN + 0.2)) * Math.PI);
        const g = ctx.createLinearGradient(ex - 60, 0, ex + 60, 0);
        g.addColorStop(0, `rgba(${C.line},0)`); g.addColorStop(0.5, `rgba(${C.line},${0.18 * a})`); g.addColorStop(1, `rgba(${C.line},0)`);
        ctx.fillStyle = g; ctx.fillRect(ex - 60, 0, 120, H);
        ctx.fillStyle = `rgba(${C.line},${0.55 * a})`; ctx.fillRect(ex - 0.5, 0, 1, H);
      }
      if (t < END) requestAnimationFrame(tick); else cv.remove();
    }
    requestAnimationFrame(tick);
  }

  /* ---------------------------------------------------------------- fallback: a gilded fade */
  if (!crossDocVT) {
    document.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('a[href]');
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || pageOf(url.href) === pageOf(location.href)) return;
      e.preventDefault();
      const veil = document.createElement('div');
      veil.className = 'gilt-veil';
      document.body.appendChild(veil);
      requestAnimationFrame(() => veil.classList.add('on'));
      setTimeout(() => { location.href = url.href; }, 520);
    });
    addEventListener('pageshow', () => document.querySelectorAll('.gilt-veil').forEach((v) => v.remove()));
  }
})();
