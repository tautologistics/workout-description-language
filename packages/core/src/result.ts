/**
 * A result: one execution of a workout, written down.
 *
 * A workout file is a **class** — what the session *is*, the same for everyone
 * who does it, and the thing on the whiteboard. A result is an
 * **instantiation**: one person, one day, the weights they actually put on the
 * bar and what the clock said at the end. Settled 2026-08-19; the consequence
 * that matters here is that `progress` can finally be asked about load, because
 * a load a reader wants ramped week over week is a fact about a series of
 * *executions* and never about a series of files.
 *
 * Three things make this a second record type rather than more fields on a
 * workout:
 *
 * **The definition must not know.** A whiteboard says what to do. What you did
 * is written next to it, in a different hand, afterwards — and one workout has
 * as many results as it has been done.
 *
 * **A result outlives the file.** It carries a `snapshot:` of the workout text
 * as it was, so it survives the file being edited, deleted or unreachable, and
 * the snapshot doubles as the version record — which is why the format needs no
 * revision numbering (roadmap §3.2.1).
 *
 * **Identity is a pointer, not a hash.** `result: crossfit:fran` is any unique
 * string with an optional namespace, unique only within the repository holding
 * it, and **never derived from content** (spec §1, roadmap §3.2.1). A formatter
 * change rewrites every stored workout and nothing breaks, because nothing
 * durable ever referenced the text.
 *
 * The file is the same indentation-and-colon shape as a workout, a goals file
 * and a program, read by the same phase-1 line reader — a fourth record, not a
 * fourth notation.
 *
 *     result: crossfit:fran
 *     date: 2026-08-23
 *     athlete: chris
 *     division: women
 *     score: 8:42
 *     splits: 2:50, 3:01, 2:51
 *     notes: grip gave out in round 3
 *
 *     choices:
 *       - Run or Row: Row
 *
 *     loads:
 *       - Thruster @ 95lb
 *
 *     times:
 *       round 1 of 3:
 *         - 21 Thrusters in 1:35
 *         - 21 Pull-Ups in 1:15
 *
 *     snapshot:
 *       # Fran
 *       for time:
 *         21-15-9:
 *           - Thruster
 *           - Pull-Up
 */

import type { Workout, Node, Step, Target } from './ast.ts';
import { depluralize, fold } from './fold.ts';
import type { Diagnostic } from './validate.ts';
import type { SeriesEntry } from './goals.ts';
import { readLines, type Line } from './lines.ts';
import { parse } from './parse.ts';
import { compile } from './timeline.ts';
import { checkVersion, WDL_VERSION } from './version.ts';
import { loadKilograms, parseDuration, parseTarget } from './units.ts';
import { asPicked, namesIn, picksOf, unmatched, type ResultChoice } from './choices.ts';
import { giveRests, readRest, restFor, restPlaces, type ResultRest } from './rests.ts';
import { resolve, movementLookup, sameMovement, withTargets, type ResolveOptions } from './variants.ts';

export type { ResultChoice } from './choices.ts';
export type { ResultRest } from './rests.ts';

/** One movement and what it actually weighed, keyed the way a `variants:` entry is. */
export interface ResultLoad {
  movement: string;
  /**
   * As written, after the `@`: one weight, or one for each time the movement came
   * round, `60kg, 80kg, 100kg`. Each is read by the same code a `variants:` value
   * is; `loadsOf` splits them.
   */
  value: string;
  line: number;
}

/** One time through something, as the record names it: `round 2 of 5`. */
export interface ResultRound {
  /** What it is called: `round`, `set`, `attempt`. */
  word: string;
  round: number;
  /** How many there were to be, where the workout says. */
  of?: number;
}

/** One movement that was done, or a rest, and the rounds it was in, outermost first. */
export interface ResultWork {
  /** The amount and the movement, `21 Thrusters`. A rest is `rest`. */
  text: string;
  /** Everything in one round holds the *same object*, so two rounds that read alike stay two. */
  rounds: ResultRound[];
  /**
   * Where the time is shared: about how many seconds of it this took, as somebody put it
   * down afterwards. A guess they stood by, and never a measurement (`estimate.ts`).
   */
  about?: number;
  /** Where the time is shared: this was not done, and the time is of the others. */
  skipped?: true;
}

/**
 * One measured time, and what was done in it.
 *
 * Almost always one movement. More than one says that only their time together is
 * known: the athlete moved the board on past several at once, so where one ended
 * and the next began was never observed, and dividing the time between them would
 * be making it up. The person may put down what it likely was, and that is `about`
 * on the work, beside the time and never in place of it.
 */
export interface ResultTime {
  seconds: number;
  work: ResultWork[];
  /** The clock or the athlete stopped the session while this was being done. */
  unfinished?: true;
  /**
   * None of it was done: the athlete said so, or the board was moved past it sooner than it could
   * be. So the time is what went by, and not how long the work took.
   */
  skipped?: true;
}

