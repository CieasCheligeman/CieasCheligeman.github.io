'use strict';
/*
 * HopeNoLie — interface.
 * All DOM is built with createElement/textContent. innerHTML is never used
 * (and Trusted Types in the CSP would block it), so nothing in a document can
 * ever execute.
 */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const SVGNS = 'http://www.w3.org/2000/svg';

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    applyAttrs(el, attrs);
    append(el, kids);
    return el;
  }
  function s(tag, attrs, ...kids) {
    const el = document.createElementNS(SVGNS, tag);
    applyAttrs(el, attrs);
    append(el, kids);
    return el;
  }
  function applyAttrs(el, attrs) {
    if (!attrs) return;
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.setAttribute('class', v);
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  function append(el, kids) {
    for (const k of kids.flat(Infinity)) {
      if (k === null || k === undefined || k === false) continue;
      el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
    }
  }
  const icon = (d, size = 18) => s('svg', { viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true' }, s('path', { d }));

  /* ---------- state (memory only; nothing persisted) ---------- */
  const state = { imageFile: null, imageUrl: null, resultUrls: [], eraseTimer: null, eraseLeft: 0, lastReport: '' };
  const ERASE_SECONDS = 600;

  const els = {
    text: $('#textInput'), count: $('#wordCount'), status: $('#status'), results: $('#results'),
    analyzeText: $('#analyzeText'), clearText: $('#clearText'), textFile: $('#textFile'), textDrop: $('#textDrop'),
    sample: $('#sampleBtn'), imgFile: $('#imgFile'), imgDrop: $('#imgDrop'), analyzeImage: $('#analyzeImage'),
    clearImage: $('#clearImage'), dzEmpty: $('#dzEmpty'), dzPreview: $('#dzPreview'), imgPreview: $('#imgPreview'),
    imgName: $('#imgName'), imgSize: $('#imgSize'), toast: $('#toast'),
  };

  /* ---------- theme ---------- */
  const root = document.documentElement;
  const sysDark = window.matchMedia('(prefers-color-scheme: dark)');
  const applyTheme = (t) => root.setAttribute('data-theme', t);
  applyTheme(sysDark.matches ? 'dark' : 'light');
  sysDark.addEventListener('change', (e) => applyTheme(e.matches ? 'dark' : 'light'));
  $('#themeToggle').addEventListener('click', () => applyTheme(root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'));

  /* ---------- arriving from the neurodivergent-writers page (index.html#nd): tick that box, nothing stored ---------- */
  if (location.hash === '#nd') {
    $('#fairNd').checked = true;
    $('.fairness').open = true;
    history.replaceState(null, '', location.pathname + '#analyze');
    requestAnimationFrame(() => $('#analyze').scrollIntoView());
  }

  /* ---------- toast & status ---------- */
  let toastT;
  function toast(msg) {
    els.toast.textContent = msg; els.toast.classList.add('is-on');
    clearTimeout(toastT); toastT = setTimeout(() => els.toast.classList.remove('is-on'), 2800);
  }
  const setStatus = (msg) => { els.status.textContent = msg || ''; };

  /* ---------- tabs ---------- */
  const tabs = [$('#tab-text'), $('#tab-image')];
  const ink = $('.tab-ink');
  function moveInk(tab) { ink.style.width = tab.offsetWidth + 'px'; ink.style.transform = `translateX(${tab.offsetLeft - 5}px)`; }
  function selectTab(tab) {
    tabs.forEach((t) => {
      const on = t === tab;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
    });
    moveInk(tab); setStatus('');
  }
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => selectTab(t));
    t.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; selectTab(n); n.focus(); }
    });
  });
  moveInk(tabs[0]);
  requestAnimationFrame(() => moveInk(tabs[0]));
  window.addEventListener('load', () => moveInk(tabs.find((t) => t.classList.contains('is-active'))));
  window.addEventListener('resize', () => moveInk(tabs.find((t) => t.classList.contains('is-active'))));

  /* ---------- text input ---------- */
  function updateCount() {
    const n = Candor.Util.words(els.text.value).length;
    els.count.textContent = `${n.toLocaleString()} word${n === 1 ? '' : 's'}${n > 0 && n < 120 ? ' · 120+ needed for a reading' : ''}`;
    els.count.classList.toggle('ok', n >= 150);
  }
  els.text.addEventListener('input', updateCount);

  async function loadTextFile(file) {
    if (!file) return;
    setStatus('');
    try {
      const r = await Candor.Files.extractText(file);
      if (!r.text.trim()) throw new Error('That file didn’t contain any readable text.');
      els.text.value = r.text;
      if (r.genre) { const radio = document.querySelector(`input[name="genre"][value="${r.genre}"]`); if (radio) radio.checked = true; }
      updateCount();
      toast(`${r.kind} opened locally · original bytes encrypted, read once, then wiped`);
    } catch (e) { setStatus(e.message || 'Couldn’t read that file.'); }
    finally { els.textFile.value = ''; }
  }
  els.textFile.addEventListener('change', () => loadTextFile(els.textFile.files[0]));
  dragTarget(els.textDrop, (f) => loadTextFile(f));

  function dragTarget(el, onFile) {
    let depth = 0;
    el.addEventListener('dragenter', (e) => { e.preventDefault(); depth++; el.classList.add('is-drag'); });
    el.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
    el.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; el.classList.remove('is-drag'); } });
    el.addEventListener('drop', (e) => {
      e.preventDefault(); depth = 0; el.classList.remove('is-drag');
      const f = e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) onFile(f);
    });
  }
  // Stop accidental drops elsewhere from navigating the tab to the file.
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());

  els.sample.addEventListener('click', () => {
    els.text.value = SAMPLE_AI; updateCount();
    document.querySelector('input[name="genre"][value="auto"]').checked = true;
    toast('Sample loaded — written by an AI model for demonstration');
  });

  els.clearText.addEventListener('click', () => { els.text.value = ''; updateCount(); setStatus(''); els.text.focus(); });

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const bandOf = (p) => { const pct = Math.round(Math.max(0, Math.min(1, p)) * 100); return pct >= 60 ? 'ai' : pct >= 35 ? 'mid' : 'human'; };

  /* ---------- analyse text ---------- */
  async function runText() {
    const original = els.text.value;
    // Repeats are set aside and the writing that remains is judged (2026-12-07). Repetition itself never counts as AI.
    const collapsed = repetitionShare(original) >= 0.1 ? collapseRepeats(original) : { text: original, removed: 0 };
    const text = collapsed.text;
    if (!text.trim()) { setStatus('Paste some writing first, or open a file.'); els.text.focus(); return; }
    setStatus('');
    busy(els.analyzeText, true);
    let sc = null;
    try {
      const opts = {
        genre: document.querySelector('input[name="genre"]:checked').value,
        mode: document.querySelector('input[name="mode"]:checked').value,
        esl: $('#fairEsl').checked, tools: $('#fairTools').checked, template: $('#fairTemplate').checked,
      };
      const W = Candor.Util.words(text).length;
      const useDeep = deepOn && W >= 50;
      const useBrowser = !useDeep && window.CandorModel && W >= 50;
      sc = Candor.Ceremony.begin({ title: 'Reading your writing', words: Candor.Ceremony.wordsOf(text), steps: [
        'Reading the passages',
        useDeep ? 'Consulting four detectors' : useBrowser ? 'Running the in-browser model' : 'Checking the writing patterns',
        'Weighing the evidence',
      ] });
      await wait(500);
      sc.step(1);
      let model = null, modelNote = null, deep = null;
      if (useDeep) {
        try {
          const st = await Candor.Deep.probe();
          if (!st.loaded) { sc.step(1, 'Waking the four detectors — the first reading takes about 20 seconds'); sc.ticking(true); }
          setModelStatus(st.loaded ? 'Deep check: reading on this computer…' : 'Deep check: loading 4 detectors (first check takes ~20 s)…', 'is-loading');
          deep = await Candor.Deep.analyze(text);
        } catch (e) {
          console.error(e);
          modelNote = 'The Deep check couldn’t run, so this reading uses the in-browser model and HopeNoLie’s rules.';
        }
        sc.ticking(false);
      }
      if (deep) { /* Deep check replaces the browser model */ } else if (window.CandorModel && W >= 50) {
        try {
          setModelStatus('Reading with the on-device model…');
          model = await window.CandorModel.classify(text);
        } catch (e) {
          console.error(e);
          modelNote = 'The trained model couldn’t run, so this reading uses HopeNoLie’s rule-based signals only.';
        }
      } else if (!window.CandorModel) {
        modelNote = 'This is the website demo, which doesn’t include the trained detectors, so this reading uses rule-based signals only.';
      }
      sc.step(2);
      await wait(400);
      opts.model = deep ? { pAI: deep.p, passages: deep.passages } : model;
      const r = Candor.Text.analyze(text, opts);
      r.nd = $('#fairNd').checked; // context note only: never changes the score or verdict
      r.collapsed = collapsed.removed ? { removed: collapsed.removed, originalWords: Candor.Util.words(original).length } : null;
      if (deep) applyDeep(r, deep);
      guardVerdict(r, text, deep);
      // Without the Deep check, only a human-typical reading (or a no-score one) is shown: the rules alone gave
      // Pascal’s Pensées 50%+ AI on half of 40 passages, so their percentage isn’t shown at all.
      if (!deep && !['short', 'human', 'verse', 'repetitive'].includes(r.verdict)) r.verdict = 'limited';
      r.modelNote = modelNote;
      const v = TEXT_VERDICT[r.verdict];
      await sc.reveal({ p: r.p, show: !NO_SCORE.has(r.verdict), band: bandOf(r.p), title: v.title, chip: v.chip, sub: v.sub });
      renderText(r);
      refreshModelStatus();
      await sc.close(); sc = null;
    } catch (e) {
      console.error(e);
      setStatus('Something went wrong while reading. Nothing was saved or sent.');
    } finally {
      if (sc) await sc.close(true);
      busy(els.analyzeText, false);
    }
  }
  els.analyzeText.addEventListener('click', runText);
  // Ticking a context box after a reading doesn't silently do nothing: say how to apply it.
  ['#fairEsl', '#fairTools', '#fairTemplate', '#fairNd'].forEach((id) => { const cb = $(id); if (cb) cb.addEventListener('change', () => {
    if (state.lastReport && !$('#panel-text').hidden) setStatus('Context changed — press “Read this writing” again to apply it to the reading.');
  }); });

  /* Deep check: four trained detectors + the rule score, combined with measured weights; its thresholds set the verdict. */
  /* Fairness context moves the Deep check's score (2026-12-07). Before, the Deep score ignored these boxes entirely.
     esl: measured. On the Deep check's own scale, human essays of 150+ words by non-native English writers
       (200 ELL essays) scored about 3 points higher than native human writing (philosophy, emails) — same gap at the
       median and at the top — so 3 points are taken off, putting them on the native writers' scale.
     tools / template: no test data for these yet, so smaller, judgement-based corrections (1.5 and 1.0).
     Several boxes add up, capped at 4. The neurodivergent box stays a note only (the user's choice, 2026-12-03). */
  const CONTEXT_SHIFT = { esl: 3.0, tools: 1.5, template: 1.0 };
  const sigmoid = (x) => 1 / (1 + Math.exp(-x));
  function applyDeep(r, deep) {
    r.deep = deep;
    const shift = Math.min(4, r.fairness.reduce((a, k) => a + (CONTEXT_SHIFT[k] || 0), 0));
    if (r.verdict !== 'short') {
      const adj = shift ? { ...deep, decision: deep.decision - shift, p: sigmoid(deep.decision - shift) } : deep;
      r.p = adj.p;
      r.verdict = Candor.Deep.verdict(adj, { strict: r.mode === 'strict', cautious: r.fairness.length > 0 || r.emotion.sensitive, words: r.words });
      if (shift) r.contextShift = { from: deep.p, to: adj.p, shift, keys: r.fairness.slice() };
    }
    r.selfConfidence = r.words < 150 ? 'low' : (r.verdict === 'notable' || r.verdict === 'human') ? 'high' : 'moderate';
    const sig = r.signals.find((x) => x.id === 'model');
    if (!sig) return;
    const pc = (x) => `${Math.round(x * 100)}%`;
    const n = deep.passages.length;
    sig.title = 'Deep check — trained detectors combined (on this computer)';
    sig.value = `${pc(deep.p)} AI · ${n} passage${n === 1 ? '' : 's'} read`;
    sig.typical = `Held-out test: an AI verdict on ${pc(deep.test_report.catch_rate)} of AI texts, and on ${deep.test_report.false_flag_rate > 0 ? pc(deep.test_report.false_flag_rate) : 'none'} of ${deep.test_report.n_human || 793} human texts — including essays by non-native English writers, work emails and philosophical writing`;
    sig.explain = 'Four open-source neural detectors (Vanguard, Tropa-mini, Desklib and Fakespot) each read the text. Three of them are combined with HopeNoLie’s rule score, using weights measured on AI text from 2023–2026 models and on real human writing, including essays by non-native English writers, work emails and philosophical writing (Desklib’s vote is shown but not counted: it misread that writing). Under 150 words, or when the detectors split, no AI verdict is given. Everything runs on this computer; the text never leaves it.';
    sig.caveat = 'It is tuned to avoid accusing people, so it misses a lot of AI text (about a third gets no AI verdict). Before the 2026-11-23 retune it wrongly flagged about 1 in 6 short essays by non-native English writers; those are now never given an AI verdict, but no test set covers every writer. Human writing polished by ChatGPT or a rewriting tool usually reads as AI. It was never tested on human poetry.';
    sig.examples = Object.values(deep.models).map((m) => `${m.label}: ${pc(m.pAI)} AI`).concat([`HopeNoLie rules: ${r.mode === 'strict' ? 'included' : 'included (measured in Strict form)'}`]);
  }

  /* Safety guards, added 2026-11-19 after a real human poem was scored 99% AI.
     The benchmark had dozens of AI poems and no human ones, so the detectors learned "poem = AI".
     verse: poetry/verse never gets a percentage or an AI verdict (only a human-typical reading is kept).
     split: if at least two of the four detectors say clearly human (<5% AI), an AI verdict is withheld.
     On the benchmark the split guard withholds the verdict on about 4.5% of AI texts — a deliberate trade:
     missing some AI text is far less harmful than accusing a person. */
  const NO_SCORE = new Set(['short', 'verse', 'split', 'limited', 'brief', 'repetitive']);
  /* Repetition guard (2026-12-07): the same phrase pasted many times is extremely predictable, and every
     detector reads predictability as AI (a phrase ×300 scored 98–99% AI). Share of word 6-grams that repeat
     an earlier one: natural writing stayed under 0.25 (689 human texts) and under 0.43 in a 1,814-text
     benchmark (2 human, 2 AI texts at 0.3+). At 0.3+ no percentage or AI verdict is given. */
  /* Keep the first copy of every sentence or line; later copies (same words, ignoring case, punctuation and
     numbers) are set aside. "I love my dog." ×300 → "I love my dog." */
  function collapseRepeats(text) {
    const parts = text.match(/[^.!?…\n]+(?:[.!?…]+["'”’)\]]*)?[ \t]*|\n+/g) || [];
    const seen = new Set(); let removed = 0; const out = [];
    for (const p of parts) {
      if (/^\n+$/.test(p)) { out.push(p); continue; }
      const key = p.toLowerCase().replace(/\d+/g, '#').replace(/[^\p{L}#]+/gu, ' ').trim();
      if (!key) { out.push(p); continue; }
      if (seen.has(key)) { removed++; continue; }
      seen.add(key); out.push(p);
    }
    return { text: out.join('').replace(/\n{3,}/g, '\n\n').trim(), removed };
  }
  function repetitionShare(text) {
    const w = text.toLowerCase().match(/[\p{L}\p{N}’']+/gu) || [];
    const n = 6;
    if (w.length < n + 1) return 0;
    const seen = new Set(); let dup = 0;
    for (let i = 0; i + n <= w.length; i++) {
      const g = w.slice(i, i + n).join(' ');
      if (seen.has(g)) dup++; else seen.add(g);
    }
    return dup / (w.length - n + 1);
  }
  function looksLikeVerse(text) {
    if (/```/.test(text)) return false;
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length < 8) return false;
    if (lines.filter((l) => /^([-*•#>|]|\d+[.)])/.test(l)).length / lines.length >= 0.3) return false;   // lists, tables, markdown
    const w = lines.map((l) => (l.match(/\S+/g) || []).length);
    return w.filter((x) => x <= 10).length / w.length >= 0.6 && w.reduce((a, b) => a + b, 0) / w.length <= 9;
  }
  function guardVerdict(r, text, deep) {
    if (r.verdict === 'short') return;
    r.repetition = repetitionShare(text);
    if (r.repetition >= 0.3) { r.verdict = 'repetitive'; r.selfConfidence = 'low'; return; }
    if (r.verdict === 'human') return;
    if (looksLikeVerse(text)) r.verdict = 'verse';
    else if (deep && Object.values(deep.models).filter((m) => m.pAI < 0.05).length >= 2) r.verdict = 'split';
    else return;
    r.selfConfidence = 'low';
  }

  /* ---------- on-device model status ---------- */
  const modelPill = $('#modelStatus');
  function setModelStatus(t, cls) { if (!modelPill) return; modelPill.textContent = t; modelPill.className = `model-pill ${cls || ''}`; }
  let deepOn = false;
  const deepProbe = Candor.Deep ? Candor.Deep.probe().then((x) => (deepOn = !!(x && x.available))) : Promise.resolve(false);
  deepProbe.then((on) => { if (on) refreshModelStatus(); });
  function refreshModelStatus(st) {
    if (deepOn) return setModelStatus('Deep check ready — 4 detectors on this computer', 'is-ready');
    st = st || (window.CandorModel && window.CandorModel.state);
    if (!st) return setModelStatus(location.protocol === 'file:'
      ? 'AI models off — this page was opened as a file. Run serve.py and open http://127.0.0.1:8765'
      : 'Demo — trained detectors off, rule-based signals only', 'is-off');
    if (st.status === 'ready') setModelStatus('On-device AI model ready', 'is-ready');
    else if (st.status === 'loading') setModelStatus(`Loading on-device AI model… ${Math.round(st.progress * 100)}%`, 'is-loading');
    else if (st.status === 'error') setModelStatus('Trained model failed to load — rule-based reading only', 'is-off');
    else setModelStatus('On-device AI model', '');
  }
  function hookModel() {
    if (!window.CandorModel) return;
    deepProbe.then((on) => {
      window.CandorModel.subscribe(refreshModelStatus);
      if (!on) setTimeout(() => window.CandorModel.load().catch(() => {}), 400);   // not needed when the Deep check is on
    });
  }
  if (window.CandorModel) hookModel(); else window.addEventListener('candor-model-api', hookModel, { once: true });
  refreshModelStatus();
  els.text.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); runText(); } });

  function busy(btn, on) { btn.disabled = on; btn.classList.toggle('is-busy', on); }

  /* ---------- image input ---------- */
  function setImage(file) {
    setStatus('');
    if (!file) return;
    if (!/^image\//.test(file.type) && !/\.(png|jpe?g|webp|gif|avif|heic)$/i.test(file.name)) { setStatus('That doesn’t look like an image file.'); return; }
    if (state.imageUrl) URL.revokeObjectURL(state.imageUrl);
    state.imageFile = file;
    state.imageUrl = URL.createObjectURL(file);
    els.imgPreview.src = state.imageUrl;
    els.imgName.textContent = file.name;
    els.imgSize.textContent = fmtBytes(file.size);
    els.dzEmpty.hidden = true; els.dzPreview.hidden = false;
    els.analyzeImage.disabled = false;
  }
  els.imgFile.addEventListener('change', () => setImage(els.imgFile.files[0]));
  dragTarget(els.imgDrop, setImage);
  function clearImageInput() {
    if (state.imageUrl) URL.revokeObjectURL(state.imageUrl);
    state.imageFile = null; state.imageUrl = null;
    els.imgPreview.removeAttribute('src'); els.imgFile.value = '';
    els.dzEmpty.hidden = false; els.dzPreview.hidden = true; els.analyzeImage.disabled = true;
  }
  els.clearImage.addEventListener('click', () => { clearImageInput(); setStatus(''); });

  els.analyzeImage.addEventListener('click', async () => {
    if (!state.imageFile) return;
    busy(els.analyzeImage, true); setStatus('');
    let sc = Candor.Ceremony.begin({ title: 'Reading your image', words: ['provenance', 'credentials', 'metadata', 'camera', 'exposure', 'pixels', 'noise', 'spectrum', 'grain', 'dimensions', state.imageFile.name.slice(0, 40)],
      steps: ['Reading the file’s provenance labels', 'Running the experimental pixel tests', 'Weighing the evidence'] });
    try {
      await wait(450); sc.step(1);
      const st = await Candor.Image.probe();
      if (st.available && !st.loaded) { sc.step(1, 'Waking the image detector — the first reading takes a few seconds'); sc.ticking(true); }
      const r = await Candor.Image.analyze(state.imageFile, { deep: !!st.available });
      sc.ticking(false);
      if (r.previewUrl) state.resultUrls.push(r.previewUrl);
      sc.step(2); await wait(400);
      const v = IMG_VERDICT[r.verdict] || { title: '', chip: '' };
      await sc.reveal({ p: r.p == null ? 0 : r.p, show: r.p != null, band: bandOf(r.p == null ? 0 : r.p), title: v.title, chip: v.chip, sub: v.sub });
      renderImage(r, state.imageFile.name);
      await sc.close(); sc = null;
    } catch (e) {
      console.error(e);
      setStatus(e.message || 'Couldn’t read that image. Nothing was saved or sent.');
    } finally {
      if (sc) await sc.close(true);
      busy(els.analyzeImage, false);
    }
  });

  /* ---------- shared result pieces ---------- */
  const fmtBytes = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);

  function careNote(r) {
    const nodes = [];
    const base = h('div', { class: 'care-note' },
      h('div', { class: 'care-icon', 'aria-hidden': 'true' }, icon('M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10Z')),
      h('p', null, h('strong', { text: 'Before you read this: ' }),
        'this is a reading of patterns in a piece of work — not a judgment of a person, their honesty or their ability. HopeNoLie is sometimes wrong, and it is built to be wrong in the direction of trusting people.'));
    nodes.push(base);
    if (r && r.contextShift) {
      const c = r.contextShift, names = { esl: 'English isn’t the writer’s first language', tools: 'edited with grammar or spelling tools', template: 'written to a template or rubric' };
      nodes.push(h('div', { class: 'care-note' },
        h('div', { class: 'care-icon', 'aria-hidden': 'true' }, icon('M12 3v18M5 8h14M7 8l-3 7h6l-3-7Zm10 0-3 7h6l-3-7Z')),
        h('p', null, h('strong', { text: `Your context lowered the score from ${Math.round(c.from * 100)}% to ${Math.round(c.to * 100)}%. ` }),
          `You told HopeNoLie: ${c.keys.map((k) => names[k]).join('; ')}. ${c.keys.includes('esl') ? 'Human essays by non-native English writers score noticeably higher with AI detectors than native writers’ essays (HopeNoLie measured this on 200 essays), so that difference is taken off. ' : ''}${c.keys.some((k) => k !== 'esl') ? 'Grammar tools and templates are corrected for more lightly, because they haven’t been measured yet. ' : ''}The bar for an AI verdict is raised too.`)));
    }
    if (r && r.collapsed) {
      nodes.push(h('div', { class: 'care-note' },
        h('div', { class: 'care-icon', 'aria-hidden': 'true' }, icon('M4 7h16M4 12h10M4 17h6')),
        h('p', null, h('strong', { text: `${r.collapsed.removed} repeated sentence${r.collapsed.removed > 1 ? 's were' : ' was'} set aside. ` }),
          `Repetition makes any text look machine-like to detectors (a phrase pasted 300 times used to score 99% AI), so HopeNoLie keeps one copy of each repeated sentence and reads only what remains: ${r.words} of the ${r.collapsed.originalWords} words. The repeats themselves count neither for nor against AI.`)));
    }
    if (r && r.emotion && r.emotion.sensitive) {
      nodes.push(h('div', { class: 'care-note' },
        h('div', { class: 'care-icon', 'aria-hidden': 'true' }, icon('M12 3 4 6v6c0 4.5 3.4 8.2 8 9 4.6-.8 8-4.5 8-9V6l-8-3Z')),
        h('p', null, h('strong', { text: 'This writing seems to carry real emotional weight. ' }),
          'HopeNoLie has raised the bar for any conclusion and halved the weight of signals that tend to misread writing about grief, illness or trauma — such as a flat, controlled voice or a lack of concrete detail. Whatever this reading says, what was written about matters.')));
    }
    if (r && r.nd) {
      nodes.push(h('div', { class: 'care-note' },
        h('div', { class: 'care-icon', 'aria-hidden': 'true' }, icon('M12 3 4 6v6c0 4.5 3.4 8.2 8 9 4.6-.8 8-4.5 8-9V6l-8-3Z')),
        h('p', null, h('strong', { text: 'You noted that the writer is, or may be, neurodivergent. ' }),
          'The score below has not been changed. HopeNoLie hasn’t been tested on neurodivergent writers yet, so it can’t honestly say how much to adjust. Writing that is very literal, precise, formal, tightly structured or even in tone can look AI-like to detectors, including this one. Treat any AI-leaning result with extra caution, and give drafts, notes and the writer’s own account far more weight than this reading.')));
    }
    if (r && r.emotion && r.emotion.crisis) {
      nodes.push(h('div', { class: 'care-note is-crisis' },
        h('div', { class: 'care-icon', 'aria-hidden': 'true' }, icon('M12 8v5m0 3h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z')),
        h('p', null, h('strong', { text: 'If any of this is weighing on you right now, you deserve support. ' }),
          'In the US you can call or text 988 (Suicide & Crisis Lifeline). Elsewhere, ',
          h('a', { href: 'https://findahelpline.com', target: '_blank', rel: 'noopener noreferrer', text: 'findahelpline.com' }),
          ' lists free, confidential lines in your country.')));
    }
    return nodes;
  }

  function scale(p, show, why) {
    const pct = Math.round(Math.max(0, Math.min(1, p)) * 100);
    const band = !show ? 'none' : pct >= 60 ? 'ai' : pct >= 35 ? 'mid' : 'human';
    const R = 52, C = 2 * Math.PI * R;
    const arc = s('circle', { class: `pg-fg pg-${band}`, cx: 60, cy: 60, r: R, 'stroke-dasharray': C, 'stroke-dashoffset': C });
    const num = h('span', { class: 'pg-num', text: show ? '0' : '—' });
    // With the illumination layer on (js/illumination.js adds .lum to <html>), the dial is counted up once, when the
    // result is revealed. Counting it here as well made two animations race on the same number (it jumped back to 0).
    if (show && !document.documentElement.classList.contains('lum')) setTimeout(() => {
      arc.style.strokeDashoffset = String(C * (1 - pct / 100));
      const t0 = performance.now(), dur = 1300;
      const step = (now) => { const t = Math.min(1, (now - t0) / dur); num.textContent = String(Math.round(pct * (1 - Math.pow(1 - t, 4)))); if (t < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    }, 350);
    const ring = h('div', { class: 'pg-ring', role: 'img', 'aria-label': show ? `AI score ${pct} percent` : 'No score given' },
      s('svg', { viewBox: '0 0 120 120', 'aria-hidden': 'true' }, s('circle', { class: 'pg-bg', cx: 60, cy: 60, r: R }), arc),
      h('div', { class: 'pg-center' }, h('div', { class: 'pg-value' }, num, show ? h('span', { class: 'pg-unit', text: '%' }) : null), h('div', { class: 'pg-label', text: 'AI score' })));
    const legend = h('div', { class: 'pg-legend' },
      h('div', { class: `pg-band ${band === 'human' ? 'is-on' : ''} b-human` }, h('b', { text: '0–34%' }), h('span', { text: 'Mostly human-typical patterns' })),
      h('div', { class: `pg-band ${band === 'mid' ? 'is-on' : ''} b-mid` }, h('b', { text: '35–59%' }), h('span', { text: 'Mixed — where people and models overlap' })),
      h('div', { class: `pg-band ${band === 'ai' ? 'is-on' : ''} b-ai` }, h('b', { text: '60–100%' }), h('span', { text: 'Strongly AI-typical patterns' })),
      h('p', { class: 'scale-caption', text: show ? 'How strongly the text matches AI-typical patterns. A high score is a reason to look closer, not proof of authorship.' : (why || 'Too little text to score honestly.') }));
    return h('div', { class: 'pgauge' }, ring, legend);
  }

  function signalCard(sig) {
    const pct = Math.round(Math.min(1, Math.abs(sig.contribution || 0) / 1.5) * 100);
    const dirWord = sig.dir === 'ai' ? 'AI-associated' : sig.dir === 'human' ? 'Human-associated' : 'Neutral';
    const meter = h('span', { class: 'sig-meter', 'aria-hidden': 'true' }, h('i', { style: { width: `${Math.max(sig.dir === 'neutral' ? 0 : 6, pct)}%` } }));
    return h('details', { class: `signal d-${sig.dir}` },
      h('summary', null,
        h('span', { class: 'sig-bar', 'aria-hidden': 'true' }),
        h('span', null, h('div', { class: 'sig-title', text: sig.title }), h('div', { class: 'sig-value', text: sig.value })),
        h('span', { class: 'sig-weight' }, h('span', { text: sig.dir === 'neutral' ? 'no influence' : `${dirWord} · influence` }), meter)),
      h('div', { class: 'sig-body' },
        h('p', { text: sig.explain }),
        sig.typical ? h('p', { class: 'sig-typical', text: `Typical ranges — ${sig.typical}` }) : null,
        sig.examples && sig.examples.length ? h('div', { class: 'sig-examples' }, sig.examples.map((x) => h('span', { title: x, text: x }))) : null,
        sig.caveat ? h('p', { class: 'sig-caveat' }, h('b', { text: 'Who else writes this way: ' }), sig.caveat) : null));
  }

  function signalGroups(signals) {
    const ai = signals.filter((x) => x.dir === 'ai').sort((a, b) => b.contribution - a.contribution);
    const hu = signals.filter((x) => x.dir === 'human').sort((a, b) => a.contribution - b.contribution);
    const ne = signals.filter((x) => x.dir === 'neutral');
    const out = h('div', { class: 'signals' });
    if (ai.length) out.append(h('p', { class: 'group-label', text: `Patterns associated with AI (${ai.length})` }), ...ai.map(signalCard));
    if (hu.length) out.append(h('p', { class: 'group-label', text: `Patterns associated with people (${hu.length})` }), ...hu.map(signalCard));
    if (ne.length) out.append(h('p', { class: 'group-label', text: `Measured, but not meaningful here (${ne.length})` }), ...ne.map(signalCard));
    if (!signals.length) out.append(h('p', { class: 'muted', text: 'No measurable signals — usually because the text is short.' }));
    return out;
  }

  function balance(signals) {
    const li = (arr, empty) => (arr.length ? arr.map((x) => h('li', { text: x.title })) : [h('li', { class: 'empty', text: empty })]);
    const ai = signals.filter((x) => x.dir === 'ai' && x.strength > 0.05);
    const hu = signals.filter((x) => x.dir === 'human' && x.strength > 0.05);
    return h('div', { class: 'balance' },
      h('div', { class: 'balance-col balance-human' }, h('h4', { text: 'Leaning human' }), h('ul', null, li(hu, 'Nothing distinctive — which is normal'))),
      h('div', { class: 'balance-col balance-ai' }, h('h4', { text: 'Leaning AI' }), h('ul', null, li(ai, 'Nothing distinctive'))));
  }

  function resultActions(reportName) {
    const R = 9, C = 2 * Math.PI * R;
    const ring = s('svg', { class: 'erase-ring', viewBox: '0 0 24 24', 'aria-hidden': 'true' },
      s('circle', { class: 'bg', cx: 12, cy: 12, r: R }), s('circle', { class: 'fg', cx: 12, cy: 12, r: R, 'stroke-dasharray': C, 'stroke-dashoffset': 0 }));
    const label = h('span', { text: '' });
    const bar = h('div', { class: 'card result-actions' },
      h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => downloadReport(reportName) }, icon('M12 4v12m0 0-4-4m4 4 4-4M5 20h14', 16), 'Download report'),
      h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: savePdf }, icon('M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6', 16), 'Save PDF report'),
      h('button', { type: 'button', class: 'btn btn-primary btn-sm', onclick: () => forget(true) }, icon('M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3', 16), h('span', { text: 'Forget everything now' })),
      h('span', { class: 'erase-timer', title: 'Results erase themselves automatically' }, ring, label));
    startEraseTimer(label, ring.querySelector('.fg'), C);
    return bar;
  }

  // A beautiful PDF of the current result: js/report.js builds a print-only page, the browser's "Save as PDF" writes it.
  function savePdf() {
    if (!state.lastResult || !Candor.Report) return;
    toast('In the print window, choose “Save as PDF” as the destination.');
    setTimeout(() => Candor.Report.print(state.lastResult), 350);
  }

  function startEraseTimer(label, fg, C) {
    clearInterval(state.eraseTimer);
    state.eraseLeft = ERASE_SECONDS;
    const tick = () => {
      const m = Math.floor(state.eraseLeft / 60), sec = String(state.eraseLeft % 60).padStart(2, '0');
      label.textContent = `auto-erase in ${m}:${sec}`;
      fg.setAttribute('stroke-dashoffset', String(C * (1 - state.eraseLeft / ERASE_SECONDS)));
      if (state.eraseLeft-- <= 0) forget(false);
    };
    tick();
    state.eraseTimer = setInterval(tick, 1000);
  }

  function forget(manual) {
    clearInterval(state.eraseTimer); state.eraseTimer = null;
    state.resultUrls.forEach((u) => URL.revokeObjectURL(u)); state.resultUrls = [];
    els.results.replaceChildren(); els.results.hidden = true;
    els.text.value = ''; updateCount();
    clearImageInput();
    state.lastReport = ''; state.lastResult = null;
    setStatus('');
    toast(manual ? 'Forgotten. Text, image and results cleared from this tab.' : 'Results auto-erased after 10 minutes.');
    if (manual) document.getElementById('analyze').scrollIntoView({ behavior: 'smooth' });
  }

  function downloadReport(name) {
    if (!state.lastReport) return;
    const blob = new Blob([state.lastReport], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast('Report saved to your device — HopeNoLie kept no copy');
  }

  function show(nodes) {
    els.results.replaceChildren(...nodes.flat().filter(Boolean));
    els.results.hidden = false;
    els.results.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => els.results.focus({ preventScroll: true }), 500);
  }

  /* ---------- TEXT results ---------- */
  const TEXT_VERDICT = {
    short: { chip: 'Too short to read', cls: 'v-short', title: 'Not enough here to say anything responsible', sub: 'Under about 120 words, the patterns HopeNoLie reads are mostly noise. Rather than guess, it won’t give a verdict. A longer passage, ideally 300 words or more, gives a fairer reading.' },
    human: { chip: 'Human-typical', cls: 'v-human', title: 'Reads as human-typical', sub: 'HopeNoLie found patterns typical of people writing, and very few associated with AI. No tool can prove authorship, but nothing here suggests a problem.' },
    verse: { chip: 'Poetry — no verdict', cls: 'v-short', title: 'Poetry can’t be judged reliably', sub: 'This looks like poetry or verse. HopeNoLie’s detectors were tested on many AI-written poems but almost no human ones, and short lines and emotional language fool them in both directions: real poems get flagged as AI and AI poems pass as human. Rather than show a number it can’t stand behind, it gives no verdict.' },
    limited: { chip: 'No score without the Deep check', cls: 'v-short', title: 'No score: this demo doesn’t include the Deep check', sub: 'The Deep check (trained detectors) isn’t part of this website demo, so this reading only had HopeNoLie’s writing-pattern rules. On their own those misjudge abstract and philosophical writing: they put half of a set of passages from Pascal’s Pensées above 50% AI, and wrongly flagged many emails and essays by non-native English writers. So no percentage or AI verdict is shown. The signals below are still listed for reference.' },
    brief: { chip: 'Too short for an AI verdict', cls: 'v-short', title: 'Too short to call AI-written', sub: 'Some detectors read this as AI-like, but under 150 words they are easily fooled, above all by short essays from non-native English writers, which they wrongly flagged about 1 time in 6 in testing. HopeNoLie only gives an AI verdict on longer text, so this gets no score. A longer sample of the same person’s writing would give a fairer reading.' },
    repetitive: { chip: 'Repeated text — no verdict', cls: 'v-short', title: 'Too repetitive to judge, even after setting repeats aside', sub: 'HopeNoLie set aside repeated sentences, but what remains still repeats the same words over and over in slightly different forms. Repetition makes text look machine-like to every detector, so rather than risk calling repetitive human writing AI, no percentage is given.' },
    split: { chip: 'Detectors disagree', cls: 'v-short', title: 'The detectors disagree — so no verdict', sub: 'Some of HopeNoLie’s detectors read this as clearly human while others read it as AI. A split this sharp usually means the writing is unlike what they were trained on (personal, creative or unusual writing), and any single percentage would be misleading. Each detector’s vote is listed below.' },
    inconclusive: { chip: 'Inconclusive', cls: 'v-inconclusive', title: 'Inconclusive — and that’s an honest answer', sub: 'The signals are mixed or too faint to mean much. This is where most real writing lands, by people and models alike. It is not a suspicion, and it shouldn’t be treated as one.' },
    leaning: { chip: 'Some AI-associated patterns', cls: 'v-leaning', title: 'Some AI-associated patterns — not enough to conclude', sub: 'A couple of independent kinds of evidence point toward AI-typical writing. Many people write this way, especially formally, to a template, or after using editing tools. Read the reasons below before drawing any conclusion.' },
    notable: { chip: 'Many AI-associated patterns', cls: 'v-notable', title: 'Many AI-associated patterns', sub: 'Several independent detectors agree strongly. That makes this worth a curious, respectful conversation. It is still not proof that a person didn’t write it, and it says nothing about anyone’s character. Text a person wrote and then ran through ChatGPT or a rewriting tool to “fix the grammar” often lands here too.' },
  };

  function renderText(r) {
    const v = TEXT_VERDICT[r.verdict];
    const fairnessLabels = { esl: 'non-native English', tools: 'editing tools', template: 'template/rubric' };
    const verdictCard = h('div', { class: 'card verdict' },
      h('div', { class: 'verdict-top' },
        h('div', null,
          h('span', { class: `chip ${v.cls}`, text: v.chip }),
          h('h2', { text: v.title }),
          h('p', { class: 'verdict-sub', text: v.sub })),
        h('dl', { class: 'meta-list' },
          h('dt', { text: 'Mode' }), h('dd', { text: r.mode === 'strict' ? 'Strict' : 'Gentle' }),
          h('dt', { text: r.deep ? 'Deep check' : 'Trained model' }), h('dd', { text: r.deep ? (NO_SCORE.has(r.verdict) ? 'no score given — see each detector’s vote below' : `${Math.round(r.deep.p * 100)}% AI · detectors + rules`) : r.model ? `${Math.round(r.model.pAI * 100)}% AI` : 'not used' }),
          h('dt', { text: 'Read as' }), h('dd', { text: `${r.genreLabel}${r.genreWasAuto ? ' (detected)' : ''}` }),
          h('dt', { text: 'Length' }), h('dd', { text: `${r.words.toLocaleString()} words · ${r.sentences} sentences` }),
          h('dt', { text: 'Fairness context' }), h('dd', { text: (r.fairness.map((k) => fairnessLabels[k]).concat(r.nd ? ['neurodivergent writer (note only)'] : [])).join(', ') || 'none given' }),
          h('dt', { text: 'Emotional context' }), h('dd', { text: r.emotion.sensitive ? 'sensitive — extra caution' : 'ordinary' }),
          h('dt', { text: 'HopeNoLie’s confidence in itself' }), h('dd', { text: r.selfConfidence }))),
      scale(r.p, !NO_SCORE.has(r.verdict), { repetitive: 'No score: repeated text fools every detector.', verse: 'Poetry and verse get no score: the detectors can’t judge it fairly.', split: 'No score: the detectors split sharply, so one number would mislead.', brief: 'No score: too short for the detectors to be trusted.', limited: 'No score: without the Deep check, the number isn’t reliable enough to show.' }[r.verdict]),
      !NO_SCORE.has(r.verdict) ? balance(r.signals) : null);

    const signalsCard = h('div', { class: 'card panel-card' },
      h('h3', { text: 'Why HopeNoLie reads it this way' }),
      h('p', { class: 'panel-sub', text: 'Every signal it measured, what it means, and who else legitimately writes like this. Open any row for details.' }),
      signalGroups(r.signals));

    const note = r.modelNote ? h('p', { class: 'honest-note', text: r.modelNote }) : null;
    show([careNote(r), note, verdictCard, signalsCard, emotionCard(r), readingCard(r), guidance(r), resultActions('hopenolie-reading.txt')]);
    state.lastReport = textReport(r, v);
    state.lastResult = { type: 'text', r, v, text: r.text, noScore: NO_SCORE.has(r.verdict),
      why: { repetitive: 'No score: repeated text fools every detector.', verse: 'Poetry and verse get no score: the detectors can’t judge it fairly.', split: 'No score: the detectors split sharply, so one number would mislead.', brief: 'No score: too short for the detectors to be trusted.', limited: 'No score: without the Deep check, the number isn’t reliable enough to show.', short: 'Too short to score honestly.' }[r.verdict] };
  }

  function emotionCard(r) {
    const e = r.emotion;
    const notes = [];
    if (e.emoHits < 6) notes.push('There are few explicit emotion words here, so the emotional arc carries little weight. That’s normal for analytical writing.');
    if (e.clicheHits.length) notes.push(`${e.clicheHits.length} stock emotional phrase${e.clicheHits.length > 1 ? 's' : ''} found: feelings named in familiar ways rather than shown through particular detail.`);
    if (e.ambivalent.length) notes.push(`${e.ambivalent.length} sentence${e.ambivalent.length > 1 ? 's hold' : ' holds'} opposing feelings at once — a pattern more typical of personal writing.`);
    if (e.sensitive) notes.push(`Sensitive themes noticed (${e.sensitiveTerms.slice(0, 4).join(', ')}). Signals that misread restrained or painful writing were down-weighted, and the bar for any conclusion was raised.`);
    if (!notes.length) notes.push('Nothing unusual in how feeling moves through this text.');

    return h('div', { class: 'card panel-card' },
      h('h3', { text: 'Emotional context' }),
      h('p', { class: 'panel-sub', text: 'HopeNoLie reads how feeling moves through the writing, not just which words appear. Each point below is one sentence, positive above the line and negative below.' }),
      arcChart(e.arc),
      h('div', { class: 'emo-facts' },
        h('div', { class: 'emo-fact' }, h('b', { text: String(e.emoHits) }), h('span', { text: 'emotion words' })),
        h('div', { class: 'emo-fact' }, h('b', { text: String(e.changes) }), h('span', { text: 'mood reversals' })),
        h('div', { class: 'emo-fact' }, h('b', { text: String(e.clicheHits.length) }), h('span', { text: 'stock emotional phrases' })),
        h('div', { class: 'emo-fact' }, h('b', { text: String(e.ambivalent.length) }), h('span', { text: 'mixed-feeling sentences' }))),
      h('ul', { class: 'emo-notes' }, notes.map((n) => h('li', { text: n }))));
  }

  let arcId = 0;
  function arcChart(arc) {
    const W = 640, H = 150, mid = H / 2, pad = 8;
    const n = arc.length;
    const box = h('div', { class: 'arc-wrap arc' });
    if (n < 3) { box.append(h('p', { class: 'muted', text: 'Too few sentences to draw an emotional arc.' })); return box; }
    const max = Math.max(0.8, ...arc.map(Math.abs));
    const pts = arc.map((v, i) => [pad + (i / (n - 1)) * (W - 2 * pad), mid - (v / max) * (mid - 12)]);
    const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    const area = `${line} L${pts[n - 1][0].toFixed(1)},${mid} L${pts[0][0].toFixed(1)},${mid} Z`;
    const id = `arc${++arcId}`;
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': 'Emotional arc across the text' },
      s('defs', null,
        s('clipPath', { id: `${id}p` }, s('rect', { x: 0, y: 0, width: W, height: mid })),
        s('clipPath', { id: `${id}n` }, s('rect', { x: 0, y: mid, width: W, height: mid }))),
      s('path', { class: 'area-pos', d: area, 'clip-path': `url(#${id}p)` }),
      s('path', { class: 'area-neg', d: area, 'clip-path': `url(#${id}n)` }),
      s('line', { class: 'zero', x1: 0, x2: W, y1: mid, y2: mid }),
      s('path', { class: 'line', d: line, 'vector-effect': 'non-scaling-stroke' }));
    box.append(svg, h('div', { class: 'arc-legend' }, h('span', { text: 'Beginning' }), h('span', { text: 'warmer ↑ · ↓ heavier' }), h('span', { text: 'End' })));
    return box;
  }

  function readingCard(r) {
    const doc = h('div', { class: 'doc', tabindex: '0', 'aria-label': 'Your text with highlighted sentences' });
    const why = h('aside', { class: 'why', 'aria-live': 'polite' });
    const idle = () => why.replaceChildren(h('h4', { text: 'Sentence notes' }), h('p', { class: 'muted', text: 'Hover over, tap, or tab to a highlighted sentence to see exactly what HopeNoLie noticed in it.' }));
    idle();
    let pos = 0, active = null;
    const marked = r.marks.filter((m) => m.length).length;
    r.segments.forEach((seg, i) => {
      if (seg.start > pos) doc.append(document.createTextNode(r.text.slice(pos, seg.start)));
      const m = r.marks[i];
      const kinds = new Set(m.map((x) => x.kind));
      const cls = !m.length ? '' : kinds.size > 1 ? 'm-mixed' : kinds.has('ai') ? 'm-ai' : 'm-human';
      const span = h('span', { class: `s ${cls}`, text: seg.text });
      if (m.length) {
        span.tabIndex = 0;
        span.setAttribute('title', m.map((x) => x.label).join('\n'));
        const showWhy = () => {
          if (active) active.classList.remove('is-on');
          active = span; span.classList.add('is-on');
          why.replaceChildren(
            h('h4', { text: `Sentence ${i + 1}` }),
            h('ul', null, m.map((x) => h('li', { class: `k-${x.kind}`, text: x.label }))),
            h('p', { class: 'why-quote', text: `“${seg.text.length > 220 ? seg.text.slice(0, 220) + '…' : seg.text}”` }),
            h('p', { class: 'muted small', text: 'A single sentence is never evidence by itself. These marks only matter as part of an overall pattern.' }));
        };
        span.addEventListener('mouseenter', showWhy);
        span.addEventListener('focus', showWhy);
        span.addEventListener('click', showWhy);
      }
      doc.append(span);
      pos = seg.end;
    });
    if (pos < r.text.length) doc.append(document.createTextNode(r.text.slice(pos)));

    return h('div', { class: 'card panel-card' },
      h('h3', { text: 'Your text, annotated' }),
      h('p', { class: 'panel-sub', text: `${marked} of ${r.segments.length} sentences have a note. Highlights show where a pattern appeared — not which sentences were “written by AI”.` }),
      h('div', { class: 'legend' },
        h('span', null, h('i', { class: 'l-ai' }), 'AI-associated pattern'),
        h('span', null, h('i', { class: 'l-human' }), 'Human-associated pattern')),
      h('div', { class: 'reading' }, doc, why));
  }

  function guidance(r) {
    const writer = [
      'If you wrote this yourself, this reading doesn’t change that. Patterns are shared by people and models.',
      'Your drafts, notes and version history are much stronger evidence than any detector.',
      r.fairness.length ? 'You told HopeNoLie about your context, and it adjusted. Other tools may not, so it’s fair to ask them.' : 'If English isn’t your first language, or you used grammar tools or a strict template, tick those boxes above and read again. It changes the weighting.',
      'Feeling upset at being doubted is a normal, human reaction. It is not a sign of anything.',
    ];
    const reviewer = [
      'Use this to start a conversation, never to make a decision.',
      'Ask the writer to talk you through their choices and process.',
      'Compare with their own earlier writing, not with a statistical norm.',
      r.verdict === 'notable' || r.verdict === 'leaning' ? 'Look at which signals fired. Ones marked with “who else writes this way” might apply to this writer.' : 'An inconclusive or human-typical reading is not a hint to look harder.',
    ];
    return h('div', { class: 'guide' },
      h('div', { class: 'card' }, h('h4', { text: 'If this is your writing' }), h('ul', null, writer.map((t) => h('li', { text: t })))),
      h('div', { class: 'card' }, h('h4', { text: 'If you’re reviewing someone else’s' }), h('ul', null, reviewer.map((t) => h('li', { text: t })))));
  }

  function textReport(r, v) {
    const L = [];
    L.push('HOPENOLIE READING — generated locally on your device; no copy was kept', '='.repeat(64), '');
    L.push(`AI score: ${Math.round(r.p * 100)}%  (${r.mode === 'strict' ? 'Strict' : 'Gentle'} mode)`);
    L.push(`Result: ${v.title}`, v.sub, '');
    if (r.deep) {
      L.push(`Deep check (4 detectors + rules, on this computer): ${Math.round(r.deep.p * 100)}% AI`);
      Object.values(r.deep.models).forEach((m) => L.push(`   ${m.label}: ${Math.round(m.pAI * 100)}% AI`));
    } else L.push(`Trained model (Fakespot RoBERTa, on-device): ${r.model ? Math.round(r.model.pAI * 100) + '% AI' : 'not used'}`);
    L.push(`Read as: ${r.genreLabel}${r.genreWasAuto ? ' (detected)' : ''}`);
    L.push(`Length: ${r.words} words, ${r.sentences} sentences`);
    L.push(`Fairness context: ${r.fairness.length ? r.fairness.join(', ') : 'none given'}`);
    if (r.nd) L.push('Writer noted as neurodivergent (or possibly): score NOT adjusted; detectors can misread literal, structured or even-toned writing, so read any AI-leaning result with extra caution.');
    L.push(`Emotional context: ${r.emotion.sensitive ? 'sensitive (extra caution applied)' : 'ordinary'}`);
    L.push(`HopeNoLie's confidence in its own reading: ${r.selfConfidence}`, '');
    L.push('IMPORTANT: This is a heuristic reading of patterns, not a determination of authorship.');
    L.push('It must never be used as the sole basis for any academic, professional or legal decision.', '');
    const sec = (title, list) => {
      if (!list.length) return;
      L.push(title, '-'.repeat(title.length));
      list.forEach((x) => {
        L.push(`• ${x.title} — ${x.value}`);
        L.push(`  ${x.explain}`);
        if (x.caveat) L.push(`  Who else writes this way: ${x.caveat}`);
        if (x.examples && x.examples.length) L.push(`  Examples: ${x.examples.slice(0, 5).join(' | ')}`);
        L.push('');
      });
    };
    sec('Patterns associated with AI', r.signals.filter((x) => x.dir === 'ai'));
    sec('Patterns associated with people', r.signals.filter((x) => x.dir === 'human'));
    L.push('Questions worth asking any detector: Does it explain itself? What is its false-positive rate on writers like this one? Can it say "I don\'t know"?');
    return L.join('\n');
  }

  /* ---------- IMAGE results ---------- */
  const IMG_VERDICT = {
    'declared-ai': { chip: 'Provenance label found', cls: 'v-declared', title: 'This file says it was made with AI', sub: 'The image carries a label written by the software that created it. That is a declaration, not a guess, so it is the strongest evidence available. Labels can still be copied onto other images, and a few tools add them for small edits.' },
    'declared-composite': { chip: 'AI-assisted edit declared', cls: 'v-composite', title: 'This file says it was edited with AI', sub: 'Its metadata records a generative edit, such as Generative Fill. Most often that means a real image with part of it changed, not a wholly generated picture.' },
    camera: { chip: 'Camera provenance', cls: 'v-human', title: 'Consistent with a camera photograph', sub: 'Camera and exposure data are present, no AI labels were found, and nothing else points clearly to AI generation. Metadata can be faked, so this supports a photo but can’t prove it.' },
    'detector-strong': { chip: 'AI-generated', cls: 'v-notable', title: 'This image is AI-generated', sub: 'The trained detector found strong AI-generation traces at every size it read this image — far past a line that none of the 2,328 real photos and human artworks it was tested on ever reached. AI images from 19 recent generators reached this level; real images did not. Unless its maker can show the original camera file or the work in progress, treat this image as AI-made.' },
    'detector-notable': { chip: 'Likely AI-generated', cls: 'v-notable', title: 'This image is very likely AI-generated', sub: 'The trained detector found AI-generation traces at every size it read this image, past a line that none of the 2,328 real photos and human artworks it was tested on ever reached. The original camera file, RAW file or work-in-progress files are the only thing that should outweigh this reading.' },
    conflict: { chip: 'Conflicting evidence', cls: 'v-leaning', title: 'Conflicting evidence: AI-like pixels, but camera data', sub: 'The trained detector reads the pixels as AI-like, but the file carries camera and exposure data. Either the metadata was copied onto a generated image, or this real photo was processed in a way that fools the detector. HopeNoLie won’t call it either way.' },
    'detector-clear': { chip: 'Human', cls: 'v-human', title: 'This image reads as human-made', sub: 'The trained detector found no AI-generation traces at any size it read this image, so HopeNoLie scores it 0% AI. Most real photos and human artworks land here: 70% of the 2,328 tested did. It is not a guarantee: about 2 in 100 AI images tested (about 6 in 100 after WhatsApp or Instagram compression) also scored this low.' },
    'detector-leaning': { chip: 'Some AI-like traces', cls: 'v-leaning', title: 'Some AI-like traces — not enough to conclude', sub: 'The trained detector leans toward AI here, but not past its verdict line. In testing, about 1 in 400 real or human-made images landed in this zone, and about 1 in 8 AI images did. Treat it as a reason to ask where the image came from, never as a finding.' },
    artwork: { chip: 'Artwork — no detector verdict', cls: 'v-short', title: 'Artwork can’t be judged fairly by pixels', sub: 'This looks like an illustration, painting, drawing or render. In testing, the detector rated real human artwork — professional game art, hand-drawn anime frames, clip art — as AI-like as genuine AI images. So for artwork HopeNoLie gives no AI verdict from pixels. Only a provenance label (which it looked for) can say an artwork is AI-made. Process evidence, such as sketches, layers or timelapses, is what really settles it.' },
    document: { chip: 'Screenshot or document — no verdict', cls: 'v-short', title: 'Screenshots and documents can’t be judged by pixels', sub: 'This looks like a screenshot, scanned page or graphic. These are flat, clean and sharp-edged in ways that fool AI-image detectors, so HopeNoLie gives no verdict from pixels here. Provenance labels were still checked.' },
    small: { chip: 'Too small to judge', cls: 'v-short', title: 'Too small to judge fairly', sub: 'Below about 256 pixels on the short side, too little detail survives for the detector to be trusted, in either direction. A larger original would give a fairer reading.' },
    limited: { chip: 'Metadata only', cls: 'v-short', title: 'No AI verdict without the image Deep check', sub: 'The trained image detector isn’t part of this website demo, so HopeNoLie only read the file’s labels and ran its experimental pixel tests. Those tests alone can’t tell an AI image from a real one, so no score is given.' },
    inconclusive: { chip: 'Inconclusive', cls: 'v-inconclusive', title: 'Inconclusive — the honest answer for many images', sub: 'There are no provenance labels, and the trained detector’s reading sits between its AI and human-typical lines. That’s common for heavily compressed social-media copies, screenshots and unusual artwork. It is not a suspicion.' },
  };

  function imgTestLine(r) {
    const pc = (x) => `${Math.round(x * 100)}%`;
    const t = r.deep.judge.report;
    const kind = r.deep.kind === 'photo' ? 'Read as a photograph.' : r.deep.kind === 'art' ? 'Read as artwork (illustration, painting, render or drawing).' : 'Read as a screenshot, document or graphic.';
    return `${kind} The AI line is set above every one of the ${t.n_human_all.toLocaleString()} real photos and human-made images HopeNoLie was tested on. On a held-out test it gave an AI verdict to ${t.false_flags || 'none'} of ${t.n_human.toLocaleString()} human images, and to ${pc(t.catch_rate_photo)} of AI photos and ${pc(t.catch_rate_art)} of AI artwork from 19 recent generators (fewer after WhatsApp or Instagram). It is tuned to miss AI images rather than accuse a person.`;
  }

  function renderImage(r, name) {
    const v = IMG_VERDICT[r.verdict];
    const ex = r.exif;
    const verdictCard = h('div', { class: 'card verdict' },
      h('div', { class: 'verdict-top' },
        h('div', null, h('span', { class: `chip ${v.cls}`, text: v.chip }), h('h2', { text: v.title }), h('p', { class: 'verdict-sub', text: v.sub })),
        h('dl', { class: 'meta-list' },
          h('dt', { text: 'Format' }), h('dd', { text: r.format }),
          h('dt', { text: 'Size' }), h('dd', { text: r.width ? `${r.width} × ${r.height} · ${fmtBytes(r.bytes)}` : fmtBytes(r.bytes) }),
          h('dt', { text: 'Content Credentials' }), h('dd', { text: r.c2pa ? 'present' : 'none found' }),
          h('dt', { text: 'Camera data' }), h('dd', { text: ex.Make || ex.Model ? 'present' : 'none found' }),
          h('dt', { text: 'Trained detector' }), h('dd', { text: r.deep ? (r.p != null ? `${Math.round(r.p * 100)}% AI · ${r.deep.views} crops, ${Object.keys(r.deep.scales).length} scale${Object.keys(r.deep.scales).length > 1 ? 's' : ''}` : ({ small: 'no score: image too small', art: 'not used for artwork in Gentle mode', document: 'not used for screenshots in Gentle mode', leaning: 'below its verdict line', unclear: 'between its lines' }[r.deep.judge.band] || 'no score')) : r.deepError ? 'couldn’t run on this file' : 'not available' }))),
      scale(r.p == null ? 0 : r.p, r.p != null, { artwork: 'No score: pixel detectors misjudge artwork, so no number is shown.', document: 'No score: pixel detectors misjudge screenshots and documents.', 'detector-leaning': 'No score: below the line where a number would mean something.', small: 'No score: too small for the detector to be trusted.', limited: 'No score: without the trained detector, the pixel tests aren’t reliable enough to show a number.', inconclusive: 'No score: the detector’s reading falls between its lines, so a number would mislead.' }[r.verdict]),
      r.deep && r.deep.test_report ? h('p', { class: 'panel-sub', text: imgTestLine(r) }) : null);

    const frame = h('div', { class: 'img-frame' }, r.previewUrl ? h('img', { src: r.previewUrl, alt: `Analysed image: ${name}` }) : h('p', { class: 'muted', text: 'Your browser can’t display this format, but its metadata was read.' }));
    const specBox = h('div', { class: 'spectrum-wrap' });
    if (r.spectrum) {
      specBox.append(spectrumCanvas(r.spectrum), h('p', { text: `Noise spectrum of the centre 256 × 256 pixels. Isolated bright dots (circled) are periodic patterns${r.spectrum.peaks.length ? ` — ${r.spectrum.peaks.length} found` : ''}. A smooth glow is normal.` }));
    } else specBox.append(h('p', { text: 'Image too small (or too large) for the spectrum test.' }));

    const kvRows = [
      ['Camera', [ex.Make, ex.Model].filter(Boolean).join(' ')],
      ['Lens', ex.LensModel],
      ['Exposure', [ex.ExposureTime ? `1/${Math.round(1 / ex.ExposureTime)} s` : '', ex.FNumber ? `f/${(+ex.FNumber).toFixed(1)}` : '', ex.ISO ? `ISO ${ex.ISO}` : ''].filter(Boolean).join(' · ')],
      ['Captured', ex.DateTimeOriginal || ex.DateTime],
      ['Software', ex.Software],
      ['Location data', ex.GPS ? 'present (not displayed, for your privacy)' : ''],
      ['Noise floor', r.noise ? `${r.noise.floor.toFixed(2)} grey levels` : ''],
      ['Compression', r.bpp ? `${r.bpp.toFixed(2)} bits per pixel` : ''],
    ].filter(([, val]) => val);
    const metaCard = h('div', { class: 'card panel-card' },
      h('h3', { text: 'What the file says about itself' }),
      h('p', { class: 'panel-sub', text: 'Read directly from the file’s metadata, on your device.' }),
      kvRows.length ? h('dl', { class: 'kv' }, kvRows.map(([k, val]) => [h('dt', { text: k }), h('dd', { text: String(val) })])) : h('p', { class: 'muted', text: 'No camera or software metadata. That’s common: most apps and social networks strip it, so this means nothing on its own.' }),
      r.texts.length ? h('details', { class: 'raw-meta' }, h('summary', { text: `Embedded text fields (${r.texts.length})` }), h('pre', { text: r.texts.map((t) => `[${t.source}] ${t.key}\n${t.value}`).join('\n\n') })) : null);

    const signalsCard = h('div', { class: 'card panel-card' },
      h('h3', { text: 'Why HopeNoLie reads it this way' }),
      h('p', { class: 'panel-sub', text: 'Provenance labels are the strongest evidence, then the trained detector. The small pixel tests are experimental and never decide the verdict. Open any row for details.' }),
      signalGroups(r.signals));

    const guide = h('div', { class: 'guide' },
      h('div', { class: 'card' }, h('h4', { text: 'If you made this image' }), h('ul', null,
        ['Your working files (layers, sketches, RAW files, timelapses) are far stronger evidence than any detector.',
          'Exporting through apps, or posting to social media, strips the metadata that proves a photo is real. That isn’t your fault.',
          'Consider publishing with Content Credentials (C2PA). It lets others verify your work’s history.'].map((t) => h('li', { text: t })))),
      h('div', { class: 'card' }, h('h4', { text: 'If you’re judging someone else’s' }), h('ul', null,
        ['Never accuse an artist on the strength of a detector, this one included.',
          'Ask for process evidence: work-in-progress files, sketches, the original RAW file.',
          'Digital painters, 3D artists and photographers who edit heavily are often wrongly flagged by pixel-based tools.'].map((t) => h('li', { text: t })))));

    show([careNote(null), verdictCard, h('div', { class: 'img-grid' }, frame, specBox), signalsCard, metaCard, guide, resultActions('hopenolie-image-reading.txt')]);

    const L = ['HOPENOLIE IMAGE READING — generated locally; no copy was kept', '='.repeat(60), '', `AI score: ${r.p == null ? 'none given' : Math.round(r.p * 100) + '%'}`, `Result: ${v.title}`, v.sub, '',
      `File: ${name} · ${r.format} · ${r.width}×${r.height} · ${fmtBytes(r.bytes)}`, `Content Credentials: ${r.c2pa ? 'present' : 'none found'}`, ''];
    r.signals.forEach((x) => { L.push(`• [${x.dir}] ${x.title} — ${x.value}`, `  ${x.explain}`); if (x.caveat) L.push(`  Caveat: ${x.caveat}`); L.push(''); });
    if (r.deep && r.deep.test_report) L.push(imgTestLine(r));
    L.push('AI image detection makes mistakes. Never use this as the sole basis for any decision about a person.');
    state.lastReport = L.join('\n');
    state.lastResult = { type: 'image', r, v, name, testLine: r.deep && r.deep.judge ? imgTestLine(r) : null,
      why: { small: 'No score: too small for the detector to be trusted.', limited: 'No score: without the trained detector, the pixel tests aren’t reliable enough to show a number.' }[r.verdict] };
  }

  function spectrumCanvas(spec) {
    const { mag, N, peaks } = spec;
    const c = h('canvas', { width: N, height: N, role: 'img', 'aria-label': `Frequency spectrum with ${peaks.length} highlighted peaks` });
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(N, N);
    const h2 = N / 2;
    let lo = Infinity, hi = -Infinity;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      if (Math.hypot(x - h2, y - h2) < 6) continue;
      const v = mag[y * N + x]; if (v < lo) lo = v; if (v > hi) hi = v;
    }
    const stops = [[13, 11, 20], [52, 40, 120], [122, 108, 240], [240, 150, 90], [255, 236, 200]];
    for (let i = 0; i < N * N; i++) {
      const t = Math.max(0, Math.min(1, (mag[i] - lo) / (hi - lo || 1))) ** 1.4;
      const f = t * (stops.length - 1), k = Math.min(stops.length - 2, Math.floor(f)), u = f - k;
      const a = stops[k], b = stops[k + 1];
      img.data[i * 4] = a[0] + (b[0] - a[0]) * u;
      img.data[i * 4 + 1] = a[1] + (b[1] - a[1]) * u;
      img.data[i * 4 + 2] = a[2] + (b[2] - a[2]) * u;
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    ctx.strokeStyle = 'rgba(255, 200, 120, 0.95)'; ctx.lineWidth = 1.2;
    for (const p of peaks) for (const [x, y] of [[p.x, p.y], [N - p.x, N - p.y]]) { ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.stroke(); }
    return c;
  }

  /* ---------- page lifecycle: leave nothing behind ---------- */
  window.addEventListener('pagehide', () => {
    state.resultUrls.forEach((u) => URL.revokeObjectURL(u));
    if (state.imageUrl) URL.revokeObjectURL(state.imageUrl);
  });

  updateCount();

  const SAMPLE_AI = `In today's fast-paced world, the role of technology in education has become more important than ever. It's important to note that digital tools are not just a convenience — they are a fundamental part of how students learn, grow, and connect. As we delve into this topic, we will explore the multifaceted ways in which technology shapes the modern classroom.

Firstly, technology fosters a sense of collaboration among students. Platforms such as shared documents and discussion boards allow learners to work together seamlessly, regardless of their location. This not only enhances engagement but also helps students develop crucial teamwork skills that will serve them throughout their lives.

Moreover, digital tools provide access to a rich tapestry of resources. Students can explore diverse perspectives, access up-to-date information, and engage with interactive content. This comprehensive access plays a pivotal role in fostering curiosity and deepening understanding of complex subjects.

Furthermore, technology allows educators to personalize learning experiences. Adaptive software can identify each student's strengths and weaknesses, tailoring lessons to meet individual needs. This ensures that every learner has the opportunity to thrive, regardless of their starting point.

However, it is crucial to navigate the complexities of digital learning thoughtfully. Concerns about screen time, data privacy, and equity must be addressed. Not every student has equal access to devices and reliable internet, and this digital divide can exacerbate existing inequalities.

In conclusion, technology serves as a powerful testament to human ingenuity and its potential to transform education. By embracing these tools while remaining mindful of their challenges, we can unlock the full potential of every student. Ultimately, the journey toward a more connected and inclusive classroom is one we must take together.`;
})();
