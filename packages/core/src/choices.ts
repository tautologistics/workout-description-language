/**
 * Which movement was done where the workout offers a choice, round by round.
 *
 * `400m Run or Row or Ski Erg` is a line of the workout that leaves something to
 * whoever does it. What they picked is written in their result, under `choices:`:
 *
 *     choices:
 *       - Run or Row or Ski Erg: Ski Erg, Run, Row
 *
 * **Picking is a way of reading the workout, as a division is.** `withPicks` puts the
 * movement that was picked in the place of the choice, and everything after that, the
 * cues, the clocks, the weights and the names in `times:`, reads an ordinary workout.
 * Where the pick changes from round to round one line of the workout is several
 * movements, so the choice stays on it and `run` is told which one each time is.
 *
 * **A pick belongs to a line and not to a name.** A buy-in and a buy-out may offer the
 * same choice, and an AMRAP between them comes round nobody knows how often, so a list
 * over all three in order would give the buy-out's pick to a round of the AMRAP.
 *
 * Nothing is assumed: a choice with no entry, and a `?` in a list, say that nobody said.
 */

import type { Workout, Node, Step } from './ast.ts';
import { alternatives, combine } from './options.ts';
import { aloneLabel, countName } from './timeline.ts';
import { depluralize, fold } from './fold.ts';
import { supersetsAsRounds } from './rests.ts';

/** One choice of the workout and what was picked, as the record writes it. */
export interface ResultChoice {
  /** The alternatives, by name: `Run or Row or Ski Erg`. */
  of: string;
  /** One for each time the line came round, the last holding for the rest. `?` is not said. */
  picks: string[];
  line: number;
}

/** For each line with a choice, the alternative picked each time it comes round. */
export type Picks = Map<number, number[]>;
/** The place in a list of a time nobody said anything of. */
export const UNSAID = -1;

export interface ChoiceLine {
  /** The line of the workout it is on, which the cues made of it have too. */
  line: number;
  of: string;
  /** What tells its alternatives apart: their names, and how much of it where two are one movement. */
  names: string[];
  /** Each as it would read alone: `400m Run`. */
  labels: string[];
  /** Whether they are so many sets each, and not as many: `5x5 … or 3x10 …`, where one is picked for all its sets. */
  whole: boolean;
}

/** One way of asking whether two names are one movement. */
type Key = (name: string) => string;
const spelled: Key = (name) => depluralize(fold(name));

/** The pick for the nth time a line comes round. */
export const pickAt = (list: number[] | undefined, n: number): number =>
  (list?.length ? list[Math.min(n, list.length - 1)] : UNSAID);

/** A list with its last one written once, since that holds for the rest. */
const short = <T>(list: T[]) => {
  const out = [...list];
  while (out.length > 1 && out[out.length - 1] === out[out.length - 2]) out.pop();
  return out;
};

const eachStep = (nodes: Node[], f: (s: Step) => void): void => {
  for (const n of nodes) {
    if (n.node === 'step') f(n);
    else if (n.node === 'block') eachStep(n.children, f);
    else if (n.node === 'interrupt') eachStep(n.body, f);
  }
};

function mapSteps(n: Node, f: (s: Step) => Step): Node {
  if (n.node === 'step') return f(n);
  if (n.node === 'block') return { ...n, children: n.children.map((c) => mapSteps(c, f)) };
  if (n.node === 'interrupt') return { ...n, body: n.body.map((c) => mapSteps(c, f)) };
  return n;
}

function namesOf(alts: Step[]): string[] {
  const plain = (t: string) => t.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
  const sets = (a: Step) => (a.sets ? `${a.sets}x` : '');
  const ways = [(a: Step) => a.movement, (a: Step) => sets(a) + countName(a), (a: Step) => sets(a) + aloneLabel(a)];
  const all = ways.map((way) => alts.map((a) => plain(way(a))));
  return all.find((names) => new Set(names.map(spelled)).size === names.length)
    ?? all[2].map((name, i) => `${name} (${i + 1})`);
}

