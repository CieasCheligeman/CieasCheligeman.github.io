'use strict';
/*
 * HopeNoLie — Deep check client.
 *
 * When HopeNoLie is opened through serve.py on a computer that has the Deep-check engine installed,
 * this sends the text to that local engine (same machine, same origin; the page's CSP forbids any
 * other destination). The engine runs four trained detectors and combines them with HopeNoLie's rule
 * score using weights fitted on a 1,814-text benchmark.
 */
window.Candor = window.Candor || {};

Candor.Deep = (() => {
  const MAX_WORDS = 300;   // same passage size the browser model uses; keeps each detector inside its token window
  let status = null;

  async function probe() {
    status = { available: false };   // website demo: no local detector server
    return status;
  }

  /* Split into passages of whole paragraphs (or sentences, for very long paragraphs), keeping offsets. */
  function passages(text) {
    const out = [];
    const paraRe = /[^\n]+(?:\n(?!\s*\n)[^\n]*)*/g;
    let cur = null, m;
    const flush = () => { if (cur && cur.words >= 12) out.push(cur); cur = null; };
    const addPiece = (start, end) => {
      const w = (text.slice(start, end).match(/\S+/g) || []).length;
      if (!w) return;
      if (cur && cur.words + w > MAX_WORDS) flush();
      if (!cur) cur = { start, end, words: 0 };
      cur.end = end; cur.words += w;
    };
    while ((m = paraRe.exec(text))) {
      const pStart = m.index, pEnd = m.index + m[0].length;
      const w = (m[0].match(/\S+/g) || []).length;
      if (w <= MAX_WORDS) { addPiece(pStart, pEnd); continue; }
      const sentRe = /[^.!?]+[.!?]+["'”’)]*\s*|[^.!?]+$/g; let s;
      while ((s = sentRe.exec(m[0]))) { if (!s[0]) break; addPiece(pStart + s.index, pStart + s.index + s[0].length); }
    }
    flush();
    if (!out.length && text.trim()) out.push({ start: 0, end: text.length, words: (text.match(/\S+/g) || []).length });
    return out;
  }

  async function analyze(text) {
    // The rule score exactly as it was measured in the benchmark: Strict mode, no options, no model.
    const rulesLogit = Candor.Text.analyze(text, { mode: 'strict' }).logit;
    const parts = passages(text).slice(0, 120);
    const body = JSON.stringify({ rulesLogit, passages: parts.map((p) => ({ text: text.slice(p.start, p.end).slice(0, 6000), words: p.words })) });
    const r = await fetch('/api/deep', {
      method: 'POST', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-Candor': 'deep' }, body,
    });
    if (!r.ok) throw new Error(`Deep check failed (${r.status})`);
    const res = await r.json();
    res.passages = res.passages.map((p, i) => ({ ...parts[i], pAI: p.p, models: p.models }));
    res.pAI = res.p;
    return res;
  }

  /* Verdict from measured cut-offs (engine/deep-calibration.json, v2 2026-11-23):
     notable = above the line 99.8% of calibration human texts fall under (held-out: 0 of 793 human texts,
       including non-native student essays, emails and philosophical writing; about 64% of AI text);
     leaning = about 73%+ (99.5% of calibration human texts fall below), Strict mode only, never with a fairness option ticked;
     no AI-leaning verdict at all under T.min_words words (every falsely flagged non-native essay was shorter);
     human = below the 5%-false-flag line. */
  function verdict(res, ctx) {
    const T = res.thresholds, d = res.decision;
    if (d < T.human) return 'human';
    if (ctx.words < (T.min_words || 0)) return d >= T.leaning ? 'brief' : 'inconclusive';
    if (d >= T.notable) return 'notable';
    if (d >= T.leaning) return ctx.strict && !ctx.cautious ? 'leaning' : 'inconclusive';
    return 'inconclusive';
  }

  return {
    probe, analyze, verdict,
    get status() { return status; },
  };
})();
