/**
 * Which movements have a weight or a size worth writing down, and what is written.
 *
 * Pure: the workout's cues and the movement registry go in, rows for a form come
 * out, and what the form holds becomes the `loads:` of a result.
 *
 * **What the file asks for is an offer, not a record.** A row carries it, so one
 * press can accept it, and until then nothing says anybody lifted it.
 */

import type { Load, Target } from './ast.ts';
import type { Cue } from './run.ts';
import { loadAt, loadsOf, readLoad, type ResultLoad } from './result.ts';
import { formatLoad } from './units.ts';
import { fold, depluralize, TOKEN_EXPANSIONS, type MovementEntry } from './fold.ts';
import { defaultRegistry, canonicalRegistry } from './registry.ts';
import { has } from './env.ts';

/** The registry records for a name, best first. */
export type Look = (name: string) => MovementEntry[];

/**
 * Every record that answers to a name, from whichever registries the host has.
 *
 * Both, where `movementLookup` takes the first that answers: the curated record
 * is the better one and often leaves its equipment out.
 */
export function movementRecords(): Look {
  const held = new Map<string, MovementEntry[]>();
  const from = [has('movements') && defaultRegistry(), has('canonicalMovements') && canonicalRegistry()];
  return (name) => {
    if (!held.has(name)) {
      held.set(name, from.flatMap((r) => {
        const hit = r && r.resolve(name);
        return hit && hit.status === 'ok' ? [hit.entry] : [];
      }));
    }
    return held.get(name)!;
  };
}

/** What can be chosen for a movement. */
export interface Sizes {
  weight: boolean;
  height: boolean;
  band: boolean;
  /** Its implement comes in pairs, one in each hand. */
  pairs: boolean;
  /** And a pair is what it usually takes. */
  pair: boolean;
}

export interface WeightRow {
  key: string;
  movement: string;
  sizes: Sizes;
  /** Each time it comes round: where, what the file asks for there, and which step it was. */
  times: { where: string; written: string; id?: string }[];
  /** What the file asks for in words or a percentage, which is not a weight yet. */
  hint: string;
  /** What the file asks for each time, in weight, words or a percentage: to tell whether two rows ask the same. */
  asks: string[];
  sized: boolean;
  /** It is only here because a choice nobody has made offers it. */
  open: boolean;
}

/** One value as a form holds it. */
export interface WeightFields {
  weight?: string;
  unit?: string;
  count?: number;
  height?: string;
  heightUnit?: string;
  band?: string;
  /** Text this has no fields for. */
  other?: string;
}

const loadIn = (targets: Target[]): Load | undefined => {
  const t = targets.find((x) => x.kind === 'load');
  return t?.kind === 'load' ? t.load : undefined;
};

/**
 * A name as the lists below are written: lower case, one space, no plurals, and
 * shorthand in full, so `KB Swings`, `Kettle-bell swing` and `kettlebell swing` are
 * one thing to them. Words stay apart, where `fold` joins them.
 */
function words(text: string): string {
  return text.normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase()
    .split(/[^a-z0-9]+/).filter(Boolean)
    .map((w) => {
      const one = [w, w.replace(/s$/, '')].find((x) => Object.hasOwn(TOKEN_EXPANSIONS, x));
      return one ? TOKEN_EXPANSIONS[one] : depluralize(w);
    })
    .join(' ');
}

const anyOf = (...parts: string[]) => new RegExp(`\\b(?:${parts.join('|')})\\b`);

