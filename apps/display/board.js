/**
 * The board: a workout as written, with a marker for where you are.
 *
 * All the thinking is in @wdl/core — parse, compile, run. This file holds the
 * two things a browser adds and the core deliberately does not: a clock, and a
 * position in the cue list. Keeping those out of the core is what lets the same
 * run script drive a screen, a watch and a test.
 *
 * The board renders the *source text*, line for line. It would be easier to
 * render the cue list, and it would be wrong: the point of the format is that
 * what you wrote is what you read, and a display that regenerates the workout
 * into its own layout is quietly asserting the text was not good enough.
 *
 * Since 2026-08-23 it holds a fourth: **what happened**. A result is the record
 * of one execution, and the board is the only thing in this project that can
 * write one — it held the clock and it held the cursor, which is exactly the
 * pair the core deliberately does not have. Every move of the cursor leaves a mark
 * (`session.js`), the marks are the record's times, and `record-panel.js` shows
 * them before you keep them, because a claim about your session should be
 * readable by you first.
 *
 * Since 2026-08-20 it holds a third such thing: which **division** is being
 * read. That is not something the core lacks — `resolve()` is core — but the
 * *choosing* is a reader's act, like the clock and the cursor, and like them it
 * never touches the file. The rows go on saying what everyone does; the bar says
 * what you do.
 */

import { parse } from '../../build/web/core/parse.js';
import { compile } from '../../build/web/core/timeline.js';
import { NOT_ACTED_ON, validate } from '../../build/web/core/validate.js';
import { divisions, resolve } from '../../build/web/core/variants.js';
import { asPicked, choicesOf, picksOf, unmatched } from '../../build/web/core/choices.js';
import { clockText, declaredScore, parseResult } from '../../build/web/core/result.js';
import { movementRecords, weightRows } from '../../build/web/core/weights.js';
import { provide, has } from '../../build/web/core/env.js';
import { exposures, musclesFor } from '../../build/web/core/muscles.js';
import { mountBody, paintBody, aggregateStates, highlightStates, attachZoom } from '../shared/body-map.js';
import {
  currentUser, refreshAuth, getByAnyId as pbGetByAnyId, linkKey, needWatch, boardUrl,
} from '../shared/pocketbase.js';
import { stepsDone, titleOf, whatWas, workoutLink } from '../shared/session-model.js';
import { markOf } from '../shared/edit-history.js';
import { copyLink } from '../shared/copy-link.js';
import { LIBRARIES } from '../shared/libraries.js';
import { askReport } from '../shared/report.js';
import { WATCH_APP_FOR, appFor } from '../shared/watch-app.js';
import { choiceRows, layOut, stepsOf } from './choices.js';
import { rowOf, rowsOf } from './rows.js';
import { cueOn, onPass, roundClock, slots } from './stats.js';
import { measuredOf } from './measure.js';
import { couldBe, doubled, MEANT_BEFORE, soon, startsBy, stay, timed, trail, visits } from './session.js';
import { canSkip, placeOf, skipFrom, skipRows } from './skip.js';
import { keep } from './keep.js';
import { recordPanel } from './record-panel.js';
import { account } from './account.js';
import { awake } from './awake.js';
import { clock } from './clock.js';
import { countdown } from './countdown.js';
import { phone as onPhone } from './phone.js';
import { editText } from './edit-text.js';
import { sessionFrom } from './watch.js';
import { toWatch } from './to-watch.js';
import * as core from './core.js';

// The core is handed its data; it reads no files itself. On Node that is
// packages/core/node.ts, here it is a fetch.
const GRAMMAR = '../../spec/grammar.ohm';
const REGISTRY = '../../registry/movements.json';
const CANONICAL = '../../registry/movements.canonical.json';
const MUSCLES = '../../registry/muscles.json';

