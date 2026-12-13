'use strict';
/*
 * HopeNoLie: neurodivergent-writer self-screeners (ASRS v1.1, AQ-10).
 * Answers exist only in this tab's form controls. Nothing is stored or sent,
 * and the forms are reset whenever the page is shown or left.
 * DOM is built with createElement/textContent only (Trusted Types enforced).
 */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return el;
  }

  /* ---------- theme (same behaviour as the reader page) ---------- */
  const root = document.documentElement;
  const sysDark = window.matchMedia('(prefers-color-scheme: dark)');
  const applyTheme = (t) => root.setAttribute('data-theme', t);
  applyTheme(sysDark.matches ? 'dark' : 'light');
  sysDark.addEventListener('change', (e) => applyTheme(e.matches ? 'dark' : 'light'));
  $('#themeToggle').addEventListener('click', () => applyTheme(root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'));

  /* ---------- ASRS v1.1 (WHO), wording verbatim ---------- */
  const FREQ = ['Never', 'Rarely', 'Sometimes', 'Often', 'Very often'];
  // `at` = the lowest answer that falls in the form's shaded (symptom-consistent) range: 2 = Sometimes, 3 = Often.
  const ASRS = [
    { q: 'How often do you have trouble wrapping up the final details of a project, once the challenging parts have been done?', at: 2 },
    { q: 'How often do you have difficulty getting things in order when you have to do a task that requires organization?', at: 2 },
    { q: 'How often do you have problems remembering appointments or obligations?', at: 2 },
    { q: 'When you have a task that requires a lot of thought, how often do you avoid or delay getting started?', at: 3 },
    { q: 'How often do you fidget or squirm with your hands or feet when you have to sit down for a long time?', at: 3 },
    { q: 'How often do you feel overly active and compelled to do things, like you were driven by a motor?', at: 3 },
    { q: 'How often do you make careless mistakes when you have to work on a boring or difficult project?', at: 3 },
    { q: 'How often do you have difficulty keeping your attention when you are doing boring or repetitive work?', at: 3 },
    { q: 'How often do you have difficulty concentrating on what people say to you, even when they are speaking to you directly?', at: 2 },
    { q: 'How often do you misplace or have difficulty finding things at home or at work?', at: 3 },
    { q: 'How often are you distracted by activity or noise around you?', at: 3 },
    { q: 'How often do you leave your seat in meetings or other situations in which you are expected to remain seated?', at: 2 },
    { q: 'How often do you feel restless or fidgety?', at: 3 },
    { q: 'How often do you have difficulty unwinding and relaxing when you have time to yourself?', at: 3 },
    { q: 'How often do you find yourself talking too much when you are in social situations?', at: 3 },
    { q: 'When you’re in a conversation, how often do you find yourself finishing the sentences of the people you are talking to, before they can finish them themselves?', at: 2 },
    { q: 'How often do you have difficulty waiting your turn in situations when turn taking is required?', at: 3 },
    { q: 'How often do you interrupt others when they are busy?', at: 2 },
  ];

  /* ---------- AQ-10 adult (ARC Cambridge), wording verbatim ---------- */
  const AGREE = ['Definitely agree', 'Slightly agree', 'Slightly disagree', 'Definitely disagree'];
  // `agree` true: a point for either "agree" answer; false: a point for either "disagree" answer.
  const AQ = [
    { q: 'I often notice small sounds when others do not.', agree: true },
    { q: 'I usually concentrate more on the whole picture, rather than the small details.', agree: false },
    { q: 'I find it easy to do more than one thing at once.', agree: false },
    { q: 'If there is an interruption, I can switch back to what I was doing very quickly.', agree: false },
    { q: 'I find it easy to ‘read between the lines’ when someone is talking to me.', agree: false },
    { q: 'I know how to tell if someone listening to me is getting bored.', agree: false },
    { q: 'When I’m reading a story I find it difficult to work out the characters’ intentions.', agree: true },
    { q: 'I like to collect information about categories of things (e.g. types of car, types of bird, types of train, types of plant etc).', agree: true },
    { q: 'I find it easy to work out what someone is thinking or feeling just by looking at their face.', agree: false },
    { q: 'I find it difficult to work out people’s intentions.', agree: true },
  ];

  function question(name, n, text, options) {
    const legendId = `${name}-${n}-q`;
    return h('fieldset', { class: 'genre scr-q', 'data-q': `${name}-${n}` },
      h('legend', { id: legendId }, h('span', { class: 'scr-n', text: `${n}.` }), ' ', text),
      h('div', { class: 'segmented', role: 'radiogroup', 'aria-labelledby': legendId },
        options.map((label, i) => h('label', null, h('input', { type: 'radio', name: `${name}-${n}`, value: i }), h('span', { text: label })))));
  }

  ASRS.forEach((item, i) => $(i < 6 ? '#asrsA' : '#asrsB').append(question('asrs', i + 1, item.q, FREQ)));
  AQ.forEach((item, i) => $('#aqQs').append(question('aq', i + 1, item.q, AGREE)));

  /* ---------- reading answers ---------- */
  function answers(name, count) {
    const out = [];
    for (let n = 1; n <= count; n++) {
      const el = document.querySelector(`input[name="${name}-${n}"]:checked`);
      out.push(el ? Number(el.value) : null);
    }
    return out;
  }
  function missing(name, vals, status) {
    $$(`[data-q^="${name}-"]`).forEach((f) => f.classList.remove('is-missing'));
    const gaps = vals.map((v, i) => (v === null ? i + 1 : 0)).filter(Boolean);
    if (!gaps.length) { status.textContent = ''; return false; }
    gaps.forEach((n) => $(`[data-q="${name}-${n}"]`).classList.add('is-missing'));
    status.textContent = `Please answer question${gaps.length > 1 ? 's' : ''} ${gaps.join(', ')} first.`;
    $(`[data-q="${name}-${gaps[0]}"] input`).focus();
    return true;
  }
  document.addEventListener('change', (e) => {
    const f = e.target.closest && e.target.closest('.scr-q');
    if (f) f.classList.remove('is-missing');
  });

  function showResult(box, chipCls, chip, title, paras, meter) {
    box.replaceChildren(
      h('span', { class: `chip ${chipCls}`, text: chip }),
      h('h3', { text: title }),
      ...(meter ? [meter] : []),
      ...paras.map((t) => h('p', { text: t })));
    box.hidden = false;
    box.focus({ preventScroll: true });
    box.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
  }
  function meter(value, max, cut, label) {
    const ticks = [];
    for (let i = 0; i < max; i++) ticks.push(h('i', { class: i < value ? 'on' : '' }));
    const bar = h('div', { class: 'scr-meter', role: 'img', 'aria-label': label }, ticks);
    bar.style.setProperty('--cut', String(cut / max));
    return h('div', { class: 'scr-meter-wrap' }, bar, h('p', { class: 'scr-meter-label', text: label }));
  }

  $('#asrsScore').addEventListener('click', () => {
    const vals = answers('asrs', ASRS.length);
    if (missing('asrs', vals, $('#asrsStatus'))) return;
    const hit = vals.map((v, i) => v >= ASRS[i].at);
    const partA = hit.slice(0, 6).filter(Boolean).length;
    const partB = hit.slice(6).filter(Boolean).length;
    const high = partA >= 4;
    const common = [
      `Part B: ${partB} of 12 answers fall in the symptom-consistent range. Part B has no cut-off. It gives a clinician more detail to talk through with you.`,
      'Many other things can raise these answers, including stress, anxiety, poor sleep, depression and a demanding schedule. Telling these apart is what a clinical assessment is for.',
    ];
    showResult($('#asrsResult'), high ? 'v-leaning' : 'v-inconclusive',
      high ? 'Above the screening threshold' : 'Below the screening threshold',
      high ? 'Your Part A answers match the screener’s ADHD pattern' : 'Your Part A answers fall below the screener’s threshold',
      [
        high
          ? `${partA} of the 6 Part A answers fall in the range the ASRS authors found most consistent with adult ADHD (the threshold is 4). That is a reason to consider talking with a doctor or psychologist. It is not a diagnosis.`
          : `${partA} of the 6 Part A answers fall in the symptom-consistent range (the threshold is 4). That doesn’t rule out ADHD: the screener misses some adults, especially those who have learned to compensate. If these questions still feel familiar, talking to a professional is reasonable.`,
        ...common,
      ],
      meter(partA, 6, 4, `Part A: ${partA} of 6 (threshold 4)`));
  });

  $('#aqScore').addEventListener('click', () => {
    const vals = answers('aq', AQ.length);
    if (missing('aq', vals, $('#aqStatus'))) return;
    const score = vals.reduce((s, v, i) => s + ((AQ[i].agree ? v <= 1 : v >= 2) ? 1 : 0), 0);
    const high = score >= 6;
    showResult($('#aqResult'), high ? 'v-leaning' : 'v-inconclusive',
      high ? 'At or above the cut-off' : 'Below the cut-off',
      high ? 'Your answers are at or above the AQ-10 cut-off' : 'Your answers are below the AQ-10 cut-off',
      [
        high
          ? `You scored ${score} out of 10. At 6 or more, the AQ-10’s authors suggest considering a referral for a specialist autism assessment. It is not a diagnosis. The AQ-10 flags some people who aren’t autistic.`
          : `You scored ${score} out of 10 (the cut-off is 6). That doesn’t rule out autism. The AQ-10 misses some autistic adults, particularly those who mask, and many women and girls.`,
        'The AQ-10 was designed as a quick first step for a clinician, to be weighed with a person’s history, not on its own.',
      ],
      meter(score, 10, 6, `${score} of 10 (cut-off 6)`));
  });

  /* ---------- clearing: on request, and whenever the page is shown or left ---------- */
  function clear(which) {
    const form = which === 'asrs' ? $('#asrsForm') : $('#aqForm');
    form.reset();
    $$('.is-missing', form).forEach((f) => f.classList.remove('is-missing'));
    const res = $(which === 'asrs' ? '#asrsResult' : '#aqResult');
    res.hidden = true; res.replaceChildren();
    $(which === 'asrs' ? '#asrsStatus' : '#aqStatus').textContent = '';
  }
  $$('[data-clear]').forEach((b) => b.addEventListener('click', () => clear(b.dataset.clear)));
  const clearAll = () => { clear('asrs'); clear('aq'); };
  window.addEventListener('pageshow', clearAll);
  window.addEventListener('pagehide', clearAll);
})();
