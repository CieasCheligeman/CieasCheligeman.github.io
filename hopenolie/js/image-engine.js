'use strict';
/*
 * HopeNoLie — image reader.
 *
 * Honest framing: no method — commercial or otherwise — can reliably tell an
 * AI image from a real one by pixels alone. So HopeNoLie reads in two tiers:
 *
 *  1. PROVENANCE (strong when present): Content Credentials (C2PA), IPTC
 *     "digital source type" labels, generator parameters embedded by Stable
 *     Diffusion / ComfyUI / etc., and camera EXIF. These are *declarations*,
 *     not detection: they can be stripped or forged, and we say so.
 *  2. PIXEL FORENSICS (weak, experimental): periodic peaks in the noise
 *     spectrum (a trace of some generators' upsampling), how "clean" flat
 *     regions are, and generator-typical dimensions. These alone can never
 *     produce more than "some patterns".
 */
window.Candor = window.Candor || {};

Candor.Image = (() => {
  const { clamp, median, latin1, utf8 } = Candor.Util;
  const MAX_IMG = 40 * 1024 * 1024;
  const MAX_PIXELS = 60e6;

  const ascii = (b, s, n) => latin1(b.subarray(s, Math.min(b.length, s + n)));
  const u32be = (b, p) => ((b[p] << 24) >>> 0) + (b[p + 1] << 16) + (b[p + 2] << 8) + b[p + 3];

  /* ---------- EXIF ---------- */
  function parseExif(u8, off, len) {
    const out = {};
    if (off < 0 || len < 8 || off + len > u8.length) return out;
    const dv = new DataView(u8.buffer, u8.byteOffset + off, len);
    const le = dv.getUint16(0) === 0x4949;
    const g16 = (o) => dv.getUint16(o, le), g32 = (o) => dv.getUint32(o, le);
    if (g16(2) !== 42) return out;
    const TAGS = { 0x010F: 'Make', 0x0110: 'Model', 0x0131: 'Software', 0x0132: 'DateTime', 0x013B: 'Artist', 0x8298: 'Copyright',
      0x010E: 'ImageDescription', 0x829A: 'ExposureTime', 0x829D: 'FNumber', 0x8827: 'ISO', 0x9003: 'DateTimeOriginal',
      0x920A: 'FocalLength', 0xA434: 'LensModel', 0xA433: 'LensMake' };
    const SZ = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
    const seen = new Set();
    const readIFD = (o, depth) => {
      if (o < 8 || o + 2 > len || depth > 3 || seen.has(o)) return;
      seen.add(o);
      const n = Math.min(g16(o), 400);
      for (let i = 0; i < n; i++) {
        const e = o + 2 + i * 12;
        if (e + 12 > len) break;
        const tag = g16(e), type = g16(e + 2), cnt = g32(e + 4);
        const sz = (SZ[type] || 1) * cnt;
        const vo = sz <= 4 ? e + 8 : g32(e + 8);
        if (tag === 0x8769) { readIFD(g32(e + 8), depth + 1); continue; }
        if (tag === 0x8825) { out.GPS = 'present'; continue; }
        const name = TAGS[tag];
        if (!name || vo + Math.min(sz, 512) > len) continue;
        if (type === 2) { let s = ''; for (let k = 0; k < cnt - 1 && k < 256; k++) { const c = dv.getUint8(vo + k); if (!c) break; s += String.fromCharCode(c); } if (s.trim()) out[name] = s.trim(); }
        else if (type === 3) out[name] = g16(vo);
        else if (type === 4) out[name] = g32(vo);
        else if (type === 5 || type === 10) { const a = g32(vo), d = g32(vo + 4); out[name] = d ? a / d : 0; }
      }
    };
    readIFD(g32(4), 0);
    return out;
  }

  /* ---------- container parsers ---------- */
  async function inflateText(data, fmt) {
    try { const out = await Candor.Files.inflate(data, fmt, 5 * 1024 * 1024); try { return utf8(out); } finally { out.fill(0); } }
    catch (_) { return ''; }
  }

  async function parsePNG(b, meta) {
    let p = 8;
    while (p + 12 <= b.length) {
      const len = u32be(b, p), type = ascii(b, p + 4, 4), s = p + 8, e = s + len;
      if (e + 4 > b.length) break;
      if (type === 'tEXt') {
        const z = b.indexOf(0, s);
        if (z > s && z < e) meta.texts.push({ source: 'PNG text', key: latin1(b.subarray(s, z)), value: latin1(b.subarray(z + 1, e)) });
      } else if (type === 'zTXt') {
        const z = b.indexOf(0, s);
        if (z > s && z + 2 <= e) meta.texts.push({ source: 'PNG text (compressed)', key: latin1(b.subarray(s, z)), value: await inflateText(b.subarray(z + 2, e), 'deflate') });
      } else if (type === 'iTXt') {
        const z = b.indexOf(0, s);
        if (z > s && z + 3 < e) {
          const compressed = b[z + 1] === 1;
          let q = b.indexOf(0, z + 3); if (q < 0 || q >= e) { p = e + 4; continue; }
          q = b.indexOf(0, q + 1); if (q < 0 || q >= e) { p = e + 4; continue; }
          const data = b.subarray(q + 1, e);
          meta.texts.push({ source: 'PNG text', key: latin1(b.subarray(s, z)), value: compressed ? await inflateText(data, 'deflate') : utf8(data) });
        }
      } else if (type === 'eXIf') {
        Object.assign(meta.exif, parseExif(b, s, len));
      } else if (type === 'caBX') {
        meta.c2pa = true; meta.texts.push({ source: 'Content Credentials (C2PA)', key: 'manifest', value: latin1(b.subarray(s, e)) });
      } else if (type === 'IEND') break;
      p = e + 4;
    }
  }

  function parseJPEG(b, meta) {
    let p = 2;
    while (p + 4 <= b.length) {
      if (b[p] !== 0xFF) { p++; continue; }
      const m = b[p + 1];
      if (m === 0xD8 || m === 0x01 || m === 0xFF || (m >= 0xD0 && m <= 0xD7)) { p += (m === 0xFF ? 1 : 2); continue; }
      if (m === 0xDA || m === 0xD9) break;
      const L = (b[p + 2] << 8) | b[p + 3];
      const s = p + 4, e = p + 2 + L;
      if (L < 2 || e > b.length) break;
      if (m === 0xE1) {
        if (ascii(b, s, 6) === 'Exif\0\0') Object.assign(meta.exif, parseExif(b, s + 6, e - s - 6));
        else if (ascii(b, s, 29) === 'http://ns.adobe.com/xap/1.0/\0') meta.texts.push({ source: 'XMP', key: 'xmp', value: utf8(b.subarray(s + 29, e)) });
      } else if (m === 0xEB) {
        const v = latin1(b.subarray(s, e));
        if (/c2pa|jumb/i.test(v)) { meta.c2pa = true; meta.texts.push({ source: 'Content Credentials (C2PA)', key: 'manifest', value: v }); }
      } else if (m === 0xFE) {
        meta.texts.push({ source: 'JPEG comment', key: 'comment', value: latin1(b.subarray(s, e)) });
      } else if (m === 0xED) {
        meta.texts.push({ source: 'IPTC', key: 'iptc', value: latin1(b.subarray(s, e)) });
      } else if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
        meta.jpegQualityHint = meta.jpegQualityHint || 'sof';
      }
      p = e;
    }
  }

  function parseWebP(b, meta) {
    let p = 12;
    while (p + 8 <= b.length) {
      const id = ascii(b, p, 4);
      const len = b[p + 4] | (b[p + 5] << 8) | (b[p + 6] << 16) | ((b[p + 7] << 24) >>> 0);
      const s = p + 8, e = s + len;
      if (e > b.length) break;
      if (id === 'EXIF') { const o = ascii(b, s, 6) === 'Exif\0\0' ? 6 : 0; Object.assign(meta.exif, parseExif(b, s + o, len - o)); }
      else if (id === 'XMP ') meta.texts.push({ source: 'XMP', key: 'xmp', value: utf8(b.subarray(s, e)) });
      else if (id === 'C2PA') { meta.c2pa = true; meta.texts.push({ source: 'Content Credentials (C2PA)', key: 'manifest', value: latin1(b.subarray(s, e)) }); }
      p = e + (len & 1);
    }
  }

  function sniff(b) {
    if (b[0] === 0x89 && ascii(b, 1, 3) === 'PNG') return 'PNG';
    if (b[0] === 0xFF && b[1] === 0xD8) return 'JPEG';
    if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'WebP';
    if (ascii(b, 0, 3) === 'GIF') return 'GIF';
    if (ascii(b, 4, 4) === 'ftyp') { const brand = ascii(b, 8, 4); return /avif|avis/.test(brand) ? 'AVIF' : 'HEIC'; }
    return null;
  }

  /* ---------- provenance markers ---------- */
  // Searched only inside extracted metadata, so random bytes in pixel data can't trigger them.
  const META_MARKERS = [
    { re: /compositeWithTrainedAlgorithmicMedia/, kind: 'composite', label: 'IPTC source type “composite with trained algorithmic media” (AI-assisted edit)' },
    { re: /\btrainedAlgorithmicMedia/, kind: 'ai', label: 'IPTC source type “trained algorithmic media” (generated by AI)' },
    { re: /algorithmicMedia\b/, kind: 'ai', label: 'IPTC source type “algorithmic media”' },
    { re: /Steps: \d+, Sampler: /, kind: 'ai', label: 'Stable Diffusion generation parameters (prompt, sampler, steps)' },
    { re: /"class_type"\s*:|ComfyUI/, kind: 'ai', label: 'ComfyUI generation workflow' },
    { re: /\bMidjourney\b/i, kind: 'ai', label: 'Midjourney' },
    { re: /DALL[·\-‐ ]?E/i, kind: 'ai', label: 'DALL·E (OpenAI)' },
    { re: /\bOpenAI\b|GPT-4o|gpt-image/i, kind: 'ai', label: 'OpenAI image generation' },
    { re: /Stable[ _-]?Diffusion|\bSDXL\b|stability\.ai/i, kind: 'ai', label: 'Stable Diffusion' },
    { re: /NovelAI/i, kind: 'ai', label: 'NovelAI' },
    { re: /Adobe Firefly|\bFirefly\b/i, kind: 'ai', label: 'Adobe Firefly' },
    { re: /InvokeAI|invokeai_metadata/i, kind: 'ai', label: 'InvokeAI' },
    { re: /Leonardo\.?ai/i, kind: 'ai', label: 'Leonardo.Ai' },
    { re: /\bIdeogram\b/i, kind: 'ai', label: 'Ideogram' },
    { re: /\bFLUX\.?1|black-forest-labs/i, kind: 'ai', label: 'FLUX (Black Forest Labs)' },
    { re: /Bing Image Creator|Microsoft Designer|Image Creator from Designer/i, kind: 'ai', label: 'Microsoft Designer / Bing Image Creator' },
    { re: /Google (?:AI|Imagen)|\bImagen \d|Gemini|SynthID/i, kind: 'ai', label: 'Google generative model' },
    { re: /Canva(?: AI| Magic Media)|Magic Media/i, kind: 'ai', label: 'Canva Magic Media' },
    { re: /Playground ?AI|playgroundai/i, kind: 'ai', label: 'Playground AI' },
    { re: /\bKrea\b/i, kind: 'ai', label: 'Krea' },
    { re: /Generative (?:Fill|Expand)/i, kind: 'composite', label: 'Adobe Generative Fill / Expand (AI-assisted edit)' },
  ];
  // Long, distinctive markers are safe to search across the whole file (catches AVIF/HEIC and unusual containers).
  const WHOLE_FILE = [
    { re: /compositeWithTrainedAlgorithmicMedia/, kind: 'composite', label: 'IPTC source type “composite with trained algorithmic media” (AI-assisted edit)' },
    { re: /\btrainedAlgorithmicMedia/, kind: 'ai', label: 'IPTC source type “trained algorithmic media” (generated by AI)' },
  ];

  /* ---------- pixel forensics ---------- */
  function fft1(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang), half = len >> 1;
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < half; k++) {
          const a = i + k, b = a + half;
          const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
          const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
        }
      }
    }
  }

  function fft2mag(data, N) {
    const re = Float64Array.from(data), im = new Float64Array(N * N);
    const r = new Float64Array(N), i2 = new Float64Array(N);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) { r[x] = re[y * N + x]; i2[x] = im[y * N + x]; }
      fft1(r, i2);
      for (let x = 0; x < N; x++) { re[y * N + x] = r[x]; im[y * N + x] = i2[x]; }
    }
    for (let x = 0; x < N; x++) {
      for (let y = 0; y < N; y++) { r[y] = re[y * N + x]; i2[y] = im[y * N + x]; }
      fft1(r, i2);
      for (let y = 0; y < N; y++) { re[y * N + x] = r[y]; im[y * N + x] = i2[y]; }
    }
    const mag = new Float64Array(N * N);
    const h = N >> 1;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const k = y * N + x;
      mag[((y + h) % N) * N + ((x + h) % N)] = Math.log1p(Math.hypot(re[k], im[k]));
    }
    return mag;
  }

  function grayCrop(bitmap, size) {
    const S = Math.min(size, bitmap.width, bitmap.height);
    const sx = Math.floor((bitmap.width - S) / 2), sy = Math.floor((bitmap.height - S) / 2);
    const c = document.createElement('canvas'); c.width = S; c.height = S;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, sx, sy, S, S, 0, 0, S, S);
    const id = ctx.getImageData(0, 0, S, S);
    const g = new Float64Array(S * S);
    for (let i = 0; i < S * S; i++) g[i] = 0.299 * id.data[i * 4] + 0.587 * id.data[i * 4 + 1] + 0.114 * id.data[i * 4 + 2];
    id.data.fill(0); c.width = 1; c.height = 1;
    return { g, S };
  }

  function residual(g, S) {
    const r = new Float64Array(S * S);
    for (let y = 1; y < S - 1; y++) for (let x = 1; x < S - 1; x++) {
      let s = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += g[(y + dy) * S + x + dx];
      r[y * S + x] = g[y * S + x] - s / 9;
    }
    return r;
  }

  function spectral(bitmap, isJPEG) {
    const N = 256;
    if (bitmap.width < N || bitmap.height < N) return null;
    const { g } = grayCrop(bitmap, N);
    const r = residual(g, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      r[y * N + x] *= (0.5 - 0.5 * Math.cos((2 * Math.PI * x) / (N - 1))) * (0.5 - 0.5 * Math.cos((2 * Math.PI * y) / (N - 1)));
    }
    const mag = fft2mag(r, N);
    const h = N / 2;
    const rings = [];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const rad = Math.round(Math.hypot(x - h, y - h));
      (rings[rad] = rings[rad] || []).push(mag[y * N + x]);
    }
    const med = rings.map((a) => (a ? median(a) : 0));
    const mad = rings.map((a, i) => (a ? median(a.map((v) => Math.abs(v - med[i]))) : 1));
    const peaks = [];
    const onGrid = (d) => { const m = ((Math.abs(d) % 32) + 32) % 32; return m <= 1 || m >= 31; };
    for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
      const du = x - h, dv = y - h;
      if (dv < 0 || (dv === 0 && du <= 0)) continue;              // spectrum is symmetric; count half
      const rad = Math.round(Math.hypot(du, dv));
      if (rad < 12 || rad >= h) continue;
      const v = mag[y * N + x];
      const z = (v - med[rad]) / (1.4826 * mad[rad] + 1e-6);
      if (z < 7) continue;
      let isMax = true;
      for (let yy = -1; yy <= 1 && isMax; yy++) for (let xx = -1; xx <= 1; xx++) if ((xx || yy) && mag[(y + yy) * N + x + xx] > v) { isMax = false; break; }
      if (!isMax) continue;
      if (isJPEG && onGrid(du) && onGrid(dv)) continue;           // 8×8 JPEG block grid is expected
      if (du === 0 || dv === 0) { if (Math.abs(du) + Math.abs(dv) < 20) continue; }
      peaks.push({ x, y, z });
    }
    peaks.sort((a, b) => b.z - a.z);
    return { mag, N, peaks: peaks.slice(0, 24) };
  }

  function noiseFloor(bitmap) {
    const { g, S } = grayCrop(bitmap, 512);
    if (S < 128) return null;
    const r = residual(g, S);
    const B = 16, stats = [];
    for (let by = 1; by + B < S - 1; by += B) for (let bx = 1; bx + B < S - 1; bx += B) {
      let s = 0, s2 = 0, m = 0;
      for (let y = by; y < by + B; y++) for (let x = bx; x < bx + B; x++) { const v = r[y * S + x]; s += v; s2 += v * v; m += g[y * S + x]; }
      const n = B * B, mu = m / n;
      if (mu < 14 || mu > 241) continue;                           // clipped highlights/shadows carry no sensor noise
      stats.push(Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2)));
    }
    if (stats.length < 20) return null;
    stats.sort((a, b) => a - b);
    const k = Math.max(3, Math.floor(stats.length * 0.15));
    const floor = stats.slice(0, k).reduce((a, x) => a + x, 0) / k;
    return { floor, blocks: stats.length };
  }

  const GEN_SIZES = [[1024, 1024], [1024, 1792], [1792, 1024], [1024, 1536], [1536, 1024], [512, 512], [768, 768], [1344, 768], [768, 1344],
    [1216, 832], [832, 1216], [1152, 896], [896, 1152], [1456, 816], [816, 1456], [2048, 2048], [1536, 640], [640, 1536], [2912, 1632],
    [1632, 2912], [1664, 928], [928, 1664], [1248, 832], [832, 1248], [1184, 864], [864, 1184]];

  /* ---------- Deep check (local trained detector, via serve.py) ---------- */
  let deepStatus = null;
  async function probe() {
    deepStatus = { available: false };   // website demo: no local detector server
    return deepStatus;
  }
  async function deepCheck(bytes) {
    const r = await fetch('/api/deep-image', {
      method: 'POST', cache: 'no-store',
      headers: { 'Content-Type': 'application/octet-stream', 'X-Candor': 'deep' }, body: bytes,
    });
    if (r.status === 422) { const e = await r.json().catch(() => ({})); return { unusable: e.error || 'unreadable' }; }
    if (!r.ok) throw new Error(`Image Deep check failed (${r.status})`);
    return r.json();
  }

  /* ---------- main ---------- */
  async function analyze(file, opts = {}) {
    if (file.size > MAX_IMG) throw new Error('That image is larger than 40 MB. Please use a smaller export.');
    const box = await Candor.Vault.seal(new Uint8Array(await file.arrayBuffer()));
    return Candor.Vault.withOpened(box, async (b) => {
      const format = sniff(b);
      if (!format) throw new Error('This doesn’t look like a PNG, JPEG, WebP, GIF, AVIF or HEIC image.');
      const meta = { format, texts: [], exif: {}, c2pa: false };
      if (format === 'PNG') await parsePNG(b, meta);
      else if (format === 'JPEG') parseJPEG(b, meta);
      else if (format === 'WebP') parseWebP(b, meta);

      // Provenance markers
      const found = [];
      const metaBlob = meta.texts.map((t) => `${t.key}\n${t.value}`).join('\n') + '\n' + Object.values(meta.exif).join('\n');
      for (const mk of META_MARKERS) {
        const m = mk.re.exec(metaBlob);
        if (m && !found.some((f) => f.label === mk.label)) {
          const src = meta.texts.find((t) => mk.re.test(t.key + '\n' + t.value));
          found.push({ ...mk, where: src ? src.source : 'EXIF' });
        }
      }
      if (b.length <= MAX_IMG) {
        const whole = latin1(b);
        for (const mk of WHOLE_FILE) if (mk.re.test(whole) && !found.some((f) => f.label === mk.label)) found.push({ ...mk, where: 'embedded metadata' });
        if (!meta.c2pa && /c2pa\.(?:claim|actions|assertions)/.test(whole)) meta.c2pa = true;
      }
      // An "ai" composite label can coexist with a generic marker; keep the strongest story.
      const declaredAI = found.filter((f) => f.kind === 'ai');
      const declaredComposite = found.filter((f) => f.kind === 'composite');

      const ex = meta.exif;
      const camera = !!(ex.Make || ex.Model);
      const exposure = ex.ExposureTime || ex.FNumber || ex.ISO;
      const editor = ex.Software || '';

      // Decode pixels (browser's own decoder; we never execute file content)
      let bitmap = null, width = 0, height = 0, spec = null, noise = null, previewUrl = null;
      const blob = new Blob([b], { type: { PNG: 'image/png', JPEG: 'image/jpeg', WebP: 'image/webp', GIF: 'image/gif', AVIF: 'image/avif', HEIC: 'image/heic' }[format] });
      try {
        bitmap = await createImageBitmap(blob);
        width = bitmap.width; height = bitmap.height;
        if (width * height <= MAX_PIXELS) {
          spec = spectral(bitmap, format === 'JPEG');
          noise = noiseFloor(bitmap);
        }
        previewUrl = URL.createObjectURL(blob);
      } catch (_) { /* undecodable (e.g. HEIC outside Safari) — provenance still works */ }
      finally { if (bitmap && bitmap.close) bitmap.close(); }

      const bpp = width && height ? (b.length * 8) / (width * height) : 0;

      // Trained detector on this computer. The bytes go only to serve.py on 127.0.0.1 (CSP connect-src 'self').
      let deep = null, deepError = null;
      if (opts.deep) {
        try { deep = await deepCheck(b.slice()); } catch (e) { deepError = e.message; }
        if (deep && deep.unusable) { deepError = deep.unusable; deep = null; }
        if (deep && !deep.judge) { deepError = 'HopeNoLie needs a restart to use its updated image detector'; deep = null; }
      }

      /* signals */
      const signals = [];
      if (declaredAI.length) signals.push({
        id: 'declared', family: 'provenance', dir: 'ai', strength: 1, weight: 3, title: 'The file declares it was AI-generated',
        value: declaredAI.map((f) => `${f.label} — found in ${f.where}`).join(' · '),
        explain: 'This isn’t a guess: the image carries a label written by the software that made it. This is the most reliable evidence available for any image.',
        caveat: 'Labels can be copied onto a real photo, and a few tools write their name even for edits. If you made this with your own hands, check what software touched it.',
      });
      if (declaredComposite.length) signals.push({
        id: 'composite', family: 'provenance', dir: 'ai', strength: 0.6, weight: 1.5, title: 'The file declares AI-assisted editing',
        value: declaredComposite.map((f) => f.label).join(' · '),
        explain: 'Part of this image was made or changed with a generative tool (for example Generative Fill), according to its own metadata.',
        caveat: 'This often means a real photograph with a small AI edit — not a wholly generated picture.',
      });
      if (meta.c2pa && !declaredAI.length && !declaredComposite.length) signals.push({
        id: 'c2pa', family: 'provenance', dir: 'neutral', strength: 0, weight: 0, title: 'Content Credentials present',
        value: 'A C2PA manifest is embedded, with no AI-generation label',
        explain: 'The image carries a signed history of how it was made. HopeNoLie reads the labels but cannot verify the cryptographic signature offline.',
        caveat: 'Verify the full history at contentcredentials.org/verify if it matters.',
      });
      if (camera) signals.push({
        id: 'camera', family: 'provenance', dir: declaredAI.length ? 'neutral' : 'human', strength: exposure ? 0.7 : 0.4, weight: 1,
        title: 'Camera metadata present',
        value: [ex.Make, ex.Model, ex.LensModel, ex.ExposureTime ? `1/${Math.round(1 / ex.ExposureTime)} s` : null, ex.FNumber ? `f/${(+ex.FNumber).toFixed(1)}` : null, ex.ISO ? `ISO ${ex.ISO}` : null].filter(Boolean).join(' · '),
        explain: 'The image records the camera and exposure settings that captured it — consistent with a real photograph.',
        caveat: 'EXIF data is easy to copy or fake, and is often stripped by social media, so its absence means nothing.',
      });
      if (editor && !declaredAI.length) signals.push({
        id: 'software', family: 'provenance', dir: 'neutral', strength: 0, weight: 0, title: 'Editing software recorded',
        value: editor, explain: 'The last program to save this file. Editing is normal and says nothing about whether the image is generated.', caveat: '',
      });

      const dimMatch = GEN_SIZES.some(([w, h]) => w === width && h === height);
      if (dimMatch) signals.push({
        id: 'dims', family: 'geometry', dir: 'ai', strength: 0.35, weight: 0.6, title: 'Generator-typical dimensions',
        value: `${width} × ${height} pixels`,
        explain: 'This exact size is a default output for popular image generators.',
        caveat: 'Square and standard crops are also common for avatars, exports and social posts. Very weak on its own.',
      });

      if (spec) {
        const n = spec.peaks.length;
        if (n >= 4) signals.push({
          id: 'spectrum', family: 'pixels', dir: 'ai', strength: clamp((n - 3) / 8) * 0.8, weight: 0.7, title: 'Periodic patterns in the noise spectrum',
          value: `${n} isolated frequency peaks in the high-frequency residual${format === 'JPEG' ? ' (JPEG block grid excluded)' : ''}`,
          explain: 'Some generators upsample images in a way that leaves a faint, regular grid in the fine noise. It shows up as bright, isolated dots in the frequency map.',
          caveat: 'Resizing, screenshots, sharpening filters, halftone scans and repeating textures (fabric, brick, screens) produce the same dots. Experimental.',
        });
        else signals.push({
          id: 'spectrum', family: 'pixels', dir: 'neutral', strength: 0, weight: 0, title: 'Noise spectrum',
          value: n ? `${n} minor peaks — within normal range` : 'No unusual periodic peaks',
          explain: 'No strong regular grid was found in the fine noise. Many modern generators leave none, so this does not suggest the image is real.', caveat: '',
        });
      }
      if (noise) {
        const compressed = format === 'JPEG' && bpp < 1.2;
        if (noise.floor < 0.35 && !compressed) signals.push({
          id: 'noise', family: 'pixels', dir: 'ai', strength: clamp((0.4 - noise.floor) / 0.3) * 0.6, weight: 0.5, title: 'Unusually clean flat areas',
          value: `Noise floor ${noise.floor.toFixed(2)} (grey levels) in the smoothest regions`,
          explain: 'Camera sensors leave a fine grain even in smooth areas like sky or walls. Generated images are often perfectly clean there.',
          caveat: 'Digital paintings, vector art, renders, and phone photos with strong noise reduction are just as clean. Means little for artwork.',
        });
        else if (noise.floor > 1.2) signals.push({
          id: 'noise', family: 'pixels', dir: 'human', strength: clamp((noise.floor - 1) / 2) * 0.5, weight: 0.5, title: 'Sensor-like grain',
          value: `Noise floor ${noise.floor.toFixed(2)} (grey levels) in the smoothest regions`,
          explain: 'Smooth regions carry the kind of fine grain a camera sensor or film produces.',
          caveat: 'Grain can be added as a filter, or by AI tools mimicking film.',
        });
      }

      const dband = deep ? deep.judge.band : null;
      if (deep) signals.unshift({
        id: 'detector', family: 'detector', dir: deep.band === 'strong' || deep.band === 'notable' ? 'ai' : deep.band === 'low' ? 'human' : 'neutral',
        strength: deep.band === 'strong' ? 1 : deep.band === 'notable' ? 0.8 : deep.band === 'low' ? 0.5 : 0, weight: 3,
        title: deep.band === 'strong' || deep.band === 'notable' ? 'Trained detector: AI-generation traces found'
          : deep.band === 'low' ? 'Trained detector: no AI-generation traces found' : 'Trained detector: no clear answer',
        value: `${deep.views} crops read at ${Object.keys(deep.scales).length} scale${Object.keys(deep.scales).length > 1 ? 's' : ''} · decision score ${deep.score.toFixed(1)} (AI line ${deep.line.toFixed(1)})`,
        explain: dband === 'art' || dband === 'document'
          ? 'In testing, the detector rated real human artwork (professional game art, hand-drawn anime frames, clip art) and screenshots as AI-like as genuine AI images. So for anything that isn’t a photograph, HopeNoLie doesn’t let it decide: only a provenance label can.'
          : 'A neural network trained on over 100,000 real photos and images from more than 100 generators, including 2025–26 models (GPT-Image, FLUX, Imagen, Seedream, Qwen-Image, Midjourney), reads the image at several sizes. It only counts as AI if it looks generated at every size it was read at, and past a line set above every real photo and human artwork HopeNoLie was tested on.',
        caveat: dband === 'art' || dband === 'document'
          ? 'The picture-type check can be wrong too; a very photographic painting may be treated as a photo, and a stylised photo as art.'
          : 'It can be fooled: heavy compression, tiny images, screenshots of images, and pictures that are only partly AI (a real photo with a pasted-in AI element) often slip past it. It misses most AI images from some generators.',
      });

      // For artwork and screenshots the small pixel tests mislead the same way the detector does: list them as context only.
      if (deep && deep.kind !== 'photo') {
        for (const s of signals) if (s.family === 'pixels' || s.family === 'geometry') {
          s.dir = 'neutral'; s.strength = 0;
          s.caveat = (s.caveat ? s.caveat + ' ' : '') + 'Not counted here: this test can’t tell digital artwork or screenshots from AI images.';
        }
      }

      /* verdict — provenance labels first; then the trained detector, with its measured thresholds; never the pixel heuristics alone */
      let verdict, p = null;
      if (declaredAI.length) { verdict = 'declared-ai'; p = 0.97; }
      else if (declaredComposite.length) { verdict = 'declared-composite'; p = 0.75; }
      else if (deep) {
        /* Every kind of picture is judged. The AI line for photos and for artwork each sit above every human image of that kind tested. */
        const jd = deep.judge; p = jd.p;
        if (jd.band === 'strong') verdict = 'detector-strong';
        else if (jd.band === 'notable') verdict = camera && exposure ? 'conflict' : 'detector-notable';
        else if (jd.band === 'low') verdict = 'detector-clear';
        else if (jd.band === 'small') { verdict = 'small'; p = null; }
        else verdict = camera && exposure ? 'camera' : 'inconclusive';
      } else verdict = camera && exposure ? 'camera' : 'limited';
      for (const s of signals) {
        s.contribution = s.dir === 'neutral' ? 0 : (s.dir === 'ai' ? 1 : -1) * s.strength * s.weight * 1.5;
      }
      signals.forEach((s) => { if (s.contribution === undefined) s.contribution = s.dir === 'neutral' ? 0 : (s.dir === 'ai' ? 1 : -1) * s.strength * s.weight * 1.5; });

      const shownTexts = meta.texts
        .filter((t) => t.key !== 'manifest')
        .map((t) => ({ source: t.source, key: t.key, value: t.value.replace(/[^\x20-\x7E\n -￿]/g, '').slice(0, 600) }))
        .filter((t) => t.value.trim());

      return {
        format, width, height, bytes: b.length, bpp, previewUrl,
        exif: ex, c2pa: meta.c2pa, texts: shownTexts, signals, verdict, p, spectrum: spec, noise, deep, deepError,
      };
    });
  }

  return { analyze, probe, get deepStatus() { return deepStatus; } };
})();
