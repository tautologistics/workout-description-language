/** AST -> canonical text (spec §1 rule 2: forgiving on input, strict on output). */

import { pluralize } from './fold.js';
import { alternatives, factor } from './options.js';
                                                                                              
import { loadsText } from './loads.js';
import { formatQuantity, formatRestRange, formatCount, formatDuration, formatTarget, formatRx, formatPerRound } from './units.js';
                                     
import { compareVersions, WDL_VERSION } from './version.js';

/** Durations may legitimately be absent (`AMRAP:` inside a cap), so never assume. */
const dur = (u       ) => (u ? formatDuration(u) : '');

const IND = '  ';

/**
 * The count that decides how a movement reads, which is not always on the step.
 *
 * Under a rep scheme the step carries no number — `21-15-9:` then `- Thruster` —
 * so the scheme supplies it. Every tier of a scheme is either all above one or
 * it is not, and a scheme ending in a single rep is still a plural prescription:
 * the largest tier is what the line reads as.
 */
function countFor(s      , scheme         )                     {
  const q = s.quantity;
  // `1..8` ends at eight, so it reads as eight does, whichever end comes first.
  if (q.kind === 'reps' && s.perRound?.to !== undefined) return Math.max(q.value, s.perRound.to);
  if (q.kind === 'reps' || q.kind === 'floor') return q.value;
  if (q.kind === 'range') return q.max;
  // A scheme in metres or seconds counts distance or time, not repetitions:
  // `250-500-750 m: - Row` is one row of each distance, not 250 rows.
  if (q.kind === 'open' && scheme?.tiers.length && (!scheme.unit || scheme.unit === 'reps')) {
    return Math.max(...scheme.tiers);
  }
  return undefined;
}

/** A rep scheme, and what its numbers count. */
                                                   

/**
 * The spellings the grammar reads back as a note *without* the `note:` marker:
 * `alternating`, and the prose forms opened by `ramp` or `wearing`. Mirrors
 * `altWord` and `noteWord` in `spec/grammar.ohm`, which is a list in a
 * caller shadowing a rule — the shape that drifts. So it is checked by what it
 * has to be true *for* rather than by comparison: `semantics.test.ts` writes a
 * note in each spelling out and reads it back, and a spelling that stops
 * surviving fails there whichever side moved.
 */
const READS_BARE_AS_A_NOTE = /^(?:alternating$|(?:ramp|wearing)(?![0-9A-Za-z_]).)/i;

/**
 * A note, in a spelling that comes back as a note.
 *
 * **The marker is not decoration, and it became load-bearing on 2026-08-15.**
 * Since unknown text is held apart from notes, a bare phrase after a comma means
 * *unrecognized* — so a note emitted bare would parse back as an unknown, and
 * one `wdl fmt` would demote something written for the athlete into something
 * nothing renders. Unknown text has no marker it could wear instead: it is
 * verbatim by definition, and verbatim is the bare spelling. So the note wears
 * one, except where the grammar already reads the phrase as a note on its own —
 * `alternating` and `ramp …` / `wearing …` read the same either way, and
 * `10 DB Snatches (split), alternating` is what a whiteboard says.
 */
function noteQual(n        )         {
  if (READS_BARE_AS_A_NOTE.test(n)) return n;
  // Quoted, so a note may contain a comma. A note containing a double quote has
  // no quoted spelling — the grammar has no escape — so it takes the bare tail
  // form, which holds everything up to a comma.
  return n.includes('"') ? `note: ${n}` : `note: "${n}"`;
}

/** How much of what: `21 Thrusters`, `1min max Bike`, `Bike until HR > 160bpm`. */
function amountText(s      , scheme         )         {
  // A threshold reads as a condition on the movement, so it trails it —
  // `Bike until HR > 160bpm`, not `until HR > 160bpm Bike`.
  const q = formatCount(s.quantity, s.perRound);
  const name = nameText(s, scheme);
  if (s.quantity.kind === 'threshold') return `${name} ${q}`;
  const max = s.flags.includes('max') && s.quantity.kind === 'duration' ? 'max' : '';
  return [q, max, name].filter(Boolean).join(' ');
}

/** A whiteboard says `21 Thrusters`. Identity is unaffected — `fold()`
 *  depluralizes — so this is only how the line reads. */