export interface Result {
  /**
   * The workout this is a result of, by id (spec §1). Optional, because a
   * workout you wrote this morning has no `@id` and you still did it — the
   * `snapshot` is what makes the record self-contained, and the id is what
   * makes it findable.
   */
  workout?: string;
  /** `YYYY-MM-DD`, or `YYYY-MM-DD HH:MM` where two sessions share a day. */
  date?: string;
  athlete?: string;
  /** Which division was read, in the sense `divisions()` means (spec §10.1). */
  division?: string;
  /**
   * The recurring session this was an instance of. `progress` compares like to
   * like and nothing else; without a slot, the workout id is the honest default
   * — two results of the same workout are the same session twice.
   */
  slot?: string;
  /** What was scored, as written. Checked against what the workout declares. */
  score?: string;
  /** Per-round or per-checkpoint times, as written. */
  splits: string[];
  /** What was picked where the workout offers a choice. See `choices.ts`. */
  choices: ResultChoice[];
  loads: ResultLoad[];
  /** The rest between sets that was given before the start, where the workout leaves it open (`rests.ts`). */
  rests: ResultRest[];
  /**
   * What the clock saw, in the order it happened. The times follow each other with
   * no gap, so they add up to the session: a round's time and the total are sums
   * of these and are never held beside them.
   */
  times: ResultTime[];
  /** Seconds the clock stood still, which the times leave out. */
  paused?: number;
  notes: string[];
  /**
   * The WDL version that read the workout (`version.ts`). The snapshot is kept word for
   * word and never brought up to date, so this is what says how to take it. A record
   * from before the field existed was read by 0.2.
   */
  wdl?: string;
  /**
   * The workout text as it was on the day, held **verbatim**.
   *
   * Verbatim is the whole point and it is why this is sliced out of the raw
   * source rather than read through the line tree and re-rendered: a snapshot
   * that has been through a formatter is a copy of what the formatter thinks
   * today, which is exactly the reference that was rejected in §3.2.1. Comments,
   * blank lines and the author's own indentation are part of what happened.
   */
  snapshot?: string;
  errors: { line: number; message: string }[];
}

const empty = (): Result => ({ splits: [], choices: [], loads: [], rests: [], times: [], notes: [], errors: [] });

const DATE = /^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2})?$/;

/**
 * Reading a result is a line grammar, like a workout, a goals file and a program.
 *
 * Fields are read from the top level **and** from under a `result:` header, and
 * that is not a courtesy — it is forced. A `result:` naming no id ends in a
 * colon, so phase 1 opens a container and everything after it is its child
 * (spec §2). Accepting one shape would have made the id optional in the type and
 * unwritable in practice.
 */
export function parseResult(source: string): Result {
  const r = empty();
  const raw = source.split(/\r?\n/);
  const fail = (line: number, message: string) => r.errors.push({ line, message });

  const field = (node: Line) => {
    const colon = node.text.indexOf(':');
    if (colon === -1) { fail(node.line, `expected "<key>: <value>", got "${node.text}"`); return; }
    const key = node.text.slice(0, colon).trim().toLowerCase();
    const value = node.text.slice(colon + 1).trim();

    switch (key) {
      case 'result':
        if (value) r.workout = value;
        for (const child of node.children) field(child);
        return;
      // The one wrong guess anybody will make, because roadmap §3.2 sketched it
      // that way. Named rather than accepted: two spellings for the id is what
      // queue item 1 spent a day removing elsewhere, and `workout:` a field away
      // from `snapshot:` would be two names for the same workout.
      case 'workout':
        fail(node.line, 'the workout id goes on the `result:` line — `result: crossfit:fran`');
        return;
      case 'date':
        if (!DATE.test(value)) {
          fail(node.line, `date: expected YYYY-MM-DD, got "${value}"`);
        } else r.date = value;
        return;
      case 'athlete': r.athlete = value || undefined; return;
      case 'division': r.division = value || undefined; return;
      case 'slot': r.slot = value || undefined; return;
      case 'score': r.score = value || undefined; return;
      case 'splits':
        r.splits.push(...value.split(',').map((s) => s.trim()).filter(Boolean));
        return;
      case 'paused': {
        const at = clockSeconds(value);
        if (at === undefined) fail(node.line, `paused: expected a time like 1:30, got "${value}"`);
        else r.paused = at;
        return;
      }
      case 'times':
        r.times.push(...readTimes(node.children, fail));
        return;
      case 'notes':
      case 'note':
        if (value) r.notes.push(value.replace(/^"|"$/g, ''));
        return;
      case 'choices':
      case 'choice':
        for (const child of node.children) {
          // One space for any, so that nothing after this has a run of them to go through.
          const text = child.text.replace(/\s+/g, ' ').trim().replace(/^- ?/, '');
          if (!text) continue;
          const said = /^(.+? or .+?): (.+)$/i.exec(text);
          const picks = said?.[2].split(',').map((p) => p.trim()).filter(Boolean) ?? [];
          if (!said || !picks.length) { fail(child.line, `choices: expected "<movement> or <movement>: <the one picked>", got "${text}"`); continue; }
          r.choices.push({ of: said[1].trim(), picks, line: child.line });
        }
        return;
      case 'loads':
      case 'load':
        for (const child of node.children) {
          const text = child.text.replace(/^-\s*/, '').trim();
          if (!text) continue;
          // `Back Squat @ 102.5kg`, in the step's own spelling. The `@` is where
          // this language already puts a load on a movement, and a result that
          // reads like the line it is a result of is one less thing to learn.
          const at = text.indexOf('@');
          if (at === -1) { fail(child.line, `loads: expected "<movement> @ <load>", got "${text}"`); continue; }
          const movement = text.slice(0, at).trim();
          const written = text.slice(at + 1).trim();
          if (!movement || !written) { fail(child.line, `loads: expected "<movement> @ <load>", got "${text}"`); continue; }
          r.loads.push({ movement, value: written, line: child.line });
        }
        return;
      case 'rests':
      case 'rest': {
        const said = (text: string, line: number, of?: string) => {
          if (readRest(text)) r.rests.push({ ...(of ? { of } : {}), value: text, line });
          else fail(line, `rests: expected a length like 2min, got "${text}"`);
        };
        if (value) said(value, node.line);
        for (const child of node.children) {
          const text = child.text.replace(/^-\s*/, '').trim();
          const at = text.lastIndexOf(': ');
          if (at > 0) said(text.slice(at + 2).trim(), child.line, text.slice(0, at).trim());
          else if (text) fail(child.line, `rests: expected "<movement>: <length>", got "${text}"`);
        }
        return;
      }
      case 'wdl':
        if (/^\d+\.\d+$/.test(value)) r.wdl = value;
        else fail(node.line, `wdl: expected a version like ${WDL_VERSION}, got "${value}"`);
        return;
      case 'snapshot':
        r.snapshot = slice(raw, node.line, node.indent);
        if (r.snapshot === undefined) fail(node.line, 'snapshot: needs the workout text indented under it');
        return;
      default:
        fail(node.line, `unknown field "${key}"`);
    }
  };

  // A score of `5 {rx` would take the notes under it into the score, and show them with it.
  for (const node of readLines(source, { wraps: false })) {
    if (!node.text) continue;
    field(node);
  }

  if (!r.workout && !r.snapshot && !r.errors.length) {
    fail(1, 'a result needs a workout id, a snapshot, or both — otherwise nothing says what it is a result of');
  }
  return r;
}

