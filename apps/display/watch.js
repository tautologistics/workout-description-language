/**
 * The board on a watch: what goes to it, and what comes back.
 *
 * The watch (`watch/garmin/`) reads no WDL and works out no times. It gets a plan,
 * the cue list with every question the board's rules would ask already answered, and
 * it sends back which presses were made and when. Both ends of that are here, so the
 * grammar and the rules for what counts as a time stay written once, and a change to
 * either needs no new watch app.
 *
 * What a watch cannot look up is the cursor: when a timed step ends, a section loops
 * or a cap stops everything. `watch/garmin/source/Walk.mc` does that again, by the rules
 * of `board.js`. `watch.test.ts` runs that file and checks where it goes by the rules
 * here. No test sees `board.js` itself, so a change to the clocks there has to be
 * carried over by hand.
 *
 * Pure, like `session.js`, so it can be tested without a browser.
 */

import { layOut as laidOut } from './choices.js';
import { parts } from './glance.js';
import { measuredOf } from './measure.js';
import { least, startsBy, timed } from './session.js';
import { levels } from './stats.js';

/** The format of a plan and of a run. A watch says which one it has. */
export const VERSION = 1;

/** Whether a session, by its id, was done on a watch. */
export const fromWatch = (id) => /^watch-/.test(id ?? '');

const ms = (seconds) => Math.round(seconds * 1000);

/** Text that comes through a link, a watch and a phone as it was. */
const pack = (text) => btoa(String.fromCharCode(...new TextEncoder().encode(text)))
  .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const unpack = (packed) => new TextDecoder('utf-8', { fatal: true })
  .decode(Uint8Array.from(atob(packed.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0)));

/** The section a cue is in, the way `board.js` finds it. */
const cycleAt = (cycles, i, size) => cycles.find((c) => i >= c.from && i < (c.to ?? size));

/**
 * The cues a timed one can be reached from and then wait for a press, by `startsBy`.
 * It is reached from the one before it, from the end of its section when that comes
 * round, or from anywhere in the section before it, when a clock cut that short.
 */
function waitsAfter(i, { cues, cycles }, rounds) {
  if (!timed(cues[i]) || cues[i].kind === 'rest' || rounds[i].some((l) => l.every)) return [];
  const from = new Set(i ? [i - 1] : []);
  for (const c of cycles) {
    const to = c.to ?? cues.length;
    if (c.from === i) from.add(to - 1);
    if (to === i) for (let k = c.from; k < to; k++) from.add(k);
  }
  return [...from].sort((a, b) => a - b).filter((was) => startsBy({
    marks: [{ cue: was, lap: 0, at: 0, by: 'start' }, { cue: i, lap: 0, at: 1, by: 'press' }], cues, levels: rounds,
  }) === 'press');
}

/** The interval a cue is in, where its round is on a cadence: the innermost, as in `startsBy`. */
function cadence(i, rounds) {
  const at = rounds[i].findLastIndex((l) => l.every);
  if (at < 0) return undefined;
  const level = rounds[i][at];
  const same = (key) => rounds.flatMap((list, k) => (list.some((l) => l[key] === level[key]) ? [k] : []));
  const [round, block] = [same('key'), same('block')];
  return {
    every: ms(level.every), round: level.round, loops: level.loops,
    // Inside a section that loops, every pass has a round and a block of its own.
    inside: rounds[i].slice(0, at).some((l) => l.loops),
    from: round[0], to: round[round.length - 1] + 1,
    first: block[0], last: block[block.length - 1] + 1,
  };
}

/**
 * A workout as the watch wants it. Times are whole milliseconds, the watch's own unit,
 * and what would be the usual is left out.
 *
 *   text     the workout as written, or the beginning of its record (`planFor`). It goes
 *            along to come back with the run, so the times are put on what was done and
 *            not on what the file says by then
 *   title    what the watch calls it
 *   laid     from `run`
 *   shown    its cues with the weights to use in them, where those were chosen
 *   source   the workout as written, for the line the Garmin activity has of it
 *   division whose version it is, where it isn't the one as written
 */