function nameText(s      , scheme         )         {
  const count = countFor(s, scheme);
  return count !== undefined && count > 1 ? pluralize(s.movement) : s.movement;
}

function stepText(s      , scheme         )         {
  const alts = alternatives(s);
  if (alts.length === 1) return withTrail(`- ${amountText(s, scheme)}`, s);

  // `A or B`. What an alternative says for itself goes beside it, and what they
  // all say goes last, where the reader (spec, "Pick one of") gives it to all.
  const { own, nameOnly } = factor(alts);
  // A rest is kept by the alternatives with sets to go between, and is written
  // once, after them all: the reader hands it back the same way.
  const rest = alts.find((a) => a.rest)?.rest;
  for (const o of own) delete o.rest;
  let out = '- ';
  alts.forEach((alt, i) => {
    if (i === 0) { out = withTrail(out + amountText(alt, scheme), own[0]); return; }
    // An alternative measured the same way as the first says only its name —
    // writing `1min Bike or 1min Row` where `1min Bike or Row` was meant is how a
    // format starts reading like a form. After a target of the one before, the
    // amount is what says the target has ended.
    const bareName = nameOnly[i] && !(own[i - 1].targets.length && !own[i].targets.length);
    // The last one's parts and everybody's are one run of text, in the usual order.
    const said = i === alts.length - 1 ? { ...alt, rest } : own[i];
    const [front, after] = bareName ? ['', said] : ownAmount(own[i], said, alt);
    out += ` or ${bareName ? nameText(alt, scheme) : front ? `${front}${nameText(alt, scheme)}` : amountText(alt, scheme)}`;
    out = withTrail(out, after);
  });
  return out;
}

/**
 * The parts of a later alternative that belong to its amount, written with it:
 * `or 3x12 (each leg) Lunge`. After the movement they would read as everybody's,
 * which is what the end of the line means. `s` is what this one says for itself and
 * `said` what is to be written after it; returns the front, and what is left of `said`.
 */
function ownAmount(s      , said      , whole      )                 {
  const max = s.quantity.kind === 'duration' && whole.flags.includes('max');
  const alternating = s.laterality === 'split' && s.notes.includes('alternating');
  const setsOnly = s.sets && s.quantity.kind === 'open';
  // With no count and no sets there is no amount to write the side into.
  if (s.quantity.kind === 'open' ? !setsOnly : !s.sets && !s.laterality && !(max && s.measures)) return ['', said];
  let front = setsOnly ? `${s.sets} sets ` : `${s.sets ? `${s.sets}x` : ''}${formatCount(s.quantity, s.perRound)} `;
  if (max) {
    front += 'max ';
    if (s.measures === 'calories') front += 'cal ';
    if (s.measures === 'distance') front += 'distance ';
  }
  if (alternating) front += 'alternating ';
  else if (s.laterality) front += `(${s.laterality === 'per-side' ? `each ${s.limb ?? 'side'}` : s.laterality}) `;
  if (setsOnly) front += 'of ';
  return [front, {
    ...said,
    ...(s.sets ? { sets: undefined } : {}),
    ...(s.laterality ? { laterality: undefined } : {}),
    ...(max && s.measures ? { measures: undefined } : {}),
    ...(alternating ? { notes: said.notes.filter((n) => n !== 'alternating') } : {}),
  }];
}

/**
 * Whether the alternatives fit on one line. A target runs on until something
 * plainly ends it, and a bare name is not that, so `Thruster @ 75lb or Burpee`
 * would read back as one load. Those are written as a `choice:` block instead.
 */
function fitsInline(s      )          {
  const alts = alternatives(s);
  if (alts.length === 1) return true;
  const { own } = factor(alts);
  return own.every((o, i) => i === own.length - 1 || (
    !(o.targets.length && alts[i + 1].quantity.kind === 'open' && !own[i + 1].targets.length && !own[i + 1].sets)
    && !o.notes.some((n) => n.includes('"'))))
    && new Set(alts.flatMap((a) => (a.rest ? [restText(a.rest)] : []))).size < 2;
}

/**
 * Text whose last word is a number with no unit, `@ RPE 8` or `Kettlebell Figure 8`. An `x5`
 * put straight after one makes an amount of it, `8 x5`, to the grammar and to a
 * reader. So the set count goes behind a comma there, `@ RPE 8, 5 sets`, whatever
 * the text in front is: a target and a name are both open text, and a list of the
 * ones that end this way would never be complete (DEC-066).
 */
