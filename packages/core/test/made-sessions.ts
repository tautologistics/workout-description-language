/**
 * Made-up sessions, timed to the second in every movement, for asking how far off an
 * estimate is (`estimate.test.ts`, and `node packages/core/test/made-sessions.ts` for the
 * whole table).
 *
 * They are made by other rules than the estimate goes by, or it would be asked about itself:
 * every movement costs some seconds to get to, big sets slow down, one movement tires
 * more than another, and a session slows evenly, early, with a sprint at the end, or not at
 * all. On top of that every time is off by 4 to 12 percent, and one in 25 has a long break in it.
 * Nobody's real sessions are in here, so the figures say how the method behaves and not how
 * people do.
 */
import '../node.ts';
import { pathToFileURL } from 'node:url';
import { resultData, type Result, type ResultRound, type ResultTime } from '../src/result.ts';
import { splitsOf } from '../src/estimate.ts';

/** Seconds a unit, and how much it tires. */
const MOVES: Record<string, [number, number]> = {
  Thruster: [2.2, 0.5], 'Pull-Up': [1.6, 0.6], Deadlift: [2.4, 0.25], 'Hang Power Clean': [2.8, 0.3], 'Push Jerk': [2.6, 0.35],
  Run: [0.27, 0.15], 'Overhead Squat': [2.5, 0.4], 'Kettlebell Swing': [2, 0.3], Burpee: [3.4, 0.45], 'Wall Ball': [2.4, 0.4],
  Row: [0.24, 0.15], 'Push-Up': [1.1, 0.7], 'Air Squat': [1.3, 0.2], 'Box Jump': [2.9, 0.3], 'Double Under': [0.6, 0.3],
};
type Line = [name: string, amount: number];
const times = (n: number, round: (i: number) => Line[]) => Array.from({ length: n }, (_, i) => round(i));
export const WORKOUTS: Record<string, Line[][]> = {
  '5 rounds, 12-9-6': times(5, () => [['Deadlift', 12], ['Hang Power Clean', 9], ['Push Jerk', 6]]),
  '21-15-9': times(3, (i) => [['Thruster', 21 - 6 * i], ['Pull-Up', 21 - 6 * i]]),
  '5 rounds with a run': times(5, () => [['Run', 400], ['Overhead Squat', 15]]),
  '3 rounds': times(3, () => [['Run', 400], ['Kettlebell Swing', 21], ['Pull-Up', 12]]),
  '14 short rounds': times(14, () => [['Pull-Up', 5], ['Push-Up', 10], ['Air Squat', 15]]),
  '+1 each round': times(10, (i) => [['Burpee', i + 1], ['Box Jump', i + 1]]),
  '10 down to 1': times(10, (i) => [['Deadlift', 10 - i], ['Burpee', 10 - i]]),
  '4 rounds of five': times(4, () => [['Row', 500], ['Wall Ball', 20], ['Burpee', 10], ['Kettlebell Swing', 15], ['Box Jump', 10]]),
  'a run before each of six': ['Kettlebell Swing', 'Burpee', 'Wall Ball', 'Row', 'Box Jump', 'Overhead Squat'].map((m): Line[] => [['Run', 800], [m, m === 'Row' ? 1000 : 40]]),
  'a run or a row, by round': times(6, (i) => [[i % 2 ? 'Row' : 'Run', 400], ['Burpee', 12]]),
};

export function chance(seed: number) {
  let s = seed;
  const next = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
  const bell = () => Math.sqrt(-2 * Math.log(next() || 1e-9)) * Math.cos(2 * Math.PI * next());
  return { next, bell };
}

export interface Made { text: string; name: string; round: ResultRound; seconds: number }

