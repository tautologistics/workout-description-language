/**
 * What each part of a workout's text is, so that a page can color it: the block
 * around the work, how much, which movement, the weight, the rest.
 *
 * It reads the text without the core, because the browse page never loads it
 * (see browse-model.js), and because the editor colors half-typed lines that
 * don't parse. The grammar in `spec/` stays the one that says what a line means;
 * `packages/core/test/workout-parts.test.ts` holds this to it over every workout
 * in the repo. The parts of a line, joined, are that line, character for character.
 */

const N = String.raw`\d+(?:\.\d+)?`;
const GAP = String.raw`(?:-|\s*)`;
const LIMB = '(?:arm|leg|side|hand|direction)';
const EACH = String.raw`(?:each|per|ea)\s*${LIMB}\b`;
const UNIT = '(?:calories|calorie|cals?|c|reps?|kilomet(?:er|re)s?|kms?|k|met(?:er|re)s?|miles?|mi|feet|foot|ft|yards?|yds?'
  + '|minutes?|mins?|m|seconds?|secs?|s|hours?|hrs?|h)';
const END = String.raw`(?=[\s/,]|$)`;
const TIME = String.raw`(?:\d+(?::[0-5]\d){1,2}|${N}${GAP}(?:hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)(?![a-z])(?:\s*${N}${GAP}(?:minutes?|mins?|m|seconds?|secs?|s)(?![a-z]))*)`;
const MAX = String.raw`(?:max(?![a-z])|amrap\b(?!\s*\d))(?:${GAP}(?:effort|distance|${UNIT})\b)?`;
/** An amount that says what it is: it has a unit, or it is a range or a run. */
const MEASURED = `(?:${TIME}\\s+${MAX}`
  + String.raw`|\d+(?:\s*\.\.\s*\d+)+(?:${GAP}${UNIT}\b)?`
  + String.raw`|\d+(?:[-–]\d+){2,}(?:${GAP}${UNIT}\b)?`
  + String.raw`|\d+(?:\s*[-–]\s*|\s+to\s+)\d+(?:${GAP}${UNIT}\b|[a-z]+)?`
  + String.raw`|\d+\+(?:${GAP}reps?\b)?|${TIME}`
  + String.raw`|${N}${GAP}${UNIT}\b)${END}`;
const STATED = `(?:${MEASURED}|${MAX}${END})`;
const COUNT = String.raw`\d+${END}(?!${GAP}(?:degrees?|deg|handed|way)\b)`;
const SETS = String.raw`(?:\d+\s*[x×]\s*|\d+${GAP}(?:rounds|sets)\s+(?:(?:[x×]|of\b)\s*)?|\d+${GAP}(?:round|set)\s+(?:[x×]|of\b)\s*)`;
const SIDE = String.raw`(?:/${LIMB}\b|\s+\((?:both|split|per-side|total|${EACH})\)|\s+${EACH})`;
const UNTIL = String.raw`until\s+(?:hr|heart\s*rate|power)\s*(?:[<>]|below|under|above|over)\s*(?:zone\s*)?z?${N}(?:\s*(?:bpm|watts|w)\b)?`;

const sticky = (source, flags = 'iy') => new RegExp(source, flags);

// --- a weight that needs no `@`, by its unit or behind the sets and reps ---
const TIMES = String.raw`\s*[x×]\s*`;
const WEIGHT = String.raw`${N}${GAP}(?:pounds?|kilograms?|kilos?|lbs?|kgs?|#)(?!\w)`;
const BY_WEIGHT = String.raw`(?:(?:\d+${TIMES})?${WEIGHT}|${N}%(?:\s+(?:1rm|tm)\b)?|${N}x\s+bw\b|${N}(?!${GAP}(?:${UNIT}|reps?)\b))(?=\s|,|$)`;
/** `5x5x225lb`: the sets and reps, the sign, and the weight. */
const SETS_BY_WEIGHT = sticky(String.raw`(${SETS}(?:\d+(?:\s*[-–]\s*\d+|\+)?|max)(?:${GAP}reps?\b)?)(${TIMES})(${BY_WEIGHT})`);
const WEIGHT_FIRST = sticky(String.raw`\s+(?:2${TIMES})?${WEIGHT}(?=\s+\S)`);
const WEIGHT_ALONE = sticky(String.raw`\s*${WEIGHT}(?=\s+\S)`);

