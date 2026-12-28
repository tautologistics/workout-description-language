/**
 * `A or B`: what each alternative of a step says, and what is said of them all.
 *
 * An alternative is a whole step written short. It has its own movement and may
 * have its own amount, load, side, tempo and everything else a step line takes.
 * Until 2026-12-28 only the movement and the amount were kept, so whatever
 * followed the last alternative (`8 Pull-Up or Ring Row, unscored`) was read,
 * thrown away, and gone from the file after one `wdl fmt`.
 *
 * Two rules, and they are spec §"Pick one of":
 *
 * 1. **An alternative that names no amount takes the first one's**, with what
 *    belongs to an amount: the sets, the side it is counted on, what a `max`
 *    measures, and how it changes each round.
 * 2. **What follows the last alternative is said of all of them**, unless an
 *    earlier one says that thing for itself. `A or B @ 50lb` is 50lb whichever
 *    you pick; in `A @ 24kg or B @ 50lb` each has its own.
 *
 * The reading happens once, in `readAlternatives`. After that a step holds the
 * first alternative (the prescription) and `StepOption.parts` holds another's
 * where they differ, so what is shared is never stored: it is whatever they all
 * have, and `factor` finds it. That is what keeps `fmt`, the board and a chosen
 * division from each needing a rule of their own.
 */

import type { Step, StepOption, StepParts } from './ast.ts';
import { formatPerRound } from './units.ts';

const PART_FIELDS = [
  'rx', 'targets', 'measures', 'laterality', 'side', 'limb', 'tempo', 'sets', 'rest',
  'perRound', 'team', 'flags', 'notes', 'unknown',
] as const satisfies readonly (keyof StepParts)[];

/** A count written as a run, `8..1`, which is part of the count (spec §8.1). */
const isRun = (s: { perRound?: Step['perRound'] }) => s.perRound?.to !== undefined;

/** What a step says besides its movement and its count, empty fields left out. */
export function partsOf(s: Step): StepParts {
  const out: Record<string, unknown> = {};
  for (const f of PART_FIELDS) {
    const v = s[f];
    if (v === undefined || (Array.isArray(v) && !v.length) || (f === 'perRound' && isRun(s))) continue;
    out[f] = v;
  }
  return out as StepParts;
}

// --- one thing at a time -----------------------------------------------------

/** One thing a step says. Two atoms with one key answer the same question. */
interface Atom { key: string; parts: StepParts }

/** The keys that belong to an amount, so they are taken with it (rule 1). */
const OF_AMOUNT = new Set(['sets', 'laterality', 'measures', 'flag:max', 'perRound']);

function atomsOf(s: Step): Atom[] {
  const out: Atom[] = [];
  const put = (key: string, parts: StepParts) => out.push({ key, parts });
  const alternating = s.laterality === 'split' && s.notes.includes('alternating');
  if (s.laterality) {
    put('laterality', {
      laterality: s.laterality,
      ...(s.laterality === 'per-side' && s.limb ? { limb: s.limb } : {}),
      ...(alternating ? { notes: ['alternating'] } : {}),
    });
  }
  if (s.side) put('side', { side: s.side, ...(s.limb ? { limb: s.limb } : {}) });
  // A division's loads and a plain load are both the answer to "how heavy".
  const load = s.targets.filter((t) => t.kind === 'load');
  if (s.rx || load.length) put('load', { ...(s.rx ? { rx: s.rx } : {}), ...(load.length ? { targets: load } : {}) });
  for (const kind of new Set(s.targets.map((t) => t.kind))) {
    if (kind !== 'load') put(`target:${kind}`, { targets: s.targets.filter((t) => t.kind === kind) });
  }
  if (s.team) put('team', { team: s.team });
  if (s.sets) put('sets', { sets: s.sets });
  if (s.tempo) put('tempo', { tempo: s.tempo });
  // Reps are what a `max` counts until something says otherwise, so `count cal`
  // after `1min max Bike or Row` is not a second answer.
  const counts = s.measures === 'reps' && s.flags.includes('max');
  if (s.measures && !counts) put('measures', { measures: s.measures });
  if (s.perRound && !isRun(s)) put('perRound', { perRound: s.perRound });
  for (const f of s.flags) put(`flag:${f}`, { flags: [f], ...(counts && f === 'max' ? { measures: 'reps' } : {}) });
  if (s.rest) put('rest', { rest: s.rest });
  for (const n of s.notes) if (!(alternating && n === 'alternating')) put(`note:${n}`, { notes: [n] });
  for (const u of s.unknown ?? []) put(`unknown:${u}`, { unknown: [u] });
  return out;
}