/** `tiring` is how much slower the end is, 1 for a movement that tires fully being three times the time. */
export function session(workout: string, { next, bell }: ReturnType<typeof chance>, tiring = 0.6): Made[] {
  const [shape, tired, off] = [Math.floor(next() * 4), tiring * next(), 0.04 + 0.08 * next()];
  const person = new Map(Object.keys(MOVES).map((m) => [m, { pace: Math.exp(0.25 * bell()), change: 1.5 + 5 * next() }]));
  const rounds = WORKOUTS[workout];
  const total = rounds.flat().length;
  let n = 0;
  return rounds.flatMap((lines, i) => {
    const round = { word: 'round', round: i + 1, of: rounds.length };
    return lines.map(([name, amount]) => {
      const p = (n++ + 0.5) / total;
      const late = [p, 1 - Math.exp(-3 * p), p < 0.8 ? 0.9 * p : 0.72 - 1.5 * (p - 0.8), 0][shape];
      const [pace, tires] = MOVES[name];
      const big = amount > 12 && pace > 1 ? 1 + 0.006 * (amount - 12) : 1;
      let seconds = person.get(name)!.change + amount * pace * person.get(name)!.pace * (1 + 2 * tired * tires * late) * big;
      seconds *= Math.exp(off * bell());
      if (next() < 0.04) seconds += 10 + 25 * next();
      return { text: `${amount}${pace < 1 && amount >= 100 ? 'm' : ''} ${name}`, name, round, seconds: Math.max(1, Math.round(seconds)) };
    });
  });
}

/** The record somebody has who missed the presses at the end of each of these, `[from, how many]`. */
export function recordOf(made: Made[], shared: [number, number][]): Result {
  const out: ResultTime[] = [];
  for (let i = 0; i < made.length; i++) {
    const count = shared.find(([from]) => from === i)?.[1] ?? 1;
    const these = made.slice(i, i + count);
    out.push({ seconds: these.reduce((a, m) => a + m.seconds, 0), work: these.map((m) => ({ text: m.text, rounds: [m.round] })) });
    i += count - 1;
  }
  return { splits: [], choices: [], loads: [], rests: [], times: out, notes: [], errors: [] };
}

export interface Asked { shared: [number, number][]; made: Made[] }
/** How far off the parts are, as a share of what the movements took, beside halves (or thirds) of the same time. */
export function errors(asked: Asked[]) {
  let [off, even, took, parts, none, said, saidOf] = [0, 0, 0, 0, 0, 0, 0];
  const each: number[] = [];
  for (const { made, shared } of asked) {
    const splits = splitsOf(resultData(recordOf(made, shared)));
    [...shared].sort((a, b) => a[0] - b[0]).forEach(([from, count], g) => {
      const true_ = made.slice(from, from + count).map((m) => m.seconds);
      const { parts: is, tried } = splits[g];
      if (!is) { none++; return; }
      const wrong = is.map((p, k) => Math.abs(p - true_[k]));
      const all = true_.reduce((a, b) => a + b, 0);
      off += wrong.reduce((a, b) => a + b, 0);
      even += true_.reduce((a, t) => a + Math.abs(t - all / count), 0);
      took += all;
      parts += count;
      each.push(...wrong.map((w, k) => w / true_[k]));
      if (tried) { said += tried.off * count; saidOf += wrong.reduce((a, b) => a + b, 0); }
    });
  }
  each.sort((a, b) => a - b);
  return { off: off / took, even: even / took, seconds: off / parts, nine: each[Math.floor(each.length * 0.9)], none: none / (none + parts), said: said / saidOf };
}

/** Sessions with so many presses missed at places that do not touch, each over `count` movements. */
export function missed(workout: string, seed: number, { sessions = 60, presses = 1, count = 2, tiring = 0.6 } = {}): Asked[] {
  const luck = chance(seed);
  return Array.from({ length: sessions }, () => {
    const made = session(workout, luck, tiring);
    const shared: [number, number][] = [];
    for (let i = 0; i < presses * 4 && shared.length < presses; i++) {
      const from = Math.floor(luck.next() * (made.length - count + 1));
      if (shared.every(([f]) => Math.abs(f - from) >= count)) shared.push([from, count]);
    }
    return { made, shared };
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const ways: [string, Parameters<typeof missed>[2]][] = [
    ['one press missed', {}], ['two in a row', { count: 3 }], ['three apart', { presses: 3 }], ['one, slowing a lot', { tiring: 2 }],
  ];
  const pct = (n: number) => `${(100 * n).toFixed(1)}%`.padStart(7);
  for (const [name, how] of ways) {
    console.log(`\n${name.padEnd(28)}    off   even  9 in 10  seconds  none  said/was`);
    for (const w of Object.keys(WORKOUTS)) {
      const e = errors(missed(w, 7, { sessions: 100, ...how }));
      console.log(w.padEnd(26), pct(e.off), pct(e.even), pct(e.nine), e.seconds.toFixed(1).padStart(8), pct(e.none), e.said.toFixed(2).padStart(7));
    }
  }
}
