/**
 * What a text reads as, boiled down to what a change of the language would move.
 *
 * Two parts, kept apart because they are two kinds of change: `text` is what `fmt`
 * writes, and `meaning` is what the workout is. `ledger.json` pins a hash of each for
 * every form in the vocabulary and every example file, which is how a change of the
 * language is noticed when nobody mentions one.
 *
 * **A reading may not move for any other reason.** So a step is described field by
 * field here rather than by dumping the tree, where a rename would look like a change
 * of the language, and movements go by the name on the line, never by the registry's.
 *
 * The core is handed in, because the ledger is made by asking the parsers of earlier
 * versions the same question.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { parse } from '../../src/parse.ts';
import type { format } from '../../src/format.ts';
import type { compile, TimelineItem } from '../../src/timeline.ts';
import type { volume } from '../../src/volume.ts';
import type { parseGoals } from '../../src/goals.ts';
import type { parseProgram } from '../../src/program.ts';
import type { checkResult, parseResult, formatResult } from '../../src/result.ts';
import { records } from './records.ts';
import { allCases } from './vocabulary.ts';

export interface Core {
  parse: typeof parse;
  format: typeof format;
  compile: typeof compile;
  volume: typeof volume;
  parseGoals: typeof parseGoals;
  parseProgram: typeof parseProgram;
  parseResult: typeof parseResult;
  formatResult: typeof formatResult;
  checkResult: typeof checkResult;
}

/** One text of the ledger, and which of the four records it is. A workout goes without saying. */
export interface Text {
  key: string;
  src: string;
  is?: 'goals' | 'program' | 'result';
}

export interface Reading {
  text: string;
  meaning: string;
  /** Text the language kept without reading it, and lines it refused. */
  unread: string[];
  /** Every movement named, as written. */
  movements: string[];
}

const EXAMPLES = join(dirname(fileURLToPath(import.meta.url)), '../../../../examples');
const RECORDS = { '.wdlg': 'goals', '.wdlp': 'program', '.wdlr': 'result' } as const;

/** Every text the ledger holds: the vocabulary, one case a form, the corpus and the other examples. */
export function allTexts(): Text[] {
  const at = (path: string) => readFileSync(join(EXAMPLES, path), 'utf8');
  const files = (dir: string) => (readdirSync(join(EXAMPLES, dir), { recursive: true }) as string[]).sort();
  return [
    ...allCases(),
    ...records(),
    ...files('corpus').filter((f) => f.endsWith('.wdl')).map((f) => ({ key: `corpus :: ${f}`, src: at(`corpus/${f}`) })),
    ...['goals', 'programs', 'results'].flatMap((dir) => files(dir).flatMap((f) => {
      const is = RECORDS[extname(f) as keyof typeof RECORDS];
      return is ? [{ key: `corpus :: ${dir}/${f}`, src: at(`${dir}/${f}`), is }] : [];
    })),
  ];
}

/** Keys in order, and nothing that says nothing, so a field that came later is no change. */
function plain(v: any): any {
  if (Array.isArray(v)) return v.map(plain);
  if (!v || typeof v !== 'object') return v;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v).sort()) {
    const x = plain(v[k]);
    if (x === undefined || x === null || x === false) continue;
    if (typeof x === 'object' && !Object.keys(x).length) continue;
    out[k] = x;
  }
  return out;
}

const scoreOf = (s: any) => s && {
  primary: s.primary, perRound: s.perRound, aggregate: s.aggregate, onCap: s.onCap, tiebreak: s.tiebreak,
};

const loadsOf = (l: any) => l && { items: l.items.map(({ of, rx, targets, unread }: any) => ({ of, rx, targets, unread })) };

/** One node, field by field. A new field of the tree that carries meaning belongs here too. */
function said(n: any): any {
  switch (n?.node) {
    case 'rest': return {
      is: 'rest', duration: n.duration, atLeast: n.atLeast, dynamic: n.dynamic, active: n.active, afterLast: n.afterLast, until: n.until,
    };
    case 'interrupt': return {
      is: 'interrupt', every: n.every, count: n.count, duration: n.duration, untilFailure: n.untilFailure,
      body: n.body.map(said),
    };
    case 'block': return {
      is: n.type, count: n.count, scheme: n.scheme, schemeUnit: n.schemeUnit, duration: n.duration, every: n.every,
      untilFailure: n.untilFailure, onOverrun: n.onOverrun, cap: n.cap, label: n.label, buildTarget: n.buildTarget,
      name: n.name, targets: n.inherited, equipment: n.equipment, flags: n.flags, score: scoreOf(n.score), loads: loadsOf(n.loads),
      rests: n.rests && said(n.rests), children: n.children.map(said),
    };
    default: return {
      is: 'step', movement: n.movement, quantity: n.quantity, sets: n.sets, targets: n.targets, rx: n.rx,
      measures: n.measures, laterality: n.laterality, side: n.side, limb: n.limb, tempo: n.tempo,
      rest: n.rest && said(n.rest), perRound: n.perRound, team: n.team, flags: n.flags, notes: n.notes,
      byRound: n.byRound?.map(said),
      options: n.options?.map((o: any) => said({ ...o, ...o.parts, node: 'step', options: undefined })),
    };
  }
}

