/**
 * What the board's bar says about where you are: which round, how long in it,
 * and the workout's own clock.
 *
 * Pure, so it can be tested without a browser. `board.js` holds the cursor and
 * the clock, hands them in, and puts what comes back on the screen.
 *
 * **Which rounds.** `run` says what each cue is a round of, outermost first. A
 * workout can nest them, so there are two slots: the outermost round and the
 * innermost. Two things `run` leaves to the reader are settled here. A pass of
 * an AMRAP is counted by the board, so its round has a number and never a total.
 * And `5 Back Squat x5` is one line cued five times, which is five sets.
 */

export const fmt = (s) => {
  // The thousandth is for a timed step that ends a hair under its second.
  const n = Math.max(0, Math.floor(s + 0.001));
  const h = Math.floor(n / 3600);
  const m = Math.floor((n % 3600) / 60);
  const two = (v) => String(v).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(n % 60)}` : `${m}:${two(n % 60)}`;
};

/** A countdown shows the second it is in, so 20 seconds opens on 0:20 and ends at 0:00. */
const down = (s) => fmt(Math.ceil(s - 0.001));

/** The word a gym uses for one time through. */
function wordFor(context) {
  if (context.type === 'attempts') return 'Attempt';
  if (context.type === 'build' || /\bsets$/.test(context.label)) return 'Set';
  return 'Round';
}

/**
 * For every cue, the rounds it is in, outermost first.
 *
 * `run` hands every cue of one round the same context object, so a new object is
 * a new round. A round is named by its depth and the cue it opens on, which stays
 * the same when a division is chosen and the cues are laid out again.
 */
export function levels(cues, cycles) {
  const out = [];
  let before = [];
  cues.forEach((cue, i) => {
    const here = cue.rounds
      .filter((r) => r.of !== 1)
      .map((context, depth) => {
        const was = before[depth];
        if (was?.context === context) return was;
        const cycle = context.of === undefined
          ? cycles.find((c) => c.from === i && c.label === context.label) : undefined;
        // An unbounded block the board does not loop, one inside another, is
        // walked once and has no count to show.
        if (context.of === undefined && !cycle) return { context };
        const next = was?.context?.label === context.label && context.round > was.context.round;
        return {
          context,
          key: `${depth}:${i}`,
          block: next ? was.block : `${depth}:${i}`,
          word: wordFor(context),
          round: context.round,
          of: context.of,
          every: context.every,
          loops: context.of === undefined,
        };
      });
    before = here;
    out.push(here.filter((l) => l.key));
  });

  // `x5`: the same line cued again with nothing between, in the same round.
  for (let i = 0; i < cues.length;) {
    let end = i + 1;
    while (end < cues.length && cues[end].kind === 'step' && cues[end].line === cues[i].line
      && cues[end].rounds === cues[i].rounds) end++;
    if (end - i > 1 && cues[i].line !== undefined) {
      for (let k = i; k < end; k++) {
        out[k] = [...out[k], {
          key: `x:${k}`, block: `x:${i}`, word: 'Set', round: k - i + 1, of: end - i, loops: false,
        }];
      }
    }
    i = end;
  }
  return out;
}

/** What a cue is on this pass of its section: another movement, where the pick for it changes. */
export const cueOn = (cue, lap) => cue?.atLap?.(lap) ?? cue;

/** The levels a cue is in on this pass: a round inside an AMRAP is a new one each time. */
export function onPass(list, lap) {
  let inside = false;
  return (list ?? []).map((level) => {
    if (level.loops) { inside = true; return { ...level, round: lap + 1, key: `${level.key}#${lap}` }; }
    return inside
      ? { ...level, key: `${level.key}#${lap}`, block: `${level.block}#${lap}` } : level;
  });
}

/**
 * Seconds spent in each round.
 *
 * Measured on the workout's own clock, so a pause stops it, and counted while
 * the cursor is in the round, which is the rule a section's clock already
 * follows. A mis-tap over the line and back therefore costs the seconds it took
 * and never restarts a round.
 */
export function roundClock() {
  const spent = new Map();
  let active = [];
  let since = 0;
  const running = (level, total) => (active.some((a) => a.key === level.key) ? total - since : 0);
  return {
    reset() { spent.clear(); active = []; since = 0; },
    enter(next, total) {
      for (const a of active) {
        spent.set(a.key, { block: a.block, seconds: (spent.get(a.key)?.seconds ?? 0) + total - since });
      }
      active = next;
      since = total;
    },
    round: (level, total) => (spent.get(level.key)?.seconds ?? 0) + running(level, total),
    block: (level, total) => [...spent.values()]
      .reduce((n, s) => n + (s.block === level.block ? s.seconds : 0), running(level, total)),
  };
}

