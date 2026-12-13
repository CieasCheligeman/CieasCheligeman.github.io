'use strict';
/*
 * HopeNoLie — PDF report.
 *
 * Builds a dedicated, print-only document for the current result (an illuminated "certificate of reading"),
 * then opens the browser's print dialog, where "Save as PDF" writes the file. Nothing is uploaded and no
 * library is needed: the page's CSP allows no outside code, and the browser's own PDF engine does the work.
 * Built with DOM calls only (the page enforces Trusted Types, so no HTML strings).
 */
window.Candor = window.Candor || {};

Candor.Report = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v; else if (k === 'text') el.textContent = v; else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
    return el;
  }
  function s(tag, attrs, ...kids) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null) el.setAttribute(k, String(v));
    for (const k of kids.flat()) if (k) el.appendChild(k);
    return el;
  }
  const pc = (x) => `${Math.round(x * 100)}%`;
  const bandOf = (p) => (p >= 0.6 ? 'ai' : p >= 0.35 ? 'mid' : 'human');

  /* ---------- shared pieces ---------- */
  function seal() {
    return s('svg', { class: 'rp-seal', viewBox: '0 0 64 64', 'aria-hidden': 'true' },
      s('circle', { cx: 32, cy: 32, r: 30, class: 'rp-seal-wax' }),
      s('circle', { cx: 32, cy: 32, r: 22, class: 'rp-seal-ring' }),
      (() => { const t = s('text', { x: 32, y: 42, 'text-anchor': 'middle', class: 'rp-seal-h' }); t.textContent = 'H'; return t; })());
  }

  function masthead(kind, when) {
    return h('header', { class: 'rp-mast' },
      seal(),
      h('div', { class: 'rp-mast-text' },
        h('div', { class: 'rp-word', text: 'HopeNoLie' }),
        h('div', { class: 'rp-kind', text: kind === 'image' ? 'A reading of an image' : 'A reading of a piece of writing' })),
      h('div', { class: 'rp-when' },
        h('div', { text: when.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) }),
        h('div', { text: when.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) }),
        h('div', { class: 'rp-local', text: 'Made on this computer · nothing uploaded' })));
  }

  function rule() { return h('div', { class: 'rp-rule', 'aria-hidden': 'true' }, h('span', { text: '❧' })); }

  function dial(p, show) {
    const R = 52, C = 2 * Math.PI * R, band = show ? bandOf(p) : 'none';
    const pct = show ? Math.round(p * 100) : null;
    return h('div', { class: `rp-dial rp-${band}` },
      s('svg', { viewBox: '0 0 120 120', 'aria-hidden': 'true' },
        s('circle', { cx: 60, cy: 60, r: R, class: 'rp-dial-bg' }),
        s('circle', { cx: 60, cy: 60, r: R, class: 'rp-dial-fg', 'stroke-dasharray': C, 'stroke-dashoffset': show ? C * (1 - p) : C, transform: 'rotate(-90 60 60)' })),
      h('div', { class: 'rp-dial-c' },
        h('div', { class: 'rp-dial-n' }, show ? String(pct) : '—', show ? h('span', { text: '%' }) : null),
        h('div', { class: 'rp-dial-l', text: 'AI score' })));
  }

  function legend(p, show) {
    const b = show ? bandOf(p) : null;
    return h('div', { class: 'rp-legend' },
      [['human', '0–34%', 'Mostly human-typical'], ['mid', '35–59%', 'Mixed — where people and models overlap'], ['ai', '60–100%', 'Strongly AI-typical']]
        .map(([k, r, t]) => h('div', { class: `rp-band rp-b-${k}${b === k ? ' is-on' : ''}` }, h('b', { text: r }), h('span', { text: t }))));
  }

  function verdictBlock(v, p, show, why) {
    return h('section', { class: 'rp-verdict' },
      h('div', { class: 'rp-verdict-main' },
        v.chip && v.chip.toLowerCase() !== (v.title || '').toLowerCase() ? h('div', { class: 'rp-chip', text: v.chip }) : null,
        h('h1', { class: 'rp-title', text: v.title }),
        h('p', { class: 'rp-sub', text: v.sub })),
      h('div', { class: 'rp-verdict-score' }, dial(p, show), legend(p, show), !show && why ? h('p', { class: 'rp-why', text: why }) : null));
  }

  function facts(rows) {
    return h('dl', { class: 'rp-facts' }, rows.filter(([, val]) => val != null && val !== '').map(([k, val]) => [h('dt', { text: k }), h('dd', { text: String(val) })]));
  }

  function section(title, ...kids) {
    return h('section', { class: 'rp-sec' }, h('h2', { class: 'rp-h2', text: title }), ...kids);
  }

  function signals(list) {
    const group = (label, items, cls) => (items.length ? h('div', { class: `rp-sig-group ${cls}` },
      h('h3', { class: 'rp-h3', text: `${label} (${items.length})` }),
      items.map((x) => h('div', { class: 'rp-sig' },
        h('div', { class: 'rp-sig-head' }, h('span', { class: 'rp-sig-t', text: x.title }), x.value ? h('span', { class: 'rp-sig-v', text: x.value }) : null),
        x.explain ? h('p', { text: x.explain }) : null,
        x.caveat ? h('p', { class: 'rp-sig-c' }, h('b', { text: 'Who else looks like this: ' }), x.caveat) : null))) : null);
    return [
      group('Patterns associated with AI', list.filter((x) => x.dir === 'ai').sort((a, b) => (b.contribution || 0) - (a.contribution || 0)), 'g-ai'),
      group('Patterns associated with people', list.filter((x) => x.dir === 'human'), 'g-human'),
      group('Measured, no influence either way', list.filter((x) => x.dir === 'neutral'), 'g-neutral'),
    ];
  }

  function closing(lines) {
    return h('footer', { class: 'rp-close' },
      rule(),
      h('p', { class: 'rp-close-lead', text: 'How to use this report' }),
      h('ul', null, lines.map((t) => h('li', { text: t }))),
      h('p', { class: 'rp-colophon', text: 'HopeNoLie reads patterns; it cannot know who made a piece of work. This report was generated entirely on the reader’s own computer — the work it describes was never uploaded, and no copy was kept.' }));
  }

  /* ---------- text ---------- */
  function textReport(d) {
    const { r, v, noScore, why } = d;
    const show = !noScore;
    const ctx = r.contextShift;
    const modelRows = r.deep ? Object.values(r.deep.models).map((m) => [m.label, `${pc(m.pAI)} AI${m.weight === 0 ? ' (shown, not counted)' : ''}`]) : [];
    const names = { esl: 'non-native English writer', tools: 'grammar or spelling tools', template: 'template or rubric' };
    const excerptMax = 6000;
    const body = (d.text || '').trim();
    return [
      verdictBlock(v, r.p, show, why),
      ctx ? h('p', { class: 'rp-note', text: `Context given by the reader (${ctx.keys.map((k) => names[k]).join('; ')}) lowered the score from ${pc(ctx.from)} to ${pc(ctx.to)}.` }) : null,
      r.collapsed ? h('p', { class: 'rp-note', text: `${r.collapsed.removed} repeated sentence${r.collapsed.removed > 1 ? 's were' : ' was'} set aside; only the ${r.words} words that remain were read (of ${r.collapsed.originalWords}).` }) : null,
      section('The reading at a glance',
        h('div', { class: 'rp-two' },
          facts([
            ['Mode', r.mode === 'strict' ? 'Strict — catch more AI' : 'Gentle — fewer false flags'],
            ['Read as', `${r.genreLabel}${r.genreWasAuto ? ' (detected)' : ''}`],
            ['Length', `${r.words.toLocaleString()} words · ${r.sentences} sentences`],
            ['Fairness context', r.fairness.length ? r.fairness.map((k) => names[k]).join(', ') : 'none given'],
            ['Neurodivergent writer', r.nd ? 'noted (score not changed; read AI-leaning results with extra care)' : null],
            ['Emotional context', r.emotion.sensitive ? 'sensitive — extra caution applied' : 'ordinary'],
            ['HopeNoLie’s confidence in itself', r.selfConfidence],
          ]),
          r.deep ? h('div', null, h('h3', { class: 'rp-h3', text: 'Deep check — four detectors on this computer' }), facts([['Combined', `${pc(r.deep.p)} AI`], ...modelRows]),
            h('p', { class: 'rp-small', text: `Held-out test: an AI verdict on ${pc(r.deep.test_report.catch_rate)} of AI texts, and on ${r.deep.test_report.false_flag_rate > 0 ? pc(r.deep.test_report.false_flag_rate) : 'none'} of ${r.deep.test_report.n_human || 793} human texts.` }))
            : h('p', { class: 'rp-small', text: r.modelNote || 'The Deep check did not run for this reading.' }))),
      section('Why HopeNoLie reads it this way', h('p', { class: 'rp-lead', text: 'Every signal it measured, what it means, and who else legitimately writes this way.' }), signals(r.signals)),
      body ? section('The writing that was read',
        h('div', { class: 'rp-text', text: body.length > excerptMax ? body.slice(0, excerptMax) + ' …' : body }),
        body.length > excerptMax ? h('p', { class: 'rp-small', text: `First ${excerptMax.toLocaleString()} of ${body.length.toLocaleString()} characters shown.` }) : null) : null,
      closing([
        'A score is a reason to look closer — never proof of who wrote something.',
        'Never use this as the sole basis for an academic, professional or legal decision.',
        'The fairest evidence is the writer’s own: drafts, notes, version history, and a conversation.',
        'Ask any detector: does it explain itself, what is its false-positive rate on writers like this one, and can it say “I don’t know”?',
      ]),
    ];
  }

  /* ---------- image ---------- */
  function imageReport(d) {
    const { r, v, name, why, testLine } = d;
    const show = r.p != null;
    const ex = r.exif || {};
    const deep = r.deep;
    const kind = deep ? (deep.kind === 'photo' ? 'a photograph' : deep.kind === 'art' ? 'artwork (illustration, painting, render or drawing)' : 'a screenshot, document or graphic') : null;
    return [
      verdictBlock(v, show ? r.p : 0, show, why),
      section('The image',
        h('div', { class: 'rp-img-row' },
          r.previewUrl ? h('figure', { class: 'rp-figure' }, h('img', { src: r.previewUrl, alt: `The image that was read: ${name}` }), h('figcaption', { text: name })) : null,
          h('div', null,
            facts([
              ['File', `${r.format}${r.width ? ` · ${r.width} × ${r.height} pixels` : ''}`],
              ['Content Credentials (C2PA)', r.c2pa ? 'present' : 'none found'],
              ['Camera', [ex.Make, ex.Model].filter(Boolean).join(' ') || 'no camera data'],
              ['Lens', ex.LensModel],
              ['Exposure', [ex.ExposureTime ? `1/${Math.round(1 / ex.ExposureTime)} s` : '', ex.FNumber ? `f/${(+ex.FNumber).toFixed(1)}` : '', ex.ISO ? `ISO ${ex.ISO}` : ''].filter(Boolean).join(' · ')],
              ['Captured', ex.DateTimeOriginal || ex.DateTime],
              ['Software', ex.Software],
              ['Read as', kind],
              ['Trained detector', deep ? `${deep.views} crops at ${Object.keys(deep.scales).length} size${Object.keys(deep.scales).length > 1 ? 's' : ''} · decision score ${deep.score.toFixed(1)} (AI line ${deep.judge.line.toFixed(1)})` : (r.deepError ? 'could not run on this file' : 'not available')],
            ]),
            testLine ? h('p', { class: 'rp-small', text: testLine }) : null))),
      section('Why HopeNoLie reads it this way', h('p', { class: 'rp-lead', text: 'Provenance labels are the strongest evidence, then the trained detector. The small pixel tests are context only and never decide the verdict.' }), signals(r.signals)),
      closing([
        'Never accuse an artist or photographer on the strength of a detector, this one included.',
        'The fairest evidence is the maker’s own: the original camera or RAW file, sketches, layers, work-in-progress files.',
        'Posting to social media strips the metadata that proves a photo is real — its absence means nothing.',
        'Content Credentials (contentcredentials.org/verify) can confirm an image’s history when they are present.',
      ]),
    ];
  }

  /* ---------- print ---------- */
  let cleanup = null;
  let last = null;
  function print(d, opts = {}) {
    if (cleanup) cleanup();
    last = d;
    const when = new Date();
    const doc = h('article', { id: 'pdfReport', class: `rp rp-${d.type}`, 'aria-hidden': 'true' },
      h('div', { class: 'rp-page' },
        h('div', { class: 'rp-frame', 'aria-hidden': 'true' }),
        masthead(d.type, when),
        rule(),
        ...(d.type === 'image' ? imageReport(d) : textReport(d))));
    document.body.appendChild(doc);
    const html = document.documentElement;
    const oldTitle = document.title;
    const stamp = when.toISOString().slice(0, 10);
    document.title = `HopeNoLie ${d.type === 'image' ? 'image' : 'writing'} report ${stamp}`;   // the PDF's default file name
    html.classList.add('pdf-mode');
    cleanup = () => { html.classList.remove('pdf-mode'); document.title = oldTitle; doc.remove(); removeEventListener('afterprint', cleanup); cleanup = null; };
    addEventListener('afterprint', cleanup);
    if (opts.prepareOnly) return;   // used by the test harness, which prints to PDF itself
    const go = () => { try { window.print(); } finally { setTimeout(() => cleanup && cleanup(), 400); } };
    const img = doc.querySelector('img');
    if (img && !img.complete) { img.addEventListener('load', go, { once: true }); img.addEventListener('error', go, { once: true }); } else requestAnimationFrame(go);
  }

  return { print, get last() { return last; }, _build: (d) => (d.type === 'image' ? imageReport(d) : textReport(d)) };
})();
