/**
 * Semantic validation (spec §12; roadmap plan_review A-items).
 *
 * The grammar decides whether a file is well-formed. This decides whether it
 * means anything. The third diagnostic severity is the important one:
 *
 *   error     the workout cannot be executed as written
 *   warning   it can, but something is probably wrong
 *   question  the input is genuinely ambiguous — the parser must ask rather
 *             than pick, because a silent wrong reading writes bad data into a
 *             result record that outlives the file
 *   note      nothing is wrong and nothing is being asked — this says what the
 *             language did not read, so held-and-inert is not also silent
 */

import type { Workout, Node, Step, Rest, Block, PerRound, Target, Score } from './ast.ts';
import { unreadScoreTerms } from './score-vocabulary.ts';
import { defaultRegistry } from './registry.ts';
import type { Registry } from './fold.ts';
import { applyPerRound, hasPerRoundBase, perRoundField, formatPerRound, formatCount, formatQuantity, parseTarget } from './units.ts';
import { alternatives } from './options.ts';
import { changesEachRound } from './timeline.ts';
import { wdl } from './grammar/parser.ts';
import { checkVersion } from './version.ts';
import { loadsLines, loadText, readLoads, saidTwice, type Taken } from './loads.ts';
import { restsTaken } from './rests.ts';
import { headerText, restText, restsText } from './format.ts';
import { has } from './env.ts';

export interface Diagnostic {
  severity: 'error' | 'warning' | 'question' | 'note';
  code: string;
  message: string;
  line?: number;
  /** Readings the author must choose between, for `question` diagnostics. In a note, what it is about. */
  candidates?: string[];
}

export interface ValidateOptions {
  registry?: Registry;
  /** Athlete-profile keys that are resolvable — 1RM, TM, FTP, BW, named paces. */
  profile?: Set<string>;
  /**
   * The merged movement corpus, when the caller wants every step's movement
   * (and each `or` alternative) reported against it. Off by default so the
   * browser-safe entry never has to load the three-thousand-record file; the
   * CLI turns it on (`wdl check`). See `corpusNotes` below.
   */
  corpus?: Registry;
}

const SEX_SPLIT = /^\d+(?:\.\d+)?\/\d+(?:\.\d+)?$/;

/** The text `heldScheme` keeps: a `..` run, or three or more `-` tiers. `repRun`
 *  adds to it a run it could not read: `5..5`, or one beside a set count. */
const HELD_SCHEME = /^\d+(?:(?:\.\.\d+)+|(?:[-–]\d+){2,})[- ]?[a-z]*$/i;

/**
 * The findings that say something of the workout doesn't happen, or not as it seems to
 * say. A board has nobody at the keyboard, and these it shows (spec §7). Not one about text that is only kept:
 * that is on the board as it was written.
 */
export const NOT_ACTED_ON = new Set([
  'rep-run-no-rounds', 'count-under-movement', 'movement-as-section', 'scheme-unused', 'superset-sets', 'empty-block',
  'amount-after-movement', 'header-as-step', 'step-rep-scheme', 'rep-run-and-change', 'step-rest', 'weight-first',
  'loads-empty', 'loads-goes-on', 'loads-unused', 'rests-unused', 'rests-not-sets', 'unrecognized-score',
]);

/** A rest after a step's comma, in words that say no length. */
const STEP_REST = /^rest\b|\srest$/i;

/** `±N each round`, held because the run in front of it already said the change. */
const HELD_CHANGE = /^[+-].*\beach\s*round$/i;

/** `8 Jump Squat, -1 each round` — the step's own words, for a message. */
function stepPerRoundLabel(s: Step): string {
  const q = s.quantity;
  const lead = q.kind === 'reps' ? `${q.value} ` : q.kind === 'distance' ? `${q.value}${q.unit} `
    : q.kind === 'duration' ? `${q.seconds}s ` : '';
  return `${lead}${s.movement}, ${formatPerRound(s.perRound!)}`;
}

/** What a per-round change needs on the step before it can act. */
function perRoundNeeds(p: NonNullable<Step['perRound']>): string {
  switch (perRoundField(p)) {
    case 'load': return 'give the step a load (`@ 135lb`) or put one on the block header';
    case 'distance': return 'give the step a distance (`200m Run`)';
    case 'duration': return 'give the step a duration (`30s Plank`)';
    default: return 'give the step a count';
  }
}

/** The number a per-round change moves, in the change's own unit, after `applyPerRound`. */
function perRoundValue(
  p: NonNullable<Step['perRound']>, r: { quantity: Step['quantity']; targets: Target[] },
): number {
  const q = r.quantity;
  switch (perRoundField(p)) {
    case 'reps': return q.kind === 'reps' ? q.value : NaN;
    case 'duration': return q.kind === 'duration' ? q.seconds : NaN;
    case 'distance': return q.kind === 'distance' ? q.value : NaN;
    default: {
      const t = r.targets.find((x) => x.kind === 'load' && x.load.kind === 'absolute');
      return t && t.kind === 'load' && t.load.kind === 'absolute' ? t.load.value : NaN;
    }
  }
}

/**
 * The spelling a step does take for a held scheme, when there is one: reps only,
 * and only tiers that move by one step size all the way. By one it is a run
 * (`5-4-3-2-1` is `5..1`), by more a `±N each round` (`21-15-9` is -6). An
 * uneven one (`21-12-9`) is neither, so it gets the block form alone rather than
 * a hint that changes it.
 */
function perRoundHint(written: string, movement: string): string {
  const scheme = written.replace(/–/g, '-');
  if (/[a-z]$/i.test(scheme) || scheme.includes('..')) return '';
  const tiers = scheme.split('-').map(Number);
  const delta = tiers[1] - tiers[0];
  if (delta === 0 || tiers.some((v, i) => i > 0 && v - tiers[i - 1] !== delta)) return '';
  if (Math.abs(delta) === 1) return `, or write it as a run (\`${tiers[0]}..${tiers[tiers.length - 1]} ${movement}\`)`;
  return `, or give the step its first count and a per-round change `
    + `(\`${tiers[0]} ${movement}, ${delta < 0 ? '' : '+'}${delta} each round\`)`;
}