/** What is picked up, pushed or loaded, in the words of `words`. Each comes in more than one weight. */
const IMPLEMENT = anyOf(
  '(?:bar|dumb?|kettle|club|circus) ?bell', '(?:e ?z|sz|curl|trap|hex|t|body|safety|safety squat) bar', 'axle', 'landmine',
  'log (?:lift|clean|press|carry)', 'med(?:icine)? ?ball', '(?:wall|slam|d) ?ball', 'ball slam', '(?:sand|bulgarian|power) ?bag',
  'sled', 'prowler', 'yoke', 'stone', 'keg', 'rickshaw', 'sledge ?hammer', 't[iy]re flip', 'farmer', 'ruck', 'vest',
  'cable', 'pulley', 'smith', 'multi ?press', 'hammer ?strength', 'pec deck', 'plate',
);
/** The name says there is a weight, and not what it is. */
const WEIGHTED = anyOf('weight', 'weighted', 'loaded');
/** And that there is none. */
const UNWEIGHTED = /\b(?:body ?|own |no |non |without )(?:any |added )?weight(?:ed)?\b/g;
/** Done with a weight, or it is called something else. `\w*` is for shorthand in full: `sumodeadlifthighpull`. */
const LIFT = anyOf(
  '\\w*clean', '\\w*snatch', 'jerk', '\\w*deadlift\\w*', 'rdl', 'high ?pull', 'thruster', 'cluster', 'bear complex', 'man ?maker', 'turkish',
  'goblet', 'zercher', 'suitcase', 'front rack', '(?:back|front|hack|belt|jefferson) squat', 'good ?morning',
  'carry', '(?:overhead|oh) ?(?:squat|bulgarian|walk|walking|lunge|hold)',
  '(?:shoulder|ground)(?: to)? ?overhead', '(?:american|russian|one arm|single ?arm) swing',
  '^(?:(?:close|wide|grip|incline|decline|flat|pause|paused) )*bench$',
  // `Press-Up` and `Curl-Up` are done without one.
  'press(?! ?up)', 'curl(?! ?up)', '(?:press|push|pull) ?down', 'pull ?over', 'skull ?crush(?:er)?', 'shrug', 'flye?', 'face pull', 'scaption',
  '(?:lateral|front|rear delt|deltoid|shoulder) raise', '(?:tricep|leg) extension', 'tricep kick ?back',
  '(?:bent ?over|bent|upright|low|high|seated|pendlay|kroc|renegade|gorilla|seal|meadow|one arm|single ?arm) row',
);
/** The name of a lift on something done against a band, a strap or the body. */
const UNLIFTED = anyOf(
  'unweighted', 'freehand', 'band(?:ed)?', 'suspen(?:sion|ded)', 'trx', 'ring', 'towel', '(?:buddy|partner|fireman) carry', 'pancake',
  'handstand', 'pike', 'inverted', 'stretch', 'on floor', 'nordic', 'slid(?:er|ing)', 'glider', 'ball (?:leg|hamstring) curl', 'ball hip raise',
  'bridge with leg', 'rear leg', 'back curl', 'curl and lift', '(?:serratus|scapular)(?: chair)? shrug', '(?:hip|glute|frog|ab|abdominal|body tricep) press',
);
/**
 * Equipment that doesn't say what is lifted. Any other that is not an implement says it is the body.
 * `none (bodyweight exercise)` is among these: one source gives it to `Single Leg RDL` and `Shoulder Shrug`.
 */
const AROUND = anyOf('other', 'none', 'bench', 'rack', 'box', 'block');
/** A machine to go somewhere on. Its work is a distance, a time or calories. */
const CARDIO = anyOf('stationary', 'bike', 'treadmill', 'elliptical', 'stair ?\\w*', 'step ?mill', 'climb ?mill', 'ski machine', 'rowing machine');
const PAIRABLE = anyOf('dumb?b?ell', 'kettle ?bell', 'farmer handle');
const BOX = /\bbox(es)?\b/i;
const BAND = /\b(exercise |resistance )?band(s|ed)?\b/i;

/**
 * What can be chosen for a movement, from every record that knows it.
 *
 * Each source has holes, and for a name no record answers to there is only the
 * name. So, the surest first: the registry saying its load is counted (`load`); an
 * implement, in the equipment or in the name; a name that says *weighted*; and a name
 * that is a lift, unless the name, or equipment such as a band, says it is done another way.
 */