export function planOf({ text, title, laid, shown = laid.cues, source = text, division = '' }) {
  const { cues, cycles, cap } = laid;
  const rounds = levels(cues, cycles);
  return {
    v: VERSION,
    title,
    text: pack(text),
    about: aboutOf(source),
    ...(division ? { division: cut(division, 23) } : {}),
    ...(cap === undefined ? {} : { cap: ms(cap) }),
    cycles: cycles.map((c) => ({
      from: c.from, to: c.to ?? cues.length, ...(c.window === undefined ? {} : { window: ms(c.window) }),
    })),
    cues: cues.map((cue, i) => {
      const quickest = Math.ceil(least(cue) * 1000);
      const waits = waitsAfter(i, laid, rounds);
      const every = cadence(i, rounds);
      return {
        label: cue.kind === 'rest' ? 'Rest' : shown[i].label,
        lap: lapOf(shown[i]),
        ...(cue.kind === 'rest' ? { rest: true } : {}),
        ...(timed(cue) ? { ms: ms(cue.seconds) } : {}),
        ...(quickest === 1000 ? {} : { least: quickest }),
        ...(waits.length ? { waits } : {}),
        ...(every ? { every } : {}),
        // The word, the round and how many there are; 0 where nobody knows, and the
        // watch counts the passes.
        rounds: rounds[i].map((l) => [l.word, l.round, l.of ?? 0]),
      };
    }),
  };
}

/** What fits in `bytes` as UTF-8, whole letters only. */
const cut = (text, bytes) => {
  let out = '';
  for (const letter of text) {
    if (new TextEncoder().encode(out + letter).length > bytes) break;
    out += letter;
  }
  return out;
};