/** Why a scheme on a step was held, and what to write instead. */
function heldSchemeMessage(written: string, s: Step): string {
  const run = written.match(/^(\d+)\.\.(\d+)$/);
  if (run && run[1] === run[2]) {
    return `\`${written}\` starts and ends on the same count, so the step has none. `
      + `Write \`${run[1]} ${s.movement}\``;
  }
  if (run && s.quantity.kind !== 'open') {
    return `\`${written}\` is a second count on a step that already has one, so nothing acts on it. `
      + `Keep one: \`${formatQuantity(s.quantity)} ${s.movement}\` or \`${written} ${s.movement}\``;
  }
  if (run && s.perRound) {
    return `\`${written}\` beside \`${formatPerRound(s.perRound)}\` is a second change, so the step has no count. `
      + `Write \`${written} ${s.movement}\` alone`;
  }
  if (run && s.sets) {
    const change = Number(run[1]) > Number(run[2]) ? '-1' : '+1';
    return `\`${written}\` beside a set count could mean ${s.sets} sets of each round's count or one count a set, `
      + `so the step has no count. Write \`${s.sets}x${run[1]} ${s.movement}, ${change} each round\` for the first, `
      + `or put \`${written}:\` on a block over the step for the second`;
  }
  return `\`${written}\` is a rep scheme, which a step cannot carry — the step has no count. `
    + `Put the scheme on a block (\`${written}:\`, with \`reversed\` on a step that runs the other way)`
    + perRoundHint(written, s.movement);
}

/**
 * Two numbers with a slash between them on a `loads:` line that couldn't be read: `KB 53/35lb`,
 * `box (20in / 24in)`. Word by word, because a pattern over a whole line of somebody else's
 * text can be made to take minutes.
 */