const bare = (s: Step): Step => ({
  node: 'step', movement: s.movement, quantity: s.quantity,
  ...(isRun(s) ? { perRound: s.perRound } : {}),
  targets: [], flags: [], notes: [], comments: s.comments,
  ...(s.strayLines ? { strayLines: s.strayLines } : {}),
  line: s.line,
});

function withAtoms(s: Step, atoms: Atom[]): Step {
  const out = bare(s);
  for (const { parts } of atoms) {
    const { targets, flags, notes, unknown, ...rest } = parts;
    Object.assign(out, rest);
    if (targets) out.targets = [...out.targets, ...targets];
    if (flags) out.flags = [...out.flags, ...flags];
    if (notes) out.notes = [...out.notes, ...notes];
    if (unknown) out.unknown = [...(out.unknown ?? []), ...unknown];
  }
  return out;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// --- reading -----------------------------------------------------------------

/**
 * What a step said *as part of its amount*: the sets of `5x5 Squat`, the side of
 * `12/leg Lunge`. Written there it is that alternative's own; the same word after
 * the last movement is everybody's (`10 Lunge or Step-Up each leg`). Only the
 * grammar can tell the two apart, so it says so here as it reads.
 */
const amountSaid = new WeakMap<Step, Set<string>>();

export function sayingAmount(step: Step, read: () => void): void {
  const before = new Set(atomsOf(step).map((a) => a.key));
  read();
  const said = amountSaid.get(step) ?? new Set<string>();
  for (const { key } of atomsOf(step)) if (!before.has(key)) said.add(key);
  amountSaid.set(step, said);
}

/**
 * Several alternatives, each read as a step of its own, put together as one.
 *
 * `inline` is the difference between `A or B, unscored` and a `choice:` block.
 * On one line the end of the line belongs to everyone (rule 2); in a block each
 * alternative has a line, and what is on it is about that one.
 */
export function readAlternatives(read: Step[], inline: boolean): Step {
  if (read.length === 1) return settle(read[0]);
  const [first] = read;
  const own = read.map((s) => new Map(atomsOf(s).map((a) => [a.key, a])));
  const alts = read.map((s, i) => {
    if (i === 0 || s.quantity.kind !== 'open' || amountSaid.get(s)?.has('sets')) return { ...s };
    // First, as they are for an alternative that writes its amount out.
    own[i] = new Map([...[...own[0]].filter(([key]) => OF_AMOUNT.has(key)), ...own[i]]);
    return { ...s, quantity: first.quantity, ...(isRun(first) ? { perRound: first.perRound } : {}) };
  });

  if (inline) {
    const last = read[read.length - 1];
    const said = amountSaid.get(last);
    for (const a of atomsOf(last)) {
      if (said?.has(a.key) || own.slice(0, -1).some((o) => o.has(a.key))) continue;
      // A run already says how a count changes, so a second change is held.
      if (a.key === 'perRound' && alts.some(isRun)) {
        const text = formatPerRound(a.parts.perRound!);
        own[own.length - 1].delete(a.key);
        own[0].set(`unknown:${text}`, { key: `unknown:${text}`, parts: { unknown: [text] } });
      } else for (const o of own) o.set(a.key, a);
    }
  }
  const whole = alts.map((s, i) => withAtoms(s, [...own[i].values()]));
  // Under `choice:` each line was read alone, and `- Front Squat, rest 2min` only
  // has sets to rest between once it takes them from the `5x5` above it.
  whole.forEach((s, i) => {
    const held = heldRest.get(read[i]);
    if (!held || !hasSets(s)) return;
    s.rest = held;
    s.unknown = s.unknown?.filter((u) => u !== restWords.get(held));
  });
  // A rest is between sets, so it is kept by the alternatives that have some.
  if (whole.some(hasSets)) for (const s of whole) if (!hasSets(s)) delete s.rest;
  whole.forEach(settle);
  if (inline) {
    // Text the language does not read is about no alternative in particular.
    const unknown = [...new Set(whole.flatMap((s) => s.unknown ?? []))];
    if (unknown.length) for (const s of whole) s.unknown = unknown;
  }
  return combine(whole, inline ? 'inline' : 'block');
}

const hasSets = (s: Step) => (s.sets ?? 0) > 1;

/** The words a step's rest was written in, for when nothing can act on it. */
const restWords = new WeakMap<object, string>();
/** The rest itself, for a step that was held for having no sets. */
const heldRest = new WeakMap<Step, NonNullable<Step['rest']>>();
export const readRestFrom = (step: Step, words: string) => { if (step.rest) restWords.set(step.rest, words.trim()); };

/**
 * What can only be asked of a whole step. The sets a rest goes between may come
 * before it or after it, and on another alternative, so both questions wait
 * until every alternative has what it is given.
 */
function settle(step: Step): Step {
  if (isRun(step) && step.quantity.kind === 'reps') {
    const run = `${step.quantity.value}..${step.perRound!.to}`;
    // `3x8..1` could be three sets of each round's count or one count a set, so
    // the run is held rather than guessed at.
    if (step.sets) {
      delete step.perRound;
      step.quantity = { kind: 'open' };
      step.unknown = [...new Set([run, ...(step.unknown ?? [])])];
    }
  }
  // A rest is between sets or it is not on this line.
  if (step.rest && !hasSets(step)) {
    step.unknown = [...(step.unknown ?? []), restWords.get(step.rest) ?? 'rest'];
    heldRest.set(step, step.rest);
    delete step.rest;
  }
  return step;
}

// --- holding -----------------------------------------------------------------

/** Every alternative as a step that stands alone. A step with none is one. */
export function alternatives(s: Step): Step[] {
  const { options, optionsForm: form, ...first } = s;
  if (!options || options.length < 2) return [first];
  const shared = partsOf(first);
  // The step's comments stand over `choice:`; the first alternative's over its line.
  if (form === 'block') first.comments = options[0].comments ?? [];
  return [first, ...options.slice(1).map((o): Step => ({
    ...bare({ ...first, movement: o.movement, quantity: o.quantity, perRound: o.perRound }),
    comments: o.comments ?? [], strayLines: o.strayLines,
    ...(o.parts ?? shared), ...(o.perRound ? { perRound: o.perRound } : {}),
  }))];
}

/** The reverse: one step again, holding only what the others say differently. */
export function combine(alts: Step[], form: Step['optionsForm']): Step {
  const [first] = alts;
  const block = form === 'block';
  const parts = partsOf(first);
  const options = alts.map((s, i): StepOption => {
    const p = partsOf(s);
    return {
      movement: s.movement, quantity: s.quantity,
      ...(isRun(s) ? { perRound: s.perRound } : {}),
      ...(i > 0 && !samePartsAs(p, parts) ? { parts: p } : {}),
      ...(block && s.comments.length ? { comments: s.comments } : {}),
      ...(i > 0 && s.strayLines ? { strayLines: s.strayLines } : {}),
    };
  });
  return { ...first, options, optionsForm: form };
}

const samePartsAs = (a: StepParts, b: StepParts) => PART_FIELDS.every((f) => same(a[f], b[f]));

/** Change a step, and every alternative it offers, by the same rule. */
export function mapAlternatives(s: Step, f: (s: Step) => Step): Step {
  const alts = alternatives(s);
  return alts.length === 1 ? f(s)
    : { ...combine(alts.map(f), s.optionsForm), comments: s.comments, line: s.line };
}

// --- writing -----------------------------------------------------------------

export interface Factored {
  /** Each alternative with only what is its own. */
  own: Step[];
  /** What every one of them says, on a step with no movement. */
  shared: Step;
  /** Whether alternative `i` may be written as a name alone, taking the first's amount. */
  nameOnly: boolean[];
}

/** What each alternative says for itself, and what they all say. */
export function factor(alts: Step[]): Factored {
  const atoms = alts.map(atomsOf);
  const amount = atoms.map((o) => o.filter((a) => OF_AMOUNT.has(a.key)));
  // `10 Curl x3 or 3 sets of Row`: the three sets are Row's whole amount, so they
  // are written as one and not once for both.
  const setsShared = alts.every((s, i) => s.quantity.kind !== 'open'
    || (alts[0].quantity.kind === 'open' && same(amount[i], amount[0])));
  const everyones = (a: Atom) => (a.key !== 'sets' || setsShared)
    && atoms.every((o) => o.some((b) => b.key === a.key && same(a.parts, b.parts)));
  const own = atoms.map((o) => o.filter((a) => !everyones(a)));
  const amountDiffers = own.map((o) => o.some((a) => OF_AMOUNT.has(a.key)));
  return {
    own: alts.map((s, i) => withAtoms(s, own[i])),
    shared: { ...withAtoms({ ...alts[0], strayLines: undefined, perRound: undefined }, atoms[0].filter(everyones)),
      movement: '', quantity: { kind: 'open' }, comments: [] },
    nameOnly: alts.map((s, i) => i > 0 && !amountDiffers[0] && !amountDiffers[i]
      && same(s.quantity, alts[0].quantity) && s.perRound?.to === alts[0].perRound?.to),
  };
}