/** `1:35`, `0:45`, `1:04:19`. */
function clockSeconds(text: string): number | undefined {
  const d = /^\d/.test(text.trim()) ? parseDuration(text.trim()) : null;
  return d?.kind === 'duration' ? d.seconds : undefined;
}

/**
 * Seconds as a clock reads them, `0:45` and `1:04:19`: how every time in a record is
 * written. Only seconds that have passed count, as on a stopwatch and on the board.
 * The thousandth is for sums that come out a hair under the second they are.
 */
export function clockText(seconds: number): string {
  const n = Math.max(0, Math.floor(seconds + 0.001));
  const h = Math.floor(n / 3600);
  const two = (v: number) => String(v).padStart(2, '0');
  return h ? `${h}:${two(Math.floor((n % 3600) / 60))}:${two(n % 60)}`
    : `${Math.floor(n / 60)}:${two(n % 60)}`;
}

const ROUND = /^([a-z]+) (\d+)(?: of (\d+))?:$/i;
const FLAGS = ['unfinished', 'skipped'] as const;
const SKIPPED = ', skipped';

/** `21 Thrusters in 1:35, unfinished`, taken apart. Read from the end, where the time is. */
function timed(text: string): { what: string; seconds: number; flags: string[] } | undefined {
  const m = /^(.+)\sin\s+(\d\S*?)((?:\s*,\s*(?:unfinished|skipped))*)$/.exec(text);
  const seconds = m ? clockSeconds(m[2]) : undefined;
  if (!m || seconds === undefined) return undefined;
  return { what: m[1].trim(), seconds, flags: m[3].split(',').map((f) => f.trim()).filter(Boolean) };
}

/**
 * The `times:` section: rounds as headers, one line for each movement, and
 * `together in 2:50:` over the ones that share a time. Under it a movement may say
 * `, about 1:10`, somebody's estimate of its part, or `, skipped`. By itself
 * `- 15 Pull-Ups, skipped` needs no time, and is written back with one of 0:00.
 *
 * A round that a shared time cuts across is written twice, once outside
 * `together` and once in it. Those are one round, so a header met straight after
 * the same header across that edge is read as the round already open.
 */
function readTimes(lines: Line[], fail: (line: number, message: string) => void): ResultTime[] {
  const out: ResultTime[] = [];
  let edge = false;
  let last: ResultRound[] = [];

  const walk = (nodes: Line[], rounds: ResultRound[], into?: ResultTime) => {
    for (const node of nodes) {
      const header = ROUND.exec(node.text);
      if (header) {
        const open = last[rounds.length];
        const [word, round, of] = [header[1].toLowerCase(), Number(header[2]), header[3] ? Number(header[3]) : undefined];
        const same = edge && open && open.word === word && open.round === round && open.of === of;
        walk(node.children, [...rounds, same ? open : { word, round, ...(of !== undefined ? { of } : {}) }], into);
        continue;
      }
      if (!into && node.text.endsWith(':')) {
        const shared = timed(node.text.slice(0, -1));
        if (shared?.what.toLowerCase() === 'together') {
          const entry: ResultTime = { seconds: shared.seconds, work: [], ...flagged(shared.flags) };
          edge = true;
          walk(node.children, rounds, entry);
          edge = true;
          if (entry.work.length) out.push(entry);
          else fail(node.line, 'times: `together` needs what was done indented under it');
          continue;
        }
      }
      const text = node.text.replace(/^-\s*/, '');
      const not = text.endsWith(SKIPPED) ? text.slice(0, -SKIPPED.length).trim() : undefined;
      const one = into ? undefined : timed(text) ?? (not ? { what: not, seconds: 0, flags: ['skipped'] } : undefined);
      if (into ? timed(text) || text.endsWith(':') : !one) {
        fail(node.line, into
          ? `times: "${text}" is under \`together\`, which already has the time`
          : `times: expected "<movement> in <time>", got "${text}"`);
        continue;
      }
      if (into) {
        const guess = / about (\d\S*)$/.exec(text);
        const about = guess && text[guess.index - 1] === ',' ? clockSeconds(guess[1]) : undefined;
        into.work.push(not ? { text: not, rounds, skipped: true } : about === undefined ? { text, rounds } : { text: text.slice(0, guess!.index - 1).trim(), rounds, about });
      }
      else out.push({ seconds: one!.seconds, work: [{ text: one!.what, rounds }], ...flagged(one!.flags) });
      edge = false;
      last = rounds;
    }
  };
  walk(lines, []);
  return out;
}

const flagged = (flags: string[]) =>
  Object.fromEntries(FLAGS.filter((f) => flags.includes(f)).map((f) => [f, true as const]));

