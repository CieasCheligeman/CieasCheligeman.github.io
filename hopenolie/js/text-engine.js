'use strict';
/*
 * HopeNoLie — text reader.
 *
 * Design principles (in priority order):
 *  1. Do no harm. A false accusation is far worse than a missed AI text, so the
 *     scoring starts biased toward "human", caps how much any one family of
 *     evidence can contribute, and needs several *independent* families to
 *     agree before it will say anything stronger than "inconclusive".
 *  2. Explain everything. Every signal carries what was measured, the typical
 *     ranges, why it matters, and who else legitimately writes this way.
 *  3. Respect context. Genre, emotional weight, non-native English and
 *     editing tools all change how evidence is weighed.
 */
window.Candor = window.Candor || {};

Candor.Text = (() => {
  const { clamp, mean, cv, words, count, per1k } = Candor.Util;

  /* ---------- segmentation ---------- */
  const ABBR = new Set(['mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'vs', 'etc', 'e.g', 'i.e', 'cf', 'al', 'fig', 'no',
    'vol', 'pp', 'p', 'ca', 'approx', 'inc', 'ltd', 'co', 'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept',
    'oct', 'nov', 'dec', 'u.s', 'u.k', 'ph.d', 'a.m', 'p.m', 'ed', 'eds', 'op', 'cit', 'ibid', 'viz', 'ch', 'sec', 'eq', 'mt', 'ft']);

  function segment(text, lineMode) {
    const out = [];
    const n = text.length;
    let start = 0;
    const push = (s, e) => {
      while (s < e && /\s/.test(text[s])) s++;
      while (e > s && /\s/.test(text[e - 1])) e--;
      if (e > s) out.push({ start: s, end: e, text: text.slice(s, e) });
    };
    for (let i = 0; i < n; i++) {
      const c = text[i];
      if (c === '\n') {
        let k = i + 1;
        while (k < n && (text[k] === ' ' || text[k] === '\t')) k++;
        const blank = text[k] === '\n';
        const lineStart = text.lastIndexOf('\n', i - 1) + 1;
        const line = text.slice(lineStart, i).trim();
        const endsPunct = /[.!?:"”…)\]]$/.test(line);
        if (lineMode || blank || endsPunct || line.length < 60) { push(start, i); start = i + 1; }
        continue;
      }
      if (c === '.' || c === '!' || c === '?' || c === '…') {
        let j = i + 1;
        while (j < n && /[.!?…"'”’)\]]/.test(text[j])) j++;
        if (j < n && !/\s/.test(text[j])) continue;
        let k = j;
        while (k < n && (text[k] === ' ' || text[k] === '\t')) k++;
        if (k < n && text[k] !== '\n' && !/["'“‘(\[A-Z0-9¿¡À-Ý]/.test(text[k])) continue;
        if (c === '.') {
          const m = /([A-Za-z.]+)$/.exec(text.slice(Math.max(0, i - 12), i));
          if (m) {
            const w = m[1].toLowerCase().replace(/^\.+/, '');
            if (ABBR.has(w) || (/^[A-Z]$/.test(m[1]))) continue;
          }
        }
        push(start, j); start = j; i = j - 1;
      }
    }
    push(start, n);
    return out;
  }

  const LIST_LINE = /^\s*(?:[-*•▪◦‣–]|\d{1,2}[.)])\s+/;
  function paragraphs(text) {
    return text.split(/\n[ \t]*\n/).map((p) => p.trim())
      .filter((p) => words(p).length >= 15)
      .filter((p) => p.split('\n').filter((l) => LIST_LINE.test(l)).length < 2);   // lists aren't prose paragraphs
  }

  /* ---------- genre ---------- */
  function detectGenre(text, W) {
    const lines = text.split('\n');
    const slug = count(/^\s*(?:INT|EXT|INT\.?\/EXT|I\/E)[.\s]/gm, text);
    let cues = 0;
    for (let i = 0; i < lines.length - 1; i++) {
      const l = lines[i].trim();
      if (l && l.length < 40 && /^[A-Z][A-Z0-9 .'’\-]{0,30}(?:\s*\([^)]*\))?$/.test(l) && !/^(?:INT|EXT|FADE|CUT)/.test(l) && lines[i + 1].trim()) cues++;
    }
    if ((slug >= 1 && cues >= 2) || cues >= 5) return 'script';
    const cites = count(/\([A-Z][A-Za-z\-]+(?: et al\.| (?:and|&) [A-Z][A-Za-z\-]+)?,? (?:19|20)\d{2}[a-z]?(?:, pp?\. ?\d+)?\)|\[\d+(?:[,–-]\s?\d+)*\]/g, text);
    const acad = count(/\b(abstract|methodology|hypothes[ie]s|literature review|participants|theoretical|empirical|this (?:paper|essay|study|thesis|article)|in this (?:paper|essay|study))\b/gi, text);
    if (cites >= 2 || per1k(acad, W) > 4) return 'academic';
    const quotes = count(/[“"][^”"\n]{2,300}[”"]/g, text);
    const tags = count(/\b(said|asked|whispered|replied|murmured|muttered|shouted|snapped)\b/gi, text);
    const thirdPast = count(/\b(?:she|he|they) (?:\w+ed|was|had|could|would)\b/gi, text);
    if ((quotes >= 3 && tags >= 2) || per1k(thirdPast, W) > 12) return 'fiction';
    return 'general';
  }

  /* ---------- lexical evidence ---------- */
  // [pattern, weight, label]. Longer phrases first so they claim their text before single words.
  const LEX = [
    ["(?:it['’]?s|it is) (?:important|worth|crucial|essential|vital) to (?:note|remember|recognize|consider|acknowledge|understand)", 3, '“it’s important to note”'],
    ['navigat(?:e|es|ing) (?:the )?(?:complexities|intricacies|challenges|nuances)', 3, '“navigate the complexities”'],
    ['ever[- ](?:evolving|changing) (?:landscape|world|field)', 3, '“ever-evolving landscape”'],
    ["in today['’]?s (?:fast[- ]paced|digital|modern|rapidly|ever|interconnected)", 3, '“in today’s fast-paced world”'],
    ['embark(?:s|ed|ing)? (?:on|upon) (?:a|an|this|our|the|my|her|his) (?:\\w+ )?(?:journey|quest|adventure)', 3, '“embark on a journey”'],
    ['unlock(?:s|ing)? (?:the|its|their|your|our) (?:full |true )?(?:potential|power|secrets)', 3, '“unlock the potential”'],
    ['serv(?:e|es|ed|ing) as a (?:powerful |poignant |stark |vital |timely )?(?:reminder|testament)', 3, '“serves as a reminder”'],
    ['stands? as a (?:testament|reminder|symbol|beacon)', 3, '“stands as a testament”'],
    ['(?:a )?testament to', 3, '“a testament to”'],
    ['(?:rich|vibrant|diverse|intricate) (?:tapestry|mosaic)', 3, '“rich tapestry”'],
    ['tapestr(?:y|ies)', 3, '“tapestry”'],
    ['delv(?:e|es|ed|ing)', 3, '“delve”'],
    ["let['’]?s (?:dive|delve|explore)|let us (?:dive|delve|explore)", 3, '“let’s dive in”'],
    ['intricate (?:dance|interplay|web|balance)', 3, '“intricate dance”'],
    ['in the (?:realm|world|landscape) of', 2, '“in the realm of”'],
    ['plays? (?:a|an) (?:crucial|pivotal|vital|significant|key|integral|instrumental|central) role', 2, '“plays a crucial role”'],
    ['(?:a )?(?:deeper|profound|nuanced|richer) understanding of', 2, '“a deeper understanding of”'],
    ['foster(?:s|ing)? (?:a sense of|a culture of|collaboration|innovation|growth|connection)', 2.5, '“fostering a sense of”'],
    ['underscor(?:e|es|ed|ing) the (?:importance|need|significance|value)', 2.5, '“underscores the importance”'],
    ['the (?:interplay|nuances|intricacies|complexities) (?:of|between)', 2, '“the interplay between”'],
    ['symphony of', 2.5, '“a symphony of”'],
    ['beacon of', 2.5, '“a beacon of”'],
    ['shed(?:s|ding)? (?:new )?light on', 1.5, '“shed light on”'],
    ['dive (?:deep(?:er)? )?into', 1.5, '“dive into”'],
    ['paradigm shift', 1.5, '“paradigm shift”'],
    ['game[- ]changer', 1.5, '“game-changer”'],
    ['multifaceted', 2, '“multifaceted”'],
    ['unwavering', 2, '“unwavering”'],
    ['indelible', 2, '“indelible”'],
    ['kaleidoscope', 2, '“kaleidoscope”'],
    ['pivotal', 1.5, '“pivotal”'],
    ['showcas(?:e|es|ed|ing)', 1.5, '“showcase”'],
    ['underscor(?:e|es|ed|ing)', 1.5, '“underscore”'],
    ['meticulous(?:ly)?', 1.5, '“meticulous”'],
    ['transformative', 1.5, '“transformative”'],
    ['resonat(?:e|es|ed|ing)', 1.5, '“resonate”'],
    ['realm', 1.5, '“realm”'],
    ['bustling', 1.5, '“bustling”'],
    ['nestled', 1.5, '“nestled”'],
    ['commendable', 1.5, '“commendable”'],
    ['enigmatic', 1.5, '“enigmatic”'],
    ['ethereal', 1.5, '“ethereal”'],
    ['palpable', 1.5, '“palpable”'],
    ['labyrinth(?:ine)?', 1.5, '“labyrinthine”'],
    ['seamless(?:ly)?', 1.5, '“seamless”'],
    ['holistic', 1.5, '“holistic”'],
    ['cutting[- ]edge', 1, '“cutting-edge”'],
    ['crucial(?:ly)?', 1, '“crucial”'],
    ['foster(?:s|ed|ing)?', 1, '“foster”'],
    ['leverag(?:e|es|ed|ing)', 1, '“leverage”'],
    ['robust', 1, '“robust”'],
    ['nuanced', 1, '“nuanced”'],
    ['comprehensive', 0.75, '“comprehensive”'],
    ['invaluable', 1, '“invaluable”'],
    ['intricate(?:ly)?', 1, '“intricate”'],
    ['elevat(?:e|es|ing)', 1, '“elevate”'],
    ['vibrant', 1, '“vibrant”'],
    ['captivat(?:e|es|ed|ing)', 1, '“captivating”'],
    ['profound(?:ly)?', 1, '“profound”'],
    ['landscape', 0.75, '“landscape”'],
  ].map(([src, w, label]) => ({ re: new RegExp('\\b(?:' + src + ')\\b', 'gi'), w, label }));

  function lexHits(text) {
    const taken = [];
    const hits = [];
    for (const item of LEX) {
      item.re.lastIndex = 0;
      let m;
      while ((m = item.re.exec(text))) {
        const a = m.index, b = a + m[0].length;
        if (taken.some(([x, y]) => a < y && b > x)) continue;
        taken.push([a, b]);
        hits.push({ at: a, len: m[0].length, w: item.w, label: item.label, text: m[0] });
      }
    }
    return hits;
  }

  const CONTRAST = [
    /\b(?:it['’]?s|this is|that['’]?s|is|was|are|were)\s+not\s+(?:just|only|merely|simply)\b[^.!?\n]{0,90}?[,;—–:]\s*(?:it['’]?s|but|this is|they['’]?re|they are|it was|it is|we are)\b/gi,
    /\bnot (?:just|only|merely)\b[^.!?\n]{0,90}?\bbut (?:also )?\b/gi,
    /\b(?:isn['’]?t|wasn['’]?t|is not|was not) (?:just |only |merely |really )?about\b[^.!?\n]{0,90}[.;—–]\s*(?:it['’]?s|it was|it is|this is) about\b/gi,
    /\b(?:it|this|that) (?:wasn['’]?t|isn['’]?t|is not|was not) [^.!?\n]{1,40}[.,;—–]\s*(?:it|this|that) (?:was|is)\b/gi,
  ];

  /*
   * Phrasing templates of current chat models (2024–26). Unlike the older
   * vocabulary list, these are sentence *shapes*: modern models have mostly
   * dropped words like “delve”, but they keep reaching for the same moves —
   * “less like X and more like Y”, “she walked in anyway”, “you’re not alone”.
   */
  const AP = "['’]";
  const PHRASES = [
    [`less like (?:a |an |the )?[\\w${AP} -]{1,40}? and more like`, 3, '“less like X and more like Y”'],
    [`not (?:with|as|because of|out of|from) [^,.;\\n]{1,40}, but (?:with|as|because|out of|from)`, 3, '“not with X, but with Y”'],
    [`(?:read|said|looked at) (?:it|them|the \\w+) again,? (?:and )?then a third time`, 3, '“read it again, and then a third time”'],
    [`for the first time in (?:years|months|weeks|days|a long time|what felt like)`, 2, '“for the first time in years”'],
    [`for a (?:long |brief |single )?moment,? (?:she|he|they|I|we|neither|nobody|no one)`, 1.5, '“for a long moment, she…”'],
    [`(?:a|some) kind of (?:quiet|strange|gentle|tender|fragile|fierce|odd|unspoken)`, 2, '“a kind of quiet [feeling]”'],
    [`the way (?:it|she|he|they|I) always (?:had|did|was|were)`, 1.5, '“the way it always had”'],
    [`(?:lighter|heavier|smaller|quieter|louder|warmer|colder) than (?:she|he|they|I|we) (?:had )?(?:expected|remembered|imagined)`, 2, '“lighter than she expected”'],
    [`(?:had|have) always imagined`, 1.5, '“had always imagined”'],
    [`(?:her|his|my|their) (?:hands|voice|breath) (?:were|was) (?:steady|shaking|trembling|unsteady)`, 1.5, '“her hands were steady”'],
    [`(?:and|but) (?:she|he|they|I|we) (?:walked in|went|kept going|showed up|did it|stayed|stood up|tried) anyway`, 2.5, '“…and she walked in anyway”'],
    [`that${AP}?s what (?:matters|counts|mattered|counted)`, 2, '“that’s what matters”'],
    [`(?:what|all that) (?:really |truly )?matter(?:s|ed) (?:most|now)`, 1.5, '“what matters most”'],
    [`what (?:helped|mattered|surprised me) most`, 2, '“what helped most”'],
    [`you${AP}?re not alone`, 2.5, '“you’re not alone”'],
    [`if you${AP}?ve ever`, 2, '“if you’ve ever…”'],
    [`the good news is`, 2, '“the good news is”'],
    [`whether you${AP}?re (?:a |an )?`, 2, '“whether you’re X or Y”'],
    [`here${AP}?s the (?:thing|truth|catch|kicker)`, 2, '“here’s the thing”'],
    [`the truth is`, 1.5, '“the truth is”'],
    [`looking back`, 1.5, '“looking back”'],
    [`I${AP}?ve (?:since )?(?:learned|come to (?:realize|understand|see|believe))`, 2, '“I’ve since learned”'],
    [`(?:small|little|simple) (?:changes|steps|things|shifts|habits) can (?:make|have) a (?:big|huge|real|significant|meaningful) (?:difference|impact)`, 3, '“small changes can make a big difference”'],
    [`give yourself permission`, 2.5, '“give yourself permission”'],
    [`it${AP}?s (?:rarely|never|not always) (?:about|permanent|easy|simple|linear)`, 1.5, '“it’s rarely permanent”'],
    [`paints? a (?:more |far |much )?(?:complicated|complex|nuanced|different|clearer|mixed) picture`, 3, '“paints a more complicated picture”'],
    [`one of the most (?:significant|important|common|powerful|effective|pressing|notable)`, 2, '“one of the most significant…”'],
    [`(?:depends?|hinges?|relies?) (?:heavily|largely|in large part) on`, 1.5, '“depends heavily on”'],
    [`remain(?:s|ing)? (?:flexible|mindful|open|committed|vigilant|adaptable)`, 2, '“remain flexible”'],
    [`(?:is|are) (?:unlikely|likely) to (?:involve|be|remain|require)`, 1, '“is unlikely to involve”'],
    [`(?:clear|significant|important|tangible|real) (?:benefits|challenges|implications|advantages|drawbacks) (?:for|of)`, 1.5, '“clear benefits for”'],
    [`(?:can|may|could) (?:help|make it (?:easier|harder)|lead to|limit|foster|empower)`, 0.75, '“can help / may lead to”'],
    [`, which can`, 1, '“…, which can”'],
    [`(?:tends?|tended) to`, 0.5, '“tend to”'],
    [`(?:running|ran|runs) (?:a|his|her|their) hands? through (?:his|her|their) hair`, 2.5, '“running a hand through his hair”'],
    [`(?:exhales?|exhaled|sighs?|sighed),? (?:his|her|their) shoulders (?:dropping|sagging|slumping|relaxing|loosening)`, 2.5, '“exhales, his shoulders dropping”'],
    [`the knot in (?:my|her|his|their) (?:stomach|chest|throat)`, 2, '“the knot in my stomach”'],
    [`the (?:silence|quiet|stillness) (?:in|of) the (?:house|room|car|kitchen)`, 1.5, '“the silence in the house”'],
    [`(?:it|this) (?:wasn${AP}?t|isn${AP}?t|was not|is not) that (?:I|she|he|they|we) (?:was|were|am|is|are) (?:unhappy|ungrateful|afraid|scared|angry)`, 2, '“It wasn’t that I was unhappy…”'],
    [`not because [^.;!?\\n]{3,90}, but because`, 3, '“Not because X, but because Y”'],
    [`remembered (?:those|these|that|the|her|his) words? for the rest of (?:his|her|their|my) li(?:fe|ves)`, 3, '“he remembered those words for the rest of his life”'],
    [`for the rest of (?:his|her|their|my) li(?:fe|ves)`, 1.2, '“for the rest of his life”'],
    [`nobody who knew (?:her|him|them) would have (?:disputed|denied|argued with|doubted)`, 2.5, '“Nobody who knew her would have disputed that”'],
    [`for some reason,? (?:he|she|they|I) (?:couldn${AP}?t|could not) bring (?:himself|herself|themselves|myself)`, 2.5, '“for some reason he couldn’t bring himself to…”'],
    [`(?:couldn${AP}?t|could not) bring (?:himself|herself|themselves|myself) to`, 1.2, '“couldn’t bring himself to”'],
    [`somehow (?:survived|managed|remained|outlasted)`, 1.5, '“had somehow survived”'],
    [`most of all,`, 1.5, '“Most of all, …”'],
    [`in exactly the same (?:voice|way|tone|words)`, 2, '“in exactly the same voice”'],
    [`(?:neither|none) of them (?:moved|spoke|said anything|looked away)`, 2, '“neither of them moved”'],
    [`after a (?:while|moment|long pause),? (?:she|he|they|I) said`, 1.5, '“After a while she said…”'],
    [`(?:sat|stood|lay|went) very still`, 1.5, '“sat very still”'],
    [`(?:was|is) not a particularly`, 1, '“It was not a particularly…”'],
    [`(?:the )?first time\\b[^]{0,240}?\\bsecond time\\b[^]{0,240}?\\bthird time`, 3, '“The first time… The second time… The third time…”'],
    [`(?:he|she|they|I) (hated|loved|missed|remembered|wanted|feared)\\b[^.!?]{2,120}[.!?]\\s+(?:(?:he|she|they|I) \\1|most of all)`, 2, 'repeated “He hated… He hated…” build-up'],
    [`somewhere between`, 1.2, '“somewhere between”'],
    [`all at once`, 1, '“all at once”'],
    [`(?:thank you|I${AP}?m sorry)\\. (?:thank you|I${AP}?m so sorry|thank you so much)`, 2, 'echoed “Thank you. Thank you so much.”'],
  ].map(([src, w, label]) => ({ re: new RegExp('\\b' + src, 'gi'), w, label }));

  function phraseHits(text) {
    const hits = [];
    for (const p of PHRASES) {
      p.re.lastIndex = 0; let m;
      while ((m = p.re.exec(text))) hits.push({ at: m.index, w: p.w, label: p.label, text: m[0] });
    }
    return hits;
  }

  // “, his shoulders dropping” / “, her son’s handwriting slanting” — absolute phrases that models attach to sentences constantly
  const ABSOLUTE = /,\s(?:his|her|their|its|my)\s(?:[A-Za-z]+['’]s\s)?(?:[a-z]+\s){0,1}[a-z]+\s[a-z]+ing\b/g;

  const OPENERS = /^["'“‘(]?\s*(Moreover|Furthermore|Additionally|In addition|Overall|Ultimately|Notably|Importantly|Consequently|In essence|In summary|In conclusion|In short|Indeed|Firstly|Secondly|Thirdly|Lastly|First,|Second,|Third,|Finally,|Next,|At the same time|By contrast|In contrast|Instead,|Such|Thus|Hence|However)(?![a-z])/;
  const OPENER_W = { However: 0.4, Thus: 0.6, Hence: 0.6, Indeed: 0.7, 'Instead,': 0.5, Such: 0.5, 'Next,': 0.6, 'Finally,': 0.8 };

  const AI_NAMES = /\b(Elara|Kael|Kaelen|Lyra|Seraphina|Zephyr|Thorne|Nyx|Aurelia|Caelum|Vesper|Liora|Elowen|Eldoria|Aethelgard|Eryndor|Elysia|Aeliana|Lysandra|Oakhaven|Willowbrook|Mistvale|Evergreen Hollow|Sarah Chen|Marcus Chen|Elena Rodriguez|Elena Vasquez|Aria Blackwood)\b/g;

  /* ---------- script parsing ---------- */
  function parseScript(text) {
    const lines = text.split('\n');
    const chars = {};
    const dialogue = [];
    let cur = null;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i].trim();
      if (!l) { cur = null; continue; }
      if (/^(?:INT|EXT|INT\.?\/EXT|I\/E)[.\s]/i.test(l)) { cur = null; continue; }
      if (l.length < 40 && /^[A-Z][A-Z0-9 .'’\-]{0,30}(?:\s*\([^)]*\))?$/.test(l) && !/^(?:FADE|CUT|DISSOLVE|SMASH|THE END)/.test(l) && lines[i + 1] && lines[i + 1].trim()) {
        cur = l.replace(/\s*\(.*\)\s*$/, '').trim();
        continue;
      }
      if (cur) {
        if (/^\(.*\)$/.test(l)) continue;
        (chars[cur] = chars[cur] || []).push(l);
        dialogue.push({ who: cur, line: l });
      }
    }
    return { chars, dialogue };
  }

  /* ---------- weights ---------- */
  const GW = {
    academic: { burstiness: 0.5, openers: 0.45, lexicon: 0.85, tricolon: 0.6, paragraphs: 0.5, closure: 0.25, emdash: 0.5, quirks: 1, specificity: 0.6, contrast: 0.9, cliche: 0.3, uplift: 0.4, arc: 0.2, virtue: 0.5, ambivalence: 0.6 },
    script: { burstiness: 0, paragraphs: 0, openers: 0.3, lexicon: 0.8, tricolon: 0.5, closure: 0.2, emdash: 0.3, quirks: 0.8, specificity: 0.4, contrast: 1, cliche: 1, uplift: 0.6, arc: 0.4, virtue: 0.8, ambivalence: 0.8 },
    fiction: { burstiness: 0.9, paragraphs: 0.6, openers: 0.8, lexicon: 1, tricolon: 0.8, closure: 0.6, emdash: 0.4, quirks: 0.8, specificity: 0.6, contrast: 1, cliche: 1.2, uplift: 0.8, arc: 0.6, virtue: 0.8, ambivalence: 1 },
    general: { burstiness: 1, paragraphs: 0.8, openers: 1, lexicon: 1, tricolon: 0.9, closure: 0.7, emdash: 0.5, quirks: 1, specificity: 0.7, contrast: 1, cliche: 1, uplift: 0.8, arc: 0.5, virtue: 0.8, ambivalence: 1 },
  };

  // Context the writer can tell us about. Each reduces the weight of signals that unfairly penalise them.
  const FAIRNESS = {
    esl: { format: 0.8, model: 0.6, phrasing: 0.8, burstiness: 0.4, lexicon: 0.65, openers: 0.5, tricolon: 0.7, specificity: 0, paragraphs: 0.7, virtue: 0.7 },
    tools: { model: 0.75, phrasing: 0.7, lexicon: 0.6, emdash: 0.3, burstiness: 0.7, openers: 0.7, quirks: 0.5, contrast: 0.8 },
    template: { paragraphs: 0.3, closure: 0, openers: 0.5, tricolon: 0.8, uplift: 0.5 },
  };

  const GENRE_LABEL = { academic: 'Academic writing', script: 'Script / screenplay', fiction: 'Fiction / novel', general: 'General prose' };

  /* ---------- main ---------- */
  function analyze(input, opts = {}) {
    const text = String(input).replace(/\r\n?/g, '\n').replace(/ /g, ' ').replace(/[​-‍﻿]/g, '');
    const allWords = words(text);
    const W = allWords.length;
    const genre = !opts.genre || opts.genre === 'auto' ? detectGenre(text, W) : opts.genre;
    const segs = segment(text, genre === 'script');
    const strict = opts.mode !== 'gentle';
    // Strict: signals fire at much lower levels. Gentle: the original, accusation-averse thresholds.
    const T = strict
      ? { burstAI: 0.52, burstHU: 0.72, lex: 1.5, contrastN: 1, contrastD: 0.5, phN: 1, phD: 1.5, absN: 1, absD: 1.5, opener: 0.03, tri: 3.5, parUni: 0.4, parHU: 0.8, oneRatio: 0.12, oneMin: 6, dash: 6, specAI: 1.6, specHU: 6, floor: 0.3 }
      : { burstAI: 0.42, burstHU: 0.58, lex: 4, contrastN: 2, contrastD: 1.5, phN: 2, phD: 5, absN: 2, absD: 4, opener: 0.07, tri: 6, parUni: 0.28, parHU: 0.6, oneRatio: 0.25, oneMin: 12, dash: 8, specAI: 0.8, specHU: 4, floor: 0 };
    const st = (x) => Math.max(T.floor, clamp(x));
    const starts = segs.map((s) => s.start);
    const segAt = (off) => {
      let lo = 0, hi = starts.length - 1, ans = 0;
      while (lo <= hi) { const mid = (lo + hi) >> 1; if (starts[mid] <= off) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
      return ans;
    };
    const marks = segs.map(() => []);
    const mark = (i, kind, label) => { if (marks[i] && !marks[i].some((m) => m.label === label)) marks[i].push({ kind, label }); };

    const signals = [];
    const add = (s) => { s.examples = s.examples || []; signals.push(s); return s; };
    const sentLens = segs.map((s) => words(s.text).length).filter((n) => n >= 3);

    /* 1. Rhythm: sentence-length variation (“burstiness”) */
    if (sentLens.length >= 8) {
      const c = cv(sentLens);
      const longest = Math.max(...sentLens), shortest = Math.min(...sentLens);
      const base = {
        id: 'burstiness', family: 'rhythm', title: 'Sentence rhythm',
        value: `Variation ${c.toFixed(2)} · shortest ${shortest} words, longest ${longest}`,
        typical: 'Human prose: typically 0.5–0.9 · AI drafts: often 0.25–0.45',
        caveat: 'Formal academic writing, non-native English and heavily edited text are often evenly paced too. That is why this signal is down-weighted for them.',
      };
      if (c < T.burstAI) add({ ...base, dir: 'ai', strength: st((T.burstAI + 0.02 - c) / 0.2), explain: 'Sentences here are unusually similar in length. Models produce an even, metronomic rhythm; people tend to mix fragments with long, winding sentences.' });
      else if (c > T.burstHU) add({ ...base, dir: 'human', strength: clamp((c - T.burstHU + 0.03) / 0.4), explain: 'Sentence lengths swing widely — short punches next to long, run-on thoughts. That irregular rhythm is typical of people writing naturally.' });
      else add({ ...base, dir: 'neutral', strength: 0, explain: 'Sentence rhythm sits in the range where human and AI writing overlap, so it tells us little either way.' });
    }

    /* 2. Vocabulary: words and phrases overused by language models */
    const lh = lexHits(text);
    const lexScore = lh.reduce((a, h) => a + h.w, 0);
    const lexD = per1k(lexScore, W);
    lh.forEach((h) => mark(segAt(h.at), 'ai', `Phrase often overused by AI: ${h.label}`));
    if (W >= 80) {
      const uniq = {}; lh.forEach((h) => { uniq[h.label] = (uniq[h.label] || 0) + 1; });
      const examples = Object.entries(uniq).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([l, n]) => (n > 1 ? `${l} ×${n}` : l));
      const base = {
        id: 'lexicon', family: 'vocabulary', title: 'AI-favoured vocabulary',
        value: `${lh.length} phrase${lh.length === 1 ? '' : 's'} · weighted density ${lexD.toFixed(1)} per 1,000 words`,
        typical: 'Human writing: usually under 3 · AI drafts: commonly 8–25',
        caveat: 'Every one of these words is ordinary English. Writers who learned English formally, and anyone who polished their text with an AI-powered grammar tool, use them more often.',
        examples,
      };
      if (lexD > T.lex && lh.length >= (strict ? 3 : 2) && lexScore >= 4) add({ ...base, dir: 'ai', strength: st((lexD - T.lex) / 10), explain: 'This text leans on words and stock phrases (“delve”, “tapestry”, “it’s important to note”) that appear far more often in model output than in human writing.' });
      else if (lexD < 1 && W >= 300) add({ ...base, dir: 'neutral', strength: 0, explain: 'Almost none of the vocabulary that older language models overused appears here. Current models avoid these words too, so their absence is not evidence either way.' });
      else add({ ...base, dir: 'neutral', strength: 0, explain: 'A few AI-associated words appear, but at a rate common in ordinary human writing.' });
    }

    /* 3. Structure: “It’s not X — it’s Y” framing */
    const contrastHits = [];
    CONTRAST.forEach((re) => { re.lastIndex = 0; let m; while ((m = re.exec(text))) contrastHits.push({ at: m.index, text: m[0] }); });
    contrastHits.forEach((h) => mark(segAt(h.at), 'ai', 'Rhetorical “not X — but Y” framing'));
    const contrastD = per1k(contrastHits.length, W);
    if (contrastHits.length >= T.contrastN && contrastD > T.contrastD) {
      add({
        id: 'contrast', family: 'structure', dir: 'ai', strength: st((contrastD - T.contrastD) / 4),
        title: '“It’s not just X — it’s Y” framing',
        value: `${contrastHits.length} instances (${contrastD.toFixed(1)} per 1,000 words)`,
        typical: 'Human writing: occasional · Recent AI models: very frequent',
        explain: 'Current chat models constantly frame ideas as a correction (“This isn’t about money. It’s about trust.”). It is one of the most recognisable habits of recent AI text.',
        caveat: 'Speechwriters, marketers and op-ed writers have always used this device.',
        examples: contrastHits.slice(0, 4).map((h) => h.text),
      });
    }

    /* 3b. Phrasing: sentence templates of current chat models */
    const ph = phraseHits(text);
    ph.forEach((x) => mark(segAt(x.at), 'ai', `Modern AI phrasing template: ${x.label}`));
    const phScore = ph.reduce((a, x) => a + x.w, 0);
    const phD = per1k(phScore, W);
    if (W >= 80 && ph.length >= T.phN && phD > T.phD) {
      const uniq = {}; ph.forEach((x) => { uniq[x.label] = (uniq[x.label] || 0) + 1; });
      add({
        id: 'phrasing', family: 'phrasing', dir: 'ai', strength: st((phD - T.phD) / 16),
        title: 'Sentence templates favoured by current AI models',
        value: `${ph.length} template${ph.length === 1 ? '' : 's'} · weighted density ${phD.toFixed(1)} per 1,000 words`,
        typical: 'Human writing: usually under 5 · recent AI drafts: commonly 15–60',
        explain: 'Newer models have mostly dropped words like “delve”, but they still build sentences from a small set of shapes: “less like an absence and more like a pause”, “she walked in anyway”, “you’re not alone”, “paints a more complicated picture”. A cluster of them is distinctive.',
        caveat: 'Each of these is a normal English construction, and writers absorb them from reading — including, increasingly, from reading AI text. One or two mean nothing.',
        examples: Object.entries(uniq).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([l, n]) => (n > 1 ? `${l} ×${n}` : l)),
      });
    }

    /* 3c. Attached body-language / absolute phrases (“, his shoulders dropping”) */
    if (genre === 'fiction' || genre === 'script') {
      const abs = [];
      ABSOLUTE.lastIndex = 0; let am;
      while ((am = ABSOLUTE.exec(text))) { abs.push(am[0].slice(2)); mark(segAt(am.index), 'ai', 'Attached gesture phrase (“, his shoulders dropping”)'); }
      const absD = per1k(abs.length, W);
      if (abs.length >= T.absN && absD > T.absD) add({
        id: 'absolute', family: 'structure', dir: 'ai', strength: st((absD - T.absD) / 10),
        title: 'Gestures tacked onto sentences', value: `${abs.length} phrases like “${abs[0]}” (${absD.toFixed(1)} per 1,000 words)`,
        typical: 'Published fiction: usually under 4 per 1,000 words',
        explain: 'AI fiction constantly ends sentences with a small physical gesture — “, his shoulders dropping”, “, her voice trembling” — to signal emotion in a ready-made way.',
        caveat: 'This is a classic literary construction; some human stylists use it heavily.',
        examples: abs.slice(0, 5),
      });
    }

    /* 3d. Chat-assistant formatting (survives even when every phrase is clean) */
    if (genre !== 'script') {
      const lines = text.split('\n');
      const fmt = [];
      const boldLead = lines.filter((l) => /^\s*(?:[-*•▪◦‣–]|\d{1,2}[.)])\s+\*\*[^*\n]{2,80}\*\*/.test(l));
      const labelLead = lines.filter((l) => /^\s*(?:[-*•▪◦‣–]|\d{1,2}[.)])\s+(?:\*\*)?[A-Z][^.!?:\n]{2,60}[.:](?:\*\*)?\s+\S/.test(l) && words(l).length >= 8);
      // Same shape after copying strips the bullet markers: a block of lines that each open with a short label sentence.
      const bareLead = [];
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i].trim();
        const m = /^(?:\*\*)?([A-Z][^.!?:\n]{2,45})[.:](?:\*\*)?\s+[A-Z“"(]/.exec(l);
        if (!m || words(m[1]).length > 7 || words(l).length < 8 || LIST_LINE.test(lines[i])) continue;
        const nb = (j) => j >= 0 && j < lines.length && lines[j].trim() && !/^\s*$/.test(lines[j]);
        if (nb(i - 1) || nb(i + 1)) bareLead.push(lines[i]);
      }
      if (labelLead.length < 3 && bareLead.length >= 3) labelLead.push(...bareLead);
      const headers = lines.filter((l, i) => {
        const t = l.trim();
        const next = (lines.slice(i + 1).find((x) => x.trim()) || '');
        return (/^#{1,4}\s+\S/.test(t) || /^\*\*[^*]{3,80}\*\*:?$/.test(t) || (/^[A-Z][^.!?\n]{3,70}:$/.test(t) && (LIST_LINE.test(next) || /^(?:\*\*)?[A-Z][^.!?:\n]{2,45}[.:]\s/.test(next.trim()))));
      });
      const lastPara = text.trim().split(/\n[ \t]*\n/).pop() || '';
      const offer = /\b(?:want me to|would you like me to|shall I|should I (?:also )?(?:add|make|go ahead)|let me know if you(?:['’]d| would)? (?:like|want)|happy to (?:help|add|make|adjust)|I can (?:also )?(?:add|make|help|write|draft|turn|walk|expand|adjust)\b[^.?!]*\.\s*(?:want|would|shall))[^?!.]*[?.!]?\s*$/i.exec(lastPara);
      const firstSeg = segs[0] ? segs[0].text : '';
      const opener = /^(?:No|Yes|Correct|Exactly|Short answer|Great question|Good question|Good catch|Fair catch|Honestly|Absolutely|Sure|Certainly|Got it|Understood)\b[,.:!—–]/.exec(firstSeg);
      const backticks = (text.match(/`[^`\n]{1,60}`/g) || []).length;
      let score = 0;
      if (boldLead.length >= 2) { score += Math.min(1, 0.45 + 0.1 * boldLead.length); fmt.push(`${boldLead.length} bullet points that open with a bold label`); }
      else if (labelLead.length >= 3) { score += Math.min(0.8, 0.3 + 0.07 * labelLead.length); fmt.push(`${labelLead.length} bullet points shaped “Label. Explanation…”`); }
      if (headers.length >= 2) { score += 0.25; fmt.push(`${headers.length} section headers`); }
      if (offer) { score += 0.4; fmt.push(`closes by offering more help (“${offer[0].trim().slice(0, 60)}”)`); }
      if (opener && (boldLead.length || labelLead.length >= 2 || headers.length)) { score += 0.15; fmt.push(`opens with a direct verdict (“${opener[0]}”)`); }
      if (backticks >= 2 && score > 0) { score += 0.1; fmt.push(`${backticks} \`code-formatted\` terms`); }
      if (score >= 0.4) {
        boldLead.concat(labelLead).forEach((l) => { const at = text.indexOf(l); if (at >= 0) mark(segAt(at + l.search(/\S/)), 'ai', 'Chat-assistant list formatting (bold or labelled bullet)'); });
        if (offer) mark(segAt(text.lastIndexOf(offer[0].trim().slice(0, 20))), 'ai', 'Chat-assistant sign-off offering more help');
        add({
          id: 'format', family: 'format', dir: 'ai', strength: clamp(score),
          title: 'Formatted like a chat-assistant answer',
          value: fmt.join(' · '),
          typical: 'Typical of text copied from ChatGPT, Claude, Gemini and similar · uncommon in essays, stories and scripts',
          explain: 'Chat assistants have a house style that survives even when every phrase is clean: bulleted lists where each point opens with a short bold label and then explains it, headers ending in a colon, a direct one-word verdict up front, and a closing offer like “Want me to…?”. This is a fingerprint of the medium more than the wording.',
          caveat: 'Technical writers, documentation, slide notes and people who have learned this style from using chatbots write this way too. It says the text is shaped like assistant output, not who pressed send.',
          examples: [...boldLead, ...labelLead].slice(0, 3).map((l) => l.trim().slice(0, 90)),
        });
      }
    }

    /* 4. Structure: transition-word sentence openers */
    let openerScore = 0; const openerWords = {};
    segs.forEach((s, i) => {
      const m = OPENERS.exec(s.text);
      if (m) { openerScore += OPENER_W[m[1]] || 1; openerWords[m[1]] = (openerWords[m[1]] || 0) + 1; if (!OPENER_W[m[1]]) mark(i, 'ai', `Formulaic transition opener: “${m[1]}”`); }
    });
    const openerRate = segs.length ? openerScore / segs.length : 0;
    if (segs.length >= 8 && openerRate > T.opener) {
      add({
        id: 'openers', family: 'structure', dir: 'ai', strength: st((openerRate - T.opener) / 0.15),
        title: 'Formulaic transitions',
        value: `${(openerRate * 100).toFixed(0)}% of sentences open with a stock transition`,
        typical: 'Human prose: usually under 6%',
        explain: 'Starting sentences with “Moreover”, “Furthermore”, “Additionally”, “Ultimately” is a strong habit of model-generated text.',
        caveat: 'Students are explicitly taught to use these transitions. Writing to a rubric makes them more common.',
        examples: Object.entries(openerWords).map(([w, n]) => `${w} ×${n}`),
      });
    }

    /* 5. Structure: lists of three */
    const triRe = /\b[\w'’-]+(?: [\w'’-]+){0,2}, [\w'’-]+(?: [\w'’-]+){0,2},? (?:and|or) [\w'’-]+/g;
    const tri = text.match(triRe) || [];
    const triD = per1k(tri.length, W);
    if (W >= 150 && tri.length >= 3 && triD > T.tri) {
      add({
        id: 'tricolon', family: 'structure', dir: 'ai', strength: st((triD - T.tri) / 10),
        title: 'Habitual lists of three',
        value: `${tri.length} triplets (${triD.toFixed(1)} per 1,000 words)`,
        typical: 'Human writing: usually 1–5 per 1,000 words',
        explain: 'Models reach for three-item lists (“clarity, purpose, and impact”) again and again because they sound balanced.',
        caveat: 'The rule of three is a classic rhetorical device taught in every writing class.',
        examples: tri.slice(0, 4),
      });
    }

    /* 6. Structure: paragraph uniformity */
    const paras = paragraphs(text);
    if (paras.length >= 4) {
      const c = cv(paras.map((p) => words(p).length));
      if (c < T.parUni) add({
        id: 'paragraphs', family: 'layout', dir: 'ai', strength: st((T.parUni + 0.02 - c) / 0.2),
        title: 'Evenly sized paragraphs', value: `Paragraph-length variation ${c.toFixed(2)} across ${paras.length} paragraphs`,
        typical: 'Human writing: usually above 0.4',
        explain: 'Each paragraph is close to the same length — a tidy, template-like shape that models produce by default.',
        caveat: 'Assignments with word limits per section, and careful editors, produce uniform paragraphs too.',
      });
      else if (c > T.parHU) add({
        id: 'paragraphs', family: 'layout', dir: 'human', strength: clamp((c - 0.55) / 0.5) * 0.6,
        title: 'Irregular paragraphing', value: `Paragraph-length variation ${c.toFixed(2)} across ${paras.length} paragraphs`,
        typical: 'AI drafts: usually below 0.35',
        explain: 'Paragraphs vary a lot in size — a one-line paragraph here, a long block there. That is typical of people shaping text by feel.',
        caveat: 'A model can be told to vary paragraphs.',
      });
    }

    /* 6b. Layout: one-line dramatic paragraphs (“They never owned a dog.”) */
    if (genre !== 'script') {
      const allParas = text.split(/\n[ \t]*\n/).map((p) => p.trim()).filter(Boolean);
      const narrative = allParas.filter((p) => !/^["“'‘(—-]/.test(p));
      const isOne = (p) => !/\n/.test(p) && segment(p, false).length === 1 && words(p).length <= 12;
      const ones = narrative.filter(isOne);
      const ratio = narrative.length ? ones.length / narrative.length : 0;
      if (narrative.length >= T.oneMin && ratio > T.oneRatio) {
        ones.forEach((p) => { const at = text.indexOf(p); if (at >= 0) mark(segAt(at), 'ai', 'One-line paragraph used as a dramatic beat'); });
        add({
          id: 'oneliners', family: 'layout', dir: 'ai', strength: st((ratio - T.oneRatio) / 0.25),
          title: 'Short lines set apart as dramatic beats',
          value: `${ones.length} of ${narrative.length} narrative paragraphs are a single short sentence (${Math.round(ratio * 100)}%)`,
          typical: 'Most published prose: under 20% · AI literary fiction: often 30–50%',
          explain: 'AI fiction isolates short sentences as their own paragraphs for effect, again and again: the reveal, the punchline, the quiet beat (“They never owned a dog.” / “His mother sat very still.”). Used this often, it becomes a rhythm of its own.',
          caveat: 'Thriller writers, minimalists, web serials and many contemporary literary authors use this technique deliberately. On its own it means very little.',
          examples: ones.slice(0, 5),
        });
      }
    }

    /* 7. Structure: summary-style closing */
    if (paras.length >= 3 || segs.length >= 10) {
      const lastPara = (paras[paras.length - 1] || segs[segs.length - 1].text);
      const m = /^(In conclusion|In summary|To sum up|Ultimately|Overall|In the end|All in all|As we (?:move|look) (?:forward|ahead))\b/i.exec(lastPara);
      if (m) {
        mark(segAt(text.lastIndexOf(lastPara.slice(0, 30))), 'ai', `Summary-style closing: “${m[1]}”`);
        add({
          id: 'closure', family: 'structure', dir: 'ai', strength: 0.4,
          title: 'Summary-style closing', value: `Final paragraph opens with “${m[1]}”`,
          typical: 'Common in both AI text and school essays',
          explain: 'Models almost always end with a recap paragraph that restates the points above.',
          caveat: 'This is exactly how many teachers ask students to finish an essay, so we give it very little weight.',
        });
      }
    }

    /* 8. Punctuation: dash density */
    const dashes = count(/—|–|\s--\s/g, text);
    const dashD = per1k(dashes, W);
    if (W >= 150 && dashes >= 5 && dashD > T.dash) {
      add({
        id: 'emdash', family: 'punctuation', dir: 'ai', strength: clamp((dashD - T.dash) / 12),
        title: 'Heavy em-dash use', value: `${dashes} dashes (${dashD.toFixed(1)} per 1,000 words)`,
        typical: 'Varies hugely between human writers; recent chat models average high',
        explain: 'Recent chat models use em-dashes far more than most writers.',
        caveat: 'Many excellent human writers love the em-dash. This is one of the weakest signals we track, and it is weighted accordingly.',
      });
    }

    /* 9. Human fingerprints: quirks, slips, informal voice */
    const quirkList = [];
    const pushQ = (re, label) => { (text.match(re) || []).forEach((q) => quirkList.push({ q, label })); };
    pushQ(/\b(?:lol|lmao|omg|gonna|wanna|kinda|sorta|gotta|idk|tbh|ngl|yeah|yep|nope|ugh|dunno|y['’]all|ain['’]t|haha+)\b/gi, 'informal voice');
    pushQ(/[!?]{2,}/g, 'doubled punctuation');
    pushQ(/\b(?!had\b|that\b)(\w{2,})\s+\1\b/gi, 'repeated word');
    pushQ(/[a-z],[a-zA-Z]/g, 'missing space after comma');
    pushQ(/\s,/g, 'space before comma');
    pushQ(/[a-z]\.[A-Z][a-z]/g, 'missing space after period');
    if (genre !== 'script') segs.forEach((s, i) => { if (/^[a-z]/.test(s.text) && !/^(?:i[A-Z]|e\.g|i\.e)/.test(s.text)) { quirkList.push({ q: s.text.slice(0, 20), label: 'lower-case sentence start' }); mark(i, 'human', 'Lower-case sentence start — a typing habit models rarely show'); } });
    const qD = per1k(quirkList.length, W);
    if (quirkList.length >= 2 && qD >= 1.5) {
      const kinds = [...new Set(quirkList.map((q) => q.label))];
      add({
        id: 'quirks', family: 'fingerprints', dir: 'human', strength: clamp(qD / 8),
        title: 'Human typing fingerprints', value: `${quirkList.length} instances: ${kinds.join(', ')}`,
        typical: 'AI text almost never contains these',
        explain: 'Slips, informal asides and personal punctuation habits are the residue of a person typing. They aren’t mistakes to be ashamed of — they’re fingerprints.',
        caveat: 'Someone could add these on purpose to disguise AI text, so they support but never prove human authorship.',
        examples: quirkList.slice(0, 6).map((q) => `${q.label}: “${q.q.trim()}”`),
      });
    }

    /* 10. Specificity: concrete, checkable detail */
    const nums = count(/\b\d[\d,.:]*\b/g, text);
    const months = count(/\b(?:January|February|March|April|May|June|July|August|September|October|November|December|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/g, text);
    let proper = 0;
    segs.forEach((s) => { const ws = s.text.split(/\s+/).slice(1); ws.forEach((w) => { if (/^[A-Z][a-z]{2,}/.test(w) && !/^(?:I|The|A|An)$/.test(w)) proper++; }); });
    const specD = ((nums + months + proper * 0.6) / Math.max(W, 1)) * 100;
    if (W >= 200) {
      const base = { id: 'specificity', family: 'specificity', title: 'Concrete, specific detail', value: `${nums} numbers, ${months} dates/days, ~${proper} names or places`, typical: 'Varies by genre; very generic text is more typical of AI' };
      if (specD > T.specHU) add({ ...base, dir: 'human', strength: clamp((specD - T.specHU) / 8) * 0.8, explain: 'The text is anchored in specific numbers, names, places and moments. Models tend toward the general unless given details.', caveat: 'A model given notes or sources will also include specifics.' });
      else if (specD < T.specAI) add({ ...base, title: 'Very little concrete detail', dir: 'ai', strength: strict ? 0.45 : 0.3, explain: 'There are almost no concrete names, numbers or dates — the text stays at a general, abstract level, which is common in model output.', caveat: 'Reflective essays and philosophical writing are often abstract by nature. We weight this lightly.' });
    }

    /* 11. Genre-specific evidence */
    if (genre === 'academic') {
      const generic = [];
      const gre = /\b(?:studies|research|experts|scholars|evidence) (?:have |has )?(?:shown?|suggests?|indicates?|agree|demonstrated?)\b/gi; let m;
      while ((m = gre.exec(text))) {
        const after = text.slice(m.index, m.index + 160);
        if (!/\([A-Z][^)]*\d{4}|\[\d+/.test(after)) { generic.push(m[0]); mark(segAt(m.index), 'ai', 'Unsourced appeal to “studies” or “experts”'); }
      }
      if (generic.length >= (strict ? 1 : 2)) add({
        id: 'unsourced', family: 'specificity', dir: 'ai', strength: st(generic.length / 5),
        title: 'Unsourced appeals to research', value: `${generic.length} claims like “studies show” with no citation nearby`,
        typical: 'Academic writers usually cite immediately',
        explain: 'Models often gesture at “research” without naming any — partly because they cannot reliably cite real sources.',
        caveat: 'Early drafts and essays written without access to sources do this too.', examples: generic.slice(0, 4),
      });
      const precise = count(/\b(?:pp?\.\s?\d+|p\s?[<=>]\s?\.?\d|n\s?=\s?\d+|\d+(?:\.\d+)?\s?%|doi:|https?:\/\/doi)/gi, text);
      if (precise >= 3) add({
        id: 'precise', family: 'specificity', dir: 'human', strength: clamp(precise / 10) * 0.7,
        title: 'Precise citations and data', value: `${precise} page numbers, statistics or DOIs`,
        typical: 'Common in researched human writing',
        explain: 'Page-level citations, sample sizes and exact statistics suggest the writer was working from real sources.',
        caveat: 'These can be fabricated — HopeNoLie cannot verify sources offline, and models sometimes invent them.',
      });
    }

    let scriptInfo = null;
    if (genre === 'script') {
      const sp = parseScript(text);
      const dl = sp.dialogue;
      scriptInfo = { characters: Object.keys(sp.chars).length, lines: dl.length };
      if (dl.length >= (strict ? 6 : 8)) {
        const onNose = dl.filter((d) => /\bI (?:feel|felt|am feeling)\b|\bI['’]?m (?:so )?(?:scared|afraid|angry|sad|hurt|happy|terrified|furious|heartbroken|overwhelmed)\b|\byou (?:make|made) me feel\b|\bI just (?:want|need)(?:ed)? you to (?:know|understand)\b/i.test(d.line));
        const onRate = onNose.length / dl.length;
        if (onRate > (strict ? 0.03 : 0.07)) add({
          id: 'onnose', family: 'dialogue', dir: 'ai', strength: st((onRate - 0.03) / 0.2),
          title: 'On-the-nose emotional dialogue', value: `${onNose.length} of ${dl.length} lines state feelings outright`,
          typical: 'Produced scripts: rare · AI scripts: frequent',
          explain: 'Characters announce exactly what they feel (“I’m scared, Sarah”). Screenwriters usually bury feeling in subtext; models put it on the surface.',
          caveat: 'Early drafts, soaps, and comedy often play feelings on the nose on purpose.', examples: onNose.slice(0, 3).map((d) => `${d.who}: ${d.line}`),
        });
        const frag = dl.filter((d) => /(?:—|--|\.\.\.|…)$/.test(d.line) || words(d.line).length <= 3);
        const fragRate = frag.length / dl.length;
        if (fragRate > 0.22) add({
          id: 'fragments', family: 'dialogue', dir: 'human', strength: clamp((fragRate - 0.2) / 0.3) * 0.8,
          title: 'Interrupted, fragmentary dialogue', value: `${Math.round(fragRate * 100)}% of lines are fragments or cut off`,
          typical: 'AI dialogue tends toward complete, tidy sentences',
          explain: 'People talk over each other, trail off and answer in fragments. Dialogue with that texture is more typical of human writers.',
          caveat: 'A model asked for “naturalistic” dialogue can imitate this.',
        });
        const names = Object.keys(sp.chars).map((n) => n.charAt(0) + n.slice(1).toLowerCase()).filter((n) => /^[A-Z][a-z]{1,}$/.test(n));
        if (names.length >= 2) {
          const nameRe = new RegExp(`(?:^|[,.!?]\\s*)(?:${names.join('|')})[,.!?]|,\\s(?:${names.join('|')})[.!?,]`);
          const addressed = dl.filter((d) => nameRe.test(d.line));
          const adRate = addressed.length / dl.length;
          if (addressed.length >= (strict ? 1 : 2) && adRate > (strict ? 0.05 : 0.1)) add({
            id: 'address', family: 'dialogue', dir: 'ai', strength: st((adRate - 0.05) / 0.2),
            title: 'Characters keep saying each other’s names', value: `${addressed.length} of ${dl.length} lines address someone by name`,
            typical: 'Real conversation: rare between people who know each other',
            explain: 'People who know each other seldom use names mid-conversation (“Jake, this isn’t your fault” / “I’m scared, Maya”). Models add names to make it clear who is talking.',
            caveat: 'Writers sometimes use names deliberately for emphasis or to help readers with a large cast.',
            examples: addressed.slice(0, 3).map((d) => `${d.who}: ${d.line}`),
          });
        }
        const speakers = Object.entries(sp.chars).filter(([, ls]) => ls.length >= 4);
        if (speakers.length >= 2) {
          const feats = speakers.map(([, ls]) => {
            const ws = ls.map((l) => words(l));
            const all = ws.flat();
            return [mean(ws.map((w) => w.length)), mean(all.map((w) => w.length)), ls.filter((l) => /['’]/.test(l)).length / ls.length, ls.filter((l) => /\?/.test(l)).length / ls.length];
          });
          const disp = mean([0, 1, 2, 3].map((k) => { const col = feats.map((f) => f[k]); const m = mean(col); return m ? Math.sqrt(mean(col.map((x) => (x - m) ** 2))) / m : 0; }));
          if (disp < (strict ? 0.18 : 0.12)) add({
            id: 'voices', family: 'dialogue', dir: 'ai', strength: st((0.2 - disp) / 0.12) * 0.8,
            title: 'Characters sound alike', value: `Voice difference ${disp.toFixed(2)} across ${speakers.length} speaking characters`,
            typical: 'Distinct characters usually differ by 0.2+',
            explain: 'Line length, word choice and rhythm are nearly identical across characters — models often give everyone the same articulate voice.',
            caveat: 'Short scenes, or characters who are deliberately similar, can look this way.',
          });
          else if (disp > 0.3) add({
            id: 'voices', family: 'dialogue', dir: 'human', strength: clamp((disp - 0.28) / 0.3) * 0.6,
            title: 'Distinct character voices', value: `Voice difference ${disp.toFixed(2)} across ${speakers.length} characters`,
            typical: 'AI scripts often fall under 0.15',
            explain: 'Characters differ clearly in how long they talk, the words they use and how they ask questions.',
            caveat: 'Strong models can be prompted to differentiate voices.',
          });
        }
      }
    }

    if (genre === 'fiction' || genre === 'script') {
      const names = [...new Set(text.match(AI_NAMES) || [])];
      if (names.length) {
        AI_NAMES.lastIndex = 0; let m;
        while ((m = AI_NAMES.exec(text))) mark(segAt(m.index), 'ai', `Name heavily over-used by AI fiction: ${m[0]}`);
        add({
          id: 'names', family: 'vocabulary', dir: 'ai', strength: clamp(0.3 + 0.2 * names.length),
          title: 'Names that AI storytellers overuse', value: names.join(', '),
          typical: 'These names appear in AI fiction many times more than in published fiction',
          explain: 'When asked for a story, models repeatedly reach for the same handful of names (Elara, Kael, Lyra, Thorne…). It is a statistical quirk of how they were trained.',
          caveat: 'These are real names and lovely ones — human writers choose them too. This only matters alongside other evidence.',
        });
      }
    }

    /* 11b. Trained classifier (on-device RoBERTa — Mozilla Fakespot AI-text detector) */
    const mr = opts.model;
    if (mr && Number.isFinite(mr.pAI) && W >= 50) {
      const pm = clamp(mr.pAI, 0.001, 0.999);
      const lg = Math.log(pm / (1 - pm));
      const dir = pm >= 0.6 ? 'ai' : pm <= 0.4 ? 'human' : 'neutral';
      (mr.passages || []).forEach((ps) => {
        const pct = Math.round(ps.pAI * 100);
        if (ps.pAI < 0.8 && ps.pAI > 0.2) return;
        for (let i = segAt(ps.start); i < segs.length && segs[i].start < ps.end; i++) {
          mark(i, ps.pAI >= 0.8 ? 'ai' : 'human', `Trained classifier rated this passage ${pct}% AI`);
        }
      });
      add({
        id: 'model', family: 'model', dir, strength: dir === 'neutral' ? 0 : clamp(Math.abs(lg) / 4),
        title: 'Trained AI-text classifier (on-device)',
        value: `${Math.round(pm * 100)}% AI · ${(mr.passages || []).length} passage${(mr.passages || []).length === 1 ? '' : 's'} read`,
        typical: 'Mozilla Fakespot’s RoBERTa-base detector, fine-tuned on human vs. AI English text. Most reliable on 150+ words',
        explain: 'A RoBERTa neural network (Mozilla Fakespot’s open-source AI-text detector) that learned the statistical texture of AI writing from labelled examples, running entirely in this tab. It is the same kind of technology commercial detectors use. It catches polished AI prose that rule-based signals miss, but it cannot explain itself, which is why its verdict is shown alongside the readable signals.',
        caveat: 'Neural detectors are known to misjudge non-native English, very short passages, heavily edited text, and writing in styles under-represented in their training data. Text from the newest models may score lower than older ones.',
        examples: (mr.passages || []).slice(0, 6).map((ps, i) => `Passage ${i + 1}: ${Math.round(ps.pAI * 100)}% AI (${ps.words} words)`),
      });
    }

    /* 12. Emotional context */
    const emo = Candor.Emotion.analyze(segs, text, W, segAt, { strict });
    emo.clicheHits.forEach((c) => mark(c.seg, 'ai', `Stock emotional phrasing: ${c.label}`));
    emo.ambivalent.forEach((i) => mark(i, 'human', 'Specific, contradictory feeling in one sentence'));
    emo.signals.forEach((s) => add(s));

    /* ---------- weighting ---------- */
    const gw = GW[genre] || GW.general;
    const fairnessOn = Object.keys(FAIRNESS).filter((k) => opts[k]);
    for (const s of signals) {
      let w = gw[s.id] ?? 1;
      for (const k of fairnessOn) w *= FAIRNESS[k][s.id] ?? 1;
      if (emo.sensitive && ['burstiness', 'arc', 'specificity', 'virtue', 'uplift'].includes(s.id)) w *= 0.5;
      if (strict && s.dir === 'human' && s.id !== 'model') w *= 0.5;
      if (strict && s.id === 'model') w *= 1.5;
      s.weight = w;
      if (s.dir === 'neutral') s.strength = 0;
    }

    const fmtSig = signals.find((x) => x.id === 'format');
    const modelSig = signals.find((x) => x.id === 'model');
    if (strict && fmtSig && fmtSig.strength >= 0.7 && modelSig && modelSig.dir === 'human') {
      const full = fmtSig.strength >= 0.9;
      modelSig.weight *= full ? 0 : 0.5;
      modelSig.title += full ? ' — not counted here' : ' — counted at half weight';
      modelSig.caveat += full
        ? ' Here it was not counted: the text is strongly formatted like a chat-assistant answer, a style this model was not trained on and consistently misreads as human (its preprocessing flattens lists into run-on prose).'
        : ' Here its “human” vote was counted at half weight: the text is partly formatted like a chat-assistant answer, a style this model was not trained to recognise.';
    }

    const result = score(signals, { words: W, sensitive: emo.sensitive, mode: strict ? 'strict' : 'gentle', cautious: fairnessOn.length > 0 || emo.sensitive });

    return {
      genre, genreLabel: GENRE_LABEL[genre], genreWasAuto: !opts.genre || opts.genre === 'auto',
      words: W, sentences: segs.length, paragraphs: paras.length,
      text, segments: segs, marks, signals, emotion: emo, scriptInfo,
      fairness: fairnessOn, mode: strict ? 'strict' : 'gentle', model: mr || null, ...result,
    };
  }

  /* ---------- scoring ---------- */
  // Gentle: start leaning "human" and cap each family so none decides alone.
  // Strict: start neutral and let a strong family carry much more weight.
  const MODES = {
    gentle: { prior: -1.4, unit: 1.5, cap: 1.6, modelCap: 1.6, famMin: 0.45 },
    strict: { prior: -0.6, unit: 1.7, cap: 2.6, modelCap: 3.2, famMin: 0.6 },
  };

  function score(signals, ctx) {
    const M = MODES[ctx.mode] || MODES.strict;
    const fam = {};
    for (const s of signals) {
      const c = s.dir === 'neutral' ? 0 : (s.dir === 'ai' ? 1 : -1) * s.strength * s.weight * M.unit;
      s.contribution = c;
      fam[s.family] = (fam[s.family] || 0) + c;
    }
    let logit = M.prior;
    for (const f of Object.keys(fam)) { const c = f === 'model' ? M.modelCap : M.cap; logit += clamp(fam[f], -c, c); }
    const p = 1 / (1 + Math.exp(-logit));
    const aiFamilies = Object.values(fam).filter((v) => v >= M.famMin).length;
    const humanFamilies = Object.values(fam).filter((v) => v <= -0.3).length;
    const aiFamiliesRaw = aiFamilies;

    const strictMode = ctx.mode === 'strict';
    const tNotable = strictMode ? (ctx.cautious ? 0.88 : 0.82) : (ctx.cautious ? 0.93 : 0.88);
    const tLeaning = strictMode ? (ctx.cautious ? 0.62 : 0.55) : (ctx.cautious ? 0.74 : 0.62);
    const needNotable = strictMode ? 2 : 3;
    const needLeaning = strictMode ? 1 : 2;
    const minWords = strictMode ? 80 : 120;
    let verdict;
    if (ctx.words < minWords) verdict = 'short';
    else if (p >= tNotable && aiFamilies >= needNotable && ctx.words >= (strictMode ? 150 : 250)) verdict = 'notable';
    else if (p >= tLeaning && aiFamilies >= needLeaning) verdict = 'leaning';
    // "Human-typical" must be earned: real human evidence, and no AI family carrying weight.
    else if (p <= (strictMode ? 0.15 : 0.2) && humanFamilies >= ((strictMode && !(fam.model <= -1)) ? 2 : 1) && Object.values(fam).every((v) => v < M.famMin)) verdict = 'human';
    else verdict = 'inconclusive';

    // How much HopeNoLie trusts its own reading: more text, and agreement between the trained model and the rules, both help.
    let selfConfidence = 'low';
    const hasModel = typeof fam.model === 'number';
    const rulesLean = Object.entries(fam).filter(([f]) => f !== 'model').reduce((a, [, v]) => a + v, 0);
    const agree = hasModel && Math.sign(fam.model) === Math.sign(rulesLean) && Math.abs(rulesLean) >= 0.5;
    if (ctx.words >= 150 && hasModel) selfConfidence = 'moderate';
    if (ctx.words >= 300 && agree && Math.abs(fam.model) >= 1.5) selfConfidence = 'high';
    if (!hasModel && ctx.words >= 500 && signals.filter((s) => s.dir !== 'neutral').length >= 4) selfConfidence = 'moderate';

    return { p, logit, families: fam, aiFamilies, humanFamilies, verdict, selfConfidence, thresholds: { tNotable, tLeaning } };
  }

  return { analyze, segment, detectGenre, GENRE_LABEL };
})();
