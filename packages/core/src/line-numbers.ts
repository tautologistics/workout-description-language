/**
 * The numbers in one line of a workout, for an editor that puts − and + on them.
 *
 * They are read off the text and not off a list of properties, so a new kind of
 * amount in the grammar gets its buttons the day it is written. What a number
 * *means* is only used to choose how big a step is: 5 for pounds, 100 for a
 * 400 m run, 1 for anything not named here.
 */

import { wdl } from './grammar/parser.ts';
import { alternatives } from './options.ts';
import { splitComment } from './lines.ts';
import type { Load, Target } from './ast.ts';

export interface LineNumber {
  /** Where it is in the line. */
  at: number;
  length: number;
  /** In seconds for a time written `1:30`. */
  value: number;
  /** The unit it counts, `''` for reps. `95` in `95/65lb` is pounds too. */
  unit: string;
  /** The number with its unit, to show: `400m`, `1:30`, `35lb`. */
  text: string;
  /** Whose weight it is, in `(women 35lb / men 53lb)`. */
  who?: 'women' | 'men';
}

const NUMBER = /\d+:\d{2}(?!\d)|\d+(?:\.\d+)?/g;
/** Notes and comments are words, whatever is in them. */
const WORDS = /"[^"]*"?|\/\/.*$/g;