/** The rounds two pieces of work share, from the outside in. */
const common = (a: ResultRound[], b: ResultRound[]) => {
  let n = 0;
  while (n < a.length && a[n] === b[n]) n++;
  return a.slice(0, n);
};

/** The `times:` section as lines. The totals are comments: worked out, and never read back. */
function writeTimes(r: Result): string[] {
  const seconds = new Map(roundsOf(r).map((s) => [s.is, s.seconds]));
  const out = [`times:  // ${clockText(totalOf(r)!)} in all`];
  let open: ResultRound[] = [];
  const pad = (depth: number) => '  '.repeat(depth + 1);
  /** Write the headers that are not open yet. */
  const to = (rounds: ResultRound[], depth: number, open: ResultRound[], total: boolean) => {
    for (let i = common(open, rounds).length; i < rounds.length; i++) {
      const at = rounds[i];
      const spent = total ? seconds.get(at) : undefined;
      out.push(`${pad(depth + i)}${roundText(at)}:${spent === undefined ? '' : `  // ${clockText(spent)}`}`);
    }
  };
  const tail = (t: ResultTime) => FLAGS.filter((f) => t[f]).map((f) => `, ${f}`).join('');

  for (const t of r.times) {
    const shared = t.work.map((w) => w.rounds).reduce(common);
    to(shared, 0, open, true);
    if (t.work.length === 1) {
      out.push(`${pad(shared.length)}- ${t.work[0].text} in ${clockText(t.seconds)}${tail(t)}`);
      open = shared;
      continue;
    }
    out.push(`${pad(shared.length)}together in ${clockText(t.seconds)}${tail(t)}:`);
    let within = shared;
    for (const w of t.work) {
      to(w.rounds, 1, within, false);
      out.push(`${pad(w.rounds.length + 1)}- ${w.text}${w.skipped ? SKIPPED : w.about === undefined ? '' : `, about ${clockText(w.about)}`}`);
      within = w.rounds;
    }
    open = shared;
  }
  return out;
}

/** `round 2 of 5`, or `round 2` where nobody said how many. */
export const roundText = (r: ResultRound) => `${r.word} ${r.round}${r.of ? ` of ${r.of}` : ''}`;

/** The whole session, from its times. Undefined where the record has none. */
export function totalOf(r: Result): number | undefined {
  return r.times.length ? r.times.reduce((n, t) => n + t.seconds, 0) : undefined;
}

export interface RoundTotal {
  is: ResultRound;
  /** The rounds it is itself in, outermost first. */
  within: ResultRound[];
  /** Undefined where a shared time runs across its edge, so nobody knows. */
  seconds?: number;
  unfinished?: true;
  /** Nothing in it was done. */
  skipped?: true;
  /** Some of it was, and some was skipped. */
  partly?: true;
}

/** Whether this work, in this time, was not done. */
export const isSkipped = (t: ResultTime, w: ResultWork): boolean => !!(t.skipped || w.skipped);

/** Every round the times name, in order, with how long it took. */
export function roundsOf(r: Result): RoundTotal[] {
  const out = new Map<ResultRound, RoundTotal>();
  const unknown = new Set<ResultRound>();
  for (const t of r.times) {
    const met = new Set(t.work.flatMap((w) => w.rounds));
    const whole = new Set(t.work.map((w) => w.rounds).reduce(common));
    for (const w of t.work) {
      w.rounds.forEach((is, i) => { if (!out.has(is)) out.set(is, { is, within: w.rounds.slice(0, i), seconds: 0 }); });
    }
    for (const is of met) {
      const total = out.get(is)!;
      if (whole.has(is)) total.seconds! += t.seconds; else unknown.add(is);
      if (t.unfinished) total.unfinished = true;
    }
  }
  for (const is of unknown) delete out.get(is)!.seconds;
  const done = new Set(r.times.flatMap((t) => t.work.filter((w) => !isSkipped(t, w) && w.text !== 'rest').flatMap((w) => w.rounds)));
  const said = new Set(r.times.flatMap((t) => t.work.filter((w) => isSkipped(t, w)).flatMap((w) => w.rounds)));
  for (const [is, total] of out) if (said.has(is)) total[done.has(is) ? 'partly' : 'skipped'] = true;
  return [...out.values()];
}

/** What a `loads:` entry says, one value for each time the movement came round. */
export const loadsOf = (l: ResultLoad): string[] => l.value.split(',').map((v) => v.trim()).filter(Boolean);

/** The value for the nth time round. The last one written holds for the rest. */
export const loadAt = (l: ResultLoad, n: number): string | undefined => {
  const all = loadsOf(l);
  return all[Math.min(n, all.length - 1)];
};

/**
 * The raw lines indented under a header, dedented, with nothing normalized.
 *
 * By line number and column rather than through the tree, because everything the
 * tree does to a line — dropping blanks, lifting comments onto their owner,
 * folding an unbalanced brace — is a change, and a snapshot that has been
 * changed is not a snapshot.
 */
function slice(raw: string[], headerLine: number, headerIndent: number): string | undefined {
  const body: string[] = [];
  for (let i = headerLine; i < raw.length; i++) {
    const text = raw[i];
    if (!text.trim()) { body.push(''); continue; }
    if (text.length - text.trimStart().length <= headerIndent) break;
    body.push(text);
  }
  while (body.length && !body[body.length - 1].trim()) body.pop();
  if (!body.length) return undefined;
  const indent = Math.min(...body.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length));
  return body.map((l) => l.slice(indent)).join('\n');
}