/** `6/8`, or `3` for a round with no total. `room` is the widest it gets. */
const count = (id, label, n, of) => ({
  id, label, value: String(n), of: of && String(of), room: of ? `${of}/${of}` : '00',
});

/**
 * The bar, slot by slot. A slot that means nothing here is left out.
 *
 *   cue, last      the cue the cursor is on, and whether the session is over
 *   rounds         `onPass` for that cue
 *   anyRounds      whether the workout has rounds anywhere
 *   at, cues       position, for a workout with none
 *   step, total    seconds on this cue, seconds on the workout
 *   inRound, inBlock   seconds, from `roundClock`
 *   holding        whether the step is a timed one whose clock waits for a press
 *   section        seconds left on the section that repeats, when it has a clock
 *   cap            seconds left on the cap
 *   lead           seconds left before it starts, while the board counts down to that
 *   rest           seconds left when every cue is timed
 */
export function slots(s) {
  const out = [];
  const total = { id: 'total', label: 'Total time', value: fmt(s.total), room: '00:00' };
  if (s.finished) {
    if (s.passes !== undefined) out.push({ ...count('round', 'Rounds done', s.passes) });
    out.push(total);
    return out;
  }
  if (!s.cue) return [total];

  const outer = s.rounds[0];
  const inner = s.rounds.length > 1 ? s.rounds[s.rounds.length - 1] : undefined;
  const timed = s.cue.seconds !== undefined;

  // The step's own clock: a countdown where the step has a length, and time on
  // the step where there is no round to time instead.
  if (s.lead !== undefined) {
    out.push({ id: 'step', label: 'Starts in', value: String(Math.max(0, Math.ceil(s.lead - 0.001))), room: '00', tone: 'live' });
  } else if (s.holding) {
    out.push({ id: 'step', label: 'Timer ready', value: down(s.cue.seconds), room: '00:00' });
  } else if (timed) {
    const left = s.cue.seconds - s.step;
    out.push(left < 0
      ? { id: 'step', label: 'Over', value: `+${fmt(-left)}`, room: '00:00', tone: 'over' }
      : { id: 'step', label: s.cue.kind === 'rest' ? 'Rest left' : 'Step left', value: down(left), room: '00:00', tone: 'live' });
  } else if (!outer) {
    out.push({ id: 'step', label: 'This step', value: fmt(s.step), room: '00:00' });
  }

  if (outer) out.push(count('round', outer.word, outer.round, outer.of));
  else if (!s.anyRounds && s.cues > 1) out.push(count('round', 'Step', s.at + 1, s.cues));
  if (inner) {
    out.push(count('inner', inner.word === outer.word ? `Inner ${inner.word.toLowerCase()}` : inner.word,
      inner.round, inner.of));
  }

  // A round on a cadence starts when the clock says, not when the work is done,
  // so its number is what is left of the interval, held to the block's schedule.
  const clocked = s.rounds.findLast((l) => l.every);
  const round = clocked ?? inner ?? outer;
  if (clocked) {
    const left = clocked.round * clocked.every - s.inBlock(clocked);
    const early = left > clocked.every;
    out.push({
      id: 'lap',
      label: left < 0 ? 'Over' : early ? `${clocked.word} starts in` : `${clocked.word} time left`,
      value: left < 0 ? `+${fmt(-left)}` : down(early ? left - clocked.every : left),
      room: '00:00',
      note: `every ${fmt(clocked.every)}`,
      tone: left < 0 ? 'over' : undefined,
      ...(early ? { early } : {}),   // up before its time: what is on is the wait
    });
  } else if (round) {
    out.push({
      id: 'lap',
      label: `This ${round.word.toLowerCase()}`,
      value: fmt(s.inRound(round)),
      room: '00:00',
      note: inner ? `${fmt(s.inRound(outer))} in ${outer.word.toLowerCase()} ${outer.round}` : undefined,
    });
  }

  // The workout's clock. Work that runs until a clock stops shows what is left;
  // work for time shows what it has taken, with the cap beside it.
  const block = clocked?.of && clocked.of * clocked.every - s.inBlock(clocked);
  const until = s.rounds.some((l) => l.loops && !l.every) ? s.cap : undefined;
  const ends = [s.section, block, s.rest, until].filter((n) => n !== undefined && n >= 0);
  if (s.timeUp) out.push({ ...total, note: 'cap reached', tone: 'over' });
  else if (ends.length) {
    const left = Math.min(...ends, s.cap ?? Infinity);
    out.push({ id: 'total', label: 'Time left', value: down(left), room: '00:00', note: `${fmt(s.total)} total` });
  } else {
    out.push({ ...total, note: s.cap === undefined ? undefined : `${down(s.cap)} to the cap` });
  }
  return out;
}