/** The amount a step opens with. */
const LEAD = [
  sticky(String.raw`\d+\s+[x×](?!\w)(?=\s+(?!max\b|amrap\b)(?:[^\s\d]|${WEIGHT}))`, 'y'),   // `10 X Abs` is ten of a movement called X Abs
  sticky(String.raw`(?:${UNTIL}|${SETS}(?:${STATED}|${COUNT})|\d+${GAP}(?:rounds|sets)\b|\d+[x×](?!\w)|${STATED}|${COUNT})${SIDE}?(?:\s+of\b)?(?=\s+\S)`),
];

/** What may stand after a movement's name, up to the next comma or `@`. The `true` ones may follow a weight too. */
const TRAILING = [
  ['load', sticky(String.raw`\(\s*(?:(?:wo)?men|[wm])?\s*${N}\s*[a-z#]*\s*/\s*(?:(?:wo)?men|[wm])?\s*${N}\s*[a-z#]*\s*\)`)],
  ['detail', sticky(String.raw`\([^)]+\)`)],
  ['amount', sticky(UNTIL)],
  ['amount', SETS_BY_WEIGHT, true],
  ['load', sticky(WEIGHT)],
  ['amount', sticky(String.raw`${SETS}(?:${STATED}|${COUNT})${SIDE}?`), true],
  ['amount', sticky(String.raw`[x×]\s*\d+(?:${GAP}(?:rounds?|sets?))?(?!\w)`), true],
  ['amount', sticky(String.raw`(?:for\s+)?\d+${GAP}(?:rounds?|sets?)\b`), true],
  ['amount', sticky(String.raw`(?:for\s+|[x×]\s*)?${MEASURED}${SIDE}?`)],
  ['amount', sticky(`${COUNT}${SIDE}`)],
  ['detail', sticky(`${EACH}`), true],
  ['detail', sticky(String.raw`(?:first|second|left|right)\s*(?:arm|leg|side)\b`), true],
  ['detail', sticky(String.raw`(?:shared|synchronized|each|alternating|alt|unbroken|building|reversed|unscored)\b`), true],
];

/**
 * A word that says nothing without its number, so the `8 x5` of `RPE 8 x5` isn't
 * eight sets. In `zone 2 x 20min` more than a set count follows, and it is two.
 */
const NUMBERED = sticky(String.raw`\b(?:(?:rpe|rir|zone|level)\s+\d+|tempo\s+(?:\d\dX\d|\d{3,4}))(?!\w|${GAP}(?:rounds?|sets?)\b)(?!\s*[x×]\s*(?!\d+(?:${GAP}(?:rounds?|sets?))?\s*$))`, 'gi');

/**
 * Where the parts after a name begin, and which they are. They run to the end of
 * the text or they aren't parts: the `2` of `Bear Walk 2` is in the name.
 */