/** Canonical text, in the order a person writes it: what, when, who, how it went. */
export function formatResult(r: Result): string {
  const out: string[] = [`result:${r.workout ? ` ${r.workout}` : ''}`];
  const line = (key: string, value?: string) => { if (value) out.push(`${key}: ${value}`); };
  line('date', r.date);
  line('athlete', r.athlete);
  line('division', r.division);
  line('slot', r.slot);
  line('score', r.score);
  if (r.paused) line('paused', clockText(r.paused));
  if (r.splits.length) out.push(`splits: ${r.splits.join(', ')}`);
  for (const n of r.notes) out.push(`notes: ${n}`);
  if (r.choices.length) {
    out.push('', 'choices:');
    for (const c of r.choices) out.push(`  - ${c.of}: ${c.picks.join(', ')}`);
  }
  if (r.loads.length) {
    out.push('', 'loads:');
    for (const l of r.loads) out.push(`  - ${l.movement} @ ${l.value}`);
  }
  if (r.rests.length) {
    const all = r.rests.find((x) => x.of === undefined);
    out.push('', `rests:${all ? ` ${all.value}` : ''}`);
    for (const x of r.rests) if (x.of !== undefined) out.push(`  - ${x.of}: ${x.value}`);
  }
  if (r.times.length) out.push('', ...writeTimes(r));
  if (r.wdl) out.push('', `wdl: ${r.wdl}`);
  if (r.snapshot !== undefined) {
    out.push('', 'snapshot:');
    for (const l of r.snapshot.split('\n')) out.push(l.trim() ? `  ${l}` : '');
  }
  return out.join('\n') + '\n';
}

/**
 * The record as it may be shown to people it isn't about: what was done, how long it
 * took, the picks, the weights, the rests and the day. The notes, the time of day, who it says did it and
 * what it is part of are left out. What is let through is named, so a field added
 * later is held back until somebody decides otherwise.
 */
export function forOthers(r: Result): Result {
  const { workout, division, score, splits, choices, loads, rests, times, paused, wdl, snapshot } = r;
  return { workout, date: r.date?.slice(0, 10), division, score, splits, choices, loads, rests, times, paused, wdl, snapshot, notes: [], errors: [] };
}

// --- the instantiation ------------------------------------------------------

export interface Instantiated {
  /** The workout as this execution ran it: the division read, the loads used. */
  workout: Workout;
  diagnostics: Diagnostic[];
}

/**
 * The class, with one person's execution written onto it.
 *
 * Three layers, in order, and the order is the argument. A **division** is part of
 * the class — the author wrote both weights into the file, so `resolve()` is
 * reading the file rather than adding to it (spec §10.1). So is a **choice**: every
 * alternative is in the file, and the record says which one it was. A **load** from the
 * result is not in the file at all; it is what this person lifted, so it is
 * applied second and wins over whatever the division prescribed. That is the
 * whole shape of scaling: the workout says 145lb, you did 125lb, and the record
 * of what you did is the one that is true of you.
 *
 * Loads are matched to steps by movement, through the registry, which is the
 * same machinery a `variants:` entry uses and for the same reason — `Thruster`
 * has to find a step written `21 Thrusters`.
 */
export function instantiate(w: Workout, r: Result, opts: ResolveOptions = {}): Instantiated {
  const diagnostics: Diagnostic[] = [];
  let workout = w;

  if (r.division) {
    const res = resolve(workout, r.division, opts);
    diagnostics.push(...res.diagnostics);
    if (!res.diagnostics.some((d) => d.severity === 'error')) workout = res.workout;
  }

  // By the names as written, so before anything is picked.
  if (r.rests.length) {
    const taken = new Set(restFor(restPlaces(workout), r.rests));
    for (const entry of r.rests) {
      if (!taken.has(entry) && entry.of !== undefined) {
        diagnostics.push({ severity: 'warning', code: 'result-rest-unmatched', line: entry.line,
          message: `this workout leaves no rest open between sets of \`${entry.of}\`: what was given is recorded and unused` });
      }
    }
    workout = giveRests(workout, r.rests);
  }

  const look = movementLookup(opts.registry);
  if (r.choices.length) {
    const key = (name: string) => look(name)?.id ?? depluralize(fold(name));
    for (const { entry, pick } of unmatched(workout, r.choices, key)) {
      diagnostics.push({
        severity: 'warning', code: 'result-choice-unmatched', line: entry.line,
        message: pick === undefined ? `this workout offers no choice of \`${entry.of}\`: what was picked is recorded and unused`
          : `\`${pick}\` is not one of \`${entry.of}\`: that time is read as not said`,
      });
    }
    workout = asPicked(workout, picksOf(workout, r.choices, key));
  }

  if (!r.loads.length) return { workout, diagnostics };

  const used = new Set<ResultLoad>();
  const seen = new Map<ResultLoad, number>();
  const unread = new Set<string>();
  // How many lines of the workout each entry speaks for. Several weights over as
  // many lines are one each, in order; over fewer lines, a line that comes round
  // more than once has room for one weight, and it is the heaviest, which is what
  // `measure: load` asks of a session.
  const lines = new Map<ResultLoad, number>();
  const rounds = new Set<Step>();
  for (const n of workout.body) {
    mapStep(n, (step) => {
      for (const one of step.byRound ?? [step]) {
        if (step.byRound) rounds.add(one);
        for (const entry of r.loads) {
          if (sameMovement(entry.movement, one.movement, look)) lines.set(entry, (lines.get(entry) ?? 0) + 1);
        }
      }
      return step;
    });
  }
  const loaded = (step: Step, holds = false): Step => {
    // Written out round by round, each weight goes with the round it was lifted in. The last
    // one stands for the rounds after it too, where nobody says how many there are.
    if (step.byRound) return { ...step, byRound: step.byRound.map((s, i, all) => loaded(s, i === all.length - 1)) };
    let out = step;
    for (const entry of r.loads) {
      if (!sameMovement(entry.movement, step.movement, look)) continue;
      const read = loadsOf(entry).map((value) => ({ value, targets: readLoad(value) }));
      for (const { value } of read.filter((v) => !v.targets)) unread.add(`${entry.line}:${value}`);
      const nth = used.has(entry) ? seen.get(entry)! + 1 : 0;
      used.add(entry);
      seen.set(entry, nth);
      const left = holds ? read.slice(Math.min(nth, read.length - 1)) : [];
      const targets = read.length > 1 && read.length === lines.get(entry) ? read[nth].targets
        : left.length > 1 ? heaviestOf(left.flatMap((v) => (v.targets ? [v.targets] : []))) : rounds.has(step) ? read[Math.min(nth, read.length - 1)].targets : heaviestOf(read.flatMap((v) => (v.targets ? [v.targets] : [])));
      if (targets) out = withTargets(out, targets);
    }
    return out;
  };
  const body = workout.body.map((n) => mapStep(n, (s) => loaded(s)));
  for (const entry of r.loads) {
    for (const value of loadsOf(entry)) {
      if (!unread.has(`${entry.line}:${value}`) || isBand(value)) continue;
      diagnostics.push({
        severity: 'note', code: 'result-load-unread', line: entry.line,
        message: `\`${entry.movement} @ ${value}\` is not a load or a height — `
          + 'the step is unchanged',
      });
    }
  }

  for (const entry of r.loads) {
    if (used.has(entry)) continue;
    diagnostics.push({
      severity: 'warning', code: 'result-load-unmatched', line: entry.line,
      message: `no step in this workout is a \`${entry.movement}\` — the load is recorded and unused`,
    });
  }

  return { workout: { ...workout, body }, diagnostics };
}

