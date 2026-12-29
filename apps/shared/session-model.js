/**
 * What the sessions page knows, without the page: which sessions are of the same
 * workout, and how that workout went each time. Pure, and handed what the core
 * made of each record, so `packages/core/test/sessions.test.ts` can run it.
 */
import { board, toEntries, writeView } from './browse-model.js';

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
 * What was done in a session, in order: which cue, and which time round.
 *
 * The record names each movement and the rounds it was in, and not the line it came
 * from, so it is walked beside the workout: each one is the next cue that reads the
 * same in the same rounds. What was never reached comes last, as on the board.
 *
 *   cues    of the workout, from `run`
 *   levels  the rounds each cue is in, from `levels` in `../display/stats.js`
 *   times   of the record
 */
export function cuesDone(cues, levels, times) {
  const done = [];
  let at = 0;
  for (const { text, rounds } of times.flatMap((t) => t.work)) {
    if (text === 'rest') continue;
    const inner = rounds[rounds.length - 1]?.round ?? 1;
    const reads = (i) => cues[i].kind === 'step' && (cues[i].workAt ? cues[i].workAt(inner) : cues[i].work) === text
      && levels[i].length === rounds.length
      && levels[i].every((l, k) => l.word.toLowerCase() === rounds[k].word && l.of === rounds[k].of && (l.loops || l.round === rounds[k].round));
    const next = cues.map((_, k) => (at + k) % cues.length).find(reads);
    if (next === undefined) continue;
    // Which pass of a section that comes round again is the number of its round.
    done.push({ cue: next, lap: (rounds[levels[next].findIndex((l) => l.loops)]?.round ?? 1) - 1 });
    at = next + 1;
  }
  const met = new Set(done.map((d) => d.cue));
  return [...done, ...cues.flatMap((_, i) => (met.has(i) ? [] : [{ cue: i, lap: 0 }]))];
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

const began = (x) => Date.parse(String(x.at).replace(' ', 'T')) || 0;
export const newestFirst = (a, b) => began(b) - began(a) || (a.sessionId < b.sessionId ? 1 : -1);

/**
 * How long each movement took over the whole session. Where part of it was only
 * timed together with others, `shared` says the seconds are not all of it, and
 * `skipped` that the board was moved past it every time.
 */
function perMovement(data) {
  const out = new Map();
  for (const m of data.movements) {
    if (m.kind === 'rest') continue;
    const e = out.get(m.movement) ?? { seconds: 0, shared: false, skipped: true };
    if (!m.skipped) e.skipped = false;
    if (m.together && !m.skipped) e.shared = true;
    e.seconds += m.seconds ?? 0;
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
      movements: movements.map((name) => ({ used: r.used.get(name) ?? '', ...(r.times.get(name) ?? { seconds: null, shared: false, skipped: false }) })),
    })),
  };
}