const ENDS_IN_A_NUMBER = /\s\d[\dX.–-]*$/;

/** A line that ends in the movement, and everything the step says after it. */
function withTrail(line        , s      )         {
  let out = line;
  // Laterality and side attach to the movement, so they precede the targets —
  // `10 Dumbbell Curl each arm @ 2x35lb`, not `… @ 2x35lb each arm`. All three
  // counting modes emit in the same position (spec §4).
  if (s.laterality === 'both' || s.laterality === 'split') out += ` (${s.laterality})`;
  // Parenthesised, for parity with `(split)` — the bare `each arm` is still read
  // but no longer written (queue item 13b). `side` covers `arm`/`leg`/`side`/
  // `hand`/`direction`, defaulting to `side` when the axis was left unstated.
  if (s.laterality === 'per-side') out += ` (each ${s.limb ?? 'side'})`;
  if (s.side) out += ` ${s.side} ${s.limb ?? 'arm'}`;

  // Written back labelled, whichever way it came in. `(105/145)` is readable
  // once you know the rule; `(women 105lb / men 145lb)` needs no rule at all,
  // and canonical output is where the ambiguity should stop.
  if (s.rx) out += ` (${formatRx(s.rx)})`;

  for (const t of s.targets) out += ` @ ${formatTarget(t)}`;

  // Team words trail the target, since they qualify the whole prescription.
  if (s.team) out += ` ${s.team}`;
  const quals           = [];
  if (s.sets) {
    if (ENDS_IN_A_NUMBER.test(out)) quals.push(`${s.sets} ${s.sets === 1 ? 'set' : 'sets'}`);
    else out += ` x${s.sets}`;
  }
  // Before the commas: after one, `@tiebreak` is part of the modifier's text.
  if (s.flags.includes('tiebreak')) out += ' @tiebreak';

  if (s.tempo) quals.push(`tempo ${s.tempo}`);
  if (s.measures === 'calories') quals.push('count cal');
  if (s.measures === 'distance') quals.push('count distance');
  if (s.measures === 'reps' && !s.flags.includes('max')) quals.push('count reps');
  if (s.perRound && s.perRound.to === undefined) quals.push(formatPerRound(s.perRound));
  for (const f of s.flags) if (f !== 'tiebreak' && f !== 'max') quals.push(f);
  if (s.rest) quals.push(restText(s.rest));
  for (const n of s.notes) quals.push(noteQual(n));
  // What the language understood, then what it did not. **Text survives; the
  // position does not** — an unknown written between two modifiers comes back
  // after both, because the formatter already normalises where every other
  // modifier sits and holding this one where it was typed would mean recording
  // a fact about the input rather than about the workout. Relative order among
  // several unknowns is kept, which is the part that could carry meaning.
  for (const u of s.unknown ?? []) quals.push(u);
  if (quals.length) out += ', ' + quals.join(', ');
  return out;
}

/**
 * A rest, and `after last` is not part of its bound.
 *
 * The bound is five different kinds of thing — the athlete's discretion, the
 * preceding work, work of its own, a sensor reading, a clock — and `after last`
 * says *which* rest rather than how long it is (spec §5.2, N1), so it can sit
 * after any of them and is appended once, here, rather than by each branch.
 *
 * *It used to be appended by one branch only.* Four of the five returned early,
 * so `rest as needed after last` formatted to `rest as needed` — "rest only
 * after the last round" quietly became "rest between every round", which is a
 * different workout, and `wdl check` said ok. The round trip could not see it
 * either: the *second* format of the shortened line is stable, so the shape
 * settled perfectly on a reading that had lost a fact. One more case of the
 * standing lesson that a fixpoint proves stability and not correctness.
 */