/**
 * What a recorded load says. A load, or a load and a height — `6kg to 9ft` is
 * one wall-ball prescription, and it is the same split the grammar makes on a
 * step line and `variants:` makes on a table value.
 *
 * A movement is deliberately *not* read here, unlike a `variants:` value. A
 * division may swap the movement because the author wrote the swap into the
 * class; what a person substituted on the day is a modification, and whether
 * those want structure or free text is still open (roadmap §3.2, open question).
 * Reading one here would settle it by accident.
 */
export function readLoad(value: string): Target[] | null {
  const parts = value.split(/\s+to\s+/i).map((t) => parseTarget(t.trim()));
  return parts.length && parts.every((t) => t.kind === 'load' || t.kind === 'height') ? parts : null;
}

/** `green band`: a size in the only words a band has. Recorded, and no weight. */
const isBand = (value: string) => /\bbands?$/i.test(value);

/** The heaviest of several, or the first where none of them weighs anything. */
function heaviestOf(all: Target[][]): Target[] | undefined {
  const kg = (targets: Target[]) => Math.max(-1, ...targets.map((t) =>
    (t.kind === 'load' ? loadKilograms(t.load) ?? -1 : -1)));
  return all.reduce<Target[] | undefined>((best, t) => (!best || kg(t) > kg(best) ? t : best), undefined);
}

function mapStep(n: Node, f: (s: Step) => Step): Node {
  if (n.node === 'step') return f(n);
  if (n.node === 'block') return { ...n, children: n.children.map((c) => mapStep(c, f)) };
  return n;
}

// --- checking ---------------------------------------------------------------

export interface ResultCheck {
  diagnostics: Diagnostic[];
  /** The workout the snapshot holds, parsed, when there is one that reads. */
  workout?: Workout;
  /** That workout with this execution on it — what analysis should read. */
  instance?: Workout;
}

/**
 * What a result says against what it is a result of.
 *
 * Everything here needs the snapshot, which is the point of carrying one: a
 * record that cannot be checked against anything is a note to self, and this
 * says so rather than reporting nothing and looking clean.
 */
export function checkResult(r: Result, opts: ResolveOptions = {}): ResultCheck {
  const diagnostics: Diagnostic[] = [];

  if (!r.date) {
    diagnostics.push({ severity: 'note', code: 'result-no-date',
      message: 'no date — this result cannot be placed in a series, so `progress` cannot see it' });
  }
  // An older version matters only to the workout in the record, a newer one to its fields too.
  const version = checkVersion(r.wdl ?? '0.2', 'recorded with', undefined, r.snapshot);
  if (version && (r.snapshot !== undefined || version.code === 'newer-version')) diagnostics.push(version);

  if (r.snapshot === undefined) {
    diagnostics.push({ severity: 'note', code: 'result-no-snapshot',
      message: 'no snapshot — nothing here can be checked against the workout, and the record '
        + 'stops meaning anything if the file changes' });
    return { diagnostics };
  }

  const parsed = parse(r.snapshot);
  for (const e of parsed.errors) {
    diagnostics.push({ severity: 'error', code: 'result-snapshot-unreadable', line: e.line,
      message: `snapshot: ${e.message}` });
  }
  const workout = parsed.workout;

  const declared = workout.directives.id;
  if (declared && r.workout && declared !== r.workout) {
    diagnostics.push({ severity: 'warning', code: 'result-id-mismatch',
      message: `this result names \`${r.workout}\` and its snapshot declares \`@id ${declared}\` `
        + '— one of the two is pointing at the wrong workout' });
  }

  const { workout: instance, diagnostics: applied } = instantiate(workout, r, opts);
  diagnostics.push(...applied);
  diagnostics.push(...checkScore(r, workout));
  diagnostics.push(...checkTimes(r, workout));

  return { diagnostics, workout, instance };
}

