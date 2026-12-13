'use strict';
/*
 * HopeNoLie — the sanctum: a candle-lit room you read inside (WebGL, no libraries).
 *
 * Behind every page sits a real 3D scene: tall gothic windows onto a moonlit night (or a morning sky in the
 * light theme), a gilded armillary sphere turning slowly, floating candles that actually light what is near
 * them, leather-bound books drifting in the air, manuscript leaves falling and curling, and gold motes.
 * Scrolling carries the camera down through the room; the pointer lets you look around a little.
 *
 * Cost control: rendered below screen resolution, stops when the tab is hidden, draws one still frame under
 * reduced motion, and skips itself entirely on very weak machines or without WebGL. Nothing is stored.
 */
(() => {
  if ((navigator.hardwareConcurrency || 8) <= 2) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canvas = document.createElement('canvas');
  canvas.className = 'sanctum';
  canvas.setAttribute('aria-hidden', 'true');
  const gl = canvas.getContext('webgl', { antialias: true, alpha: false, depth: true, powerPreference: 'low-power' });
  if (!gl) return;
  document.body.prepend(canvas);
  const root = document.documentElement;
  root.classList.add('has-sanctum');
  const PAGE = /screen\.html$/.test(location.pathname) ? 1 : 0;   // 0 = reader, 1 = neurodiversity page
  const SIDE = PAGE ? -1 : 1;                                       // which side the first window/armillary sit on

  /* ------------------------------------------------------------------ tiny maths */
  const M = {
    id: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    mul(a, b) {
      const r = new Array(16);
      for (let c = 0; c < 4; c++) for (let w = 0; w < 4; w++) {
        r[c * 4 + w] = a[w] * b[c * 4] + a[4 + w] * b[c * 4 + 1] + a[8 + w] * b[c * 4 + 2] + a[12 + w] * b[c * 4 + 3];
      }
      return r;
    },
    persp(fov, asp, n, f) { const t = 1 / Math.tan(fov / 2), nf = 1 / (n - f); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) * nf, -1, 0, 0, 2 * f * n * nf, 0]; },
    look(e, c, u) {
      let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2]; let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
      let xx = u[1] * zz - u[2] * zy, xy = u[2] * zx - u[0] * zz, xz = u[0] * zy - u[1] * zx; l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
      const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
      return [xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0, -(xx * e[0] + xy * e[1] + xz * e[2]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1];
    },
    T: (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1],
    S: (x, y, z) => [x, 0, 0, 0, 0, y === undefined ? x : y, 0, 0, 0, 0, z === undefined ? x : z, 0, 0, 0, 0, 1],
    X: (a) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; },
    Y: (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; },
    Z: (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; },
    chain(...ms) { return ms.reduce((a, b) => M.mul(a, b)); },
  };
  function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const R = rng(PAGE ? 7741 : 2027);
  const lerp = (a, b, k) => a + (b - a) * k;
  const mix3 = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];

  /* ------------------------------------------------------------------ shaders */
  const NOISE = `
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
float fbm(vec2 p){ return noise(p) * 0.6 + noise(p * 2.13 + 7.1) * 0.28 + noise(p * 4.7 + 3.3) * 0.12; }`;

  const SKY_VS = `attribute vec2 aQ; void main(){ gl_Position = vec4(aQ, 0.0, 1.0); }`;
  const SKY_FS = `
precision highp float;
uniform vec2 uRes, uPtr; uniform float uTime, uDark, uScroll, uSide;
uniform vec3 uWallT, uWallB;
${NOISE}
// signed inside-ness of a gothic lancet window centred at c, half-width w, straight part height h (aspect space)
float lancet(vec2 p, vec2 c, float w, float h){
  vec2 q = p - c;
  float rect = max(abs(q.x) - w, abs(q.y + h * 0.5) - h * 0.5);              // body from c.y-h .. c.y
  float arch = max(length(q - vec2(-w, 0.0)) - 2.0 * w, length(q - vec2(w, 0.0)) - 2.0 * w);
  arch = max(arch, -q.y);                                                     // pointed arch above c.y
  return min(rect, arch);
}
void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  float asp = uRes.x / uRes.y;
  vec2 p = vec2(uv.x * asp, uv.y) + uPtr * vec2(-0.012, 0.008);

  // the wall: warm stone / parchment, candle-warmed low down
  vec3 wall = mix(uWallB, uWallT, smoothstep(-0.2, 1.1, uv.y));
  float stone = fbm(p * vec2(5.0, 9.0) + vec2(0.0, uScroll * 0.9));
  float blocks = smoothstep(0.0, 0.012, abs(fract((p.y - uScroll * 0.45) * 5.0) - 0.5) - 0.48);
  wall *= 0.94 + 0.08 * stone - 0.035 * (1.0 - blocks) * uDark;

  // a run of tall windows, alternating sides, sliding past slower than the page (they're far away)
  float S = uScroll * 0.45;
  float k = max(0.0, floor((0.66 + S - p.y) / 1.7 + 0.5));
  float side = mod(k, 2.0) < 0.5 ? uSide : -uSide;
  vec2 c = vec2(asp * 0.5 + side * min(asp * 0.33, 0.62), 0.74 + S - k * 1.7);
  float w = 0.13, h = 0.62;
  float dWin = lancet(p, c, w, h);
  float frame = lancet(p, c, w + 0.028, h + 0.028);

  // what is outside: night sky with stars and (in the first window) the moon; or a morning sky
  vec2 lp = p - c;
  vec3 nightSky = mix(vec3(0.03, 0.035, 0.085), vec3(0.09, 0.08, 0.17), smoothstep(-0.7, 0.4, lp.y));
  vec3 daySky = mix(vec3(0.99, 0.93, 0.80), vec3(0.80, 0.88, 0.95), smoothstep(-0.7, 0.4, lp.y));
  vec3 sky = mix(daySky, nightSky, uDark);
  vec2 sg = (p + vec2(0.0, -S * 0.3)) * 150.0;
  vec2 cell = floor(sg); float hs = hash(cell);
  float star = step(0.975, hs) * smoothstep(0.32, 0.0, length(fract(sg) - 0.5 - (hash(cell + 3.1) - 0.5) * 0.4));
  star *= 0.8 + 0.2 * sin(uTime * (0.1 + hs * 0.3) + hs * 60.0);
  sky += vec3(0.95, 0.92, 1.0) * star * uDark;
  vec2 mc = vec2(c.x + side * 0.035, c.y - 0.06);
  float md = length(p - mc);
  float isMoon = k < 0.5 ? 1.0 : 0.0;
  float disc = smoothstep(0.052, 0.048, md);
  float maria = 0.82 + 0.18 * fbm((p - mc) * 38.0);
  vec3 moon = vec3(0.98, 0.95, 0.86) * maria * disc + vec3(0.55, 0.6, 0.85) * (exp(-md * 9.0) * 0.35 + exp(-md * 30.0) * 0.25);
  sky += moon * isMoon * uDark;
  sky += vec3(1.0, 0.85, 0.55) * exp(-length(p - mc) * 3.0) * 0.35 * (1.0 - uDark);     // sun haze by day
  sky += mix(vec3(0.35, 0.22, 0.5), vec3(0.2, 0.35, 0.45), sin(lp.x * 9.0 + uTime * 0.07) * 0.5 + 0.5)
         * smoothstep(-0.2, 0.3, lp.y) * 0.12 * uDark * fbm(vec2(lp.x * 6.0 + uTime * 0.02, lp.y * 2.0));  // faint aurora

  // tracery: mullion, transom and a small rose in the arch
  float mullion = smoothstep(0.006, 0.003, abs(lp.x));
  float transom = smoothstep(0.006, 0.003, abs(lp.y + h * 0.45));
  float rose = smoothstep(0.006, 0.003, abs(length(lp - vec2(0.0, 0.09)) - 0.055));
  float bars = max(max(mullion, transom), rose) * step(dWin, 0.0);
  vec3 stoneFrame = wall * mix(1.18, 0.82, uDark);
  float inside = smoothstep(0.003, -0.003, dWin);
  vec3 col = mix(wall, stoneFrame, smoothstep(0.003, -0.003, frame));
  col = mix(col, sky, inside);
  col = mix(col, stoneFrame * 0.9, bars);

  // light falling from the window into the room: a soft spill and slow shafts
  float spill = exp(-max(dWin, 0.0) * 7.0) * (1.0 - inside);
  vec3 spillCol = mix(vec3(1.0, 0.86, 0.6), vec3(0.45, 0.52, 0.85), uDark);
  col += spillCol * spill * mix(0.10, 0.07, uDark);
  vec2 rd = p - c; float ang = atan(rd.y, rd.x * side);
  float shafts = pow(noise(vec2(ang * 7.0, uTime * 0.04)), 3.0) * smoothstep(0.1, -0.5, rd.y) * exp(-length(rd) * 1.3);
  col += spillCol * shafts * (1.0 - inside) * mix(0.16, 0.10, uDark);

  // the edge of the room darkens a little
  float vig = smoothstep(1.25, 0.35, length((uv - 0.5) * vec2(1.1, 1.0)));
  col *= mix(0.86, 1.0, vig);
  gl_FragColor = vec4(col, 1.0);
}`;

  const OBJ_VS = `
attribute vec3 aP; attribute vec3 aN; attribute vec2 aU;
uniform mat4 uVP, uM; uniform float uBend, uTime, uPhase;
varying vec3 vW, vN; varying vec2 vU; varying float vY;
void main(){
  vec3 p = aP; vec3 n = aN;
  if (uBend > 0.0) {                       // a leaf of parchment curling as it falls
    float c = p.x + 0.5;
    float k = uBend * sin(uTime * 0.9 + uPhase);
    p.z += k * c * c * 0.55 + 0.04 * sin(p.y * 3.0 + uTime * 1.3 + uPhase) * c;
    n = normalize(vec3(-k * 1.1 * c, 0.0, 1.0));
  }
  vec4 w = uM * vec4(p, 1.0);
  vW = w.xyz; vN = (uM * vec4(n, 0.0)).xyz; vU = aU; vY = aP.y;
  gl_Position = uVP * w;
}`;
  const OBJ_FS = `
precision highp float;
varying vec3 vW, vN; varying vec2 vU; varying float vY;
uniform vec3 uEye, uColor, uFog, uKeyDir, uKeyCol, uAmbT, uAmbB;
uniform vec3 uC[10]; uniform float uCI[10];
uniform float uMat, uGlow, uFogD, uDark;
${NOISE}
void main(){
  vec3 n = normalize(vN); vec3 v = normalize(uEye - vW);
  if (dot(n, v) < 0.0) n = -n;
  vec3 base = vec3(0.8); float rough = 0.6, metal = 0.0, trans = 0.0; vec3 emit = vec3(0.0);
  if (uMat < 0.5) {                                  // hammered gold
    base = vec3(1.0, 0.76, 0.34); metal = 1.0; rough = 0.22;
    n = normalize(n + 0.09 * vec3(noise(vU * vec2(90.0, 9.0)) - 0.5, noise(vU * vec2(80.0, 11.0) + 3.0) - 0.5, noise(vU * 60.0 + 9.0) - 0.5));
  } else if (uMat < 1.5) {                           // beeswax, glowing near the wick
    base = vec3(0.96, 0.9, 0.77); rough = 0.65; trans = 0.6;
    emit = vec3(1.0, 0.55, 0.22) * smoothstep(0.5, 1.0, vY) * 0.6 * uGlow;
    base *= 0.92 + 0.08 * noise(vec2(vU.x * 20.0, vY * 6.0));
  } else if (uMat < 2.5) {                           // a manuscript leaf: ruled lines of script, a red initial
    base = vec3(0.94, 0.87, 0.71) * (0.93 + 0.07 * fbm(vU * 9.0));
    float row = fract(vU.y * 15.0);
    float line = smoothstep(0.32, 0.4, row) * smoothstep(0.66, 0.58, row);
    float words = step(0.4, noise(vec2(vU.x * 26.0, floor(vU.y * 15.0) * 7.3)));
    float area = step(0.13, vU.x) * step(vU.x, 0.87) * step(0.09, vU.y) * step(vU.y, 0.86);
    base = mix(base, vec3(0.24, 0.14, 0.07), line * words * area * 0.75);
    float ini = step(0.13, vU.x) * step(vU.x, 0.3) * step(0.7, vU.y) * step(vU.y, 0.86);
    base = mix(base, vec3(0.6, 0.12, 0.07), ini);
    rough = 0.85; trans = 0.7;
  } else if (uMat < 3.5) {                           // leather cover with a tooled gold border
    base = uColor * (0.85 + 0.2 * fbm(vU * 14.0)); rough = 0.5;
    float e = min(min(vU.x, 1.0 - vU.x), min(vU.y, 1.0 - vU.y));
    float tool = smoothstep(0.075, 0.065, e) * smoothstep(0.04, 0.05, e);
    base = mix(base, vec3(0.95, 0.72, 0.32), tool); metal = tool;
  } else if (uMat < 4.5) {                           // the page block of a closed book
    base = vec3(0.93, 0.86, 0.7) * (0.86 + 0.14 * step(0.5, fract(vU.y * 70.0))); rough = 0.9;
  } else {                                           // the glowing orb at the heart of the armillary
    base = vec3(1.0, 0.86, 0.55); metal = 1.0; rough = 0.15;
    emit = vec3(1.0, 0.78, 0.42) * (0.9 + 0.3 * fbm(vU * 8.0)) * uGlow;
  }

  float shin = mix(140.0, 10.0, rough);
  vec3 diff = vec3(0.0), spec = vec3(0.0);
  vec3 l = normalize(uKeyDir); float nd = dot(n, l);
  diff += uKeyCol * (max(nd, 0.0) + trans * max(-nd, 0.0) * 0.5);
  spec += uKeyCol * pow(max(dot(n, normalize(l + v)), 0.0), shin);
  for (int i = 0; i < 10; i++) {
    vec3 d = uC[i] - vW; float L = length(d); vec3 cl = d / L;
    float att = uCI[i] / (1.0 + 0.55 * L * L);
    float cd = dot(n, cl);
    diff += vec3(1.0, 0.6, 0.28) * att * (max(cd, 0.0) + trans * max(-cd, 0.0) * 0.7);
    spec += vec3(1.0, 0.72, 0.42) * att * pow(max(dot(n, normalize(cl + v)), 0.0), shin);
  }
  vec3 amb = mix(uAmbB, uAmbT, n.y * 0.5 + 0.5);
  vec3 col;
  vec3 r = reflect(-v, n);
  vec3 env = mix(uAmbB * 1.4, uAmbT * 2.2, r.y * 0.5 + 0.5) + vec3(1.0, 0.82, 0.55) * pow(max(r.y, 0.0), 6.0) * 0.5;
  float fr = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  vec3 dielectric = base * (amb + diff) + spec * (1.0 - rough) * 0.45;
  vec3 metallic = base * (amb * 0.5 + diff * 0.35) + base * spec * 1.7 + base * env * (0.5 + fr);
  col = mix(dielectric, metallic, metal) + emit;
  col = col / (1.0 + col * 0.18);
  float f = 1.0 - exp(-length(uEye - vW) * uFogD);
  gl_FragColor = vec4(mix(col, uFog, clamp(f, 0.0, 1.0)), 1.0);
}`;

  const FLAME_VS = `
attribute vec2 aQ; uniform mat4 uVP; uniform vec3 uPos, uRight, uUp; uniform float uSize; varying vec2 vQ;
void main(){ vQ = aQ; gl_Position = uVP * vec4(uPos + (uRight * aQ.x * 0.55 + uUp * aQ.y) * uSize, 1.0); }`;
  const FLAME_FS = `
precision highp float;
varying vec2 vQ; uniform float uTime, uPh, uI, uKind, uHalo;
void main(){
  vec2 q = vQ;
  if (uKind < 0.5) {
    q.x += sin(uTime * 7.0 + uPh) * 0.07 * (q.y + 1.0) + sin(uTime * 13.0 + uPh * 2.0) * 0.03 * (q.y + 1.0);
    float r = length(vec2(q.x * (2.0 + q.y * 1.6), q.y * 0.85 + 0.28));
    float core = smoothstep(0.42, 0.0, r), body = smoothstep(0.95, 0.1, r);
    vec3 c = mix(vec3(1.0, 0.42, 0.08), vec3(1.0, 0.97, 0.85), core);
    c += vec3(0.1, 0.2, 0.6) * smoothstep(0.3, 0.0, length(q - vec2(0.0, -0.62))) * 0.6;
    gl_FragColor = vec4(c * body * uI, 1.0);
  } else {
    float r = length(q);
    float g = exp(-r * r * 3.5) * 0.30 + exp(-r * r * 26.0) * 0.32;
    gl_FragColor = vec4(vec3(1.0, 0.58, 0.24) * g * uI * uHalo, 1.0);
  }
}`;

  const MOTE_VS = `
attribute vec4 aP; uniform mat4 uVP; uniform float uTime, uCamY, uScale; varying float vT;
void main(){
  vec3 p = aP.xyz; float s = aP.w;
  p.y = uCamY + mod(p.y - uCamY + uTime * 0.025 * (0.4 + s), 22.0) - 11.0;
  p.x += sin(uTime * 0.27 + s * 40.0) * 0.35; p.z += cos(uTime * 0.21 + s * 23.0) * 0.25;
  vec4 c = uVP * vec4(p, 1.0);
  gl_Position = c; gl_PointSize = uScale * (0.5 + s * 1.3) / c.w;
  vT = (0.75 + 0.25 * sin(uTime * (0.12 + s * 0.25) + s * 90.0)) * smoothstep(30.0, 6.0, c.w);   // breathing, never twinkling
}`;
  const MOTE_FS = `
precision mediump float; varying float vT; uniform float uK;
void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = pow(max(1.0 - d, 0.0), 2.2);
  gl_FragColor = vec4(vec3(0.92, 0.88, 0.82) * a * vT * uK * 0.7, 1.0); }`;

  function program(vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); const name = info.name.replace(/\[0\]$/, ''); u[name] = gl.getUniformLocation(p, info.name); }
    const a = {}; const na = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES);
    for (let i = 0; i < na; i++) { const info = gl.getActiveAttrib(p, i); a[info.name] = gl.getAttribLocation(p, info.name); }
    return { p, u, a };
  }
  let SKY, OBJ, FLAME, MOTE;
  try { SKY = program(SKY_VS, SKY_FS); OBJ = program(OBJ_VS, OBJ_FS); FLAME = program(FLAME_VS, FLAME_FS); MOTE = program(MOTE_VS, MOTE_FS); }
  catch (e) { console.warn('sanctum: shader failed, 3D room skipped', e); canvas.remove(); root.classList.remove('has-sanctum'); return; }

  /* ------------------------------------------------------------------ meshes */
  function mesh(verts, idx) {
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    return { vb, ib, n: idx.length };
  }
  function grid(nu, nv, f) {   // f(u, v) -> [x,y,z, nx,ny,nz]
    const V = [], I = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const u = i / nu, v = j / nv; V.push(...f(u, v), u, v); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; I.push(a, b, d, a, d, c); }
    return mesh(V, I);
  }
  const TAU = Math.PI * 2;
  const torus = (Rr, r) => grid(120, 14, (u, v) => { const a = u * TAU, b = v * TAU, cb = Math.cos(b); return [(Rr + r * cb) * Math.cos(a), (Rr + r * cb) * Math.sin(a), r * Math.sin(b), cb * Math.cos(a), cb * Math.sin(a), Math.sin(b)]; });
  const sphere = grid(40, 24, (u, v) => { const a = u * TAU, b = v * Math.PI, x = Math.sin(b) * Math.cos(a), y = Math.cos(b), z = Math.sin(b) * Math.sin(a); return [x, y, z, x, y, z]; });
  const tube = grid(36, 1, (u, v) => { const a = u * TAU; return [Math.cos(a), v, Math.sin(a), Math.cos(a), 0, Math.sin(a)]; });
  const cap = grid(36, 1, (u, v) => { const a = u * TAU, r = 1 - v; return [Math.cos(a) * r, 1, Math.sin(a) * r, 0, 1, 0]; });
  const leaf = grid(10, 14, (u, v) => [u - 0.5, (v - 0.5) * 1.4, 0, 0, 0, 1]);
  const cube = (() => {
    const V = [], I = []; const F = [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]];
    F.forEach((n, f) => {
      const [a, b] = n[2] ? [[1, 0, 0], [0, 1, 0]] : n[0] ? [[0, 0, 1], [0, 1, 0]] : [[1, 0, 0], [0, 0, 1]];
      const o = V.length / 8;
      for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) V.push(n[0] * 0.5 + (a[0] * s + b[0] * t) * 0.5, n[1] * 0.5 + (a[1] * s + b[1] * t) * 0.5, n[2] * 0.5 + (a[2] * s + b[2] * t) * 0.5, ...n, (s + 1) / 2, (t + 1) / 2);
      I.push(o, o + 1, o + 2, o, o + 2, o + 3);
    });
    return mesh(V, I);
  })();
  const ringThin = torus(1, 0.022), ringBand = torus(1, 0.05), ringFine = torus(1, 0.012);
  const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const tri = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, tri); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

  /* ------------------------------------------------------------------ the room's contents */
  const SPAN = 46;   // world units the camera descends from top of page to bottom
  const side = (i) => (i % 2 ? -1 : 1) * SIDE;
  const candles = Array.from({ length: 10 }, (_, i) => ({
    x: side(i + 1) * (3.9 + R() * 2.9), y: 1.6 - i * (SPAN / 9.5) - R() * 1.5, z: -0.6 - R() * 5.5,
    h: 0.55 + R() * 0.75, r: 0.09 + R() * 0.06, ph: R() * TAU, flick: 1,
  }));
  const BOOK_COL = [[0.42, 0.09, 0.07], [0.12, 0.16, 0.32], [0.16, 0.25, 0.16], [0.35, 0.2, 0.1], [0.3, 0.08, 0.2]];
  const books = Array.from({ length: 9 }, (_, i) => ({
    x: side(i) * (4.4 + R() * 3.2), y: -1.5 - i * (SPAN / 8.5) - R() * 2, z: -2 - R() * 6,
    w: 0.9 + R() * 0.5, hgt: 1.2 + R() * 0.5, d: 0.22 + R() * 0.2, col: BOOK_COL[i % BOOK_COL.length],
    rx: R() * TAU, ry: R() * TAU, rz: R() * TAU, sp: (R() - 0.5) * 0.25, ph: R() * TAU,
  }));
  const leaves = Array.from({ length: 30 }, () => {
    // keep leaves out of the reading column: |x| must clear ~22% of the visible half-width at their depth
    const z = -1 - R() * 11, dist = 10 - z;
    const x = (R() < 0.5 ? -1 : 1) * dist * (0.25 + R() * 0.3);
    return { x, y: R() * 40, z, s: 0.45 + R() * 0.35, sp: 0.14 + R() * 0.16, ph: R() * TAU, spin: (R() - 0.5) * 0.6 };
  });
  const motes = (() => {
    const a = new Float32Array(520 * 4);
    for (let i = 0; i < 520; i++) a.set([(R() * 2 - 1) * 10, R() * 22, -13 + R() * 16, R()], i * 4);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, a, gl.STATIC_DRAW); return b;
  })();
  const ARM = { x: SIDE * 4.5, y: 0.35, z: -1.8, s: 1.55 };

  /* ------------------------------------------------------------------ state */
  let W = 0, H = 0, scale = 1;
  function resize() {
    scale = Math.min(window.devicePixelRatio || 1, 1.5) * 0.8;
    W = Math.max(1, Math.round(innerWidth * scale)); H = Math.max(1, Math.round(innerHeight * scale));
    canvas.width = W; canvas.height = H;
  }
  resize();
  addEventListener('resize', () => { resize(); if (!running) frame(performance.now()); });
  const ptr = { x: 0, y: 0, tx: 0, ty: 0 };
  addEventListener('pointermove', (e) => { ptr.tx = (e.clientX / innerWidth) * 2 - 1; ptr.ty = (e.clientY / innerHeight) * 2 - 1; }, { passive: true });
  let dark = root.getAttribute('data-theme') === 'dark' ? 1 : 0;
  let scrollSm = scrollY;

  const THEME = {
    light: { wallT: [0.965, 0.93, 0.86], wallB: [0.93, 0.875, 0.78], keyDir: [-0.5, 0.8, 0.6], keyCol: [0.75, 0.68, 0.55], ambT: [0.62, 0.6, 0.58], ambB: [0.5, 0.42, 0.32], fogD: 0.045, candle: 0.9, halo: 0.45, mote: 0.55 },
    dark: { wallT: [0.095, 0.075, 0.06], wallB: [0.06, 0.045, 0.035], keyDir: [-0.4, 0.55, 0.7], keyCol: [0.55, 0.58, 0.8], ambT: [0.13, 0.12, 0.18], ambB: [0.09, 0.055, 0.035], fogD: 0.04, candle: 2.2, halo: 1.0, mote: 1.0 },
  };

  /* ------------------------------------------------------------------ drawing */
  function bindMesh(m) {
    gl.bindBuffer(gl.ARRAY_BUFFER, m.vb); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.ib);
    gl.enableVertexAttribArray(OBJ.a.aP); gl.vertexAttribPointer(OBJ.a.aP, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(OBJ.a.aN); gl.vertexAttribPointer(OBJ.a.aN, 3, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(OBJ.a.aU); gl.vertexAttribPointer(OBJ.a.aU, 2, gl.FLOAT, false, 32, 24);
  }
  function draw(m, model, mat, extra) {
    const u = OBJ.u;
    bindMesh(m);
    gl.uniformMatrix4fv(u.uM, false, model);
    gl.uniform1f(u.uMat, mat);
    gl.uniform1f(u.uBend, (extra && extra.bend) || 0);
    gl.uniform1f(u.uPhase, (extra && extra.ph) || 0);
    gl.uniform1f(u.uGlow, extra && extra.glow !== undefined ? extra.glow : 1);
    if (extra && extra.col) gl.uniform3fv(u.uColor, extra.col);
    gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0);
  }

  let running = false, last = 0, t0 = performance.now();
  function frame(now) {
    const t = (now - t0) / 1000;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
    const target = root.getAttribute('data-theme') === 'dark' ? 1 : 0;
    dark += (target - dark) * Math.min(1, dt * 3.5);
    if (!running) { dark = target; scrollSm = scrollY; }
    ptr.x += (ptr.tx - ptr.x) * Math.min(1, dt * 2); ptr.y += (ptr.ty - ptr.y) * Math.min(1, dt * 2);
    scrollSm += (scrollY - scrollSm) * Math.min(1, dt * 7);
    const maxS = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    const prog = scrollSm / maxS;
    const camY = -prog * SPAN;
    const L = THEME.light, D = THEME.dark;
    const th = {};
    for (const k of Object.keys(L)) th[k] = Array.isArray(L[k]) ? mix3(L[k], D[k], dark) : lerp(L[k], D[k], dark);

    gl.viewport(0, 0, W, H);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(true);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // sky + wall + windows
    gl.useProgram(SKY.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, tri); gl.enableVertexAttribArray(SKY.a.aQ); gl.vertexAttribPointer(SKY.a.aQ, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(SKY.u.uRes, W, H); gl.uniform2f(SKY.u.uPtr, ptr.x, ptr.y);
    gl.uniform1f(SKY.u.uTime, t); gl.uniform1f(SKY.u.uDark, dark); gl.uniform1f(SKY.u.uScroll, scrollSm / innerHeight); gl.uniform1f(SKY.u.uSide, SIDE);
    gl.uniform3fv(SKY.u.uWallT, th.wallT); gl.uniform3fv(SKY.u.uWallB, th.wallB);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // camera
    const asp = W / H;
    const eye = [ptr.x * 0.55 + Math.sin(t * 0.07) * 0.18, camY - ptr.y * 0.32 + Math.sin(t * 0.11) * 0.1, 10];
    const look = [ptr.x * 0.2, camY - ptr.y * 0.1, 0];
    const V = M.look(eye, look, [0, 1, 0]);
    const P = M.persp(40 * Math.PI / 180, asp, 0.1, 80);
    const VP = M.mul(P, V);
    const right = [V[0], V[4], V[8]], up = [V[1], V[5], V[9]];

    // candles: flicker, and pick the ten as lights
    const cpos = [], ci = [];
    candles.forEach((c) => {
      c.flick = 0.82 + 0.1 * Math.sin(t * 9 + c.ph) + 0.08 * Math.sin(t * 23.7 + c.ph * 3);
      c.cy = c.y + Math.sin(t * 0.45 + c.ph) * 0.16;
      cpos.push(c.x, c.cy + c.h + 0.16, c.z); ci.push(th.candle * c.flick);
    });

    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.useProgram(OBJ.p);
    const u = OBJ.u;
    gl.uniformMatrix4fv(u.uVP, false, VP); gl.uniform3fv(u.uEye, eye); gl.uniform1f(u.uTime, t);
    gl.uniform3fv(u.uFog, mix3(th.wallB, th.wallT, 0.5)); gl.uniform1f(u.uFogD, th.fogD); gl.uniform1f(u.uDark, dark);
    gl.uniform3fv(u.uKeyDir, th.keyDir); gl.uniform3fv(u.uKeyCol, th.keyCol); gl.uniform3fv(u.uAmbT, th.ambT); gl.uniform3fv(u.uAmbB, th.ambB);
    gl.uniform3fv(u.uC, cpos); gl.uniform1fv(u.uCI, ci);
    gl.uniform3fv(u.uColor, [0.4, 0.1, 0.08]);

    // the armillary sphere
    const A = M.chain(M.T(ARM.x, ARM.y + Math.sin(t * 0.3) * 0.08, ARM.z), M.Y(t * 0.12), M.X(0.42), M.S(ARM.s));
    const rings = [
      [ringBand, M.chain(M.X(Math.PI / 2), M.S(1.18)), 0],                        // horizon
      [ringThin, M.chain(M.Y(t * 0.05), M.S(1.1)), 0],                            // meridian
      [ringThin, M.chain(M.Y(Math.PI / 2 + t * 0.05), M.S(1.04)), 0],              // colure
      [ringBand, M.chain(M.Z(0.41), M.X(Math.PI / 2 + 0.12), M.Z(t * 0.25), M.S(0.86)), 0], // ecliptic
      [ringThin, M.chain(M.X(Math.PI / 2), M.T(0, 0, 0.55), M.S(0.62)), 0],        // tropics
      [ringThin, M.chain(M.X(Math.PI / 2), M.T(0, 0, -0.55), M.S(0.62)), 0],
      [ringFine, M.chain(M.Y(t * 0.4), M.X(1.1), M.S(0.5)), 0],
      [ringFine, M.chain(M.Z(t * -0.3), M.Y(0.7), M.S(0.38)), 0],
    ];
    for (const [m, local, mat] of rings) draw(m, M.mul(A, local), mat);
    draw(tube, M.chain(A, M.T(0, -1.45, 0), M.S(0.018, 2.9, 0.018)), 0);   // axis
    draw(sphere, M.chain(A, M.S(0.17)), 5, { glow: 0.8 + 0.2 * Math.sin(t * 1.3) });
    draw(sphere, M.chain(A, M.T(0, 1.45, 0), M.S(0.05)), 0);
    draw(sphere, M.chain(A, M.T(0, -1.45, 0), M.S(0.05)), 0);
    // a moon and planet riding the rings
    draw(sphere, M.chain(A, M.Z(0.41), M.X(Math.PI / 2 + 0.12), M.Z(t * 0.25), M.T(0.86, 0, 0), M.S(0.07)), 0);
    draw(sphere, M.chain(A, M.Y(t * 0.4), M.X(1.1), M.T(0.5, 0, 0), M.S(0.045)), 5, { glow: 0.6 });

    // floating candles
    for (const c of candles) {
      const base = M.chain(M.T(c.x, c.cy, c.z), M.Z(Math.sin(t * 0.5 + c.ph) * 0.04), M.S(c.r, c.h, c.r));
      draw(tube, base, 1, { glow: c.flick });
      draw(cap, base, 1, { glow: c.flick });
      draw(tube, M.chain(M.T(c.x, c.cy + c.h, c.z), M.S(0.008, 0.07, 0.008)), 3, { col: [0.05, 0.04, 0.03] });   // wick
    }
    // drifting books
    for (const b of books) {
      const by = b.y + Math.sin(t * 0.33 + b.ph) * 0.25;
      const B = M.chain(M.T(b.x, by, b.z), M.Y(b.ry + t * b.sp), M.X(b.rx + Math.sin(t * 0.2 + b.ph) * 0.2), M.Z(b.rz));
      draw(cube, M.chain(B, M.S(b.w, b.hgt, b.d)), 3, { col: b.col });
      draw(cube, M.chain(B, M.T(0.03, 0, 0), M.S(b.w * 0.97, b.hgt * 0.95, b.d * 0.8)), 4);
    }
    // falling manuscript leaves
    for (const l of leaves) {
      const ly = camY + (((l.y - t * l.sp - camY + 9) % 18) + 18) % 18 - 9;
      const lx = l.x + Math.sin(t * 0.4 + l.ph) * 0.6;
      const Lm = M.chain(M.T(lx, ly, l.z), M.Y(l.ph + t * l.spin), M.X(Math.sin(t * 0.5 + l.ph) * 0.7), M.Z(Math.sin(t * 0.37 + l.ph) * 0.5), M.S(l.s));
      draw(leaf, Lm, 2, { bend: 0.7, ph: l.ph });
    }

    // flames and their halos (additive light)
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
    gl.useProgram(FLAME.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(FLAME.a.aQ); gl.vertexAttribPointer(FLAME.a.aQ, 2, gl.FLOAT, false, 0, 0);
    gl.uniformMatrix4fv(FLAME.u.uVP, false, VP); gl.uniform3fv(FLAME.u.uRight, right); gl.uniform3fv(FLAME.u.uUp, up);
    gl.uniform1f(FLAME.u.uTime, t); gl.uniform1f(FLAME.u.uHalo, th.halo);
    for (const c of candles) {
      const fp = [c.x, c.cy + c.h + 0.17, c.z];
      gl.uniform3fv(FLAME.u.uPos, fp); gl.uniform1f(FLAME.u.uPh, c.ph); gl.uniform1f(FLAME.u.uI, c.flick);
      gl.uniform1f(FLAME.u.uKind, 1); gl.uniform1f(FLAME.u.uSize, 1.5); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.uniform1f(FLAME.u.uKind, 0); gl.uniform1f(FLAME.u.uSize, 0.15); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    // the armillary's heart glows too
    gl.uniform3fv(FLAME.u.uPos, [ARM.x, ARM.y, ARM.z]); gl.uniform1f(FLAME.u.uKind, 1); gl.uniform1f(FLAME.u.uSize, 1.1); gl.uniform1f(FLAME.u.uI, 0.7);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // motes
    gl.useProgram(MOTE.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, motes); gl.enableVertexAttribArray(MOTE.a.aP); gl.vertexAttribPointer(MOTE.a.aP, 4, gl.FLOAT, false, 0, 0);
    gl.uniformMatrix4fv(MOTE.u.uVP, false, VP); gl.uniform1f(MOTE.u.uTime, t); gl.uniform1f(MOTE.u.uCamY, camY);
    gl.uniform1f(MOTE.u.uScale, 34 * scale * (H / 720)); gl.uniform1f(MOTE.u.uK, th.mote);
    gl.drawArrays(gl.POINTS, 0, 520);
    gl.depthMask(true); gl.disable(gl.BLEND);

    if (running) requestAnimationFrame(frame);
  }

  function start() { if (running || reduce || document.hidden) return; running = true; last = performance.now(); requestAnimationFrame(frame); }
  function stop() { running = false; }
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); stop(); canvas.remove(); root.classList.remove('has-sanctum'); });
  if (reduce) {   // one still frame, redrawn when the theme or size changes
    frame(performance.now());
    new MutationObserver(() => setTimeout(() => frame(performance.now()), 50)).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    addEventListener('scroll', () => { scrollSm = scrollY; frame(performance.now()); }, { passive: true });
  } else {
    frame(performance.now());   // paint the room before the page is first shown
    start();
  }
})();