export function numbersIn(line: string): LineNumber[] {
  const text = line.trim();
  if (/^(?:[#@]|\/\/)/.test(text)) return [];
  const start = line.length - line.trimStart().length;
  const skip = [...line.matchAll(WORDS)].map((m) => [m.index, m.index + m[0].length]);
  // `90 Degree Push-Up` is a name with a number in it.
  const said = splitComment(text).text;
  const shared = /^(?:-\s+)?loads\s*:/i.test(said);
  const header = !shared && /:$|:\s*\{/.test(said);
  const rests = /\brests?\b/i.test(said) && (wdl().tryRest(said).ok || wdl().tryRests(said).ok);
  const step = header || shared || rests ? undefined : wdl().tryStep(said.replace(/^-\s+/, ''));
  if (step?.ok) {
    let from = start;
    for (const name of [step.value.movement, ...(step.value.options ?? []).map((o) => o.movement)]) {
      const at = name ? line.indexOf(name, from) : -1;
      if (at >= 0) { skip.push([at, at + name.length]); from = at + name.length; }
    }
  }
  const out: LineNumber[] = [];
  for (const m of line.matchAll(NUMBER)) {
    const [at, length] = [m.index, m[0].length];
    if (skip.some(([a, b]) => at >= a && at < b)) continue;
    const before = line.slice(0, at);
    // Part of a word, but for the `x` of `8x100m` and the `E2MOM` clock.
    if (/[a-z]$/i.test(before) && !/(?:^|[\s\d])x$/i.test(before) && !/\be$/i.test(before)) continue;
    const time = m[0].includes(':');
    const [mins, secs] = m[0].split(':');
    out.push({
      at, length,
      value: time ? Number(mins) * 60 + Number(secs) : Number(m[0]),
      unit: time ? 'time' : unitAfter(line, at + length),
      text: m[0],
    });
  }
  // From the right, so that all of `250-500-750m` are metres.
  for (let i = out.length - 2; i >= 0; i--) {
    const between = line.slice(out[i].at + out[i].length, out[i + 1].at);
    if (!out[i].unit && /^(?:[/-]|\.\.)$/.test(between) && out[i + 1].unit !== 'x') out[i].unit = out[i + 1].unit;
  }
  // `Tabata (20/10):` is a time at work and one at rest, so only where a split was read.
  if (!header && weightsOf(said)?.some((w) => w.said.rx)) out.forEach((n, i) => pair(line, n, out[i + 1]));
  for (const n of out) if (n.unit === 'x') n.text += ' ×'; else if (n.unit !== 'time') n.text += n.unit;
  return out;
}

/** Units that may stand apart from their number (`20 cal Row`). */
const APART = /^ (lbs?|kg|cals?|calories|km|mi|m|ft|mins?|secs?|s)(?![a-z])/i;
function unitAfter(line: string, at: number): string {
  const rest = line.slice(at);
  const unit = rest.match(/^x(?=\s?[\d(])/i)?.[0] ?? rest.match(/^(?:%|#|[a-z]+)/i)?.[0] ?? rest.match(APART)?.[1] ?? '';
  return /^mom$/i.test(unit) ? 'min' : unit === 'X' ? 'x' : unit;
}

/** How far one press goes from `value`, at the size of the numbers people write. */
function stepOf(value: number, unit: string): number {
  switch (unit.toLowerCase()) {
    case 'time': return 15;
    case 'lb': case 'lbs': case '#': case '%': case 'ft': return 5;
    case 'kg': case 'in': return 2;
    case 's': case 'sec': case 'secs': return value > 10 ? 5 : 1;
    case 'm': return value > 200 ? 100 : 10;
    case 'km': case 'mi': return value > 5 ? 1 : 0.5;
    case 'pood': return 0.5;
    default: return 1;
  }
}

/**
 * The line with one of its numbers made bigger or smaller, onto the next round
 * figure: 33 lb goes up to 35. A number stays above nothing, so at its smallest
 * the line comes back as it was.
 */
export function nudge(line: string, n: LineNumber, dir: -1 | 1): string {
  // A step up from 200 m is a big one and a step down from it a small one.
  const step = stepOf(dir > 0 ? n.value + 1e-6 : n.value, n.unit);
  const value = Number((dir > 0
    ? (Math.floor(n.value / step + 1e-9) + 1) * step
    : (Math.ceil(n.value / step - 1e-9) - 1) * step).toFixed(2));
  if (value <= 0) return line;
  const written = n.unit === 'time' ? `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}` : String(value);
  return line.slice(0, n.at) + written + line.slice(n.at + n.length);
}

// --- a weight for women and one for men ----------------------------------------

/** A weight's unit, or none: a bare `@ 95` is pounds. */
const WEIGHT = /^(?:lbs?|kgs?|pood|#|)$/i;
/** No line anybody writes, and each number of it would be tried by reading the line again. */
const LONG = 400;
const SIDE = /^(?:(w)(?:omen)?|m(?:en)?)?$/i;

/** Says of `a` and `b` whose they are, where they are the two sides of one split. */
function pair(line: string, a: LineNumber, b: LineNumber | undefined) {
  if (!b || a.who || !WEIGHT.test(a.unit) || !WEIGHT.test(b.unit)) return;
  const open = line.lastIndexOf('(', a.at);
  const close = line.indexOf(')', b.at);
  const left = line.slice(open + 1, a.at).trim();
  const between = line.slice(a.at + a.length, b.at).split('/');
  if (open < 0 || close < 0 || between.length !== 2 || !WEIGHT.test(between[0].trim())
    || !WEIGHT.test(line.slice(b.at + b.length, close).trim())) return;
  const [first, second] = [left.match(SIDE), between[1].trim().match(SIDE)];
  if (!first || !second) return;
  // Unlabelled, the heavier is the men's, as in `readRx`.
  const women = first[0] && second[0] ? !!first[1] : a.value <= b.value;
  [a.who, b.who] = women ? ['women', 'men'] : ['men', 'women'];
}

interface Said { rx?: Record<string, Load>; targets: Target[] }
/** What a line says of weights, for each alternative of a step or each entry of `loads:`, and the rest of it. */
function weightsOf(line: string): { of: unknown; said: Said }[] | null {
  const text = line.trim().replace(/^-\s+/, '');
  const loads = wdl().tryLoads(text);
  if (loads.ok) {
    return loads.value.some((i) => i.unread !== undefined) ? null
      : loads.value.map(({ of, rx, targets }) => ({ of, said: { ...(rx ? { rx } : {}), targets } }));
  }
  const step = wdl().tryStep(text);
  return step.ok ? alternatives(step.value).map(({ rx, targets, ...of }) => ({ of, said: { ...(rx ? { rx } : {}), targets } })) : null;
}

/**
 * Whether `next` says the same as `line`, with one weight of it done by `f`: that of one
 * part, or one that several share (`KB Swing or DB Snatch @ 50lb`).
 */
function onlyOne(line: string, next: string, f: (said: Said) => Said | null): boolean {
  const [was, is] = [weightsOf(line), weightsOf(next)];
  if (!was || !is || was.length !== is.length) return false;
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const others = was.filter((w, i) => !same(w, is[i]));
  return others.length > 0 && was.every((w, i) => {
    const want = others.includes(w) ? f(w.said) : w.said;
    return !!want && same(w.of, is[i].of) && same(want, is[i].said);
  });
}

/** Where a number with its unit begins and ends, the `@` in front of it included. */
function spanOf(line: string, n: LineNumber): [number, number] {
  const before = line.slice(0, n.at).trimEnd();
  const rest = line.slice(n.at + n.length);
  const space = rest.length - rest.trimStart().length;
  const unit = n.text.slice(n.length);
  return [before.endsWith('@') ? before.length - 1 : n.at, n.at + n.length + (unit ? space + unit.length : 0)];
}

/**
 * The line with one weight made into two, the women's and the men's, which both begin as
 * that weight: `@ 95lb` becomes `(women 95lb / men 95lb)`. Null where the number is no
 * weight, or one that a split can't say (`2x30lb`, `75%`).
 */
export function splitWeight(line: string, n: LineNumber): string | null {
  if (n.who || !WEIGHT.test(n.unit) || line.length > LONG) return null;
  const { text } = splitComment(line);
  const [from, to] = spanOf(text, n);
  const size = `${line.slice(n.at, n.at + n.length)}${n.unit || 'lb'}`;
  const head = text.slice(0, from).trimEnd();
  const tail = text.slice(to);
  for (const rest of [tail, tail.replace(/^ to /, ' @ ')]) {
    const next = `${head} (women ${size} / men ${size})${rest}`;
    if (onlyOne(text, next, ({ rx, targets }) => {
      const load = targets.find((t) => t.kind === 'load');
      return rx || load?.kind !== 'load' || load.load.kind !== 'absolute' || load.load.implements ? null
        : { rx: { women: load.load, men: load.load }, targets: targets.filter((t) => t !== load) };
    })) return next + line.slice(text.length);
  }
  return null;
}

/** The line with a split made into one weight for everybody, this one of the two. */
export function joinWeight(line: string, n: LineNumber): string | null {
  if (!n.who || line.length > LONG) return null;
  const { text } = splitComment(line);
  const [from, to] = [text.lastIndexOf('(', n.at), text.indexOf(')', n.at) + 1];
  const [head, tail] = [text.slice(0, from).trimEnd(), text.slice(to)];
  const size = `${line.slice(n.at, n.at + n.length)}${n.unit || 'lb'}`;
  for (const at of wdl().tryLoads(text.trim().replace(/^-\s+/, '')).ok ? [' ', ' @ '] : [' @ ']) for (const rest of [tail, tail.replace(/^ @ /, ' to ')]) {
    const next = `${head}${at}${size}${rest}`;
    if (onlyOne(text, next, ({ rx, targets }) => {
      const load = rx?.[n.who!];
      return load?.kind === 'absolute' ? { targets: [{ kind: 'load', load: { ...load, unit: load.unit ?? 'lb' } }, ...targets] } : null;
    })) return next + line.slice(text.length);
  }
  return null;
}
