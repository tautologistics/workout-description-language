/**
 * What a text reads as, boiled down to what a change of the language would move.
 *
 * Two parts, kept apart because they are two kinds of change: `text` is what `fmt`
 * writes, and `meaning` is what the workout is. `ledger.json` pins a hash of each for
 * every form in the vocabulary and every corpus workout, which is how a change of the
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
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { parse } from '../../src/parse.ts';
import type { format } from '../../src/format.ts';
import type { compile, TimelineItem } from '../../src/timeline.ts';
import type { volume } from '../../src/volume.ts';
import { allCases } from './vocabulary.ts';

export interface Core {
  parse: typeof parse;
  format: typeof format;
  compile: typeof compile;
  volume: typeof volume;
}

export interface Reading {
  text: string;
  meaning: string;
  /** Text the language kept without reading it, and lines it refused. */
  unread: string[];
  /** Every movement named, as written. */
  movements: string[];
}

const CORPUS = join(dirname(fileURLToPath(import.meta.url)), '../../../../examples/corpus');

/** Every text the ledger holds: the vocabulary, one case a form, and the corpus. */
export function allTexts(): { key: string; src: string }[] {
  return [
    ...allCases(),
    ...readdirSync(CORPUS).filter((f) => f.endsWith('.wdl')).sort()
      .map((f) => ({ key: `corpus :: ${f}`, src: readFileSync(join(CORPUS, f), 'utf8') })),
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

/** One node, field by field. A new field of the tree that carries meaning belongs here too. */
function said(n: any): any {
  switch (n?.node) {
    case 'rest': return {
      is: 'rest', duration: n.duration, dynamic: n.dynamic, active: n.active, afterLast: n.afterLast, until: n.until,
    };
    case 'interrupt': return {
      is: 'interrupt', every: n.every, count: n.count, duration: n.duration, untilFailure: n.untilFailure,
      body: n.body.map(said),
    };
    case 'block': return {
      is: n.type, count: n.count, scheme: n.scheme, schemeUnit: n.schemeUnit, duration: n.duration, every: n.every,
      untilFailure: n.untilFailure, onOverrun: n.onOverrun, cap: n.cap, label: n.label, buildTarget: n.buildTarget,
      name: n.name, targets: n.inherited, equipment: n.equipment, flags: n.flags, score: scoreOf(n.score),
      children: n.children.map(said),
    };
    default: return {
      is: 'step', movement: n.movement, quantity: n.quantity, sets: n.sets, targets: n.targets, rx: n.rx,
      measures: n.measures, laterality: n.laterality, side: n.side, limb: n.limb, tempo: n.tempo,
      rest: n.rest && said(n.rest), perRound: n.perRound, team: n.team, flags: n.flags, notes: n.notes,
      options: n.options?.map((o: any) => said({ ...o, node: 'step', options: undefined })),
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

export function readingFrom(core: Core) {
  return (src: string): Reading => {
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
    return {
      text: core.format(workout).trim(),
      meaning: JSON.stringify(plain({
        body: workout.body.map(said),
        score: scoreOf(workout.score),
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
