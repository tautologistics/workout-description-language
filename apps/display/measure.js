/**
 * What a session measured, as the fields of a result record. The board writes its own
 * with this, and a session that came from a watch is written with it too, on a page
 * with no board. Pure, like `session.js`: `core` is what the caller has of the core.
 */
import { cueOn } from './stats.js';
import { roundsClosed, stay, timesOf } from './session.js';

/**
 * When the session began, in local time: `2026-12-27 18:05`.
 *
 * `toISOString` is the obvious call and it is the wrong one: it converts to UTC,
 * so a session at nine in the evening west of Greenwich is stamped tomorrow. This
 * cost a day in `generate` once already.
 */
function stamp(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * What the board is *entitled* to claim it measured.
 *
 * It held a clock and it counted passes, and that is the whole of what it knows.
 * A workout scored by time gets its time; one scored by rounds gets the passes
 * of the section that repeats. Everything else — a load, a tiebreak, the reps in
 * the last partial round — is a fact about the athlete that no clock observed,
 * so the board says it could not and leaves the line to be typed. Writing a
 * plausible number there would be the board making something up about somebody's
 * training, which is the one thing a log must never do.
 */
function scoreOf({ marks, end, total, timeUp }, { cues, cycles }, declared, clockText) {
  const primary = declared ?? '';
  const skipped = marks.some((m) => m.skipped && cues[m.cue].kind === 'step');
  if (/time/.test(primary) || !primary) {
    return { score: clockText(total), note: timeUp ? 'The cap ended this one, so it is not a finishing time.'
      : !end ? 'Not finished yet, so this is the time so far.'
      : skipped ? 'Some of the workout was skipped, so this is not a time for all of it.'
      : primary ? undefined
      : 'This workout says nothing about scoring, so this is the time it took.' };
  }
  if (/^rounds/.test(primary)) {
    // A pass of a section that comes round again is counted as it closes. A
    // workout with no such section has none, and there the rounds are the times
    // the cursor came back to a line it had been on.
    const [only] = cycles;
    const passes = !only ? roundsClosed(marks, cues, end?.how === 'done') : stay(only, marks)?.lap ?? 0;
    return {
      score: String(passes),
      note: primary === 'rounds + reps'
        ? `${passes} full round${passes === 1 ? '' : 's'}. If you were partway through another, add its reps, like ${passes} + 12.`
        : undefined,
    };
  }
  return { note: `This workout is scored by ${primary}, which the clock cannot see.` };
}

/**
 * The half of the record the board can write, and what it has to leave open.
 *
 *   session  `{ source, division, choices, rests, began, marks, end, timeUp, total, paused }`, as the board
 *            keeps it. `marks` is empty before the start
 *   laid     the workout as it was done: `{ workout, cues, cycles, levels }`
 */
export function measuredOf(session, { workout, cues, cycles, levels }, { clockText, declaredScore, WDL_VERSION }) {
  const { source, division, choices = [], rests = [], began, marks, end, total, paused } = session;
  const scoredBy = declaredScore(workout);
  const { score, note } = marks.length ? scoreOf(session, { cues, cycles }, scoredBy, clockText) : {};
  const { cue: last, lap } = marks[marks.length - 1] ?? {};
  return {
    note,
    scoredBy,
    // Where a workout scored in rounds and reps was left, for the reps to be asked by.
    partway: scoredBy === 'rounds + reps' && end && cycles.some((c) => last >= c.from && last < (c.to ?? cues.length))
      ? { rounds: score, at: cueOn(cues[last], lap).work } : undefined,
    fields: {
      workout: workout?.directives?.id,
      date: began && stamp(new Date(began)),
      division: division || undefined,
      choices,
      rests,
      score,
      times: marks.length ? timesOf({ marks, end: end ?? { at: total, how: 'cut' }, cues, levels }) : [],
      paused: Math.round(paused) || undefined,
      wdl: WDL_VERSION,
      snapshot: source.replace(/\n+$/, ''),
    },
  };
}