// The grammar first, and awaited: `parse` is that file, so unlike the registry
// below — which only takes the validation hints with it — a board without it is
// not a degraded board, it is no board. Say so on the screen rather than leaving
// a Start button that does nothing.
try {
  const source = await fetch(new URL(GRAMMAR, location.href))
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${r.status} ${r.statusText}`))));
  provide({ grammar: () => source });
} catch (e) {
  document.body.textContent = `Cannot read ${GRAMMAR} — the parser is that file. ${e.message}`;
  throw e;
}

const el = (id) => document.getElementById(id);
const bar = el('bar');
const meta = el('meta');
const titleLine = document.createElement('span');
titleLine.className = 'title';
const boardLink = copyLink(titleLine);
/** To the saved workout's own page. In a tab of its own, because there may be a clock running here. */
const pageLink = document.createElement('a');
Object.assign(pageLink, { className: 'page', target: '_blank', rel: 'noopener', textContent: 'Workout page ↗' });
const board = el('board');
const controls = el('controls');
const problems = el('problems');
const picker = el('division');
const pickerRow = el('division-pick');
const bodyEl = attachZoom(mountBody(el('bodymap')));
const AGG_COLOR = '#5b8dd9';
// The same yellow the current cue is marked with elsewhere on the board —
// "what you are doing right now" reads as one colour throughout.
const HI_COLOR = 'var(--now)';

const SAMPLES = {
  Fran: '# Fran\nfor time:\n  21-15-9:\n    - Thruster @ 95lb\n    - Pull-Up\n',
  Cindy: '# Cindy\nAMRAP 20min:\n  - 5 Pull-Up\n  - 10 Push-Up\n  - 15 Air Squat\n',
  '5×5': '# Back squat\n5 sets:\n  - 5 Back Squat @ 225lb\n  rest 3min\n',
  Intervals: '# Threshold\n6 rounds:\n  - 3min Row @ 90% FTP\n  rest 90s\n',
  // A section that repeats inside one that does not: the run and the row happen
  // once, the middle comes round until its own clock stops it.
  'Buy-in': '# Buy-in\nfor time:\n  - 800m Run\n  AMRAP 10min:\n'
    + '    - 10 Kettlebell Swing @ 53lb\n    - 10 Box Jump\n  - 800m Run\n',
};

/** Everything that changes as the workout runs. */
const state = {
  source: '',
  workout: undefined, // the file as parsed. Kept so that choosing a division can
                      // re-cue without reparsing, and so the picker knows what
                      // this workout offers.
  division: '',       // '' is "as written" — every division at once, which is
                      // what the file says and what a whiteboard shows.
  done: undefined,    // the workout as the division does it, its choices still open
  picks: new Map(),   // which movement was picked where it says `Run or Row`: see `choices.ts`
  said: [],           // what in the record's `choices:` the workout doesn't know
  rests: [],          // the lengths given for rests it leaves open, as the record has them. Given before the start, and then they stay
  clock: undefined,   // the clock of the step a pick was changed on, until it is left
  begun: undefined,   // the picks the session began with, which its marks go by
  errors: [],
  lines: [],
  laid: [],           // every cue, for every pass of a section
  cues: [],           // and as they are on this pass of it
  cycles: [],
  levels: [],        // the rounds each cue is in, from `levels()`
  passes: undefined, // rounds of the one section that repeats, once it is over
  cap: undefined,    // seconds, when a cap bounds the whole workout
  timeUp: false,     // the cap ran out; the cursor stopped where it stood
  exposures: [],
  at: -1,            // -1 is "not started"
  lead: undefined,   // ms, when the countdown after Start is out, while there is one
  led: false,        // this session began with one
  startedAt: 0,      // ms, for the whole workout
  cueStartedAt: 0,   // ms, for the current cue
  running: false,
  lap: 0,            // completed passes of the section the cursor is in
  id: '',            // this session, to tell it from another tab's
  began: undefined,  // when Start was pressed, by the wall clock
  end: undefined,    // `{ at, how, pressed }` once it is over; see `timesOf`. `pressed`:
                     // by a press, with the clock going
  unended: undefined, // the end that Back took away, in case Back was the slip
  paused: 0,         // seconds the clock stood still
  pausedAt: undefined, // ms, by the wall clock, while it does
};

/**
 * The section the cursor is inside, when one comes round again.
 *
 * `run` reports these as cue ranges. A workout that is entirely an AMRAP has one
 * covering every cue; a buy-in around one has a cycle covering only the middle,
 * and that difference is the whole of why the board cannot simply loop the cue
 * list — the run before it and the row after it happen once.
 */
const cycleAt = (i) => state.cycles.find((c) => i >= c.from && i < endOf(c));
const endOf = (c) => c.to ?? state.cues.length;

/** The rounds a cue is in, on the pass of the section the board has reached. */
const roundsAt = (i) => onPass(state.levels[i], state.lap);

/** Milliseconds, for every clock here. It goes on while the phone sleeps. */
const now = clock();

/** The countdown after Start, as chosen on this device. */
const before = countdown();
const leading = () => state.lead !== undefined;

/** The cue to show: during the countdown that is the first one, though the session is not on it yet. */
const facing = () => (leading() ? 0 : state.at);

/** Every move of the cursor, and when: what the record is made from. */
const log = trail((i) => state.cues[i]);

/** What starts the clock of the cue it is on, while that has not happened: see `startsBy`. */
const awaits = () => (log.last?.cue === state.at ? log.last.starts : undefined);

/** The board stands at a timed movement, and its clock waits for a press. */
const holding = () => awaits() === 'press';

/** Seconds on this cue's own clock. */
const onCue = () => (awaits() !== undefined ? 0
  : state.running ? (now() - state.cueStartedAt) / 1000 : state.heldCue ?? 0);

/** Seconds spent in each round, on the workout's clock. */
const inRounds = roundClock();

// --- rendering --------------------------------------------------------------

// A zero-indent `@key` line, matched the way core's `tryDirective` selects one.
// Only consulted inside the top-of-file preamble run (`preambleEnd`), so a
// `@ 40kg` load fragment deeper in an indented body is never in scope.
const DIRECTIVE_LINE = /^@[A-Za-z][\w-]*(?:\s|$)/;

/**
 * One past the top-of-file metadata run: a leading stretch of blank, `//`,
 * `@key …` and `# title` lines. The first line that is none of those opens the
 * workout body, and everything from there down renders untouched — same rows,
 * same blank/comment handling, same cue-line numbers. Confining the directive
 * match to this run is what keeps a mid-body `@`-fragment safe.
 */
function preambleEnd(lines) {
  let i = 0;
  while (i < lines.length) {
    const t = lines[i].trim();
    if (t === '' || t.startsWith('//') || t.startsWith('#') || DIRECTIVE_LINE.test(t)) i++;
    else break;
  }
  return i;
}

/**
 * Draw the source, one row per line, and one for a rest that is said on an exercise's (`rowsOf`).
 *
 * Rows are built once and kept; moving the marker only changes class names.
 * Rebuilding the board every tick would make the text flicker on a big screen
 * and would lose the scroll position, which matters on a long workout.
 */
function draw() {
  board.innerHTML = '';
  const preEnd = preambleEnd(state.lines);
  const on = new Set(state.cues.map(rowOf));
  state.rows = rowsOf(state.lines, state.laid).map(({ id, line, text, rest }) => {
    const row = document.createElement('div');
    row.className = rest ? 'row rest' : 'row';
    if (!text.trim()) row.classList.add('blank');
    else if (text.trimStart().startsWith('//')) row.classList.add('comment');
    // A `@key` line — or the `# title` — in the top-of-file metadata run is not
    // workout content. The row is still built, and hidden via `.preamble`. `@id` / `@tags` / the title resurface in the `#meta` strip.
    else if (line <= preEnd && (DIRECTIVE_LINE.test(text.trim()) || text.trim().startsWith('#'))) {
      row.classList.add('preamble');
    }
    row.dataset.row = id;
    // For a phone, where a line that wraps is hung from its own indent, and a line
    // no step points at stands back.
    row.style.setProperty('--in', text.length - text.trimStart().length);
    row.classList.toggle('head', !on.has(id));
    const mark = document.createElement('span');
    mark.className = 'mark';
    mark.textContent = '▸';
    const body = document.createElement('span');
    body.className = 'text';
    body.textContent = text || ' ';
    row.append(mark, body);
    board.append(row);
    return row;
  });
}

/**
 * The `# title`, `@id` and `@tags` in the header chrome — the metadata worth
 * seeing at a glance, lifted out of the board rows where `draw()` now hides
 * them. The title leads, prominent; a bare `@id` shows verbatim, but with a
 * title beside it, small and parenthesised (`Fran (crossfit:fran)`); `@tags`
 * split on comma into chips, mirroring the builder's metadata block in a
 * lighter weight. Shown only when the workout sets at least one of the three —
 * a file with none gets no strip at all. A saved one has the way to its page there.
 */
function renderMeta() {
  const w = state.workout;
  const title = (w?.title ?? '').trim();
  const d = w?.directives ?? {};
  const id = d.id;
  const tags = d.tags ? d.tags.split(',').map((t) => t.trim()).filter(Boolean) : [];
  meta.innerHTML = '';
  if (!title && !id && !tags.length && !saved) { meta.hidden = true; return; }
  meta.hidden = false;
  if (title) {
    titleLine.textContent = title;
    meta.append(boardLink.box);
  }
  if (id) {
    const span = document.createElement('span');
    span.className = 'id';
    span.textContent = title ? `(${id})` : id;
    meta.append(span);
  }
  if (saved) {
    pageLink.href = workoutLink(saved.rec, saved.key).href;
    meta.append(pageLink);
  }
  if (tags.length) {
    const chips = document.createElement('span');
    chips.className = 'chips';
    for (const tag of tags) {
      const chip = document.createElement('span');
      chip.className = 'chip';
      chip.textContent = tag;
      chips.append(chip);
    }
    meta.append(chips);
  }
}

/** From Start until it is paused or over, the countdown and rests included. */
const stayAwake = awake({ wanted: () => state.running || leading(), refused: (is) => { el('sleeps').hidden = el('pad-sleeps').hidden = !is; } });

function paint() {
  stayAwake();
  const lead = leading();
  document.body.classList.toggle('leading', lead);
  const cue = state.cues[facing()];
  const cycle = cycleAt(facing());
  const nowRow = cue && rowOf(cue);

  // A line is spent when nothing still to come points at it — not merely when
  // it has been passed once. In `21-15-9` the pull-up is behind you three times
  // and finished only the last, and dimming it after the first round would tell
  // you the workout is nearly over when a third of it is left.
  // Inside a section that repeats, "still to come" starts at the top of that
  // section rather than at the cursor: the cue you just finished comes round
  // again. Nothing in the section is ever spent, and everything before it —
  // the buy-in — still is.
  // Only lines a cue points at are candidates: a block header or a title is
  // never "done", it is context, and dimming it would empty the board.
  const spent = new Set(state.cues.map(rowOf));
  const ahead = Math.max(0, cycle ? Math.min(facing(), cycle.from) : facing());
  for (let i = ahead; i < state.cues.length; i++) spent.delete(rowOf(state.cues[i]));

  for (const row of state.rows ?? []) {
    const id = row.dataset.row;
    row.classList.toggle('now', id === nowRow);
    row.classList.toggle('done', id !== nowRow && spent.has(id));
  }
  if (nowRow !== undefined) {
    const row = state.rows?.find((r) => r.dataset.row === nowRow);
    if (row && !phone.on) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    // `8..1` on the line, and which of them it is now. A phone says so beside it.
    if (row && cue.kind === 'step' && /\d\.\.\d/.test(row.textContent)) row.dataset.count = /^[\d.]*/.exec(cue.label)[0];
  }

  // Three states, and "finished" is not the same as "not started": a board that
  // says Ready when you have just done the last rep is telling you nothing
  // happened.
  const finished = state.cues.length > 0 && state.at >= state.cues.length;
  // The cap ran out. Distinct from `finished`: the cursor is still on a real
  // cue, mid-workout, and the label says so rather than claiming "Done" —
  // "Done" would say the athlete reached the last cue, which capping out never
  // certifies.
  const timeUp = state.timeUp;
  el('now-label').textContent = cue ? cue.label : finished ? 'Done' : 'Ready';
  // The division leads, and it is the one item here that never changes while
  // the workout runs. It earns the place because the label above it may name a
  // weight that differs from the line on the board below — the board says what
  // everyone does, the bar says what *you* do — and the reason for the
  // difference has to sit next to the number, not in the footer.
  // Rounds are the stats' business. Only the ones between the outermost and the
  // innermost, which have no slot of their own there, are named here.
  el('now-sub').textContent = [
    state.division,
    ...(cue ? roundsAt(facing()).slice(1, -1) : [])
      .map((l) => `${l.word.toLowerCase()} ${l.round}${l.of ? `/${l.of}` : ''}`),
    cycle ? cycle.label : '',
    lead ? 'press space to start now' : holding() && !timeUp ? 'press space to start the timer' : cue?.pacing === 'athlete' && !timeUp ? 'press space when done' : '',
    timeUp ? 'time — cap reached' : '',
    finished ? `${state.cues.length} cues` : '',
  ].filter(Boolean).join(' · ');

  // The `+` says the count is not the whole story: inside a section that repeats
  // there are more cues to come than the list has in it.
  el('position').textContent = state.cues.length
    ? `${Math.min(Math.max(0, state.at + 1), state.cues.length)} / ${state.cues.length}${cycle ? '+' : ''}`
    : '';
  // By the marks and not the cue: the second round of an AMRAP opens on cue 0 too.
  el('prev').disabled = timeUp || !(lead || state.end || log.marks.length > 1);
  el('next').disabled = !cue || timeUp;
  el('next').firstChild.data = holding() && !timeUp ? 'Start the timer ' : 'Next ';
  // A section with no clock ends when the athlete says so, and there has to be
  // something to say it with. Shown only where it means something — and once
  // the cap has ended the workout there is nothing left to leave.
  el('leave').hidden = !cycle || lead || timeUp;
  const past = skipHere();
  el('skip').hidden = !past;
  el('skip').textContent = past ? skipSays(past) : '';
  el('start').disabled = finished || timeUp;
  // Once a session has begun there is something to record, whether or not it
  // reached the end: a workout you stopped halfway still happened.
  el('record-open').hidden = state.at < 0;
  el('weights-open').textContent = state.at < 0 ? panel.name : '';
  el('weights-open').hidden = state.at >= 0 || lead || !state.cues.some((c) => c.kind === 'step');
  el('watch-send').hidden = !canSend();
  el('report').hidden = state.at >= 0 || lead || !foreign();
  el('ready-report').hidden = !foreign();
  el('countdown-pick').hidden = state.at >= 0 || lead;
  el('start').textContent = lead ? 'Cancel' : state.running ? 'Pause' : timeUp ? 'Time' : state.at < 0 ? 'Start' : 'Resume';

  // The whole workout as a constant, the current cue's movement emphasised on
  // top — the same two layers as the builder's per-movement highlight, driven
  // by the cursor instead of a hover.
  const attribution = cue?.movement && has('canonicalMovements') ? musclesFor(cue.movement) : undefined;
  paintBody(bodyEl, attribution
    ? highlightStates(state.exposures, attribution, AGG_COLOR, HI_COLOR)
    : aggregateStates(state.exposures, AGG_COLOR));
  phone.draw();
}

/** Seconds spent in the section the cursor is in, frozen while paused. */
function cycleElapsed() {
  const cycle = cycleAt(state.at);
  return cycle ? totalElapsed() - stay(cycle, log.marks).from : 0;
}

/** True when a section's own clock has run out. A section with none never has. */
function expired(cycle) {
  return cycle.window !== undefined && cycleElapsed() >= cycle.window;
}

/**
 * True when the workout's own cap has run out. A workout with none never has.
 *
 * `Run.cap` counts only on the spine (the same rule a window follows), so this
 * is the workout's own deadline rather than any one section's — a section
 * inside a capped workout can still expire first, and does, in `77-tiff.wdl`.
 */
function capExpired() {
  return state.cap !== undefined && totalElapsed() >= state.cap;
}

/**
 * Seconds left when every cue is timed: the rest of this one and all of those
 * after it. A workout with one step the athlete ends has no such number, and nor
 * has one with a section that comes round again, or one on a cadence, whose rounds
 * are as long as their interval.
 */
function timedLeft(at, elapsed) {
  if (state.cycles.length || state.levels.some((l) => l.some((x) => x.every))
    || !state.cues.every((c) => c.seconds !== undefined)) return undefined;
  return state.cues.slice(at).reduce((n, c) => n + c.seconds, 0) - elapsed;
}

/** What each slot of the stats last showed, so a tick touches only what moved. */
const shown = {};

/**
 * Put the stats on the bar. The slots are fixed elements that are filled or
 * hidden, never rebuilt, and each number keeps room for its widest reading
 * (`data-room`), so nothing moves sideways while a clock runs.
 */
function drawStats(list) {
  for (const id of ['step', 'round', 'inner', 'lap', 'total']) {
    const slot = list.find((s) => s.id === id);
    const text = JSON.stringify(slot ?? null);
    if (shown[id] === text) continue;
    shown[id] = text;
    const box = el(`stat-${id}`);
    box.hidden = !slot;
    if (!slot) continue;
    box.className = `stat${slot.tone ? ` ${slot.tone}` : ''}`;
    box.querySelector('.name').textContent = slot.label;
    const value = box.querySelector('.value');
    value.dataset.room = slot.room;
    value.querySelector('.n').textContent = slot.value;
    const of = value.querySelector('.of');
    if (of) of.textContent = slot.of ? `/${slot.of}` : '';
    box.querySelector('.note').textContent = slot.note ?? '';
  }
  // How wide the numbers are together, in ems, for a screen where they have a
  // row to themselves and the type is sized to fill it. Digits are all one width
  // here, and a colon or a slash is about half of one.
  const wide = (text) => [...text].reduce((n, c) => n + (/\d/.test(c) ? 0.66 : 0.36), 0);
  const ems = list.filter((s) => s.id !== 'step')
    .reduce((n, s) => n + Math.max(wide(s.value), wide(s.room)), 0);
  el('stats').style.setProperty('--ems', ems.toFixed(2));
}

/**
 * The clock ticks on the cue, on the round, on the section and on the workout.
 *
 * All of it is shown in one place, the stats at the right of the bar, and each
 * number keeps its slot for the whole session: the round, the time in it, and
 * the workout's clock last. `slots` in `stats.js` decides what each one holds.
 * Which clock *ends* something is decided here, outermost first.
 *
 * *Until 2026-12-27 there was one big number, the nearest deadline, and the
 * round was small text on the other side of the bar. Chris: the round, the time
 * into it and the total are what you look up for mid-workout.*
 */
function tick() {
  // Out, and maybe a while ago, on a phone that slept: the workout began when it was.
  if (leading() && now() >= state.lead) { begin(state.lead); return; }
  const cue = state.cues[state.at];
  const cycle = cycleAt(state.at);
  const elapsed = onCue();
  const total = totalElapsed();

  // Before the start the bar already shows round one with its clocks at zero, so
  // pressing Start moves nothing.
  const at = Math.max(0, state.at);
  const section = cycleAt(at);
  const list = slots({
    cue: state.cues[at],
    finished: state.cues.length > 0 && state.at >= state.cues.length,
    passes: state.passes,
    timeUp: state.timeUp,
    lead: leading() ? (state.lead - now()) / 1000 : undefined,
    rounds: roundsAt(at),
    anyRounds: state.levels.some((l) => l.length),
    at,
    cues: state.cues.length,
    step: elapsed,
    holding: holding(),
    total,
    inRound: (level) => inRounds.round(level, total),
    inBlock: (level) => inRounds.block(level, total),
    section: section?.window === undefined ? undefined
      : section.window - (cycle ? cycleElapsed() : 0),
    cap: state.cap === undefined ? undefined : state.cap - total,
    rest: timedLeft(at, elapsed),
  });
  drawStats(list);
  // What an AMRAP has in place of a number of rounds: how much of its clock is left.
  const over = section?.window ?? state.cap;
  // A movement reached before its interval begins with it, as in the record (`waited`).
  const clocked = roundsAt(at).findLast((l) => l.every);
  const into = clocked ? inRounds.block(clocked, total) - (clocked.round - 1) * clocked.every : Infinity;
  phone.tick(list, {
    step: Math.max(0, Math.min(elapsed, into)),
    left: over && Math.max(0, Math.min(
      section?.window === undefined ? Infinity : section.window - (cycle ? cycleElapsed() : 0),
      state.cap === undefined ? Infinity : state.cap - total,
    ) / over),
  });

  // The cap ends the whole workout where the cursor stands — spec §5.6 — so it
  // is checked before a section's own clock: the outermost deadline outranks
  // one that only bounds part of the work, the same way a section's clock
  // outranks a cue's.
  if (state.running && capExpired()) { capOut(); return; }
  // The clock that bounds a section ends it where you stand: an AMRAP does not
  // let you finish the round you are in. Checked before the cue's own clock
  // because it is the outer deadline — the last row of a 20-minute AMRAP does
  // not get its three minutes because it started at 19:00.
  if (state.running && cycle && expired(cycle)) { leave(); return; }

  // One that was up before its interval starts with it, and not when that was noticed.
  if (state.running && typeof awaits() === 'number' && total >= awaits()) { startCue(awaits()); return; }

  // A timed cue advances itself. That is the whole difference between a board
  // and a runtime, and it is one line because `run` already decided which cues
  // end by themselves.
  if (state.running && ranOver() !== undefined) advance(1);
}

// --- moving through the workout ---------------------------------------------

// The watch does all of this again with no phone near, in watch/garmin/source/Walk.mc. A
// change to when the board moves, or to a clock, is a change there too, and no test says so.

/**
 * Move the cursor, and start whatever clocks the move starts.
 *
 * Arriving in a section starts that section's clock. A 20-minute AMRAP between
 * a buy-in and a buy-out is on twenty minutes of its own, and they begin when
 * you reach it — not when the workout did.
 *
 * That clock is read off the marks (`stay`), like the rounds'. So Back over the
 * end of a section finds its clock still going, as if it had not been left, and
 * Back over the start gives the seconds to the work before it: the section begins
 * when it is really reached, with all of its time. *Until 2026-12-28 it kept what
 * it had taken, so a tap ten seconds early cost an AMRAP ten seconds.*
 */
function goTo(index, by, at = totalElapsed()) {
  if (cycleAt(index) !== cycleAt(state.at)) state.lap = 0;
  onThisPass();
  state.at = index;
  state.unended = undefined;
  const { cues, levels: rounds } = state;
  const marks = [...log.marks, { cue: index, lap: state.lap, at, by }];
  log.add(index, state.lap, at, by, startsBy({ marks, cues, levels: rounds }));
  arrived();
}

/** In an AMRAP the movement picked may be another one each time it comes round. */
const onThisPass = () => {
  state.cues = state.laid.map((c) => cueOn(c, state.lap));
  const { at, lap, seconds, pacing } = state.clock ?? {};
  if (at !== undefined && at === state.at && lap === state.lap) state.cues[at] = { ...state.cues[at], seconds, pacing };
};

/** The clock of the timed movement the board stands at. Pressed on a paused board, that goes on too. */
function startCue(at = totalElapsed()) {
  if (!state.running) toggle();
  log.add(state.at, state.lap, at, 'go');
  arrived();
}

/**
 * The clocks of the cue and the rounds, read off the marks, so what is on the
 * screen is what goes in the record. Going back to a timed cue (`again`) finds what
 * is left of its countdown, and starts it again only when none is. Reached by a clock
 * with none left, it ran out while the phone slept, and `tick` goes on from there.
 */
function arrived(again = false) {
  const total = totalElapsed();
  inRounds.reset();
  for (const mark of log.marks) inRounds.enter(onPass(state.levels[mark.cue], mark.lap), mark.at);
  const cue = state.cues[state.at];
  let spent = Math.max(0, total - (log.last?.at ?? total));
  if (again && timed(cue) && spent >= cue.seconds - 0.001) spent = 0;
  state.cueStartedAt = now() - spent * 1000;
  if (!state.running) state.heldCue = spent;
  paint();
  tick();
  persist();
}

/**
 * The session is over: the last movement was done, or it was cut off partway.
 * The cursor goes past the end, except where a cap stopped it — a cap did not
 * certify the athlete reached the end of what was written, only that the clock
 * did (spec §5.6), so there it stays where it stands.
 */
function over(how, at, { past = true, pressed = false } = {}) {
  // An AMRAP's answer is how many rounds went round, so the bar goes on saying
  // it. Only where one section repeats: two would be two answers.
  const [only, another] = state.cycles;
  if (past) {
    state.passes = !only || another ? undefined : stay(only, log.marks)?.lap;
    state.at = state.cues.length;
  }
  state.end = { at, how, pressed: pressed && state.running };
  state.unended = undefined;
  if (state.running) hold();
  state.running = false;
  state.pausedAt ??= Date.now();
  state.heldTotal = at;
  paint();
  tick();
  persist();
  // The record is what the session was for; it should not need finding.
  if (at > 0) panel.open();
}

/** The cap ran out: the workout ends where the cursor stands, at the cap and not when it was noticed. */
function capOut() {
  state.timeUp = true;
  over('cut', state.cap, { past: false });
}

/**
 * Step out of a section that repeats — its clock ran out, or the athlete is
 * done. It leaves from wherever the cursor stands: an AMRAP does not owe you
 * the rest of the round you were in.
 */
function leave() {
  const cycle = cycleAt(state.at);
  if (!cycle) return;
  const late = cycle.window === undefined ? 0 : Math.max(0, cycleElapsed() - cycle.window);
  const at = totalElapsed() - late;
  const to = endOf(cycle);
  if (to >= state.cues.length) over('cut', at, { pressed: !expired(cycle) }); else goTo(to, 'cut', at);
}

function advance(by) {
  if (by < 0) { back(); return; }
  if (leading()) { begin(); return; }
  // Before Start there is no session to move: one made here had no date and no id.
  if (state.end || state.at < 0) return;
  if (holding()) { if (!tooSoon()) startCue(); return; }
  // A timed cue that ran out ended when its time did, not at the tick that noticed:
  // so a long set of intervals does not drift, and a phone that slept catches up.
  const late = ranOver();
  const how = late === undefined ? 'press' : 'clock';
  if (how === 'press' && tooSoon()) return;
  const at = totalElapsed() - (late ?? 0);
  const cycle = cycleAt(state.at);
  const next = state.at + 1;
  // A section comes round again at its *own* end, not the workout's. The AMRAP
  // between a buy-in and a buy-out returns to the top of the AMRAP; the run
  // before it stays behind you and the row after it waits its turn. Once the
  // section's clock is up it is over, and falling through ends it.
  if (cycle && next >= endOf(cycle) && !expired(cycle)) {
    state.lap++;
    goTo(cycle.from, how, at);
    return;
  }
  if (next < state.cues.length) { goTo(next, how, at); return; }
  // Finished, Back by mistake, and finished again: it ended when it first did.
  const was = state.unended;
  const { cue, at: began } = log.last;
  const slip = was?.how === 'done' && soon(at - was.touched) && couldBe(state.cues[cue], was.at - began);
  over('done', slip ? was.at : at, { pressed: how === 'press' });
}

const standing = () => ({ cues: state.laid, cycles: state.cycles, levels: state.levels });
/** What the button would skip now: the rest of this round, or the one that comes after this rest. */
const skipHere = () => (state.at < 0 || state.end || leading() ? undefined : skipFrom(standing(), state.at));
const skipSays = ({ name }) => `Skip ${name || 'this'}`;

let skippedAt = -Infinity;
/** It isn't going to be done. The marker goes on to what comes after it, and Back takes the whole of it back. */
function skip() {
  const past = skipHere();
  // The second half of a double press would skip one that nobody meant.
  if (!past || now() - skippedAt < MEANT_BEFORE * 1000) return;
  skippedAt = now();
  const at = totalElapsed();
  const cues = Array.from({ length: past.to - state.at - 1 }, (_, i) => state.at + 1 + i);
  log.skip(cues, state.lap, at);
  const over_ = cues.length;
  if (past.to >= state.cues.length) { over('done', at, { pressed: true }); state.end.over = over_; persist(); return; }
  state.at = past.to - 1;
  goTo(past.to, 'press', at);
  log.note({ over: over_ });
  persist();
}

/**
 * The countdown ran out under the finger, or the press was a double one. Nobody has
 * done a movement yet, or got to where the next one is, and the second half of a
 * double press would skip a hold or start it with nobody there.
 */
const tooSoon = () => {
  const { at, by } = log.last;
  return state.running && totalElapsed() - at < MEANT_BEFORE
    && (holding() || by === 'go' || (by === 'start' && state.led));
};

/** Seconds since this cue's own clock ran out, where it has one that did. */
const ranOver = () => {
  const cue = state.cues[state.at];
  if (!timed(cue) || awaits() !== undefined) return undefined;
  const spent = onCue();
  return spent >= cue.seconds ? spent - cue.seconds : undefined;
};

/** Seconds after the finish that Back still means the press was a slip, and not a look at the last step. */
const STILL_GOING = 60;

/**
 * Take the last move back, as if it had not been made: over the end of a round
 * of an AMRAP too, and out of the finish.
 *
 * A finish pressed too soon stopped a clock that should have gone on, so Back
 * soon after it goes on with the seconds since counted. Later, or where a clock
 * made the finish, the time stands where it stopped until Resume.
 */
function back() {
  if (leading()) { callOff(); return; }
  if (state.timeUp || state.at < 0) return;
  const { end } = state;
  if (!end && !log.undo(totalElapsed())) return;
  state.end = undefined;
  state.unended = undefined;
  if (end?.over !== undefined) log.unskip(end.over);
  // A hold that was over waits to be started again: doing it over needs getting there too.
  const [arrival, go] = log.marks.slice(-2);
  if (go?.by === 'go' && arrival.starts === 'press' && totalElapsed() - go.at >= state.cues[go.cue].seconds - 0.001) log.undo(totalElapsed());
  const { cue, lap } = log.last;
  Object.assign(state, { at: cue, lap, passes: undefined });
  onThisPass();
  if (end) {
    const since = (Date.now() - state.pausedAt) / 1000;
    if (end.pressed && since < STILL_GOING) {
      state.running = true;
      state.pausedAt = undefined;
      state.startedAt = now() - (end.at + since) * 1000;
      panel.close();
    }
    state.unended = { ...end, touched: totalElapsed() };
  }
  arrived(true);
}

/** Freeze the clocks where they are, so pausing does not lose the count. */
function hold() {
  state.heldCue = (now() - state.cueStartedAt) / 1000;
  state.heldTotal = (now() - state.startedAt) / 1000;
}

function resume() {
  state.cueStartedAt = now() - (state.heldCue ?? 0) * 1000;
  state.startedAt = now() - (state.heldTotal ?? 0) * 1000;
}

/** Start, Cancel, Pause or Resume, whichever the button says. */
function toggle() {
  if (!state.cues.length || state.end) return;
  if (leading()) { callOff(); return; }
  if (state.at < 0) { start(); return; }
  said();
  state.running = !state.running;
  if (state.running) {
    if (state.pausedAt) state.paused += (Date.now() - state.pausedAt) / 1000;
    state.pausedAt = undefined;
    resume();
  } else {
    hold();
    state.pausedAt = Date.now();
  }
  paint();
  tick();
  persist();
}

/** Start was pressed: count down first, unless that is turned off. */
function start() {
  panel.close();
  if (!before.seconds) { begin(); return; }
  // The end is a moment on the clock and not a number of ticks, so a page that is
  // out of sight, where ticks come late, is not late itself.
  state.lead = now() + before.seconds * 1000;
  paint();
  tick();
}

/** The countdown is not wanted after all. No session has begun, so there is nothing to put away. */
function callOff() {
  state.lead = undefined;
  paint();
  tick();
}

/** The session begins, at a moment that may be a little behind: every time in the record counts from it. */
function begin(at = now()) {
  state.led = leading();
  state.lead = undefined;
  said();
  state.began = new Date(Date.now() - (now() - at));
  state.id = `${state.began.getTime()}-${Math.random().toString(36).slice(2, 8)}`;
  state.running = true;
  state.startedAt = at;
  state.begun = new Map(state.picks);
  // Through `goTo` so that a workout which opens with a section — an AMRAP with
  // nothing before it — starts that section's clock too.
  goTo(0, 'start', 0);
}

/** Back to the start. Picks and weights for a session that never began stay set. */
function reset() {
  if (state.at >= 0) {
    panel.clear();
    saver.clear();
    state.picks = new Map();
    state.rests = [];
    state.begun = undefined;
    state.clock = undefined;
    state.said = [];
    lay();
    draw();
  }
  inRounds.reset();
  log.clear();
  state.at = -1;
  state.lead = undefined;
  state.led = false;
  state.lap = 0;
  state.passes = undefined;
  state.running = false;
  state.timeUp = false;
  state.heldCue = 0;
  state.heldTotal = 0;
  state.began = undefined;
  state.end = undefined;
  state.unended = undefined;
  state.paused = 0;
  state.pausedAt = undefined;
  paint();
  tick();
}

/**
 * The weights come up by themselves when a workout is put on the board, since a
 * session nobody was reminded to give them to has none (Chris, 2026-12-29). Never
 * once it has begun: a session picked up after a reload was asked already. Nor for the
 * workout the front page opened, where Start is the first thing to see (`firstLook`).
 */
const askWeights = () => { if (state.workout && state.at < 0 && !leading() && !editor.isOpen && state.source !== firstLook) panel.ask(); };

/** Reset, by the person. The session is put away first, because this is one stray press from an hour's work. */
function startOver() {
  if (leading()) { callOff(); return; }
  const was = state.at >= 0 && totalElapsed() >= 1 ? snapshot() : null;
  if (was) keep.putAway(was);
  reset();
  firstLook = null;
  if (was) offerKept(was, `The session you had, ${clockText(was.total)}, is put away.`, 'Bring it back');
  else said();
  askWeights();
}

// --- keeping the session through a reload -------------------------------------

/** Everything needed to stand where this session stands. */
const snapshot = () => ({
  v: 1,
  id: state.id,
  source: state.source,
  division: state.division,
  savedAt: Date.now(),
  began: state.began?.getTime(),
  at: state.at,
  lap: state.lap,
  passes: state.passes,
  end: state.end,
  timeUp: state.timeUp,
  running: state.running,
  total: totalElapsed(),
  cue: onCue(),
  marks: log.marks,
  begun: [...state.begun ?? []],
  clock: state.clock,
  paused: state.paused,
  pausedAt: state.pausedAt,
  record: panel.dump(),
  account: saver.dump(),
});

let persistedAt = 0;
function persist() {
  if (state.at < 0 || !state.id) return false;
  persistedAt = now();
  return keep.save(snapshot());
}

/**
 * Stand where a kept session stood. The clock is held at the last second it was
 * seen, since nobody was there to say what happened after, and the gap counts as
 * a pause. `reset` has run, and the workout it belongs to is loaded.
 */
function restore(kept) {
  panel.clear();
  state.id = kept.id;
  state.began = new Date(kept.began);
  const was = parseResult(kept.record ?? '');
  state.rests = was.rests;
  read(was.choices);
  state.begun = new Map(kept.begun ?? state.picks);
  state.lap = kept.lap;
  lay();
  draw();
  // Kept by an older version, which may have read a step more into the same text: a dashed rest came
  // after the last round too. What was done there joins what came before it.
  const last = state.laid.length - 1;
  for (const { cue, lap, at, by, starts, ...more } of kept.marks.filter((m) => m.cue <= last)) { log.add(cue, lap, at, by, starts); log.note(more); }
  Object.assign(state, {
    at: Math.min(kept.at, kept.end ? last + 1 : last), lap: kept.lap, passes: kept.passes, end: kept.end, timeUp: kept.timeUp, running: false,
    heldTotal: kept.total, heldCue: kept.cue, paused: kept.paused,
    pausedAt: kept.pausedAt ?? kept.savedAt, clock: kept.clock,
  });
  onThisPass();
  inRounds.reset();
  for (const mark of log.marks) inRounds.enter(onPass(state.levels[mark.cue], mark.lap), mark.at);
  panel.restore(kept.record);
  correct(kept);
  paint();
  tick();
  persist();
}

/** A session changed on the sessions page. Of a corrected one: all of it once it is over, and what was typed while it is not. */
function correct(kept) {
  if (kept.corrected) (state.end ? panel.restore : panel.take)(kept.corrected);
  saver.restore(kept.account);
}

/** The same for one that was on the board meanwhile, in another tab or behind this one's Back. */
function lookForChange() {
  const kept = state.id && keep.changed(state.id);
  if (!kept) return;
  correct(kept);
  if (panel.isOpen) panel.open();
  persist();
}

/** One line about a session that is not on the board, or was picked up, with what can be done about it. */
function said(text = '', action, run) {
  el('kept').hidden = !text;
  el('kept-text').textContent = text;
  el('kept-open').hidden = !action;
  el('kept-open').textContent = action ?? '';
  el('kept-open').onclick = run ?? null;
}

let offered;  // the id of the last one offered here
const offerKept = (was, text, action) => (offered = was.id, said(text, action, () => {
  const kept = keep.latest(was);
  if (state.at >= 0) keep.putAway(snapshot());
  if (kept.source === state.source) { if (kept.division !== state.division) chooseDivision(kept.division); reset(); }
  else load(kept.source, kept.division, true, false);
  restore(kept);
  said();
}));

/** What this session put away, for as long as someone may still want it. */
function offerAside() {
  const was = keep.aside(state.id);
  if (was) offerKept(was, `The session you had on this device, at ${clockText(was.total)}, is put away.`, 'Bring it back');
}

// --- the record -------------------------------------------------------------

/** Seconds on the workout clock, whether it is running or held. */
const totalElapsed = () =>
  (state.running ? (now() - state.startedAt) / 1000 : state.heldTotal ?? 0);

/** The half of the record the board can write, and what it has to leave open. */
const measured = () => measuredOf({
  ...state, choices: state.done ? choicesOf(state.done, state.picks, state.said, byName) : [], marks: log.marks, total: totalElapsed(),
}, { ...state, cues: state.laid }, core);

let records = movementRecords();

/**
 * Every time a movement comes round: the cues, and for a section that repeats
 * the passes made of it, since nobody knows how many until they are.
 */
const steps = () => stepsOf({ ...state, cues: state.laid }, state.cycles.length ? visits(log.marks) : [], state.picks);

/** Where the workout says `Run or Row`: what there is to pick, and what was. */
const choices = () => (state.done ? choiceRows(state.done, state.picks, {
  begun: state.begun, laps: Math.max(0, ...log.marks.map((m) => m.lap)) + 1,
}, core) : []);

/** A name as the record reads it, so `Rower` is the `Row` that was offered. */
const byName = (name) => core.movementKey(name, (n) => records(n));

/** What a record says was picked. */
function read(choices) {
  // What the workout knows is in the picks, and another division may offer something else.
  state.said = [...new Set(unmatched(state.done, choices, byName).map((u) => u.entry))];
  state.picks = picksOf(state.done, choices, byName);
}

/**
 * Other movements were picked. The workout is laid out again with them, and the session
 * stands where it stood. The step it stands at keeps the clock it has, or had not: with
 * another it could be over already, and nobody pressed Next. One that waits for its press
 * hasn't begun, so that one has the clock of the new pick, or nothing to wait for.
 */
function pick(picks) {
  const on = state.cues[state.at];
  const waits = !!on && holding();
  if (waits) state.clock = undefined;
  else if (on) state.clock = { at: state.at, lap: state.lap, seconds: on.seconds, pacing: on.pacing };
  if (picks) state.picks = picks;
  lay();
  draw();
  if (waits && !timed(state.cues[state.at])) log.last.starts = undefined;
  paint();
  tick();
}

/** The rests were given, which is before the start, and the board shows them. */
function rested() {
  lay();
  draw();
  paint();
  tick();
}

/** Marked in the result as skipped, or as done after all. The marks say so, and the times follow. */
function setSkipped({ places }, on) {
  const cues = places.map((p) => Number(p.split('/')[0]));
  const [from, to] = [Math.min(...cues), Math.max(...cues)];
  log.setSkipped((m) => places.includes(placeOf(m)), on);
  // The rests in a round that was done after all are as they were timed.
  if (!on) log.setSkipped((m) => state.laid[m.cue].kind === 'rest' && m.cue >= from && m.cue <= to, undefined);
  persist();
}

const panel = recordPanel({
  measured,
  rows: () => weightRows(steps(), records),
  choices,
  choose: (line, list) => pick(new Map([...state.picks, [line, list]])),
  skips: ({ times }) => skipRows(standing(), stepsDone(state.laid, state.levels, times).map(whatWas(times))),
  skip: setSkipped,
  rests: () => (state.done && state.at < 0 ? core.restPlaces(state.done).filter(core.isOpen) : []),
  rest: (list) => { state.rests = list; rested(); },
  typed: (record) => {
    if (!state.done) return;
    if (state.at < 0) { state.rests = record.rests; rested(); }
    read(record.choices);
    pick();
  },
  look: (name) => records(name),
  live: () => state.running,
  small: () => phone.on,
  undo: () => (state.end && !state.timeUp ? back : undefined),
  lists: () => Promise.allSettled([curated, corpus]),
  changed: persist,
  shown: () => saver.draw(),
  closed: () => phone.draw(),
});

/** When the record says it began, for ordering. The person may have corrected it. */
const began = (date) => {
  const d = new Date((date ?? '').replace(' ', 'T'));
  return (Number.isNaN(d.getTime()) ? state.began ?? new Date() : d).toISOString();
};
const saver = account({
  button: el('record-account'),
  link: el('record-sessions'),
  share: el('record-share'),
  say: panel.said,
  session: () => {
    const { source, date, broken } = panel.now;
    return { id: state.id, source, at: began(date), ready: state.at >= 0 && !state.running && !broken };
  },
  keep: persist,
});

// --- a watch ------------------------------------------------------------------

let sending = false;
/** Whoever has no watch connected is told how on the press. */
const canSend = () => Boolean(currentUser()) && state.at < 0 && !leading() && state.cues.some((c) => c.kind === 'step');
addEventListener('wdl-auth-change', () => { if (state.workout) paint(); });

/** This workout, as it stands before the start: the division, and the weights that were set. */
async function sendWorkout() {
  if (sending || !canSend()) return;
  sending = true;
  el('watch-send').disabled = el('pad-watch').disabled = true;
  try {
    await needWatch();
    // The weights are matched to their movements by name.
    await Promise.allSettled([curated, corpus]);
    const title = titleOf({ workout: state.workout?.directives?.id, snapshot: state.source });
    const { all, set } = panel.tally();
    const keep = await toWatch({ record: panel.dump(), title }, { ...core, look: (name) => records(name) });
    said(`${title} is on its way to your watch${set ? `, with your ${panel.name.toLowerCase()}` : all ? `, with no ${panel.name.toLowerCase().replace(' and ', ' or ')} set` : ''}. Open WEX there with your phone near.`, keep && 'Always keep it there', async () => {
      try { await keep(); said(`${title} stays on your watch now. Your settings have the list.`); }
      catch (e) { said(`${title} was sent, but it could not be kept there for good: ${e.message}`); }
    });
  } catch (e) {
    const app = appFor(e);
    said(`It could not be sent to your watch: ${e.message}${app && ` ${WATCH_APP_FOR}`}`, app && 'Get the watch app', () => open(app, '_blank', 'noopener'));
  }
  sending = false;
  el('watch-send').disabled = el('pad-watch').disabled = false;
}

// --- the same board on a phone ----------------------------------------------

const phone = onPhone({
  view: () => ({
    phase: !state.workout ? 'empty' : state.end ? 'done' : leading() ? 'lead' : state.at < 0 ? 'ready' : 'work',
    at: facing(), lap: state.lap, cues: state.laid, cycles: state.cycles, levels: state.levels,
    cue: state.cues[facing()],
    cycle: cycleAt(facing()),
    rounds: roundsAt(facing()),
    running: state.running,
    holding: holding(),
    timeUp: state.timeUp,
    capped: state.cap !== undefined,
    canBack: !el('prev').disabled,
    divisions: divisions(state.workout),
    division: state.division,
    weights: state.at < 0 && !leading() ? { ...panel.tally(), name: panel.name } : undefined,
    canSend: canSend(),
    skipped: new Set(log.marks.filter((m) => m.skipped).map((m) => m.cue)),
    skip: { any: canSkip(standing()), says: skipHere() && skipSays(skipHere()) },
  }),
  act: {
    toggle, back, leave, skip,
    next: () => advance(1),
    reset: startOver,
    result: () => panel.open(),
    weights: () => panel.open('weights-part'),
    weightsName: () => panel.name,
    watch: sendWorkout,
    edit: () => editor.open(),
    division: chooseDivision,
    hideProblems: () => setProblems(),
    redraw() { paint(); tick(); panel.redraw(); },
  },
});

// --- loading ----------------------------------------------------------------

/**
 * Where a diagnostic points, when it points anywhere.
 *
 * Three of `validate`'s findings are facts about the whole workout rather than
 * about a line, and `unknown-division` is a fourth — so they carry no `line`,
 * and the board used to print the word `undefined` in front of a message that
 * was otherwise correct. A known debt before this item; the picker would have
 * made it easy to hit, so it goes here.
 */
const where = (d) => (d.line === undefined ? d.message : `line ${d.line}: ${d.message}`);

/**
 * The red strip at the foot of the board — parse errors, resolve diagnostics,
 * run warnings. Shown whenever there is something to say, and dismissible: the
 * "Clear notifications" footer button calls this with no text to hide it. It is
 * not a permanent suppression — the next parse or division change runs `recue`,
 * which repopulates it if anything is still wrong.
 */
function setProblems(text = '') {
  problems.textContent = text;
  problems.hidden = !text;
  el('clear-notifs').hidden = !text;
}

/**
 * The URL is the share link, the hash is the workout — and now the division too.
 *
 * `encodeURIComponent` escapes `&`, so an `&` in the hash can only be one this
 * function put there. That makes it a separator no workout text can forge, and
 * it leaves every link written before today reading exactly as it did.
 *
 * **Why the division survives a reload at all.** The queue item asked the
 * question and answered it from a premise that turns out to be false — *"the
 * board already keeps position across one"*. Measured 2026-08-20: it does not.
 * `load` ends in `reset`, so a reload restarts the session. What survives is the
 * workout and nothing else, because the hash is what survives. So the analogy to
 * draw is not to the position but to the workout: a division is not progress
 * through a session, it is *which reading of the file is on the screen* — and
 * that is exactly what the hash already carries. Sharing the link shares the
 * reading, which is a coherent thing to send someone: "today's HYROX, women's".
 */
/**
 * A saved workout the URL points at by id: `/apps/display/?w=<id>`.
 *
 * This is the share link for an account-saved workout (builder item 20). A
 * pretty `/w/<id>` was the alternative and was dropped: PocketBase serves
 * `pb_public/` with an index fallback, so an unknown path like `/w/abc` just
 * returns the root `index.html` — a real `/w/<id>` route would need a
 * `pb_hooks` handler, i.e. an infra change, for no gain over a query param on
 * a file that actually exists. The `#<source>` hash mechanism is untouched and
 * still authoritative when both are present is decided in the bootstrap below.
 */
const sharedId = () => new URLSearchParams(location.search).get('w') || '';

/**
 * The saved workout on the board, as `?w=` gave it: its text, and the key the builder opens it by,
 * which is its `linkKey` (its `wdlId` when it is public, else its record id). The builder can then
 * save over it. Undefined for a board made from text, and from every `load()` until a `loadShared`
 * has found its record.
 */
let saved;
/** The last one that was fetched, and for which `?w=`: Back to it needs no network. */
let fetched;
/** The saved workout on the board, where somebody else shares it. The library's are reported on the browse page. */
const foreign = () => (saved && saved.rec.owner !== currentUser()?.id && !LIBRARIES.some((l) => l.id === saved.rec.owner) ? saved.rec : undefined);
const here = () => location.href;
/**
 * The button beside the title, for a workout that is in the address with its text: that opens it
 * for anyone. Where the address names a saved one too, as after a division and a reload, it is
 * asked for first, so that a private one's text isn't offered, and it is that one while its text is the
 * same. `loadShared` does its own.
 */
function offerLink(inAddress) {
  boardLink.to(inAddress && !sharedId() ? here : '');
  if (!inAddress || !sharedId()) return;
  const { source } = state;
  pbGetByAnyId(sharedId()).then((rec) => {
    if (state.source !== source) return;
    if (rec.source === source) { isSaved(rec); return; }
    if (rec.visibility !== 'private') boardLink.to(here);
  }).catch(() => { /* not to be had, so nothing to give */ });
}

/**
 * Fetch a shared workout and run it, or show a "not found" line (never crash).
 * `?w=` may carry a 15-char record id or a `<handle>:<slug>` `wdlId` — one
 * resolver handles both (DEC-021, L3). The id still *is* the share link, so
 * `load(..., false)` keeps `?w=` clean in the address bar rather than expanding
 * the source into the hash.
 */
async function loadShared(id, show = showShared) {
  try {
    const rec = fetched?.id === id ? fetched.rec : await pbGetByAnyId(id);
    if (!rec?.source) throw new Error('empty');
    fetched = { id, rec };
    show(rec);
    editor.takeUp();
  } catch (e) {
    // A `private` record 404s for a stranger; a bad id 404s too. Either way the
    // board stays on its empty drop-zone with a line saying why. Its owner is a
    // stranger too, once the sign-in has run out.
    const lapsed = e.status === 404 && currentUser() && !(await refreshAuth().catch(() => true));
    setProblems(e.status === 404 || e.message === 'empty'
      ? `That workout could not be found — the link may be wrong, or it may be private.${lapsed ? ' Your sign-in has run out: sign in again in the builder if it is yours.' : ''}`
      : `Could not load that workout: ${e.message}`);
  }
}

function showShared(rec) {
  load(rec.source, '', false);
  isSaved(rec);
}

/** What is on the board is this saved workout. */
function isSaved(rec) {
  saved = { rec, key: linkKey(rec), source: rec.source, version: markOf(rec.source) };
  renderMeta();
  paint();
  // By its id, which outlives a changed `@id`. A division can only be given with the text, in the hash.
  if (rec.visibility !== 'private') boardLink.to(() => (state.division ? here() : boardUrl(rec.id)));
}

/** A session from a watch: `/apps/display/?run=<run>`, opened by the watch on the phone. */
const sentRun = () => new URLSearchParams(location.search).get('run') || '';

/**
 * Put a session from the watch on the board, over and ready to look at, as if it had
 * been done here. It is kept on this device like any other, and goes to the account when
 * the person presses the button for that.
 *
 * The link opens the same session every time, so it may come after weights were given to
 * it. Then the one on this device is taken, or else the one in the account.
 */
function loadRun(text) {
  // Out of the address, or a reload would bring it again over what was typed.
  history.replaceState(null, '', location.pathname);
  let sent;
  try { sent = sessionFrom(text, core); }
  catch (e) {
    said(`The session from the watch cannot be read: ${e.message}. It is still on the watch.`);
    return;
  }
  const session = keep.latest(sent);
  load(session.source, session.division, true, false);
  // As it was sent, to know below whether anything was done to it since.
  restore(sent);
  const bare = panel.dump();
  if (session !== sent) restore(session);
  // On this device, one that waits to be saved may have more in it.
  const waits = panel.dump() === bare && saver.waits();
  if (waits) takeUp(waits);
  panel.open();
  offerAside();
  const now = panel.dump();
  const was = session.account?.saved?.source;
  if (now !== bare && now !== was) return;
  saver.find(session.id).then((there) => {
    if (!there || there.source === was || state.id !== session.id || panel.dump() !== now) return;
    takeUp(there);
    // Only the bare one waits, or it would be on the board now.
    if (waits) saver.drop(session.id);
    panel.open();
    panel.said('This one is in your account already, so here it is as you saved it.');
  }).catch(() => { /* saving asks again */ });
}

/** Go on with a version of this session that was found elsewhere, by `saver`. */
function takeUp(there) {
  panel.restore(there.source);
  saver.restore(there);
  persist();
}

const readHash = () => {
  const raw = location.hash.slice(1);
  const at = /&division=([^&]*)$/.exec(raw);
  return {
    source: decodeURIComponent(at ? raw.slice(0, at.index) : raw),
    division: at ? decodeURIComponent(at[1]) : '',
  };
};

/**
 * The workout the front page opened (`?try#<source>`), until it is started over: its
 * weights are not asked for. `try` is taken out of the address at once, because the address
 * is what gets shared, and whoever opens it next is asked like anybody.
 */
let firstLook = null;
if (new URLSearchParams(location.search).has('try')) {
  firstLook = readHash().source;
  history.replaceState(null, '', location.pathname + location.hash);
}

const hashOf = (source, division) => `#${encodeURIComponent(source)}${division ? `&division=${encodeURIComponent(division)}` : ''}`;
const writeHash = () => { location.hash = hashOf(state.source, state.division); };

/**
 * Offer what this workout offers, in the order `divisions()` gives them — which
 * is stable, so the options do not shuffle between one render and the next.
 *
 * Hidden when there is nothing to choose. Most workouts prescribe one thing to
 * everyone, and a control whose only answer is "as written" is a question that
 * should not have been asked.
 */
function offerDivisions() {
  const names = divisions(state.workout);
  pickerRow.hidden = !names.length;
  picker.innerHTML = '';
  for (const name of ['', ...names]) {
    const option = document.createElement('option');
    option.value = name;
    option.textContent = name || 'as written';
    picker.append(option);
  }
}

/**
 * The canonical merge, fetched at most once and only when something needs it.
 *
 * A `variants:` value may name a **movement to swap in**, and `resolve()` proves
 * one against the registry because a movement name cannot prove itself from its
 * own text. It consults both registries for a reason recorded when it was
 * written: `Ring Row` — spec §10's own example of a swap — is in the canonical
 * merge and not in the curated one, so the curated registry alone makes the
 * spec's own example unreadable. The board had only the curated one, so a real
 * movement came back reported as *not a movement in the registry*, which is not
 * merely a missed swap but a false statement on the screen.
 *
 * It is 1.7MB, which is why it is not simply fetched beside the other one. It
 * is asked for on exactly one signal: the resolver has said it could not read a
 * value. A value that read fine as a load or a height was never going to consult
 * a registry, so a bigger one cannot change the answer — the HYROX file, whose
 * `variants:` table is five loads, never pays. Re-cue when it lands, so the swap
 * appears rather than waiting for the next thing to move.
 *
 * **The size is the crude part of this fix and it is worth saying so.** What the
 * resolver needs from 1.7MB is names, and a slim name index would do the same
 * job for a fraction of it — see `known-debts.md`.
 */
let canonical;
function wantCanonical() {
  if (canonical || has('canonicalMovements')) return;
  canonical = fetch(new URL(CANONICAL, location.href))
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status}`))))
    .then((data) => { provide({ canonicalMovements: () => data.movements }); records = movementRecords(); recue(); paint(); })
    .catch((e) => console.warn('no canonical registry, a variant naming a movement may not resolve:', e.message));
}

/**
 * Build the cue list from the workout the chosen division reads.
 *
 * **Choosing never touches the file, and it never touches the board either.**
 * The rows go on saying what was written — both magnitudes for an rx split, the
 * whole `variants:` table for the other spelling — and what follows the division
 * is the running headline. That is not a compromise with "the board renders
 * source text, line for line"; it is the same split one layer down. The written
 * workout is the class and the board shows the class; a division is the face of
 * it you are doing, and the bar is where the runtime's facts about *this* run
 * already live. Nothing has to rewrite a line to make a division visible,
 * because in both spellings the line already shows every division at once.
 *
 * Called again whenever the division changes, and deliberately without touching
 * the cursor or the clocks: a reader who says "women" three rounds in is
 * answering a question about the weights, not asking to start over.
 */
function recue() {
  let workout = state.workout;
  const chosen = [];
  if (state.division) {
    const r = resolve(workout, state.division);
    chosen.push(...r.diagnostics);
    // The one thing a bigger registry can change: a value the resolver could not
    // read may be a movement it was simply never handed.
    if (chosen.some((d) => d.code === 'variant-value-unread')) wantCanonical();
    // A division this workout does not offer is an error, and the board must not
    // then go on claiming to read it. Unreachable from the picker, which is
    // built from `divisions()` — and perfectly reachable from a link, which is
    // why it is handled here rather than trusted to the control.
    if (r.diagnostics.some((d) => d.severity === 'error')) state.division = '';
    else workout = r.workout;
  }
  // A `loads:` line goes by what a movement is done with, which the small registry often leaves out.
  if (core.loadsLines(workout).length) wantCanonical();
  picker.value = state.division;

  state.done = workout;
  const laid = lay();

  // Errors mean the board is showing something the parser did not fully
  // understand. Say so, and show it anyway — a workout you can read beats a
  // blank screen, and mid-session is the worst time to be told to go and fix
  // your file.
  //
  // `validate` runs on the workout the division reads, which is what
  // `wdl check --variant` does: one flag, one meaning. A resolve diagnostic
  // joins them whatever its severity, and that is the exception worth stating —
  // a `note` here says a step did *not* take the division that was asked for,
  // and a weight quietly left at another division's is the failure this control
  // exists to prevent. So is a workout from a newer WDL: a line here may be misread.
  const found = validate(workout);
  const diagnostics = [
    ...state.errors.map(where),
    ...found.filter((d) => d.severity === 'error' || d.code === 'newer-version').map(where),
    ...chosen.map(where),
    ...laid.warnings,
  ];
  // What is read and still doesn't happen as it seems to say. Chris wrote a rest that nothing
  // acted on, and found out in the middle of a set (2027-01-02).
  const lost = found.filter((d) => NOT_ACTED_ON.has(d.code)).map(where);
  setProblems([...diagnostics, ...(lost.length ? ['Not all of this workout runs as it is written:', ...lost] : [])].join('\n'));
}

/**
 * The cues of the workout, with the movements that were picked.
 *
 * Resolving a division changes what a step prescribes, never how the workout is shaped,
 * and nor does another pick once it has begun (`withPicks`), so the marks, which are cue
 * numbers, still say where the session has been.
 */
function lay() {
  const laid = layOut(state.done, state.picks, state.begun, core, state.rests);
  Object.assign(state, { laid: laid.cues, cycles: laid.cycles, levels: laid.levels, cap: laid.cap });
  onThisPass();
  // For the body map. A row works other muscles than a run.
  state.exposures = has('muscles') && has('canonicalMovements') ? exposures(compile(asPicked(state.done, state.picks))).list : [];
  return laid;
}

/**
 * `toUrl: false` when the source came from `?w=<id>` — the id *is* the share
 * link, so the board leaves the clean `?w=<id>` in the address bar rather than
 * expanding the whole workout into the hash. Expanding it there would make the
 * copied URL leak the source even after the owner set the record back to
 * private, and a `#<source>` link is not what "unlisted" is for.
 */
function load(source, division = '', toUrl = true, pickUp = true) {
  // Another workout on the board: the session on this one is put away, not lost.
  if (state.at >= 0 && source !== state.source) keep.putAway(snapshot());
  panel.clear();
  said();
  state.picks = new Map();
  state.said = [];
  state.rests = [];
  state.begun = undefined;
  state.clock = undefined;
  state.source = source;
  state.division = division;
  state.lines = source.replace(/\n$/, '').split('\n');
  saved = undefined;
  if (editor.isOpen) editor.close();

  const parsed = parse(source);
  state.workout = parsed.workout;
  state.errors = parsed.errors;

  offerDivisions();
  recue();

  bar.hidden = false;
  controls.hidden = false;
  draw();
  renderMeta();
  reset();
  if (toUrl) writeHash();
  offerLink(toUrl);

  // A reload in the middle of a session, or just after one, carries on with it.
  const kept = pickUp && keep.current(source);
  if (!kept) { askWeights(); return; }
  if (kept.division !== state.division && kept.division) chooseDivision(kept.division);
  restore(kept);
  if (kept.end || kept.account?.want) panel.open();
  offerAside();
  if (saver.resume(kept.account?.want)) return;
  if (!kept.end) {
    said(`Picked up where the page closed, at ${clockText(kept.total)}. The clock is stopped until you press Resume.`,
      'Start over', startOver);
  }
}

/** Read the same workout as a different division, from where you stand. */
function chooseDivision(name) {
  if (name === state.division) return;
  state.division = name;
  recue();
  writeHash();
  paint();
  tick();
  panel.update();
}

// --- changing the text ---------------------------------------------------------

const editor = editText({
  source: () => state.source,
  wrong(text) {
    const [first, ...more] = parse(text).errors.map(where);
    return first ? `${first[0].toUpperCase()}${first.slice(1)}${more.length ? `, and ${more.length} more` : ''}` : '';
  },
  opens() {
    if (leading()) callOff();
    if (state.running) toggle();
    panel.close();
    if (state.at < 0 || totalElapsed() < 1) return '';
    return `${state.end ? 'You have a session of' : 'Your session is paused at'} ${clockText(totalElapsed())}. Done puts it away, where you can bring it back, and starts over with the new text.`;
  },
  // With its changes, a saved one is still that one, and its owner can save over it: unless it was
  // changed since, so the builder is told which version this is.
  builder(text) {
    if (!saved) return `../builder/${hashOf(text)}`;
    const its = `../builder/?w=${encodeURIComponent(saved.key)}`;
    return text === saved.source ? its : `${its}&v=${encodeURIComponent(saved.version ?? '')}${hashOf(text)}`;
  },
  use(text) {
    const was = state.at >= 0 && totalElapsed() >= 1 ? snapshot() : null;
    const division = divisions(parse(text).workout).includes(state.division) ? state.division : '';
    const weights = state.at < 0 ? panel.set() : null;
    if (state.source === firstLook) firstLook = text;
    // The entry the editor was in becomes the new workout's, so Back goes to the one before it.
    history.replaceState(null, '', location.pathname + hashOf(text, division));
    load(text, division);
    if (weights) { panel.keepSet(weights); paint(); }
    if (was) { keep.putAway(was, true); offerPutAway(was); } else offerLeft();
  },
  left(text) {
    if (text !== undefined) said('Your changes to the text were not used.', 'Go on editing', () => { said(); editor.open(text); });
    else offerLeft();
    askWeights();
  },
});

// --- wiring -----------------------------------------------------------------

el('start').onclick = toggle;
el('next').onclick = () => advance(1);
el('prev').onclick = back;
el('leave').onclick = leave;
el('skip').onclick = skip;
el('reset').onclick = startOver;
el('clear-notifs').onclick = () => setProblems();
el('record-open').onclick = () => panel.open();
el('weights-open').onclick = () => panel.open();
el('watch-send').onclick = sendWorkout;
el('edit').onclick = el('ready-edit').onclick = () => editor.open();
el('report').onclick = el('ready-report').onclick = () => askReport({ kind: 'workout', item: saved.rec.id, name: saved.rec.title || 'This workout' });
picker.onchange = () => chooseDivision(picker.value);
before.offer(el('countdown'), el('pad-countdown'));

addEventListener('keydown', (e) => {
  // With Alt, Ctrl or ⌘ they are the browser's: Alt and an arrow is Back or Forward.
  if (editor.isOpen || e.altKey || e.ctrlKey || e.metaKey) return;
  // A focused control owns these keys itself. The picker uses the arrows to
  // change division and space to open, and a board that also advanced the cue
  // would move two things with one press.
  if (/^(TEXTAREA|SELECT|INPUT|SUMMARY)$/.test(e.target.tagName) || e.target.closest?.('#record, #kept')) return;
  const keys = {
    // Where a clock runs, space pauses it. Not with the second half of a double press: that
    // would leave the rest it has just brought up standing at 3:00.
    ' ': () => {
      if (leading() || (state.running && (holding() || state.cues[state.at]?.pacing !== 'timed'))) advance(1);
      else if (!state.running || !doubled(log.last, totalElapsed())) toggle();
    },
    ArrowRight: () => advance(1),
    ArrowLeft: back,
    e: leave,
    r: startOver,
  };
  const fn = keys[e.key];
  // A key held a moment too long is one press: it doesn't skip the countdown it
  // started, or start the hold it brought up.
  if (fn) { e.preventDefault(); if (!e.repeat) fn(); }
});

// A board is something you drop a file onto.
addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dragging'); });
addEventListener('dragleave', () => document.body.classList.remove('dragging'));
addEventListener('drop', async (e) => {
  e.preventDefault();
  document.body.classList.remove('dragging');
  const file = e.dataTransfer?.files?.[0];
  if (file) load(await file.text());
});

const paste = el('paste');
if (paste) {
  paste.addEventListener('input', () => {
    if (paste.value.trim().length > 4) load(paste.value);
  });
}

const samples = el('samples');
for (const [name, src] of Object.entries(SAMPLES)) {
  const b = document.createElement('button');
  b.textContent = name;
  b.onclick = () => load(src);
  samples.append(b);
}

const offerPutAway = (was) => offerKept(was, `The session you had, ${clockText(was.total)}, is put away.`, 'Bring it back');

/** Offer it again, for as long as no other has begun. One from before, of another workout, is no news here. */
function offerLeft() {
  const was = state.at < 0 && keep.aside();
  if (was && (was.id === offered || was.source === state.source)) offerPutAway(was);
}

/**
 * Back or Forward to another text: `put` puts it on the board. The session it was left with comes
 * back with it, and the one on the board now is put away in its place. Only two are kept, so the one
 * that comes back is taken out of the way first. Where the text has none, both are kept: an older one
 * may be one more step back.
 */
function swapTo(source, put) {
  const going = state.at >= 0 && totalElapsed() >= 1 ? snapshot() : null;
  const its = keep.aside(going?.id);
  const back = its?.left && its.source === source;
  if (going) persist();
  if (back) keep.save(its);
  put();
  if (going) {
    if (its?.left && !back) { keep.save({ ...going, left: true }); keep.putAway(its, true); } else keep.putAway(going, true);
    offerPutAway(going);
  } else if (!back) offerLeft();
  else if (!its.end) said(`Your session is back, at ${clockText(its.total)}. The clock is stopped until you press Resume.`);
}

// The board writes the workout into the hash so the URL is the share link. That
// only works if arriving at a different hash loads a different workout —
// including by pasting one over the address bar of a board already running.
function arrive() {
  const { source, division } = readHash();
  // Back from a changed text to the saved workout it was made from, which has no text in its address.
  if (!source.trim()) { if (sharedId() && !saved) loadShared(sharedId(), (rec) => swapTo(rec.source, () => showShared(rec))); return; }
  if (source !== state.source) swapTo(source, () => load(source, division));
  // A different division of the same workout is not a different workout: switch
  // where the reader stands rather than starting the session again. This is also
  // the path `writeHash` re-enters by, and `chooseDivision` returns on the spot
  // when nothing moved.
  else chooseDivision(division);
}
addEventListener('hashchange', arrive);
addEventListener('popstate', () => { arrive(); editor.moved(); });

setInterval(tick, 100);
saver.flush();
setInterval(() => {
  panel.update();
  if (state.running && now() - persistedAt > 900) persist();
}, 1000);
// The last moment a page is told about before a phone drops it.
addEventListener('pagehide', persist);
addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') persist(); });
addEventListener('storage', lookForChange);
addEventListener('pageshow', (e) => { if (e.persisted) { lookForChange(); saver.unwant(); } });

// The registry is only needed for validation hints, so a board still works
// without it. Say what was lost rather than failing to start.
const curated = fetch(new URL(REGISTRY, location.href))
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status}`))))
  .then((data) => { provide({ movements: () => data.movements }); records = movementRecords(); })
  .catch((e) => console.warn('no movement registry, validation hints are off:', e.message))
  .finally(() => {
    // `#<source>` in the hash wins when present — it is a whole workout, needs
    // no round trip, and is what every link written before today carries. Only
    // with no hash does `?w=<id>` fetch a saved one.
    const { source, division } = readHash();
    if (sentRun()) loadRun(sentRun());
    else if (source.trim()) { load(source, division); editor.takeUp(); }
    else if (sharedId()) loadShared(sharedId());
    else {
      const kept = keep.current();
      if (kept) offerKept(kept, `You have a session on this device, at ${clockText(kept.total)}.`, 'Open it');
    }
  });

/**
 * The body map's data: the muscle vocabulary, and the canonical registry that
 * attributes a movement name to it. `wantCanonical` above fetches the same
 * 1.7MB file lazily, on the one signal that variant resolution needs it — the
 * body map is not that rare, it wants an attribution for every step of every
 * workout, so here it is fetched once, eagerly, but *not* awaited: the board
 * is usable — text, clock, cursor — the instant the grammar and registry are
 * in, and the map fills itself in a moment later rather than holding up
 * anything else.
 */
const wantMuscles = () => (has('canonicalMovements')
  ? Promise.resolve()
  : fetch(new URL(CANONICAL, location.href)).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status}`))))
    .then((data) => { provide({ canonicalMovements: () => data.movements }); records = movementRecords(); }));

const corpus = wantMuscles();

Promise.all([
  fetch(new URL(MUSCLES, location.href)).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status}`))))
    .then((data) => provide({ muscles: () => data.muscles })),
  corpus,
])
  // Some movements are only in the larger list, so a weight may come to light here.
  .then(() => { if (state.workout) { recue(); paint(); askWeights(); } })
  .catch((e) => console.warn('no muscle data, the body map stays blank:', e.message));