export function restText(r      )         {
  const bound = ()         => {
    if (r.dynamic === 'as-needed') return 'as needed';
    if (r.dynamic === 'equal-to-work') return '= work';
    if (r.active) return `${formatQuantity(r.active.quantity)} ${r.active.movement}`;
    if (r.duration?.kind === 'threshold') return formatQuantity(r.duration);
    if (r.duration?.kind === 'duration' && r.atLeast !== undefined) return formatRestRange(r.atLeast, r.duration.seconds);
    if (r.duration) return formatDuration(r.duration);
    // An unread bound goes back verbatim: bare `rest` means unbounded (W1).
    return unread;
  };
  const unread = (r.unknown ?? []).join(' ');
  const bounded = !!(r.dynamic || r.active || r.duration);
  // Joined rather than concatenated, so an unbounded `rest after last` does not
  // come out with two spaces in it and a bound is never reformatted on its way
  // through — an active recovery's movement name is held verbatim.
  const said = ['rest', bound(), r.afterLast ? 'after last' : ''].filter(Boolean).join(' ');
  return bounded && unread ? `${said}, ${unread}` : said;
}

/** The line that gives every set its rest: `rest 2min between sets`. */
export const restsText = (r      )         => `${restText(r)} between sets`;

/**
 * Scoring emits as plain sibling lines, never a nested object. A compound score
 * used to canonicalise to `score: { primary: time, on cap: reps }`, which is
 * JSON wearing a costume — and if the at-rest format degenerates into that, the
 * whole premise is gone: nobody writes braces on a whiteboard.
 */
function scoreLines(s       )           {
  const head = s.onCap || s.tiebreak ? s.primary : s.raw;
  /**
   * **A score with no primary is written in braces**, decided 2026-08-15 with the
   * adoption rule, and it is the one exception to the paragraph above.
   *
   * The sibling spelling needs a head line to hang the siblings off, and a score
   * that named only a tiebreak has none — the head comes out as a bare `score:`,
   * which *opens a block* (spec §2). Once a container adopts the lines written
   * flat under it, the `tiebreak:` below a bare `score:` is read as the nested
   * form the language declines, and one `wdl fmt` loses it. That is the
   * unsettled shape, not merely a wrong one.
   *
   * So this is a score that *has* to fit on one line, which is exactly what the
   * brace spelling is for — not a third spelling and not the compound-score
   * regression the paragraph above is about.
   */
  if (!head) {
    const fields = [
      s.onCap ? `on cap: ${s.onCap}` : '',
      s.tiebreak ? `tiebreak: ${s.tiebreak}` : '',
    ].filter(Boolean);
    if (fields.length) return [`score: {${fields.join(', ')}}`];
  }
  // `.trimEnd()` for what is left: a score naming nothing at all (`score: {}`),
  // where the primary is empty deliberately — an absent primary is absent — and
  // the line must not go out with a trailing space, which is neither what the
  // author wrote nor a fixpoint.
  const out = [`score: ${head}`.trimEnd()];
  // `on cap: reps` is the default when a cap exists, so only state it otherwise.
  if (s.onCap && s.onCap !== 'reps') out.push(`on cap: ${s.onCap}`);
  if (s.tiebreak) out.push(`tiebreak: ${s.tiebreak}`);
  return out;
}

/** Collapse contiguous runs of 1 into `a..b`; anything else stays explicit. */
function formatScheme(scheme          )         {
  const points           = [scheme[0]];
  for (let i = 1; i < scheme.length; i++) {
    const d = scheme[i] - scheme[i - 1];
    if (Math.abs(d) !== 1) return scheme.join('-');
    const prev = scheme[i - 1] - (points.length > 1 || i > 1 ? scheme[i - 2] ?? scheme[i - 1] : scheme[i - 1]);
    if (i > 1 && Math.sign(d) !== Math.sign(scheme[i - 1] - scheme[i - 2])) points.push(scheme[i - 1]);
  }
  points.push(scheme[scheme.length - 1]);
  return scheme.length > 3 ? points.join('..') : scheme.join('-');
}

