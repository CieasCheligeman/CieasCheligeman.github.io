'use strict';
/*
 * HopeNoLie — emotional context reader.
 *
 * Reads *how* feeling moves through a text, not just which words appear:
 *  - the emotional arc (does feeling rise, fall, contradict itself, or stay evenly mild?)
 *  - telling vs. living emotion (stock phrases like “a wave of sadness washed over her”)
 *  - the “uplift ending” (a tidy moral about resilience bolted onto the close)
 *  - ambivalence (people often feel two incompatible things at once, specifically)
 *  - sensitive context (grief, illness, trauma) — which makes HopeNoLie MORE cautious, never less.
 */
window.Candor = window.Candor || {};

Candor.Emotion = (() => {
  const { clamp, mean, sd, words, per1k } = Candor.Util;

  const LEX_SRC = `love:3 loved:3 loving:2 joy:3 joyful:3 happy:2 happiness:2 glad:2 delight:3 delighted:3 hope:2 hopeful:2
  warm:1 warmth:2 laugh:2 laughed:2 laughing:2 laughter:2 smile:2 smiled:2 proud:2 grateful:2 thankful:2 calm:1 peace:2 peaceful:2
  relief:2 relieved:2 beautiful:2 bright:1 wonder:1 wonderful:2 excited:2 exciting:2 safe:1 kind:1 gentle:1 tender:2 comfort:2
  comforting:2 cherish:2 cherished:2 thrill:2 thrilled:2 triumph:2 hug:2 hugged:2 sweet:1 fun:2 free:1 amazing:2 great:1 good:1
  nice:1 best:2 celebrate:2 bliss:3 content:1 adore:3 lovely:2 grin:2 grinned:2 cheer:2 cheerful:2 playful:1 brave:1 alive:1
  awe:2 inspired:2 inspiring:2 healed:2 healing:1 together:1 belong:1
  hate:-3 hated:-3 sad:-2 sadness:-2 sorrow:-3 grief:-3 grieving:-3 cry:-2 cried:-2 crying:-2 tears:-2 sob:-3 sobbed:-3
  angry:-2 anger:-2 rage:-3 furious:-3 fear:-2 feared:-2 afraid:-2 scared:-2 terrified:-3 terror:-3 alone:-2 lonely:-2
  loneliness:-2 hurt:-2 pain:-2 painful:-2 ache:-2 ached:-2 aching:-2 broke:-1 broken:-2 lost:-1 loss:-2 die:-3 died:-3 dying:-3
  death:-3 dead:-3 funeral:-3 sick:-2 ill:-1 ashamed:-2 shame:-2 guilt:-2 guilty:-2 worry:-1 worried:-2 anxious:-2 anxiety:-2
  panic:-2 dread:-2 bitter:-2 cold:-1 empty:-2 numb:-2 tired:-1 exhausted:-2 miss:-1 missed:-1 sorry:-1 regret:-2 awful:-2
  terrible:-2 horrible:-2 ugly:-2 worst:-2 fail:-2 failed:-2 failure:-2 scream:-2 screamed:-2 bleed:-2 blood:-2 wound:-2
  desperate:-2 hopeless:-3 miserable:-3 jealous:-2 betray:-3 betrayed:-3 abandoned:-3 heartbroken:-3 devastated:-3 despair:-3
  agony:-3 cruel:-2 sick:-2 nauseous:-2 humiliated:-3 resent:-2 resented:-2 trapped:-2 helpless:-2 worthless:-3 scared:-2
  disgust:-2 disgusted:-2 hollow:-2 shaking:-1 trembling:-1 alone:-2 gone:-1 cancer:-2 hospital:-1`;

  const LEX = new Map();
  LEX_SRC.split(/\s+/).filter(Boolean).forEach((p) => { const [w, v] = p.split(':'); LEX.set(w, Number(v)); });

  function valenceOf(w) {
    if (LEX.has(w)) return LEX.get(w);
    for (const suf of ['s', 'ed', 'ing', 'ly', 'ness']) {
      if (w.endsWith(suf)) { const stem = w.slice(0, -suf.length); if (LEX.has(stem)) return LEX.get(stem); }
    }
    return 0;
  }
  const NEGATORS = new Set(['not', 'never', 'no', 'nothing', 'hardly', 'barely', "n't", 'without', 'nobody', 'neither', 'nor']);

  /* Stock emotional phrasing that language models reach for constantly. Humans use these too — that's why weight is modest. */
  const CLICHES = [
    ["breath (?:she|he|i|they) (?:didn['’]?t|did not) (?:know|realize) (?:she|he|i|they) (?:was|were|had been) holding", 'the “breath she didn’t know she was holding” line'],
    ['a (?:single |lone )?tear (?:rolled|slid|trickled|traced|streamed|escaped)', 'a single tear rolling down'],
    ['(?:heart|pulse) (?:was )?(?:pounding|racing|hammering|thundering) (?:in|against)', 'heart pounding in the chest'],
    ['eyes (?:sparkl|glisten|shimmer|gleam|shin)\\w* with', 'eyes sparkling/glistening with emotion'],
    ['(?:a )?(?:small |faint |slow |soft |wry )?smile (?:tugg|play|creep)\\w* (?:at|on|across)', 'a smile tugging at the lips'],
    ['sen(?:t|ding) (?:a )?(?:shiver|chill)s? (?:down|up)', 'shivers down the spine'],
    ['time (?:seemed to )?(?:stood|stand|stop|stopped) still', 'time standing still'],
    ['the air (?:was |grew |felt )?(?:thick|heavy|electric|charged) with', 'air thick with tension'],
    ['(?:felt|feel|feeling|feels) (?:a )?(?:sudden )?(?:wave|surge|pang|rush|flicker|flood|knot|twinge|swell) of', 'a “wave of [emotion]” — feeling named, not lived'],
    ['(?:wave|surge|flood) of (?:\\w+ )?(?:emotion|relief|grief|sadness|joy|guilt|warmth|nostalgia) (?:washed|swept|crashed)', 'emotion “washing over” a character'],
    ['a (?:mix|mixture|blend|cocktail|swirl|whirlwind) of (?:\\w+ )?(?:\\w+ and \\w+|emotions)', 'a “mix of [emotion] and [emotion]”'],
    ["couldn['’]?t help but (?:feel|smile|wonder|notice|think)", '“couldn’t help but…”'],
    ['(?:let out|released|exhaled) a (?:shaky |long |deep |slow )?(?:breath|sigh)', 'releasing a breath'],
    ['barely (?:above|more than) a whisper', 'voice barely above a whisper'],
    ['(?:a|the) (?:flicker|glimmer|spark|hint) of (?:hope|recognition|something|understanding|fear)', 'a flicker of hope'],
    ['(?:echo|echoed|echoes|echoing) (?:through|in|across) (?:the|her|his|my|their)', 'words echoing through the room'],
    ['the (?:silence|quiet) (?:stretched|hung|settled|lingered)', 'the silence stretching'],
    ['in (?:that|this) moment,? (?:she|he|i|they) (?:knew|realized|understood)', '“in that moment, she knew”'],
    ['(?:nothing|everything) would (?:ever )?be the same', '“nothing would ever be the same”'],
    ['(?:hearts?|souls?|fates?|lives) (?:forever )?(?:intertwined|entwined)', 'intertwined hearts/souls'],
    ['a (?:sense|feeling) of (?:profound |deep |quiet |overwhelming )?(?:peace|belonging|purpose|calm|unease|dread)', 'a “sense of [feeling]”'],
  ].map(([src, label]) => ({ re: new RegExp('\\b' + src, 'gi'), label }));

  const VIRTUES = /\b(resilience|resilient|perseverance|empathy|compassion|connection|growth|journey|strength|unity|belonging|authenticity|healing|transformation|gratitude|kindness|courage|self-discovery|human spirit|the power of|hope)\b/gi;
  const UPLIFT_CLOSE = /\b(reminder that|the power of|we (?:can|must|all)|together|never truly alone|light (?:in|at the end of)|the human spirit|what (?:truly|really) matters|a brighter|journey)\b/i;

  const RESOLVE = /\b(for the first time in|anyway\b|less like [^.]{1,40} and more like|that was enough|that(?:'|’)?s what (?:matters|counts)|a little less alone|began to (?:ease|lift|fade|soften|clear)|could (?:finally )?breathe|rarely permanent|flowing again|(?:she|he|they|I) (?:smiled|laughed)(?: anyway| for the first time)|we(?:'|’)?re here now|(?:it|she|he) (?:was|is) going to be (?:okay|ok|alright|all right))/i;

  const SENSITIVE = /\b(grief|grieving|funeral|died|death|dying|passed away|cancer|chemo|hospice|miscarriage|stillborn|abuse[d]?|assault(?:ed)?|rape[d]?|trauma|ptsd|depress(?:ion|ed)|suicid\w*|self[- ]harm|overdose|divorce|eating disorder|anorexia|bulimia|panic attacks?|bipolar|addiction|relapse|chronic (?:pain|illness)|diagnos(?:is|ed)|widowed|orphaned|refugee|deport(?:ed|ation)?)\b/gi;
  const CRISIS = /\b(suicid\w*|kill (?:myself|me)|end (?:my|it all)|self[- ]harm|cutting myself|don['’]?t want to (?:be alive|live|exist))\b/i;

  function sentenceValence(text) {
    const toks = words(text.toLowerCase());
    let sum = 0, pos = 0, neg = 0, hits = 0;
    for (let i = 0; i < toks.length; i++) {
      let v = valenceOf(toks[i]);
      if (!v) continue;
      const window3 = toks.slice(Math.max(0, i - 3), i);
      if (window3.some((t) => NEGATORS.has(t) || /n['’]t$/.test(t))) v = -v * 0.6;
      sum += v; hits++;
      if (v > 0) pos++; else neg++;
    }
    return { v: toks.length ? sum / Math.sqrt(toks.length) : 0, pos, neg, hits };
  }

  /**
   * @param {Array<{text:string,start:number,end:number}>} segs
   * @param {string} text
   * @param {number} W  word count
   * @param {(offset:number)=>number} segAt
   */
  function analyze(segs, text, W, segAt, opts = {}) {
    const strict = !!opts.strict;
    const per = segs.map((s) => sentenceValence(s.text));
    const raw = per.map((p) => p.v);
    const smooth = raw.map((_, i) => mean(raw.slice(Math.max(0, i - 1), i + 2)));
    const emoHits = per.reduce((a, p) => a + p.hits, 0);

    // Arc shape
    let changes = 0, lastSign = 0;
    for (const v of smooth) {
      const sgn = v > 0.15 ? 1 : v < -0.15 ? -1 : 0;
      if (sgn && lastSign && sgn !== lastSign) changes++;
      if (sgn) lastSign = sgn;
    }
    const arcSd = sd(smooth);
    const arcMean = mean(raw);
    const changeRate = smooth.length ? changes / smooth.length : 0;

    // Cliches
    const clicheHits = [];
    for (const c of CLICHES) {
      c.re.lastIndex = 0; let m;
      while ((m = c.re.exec(text))) clicheHits.push({ at: m.index, len: m[0].length, label: c.label, seg: segAt(m.index) });
    }

    // Virtues and uplift ending
    const virtueAll = (text.match(VIRTUES) || []).length;
    const tailStartSeg = Math.max(0, Math.floor(segs.length * 0.85));
    const tailSegs = segs.slice(tailStartSeg);
    const tailText = tailSegs.map((s) => s.text).join(' ');
    const tailVal = mean(raw.slice(tailStartSeg));
    const tailVirtues = (tailText.match(VIRTUES) || []).length;
    const moralUplift = segs.length >= 6 && tailVal > arcMean + 0.2 && tailVirtues >= 2 && UPLIFT_CLOSE.test(tailText);
    // The quieter modern version: a neat, resolving last beat ("…felt less like an absence and more like a pause").
    const lastTwo = segs.slice(-2).map((x) => x.text).join(' ');
    const resolveHit = RESOLVE.exec(lastTwo);
    const resolved = segs.length >= 8 && !!resolveHit;
    const uplift = moralUplift || resolved;

    // Ambivalence (mixed feeling inside one sentence, joined by contrast), excluding the stock "mix of X and Y"
    const ambivalent = [];
    segs.forEach((s, i) => {
      if (per[i].pos && per[i].neg && /\b(but|yet|and still|even though|although|still)\b/i.test(s.text) && !/\b(mix|mixture|blend) of\b/i.test(s.text)) ambivalent.push(i);
    });

    // Sensitive context
    const sensitiveTerms = [...new Set((text.match(SENSITIVE) || []).map((t) => t.toLowerCase()))];
    const firstPerson = (text.match(/\b(I|me|my|mine|myself)\b/g) || []).length;
    const sensitive = sensitiveTerms.length >= 1 && firstPerson / Math.max(W, 1) > 0.025;
    const crisis = CRISIS.test(text);

    const signals = [];
    const clicheDensity = per1k(clicheHits.length, W);
    if (clicheHits.length) {
      signals.push({
        id: 'cliche', family: 'emotion', dir: clicheDensity >= (strict ? 0.5 : 1.5) ? 'ai' : 'neutral',
        strength: strict ? Math.max(0.3, clamp((clicheDensity - 0.5) / 4)) : clamp((clicheDensity - 1) / 4), title: 'Stock emotional phrasing',
        value: `${clicheHits.length} phrase${clicheHits.length > 1 ? 's' : ''} (${clicheDensity.toFixed(1)} per 1,000 words)`,
        typical: 'Human prose: usually under 1.5 per 1,000 · AI fiction: often 3+',
        explain: 'Language models describe feelings with a small, well-worn set of phrases — feelings are announced (“a wave of grief washed over her”) rather than shown through particular, odd, lived detail.',
        caveat: 'Plenty of human writers — especially in romance, fan fiction and early drafts — use these phrases too. A few on their own mean nothing.',
        examples: [...new Set(clicheHits.map((c) => c.label))].slice(0, 6),
      });
    }

    const virtueDensity = per1k(virtueAll, W);
    if (W >= 150 && virtueAll >= 3 && virtueDensity > (strict ? 3 : 6)) {
      signals.push({
        id: 'virtue', family: 'emotion', dir: 'ai', strength: clamp((virtueDensity - (strict ? 2 : 6)) / 10),
        title: 'Abstract feeling-words instead of specific ones',
        value: `${virtueAll} uses (${virtueDensity.toFixed(1)} per 1,000 words)`,
        typical: 'Usually under 6 per 1,000 words',
        explain: 'Words like “resilience”, “connection” and “journey” name an emotional idea without anchoring it in a particular person, place or moment. Models lean on them heavily.',
        caveat: 'Reflective, therapeutic and personal-statement writing uses these words legitimately — often because the writer was coached to.',
        examples: [...new Set((text.match(VIRTUES) || []).map((v) => v.toLowerCase()))].slice(0, 8),
      });
    }

    if (uplift) {
      signals.push({
        id: 'uplift', family: 'emotion', dir: 'ai', strength: moralUplift && resolved ? 0.75 : 0.55,
        title: moralUplift ? 'A tidy, uplifting moral at the end' : 'A neatly resolving final beat',
        value: moralUplift
          ? `Closing tone rises ${(tailVal - arcMean).toFixed(2)} above the average, with ${tailVirtues} abstract virtue words`
          : `The last lines resolve the feeling with “${resolveHit[0]}”`,
        typical: 'Many human pieces end unresolved, wry, or simply stop',
        explain: 'Models are trained to be encouraging, so they often wrap up with a lesson about hope, growth or the human spirit — even when the piece has not earned it.',
        caveat: 'Students are taught to end essays this way, and many sincere writers choose hope on purpose.',
        examples: [tailText.slice(0, 180) + (tailText.length > 180 ? '…' : '')],
      });
    }

    if (emoHits >= 10 && segs.length >= 10) {
      if (arcSd < (strict ? 0.2 : 0.14) && arcMean > (strict ? -0.05 : 0.05)) {
        signals.push({
          id: 'arc', family: 'emotion', dir: 'ai', strength: clamp((0.16 - arcSd) / 0.12) * 0.6,
          title: 'An evenly mild emotional temperature',
          value: `Arc variation ${arcSd.toFixed(2)}, ${changes} mood reversals`,
          typical: 'Human writing usually swings, contradicts itself, or lingers in one hard place',
          explain: 'Feeling in this text stays at a steady, gently positive level. Models smooth emotion out; people tend to run hot and cold.',
          caveat: 'Calm, measured writing is a legitimate style — and some people write about painful things in a deliberately flat voice. We weight this lightly.',
          examples: [],
        });
      } else if (changeRate > 0.18 && arcSd > 0.35) {
        signals.push({
          id: 'arc', family: 'emotion', dir: 'human', strength: clamp((changeRate - 0.15) / 0.3) * 0.6,
          title: 'An uneven, living emotional arc',
          value: `Arc variation ${arcSd.toFixed(2)}, ${changes} mood reversals`,
          typical: 'AI drafts tend to stay smooth and gently positive',
          explain: 'Feeling here lurches and reverses the way people’s feelings do. Models can imitate this when asked, but rarely do it unprompted.',
          caveat: 'A model prompted to write “raw” or “messy” emotion can produce a jagged arc too.',
          examples: [],
        });
      }
    }

    if (ambivalent.length >= 2) {
      signals.push({
        id: 'ambivalence', family: 'emotion', dir: 'human', strength: clamp(ambivalent.length / 6) * 0.7,
        title: 'Specific, contradictory feelings',
        value: `${ambivalent.length} sentences hold opposing feelings at once`,
        typical: 'Common in personal writing; less common in unprompted AI text',
        explain: 'People often feel two incompatible things about the same moment and say so plainly. Models tend to label this generically (“a mix of excitement and nerves”), which we deliberately don’t count here.',
        caveat: 'This is a gentle signal — some AI text includes contrast too.',
        examples: ambivalent.slice(0, 3).map((i) => segs[i].text.slice(0, 160)),
      });
    }

    return {
      arc: smooth, raw, arcSd, arcMean, changes, emoHits, clicheHits, ambivalent,
      sensitive, sensitiveTerms, crisis, signals,
    };
  }

  return { analyze };
})();