/** The workout in one line, for the Garmin activity: `for time: 21-15-9: Thrusters @ 95lb, Pull-Ups`. */
function aboutOf(source) {
  const lines = source.split('\n').map((l) => l.replace(/(^|\s)\/\/.*$/, '').trim()).filter((l) => l && !/^[#@]/.test(l));
  const text = lines.map((l) => l.replace(/^- /, '')).reduce((all, l) => (all ? `${all}${all.endsWith(':') ? ' ' : ', '}${l}` : l), '');
  const short = cut(text, 111);
  return short === text ? text : `${cut(text, 108)}...`;
}

/** What the Garmin activity says of it: how much, of what, and with what. Board.mc has the same lengths. */
function lapOf(cue) {
  const { amount, unit, name, load } = parts(cue);
  return [cut(amount + unit, 15), cut(name, 47), cut(load.replace(/^@\s*/, ''), 31)];
}

/**
 * The cues with the weights somebody chose in place of the ones the file asks for. Where
 * the weight changes from round to round there is one for each time the movement comes.
 */
function withWeights(cues, loads, { compose, fields, formatTarget, loadsOf, look, movementKey }) {
  if (!loads.length) return cues;
  const met = new Map();
  return cues.map((cue) => {
    if (cue.kind === 'rest') return cue;
    let value;
    for (const name of cue.choices ?? [cue.movement]) {
      const key = movementKey(name, look);
      const nth = met.get(key) ?? 0;
      met.set(key, nth + 1);
      const load = loads.find((l) => movementKey(l.movement, look) === key);
      const values = load ? loadsOf(load) : [];
      value ??= values[Math.min(nth, values.length - 1)];
    }
    if (!value) return cue;
    // The label is the work and then what is asked of it: divisions in brackets, each target
    // after an `@`, who does it, and what changes each round. A chosen size stands for its own part.
    const work = cue.work ?? cue.label;
    const sizes = (cue.targets ?? []).filter((t) => t.kind === 'load' || t.kind === 'height').map(formatTarget);
    const rest = sizes.reduce((text, size) => text.replace(` @ ${size}`, ''), cue.label.slice(work.length))
      .replace(/^ \([^)]*\)/, '').replace(/, [+-][\d.]+(lb|kg) each round/, '');
    // Of a weight and a height, somebody may have set one, and the other is as written.
    const [{ other, ...asked }, chosen] = [fields(sizes.join(' to ')), fields(value)];
    const size = chosen.weight || chosen.height ? compose({ ...asked, ...chosen }) : value;
    return { ...cue, label: `${work} @ ${size}${rest}` };
  });
}

/**
 * The workout as this division does it, with the movements that were picked. Where the pick
 * changes in a section that comes round again the watch shows the choice: it has one line
 * for every pass of it. The record still has which one each was.
 */
function layOut(source, division, core, { choices = [], rests = [] } = {}) {
  const { workout } = core.parse(source);
  const read = division ? core.resolve(workout, division) : undefined;
  const done = read && !read.diagnostics.some((d) => d.severity === 'error') ? read.workout : workout;
  return { ...laidOut(done, core.picksOf(done, choices, core.look && ((name) => core.movementKey(name, core.look))), undefined, core, rests), workout };
}

/** The record of a workout nobody has begun, as the board has it while no weights are set. */
export const recordOf = (source, division, core) => core.formatResult({
  ...core.parseResult('result: x'),
  ...measuredOf({ source, division, marks: [], paused: 0 }, layOut(source, division, core), core).fields,
});

/**
 * The plan of a workout on the board, with the division, the movements and the weights somebody chose.
 *
 *   record  the session's own record before it began, as text: the workout, the division,
 *           the picks, the rests and the weights. It comes back with the run, which so has them already
 *   core    the core, and `look`, which finds a movement by name. Without weights it isn't asked
 */
export function planFor({ record, title }, core) {
  const sent = core.parseResult(record);
  const { snapshot = '', division = '', loads } = sent;
  const laid = layOut(snapshot, division, core, sent);
  if (!laid.cues.length) throw new Error('there is nothing to do in it');
  return planOf({ text: record, title, laid, shown: withWeights(laid.cues, loads, core), source: snapshot, division });
}

/** Whether two plans are of one workout, by its id or by the text that was sent. `what` is a plan. */
export function sameWorkout(what, other, { parseResult }) {
  const [a, b] = [what, other].map((plan) => parseResult(unpack(plan.text)));
  return a.workout && b.workout ? a.workout === b.workout : a.snapshot === b.snapshot;
}

const BY = { s: 'start', p: 'press', c: 'clock', x: 'cut', g: 'go', k: 'press' };
const HOW = { d: 'done', x: 'cut', c: 'cap', h: 'held' };

/**
 * What the watch sends: `1.<text>.<began>.<how><end>.<paused>.<cue>.<lap>.<marks>`.
 *
 *   text      the plan's, untouched
 *   began     when it started, in seconds since 1970
 *   how, end  how it ended and at what millisecond: `d`one, `x` its section was cut,
 *             the `c`ap, or `h`eld where the person stopped
 *   paused    milliseconds the clock stood still
 *   cue, lap  where it ended, to check that both ends walked the same way
 *   marks     what made each move, and the milliseconds since the one before. `k1200n3` is a skip,
 *             which went past 3 more than the one it stood at. One that skipped the last of the workout is there
 *             too, as the last of them, though no movement comes after it
 *
 * Throws where it is not one.
 */
export function readRun(said) {
  const parts = /^(\d+)\.([\w-]+)\.(\d{1,10})\.([dxch])(\d{1,9})\.(\d{1,9})\.(\d{1,9})\.(\d{1,9})\.s0((?:[pcxg]\d{1,9}|k\d{1,9}n\d{1,4})*)$/.exec(said);
  if (!parts) throw new Error('it is cut short, or it is not a session');
  if (Number(parts[1]) !== VERSION) throw new Error('it comes from another version of the watch app');
  let at = 0;
  const moves = [{ by: 'start', at }];
  for (const [, by, gap, over] of parts[9].matchAll(/([pcxgk])(\d+)(?:n(\d+))?/g)) {
    moves.push({ by: BY[by], at: at += Number(gap), ...(over === undefined ? {} : { over: Number(over) }) });
  }
  return {
    text: unpack(parts[2]), began: Number(parts[3]) * 1000,
    end: { how: HOW[parts[4]], at: Number(parts[5]) }, paused: Number(parts[6]),
    cue: Number(parts[7]), lap: Number(parts[8]), moves,
  };
}

/**
 * The marks the board would have made of the same moves. Where each one went, and
 * what a timed movement waited for, is worked out again here, by the board's rules.
 */
function marksOf(run, laid) {
  const { cues, cycles } = laid;
  if (!cues.length) throw new Error('there is nothing to do in its workout');
  const rounds = levels(cues, cycles);
  const section = (i) => cycleAt(cycles, i, cues.length);
  const marks = [];
  // Where it stood, which isn't the last mark where the end was skipped, and what that went past.
  let stood, skipped;
  for (const { by, at, over } of run.moves) {
    if (skipped !== undefined) throw new Error('it does not fit its workout');
    const was = marks[marks.length - 1];
    let [cue, lap] = [0, 0];
    if (over !== undefined) {
      // As `skip` of the board's trail: what it stood at wasn't done, unless that is a rest, nor what it went past.
      cue = was.cue + over + 1;
      if (cue > cues.length) throw new Error('it does not fit its workout');
      if (cues[was.cue].kind !== 'rest') marks.findLast((m) => m.by !== 'go').skipped = true;
      for (let i = was.cue + 1; i < cue; i++) marks.push({ cue: i, lap: was.lap, at: at / 1000, by, skipped: true });
      if (cue === cues.length) { stood = was; skipped = over; continue; }
      const mark = { cue, lap, at: at / 1000, by };
      const starts = startsBy({ marks: [...marks, mark], cues, levels: rounds });
      marks.push({ ...mark, ...(starts === undefined ? {} : { starts }), over });
      continue;
    }
    if (by === 'go') {
      if (was.starts === undefined) throw new Error('it does not fit its workout');
      marks.push({ cue: was.cue, lap: was.lap, at: at / 1000, by });
      continue;
    }
    if (was) {
      const inside = section(was.cue);
      const to = inside && (inside.to ?? cues.length);
      if (by === 'cut') cue = to;
      else if (inside && was.cue + 1 >= to) [cue, lap] = [inside.from, was.lap + 1];
      else [cue, lap] = [was.cue + 1, section(was.cue + 1) === inside ? was.lap : 0];
      if (!cues[cue]) throw new Error('it does not fit its workout');
    }
    const mark = { cue, lap, at: at / 1000, by };
    const starts = startsBy({ marks: [...marks, mark], cues, levels: rounds });
    marks.push({ ...mark, ...(starts === undefined ? {} : { starts }) });
  }
  const last = stood ?? marks[marks.length - 1];
  if (last.cue !== run.cue || last.lap !== run.lap || (stood && run.end.how !== 'done')) throw new Error('it does not fit its workout');
  return { marks, over: skipped };
}

/**
 * A run as the session `board.js` would have kept of it, without the record.
 *
 *   run       from `readRun`
 *   laid      from `run`, of `source` as `division` does it
 */
export function sessionOf(run, laid, { source = run.text, division = '' } = {}) {
  const { marks, over } = marksOf(run, laid);
  const last = marks[marks.length - 1];
  const { how, at } = run.end;
  const total = at / 1000;
  if (total < last.at) throw new Error('it ends before its last movement');
  const [only, another] = laid.cycles;
  const past = how === 'done' || how === 'cut';
  const passes = !past || !only || another ? undefined
    : marks.findLast((m) => m.cue >= only.from && m.cue < (only.to ?? laid.cues.length))?.lap;
  const paused = run.paused / 1000;
  return {
    v: 1,
    // The same run sent twice is the same session, here and in the account.
    id: `watch-${run.began / 1000}`,
    source,
    division,
    savedAt: Date.now(),
    began: run.began,
    at: past ? laid.cues.length : last.cue,
    lap: last.lap,
    passes,
    end: how === 'held' ? undefined : { at: total, how: how === 'cap' ? 'cut' : how, pressed: false, ...(over === undefined ? {} : { over }) },
    timeUp: how === 'cap',
    running: false,
    total,
    cue: total - last.at,
    marks,
    paused,
    // Standing still since the end of it, by the wall clock, and not since it was opened.
    pausedAt: run.began + (total + paused) * 1000,
  };
}

/**
 * What the watch sent, as a session the board can `restore`, `record` included: the times,
 * the score, and the picks, the weights and the division it was sent there with.
 *
 * Throws where it can't be read, or doesn't fit its workout.
 */
export function sessionFrom(said, core) {
  const run = readRun(said);
  const sent = /^result:/.test(run.text);
  const before = core.parseResult(sent ? run.text : 'result: x');
  if (before.errors.length || (sent && !before.snapshot)) throw new Error('its workout is missing');
  const { division = '', choices, rests } = before;
  const source = sent ? before.snapshot : run.text;
  const laid = layOut(source, division, core, before);
  const session = sessionOf(run, laid, { source, division });
  return { ...session, record: core.formatResult({ ...before, ...measuredOf({ ...session, choices, rests }, laid, core).fields }) };
}