/** A block's own line, with its colon. */
export function headerText(b       )         {
  let head = '';
  switch (b.type) {
    case 'repeat': head = b.flags.includes('superset') ? `superset x${b.count}` : `${b.count} ${b.flags.includes('sets') ? 'sets' : 'rounds'}`; break;
    case 'attempts': head = `${b.count} attempts`; break;
    case 'team': head = `team of ${b.count}`; break;
    case 'partnerRotation': head = 'partner rotation'; break;
    case 'ladder': head = formatScheme(b.scheme ) + (b.schemeUnit ? ` ${b.schemeUnit}` : ''); break;
    case 'amrap':
      head = b.flags.includes('for-duration') ? `for ${dur(b.duration)}` : `AMRAP ${dur(b.duration)}`.trim();
      break;
    // Every branch here must write something the grammar reads back. Two of them
    // did not until 2026-08-16, and because an unreadable header is *held* as a
    // named sequence rather than rejected, both were perfect text fixpoints of a
    // total loss: `every 90s:` became `every 1min30s x undefined:` and `E2MOM
    // 20min:` became `every 2min for 20min:`, each reparsing to a sequence with
    // the clock gone and only `wdl check` saying a word.
    case 'clock': {
      const every = dur(b.every);
      const mins = b.every && b.every.seconds % 60 === 0 ? b.every.seconds / 60 : undefined;
      if (b.untilFailure) head = `every ${every} until failure`;
      // A bounded `every` is written the way a gym writes it, and `EMOM` is the
      // one-minute spelling of `E1MOM` rather than a different form. Whole
      // minutes is the only shape parsing can produce here — `blockKind_emom` is
      // what sets a duration on a clock — so the `every … for …` fallback exists
      // for a hand-built tree, and the grammar reads that spelling too.
      else if (b.duration && mins !== undefined) head = `E${mins === 1 ? '' : mins}MOM ${dur(b.duration)}`;
      else if (b.duration) head = `every ${every} for ${dur(b.duration)}`;
      // Bounded by a count, or not bounded at all — `every 90s:` runs until the
      // work runs out, and saying `x undefined` was a missing branch rather than
      // a spelling.
      else if (b.count !== undefined) head = `every ${every} x ${b.count}`;
      else head = `every ${every}`;
      break;
    }
    case 'work': head = `work ${dur(b.duration)}`.trim(); break;
    case 'cycleEntry': head = `min ${b.count}`; break;
    case 'tally': head = 'any order'; break;
    case 'superset': head = 'superset'; break;
    case 'complex': head = 'complex'; break;
    case 'build':
      head = `build to ${b.buildTarget} in ${dur(b.duration)}`.trim();
      if (b.label) head += ` as ${b.label}`;
      break;
    case 'section': head = b.name ; break;
    default: head = b.name ?? 'sequence';
  }

  // `for time` fuses onto the header, matching how workouts are written.
  //
  // It fuses onto **any** kind, and until 2026-08-16 it fused onto two. A score
  // implied by `for time` is one the author wrote; a score implied by the *shape*
  // (an AMRAP's `rounds + reps`, a build's `max load`) is one the kind supplies,
  // and only the second is safe to leave unwritten because reparsing rederives
  // it. Restricted to `repeat` and `sequence`, this dropped the author's word on
  // everything else: `21-15-9 for time:` formatted to `21-15-9:` and came back
  // unscored, `team of 2 for time:` likewise. The implied scores a kind supplies
  // are never `time`, so testing the primary is the whole of the guard.
  const fusedForTime = b.score?.implied && b.score.primary === 'time';
  if (fusedForTime) head = head === 'sequence' ? 'for time' : `${head} for time`;

  for (const t of b.inherited) head += ` @ ${formatTarget(t)}`;

  const mods           = [];
  if (b.cap) mods.push(`cap ${dur(b.cap)}`);
  if (b.onOverrun) mods.push(`${b.onOverrun} on overrun`);
  for (const e of b.equipment) mods.push(`wearing ${e}`);
  for (const f of b.flags) if (!['sets', 'rounds', 'superset', 'for-duration'].includes(f)) mods.push(f);
  // Held verbatim and written last, for the reason given on the step above.
  for (const u of b.unknown ?? []) mods.push(u);

  // A block with a kind may still carry a `name`: the head was unreadable and the
  // kind arrived after a comma. The name is not the block's identity there — the
  // switch above already wrote what the block *is* — so it goes back where it was
  // written, in front, or `wdl fmt` would drop it and the loss would be silent.
  const unread = b.name && b.type !== 'section' && b.type !== 'sequence' ? [b.name] : [];

  return [...unread, head, ...mods].join(', ') + ':';
}

/** What is said once of the work under it: what each implement weighs, and the rest between sets. */
const sharedLines = ({ loads: l, rests: r }                                     ) => [
  ...(l ? [...l.comments.map((c) => `// ${c}`), loadsText(l)] : []),
  ...(r ? [...r.comments.map((c) => `// ${c}`), restsText(r)] : []),
];