function trailing(text, afterLoad = false) {
  const from = new Map([[text.length, []]]);
  const numbered = [...text.matchAll(NUMBERED)].map((m) => [m.index, m.index + m[0].length]);
  for (const { index } of [...text.matchAll(/(?<=\s)\S|\(/g)].reverse()) {
    if (numbered.some(([start, end]) => start < index && index < end)) continue;
    for (const [part, re, either] of TRAILING) {
      if (afterLoad && !either) continue;
      re.lastIndex = index;
      const m = re.exec(text);
      if (!m) continue;
      const end = index + m[0].length;
      const next = end + text.slice(end).match(/^\s*/)[0].length;
      if (!from.has(next)) continue;
      const [sets, sign] = re === SETS_BY_WEIGHT ? [index + m[1].length, index + m[1].length + m[2].length] : [];
      from.set(index, [...(sets ? [['amount', index, sets], ['mark', sets, sign], ['load', sign, end]] : [[part, index, end]]), ...from.get(next)]);
      break;
    }
  }
  const starts = [...from.keys()].filter((at) => at > 0);
  return from.get(Math.min(...starts)) ?? [];
}

class Line {
  parts = [];
  /** `text` as a `part`, with the spaces around it left out of it. */
  add(part, text) {
    const [, before, said, after] = text.match(/^(\s*)([^]*?)(\s*)$/);
    for (const [p, t] of [['', before], [part, said], ['', after]]) if (t) this.parts.push({ part: p, text: t });
  }

  /** A name and what trails it. */
  named(part, text) {
    let at = 0;
    for (const [p, start, end] of trailing(text, part === 'load')) {
      if (!at) this.add(part, text.slice(0, start));
      else this.add('', text.slice(at, start));
      this.add(p, text.slice(start, end));
      at = end;
    }
    if (!at) this.add(part, text);
    else this.add('', text.slice(at));
  }

  // --- a step ---

  step(text) {
    let at = text.search(/\S|$/);
    const weighed = past(SETS_BY_WEIGHT, text, at) > 0 && /^\s+\S/.test(text.slice(past(SETS_BY_WEIGHT, text, at)));
    SETS_BY_WEIGHT.lastIndex = at;
    const all = weighed && SETS_BY_WEIGHT.exec(text);
    const lead = !all && LEAD.map((re) => { re.lastIndex = text.search(/\S|$/); return re.exec(text); }).find(Boolean);
    if (all) {
      this.add('amount', text.slice(0, at) + all[1]);
      this.add('mark', all[2]);
      this.add('load', all[3]);
      at += all[0].length;
    } else if (lead) {
      at = lead.index + lead[0].length;
      this.add('amount', text.slice(0, at));
    } else at = 0;
    const heavy = all ? -1 : past(lead ? WEIGHT_FIRST : WEIGHT_ALONE, text, at);
    if (heavy > 0) { this.add('load', text.slice(at, heavy)); at = heavy; }
    const alt = text.slice(at).match(/^\s*alt(?:ernating)?\b(?=\s+\S)/i);
    if (alt) { this.add('detail', alt[0]); at += alt[0].length; }

    let end = edge(text, at, OR);
    this.named('movement', text.slice(at, end));
    while (end < text.length) {
      at = end;
      if (/^@[a-z]/i.test(text.slice(at, at + 2))) {
        const flag = text.slice(at).match(/^@[^\s,]+/)[0];
        this.add('detail', flag);
        end = edge(text, at + flag.length, OR);
        this.named('detail', text.slice(at + flag.length, end));
      } else if (text[at] === '@') {
        end = edge(text, at + 1, OR_STEP);
        this.named('load', text.slice(at, end));
      } else if (text[at] === ',') {
        this.add('mark', ',');
        end = this.modifier(text, at + 1);
      } else {
        const [or] = text.slice(at).match(/^(?:or\b|\||\/)/i);
        this.add('mark', or);
        return this.step(text.slice(at + or.length));
      }
    }
  }

  /** What follows a comma, up to the next one. */
  modifier(text, at) {
    const next = edge(text, at, OR);
    const said = text.slice(at, next);
    if (!said.trim() && text[next] === '@') { this.add('', said); return next; }
    // What may trail a name follows a space, so give it one to be found by.
    const body = ` ${said.trimStart()}`;
    const found = trailing(body);
    if (found[0]?.[1] === 1) {
      this.add('', said.slice(0, said.length - body.length + 1));
      let from = 1;
      for (const [part, start, end] of found) {
        this.add('', body.slice(from, start));
        this.add(part, body.slice(start, end));
        from = end;
      }
      this.add('', body.slice(from));
      return next;
    }
    const end = edge(text, at, null);
    const all = text.slice(at, end);
    const word = all.trimStart();
    this.add(REST.test(word) ? 'rest'
      : /^wearing\b/i.test(word) ? 'load'
      : /^[+-]\s*\d.*\beach\s*round\b/i.test(word) ? 'amount'
      : 'detail', all);
    return end;
  }

  // --- a block's header ---

  header(text) {
    let first = true;
    const tabata = text.slice(0, tabataSays(text));
    if (tabata) { this.add('clock', tabata); first = false; }
    for (let at = tabata.length, end; at < text.length; at = end) {
      if (text[at] === ',') { this.add('mark', ','); end = at + 1; first = false; continue; }
      const rest = text.slice(at);
      const time = rest.match(/^\s*for\s*time\b/i);
      if (time) { this.add('clock', time[0]); end = at + time[0].length; continue; }
      const load = text[at] === '@' ? 1 : 0;
      const stop = rest.slice(load).search(/[,@]|\s+for\s*time\b/i);
      end = stop < 0 ? text.length : at + load + stop;
      const said = text.slice(at, end);
      if (load) this.add('load', said);
      else this.kind(said, first || (at === tabata.length && !!tabata));
    }
  }

  kind(text, first) {
    const said = text.trim();
    const rft = text.match(/^(\s*\d+)(\s*rft\s*)$/i);
    if (rft) { this.add('repeat', rft[1]); this.add('clock', rft[2]); return; }
    const forTime = text.match(/^(\s*rft\s*)([x×]?\s*\d+(?:\s*rounds?)?\s*)$/i);
    if (forTime) { this.add('clock', forTime[1]); this.add('repeat', forTime[2]); return; }
    this.add(CLOCK.test(said) ? 'clock'
      : REPEAT.test(said) ? 'repeat'
      : ORDER.test(said) ? 'order'
      : first ? 'section'
      : REST.test(said) ? 'rest'
      : /^wearing\b/i.test(said) ? 'load' : 'detail', text);
  }

  // --- any line ---

  /** One statement: a line, or one of the entries inside braces. Says which kind it was. */
  say(text, { variant = false, loads = false, bare = false, tabata = false } = {}) {
    const dash = text.match(/^-\s+|^-$/)?.[0] ?? '';
    const said = text.slice(dash.length);
    const score = !variant && said.match(/^((?:score|on\s*cap|tiebreak)\s*:)([^]*)$/i);
    if (score && !dash) {
      this.add('score', score[1]);
      this.add('score', score[2]);
      return 'score';
    }
    if (!variant && !dash && RESTS.test(said)) { this.add('rest', said); return 'rest'; }
    const key = !variant && said.match(/^(loads\s*)(:)/i);
    if (loads || key) {
      this.add('mark', dash);
      if (key) { this.add('load', key[1]); this.add('mark', key[2]); }
      for (let at = key ? key[0].length : 0, end; at <= said.length; at = end + 1) {
        end = edge(said, at, null);
        this.add('load', said.slice(at, end));
        if (end < said.length) this.add('mark', ',');
      }
      return 'loads';
    }
    if (variant) {
      const [, key, tail] = said.match(/^([^:]*)(:?[^]*)$/);
      this.add(/^:\s*[^\s{]/.test(tail) ? 'movement' : 'section', key);
      this.add('mark', tail.slice(0, 1));
      if (!this.braces(tail.slice(1), { variant })) this.add('load', tail.slice(1));
      return 'variant';
    }
    const brace = said.match(/^([^{"]*:)(\s*\{[^]*)$/);
    const body = said.match(/^(every\s[^]*?|work\s[^]*?|min(?:ute)?\s+\d+):(?![0-5]\d\b)(\s*\S[^]*)$/i);
    if (tabata && !bare && isTabataFacts(said)) { this.add('mark', dash); this.add('clock', said); return 'step'; }
    const one = !brace && !bare && !/:$/.test(said) && !isBare(said) && tabataLine(said);
    if (one) {
      this.add('mark', dash);
      const step = said.slice(one);
      const after = tabataAfter(step, said.slice(0, one));
      this.add('clock', said.slice(0, one));
      this.step(step.slice(0, after));
      this.add('clock', step.slice(after));
      return 'step';
    }
    if (/:$/.test(said) || brace || body || bare) {
      this.add('mark', dash);
      const head = brace ? brace[1].slice(0, -1) : body ? body[1] : bare ? said : said.slice(0, -1);
      this.header(head);
      if (!bare) this.add('mark', ':');
      if (brace) { if (!this.braces(brace[2])) this.add('', brace[2]); }
      else if (body) {
        const lead = body[2].match(/^\s*/)[0];
        this.add('', lead);
        this.say(body[2].slice(lead.length));
      }
      if (TABATA_OPENS.test(head)) return 'section';
      return this.parts.some((p) => /clock|repeat|order/.test(p.part)) ? 'header' : 'section';
    }
    this.add('mark', dash);
    if (REST_LINE.test(said)) { this.add('rest', said); return 'rest'; }
    this.step(said);
    return 'step';
  }

  /** `{ … }` on one line, each entry a line of its own. False if that isn't what this is. */
  braces(text, options) {
    const m = text.match(/^(\s*\{)([^]*)(\})([^]*)$/);
    if (!m) return false;
    this.add('mark', m[1]);
    let at = 0;
    while (at <= m[2].length) {
      const end = edge(m[2], at, null);
      const [, before, entry] = m[2].slice(at, end).match(/^(\s*)([^]*)$/);
      this.add('', before);
      if (entry) this.say(entry.trimEnd(), options);
      this.add('', entry.slice(entry.trimEnd().length));
      if (end < m[2].length) this.add('mark', ',');
      at = end + 1;
    }
    this.add('mark', m[3]);
    if (m[4]) this.add(/^\s*score\s*:/i.test(m[4]) ? 'score' : '', m[4]);
    return true;
  }
}

const CLOCK = /^(?:amrap|e\d*mom|every|work|cap|build|min(?:ute)?\s*\d+$|for\s+\d[^]*)(?!\w)/i;
const REPEAT = /^\d+(?:\s*(?:rounds?|sets?|attempts?)|(?:\.\.\d+|[-–]\d+)+(?:\s*[a-z]+)?)$/i;
/** A rest after a comma, said either way round: `rest 90s`, `90s rest`. */
const REST = /^(?:rest\b|\d[^]*\srest\s*$)/i;
const SUPERSET = String.raw`superset(?:\s*[x×]\s*\d+(?:\s*(?:rounds?|sets?))?)?|\d+\s*(?:[x×]|rounds?|sets?)\s*(?:of\s+)?superset`;
const ORDER = new RegExp(String.raw`^(?:team\s*of\s*\d+|partner\s*rotation|any\s*order|${SUPERSET}|complex|sequence|choice)$`, 'i');

// --- a header without its colon ---

const LONG = String.raw`(?:${TIME}|\d+)`;
const ROUNDS = String.raw`\d+\s*(?:rounds?|sets?|attempts?)|\d+(?:(?:\.\.\d+)+|(?:[-–]\d+){2,})(?:\s*(?:min|mi|km|ft|yd|cal|m|s))?`;
/** A line that is a rest: `restOf` in the core, whose dash says nothing. `50m rest` is a distance. */
const REST_LINE = new RegExp(String.raw`^(?:rest(?!\w|-[a-z])|(?!\d{2,}\s*m\s)(?:[\d:]+\s*[a-z]*\s*(?:[-–]|\bto\b)\s*)?${TIME}\s+rest(?!\w)(?:\s+after\s+last\b)?\s*(?:,|$|(?<=\s)(?:[(@]|x\s*\d|(?:each|per)\b)))`, 'i');
// --- Tabata, as `tabata` in the grammar has it ---
const SECS = String.raw`(?::\d\d|${TIME}|\d{2,3})(?!\w)`;
const TURN = String.raw`\d+(?:-|\s*)(?:rounds?|sets?|intervals?)\b(?:\s+(?:of\s+)?each\b(?!\s*${LIMB}))?`;
const TABATA_ROUNDS = String.raw`(?:[x×]\s*(?:${TURN}|\d+(?!\w))|(?:for\s+)?${TURN}|\d+[x×](?!\w))`;
/** Two bare numbers that are no times: calories, or a weight, where the rest would be over a minute. */
const PAIR_ELSE = String.raw`\d+\s*/\s*(?:\d+\s*(?:calories|calorie|cals?|c|lbs?|kgs?|#|kilomet(?:er|re)s?|kms?|k|met(?:er|re)s?|miles?|mi|m|feet|foot|ft|yards?|yds?)(?!\w)|(?:\d{3,}|6[1-9]|[7-9]\d)(?=\s+[a-z])(?!\s*${TABATA_ROUNDS}))`;
const TABATA_TIMES = String.raw`(?:${SECS}\s*(?:on|work)\b\s*(?:[/,&–-]|and\b)?\s*${SECS}\s*(?:off|rest)\b`
  + String.raw`|(?:on|work)\s+${SECS}\s*(?:[/,&–-]|and\b)?\s*(?:off|rest)\s+${SECS}`
  + String.raw`|(?!${PAIR_ELSE})${SECS}(?:\s*(?:on|work)\b)?\s*/\s*${SECS}(?:\s*(?:off|rest)\b)?|\d\d:(?!00)\d\d(?!\w))`;
const inParens = (one) => String.raw`(?:\(\s*${one}\s*\)|${one})`;
const ROUNDS_OF = String.raw`(?:\d+(?:\s*[x×]|(?:-|\s*)(?:rounds?|sets?|intervals?)\s+of\b)(?=\s*${inParens(TABATA_TIMES)}))`;
const TABATA_FACT = String.raw`(?:${TABATA_TIMES}|${ROUNDS_OF}|${TABATA_ROUNDS}|(?!\d+m\b)${TIME}|alt(?:ernating)?\b(?=\s*(?:$|[,@:(\d])))`;
const TABATA_HEAD = String.raw`^(?:alt(?:ernating)?\s+)?tabatas?\b!?`;
const TABATA_NAME = String.raw`(?:\s+(?:something\s+else|this|intervals?|workout|wod|metcon|finisher|core|abs)\b!?)`;
const FIRST_FACT = sticky(inParens(TABATA_FACT));
const NEXT_FACT = sticky(String.raw`\s*(?:[,:–-]\s*)?${inParens(TABATA_FACT)}`);
const AFTER_GAP = String.raw`(?:\s*[,:–-]\s*|\s+)`;
const HAS_TIMES = new RegExp(TABATA_TIMES, 'i');
const AFTER_TIMES = sticky(String.raw`${AFTER_GAP}(?:${ROUNDS_OF}\s*)?${inParens(TABATA_TIMES)}`);
const AFTER_COLON = sticky(String.raw`\s*:\s*(?:${TABATA_ROUNDS}|(?!\d+m\b)${TIME})`);
const AFTER_ROUNDS = sticky(String.raw`${AFTER_GAP}${TABATA_ROUNDS}(?!\s+of\b)`);
const TABATA_OPENS = new RegExp(`${TABATA_HEAD}${TABATA_NAME}?`, 'i');
const TABATA_LINE_OPENS = new RegExp(String.raw`${TABATA_HEAD}(?:${TABATA_NAME}(?=\s*:))?`, 'i');
const TABATA_TO = sticky(String.raw`(?:\s*[,:–-]\s*|\s+)(?:of\s+)?(?=[a-z\d?])`);

/** Where `re` stops in `text` when it starts at `at`, or -1. */
function past(re, text, at) {
  re.lastIndex = at;
  return re.test(text) ? re.lastIndex : -1;
}

/** The same, for as many times as it is there. One at a time, so that a long line takes no longer than its length. */
function pastAll(re, text, at) {
  for (let next; (next = past(re, text, at)) > at;) at = next;
  return at;
}

/** `Tabata`, with what is said of it: how much of `text` that is. */
function tabataSays(text) {
  const opens = text.match(TABATA_OPENS)?.[0];
  return opens ? pastAll(NEXT_FACT, text, opens.length) : 0;
}

/** `Tabata Row`: how much of `text` comes before the movement, or 0. */
function tabataLine(text) {
  const opens = text.match(TABATA_LINE_OPENS)?.[0];
  return opens ? Math.max(0, past(TABATA_TO, text, pastAll(NEXT_FACT, text, opens.length))) : 0;
}

/** Whether all of `text` is times and rounds: `20s on, 10s off`. */
const isTabataFacts = (text) => {
  const at = past(FIRST_FACT, text, 0);
  return at > 0 && pastAll(NEXT_FACT, text, at) === text.length;
};

/** Where the times after a Tabata's movement begin, as `isWeight` has it in the core; the whole length where there are none. */
function tabataAfter(text, before) {
  for (const { index, 0: gap } of text.matchAll(/\s*[,:–-]|\s+/g)) {
    if (/@[^,]*$/.test(text.slice(0, index)) && !gap.includes(',')) continue;
    const timed = past(AFTER_TIMES, text, pastAll(AFTER_ROUNDS, text, index));
    const times = timed < 0 ? past(AFTER_COLON, text, index) : timed;
    if (times < 0 || pastAll(AFTER_ROUNDS, text, times) !== text.length) continue;
    const pair = text.slice(index).match(/(?<![:\d])(\d+)\s*\/\s*(\d+)(?!\s*(?:\d|s|m|h|off|rest))/i);
    const isWeight = pair && (HAS_TIMES.test(before) || (pair[1] !== pair[2] && (pair[2] * 2 > pair[1] || pair[2] > 60)));
    return isWeight ? text.length : index;
  }
  return text.length;
}

const KIND = String.raw`(?:${ROUNDS}|\d+\s*rft|rft\s*[x×]?\s*\d+(?:\s*rounds?)?|amrap(?:\s*${LONG})?|e\d*mom\s*${LONG}|every\s*${LONG}(?:\s*(?:until\s*failure|for\s*${LONG}|[x×]\s*\d+))?`
  + String.raw`|work\s*${LONG}|min(?:ute)?\s*\d+|for\s*${LONG}|team\s*of\s*\d+|partner\s*rotation|any\s*order|${SUPERSET}|complex|sequence|build\s+to\s+\S[^,@]*\sin\s+${LONG}(?:\s*as\s+[\w-]+)?)`;
const PART = '(?:warm[- ]?up|cool[- ]?down|strength|skill|conditioning|accessory|(?:buy|cash)[- ](?:in|out)|metcon|wod|workout|finisher|part [a-z])';
const TAIL = String.raw`(?:(?:\s*,)?\s*(?:for\s*time|@(?:(?!\s+for\s*time\b)[^,@])+)|\s*,\s*(?:cap\s*${LONG}|wearing[^,]+(?=,|$)|as\s+[\w-]+|(?:carry|cut|fail)\s*on\s*overrun|building|unbroken|synchronized|shared|${KIND}))*`;
const BARE = new RegExp(String.raw`^(?:(?:${KIND}|${PART})\b|for\s*time\b)${TAIL}$`, 'i');
const TAIL_ONLY = new RegExp(`^${TAIL}$`, 'i');
const isBare = (text) => BARE.test(text) || (TABATA_OPENS.test(text) && TAIL_ONLY.test(text.slice(tabataSays(text))));
const PART_BARE = new RegExp(`^${PART}\\b`, 'i');
const COUNT_BARE = new RegExp(`^(?:${ROUNDS})(?!.*for\\s*time)`, 'i');
const DATE = /^(?:\d+-\d+-(?:19|20)\d\d|(?:19|20)\d\d-\d+-\d+)$/;

/**
 * Whether the line at `i` opens a block though it has no colon. `src/headers.ts` in
 * the core decides that, and says why each of these is asked; here it is only a color.
 * `code` is every line without its comment.
 */
function bareAt(code, i) {
  const next = code.findIndex((l, n) => n > i && l.trim());
  if (next < 0) return false;
  const depth = (l) => l.length - l.trimStart().length;
  const said = code[i].trim();
  const below = code[next].trim();
  const words = said.replace(/^-\s+/, '');
  if (depth(code[next]) < depth(code[i]) || /^(?:[#@]|(?:score|on cap|tiebreak|variants)\s*:)/i.test(below) || LOADS.test(words)) return false;
  const known = isBare(words) && !DATE.test(words);
  const work = below.replace(/^-\s+/, '');
  const amount = (/^\d/.test(work) && !isBare(work) && !REST_LINE.test(work)) || LOADS.test(work);
  if (depth(code[next]) > depth(code[i])) return known || /^(?:alt\w*\s+)?tabatas?\b!?\s+[a-z][a-z -]*$/i.test(words) || (/^(?!rest\b|(?:choice|variants)$)[a-z][a-z -]*$/i.test(said) && (amount || /:$/.test(work) || isBare(work) || tabataLine(work) > 0));
  if (!known || said !== words || /^(?:work\s*\d|min|build)/i.test(words)) return false;
  const above = code[i - 1]?.trim();
  const rested = !!above && REST_LINE.test(above.replace(/^-\s+/, ''));
  if (COUNT_BARE.test(words) && (REST_LINE.test(work) || /\srest$/i.test(work)) && above && !/^[#@]|:$|^score\b/i.test(above) && !rested && !isBare(above)) return false;
  if (PART_BARE.test(words) || next === i + 1 || !above || rested || /^[#@]|:$|^score\b/i.test(above) || isBare(above)) return true;
  return !/\d/.test(above) && (!COUNT_BARE.test(words) || amount);
}

/** The rest between all the sets, said once: `rest 2min between sets`, `rests: 2min`. */
const RESTS = /^(?:rests\s*:|rest\b.*\sbetween\s.*\bsets?\b|\d.*\srest\s+between\s.*\bsets?\s*$)/i;

/** What each implement weighs, said once: `loads: KB 50lb, box 24in`. */
const LOADS = /^loads\s*:/i;

/** Another way to do the step: `or`, `|`, or a `/` that isn't in a number. */
const OR = /(?<=\s)or\b|\||\/(?!\d|(?:arm|leg|side|hand|direction)\b)/iy;
/** The same inside a weight, which is prose and has an `or` of its own (`RPE 8 or less`). */
const OR_STEP = sticky(String.raw`(?<=\s)or(?=\s+(?:(?:${SETS}(?:${STATED}|${COUNT})|${STATED}|${COUNT})\s+[a-z]|[a-z][^@,]*@))`);

/** Where the text from `at` stops: at a comma, an `@` or an `or`, but not one inside quotes, braces or parentheses. */
function edge(text, at, or) {
  let depth = 0;
  let quoted = false;
  for (let i = at; i < text.length; i++) {
    const c = text[i];
    // After a number it is inches (`Box Jump @ 24", rest 1min`), unless it ends what a quote began.
    if (c === '"') quoted = !quoted && !/\d/.test(text[i - 1] ?? '');
    if (quoted) continue;
    if (c === '(' || c === '{') depth++;
    else if (c === ')' || c === '}') depth--;
    if (depth > 0) continue;
    if (c === ',') return i;
    if (!or) continue;
    if (c === '@') return i;
    or.lastIndex = i;
    if (or.test(text)) return i;
  }
  return text.length;
}

/** Where a line's `//` comment begins, or the end of the line. */
function commentAt(raw) {
  let quoted = false;
  for (let i = 0; i < raw.length - 1; i++) {
    if (raw[i] === '"') quoted = !quoted;
    else if (!quoted && raw[i] === '/' && raw[i + 1] === '/') return i;
  }
  return raw.length;
}

/**
 * Every line of a workout as its parts: `[{ kind, parts: [{ part, text }] }]`,
 * one entry for each line of the text.
 *
 * - `kind`: title, directive, comment, header, section, step, rest, score, loads,
 *   variant, or '' for an empty line.
 * - `part`: `clock` (AMRAP, for time, EMOM), `repeat` (5 rounds, 21-15-9),
 *   `order` (sequence, any order), `section` (a name of your own), `amount`,
 *   `movement`, `load` (what follows an `@`, or is worn), `detail`, `rest`,
 *   `score`, `title`, `directive`, `comment`, `mark` (dashes, colons, commas),
 *   or '' for spaces.
 */
export function readParts(source) {
  const raw = String(source ?? '').split('\n');
  const out = [];
  const stripped = raw.map((l) => l.slice(0, commentAt(l)));
  /** The indent of the `variants:` these lines are under, or -1. */
  let variants = -1;
  /** And of a `loads:` with its entries under it. */
  let loads = -1;
  /** Whether the lines may still be saying something of the Tabata over them. */
  let tabata = false;
  for (let i = 0; i < raw.length; i++) {
    // A `{` keeps the next lines on this one until its `}`, but not in a title or an `@` line.
    let whole = raw[i];
    const from = i;
    const open = () => (whole.match(/\{/g)?.length ?? 0) - (whole.match(/\}/g)?.length ?? 0);
    while (!/^\s*[#@]/.test(raw[from]) && open() > 0 && i + 1 < raw.length) whole += `\n${raw[++i]}`;
    const code = whole.slice(0, commentAt(whole));
    const comment = whole.slice(code.length);

    const line = new Line();
    const [, indent, said] = code.match(/^(\s*)([^]*?)\s*$/);
    line.add('', indent);
    let kind = '';
    if (said) {
      if (indent.length <= variants) variants = -1;
      if (indent.length <= loads) loads = -1;
      if (!indent && /^@[\w-]/.test(said)) { line.add('directive', said); kind = 'directive'; }
      else if (!indent && said[0] === '#') { line.add('title', said); kind = 'title'; }
      else if (/^variants\s*:$/i.test(said)) {
        line.add('section', said.slice(0, -1));
        line.add('mark', ':');
        kind = 'variant';
        variants = indent.length;
      } else {
        const words = !/\{|:(?!\d)/.test(said) || (/^(?:-\s+)?(?:alt\w*\s+)?tabata/i.test(said) && !/\{|:$/.test(said));
        kind = line.say(said, { variant: variants >= 0, loads: loads >= 0, bare: variants < 0 && words && bareAt(stripped, i), tabata });
        if (loads < 0 && /^(?:-\s+)?loads\s*:$/i.test(said)) loads = indent.length;
        tabata = (kind === 'section' && /^(?:-\s+)?(?:alt\w*\s+)?tabata/i.test(said))
          || (tabata && (kind === 'header' || line.parts.every((p) => !p.part || p.part === 'mark' || p.part === 'clock')));
      }
    }
    line.add('', code.slice(indent.length + said.length));
    if (comment) line.add('comment', comment);
    if (!kind && comment) kind = 'comment';

    // Back into the lines it was written on.
    let row = [];
    const rows = [row];
    for (const { part, text } of line.parts) {
      text.split('\n').forEach((piece, n) => {
        if (n) rows.push(row = []);
        if (piece) row.push({ part, text: piece });
      });
    }
    // The text is what matters. If a part ever went missing, show it with no colors.
    const written = raw.slice(from, i + 1);
    const same = rows.map((parts) => parts.map((p) => p.text).join('')).join('\n') === written.join('\n');
    for (const parts of same ? rows : written.map((text) => (text ? [{ part: '', text }] : []))) out.push({ kind, parts });
  }
  return out;
}

/**
 * The parts of one line as the editor's rows say it: no indent, no dash and no
 * final colon, and no `#` or `//` where the row shows what it is another way.
 * `lines` is that line's entries from `readParts`, more than one where a `{` holds
 * the next ones on it.
 */
export function rowParts(lines) {
  const parts = lines.flatMap(({ parts }) => [...parts, { part: '', text: ' ' }]);
  const blank = (p) => p && !p.part && !p.text.trim();   // words can be without a part, and stay
  while (blank(parts[0])) parts.shift();
  while (blank(parts.at(-1))) parts.pop();
  const [first] = parts;
  if (first?.part === 'mark' && first.text === '-') parts.shift();
  else if (first?.part === 'title') parts[0] = { ...first, text: first.text.replace(/^#+\s*/, '') };
  else if (first?.part === 'comment') parts[0] = { ...first, text: first.text.replace(/^\/\/\s*/, '') };
  const last = parts.at(-1);
  if (last?.part === 'mark' && last.text === ':') parts.pop();
  while (blank(parts[0])) parts.shift();
  return parts;
}