/**
 * The declared score, which is what constrains the shape of a valid result
 * (roadmap §3.2).
 *
 * A workout-level `score:` is the statement about the whole. Failing that, a
 * single top-level block's score is the workout's score by default — `for time:`
 * on its own is a whole workout and its score is implied by the header. A
 * workout of several blocks each with its own score is not asked, because
 * composing sibling scores is `score: sum of blocks` and nobody has written one.
 *
 * Exported because the board asks the same question from the other side — it has
 * just run the workout and needs to know what it is allowed to claim it
 * measured — and a second reading of "what does this workout score by" would
 * drift from this one.
 */
export function declaredScore(w: Workout): string | undefined {
  if (w.score) return w.score.primary || undefined;
  const blocks = w.body.filter((n) => n.node === 'block');
  if (blocks.length !== 1) return undefined;
  const only = blocks[0];
  return only.node === 'block' ? only.score?.primary || undefined : undefined;
}

/** Ways a score can be written down, by what the workout said to rank by. */
export const READS: Record<string, (text: string) => boolean> = {
  time: (t) => parseDuration(t) !== null,
  reps: (t) => /^\d+$/.test(t.trim()),
  rounds: (t) => /^\d+$/.test(t.trim()),
  'rounds + reps': (t) => /^\d+(\s*\+\s*\d+)?$/.test(t.trim().replace(/\s*(rounds?|reps?)\s*/gi, '')),
  calories: (t) => /^\d+\s*(cal|calories)?$/i.test(t.trim()),
  distance: (t) => parseTarget(t).kind === 'height' || /^\d+(\.\d+)?\s*(m|km|mi|ft|yd)$/i.test(t.trim()),
  load: (t) => parseTarget(t).kind === 'load',
  'max load': (t) => parseTarget(t).kind === 'load',
  complete: (t) => /^(yes|no|done|complete|dnf|scaled)$/i.test(t.trim()),
  // A weight moved: a number, optionally with thousands commas and a mass unit.
  tonnage: (t) => /^\d[\d,]*(\.\d+)?\s*(lb|lbs|kg|pood)?$/i.test(t.trim()),
};

/**
 * A score of the wrong shape, reported rather than rejected.
 *
 * `warning` and not `error`: the workout still executes, the number was still
 * true of the day, and the reading most likely to be wrong is *this table's*.
 * A primary the table has no entry for says nothing at all — a score this
 * project has not modelled yet is not a fault in somebody's log.
 */
function checkScore(r: Result, w: Workout): Diagnostic[] {
  const primary = declaredScore(w);
  if (!primary) {
    if (r.score) return [];
    return [{ severity: 'note', code: 'result-no-score',
      message: 'no score, and the workout declares none either — the record says it was done '
        + 'and nothing more' }];
  }
  if (!r.score) {
    return [{ severity: 'note', code: 'result-no-score',
      message: `the workout is scored by \`${primary}\` and this result records none` }];
  }
  // A capped for-time scores time, or reps if the cap was reached (spec §9.5),
  // so both readings are correct and either spelling is the truth about the day.
  const kinds = [primary, w.score?.onCap].filter(Boolean) as string[];
  const known = kinds.map((k) => READS[k.replace(/\s+per round$/, '')]).filter(Boolean);
  if (!known.length || known.some((reads) => reads(r.score!))) return [];
  return [{ severity: 'warning', code: 'result-score-shape',
    message: `the workout is scored by \`${primary}\` and \`${r.score}\` does not read as one` }];
}

/**
 * The places a record could say a time twice, checked against each other.
 *
 * The board writes `times:` and leaves the sums out, so nothing it writes can
 * disagree with itself. A person correcting one number can.
 */
function checkTimes(r: Result, w: Workout): Diagnostic[] {
  const total = totalOf(r);
  if (total === undefined) return [];
  const out: Diagnostic[] = [];
  const score = /^time$/.test(declaredScore(w) ?? '') && r.score ? clockSeconds(r.score) : undefined;
  if (score !== undefined && score !== total) {
    out.push({ severity: 'note', code: 'result-score-times',
      message: `the score is ${r.score} and the times add up to ${clockText(total)}` });
  }
  for (const t of r.times) {
    const about = t.work.flatMap((x) => x.about ?? []);
    const sum = about.reduce((a, b) => a + b, 0);
    if (!about.length || sum === t.seconds || (sum < t.seconds && about.length < t.work.filter((x) => !x.skipped).length)) continue;
    out.push({ severity: 'note', code: 'result-estimate-times',
      message: `the estimates under \`together in ${clockText(t.seconds)}\` add up to ${clockText(sum)}` });
  }
  const skipped = r.times.flatMap((t) => t.work.filter((x) => isSkipped(t, x) && x.text !== 'rest')).length;
  if (skipped) {
    out.push({ severity: 'note', code: 'result-skipped',
      message: `${skipped} of the movements in \`times:\` ${skipped === 1 ? 'was' : 'were'} skipped, and the volume still counts the workout as it is written` });
  }
  if (r.splits.length) {
    out.push({ severity: 'note', code: 'result-splits-times',
      message: '`splits:` and `times:` both say how long the rounds took — `times:` is the one that is read' });
  }
  return out;
}

// --- as data ----------------------------------------------------------------

/**
 * The record as plain data, for a spreadsheet or another program.
 *
 * Made from the record every time and never read back, so there is one account of
 * a session and this is a print of it. What is worked out here (each round's time,
 * the total, which weight went with which round) is worked out from that account.
 *
 * `seconds` is null where a movement or a round was not timed by itself. The time
 * that is known is then in `together`, with everything that shares it, so a
 * program adding up `seconds` never adds a number nobody measured. Somebody's estimate
 * of a part of it has a field to itself, `estimatedSeconds`, and is in no sum.
 */