export function sizesOf(name: string, entries: MovementEntry[] = []): Sizes {
  const kit = entries.flatMap((e) => e.equipment ?? []);
  const titles = [name, ...entries.map((e) => e.title)];
  const said = [...titles, ...kit];
  const any = (re: RegExp) => said.some((t) => re.test(t));
  const [called, uses] = [titles, kit].map((list) => list.map((t) => words(t).replace(UNWEIGHTED, 'unweighted')));
  const isIn = (re: RegExp, list = [...called, ...uses]) => list.some((t) => re.test(t));

  const implement = isIn(IMPLEMENT) || (isIn(/\bmachine\b/) && !isIn(CARDIO, called));
  const weighted = isIn(WEIGHTED);
  const lift = isIn(LIFT, called) && !isIn(UNLIFTED, called) && uses.every((t) => AROUND.test(t));
  const erg = entries.some((e) => e.measures?.includes('calories'));
  const weight = weighted || (!erg && (entries.some((e) => e.load) || implement || lift));
  return {
    weight,
    height: any(BOX),
    band: any(BAND),
    // Where nothing says what is lifted, it may be one in each hand, as for `Weighted Lunge`.
    pairs: isIn(PAIRABLE) || (weight && !implement),
    pair: entries.some((e) => e.implements === 2 || e.load === 'per-implement'),
  };
}

/** One way of asking whether two names are one movement: by record, else by spelling. */
export const movementKey = (name: string, look: Look) => look(name)[0]?.id ?? depluralize(fold(name));

/**
 * A row for each movement, in the order they are met.
 *
 *   steps   the steps done or to be done, in order: `{ cue, where, id }`, `where`
 *           being the round it was in, for a label, and `id` what tells the step from
 *           the others when the steps are listed again
 *   look    name to registry records, best first
 *
 * `sized` rows are the ones to show. The rest are there so a weight can still be
 * given to a pull-up.
 */
export function weightRows(steps: { cue: Cue; where: string; id?: string }[], look: Look): WeightRow[] {
  const rows = new Map<string, Omit<WeightRow, 'sized'>>();
  for (const { cue, where, id } of steps) {
    if (cue.kind !== 'step' || cue.movement!.startsWith('?')) continue;
    for (const name of cue.choices ?? [cue.movement!]) {
      const key = movementKey(name, look);
      if (!rows.has(key)) {
        const entries = look(name);
        rows.set(key, { key, movement: entries[0]?.title ?? name, sizes: sizesOf(name, entries), times: [], hint: '', asks: [], open: true });
      }
      const row = rows.get(key)!;
      if (!cue.choices) row.open = false;
      const targets = name === cue.movement ? cue.targets ?? [] : [];
      const asked = loadIn(targets);
      // `90% FTP` on a bike is an effort, and there is nothing to pick up.
      const load = asked?.kind === 'percent' && !row.sizes.weight ? undefined : asked;
      const height = targets.find((t) => t.kind === 'height');
      if (load) row.sizes.weight = true;
      if (height) row.sizes.height = true;
      if (load?.kind === 'absolute' && (load.implements ?? 1) > 1) row.sizes.pair = row.sizes.pairs = true;
      if (load && load.kind !== 'absolute') row.hint ||= formatLoad(load);
      const high = height ? `${height.value}${height.unit}` : '';
      row.asks.push([load ? formatLoad(load) : '', high].filter(Boolean).join(' to '));
      row.times.push({
        where, ...(id === undefined ? {} : { id }),
        written: [load?.kind === 'absolute' ? formatLoad(load) : '', high].filter(Boolean).join(' to '),
      });
    }
  }
  return [...rows.values()].map((r) => ({ ...r, sized: r.sizes.weight || r.sizes.height || r.sizes.band }));
}