function emit(n      , depth        , out          , scheme         ) {
  const pad = IND.repeat(depth);
  for (const c of n.comments) out.push(`${pad}// ${c}`);

  switch (n.node) {
    case 'step': {
      // The block form is written back as a block: it was chosen because three
      // measures on one line is a mouthful, and rewriting it inline would undo
      // the reason.
      if ((n.options?.length ?? 0) > 1 && (n.optionsForm === 'block' || !fitsInline(n))) {
        out.push(`${pad}choice:`);
        alternatives({ ...n, optionsForm: 'block' }).forEach((alt, i) => {
          for (const c of alt.comments) out.push(`${pad}${IND}// ${c}`);
          // `3 sets of Row` under `10 Curl` says there is no count to take from it.
          const [front, rest] = i > 0 && alt.quantity.kind === 'open' ? ownAmount(alt, alt, alt) : ['', alt];
          out.push(`${pad}${IND}${front ? withTrail(`- ${front}${nameText(alt, scheme)}`, rest) : stepText(alt, scheme)}`);
          for (const l of alt.strayLines ?? []) out.push(`${pad}${IND}${IND}${l}`);
        });
        return;
      }
      out.push(pad + stepText(n, scheme));
      // Held child lines (DEC-038): written back under the step as authored.
      for (const l of n.strayLines ?? []) out.push(`${pad}${IND}${l}`);
      return;
    }
    case 'rest':
      out.push(pad + restText(n));
      for (const l of n.strayLines ?? []) out.push(`${pad}${IND}${l}`);
      return;
    case 'interrupt': {
      // The bound is spelled exactly as a clock-driven block header spells it
      // (§5.5), minus the `EMOM` sugar — the overlay keeps the `every …` prefix
      // it is parsed by. `until failure` before a window before a count, the
      // same precedence `headerText`'s `clock` branch uses.
      const every = formatDuration(n.every);
      const head = n.untilFailure ? `every ${every} until failure`
        : n.duration ? `every ${every} for ${formatDuration(n.duration)}`
        : n.count !== undefined ? `every ${every} x ${n.count}`
        : `every ${every}`;
      out.push(`${pad}${head}: ${stepText(n.body[0]        ).replace(/^- /, '')}`);
      return;
    }
    case 'block': {
      // `min 1: 12cal Row` and `work 20s: Burpee` stay on one line
      const c = n.children[0];
      if ((n.type === 'cycleEntry' || n.type === 'work') && n.children.length === 1 && !n.loads && !n.rests
        && !(c.node === 'step' && !fitsInline(c))) {
        const inner = c.node === 'step' ? stepText(c, scheme).replace(/^- /, '') : restText(c        );
        out.push(`${pad}${headerText(n).replace(/:$/, '')}: ${inner}`);
        return;
      }
      out.push(pad + headerText(n));
      out.push(...sharedLines(n).map((l) => pad + IND + l));
      // A rep scheme reaches the steps under it, which carry no count of their own.
      for (const c of n.children) emit(c, depth + 1, out, n.scheme ? { tiers: n.scheme, unit: n.schemeUnit } : scheme);
      if (n.score && !n.score.implied) for (const l of scoreLines(n.score)) out.push(`${pad}${IND}${l}`);
      return;
    }
  }
}

export function format(w         )         {
  const out           = [];
  for (const [k, v] of Object.entries(w.directives)) {
    // What is written here is today's spelling, so an older number would no longer be true of it.
    const older = k === 'wdl' && (compareVersions(v, WDL_VERSION) ?? 0) < 0;
    out.push(`@${k}${v ? ` ${older ? WDL_VERSION : v}` : ''}`);
  }
  if (out.length) out.push('');
  if (w.title) { out.push(`# ${w.title}`); out.push(''); }

  out.push(...sharedLines(w));
  for (const n of w.body) emit(n, 0, out);

  if (w.score) { out.push(''); out.push(...scoreLines(w.score)); }
  if (w.variants) {
    out.push('');
    out.push('variants:');
    for (const [name, entries] of Object.entries(w.variants)) {
      out.push(`${IND}${name}:`);
      for (const [k, v] of Object.entries(entries)) out.push(`${IND}${IND}${k}: ${v}`);
    }
  }
  for (const c of w.comments) out.push(`// ${c}`);
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}
