/**
 * What the sessions page knows, without the page: which sessions are of the same
 * workout, and how that workout went each time. Pure, and handed what the core
 * made of each record, so `packages/core/test/sessions.test.ts` can run it.
 */
import { layOut } from '../display/choices.js';
import { blockRows, inOrder, outOfOrder } from '../display/order.js';
import { cueOn } from '../display/stats.js';
import { board, time, toEntries, writeView } from './browse-model.js';

const squash = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const titleLine = (source) => /^#[ \t]+(\S.*?)[ \t]*$/m.exec(source ?? '')?.[1] ?? '';

/** What to call a session: the workout's title, else its id, else its first line. */
export function titleOf(result) {
  const id = result.workout ?? '';
  return titleLine(result.snapshot)
    || id.slice(id.indexOf(':') + 1).replace(/-/g, ' ')
    || board(result.snapshot).split('\n')[0]
    || 'Untitled workout';
}

/**
 * Two sessions with one key are the same workout, done twice.
 *
 * An id says so by itself. Without one it is the title and the text with the
 * numbers taken out, because five sets of squats at 10lb more is the very thing
 * to set beside last week's, and two workouts both called `WOD` are not.
 */
export function workoutKey(result) {
  if (result.workout) return `id ${squash(result.workout)}`;
  return `text ${squash(titleLine(result.snapshot))} ${squash(board(result.snapshot).replace(/\d+(?:[.:]\d+)*/g, '#'))}`;
}

/**
 * What a cue is called in a record, in the nth round of its innermost block.
 */
const textOn = (cue, lap, inner) => {
  const is = cueOn(cue, lap);
  return is.workAt ? is.workAt(inner) : is.work;
};

/**
 * What was done in a session, in order: which cue, and which time round.
 *
 * The record names each movement and the rounds it was in, and not the line it came
 * from, so it is walked beside the workout: each one is the next cue that reads the
 * same in the same rounds.
 *
 *   cues    of the workout, from `run`
 *   levels  the rounds each cue is in, from `levels` in `../display/stats.js`
 *   times   of the record
 */
export function stepsDone(cues, levels, times) {
  const done = [];
  let at = 0;
  for (const work of times.flatMap((t) => t.work)) {
    const { text, rounds } = work;
    if (text === 'rest') continue;
    const inner = rounds[rounds.length - 1]?.round ?? 1;
    // Which pass of a section that comes round again is the number of its round.
    const lapOf = (i) => (rounds[levels[i].findIndex((l) => l.loops)]?.round ?? 1) - 1;
    const reads = (i) => cues[i].kind === 'step' && textOn(cues[i], lapOf(i), inner) === text
      && levels[i].length === rounds.length
      && levels[i].every((l, k) => l.word.toLowerCase() === rounds[k].word && l.of === rounds[k].of && (l.loops || l.round === rounds[k].round));
    const next = cues.map((_, k) => (at + k) % cues.length).find(reads);
    if (next === undefined) continue;
    done.push({ cue: next, lap: lapOf(next), work, inner });
    at = next + 1;
  }
  return done;
}

/** What can be marked as done out of order in a record, and is: the rows of `blockRows`. */
export const orderRows = (laid, times) => blockRows(laid, stepsDone(laid.cues, laid.levels, times), times);

/** The times of a record with these blocks marked, or with the mark of one (`off`) taken out. */
export function marked(laid, times, blocks, off) {
  const at = new Map(stepsDone(laid.cues, laid.levels, times).map((d) => [d.work, d]));
  const place = (w) => at.get(w);
  return off ? inOrder(times, off, place) : blocks.length ? outOfOrder(times, blocks, place) : times;
}

/**
 * The picks a session was laid out with when it was done, as far as they still matter: of
 * `5x5 Back Squat or 3x10 Front Squat`, how many sets there were. A pick that was corrected
 * afterwards says another number than the times have, so the times are asked.
 */
export function begunWith(workout, picks, times, core) {
  const fits = (begun) => {
    const { cues, levels } = layOut(workout, picks, begun, core);
    return stepsDone(cues, levels, times).length;
  };
  let begun = new Map(picks);
  for (const { line, names, whole } of core.choiceLines(workout)) {
    if (!whole) continue;
    let most = fits(begun);
    for (const i of names.keys()) {
      const other = new Map([...begun, [line, [i]]]);
      const n = fits(other);
      if (n > most) { most = n; begun = other; }
    }
  }
  return begun;
}

/** The same with what was never reached after it, one pass of it, as on the board. */
export function cuesDone(cues, levels, times) {
  const done = stepsDone(cues, levels, times).map(({ cue, lap }) => ({ cue, lap }));
  const met = new Set(done.map((d) => d.cue));
  return [...done, ...cues.flatMap((_, i) => (met.has(i) ? [] : [{ cue: i, lap: 0 }]))];
}