export function resultData(r: Result, opts: ResolveOptions = {}) {
  const look = movementLookup(opts.registry);
  const named = memo((name: string) => look(name)?.title ?? name);
  const readWork = memo((text: string) => {
    const step = parse(`- ${text}`).workout.body[0];
    return step?.node === 'step' || step?.node === 'rest' ? step : undefined;
  });
  const rounds = roundsOf(r);
  // `index` is the round's place in `rounds`, which tells apart two that read alike.
  const index = new Map(rounds.map((x, i) => [x.is, i]));
  const place = (list: ResultRound[]) =>
    list.map((x) => ({ name: x.word, round: x.round, of: x.of ?? null, index: index.get(x)! }));
  const measure = (value: string) => ({ text: value, ...sizesIn(value) });
  const times = new Map<ResultLoad, number>();
  let startsAt = 0;
  let group = 0;

  const movements = r.times.flatMap((t) => {
    const shared = t.work.length > 1 ? { group: ++group, startsAt, seconds: t.seconds } : null;
    const from = startsAt;
    startsAt += t.seconds;
    return t.work.map((w) => {
      const said = w.text === 'rest' ? undefined : readWork(w.text);
      // `3:00 rest`, from before 0.10, when a rest with a dash was a movement (DEC-092).
      const rest = w.text === 'rest' || said?.node === 'rest';
      const step = said?.node === 'step' ? said : undefined;
      const names = step ? (step.options?.map((o) => o.movement) ?? [step.movement]).map(named) : [];
      const load = names.length === 1
        ? r.loads.find((l) => sameMovement(l.movement, names[0], look)) : undefined;
      const nth = load ? times.get(load) ?? 0 : 0;
      if (load) times.set(load, nth + 1);
      const skipped = isSkipped(t, w);
      const used = load && !skipped ? loadAt(load, nth) : undefined;
      return {
        kind: rest ? 'rest' : 'movement',
        text: w.text,
        movement: rest ? null : names.join(' or ') || w.text,
        quantity: step?.quantity ?? (said?.node === 'rest' ? said.duration : undefined) ?? null,
        rounds: place(w.rounds),
        startsAt: shared ? null : from,
        seconds: shared || skipped ? null : t.seconds,
        estimatedSeconds: shared && !skipped ? w.about ?? null : null,
        together: shared,
        finished: !t.unfinished,
        skipped,
        used: used ? measure(used) : null,
      };
    });
  });

  return {
    format: 'wdl-result/1',
    workout: r.workout ?? null,
    title: r.snapshot === undefined ? null : parse(r.snapshot).workout.title ?? null,
    date: r.date?.replace(' ', 'T') ?? null,
    athlete: r.athlete ?? null,
    division: r.division ?? null,
    slot: r.slot ?? null,
    score: r.score ?? null,
    totalSeconds: totalOf(r) ?? null,
    pausedSeconds: r.paused ?? 0,
    rounds: rounds.map((x) => ({
      name: x.is.word, round: x.is.round, of: x.is.of ?? null, within: place(x.within),
      seconds: x.skipped ? null : x.seconds ?? null, finished: !x.unfinished, skipped: !!x.skipped,
    })),
    movements,
    choices: r.choices.map((c) => ({ of: namesIn(c.of).map(named), picked: c.picks.map((p) => (p === '?' ? null : named(p))) })),
    used: r.loads.map((l) => ({ movement: named(l.movement), each: loadsOf(l).map(measure) })),
    rests: r.rests.map((x) => ({ movement: x.of ?? null, text: x.value })),
    splits: r.splits,
    notes: r.notes,
    wdl: r.wdl ?? null,
    snapshot: r.snapshot ?? null,
  };
}

/** A recorded weight or size, in numbers where it has them. */
function sizesIn(value: string) {
  const out: { weight?: number; unit?: string; count?: number; kilograms?: number; height?: number; heightUnit?: string } = {};
  for (const t of readLoad(value) ?? []) {
    if (t.kind === 'height') { out.height = t.value; out.heightUnit = t.unit; }
    if (t.kind !== 'load' || t.load.kind !== 'absolute') continue;
    out.weight = t.load.value;
    if (t.load.unit) out.unit = t.load.unit;
    out.count = t.load.implements ?? 1;
    const kg = loadKilograms(t.load);
    if (kg !== undefined) out.kilograms = kg;
  }
  return out;
}

function memo<T>(f: (key: string) => T): (key: string) => T {
  const held = new Map<string, T>();
  return (key) => {
    if (!held.has(key)) held.set(key, f(key));
    return held.get(key)!;
  };
}

// --- a series of executions -------------------------------------------------

/**
 * Results in the order they happened, ready for `checkSeries`.
 *
 * **Ordered by date as text.** An ISO date sorts correctly as a string, so
 * nothing here constructs a `Date`, which is the whole of how this avoids the
 * timezone bug that cost a day in `generate` — a stamp read in one zone and
 * written in another. Undated results keep the order they were given, at the
 * front, and `checkResult` has already said they cannot be placed.
 *
 * **The slot is what makes `progress` mean anything.** Two results of the same
 * workout are the same session twice, so the workout id is the default; a result
 * may name its own where a slot spans several files, exactly as a program entry
 * does.
 */
export function resultSeries(results: Result[], opts: ResolveOptions = {}): SeriesEntry[] {
  const dated = results.map((r, i) => ({ r, i }));
  dated.sort((a, b) => (a.r.date ?? '').localeCompare(b.r.date ?? '') || a.i - b.i);
  return dated.flatMap(({ r }) => {
    if (r.snapshot === undefined) return [];
    const { workout } = instantiate(parse(r.snapshot).workout, r, opts);
    return [{
      name: [r.date, workout.title || r.workout || 'a result'].filter(Boolean).join(' · '),
      timeline: compile(workout),
      slot: r.slot ?? r.workout ?? workout.title,
    }];
  });
}
