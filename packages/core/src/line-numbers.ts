/**
 * The numbers in one line of a workout, for an editor that puts − and + on them.
 *
 * They are read off the text and not off a list of properties, so a new kind of
 * amount in the grammar gets its buttons the day it is written. What a number
 * *means* is only used to choose how big a step is: 5 for pounds, 100 for a
 * 400 m run, 1 for anything not named here.
 */

import { wdl } from './grammar/parser.ts';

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
  const step = /:$|:\s*\{|^(?:-\s+)?loads\s*:/i.test(text) ? undefined : wdl().tryStep(text.replace(/^-\s+/, ''));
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