/** Every line of a workout that offers a choice, in order. */
export function choiceLines(w: Workout): ChoiceLine[] {
  const out: ChoiceLine[] = [];
  eachStep(w.body, (s) => {
    const alts = alternatives(s);
    if (alts.length < 2) return;
    const names = namesOf(alts);
    out.push({
      line: s.line, of: names.join(' or '), names,
      labels: alts.map((a) => (a.sets ? `${a.sets}x` : '') + aloneLabel(a)),
      whole: alts.some((a) => (a.sets ?? 1) !== (alts[0].sets ?? 1)),
    });
  });
  return out;
}

/** The same alternatives are the same choice, in whichever order they are named. */
const keyOf = (names: string[], key: Key) => names.map(key).sort().join('|');
/** What a choice is between, from `Run or Row`. The reader has made every space in it one. */
export const namesIn = (of: string) => of.split(/ or /i);

/** Which of a line's alternatives a name is. */
function indexOf(name: string, { names }: ChoiceLine, key: Key): number {
  const at = names.findIndex((n) => spelled(n) === spelled(name));
  if (at >= 0) return at;
  const like = names.flatMap((n, i) => (key(n) === key(name) ? [i] : []));
  return like.length === 1 ? like[0] : UNSAID;
}

/** Each entry, with the lines of the workout it speaks for. */
function spokenFor(lines: ChoiceLine[], choices: ResultChoice[], key: Key): { entry: ResultChoice; lines: ChoiceLine[] }[] {
  const met = new Map<string, number>();
  return choices.map((entry) => {
    const is = keyOf(namesIn(entry.of), key);
    const nth = met.get(is) ?? 0;
    met.set(is, nth + 1);
    const same = lines.filter((l) => keyOf(l.names, key) === is);
    const alone = choices.filter((c) => keyOf(namesIn(c.of), key) === is).length === 1;
    return { entry, lines: alone ? same : same.slice(nth, nth + 1) };
  });
}

/**
 * What a record picked, by line of the workout.
 *
 * Where several lines offer the same choice, as many entries go line by line, and one
 * entry speaks for all of them.
 */
export function picksOf(w: Workout, choices: ResultChoice[], key: Key = spelled): Picks {
  const out: Picks = new Map();
  if (!choices.length) return out;
  for (const { entry, lines } of spokenFor(choiceLines(w), choices, key)) {
    for (const l of lines) {
      const list = entry.picks.map((p) => indexOf(p, l, key));
      if (list.some((i) => i !== UNSAID)) out.set(l.line, list);
    }
  }
  return out;
}

/** What in `choices:` names nothing in this workout: the entry, and the pick where that is it. */
export function unmatched(w: Workout, choices: ResultChoice[], key: Key = spelled): { entry: ResultChoice; pick?: string }[] {
  return spokenFor(choiceLines(w), choices, key).flatMap(({ entry, lines }) => (!lines.length ? [{ entry }]
    : entry.picks.filter((p) => p !== '?' && indexOf(p, lines[0], key) === UNSAID).map((pick) => ({ entry, pick }))));
}

/**
 * And back: the picks as a record writes them. `was` is what the record said before, for
 * what in it the workout doesn't know: it says nothing here, and stays in the record.
 */
export function choicesOf(w: Workout, picks: Picks, was: ResultChoice[] = [], key: Key = spelled): ResultChoice[] {
  const lines = choiceLines(w);
  const before = spokenFor(lines, was, key);
  const heard = new Map(before.flatMap(({ entry, lines: of }) => of.map((l) => [l.line, entry.picks] as const)));
  const namesOn = (l: ChoiceLine): string[] => {
    const list = picks.get(l.line);
    // Taken back by hand, so nothing of it is left.
    const then = list && !list.length ? [] : heard.get(l.line) ?? [];
    const unknown = (n: number) => {
      const name = then[Math.min(n, then.length - 1)];
      return name && indexOf(name, l, key) === UNSAID ? name : '?';
    };
    const out = Array.from({ length: Math.max(list?.length ?? 0, then.length) }, (_, n) => l.names[pickAt(list, n)] ?? unknown(n));
    return out.some((n) => n !== '?') ? short(out) : [];
  };
  const named = new Map(lines.map((l) => [l, namesOn(l)]));
  return [...lines.flatMap((l) => {
    // One entry would speak for every line with this choice, so the others have one too.
    const same = lines.filter((x) => keyOf(x.names, key) === keyOf(l.names, key));
    if (!same.some((x) => named.get(x)!.length)) return [];
    return [{ of: l.of, picks: named.get(l)!.length ? named.get(l)! : ['?'], line: 0 }];
  }), ...before.flatMap(({ entry, lines: of }) => (of.length ? [] : [entry]))];
}

