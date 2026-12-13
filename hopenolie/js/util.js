'use strict';
/* HopeNoLie — shared helpers. No network, no storage. */
window.Candor = window.Candor || {};

Candor.Util = (() => {
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  const sd = (a) => {
    if (a.length < 2) return 0;
    const m = mean(a);
    return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
  };
  const cv = (a) => { const m = mean(a); return m ? sd(a) / m : 0; };
  const median = (a) => {
    if (!a.length) return 0;
    const s = [...a].sort((x, y) => x - y);
    const h = s.length >> 1;
    return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
  };
  const WORD_RE = /[A-Za-zÀ-ÖØ-öø-ÿ]+(?:['’][A-Za-zÀ-ÖØ-öø-ÿ]+)*|\d+(?:[.,:]\d+)*/g;
  const words = (s) => s.match(WORD_RE) || [];
  const count = (re, s) => (s.match(re) || []).length;
  const per1k = (n, w) => (w ? (n / w) * 1000 : 0);
  const fmt = (x, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : '—');
  const latin1 = (u8) => {
    let s = '';
    for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192));
    return s;
  };
  const utf8 = (u8) => new TextDecoder('utf-8', { fatal: false }).decode(u8);

  return { clamp, mean, sd, cv, median, words, count, per1k, fmt, latin1, utf8 };
})();