/** The structure it runs as, `repeatx5[step,rest@180s]`. */
function shape(i: TimelineItem): string {
  if (i.kind !== 'group') return `${i.kind}${i.seconds !== undefined ? `@${i.seconds}s` : ''}`;
  return `${i.type}${i.rounds !== undefined ? `x${i.rounds}` : ''}${i.untilFailure ? 'x?' : ''}`
    + `${i.window !== undefined ? `@${i.window}s` : ''}[${i.items.map(shape).join(',')}]`
    + (i.interrupt ? `+every${i.interrupt.every}s[${i.interrupt.items.map(shape).join(',')}]` : '');
}

const names = (groups?: { name: string }[]) => groups?.map((g) => g.name);

/**
 * A goals file, a program or a result, field by field like a step. Goals keep a region's
 * name, not its muscles, and a result has its workout with the division and the weights
 * put on it, since the record holds those as they were typed.
 */
function recordReading(core: Core, src: string, is: 'goals' | 'program' | 'result'): Reading {
  const read = (errors: { line?: number }[], meaning: object, text = ''): Reading => {
    const unread = errors.map((e) => `line ${e.line}`);
    return { text: text.trim(), meaning: JSON.stringify(plain({ ...meaning, unread })), unread, movements: [] };
  };
  if (is === 'goals') {
    const g = core.parseGoals(src);
    return read(g.errors, { title: g.title, rules: g.rules.map((r: any) => ({
      kind: r.kind, level: r.level, gap: r.gap, except: r.except, targets: names(r.targets), between: names(r.between),
      bound: r.bound, tolerance: r.tolerance, measure: r.measure, scope: r.scope,
    })) });
  }
  if (is === 'program') {
    const p = core.parseProgram(src);
    return read(p.errors, { title: p.title, goals: p.goals, cycles: p.cycles.map((c) => ({
      label: c.label, entries: c.entries.map(({ slot, file }) => ({ slot, file })),
    })) });
  }
  const r = core.parseResult(src);
  const { instance, diagnostics } = core.checkResult(r);
  return read([...r.errors, ...diagnostics.filter((d) => d.code === 'result-load-unread')], {
    ran: instance?.body.map(said), workout: r.workout, date: r.date, athlete: r.athlete, division: r.division, slot: r.slot, score: r.score,
    splits: r.splits, loads: r.loads.map(({ movement, value }) => ({ movement, value })), times: r.times,
    rests: r.rests?.map(({ of, value }) => ({ of, value })), paused: r.paused, notes: r.notes, wdl: r.wdl, snapshot: r.snapshot,
  }, core.formatResult(r));
}

export function readingFrom(core: Core) {
  return ({ src, is }: Text): Reading => {
    if (is) return recordReading(core, src, is);
    const { workout, errors } = core.parse(src);
    const t = core.compile(workout);
    const v = core.volume(t);

    const unread: string[] = errors.map((e) => `line ${e.line}`);
    const movements: string[] = [];
    const walk = (n: any) => {
      if (Array.isArray(n)) { n.forEach(walk); return; }
      if (!n || typeof n !== 'object') return;
      if (typeof n.movement === 'string') movements.push(n.movement);
      unread.push(...(n.unknown ?? []), ...(n.strayLines ?? []));
      Object.values(n).forEach(walk);
    };
    walk(workout.body);

    const round = (n: number) => Math.round(n * 100) / 100;
    const amounts = (m: { reps: number; distanceM: number; calories: number; seconds: number }) =>
      [m.reps, round(m.distanceM), m.calories, m.seconds];
    // Every version brings the `@wdl` line up to date, so with it no text would ever stay as it was.
    const { wdl: _, ...directives } = workout.directives;
    return {
      text: core.format({ ...workout, directives }).trim(),
      meaning: JSON.stringify(plain({
        body: workout.body.map(said),
        score: scoreOf(workout.score),
        loads: loadsOf(workout.loads),
        rests: workout.rests && said(workout.rests),
        variants: workout.variants,
        directives: workout.directives,
        title: workout.title,
        unread: [...new Set(unread)].sort(),
        shape: shape(t.root),
        seconds: t.estimatedSeconds,
        cap: t.cap,
        unbounded: v.unbounded,
        totals: amounts(v.totals),
        each: Object.fromEntries(Object.entries(v.byMovement).map(([k, m]) => [k, amounts(m)])),
      })),
      unread,
      movements,
    };
  };
}

export const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 12);

/** What the ledger holds about one text. */
export interface Entry {
  /** The first version that read it as it is read now, or `null` where it isn't read. */
  since: string | null;
  /** Versions in which it came to mean something else. */
  changed?: string[];
  /** Versions in which `fmt` came to write it differently. */
  respelled?: string[];
  text: string;
  meaning: string;
}