/** What the file asks for, as a `loads:` value, or nothing where it leaves any of it open. */
export function asWritten(row: WeightRow): string {
  return row.times.length && row.times.every((t) => t.written) ? join(row.times.map((t) => t.written)) : '';
}

/** One value for each time round. The last one stands for the rest, so repeats of it are dropped. */
export function join(values: string[]): string {
  const out: string[] = [];
  for (const v of values) out.push(v || out[out.length - 1] || values.find(Boolean) || '');
  while (out.length > 1 && out[out.length - 1] === out[out.length - 2]) out.pop();
  return out.filter(Boolean).join(', ');
}

/** A value taken apart for a form: `2x35lb to 20in`, `green band`. */
export function fields(value: string): WeightFields {
  const targets = value ? readLoad(value) : [];
  if (!targets) {
    const band = /^(.*?)\s*bands?$/i.exec(value);
    return band ? { band: band[1] } : { other: value };
  }
  const load = loadIn(targets);
  if (load && load.kind !== 'absolute') return { other: value };
  const height = targets.find((t) => t.kind === 'height');
  return {
    ...(load ? { weight: String(load.value), unit: load.unit, count: load.implements ?? 1 } : {}),
    ...(height ? { height: String(height.value), heightUnit: height.unit } : {}),
  };
}

/** And put back. Nothing where no number or word was given. */
export function compose({ weight, unit = 'lb', count = 1, height, heightUnit = 'in', band, other }: WeightFields): string {
  if (other) return other.replace(/,/g, ' ').trim();
  const number = (t?: string) => (/^\d*[.,]?\d+$/.test((t ?? '').trim()) ? String(Number(t!.trim().replace(',', '.'))) : '');
  const [w, h] = [number(weight), number(height)];
  const name = (band ?? '').replace(/[,\s]+/g, ' ').replace(/\s*bands?\s*$/i, '').trim();
  if (name) return `${name} band`;
  return [Number(w) ? `${count > 1 ? `${count}x` : ''}${w}${unit}` : '', Number(h) ? `${h}${heightUnit}` : '']
    .filter(Boolean).join(' to ');
}

/** The value recorded for a movement, wherever its name was written another way. */
export function recorded(loads: ResultLoad[], row: WeightRow, look: Look): ResultLoad | undefined {
  return loads.find((l) => movementKey(l.movement, look) === row.key);
}

/**
 * The loads after a pick was changed, by the rows before it and after. A weight given
 * by the round stays with its round. A movement that isn't done any more has none, and
 * `put` keeps what it had, for a pick that is changed back.
 */
export function followPicks(loads: ResultLoad[], was: WeightRow[], now: WeightRow[], look: Look, put = new Map<string, string>()): ResultLoad[] {
  let out = loads;
  for (const row of was) {
    const load = recorded(loads, row, look);
    if (!load) continue;
    put.set(row.key, load.value);
    const after = now.find((r) => r.key === row.key);
    if (!after || (after.open && !row.open)) { out = withLoad(out, row, '', look); continue; }
    if (loadsOf(load).length < 2) continue;
    const at = new Map(row.times.map((t, i) => [t.id, loadAt(load, i)]));
    out = withLoad(out, row, join(after.times.map((t) => at.get(t.id) ?? '')) || load.value, look);
  }
  for (const row of now) {
    const held = put.get(row.key);
    const before = was.find((r) => r.key === row.key);
    if (held && !row.open && (!before || before.open) && !recorded(out, row, look)) out = withLoad(out, row, held, look);
  }
  return out;
}

/** The loads with one movement's value changed, or taken out when it is empty. */
export function withLoad(loads: ResultLoad[], row: WeightRow, value: string, look: Look): ResultLoad[] {
  const was = recorded(loads, row, look);
  if (!value) return loads.filter((l) => l !== was);
  if (was) return loads.map((l) => (l === was ? { ...l, value } : l));
  return [...loads, { movement: row.movement, value, line: 0 }];
}