/** The one alternative picked every time, or nothing where it changes or isn't said. */
const always = (list: number[] | undefined) =>
  (list?.length && list[0] !== UNSAID && list.every((i) => i === list[0]) ? list[0] : undefined);

/**
 * The workout as it is done with these picks. A line with one pick for every round
 * becomes that movement. One whose pick changes stays a choice, for `run` to go by.
 *
 * `begun` is the picks the session began with, for a pick that is changed after. The
 * marks of a session are places in the list of cues, so a correction may not change how
 * many there are: `5x5 Back Squat or 3x10 Front Squat` goes on having the sets it had.
 */
export function withPicks(w: Workout, picks: Picks, begun?: Picks): Workout {
  if (!picks.size && !begun?.size) return w;
  return {
    ...w,
    body: w.body.map((n) => mapSteps(n, (s) => {
      let alts = alternatives(s);
      if (alts.length < 2) return s;
      if (begun) {
        const { sets, rest } = alts[always(begun.get(s.line)) ?? 0];
        alts = alts.map(({ sets: _, rest: __, ...a }) => ({ ...a, ...(sets ? { sets } : {}), ...(rest ? { rest } : {}) }));
      }
      const one = always(picks.get(s.line));
      const over = { comments: s.comments, line: s.line };
      if (one !== undefined) return { ...alts[one], ...over };
      return begun ? { ...combine(alts, s.optionsForm), ...over } : s;
    })),
  };
}

/**
 * The same for an analysis, which reads a tree and no list of cues. Where the pick
 * changes, a step right inside a block whose rounds are counted is written out round
 * by round (`Step.byRound`). Anywhere else it has room for one movement, and it is
 * the one picked most often.
 */
export function asPicked(w: Workout, picks: Picks): Workout {
  if (!picks.size) return w;
  /** `counted` is a block with rounds right around it, and `of` how many, where it says. */
  const walk = (nodes: Node[], counted: boolean, inside: boolean, of = 0): Node[] => nodes.map((n) => {
    if (n.node === 'block') {
      // A clock has a count only where its window holds a whole number of rounds, and
      // `compile` knows that. Where it has none it keeps the choice.
      const counted = ['repeat', 'ladder', 'clock'].includes(n.type) && !n.untilFailure;
      const again = counted || ['clock', 'amrap', 'attempts', 'build'].includes(n.type);
      const times = n.type === 'clock' ? 0 : n.scheme?.length ?? n.count ?? 0;
      return { ...n, children: walk(n.children, counted && !inside, inside || again, typeof times === 'number' ? times : 0) };
    }
    const list = n.node === 'step' ? picks.get(n.line) : undefined;
    if (n.node !== 'step' || !list || always(list) !== undefined) return n;
    const alts = alternatives(n).map((a) => ({ ...a, comments: n.comments, line: n.line }));
    if (counted && alts.every((a) => !a.sets || a.sets === 1)) {
      // One for every round, where it says how many: each has a weight of its own.
      return { ...n, byRound: Array.from({ length: Math.max(of, list.length) }, (_, r) => alts[pickAt(list, r)] ?? n) };
    }
    const often = (i: number) => list.filter((x) => x === i).length;
    return alts[list.filter((i) => i !== UNSAID).reduce((a, b) => (often(b) > often(a) ? b : a))];
  });
  const fixed = withPicks(supersetsAsRounds(w), picks);
  return { ...fixed, body: walk(fixed.body, false, false) };
}