/**
 * The times of a record with another movement picked: each is called what its step is now.
 * `was` and `now` are the workout laid out with the picks before and after.
 */
export function renamed(times, was, now) {
  const to = new Map(stepsDone(was.cues, was.levels, times)
    .map(({ work, cue, lap, inner }) => [work, now.cues[cue] ? textOn(now.cues[cue], lap, inner) : work.text]));
  return times.map((t) => {
    const work = t.work.map((w) => (to.has(w) ? { ...w, text: to.get(w) } : w));
    // How the time of these was split went by the movement that was there before.
    const same = work.every((w, i) => w.text === t.work[i].text);
    return { ...t, work: same ? work : work.map(({ about, ...w }) => w) };
  });
}

/**
 * The id a session can be looked up by, or nothing. A saved workout's always has
 * its owner in it (`crossfit:fran`), so one without was only ever in a file.
 */
export const savedId = (result) => (/^[^\s:]+:[^\s:]+$/.test(result.workout ?? '') ? result.workout : '');

/**
 * Where a workout that was found opens: its page under Browse where Browse lists
 * it, else the board. `key` is `linkKey` of the row.
 */
export function workoutLink(row, key) {
  const [listed] = row.visibility === 'public' ? toEntries([row]) : [];
  return listed
    ? { href: `../browse/${writeView({ workout: listed.key })}`, title: listed.title, from: listed.library.label }
    : { href: `../display/?w=${encodeURIComponent(key)}`, title: row.title || row.wdlId || 'Untitled workout', from: '' };
}

/**
 * Rows of the collection, and what waits on this device, as one list, newest first. `open`
 * is whether others see it now. Where one from a watch waits that the account has another
 * version of, the account's is the one to show: `saveSession` won't take the other for it.
 */
export function merge(rows, waiting) {
  const held = new Map(waiting.map((w) => [w.sessionId, w]));
  const out = rows.map((r) => {
    const sent = held.get(r.sessionId);
    const w = sent?.over && ![sent.source, ...sent.over].includes(r.source) ? undefined : sent;
    held.delete(r.sessionId);
    return { id: r.id, sessionId: r.sessionId, at: w?.at ?? r.at, source: w?.source ?? r.source, waiting: !!w, open: !!r.shared };
  });
  for (const w of held.values()) out.push({ id: '', sessionId: w.sessionId, at: w.at, source: w.source, waiting: true, open: false });
  return out.sort(newestFirst);
}

/** By when they began. */
export const newestFirst = (a, b) => time(b.at) - time(a.at) || (a.sessionId < b.sessionId ? 1 : -1);

/**
 * How long each movement took over the whole session. `about` is what was estimated of
 * it, apart from the seconds that were measured. Where part of it was only timed
 * together with others, `shared` says that these are not all of it, and `skipped` that
 * the board was moved past it every time.
 */
function perMovement(data) {
  const out = new Map();
  for (const m of data.movements) {
    if (m.kind === 'rest') continue;
    const e = out.get(m.movement) ?? { seconds: 0, about: 0, shared: false, skipped: true };
    if (!m.skipped) e.skipped = false;
    if (m.together && !m.skipped && m.estimatedSeconds == null) e.shared = true;
    e.seconds += m.seconds ?? 0;
    e.about += m.estimatedSeconds ?? 0;
    out.set(m.movement, e);
  }
  return out;
}

/**
 * One workout, each time it was done: a row for each session, in the order given,
 * and a column for each movement and each outermost round any of them had.
 *
 *   list   `{ id, date, score, data }`, `data` from `resultData`
 */
export function overTime(list) {
  const rows = list.map(({ data, ...is }) => ({
    ...is,
    total: data.totalSeconds,
    times: perMovement(data),
    used: new Map(data.used.map((u) => [u.movement, u.each.map((e) => e.text).join(', ')])),
    rounds: data.rounds
      .map((r, i) => ({ ...r, skipped: data.movements.filter((m) => m.rounds.some((x) => x.index === i)).every((m) => m.skipped) }))
      .filter((r) => !r.within.length),
  }));
  const movements = [...new Set(rows.flatMap((r) => [...r.times.keys(), ...r.used.keys()]))];
  // Rounds line up by number only where there is one run of them.
  const runs = rows.every((r) => r.rounds.every((x, i) => x.round === i + 1 && x.name === r.rounds[0].name));
  const rounds = runs ? Math.max(0, ...rows.map((r) => r.rounds.length)) : 0;
  return {
    movements,
    rounds: rounds > 1 ? Array.from({ length: rounds }, (_, i) => i + 1) : [],
    word: rows.find((r) => r.rounds.length)?.rounds[0].name ?? 'round',
    rows: rows.map((r) => ({
      ...r,
      movements: movements.map((name) => ({ used: r.used.get(name) ?? '', ...(r.times.get(name) ?? { seconds: null, about: 0, shared: false, skipped: false }) })),
    })),
  };
}