function twoSizes(text: string): { of: string; sizes: string; to: string; high: boolean } | null {
  const words = text.replace(/[/()]/g, ' $& ').split(/\s+/).filter(Boolean);
  const size = (number = '', after = '') => {
    const m = number.match(/^(\d+(?:\.\d+)?)([a-z#"]*)$/i);
    const apart = !!m && !m[2] && /^(?:lbs?|kgs?|pood|in|cm|ft|[#"])$/i.test(after);
    return m && { text: `${m[1]}${apart ? after : m[2]}`, unit: apart ? after : m[2], long: apart ? 2 : 1 };
  };
  const high = (unit: string) => /^(?:in|cm|ft|")$/i.test(unit);
  const box = words.findIndex((w) => /^box(?:es)?$/i.test(w));
  const plain = !words.includes('(');
  let first: ReturnType<typeof twoSizes> = null;
  for (let i = words.indexOf('/'); i > 0; i = words.indexOf('/', i + 1)) {
    const apart = size(words[i - 2], words[i - 1]);
    const a = apart?.long === 2 ? apart : size(words[i - 1]);
    const at = /^(?:women|men|w|m)$/i.test(words[i + 1] ?? '') ? i + 2 : i + 1;
    const b = size(words[at], words[at + 1]);
    if (!a || !b) continue;
    const next = at + b.long;
    const heights = (high(b.unit) && (!a.unit || high(a.unit))) || (box >= 0 && box < i);
    if (!heights && (first || !plain || (next < words.length && !/^to$/i.test(words[next])))) continue;
    first = { of: words.slice(0, i - a.long).join(' '), sizes: `${a.text}/${b.text}`, to: words.slice(next).map((w) => ` ${w}`).join(''), high: heights };
    if (heights) break;
  }
  return first;
}

/** Blocks that repeat what is in them, so "each round" is a round of theirs. */
const HAS_ROUNDS = new Set(['repeat', 'ladder', 'clock', 'amrap', 'attempts']);

/**
 * The fixed section vocabulary (`sectionWord` in `spec/grammar.ohm`), lower-
 * cased the way `blockKind_section` canonicalises it. A `type: 'section'` block
 * whose name is outside this set came from the grammar's `customSection` — a bare
 * label the author coined — and that reclassification is said out loud below.
 */
const FIXED_SECTIONS = new Set([
  'warm-up', 'warmup', 'strength', 'skill',
  'conditioning', 'accessory', 'cool-down', 'cooldown',
]);

/** A Tabata is no name of the author's own, so there is nothing to say about reading it as one. */
const TABATA = /^(?:alt(?:ernating)?\s+)?tabatas?\b/i;

export function validate(w: Workout, opts: ValidateOptions = {}): Diagnostic[] {
  const reg = opts.registry ?? defaultRegistry();
  const out: Diagnostic[] = [];
  const labels = new Set<string>();

  const add = (d: Diagnostic) => out.push(d);

  /**
   * Text the grammar held as unknown, said out loud — the other half of failing
   * open, and decided deliberately on 2026-08-15 (queue item 0d).
   *
   * The framing this language is built to is that unknown is *"not an error and
   * not a guess"*, which settles what the tree does with it and says nothing
   * about whether anyone is told. Held silently, `10 Thruster, unbrokn` is a typo
   * that nothing anywhere mentions, and a person writing on a whiteboard is worse
   * off than if they had been told. So it is reported at a severity that claims
   * nothing: not `error`, because the workout executes exactly as the rest of the
   * line says; not `warning`, because four corpus workouts carry deliberate prose
   * the language does not model (`45lb plate overhead`) and they are not wrong;
   * not `question`, because there are no readings to choose between. It reports
   * what happened and stops there.
   */
  const unread = (text: string, line: number) =>
    add({ severity: 'note', code: 'unrecognized-text', line,
          message: `\`${text}\` is not something the language reads — it is kept as `
            + 'written, and nothing acts on it' });

  /**
   * A score primary outside spec §9.1, said out loud (B1). `score: tonnage` was
   * held and inert and `wdl check: ok` — the same silence §11.1 rules out for an
   * unread modifier — so it gets the same `note`, the same wording, and the same
   * treatment: held, not refused. An aggregate (`min per round`, `sum of blocks`)
   * is recognised by the grammar's shape and never reaches the text check, and an
   * implied score is the language's own.
   */
  const checkScorePrimary = (s: Score | undefined, line?: number) => {
    if (!s || s.implied || s.aggregate || !s.primary) return;
    for (const term of unreadScoreTerms(s.primary)) {
      add({ severity: 'note', code: 'unrecognized-score', ...(line !== undefined ? { line } : {}),
            message: `score \`${term}\` is not something the language reads — it is kept as `
              + 'written, and nothing ranks by it' });
    }
  };

  if (w.directives.wdl !== undefined) {
    const said = checkVersion(w.directives.wdl, undefined, undefined, JSON.stringify(w.loads || w.rests ? [w.body, { loads: w.loads, rests: w.rests }] : w.body));
    if (said) add(said);
  }

  // ---- structural checks -------------------------------------------------

  /**
   * A run states a count for each round (§8.1), so its length and the rounds are
   * two answers to one question. Where they differ something on the board is
   * wrong and nothing says which, so it is an error naming both ways out. Where
   * the rounds are not known the run is legal and unresolved, a warning, as a
   * descent written `-N each round` is.
   */
  const checkRun = (movement: string, from: number, p: PerRound, rounds: number | undefined, line: number) => {
    const text = `\`${from}..${p.to} ${movement}\``;
    const counts = Math.abs(p.to! - from) + 1;
    // A run that starts at zero is `non-positive-reps`, like any count of zero.
    if (p.to! < 1) {
      add({ severity: 'error', code: 'per-round-below-one', line,
            message: `${text} reaches ${p.to} in its last round — end the run at 1` });
    } else if (rounds === undefined) {
      add({ severity: 'warning', code: 'rep-run-no-rounds', line,
            message: `${text} is a count for each of ${counts} rounds, and the block it is in does not say how many there are`
              + ` — put it directly under \`${counts} rounds:\``
              + (p.delta > 0 ? `, or write \`${from} ${movement}, +1 each round\` to keep climbing` : '') });
    } else if (counts !== rounds) {
      const end = from + p.delta * (rounds - 1);
      const gap = counts > rounds ? `it stops at ${end}`
        : rounds - counts === 1 ? `round ${rounds} has none` : `rounds ${counts + 1} to ${rounds} have none`;
      add({ severity: 'error', code: 'rep-run-length', line,
            message: `${text} is ${counts} counts for ${rounds} round${rounds === 1 ? '' : 's'} — ${gap}. `
              + `Run ${counts} rounds`
              + (end >= 1 && end !== from ? `, or write \`${from}..${end} ${movement}\`` : '') });
    }
  };

  /** `rounds` is what the timeline steps a change by at this depth, when it is known. */
  const checkRuns = (s: Step, rounds: number | undefined) => {
    const counts = s.options ?? [{ movement: s.movement, quantity: s.quantity, perRound: s.perRound }];
    const seen = new Set<string>();
    for (const c of counts) {
      if (c.perRound?.to === undefined || c.quantity.kind !== 'reps') continue;
      // `8..1 Burpee or Air Squat` is one run, so it is one finding.
      const key = formatCount(c.quantity, c.perRound);
      if (seen.has(key)) continue;
      seen.add(key);
      checkRun(c.movement, c.quantity.value, c.perRound, rounds, s.line);
    }
  };

  const walkBlocks = (
    nodes: Node[], inForTime: boolean, inCap = false, inherited: Target[] = [], stepped?: number,
  ) => {
    for (const [i, n] of nodes.entries()) {
      if (n.node === 'step') { checkRuns(n, stepped); checkStep(n); continue; }
      if (n.node === 'interrupt') {
        // An overlay has cycles of its own, and nothing counts them (§5.8).
        for (const b of n.body) if (b.node === 'step') { checkRuns(b, undefined); checkStep(b); }
        continue;
      }
      if (n.node !== 'block') continue;

      if (n.label) labels.add(n.label);

      // `Back Squat`, `5-5-5-5-5`, `Bench Press`: with no colon and no blank line, only
      // knowing the movements tells that from `Fran`, `21-15-9`, `Thruster`.
      const over = nodes[i - 1];
      if (n.bare && !n.score && ['repeat', 'ladder', 'attempts'].includes(n.type)
          && over?.node === 'step' && over.quantity.kind === 'open' && !over.sets
          && [reg, opts.corpus].some((r) => r && r.resolve(over.movement).status !== 'unregistered')) {
        add({ severity: 'warning', code: 'count-under-movement', line: n.line,
              message: `this is read as said of the lines under it, and not of \`${over.movement}\` above it. `
                + 'If it is about that movement, put it on the same line (`5x5 Back Squat`)' });
      }

      if (n.bare && n.type === 'section' && n.name
          && [reg, opts.corpus].some((r) => r && r.resolve(n.name!).status !== 'unregistered')) {
        add({ severity: 'warning', code: 'movement-as-section', line: n.line,
              message: `\`${n.name}\` is read as the name of a part, because there is work indented under it. `
                + `If it is the movement, put how much on its own line (\`400m Run\`, \`5x5 Back Squat\`)` });
      }

      // A bare `AMRAP:` is legal only where an enclosing cap supplies the
      // window — "run 1.5 miles, then AMRAP in the time remaining".
      if (n.type === 'amrap' && !n.duration && !inCap) {
        add({ severity: 'error', code: 'amrap-no-duration', line: n.line,
              message: 'an AMRAP needs a duration, or an enclosing time cap to take it from' });
      }
      if (n.type === 'clock' && !n.every) {
        add({ severity: 'error', code: 'clock-no-cadence', line: n.line,
              message: 'a clock-driven block needs a cadence — `every 90s x 6:` or `EMOM 12min:`' });
      }
      if (n.type === 'clock' && !n.untilFailure && !n.count && !n.duration) {
        add({ severity: 'error', code: 'clock-unbounded', line: n.line,
              message: 'a clock-driven block needs a round count, a window, or `until failure`' });
      }
      if ((n.type === 'repeat' || n.type === 'attempts') && (n.count === undefined || n.count < 1)) {
        add({ severity: 'error', code: 'bad-round-count', line: n.line,
              message: `round count must be at least 1, got ${n.count}` });
      }
      if (n.type === 'ladder') {
        if (!n.scheme?.length) {
          add({ severity: 'error', code: 'empty-scheme', line: n.line, message: 'rep scheme is empty' });
        } else if (n.scheme.some((v) => v < 1)) {
          add({ severity: 'error', code: 'bad-scheme', line: n.line,
                message: `rep scheme contains a non-positive value: ${n.scheme.join('-')}` });
        }
        const consumers = n.children.filter((c) => c.node === 'step' && c.quantity.kind === 'open');
        if (consumers.length === 0 && n.children.length > 0) {
          add({ severity: 'warning', code: 'scheme-unused', line: n.line,
                message: `rep scheme ${n.scheme?.join('-')} has no effect — every movement already states its own count` });
        }
      }
      /**
       * `-N each round` counts down (§8.1), so unlike `+N` it can run out. Where
       * the round count is known — a repeat or a rep scheme — the last round is
       * known too, and a step that reaches zero there cannot be done as written.
       * Where it is not known (an AMRAP, `until failure`), the descent is legal
       * but has a floor nothing states, so it is said out loud rather than left
       * for the athlete to discover on the round with no reps in it.
       */
      const rounds = n.type === 'repeat' ? n.count
        : n.type === 'ladder' ? n.scheme?.length : undefined;
      // A clock's count is known when stated or when its window divides evenly by
      // its cadence — the same rule the timeline uses to resolve `±N each round`.
      const clockCount = n.type === 'clock' && !n.untilFailure
        ? n.count ?? (n.duration && n.every && n.duration.seconds % n.every.seconds === 0
          ? n.duration.seconds / n.every.seconds : undefined)
        : undefined;
      const bounded = n.type === 'repeat' || n.type === 'ladder' || clockCount !== undefined;
      // The timeline writes a block out round by round only where a step directly in
      // it changes, and what is inside a superset or a section then steps with it.
      const within = !HAS_ROUNDS.has(n.type) ? stepped
        : n.type === 'ladder' || n.children.some(changesEachRound) ? rounds ?? clockCount : undefined;
      for (const c of n.children) {
        // A run states its own end, so it is checked as one (`checkRuns`).
        if (c.node !== 'step' || !c.perRound || c.perRound.to !== undefined) continue;
        const p = c.perRound;
        const text = `${stepPerRoundLabel(c)}`;
        const targets = [...c.targets, ...inherited, ...n.inherited];
        // A change with nothing of its kind to change does nothing: say so,
        // because the rule is read (it is not unrecognized text) and then ignored.
        if (!hasPerRoundBase(p, c.quantity, targets, !!c.rx)) {
          add({ severity: 'warning', code: 'per-round-no-base', line: c.line,
                message: `${text} has nothing to change — ${perRoundNeeds(p)}` });
          continue;
        }
        if (p.delta >= 0) continue;
        const total = within;
        const start = perRoundValue(p, { quantity: c.quantity, targets });
        if (total !== undefined) {
          const last = applyPerRound(p, total - 1, c.quantity, targets);
          const floor = last ? perRoundValue(p, last) : NaN;
          if (last && floor < (perRoundField(p) === 'reps' ? 1 : Number.EPSILON)) {
            add({ severity: 'error', code: 'per-round-below-one', line: c.line,
                  message: perRoundField(p) === 'reps'
                    ? `${text} reaches ${floor} by round ${total} — `
                      + `start at ${start - floor + 1} or above, or run fewer rounds`
                    : `${text} runs out by round ${total} — start higher, or run fewer rounds` });
          }
        } else if (!bounded) {
          // The step per round in the base's own unit, whatever unit the change is written in.
          const step = perRoundValue(p, applyPerRound(p, 1, c.quantity, targets)!) - start;
          add({ severity: 'warning', code: 'per-round-unbounded-descent', line: c.line,
                message: `${text} has no round limit and runs out after round ${Math.ceil(start / -step)}` });
        }
      }

      for (const u of n.unknown ?? []) unread(u, n.line);

      const [one, ...others] = n.type === 'superset' ? n.children.filter((c): c is Step => c.node === 'step') : [];
      if (others.length && [one, ...others].some((c) => (c.sets ?? 1) > 1)
          && (others.some((c) => c.sets !== one.sets) || [one, ...others.slice(0, -1)].some((c) => c.rest))) {
        add({ severity: 'warning', code: 'superset-sets', line: n.line,
              message: 'the lines of this superset don\'t all have the same sets, or one has a rest before the next, so it is read as all the sets of each in turn. '
                + 'To go round them, say the sets once (`superset x3:`), with the rest under it' });
      }

      if (n.children.length === 0 && n.type !== 'tally') {
        add({ severity: 'warning', code: 'empty-block', line: n.line, message: `${n.type} block is empty` });
      }

      /**
       * A partner rotation is two people doing two things at once and then
       * swapping, so it holds exactly two (spec §5.11.1). Three is not a longer
       * rotation — it is a shape the block cannot state, because with two
       * athletes the third thing has nobody to be simultaneous with. An error
       * rather than a warning: the block's whole claim is that these run
       * alongside each other, and with three that claim is false.
       */
      if (n.type === 'partnerRotation' && n.children.length !== 2 && n.children.length !== 0) {
        add({ severity: 'error', code: 'partner-rotation-arity', line: n.line,
              message: `partner rotation holds exactly two — this has ${n.children.length}. `
                + 'Two athletes work at once and then swap, so a third has nobody to work alongside; '
                + 'split it into two rotations, or use `any order:` if the pairing does not matter' });
      }

      /**
       * A block header that was never indented into the block holding it (spec
       * §2). Reported for the same reason unknown text is: the adoption rule
       * makes a *structural* guess, and held-and-inert must not also be silent —
       * one that changes what contains what least of all. `note` rather than
       * `warning`, because nothing is wrong: writing a file flat is allowed, and
       * `wdl fmt` writes the indentation that settles it.
       */
      if (n.adopted) {
        add({ severity: 'note', code: 'adopted-block', line: n.line,
              message: 'read as inside the block above it — it was never indented into one; '
                + 'indent it to say so, or run `wdl fmt`' });
      }

      /**
       * A bare custom label read as a section (spec §2, §11.1). It groups the
       * blocks under it and does nothing else — every enclosing round still
       * cycles its descendants. `note` rather than silence for the same reason
       * unknown text is said out loud: a coined heading that nobody indented and
       * a coined heading that is a typo look identical, and the fixed eight are
       * silent only because they are a closed vocabulary. `note` rather than
       * `warning` because nothing is wrong — spec §2 allows any custom label.
       */
      const isTabata = n.type === 'section' && TABATA.test(n.name ?? '');
      if (isTabata && /\d/.test(n.name!) && n.children.length && !n.children.some((c) => c.node === 'step')) {
        add({ severity: 'warning', code: 'tabata-clocked-already', line: n.line,
              message: `\`${n.name}\` says how long the work and the rest are, and so do the blocks under it, `
                + 'which are what counts. Take one of the two out' });
      }
      if (n.type === 'section' && n.name && !isTabata && !FIXED_SECTIONS.has(n.name.toLowerCase())) {
        add({ severity: 'note', code: 'custom-section', line: n.line,
              message: `read \`${n.name}\` as a section label — it groups the blocks under it `
                + 'and nothing else' });
      }

      checkScorePrimary(n.score, n.line);

      // `score: rounds + reps` only means something where rounds are open-ended.
      const s = n.score?.primary ?? '';
      const forTime = inForTime || s === 'time';
      if (/rounds/.test(s) && !n.score?.implied && n.type !== 'amrap' && n.type !== 'clock') {
        add({ severity: 'error', code: 'rounds-score-on-fixed-work', line: n.line,
              message: '`rounds + reps` needs an open-ended block — a fixed-round or for-time workout scores time' });
      }

      // A header's target is inherited by every child, so a question about it is
      // a question about all of them — and until 2026-08-18 nothing asked. Only
      // a step's own targets were checked, so `3 rounds @ 95/65:` was silent
      // where `- 10 Thruster @ 95/65` asks which reading is meant, and
      // `3 rounds @ 75%:` escaped the missing-reference warning the same way.
      checkTargets(n.inherited, n.line);

      walkBlocks(n.children, forTime, inCap || n.cap !== undefined, [...inherited, ...n.inherited], within);
    }
  };

  /**
   * `20 KB Swing @ 24kg or DB Snatch`: a target runs on, so the second movement is
   * in the first one's load and nobody is offered it (`nextStep` in the grammar).
   * Only where the front is a load and the back is no target of any kind:
   * `@ 95lb or 65lb` and `@ RPE 8 or less` say what they mean.
   */
  const swallowedAlternative = (text: string): [string, string] | undefined => {
    const m = text.match(/^(.*?)\s+or\s+([a-z].*)$/i);
    if (!m || parseTarget(m[1]).kind === 'raw' || parseTarget(m[2]).kind !== 'raw') return undefined;
    return [reg, opts.corpus].some((r) => r && r.resolve(m[2]).status !== 'unregistered') ? [m[1], m[2]] : undefined;
  };

  const checkTargets = (targets: Target[], line: number) => {
    for (const t of targets) {
      const text = t.kind === 'raw' || t.kind === 'pace' || t.kind === 'effort' ? t.text
        : t.kind === 'load' && t.load.kind === 'percent' ? `${t.load.value}% ${t.load.of ?? ''}` : '';
      const lost = swallowedAlternative(text);
      if (lost) {
        add({ severity: 'warning', code: 'or-in-target', line,
              message: `\`@ ${text}\` is read as one target, so \`${lost[1]}\` is not offered as a movement. `
                + `Give it an amount (\`@ ${lost[0]} or 10 ${lost[1]}\`), or put a target they share after the last one` });
        continue;
      }
      if (t.kind === 'raw' && SEX_SPLIT.test(t.text)) {
        add({ severity: 'question', code: 'ambiguous-load-split', line,
              message: `\`${t.text}\` has more than one common reading — say which`,
              candidates: ['men / women', 'Rx / scaled', 'two separate loads'] });
      }
      if (t.kind === 'load' && t.load.kind === 'percent' && !t.load.of) {
        add({ severity: 'warning', code: 'percent-no-reference', line,
              message: `\`${t.load.value}%\` has no reference — add \`1RM\`, \`TM\`, \`FTP\`, or a block label` });
      }
      if (t.kind === 'load' && t.load.kind === 'percent' && t.load.of) {
        const ref = t.load.of;
        const known = new Set(['TM', 'FTP', 'BW', ...(opts.profile ?? [])]);
        if (!known.has(ref) && !/^\d+RM$/.test(ref) && !labels.has(ref)) {
          add({ severity: 'warning', code: 'unknown-reference', line,
                message: `\`${ref}\` is neither an athlete-profile value nor a block label in this workout` });
        }
      }
      if (t.kind === 'load' && t.load.kind === 'reference' && !labels.has(t.load.name)) {
        add({ severity: 'warning', code: 'unknown-reference', line,
              message: `\`${t.load.name}\` is not a block label in this workout` });
      }
    }
  };

  // ---- step checks -------------------------------------------------------

  /**
   * A movement the corpus does not resolve, said out loud as a `note`. Not a
   * warning: an unregistered name is always legal (registry §7) — a custom
   * movement, a coined drill — so nothing here claims it is wrong, only that
   * it will drop out of muscle, volume and goal analysis, which is what a
   * typo costs. An ambiguous match is a note too, for the same reason: the
   * author's word is legal and the analysis just cannot pick one. The curated
   * registry's own `ambiguous-movement` question wins when it fires, so the
   * same name is not reported twice.
   */
  function corpusNotes(s: Step) {
    const seen = new Set<string>();
    const names = [s.movement, ...(s.options ?? []).map((o) => o.movement)];
    for (const name of names) {
      // `?` / `? pull` is a template hole — deliberately unfilled, not a name.
      if (!name || name.startsWith('?') || seen.has(name)) continue;
      seen.add(name);
      if (name === s.movement && reg.resolve(name).status === 'ambiguous') continue;
      const r = opts.corpus!.resolve(name);
      if (r.status === 'unregistered') {
        add({ severity: 'note', code: 'unregistered-movement', line: s.line,
              message: `\`${name}\` matches no movement in the registry — it will not count toward muscle, volume or goal analysis`
                + (s.quantity.kind === 'open' && /^[a-z][a-z -]*$/i.test(name) ? '. If it names a part of the workout, end it with a colon' : '') });
      } else if (r.status === 'ambiguous') {
        add({ severity: 'note', code: 'ambiguous-corpus-movement', line: s.line,
              message: `\`${name}\` matches more than one movement in the registry — analysis cannot pick one`,
              candidates: r.candidates.map((c) => c.title) });
      }
    }
  }

  /**
   * `Back Squat 5x5`, `Run 5k`, `Bench Press @ 135lb 3x8` — an amount after the
   * name, on a step that has none in front of it. The amount is in the movement
   * name (or in the load's text), so the step counts nothing and resolves to
   * nothing. The grammar recognizes the shape (`amountLast`) out of the same
   * productions that read it in the right place, so the two cannot drift.
   *
   * A name the registry holds is a name, whatever it ends in (`Bear Walk 2`), and
   * a bare number at the end is only an amount where what is left is a movement.
   */
  function amountAfterMovement(s: Step): { written: string; instead: string } | undefined {
    if (s.quantity.kind !== 'open') return undefined;
    const known = (name: string) => [reg, opts.corpus].some((r) => r && r.resolve(name).status !== 'unregistered');

    const load = s.targets.find((t) => t.kind === 'raw');
    if (load?.kind === 'raw') {
      const got = wdl().tryAmountLast(load.text);
      if (!got.ok || !/[a-z×]|\.\./i.test(got.value.amount)) return undefined;
      const { name, amount } = got.value;
      return { written: `${s.movement} @ ${load.text}`, instead: `${amount} ${s.movement} @ ${name}` };
    }
    if (known(s.movement)) return undefined;
    const got = wdl().tryAmountLast(s.movement);
    if (!got.ok) return undefined;
    const { name, amount } = got.value;
    // `Back Squat 3 x 10`: the `x 10` has already been read as a trailing set
    // count, so what is left on the name is the 3. The author wrote 3 sets of 10.
    if (/^\d+$/.test(amount) && s.sets) {
      return { written: `${s.movement} x ${s.sets}`, instead: `${amount}x${s.sets} ${name}` };
    }
    if (/^\d+$/.test(amount) && !known(name)) return undefined;
    return { written: s.movement, instead: `${amount} ${name}` };
  }

  // A warning, as for a held rep scheme: the step's whole amount is lost.
  const amountLast = (written: string, instead: string, line: number) =>
    add({ severity: 'warning', code: 'amount-after-movement', line,
          message: `\`${written}\` puts the amount after the movement, where it is not read. Write \`${instead}\`` });

  function checkStep(s: Step) {
    const q = s.quantity;
    if (s.headerWords) {
      const [words, inOne] = [s.headerWords, /^(?:work|min)/i.test(s.headerWords)];
      add({ severity: 'warning', code: 'header-as-step', line: s.line,
            message: `\`${words}\` is read as a movement. `
              + (inOne ? `Put its work on the same line (\`${words}: 10 Burpee\`), or end it with a colon and indent the work under it`
                : 'If it is about the lines under it, end it with a colon')
              + (/^\d/.test(words) ? '. If it is about the movement above it, put it on that line (`5x5 Back Squat`)' : '') });
      return;
    }
    // `-` alone: the line an editor keeps in a block with nothing in it yet.
    if (s.movement === '-') {
      add({ severity: 'warning', code: 'empty-step', line: s.line,
            message: 'this line is empty. Write a movement on it, or delete it' });
      return;
    }
    if ((q.kind === 'reps' || q.kind === 'floor') && q.value < 1) {
      add({ severity: 'error', code: 'non-positive-reps', line: s.line,
            message: `repetitions must be positive, got ${q.value}` });
    }
    if (q.kind === 'distance' && q.value <= 0) {
      add({ severity: 'error', code: 'non-positive-distance', line: s.line,
            message: `distance must be positive, got ${q.value}${q.unit}` });
    }
    if (q.kind === 'duration' && q.seconds <= 0) {
      add({ severity: 'error', code: 'non-positive-duration', line: s.line,
            message: 'duration must be positive' });
    }

    checkTargets(s.targets, s.line);
    for (const u of s.unknown ?? []) {
      /**
       * A rep scheme where a step's count goes (`- 21-15-9 Thruster`, held by
       * `heldScheme` in the grammar). A warning rather than the plain note other
       * held text gets: what is lost here is the step's whole count, so the step
       * runs open in every round — the author meant a number and has none.
       */
      if (HELD_SCHEME.test(u)) {
        add({ severity: 'warning', code: 'step-rep-scheme', line: s.line, message: heldSchemeMessage(u, s) });
        continue;
      }
      if (s.perRound?.to !== undefined && HELD_CHANGE.test(u)) {
        add({ severity: 'warning', code: 'rep-run-and-change', line: s.line,
              message: `\`${u}\` is not read beside \`${formatCount(q, s.perRound)}\` — a step has one change `
                + 'per round and the run is it, so nothing acts on the other' });
        continue;
      }
      // The generic note would leave the author with a rest that silently never happens.
      if (STEP_REST.test(u)) {
        add({ severity: 'warning', code: 'step-rest', line: s.line,
              message: `\`${u}\` is not a length this reads, so there is no rest. Write one like \`rest 90s\`, \`rest 2-3min\` or \`rest as needed\`` });
        continue;
      }
      // `Deadlift, 5 sets x 10 reps`: the amount after the name with a comma between.
      if (q.kind === 'open' && !s.sets && !wdl().tryAmountLast(s.movement).ok) {
        const got = wdl().tryAmountLast(`${s.movement} ${u}`);
        if (got.ok && got.value.amount === u) {
          amountLast(`${s.movement}, ${u}`, `${u} ${s.movement}`, s.line);
          continue;
        }
      }
      unread(u, s.line);
    }

    // `225x5x5` is how some logs have it. More sets than anybody does, at next to nothing, is that.
    const [first] = s.targets;
    if (s.sets && s.sets > 30 && first?.kind === 'load' && first.load.kind === 'absolute' && first.load.value < s.sets) {
      add({ severity: 'warning', code: 'weight-first', line: s.line,
            message: `this is read as ${s.sets} sets at ${first.load.value}${first.load.unit ?? 'lb'}. Sets come first here, then reps, then the weight: \`5x5x${s.sets}lb\`` });
    }

    if (!s.movement) return;
    const misplaced = amountAfterMovement(s);
    if (misplaced) {
      amountLast(misplaced.written, misplaced.instead, s.line);
      return;
    }
    if (opts.corpus) corpusNotes(s);
    const r = reg.resolve(s.movement);

    if (r.status === 'ambiguous') {
      add({ severity: 'question', code: 'ambiguous-movement', line: s.line,
            message: `\`${s.movement}\` matches more than one movement — say which`,
            candidates: r.candidates.map((c) => c.title) });
      return;
    }
    if (r.status === 'unregistered') return;   // always legal (registry §7)

    const e = r.entry;

    // A calorie or distance quantity needs a readout to come from.
    if (q.kind === 'calories' && !(e.measures ?? []).includes('calories')) {
      add({ severity: 'warning', code: 'no-calorie-readout', line: s.line,
            message: `${e.title} has no calorie readout — did you mean reps or a duration?` });
    }
    if (q.kind === 'distance' && !(e.measures ?? []).includes('distance')) {
      add({ severity: 'warning', code: 'no-distance-readout', line: s.line,
            message: `${e.title} does not cover distance — did you mean reps?` });
    }

    // Paired implements change the arithmetic, so a bare load is worth querying.
    const load = s.targets.find((t) => t.kind === 'load' && t.load.kind === 'absolute');
    if (load && load.kind === 'load' && load.load.kind === 'absolute') {
      if (e.load === 'per-implement' && !load.load.implements) {
        add({ severity: 'question', code: 'implement-arity', line: s.line,
              message: `${e.title} is loaded per implement — is \`${load.load.value}${load.load.unit}\` each, or the total?`,
              candidates: [`${e.implements ?? 2}x${load.load.value}${load.load.unit} (each)`,
                           `${load.load.value}${load.load.unit} (total)`] });
      }
    }

    // Counting mode: only ask where the registry admits several modes and
    // declares no default. A stated default is a convention, not a guess
    // (spec §1 rule 3), and canonical output makes it explicit either way.
    if (!s.side && !s.laterality && !e.defaultLaterality
        && (e.laterality?.length ?? 0) > 1 && q.kind === 'reps') {
      add({ severity: 'question', code: 'counting-mode', line: s.line,
            message: `${e.title} can be counted more than one way — say which`,
            candidates: e.laterality!.map((m) =>
              m === 'per-side' ? `each side (${q.value} per side)` :
              m === 'split' ? `(split) (${q.value} total)` : '(both)') });
    }
    if (s.laterality === 'per-side' && e.laterality && !e.laterality.includes('per-side')) {
      add({ severity: 'error', code: 'bad-counting-mode', line: s.line,
            message: `${e.title} is not a per-side movement` });
    }
  }

  // ---- the loads line ----------------------------------------------------

  /** A `loads:` line against the steps under it (spec §7.2): what it says, and who took what. */
  const checkLoads = (taken: Taken[]) => {
    const every = loadsLines(w);
    for (const l of every) {
      if (!l.items.length) {
        add({ severity: 'warning', code: 'loads-empty', line: l.line,
              message: '`loads:` names nothing. Write each implement and its size after it: `loads: KB 50lb, box 24in`' });
      }
      for (const { unread: text, of } of l.items) {
        if (text === undefined) continue;
        const split = twoSizes(text);
        if (split?.high) {
          add({ severity: 'error', code: 'loads-unread', line: l.line,
                message: `\`${text}\` says two heights, and this line takes one for everybody. Give one here, and the other in a \`variants:\` table` });
        } else if (split) {
          add({ severity: 'question', code: 'ambiguous-load-split', line: l.line,
                message: `\`${text}\` has more than one common reading, so nothing takes it. `
                  + `For women and men, write \`${split.of} (${split.sizes})${split.to}\``,
                candidates: ['men / women', 'Rx / scaled', 'two separate loads'] });
        } else {
          add({ severity: 'error', code: 'loads-unread', line: l.line,
                message: of ? `\`${text}\` has no unit, so nothing takes it. Write \`${text}in\` or \`${text}cm\``
                  : `\`${text}\` on the \`loads:\` line is not an implement and its size, like \`KB 50lb\`, \`DB light\` or \`box 24in\`` });
        }
      }
      if (l.next) {
        add({ severity: 'warning', code: 'loads-goes-on', line: l.next.line,
              message: `\`${l.next.text}\` is read as work. If it belongs to \`loads:\`, write it on that line, after a comma` });
      }
      for (const item of saidTwice(l)) {
        add({ severity: 'error', code: 'loads-twice', line: l.line,
              message: `\`${item.of}\` is on the \`loads:\` line twice. Keep one, or put the other weight on the line of the step it is for` });
      }
    }
    const names = (list: string[]) => [...new Set(list)].map((t) => `\`${t}\``).join(', ');
    for (const t of taken) {
      if (!t.ask) continue;
      const [first] = t.ask;
      const what = t.size === 'load' ? 'weight' : 'height';
      const named = `\`${first.of} ${t.movement}\``;
      add({ severity: 'question', code: 'loads-which', line: t.line,
            message: t.ask.length > 1
              ? `more than one on \`loads:\` fits \`${t.movement}\` (${names(t.ask.map(loadText))}), so it takes no ${what}. Name one on its line (${named}), or write the ${what} there`
              : `\`${t.movement}\` is done with \`${first.of}\` or with nothing, so it takes no ${what}. Write ${named} if it takes \`${loadText(first)}\`, or \`@ unloaded\``,
            candidates: t.ask.map(loadText) });
    }
    for (const [why, code, reason] of [
      ['words', 'loads-in-words', 'how heavy is said in words here'],
      ['found', 'loads-to-find', 'the athlete finds the weight here'],
    ] as const) {
      const kept = taken.filter((t) => t.kept && t.why === why);
      if (!kept.length) continue;
      add({ severity: 'note', code, line: kept[0].line,
            message: `${names(kept.map((t) => t.movement))}: ${reason}, so \`loads:\` gives none. Write the weight on that line if it takes one too` });
    }
    // What the larger list knows of a movement comes later in a browser, and until then
    // these would be about the list and not about the workout.
    if (!has('canonicalMovements')) return;
    const listed = taken.filter((t) => t.listed);
    if (listed.length) {
      add({ severity: 'note', code: 'loads-by-list', line: every[0].line,
            message: `${names(listed.map((t) => `${t.movement} @ ${loadText(t.item!)}`))}: the line doesn't name the implement, `
              + 'so this goes by the movement list. Name it there to say otherwise' });
    }
    for (const t of taken) {
      if (t.none) {
        add({ severity: 'note', code: 'loads-none', line: t.line,
              message: `nothing on \`loads:\` fits \`${t.movement}\`, so it has no ${t.size === 'load' ? 'weight' : 'height'}` });
      }
    }
    for (const l of every) {
      for (const item of l.items) {
        if (item.unread === undefined && !saidTwice(l).includes(item) && !taken.some((t) => t.item === item || (t.kept === item && t.why !== 'has') || t.ask?.includes(item))) {
          const own = taken.filter((t) => t.kept === item).map((t) => t.movement);
          add({ severity: 'warning', code: 'loads-unused', line: l.line,
                message: `no step takes \`${loadText(item)}\`${own.length ? `. ${names(own)}: the weight is said there already` : ''}` });
        }
      }
    }
  };

  // ---- the rest between sets ---------------------------------------------

  /** A `rest 2min between sets` against the sets around it (spec §6.1). */
  const checkRests = () => {
    const lines: Rest[] = [];
    const walk = (nodes: Node[]) => {
      nodes.forEach((n, i) => {
        const next = nodes[i + 1];
        if (n.node === 'step' && n.rest && !((n.sets ?? 1) > 1) && next?.node === 'rest') {
          add({ severity: 'note', code: 'rest-twice', line: n.line,
                message: `\`${restText(n.rest)}\` on this line and \`${restText(next)}\` under it are one rest, and the one under it counts` });
        }
        if (n.node !== 'block') return;
        if (n.rests) lines.push(n.rests);
        walk(n.children);
      });
    };
    if (w.rests) lines.push(w.rests);
    walk(w.body);
    if (!lines.length) return;
    const { taken, passed } = restsTaken(w);
    for (const r of lines) {
      if (!taken.includes(r.line)) {
        add({ severity: 'warning', code: 'rests-unused', line: r.line,
              message: `no sets take \`${restsText(r)}\`. It goes between sets (\`5x5 Back Squat\`, \`5 sets:\`, \`superset x3:\`) that have no rest of their own, and not into work on a clock or for time` });
      }
    }
    for (const b of passed) {
      add({ severity: 'note', code: 'rests-not-sets', line: b.line,
            message: `\`${headerText(b)}\` has work in it that isn't counted in reps, so it isn't read as sets and takes no rest. Write \`${b.count} sets:\` if they are, or a \`rest\` under it` });
    }
  };

  // ---- run ---------------------------------------------------------------

  // Collect labels first so forward references resolve.
  const collect = (nodes: Node[]) => {
    for (const n of nodes) {
      if (n.node !== 'block') continue;
      if (n.label) labels.add(n.label);
      collect(n.children);
    }
  };
  collect(w.body);

  // Read with each shared size on the steps that take it, so what is asked of a load is asked of those.
  const shared = readLoads(w);
  walkBlocks(shared.workout.body, false);
  if (loadsLines(w).length) checkLoads(shared.taken);
  checkRests();

  if (w.body.length === 0) {
    add({ severity: 'error', code: 'empty-workout', message: 'the workout has no blocks' });
  }

  // A score with no primary names nothing to rank by, and a `tiebreak` with
  // nothing to break the tie *in* is the inline twin of an orphan `tiebreak:`
  // line — which `parse` already reports. The two ways to write one: a brace that
  // never says `primary:` (`score: {tiebreak: reps at 5min}`), and a bare
  // `score:` with nothing after it. Both are held rather than refused, because an
  // absent field is absent and the fields the author did write are worth keeping;
  // saying so is validation's job, not the grammar's, for the same reason
  // `min < max` on a rep range is.
  if (w.score && !w.score.primary) {
    add({ severity: 'error', code: 'score-without-primary',
          message: 'a `score:` names what to rank by — this one names nothing; '
            + 'add a primary, or drop the line' });
  }

  checkScorePrimary(w.score);

  // `unscored` takes a step out of a score that adds steps up — tonnage, or a
  // rep total (DEC-036). Against any other stated primary (`time`, `load`, …)
  // it excludes nothing, and a flag that does nothing should not be silent.
  // Only an *explicit* primary is judged: an implied one is the block's own.
  const primary = w.score?.primary;
  if (primary && !/^(tonnage|reps|rounds \+ reps)(\s+per round)?$/.test(primary.trim())) {
    const eachStep = (nodes: Node[]) => {
      for (const n of nodes) {
        if (n.node === 'step') {
          if (n.flags.includes('unscored')) {
            add({ severity: 'note', code: 'unscored-no-effect', line: n.line,
                  message: '`unscored` excludes a step from `tonnage` or a rep total; '
                    + `\`score: ${primary}\` does not add steps up, so it changes nothing` });
          }
        } else if (n.node === 'block') eachStep(n.children);
        else if (n.node === 'interrupt') eachStep(n.body);
      }
    };
    eachStep(w.body);
  }

  const top = w.score?.primary ?? '';
  if (/rounds/.test(top)) {
    // The open-ended block may be nested — `3 rounds: AMRAP 5min: … rest 5min`
    // scores rounds+reps per interval, so search the whole tree, not just the top.
    const openEnded = (nodes: Node[]): boolean => nodes.some((n) =>
      n.node === 'block' && (n.type === 'amrap' || n.type === 'clock' || openEnded(n.children)));
    if (!openEnded(w.body)) {
      add({ severity: 'error', code: 'rounds-score-on-fixed-work',
            message: '`rounds + reps` needs an open-ended block; this workout has none' });
    }
  }

  return out.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
}

export const errorsOnly = (d: Diagnostic[]) => d.filter((x) => x.severity === 'error');
