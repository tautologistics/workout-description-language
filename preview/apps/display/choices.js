/**
 * A workout that leaves something to choose, laid out as it is done: `400m Run or Row`
 * with the row that was picked. The board, a watch's plan and the sessions page each lay
 * a workout out with this, so they agree on which step is which.
 *
 * What a pick means is the core's, in `choices.ts`. Here it meets the rounds: which time
 * round a pick is for, and what that time is called. Pure, like `session.js`, and `core`
 * is what the caller has of the core.
 */
import { cueOn, levels, onPass } from './stats.js';

/**
 * The cues of a workout with these picks, and the rounds each is in. `begun` is the picks
 * the session started with, once it has: its marks are places in that list of cues. `rests`
 * is what was given for the rests it leaves open, before that.
 */
export function layOut(workout, picks, begun, { compile, run, withPicks, giveRests }, rests = []) {
  const laid = run(compile(withPicks(giveRests(workout, rests), picks, begun)), { picks });
  return { ...laid, levels: levels(laid.cues, laid.cycles) };
}

const whereOf = (rounds, lap) => onPass(rounds, lap).map((l) => `${l.word} ${l.round}`).join(', ');

/** How many passes of its section a pick for this line was given for. */
const passes = (turn, list) => (turn.each ? Math.max(1, Math.ceil((list?.length ?? 0) / turn.each)) : 1);

/**
 * The steps for `weightRows`: those done, as `{ cue, lap }`, and then the ones to come.
 * Of a section that comes round again that is one pass, and as many more of a line with
 * a choice as there are picks for.
 *
 * `id` names a step by its line, so that it is the same one after another pick.
 */
export function stepsOf({ cues, cycles, levels: rounds }, done, picks) {
  const met = new Map();
  const ids = cues.map(({ line }) => {
    const n = met.get(line) ?? 0;
    met.set(line, n + 1);
    return `${line}.${n}`;
  });
  const reached = new Set(done.map((d) => `${d.cue}.${d.lap}`));
  const began = new Set(done.map((d) => d.cue));
  const ahead = [];
  for (let i = 0; i < cues.length; i++) {
    const cycle = cycles.find((c) => c.from === i);
    const to = cycle ? cycle.to ?? cues.length : i + 1;
    const turns = (k) => (cues[k].atLap ? passes(cues[k].turn, picks.get(cues[k].line)) : 1);
    const most = Math.max(...cues.slice(i, to).map((_, k) => turns(i + k)));
    for (let lap = 0; lap < most; lap++) {
      for (let k = i; k < to; k++) {
        if (lap < turns(k) && (lap || !began.has(k)) && !reached.has(`${k}.${lap}`)) ahead.push({ cue: k, lap });
      }
    }
    i = to - 1;
  }
  return [...done, ...ahead].map(({ cue, lap }) => ({
    cue: cueOn(cues[cue], lap), where: whereOf(rounds[cue], lap), id: `${ids[cue]}.${lap}`,
  }));
}

/** `400m`, `10 reps`: what every alternative is so much of, or nothing where they differ. */
function amountOf(labels) {
  const [first, ...rest] = labels.map((l) => /^(\d\S*) /.exec(l)?.[1]);
  return first && rest.every((a) => a === first) ? (/^\d+$/.test(first) ? `${first} reps` : first) : '';
}

/**
 * The choices of a workout, for a form.
 *
 *   laps   how many passes were made of a section that comes round again
 *
 *   ->     for each line with one: what there is to pick, `times`, each time it comes
 *          round by name, and `list`, what was picked for them. `goesOn` is where nobody
 *          knows how many times that will be, and `switches` what a pick can change
 *          between, where it can
 */
export function choiceRows(workout, picks, { begun, laps = 1 }, core) {
  const lines = core.choiceLines(workout);
  if (!lines.length) return [];
  const { cues, levels: rounds } = layOut(workout, new Map(), begun, core);
  return lines.map((l) => {
    const list = picks.get(l.line) ?? [];
    const on = cues.flatMap((c, i) => (c.line === l.line && c.turn ? [i] : []));
    const turn = on.length ? cues[on[0]].turn : { nth: 0 };
    const n = turn.each ? Math.max(passes(turn, list), laps) : 1;
    // An AMRAP that comes again has one pick for all its passes, so it isn't for a round of it.
    const named = (i) => (turn.each ? rounds[i] : rounds[i].filter((r) => !r.loops));
    const times = Array.from({ length: n }, (_, lap) => on.map((i) => whereOf(named(i), lap))).flat();
    const amount = amountOf(l.labels);
    const same = lines.filter((x) => x.of === l.of && x.labels.join() === l.labels.join());
    return {
      line: l.line, of: l.of, labels: l.labels, list,
      // The amount is said once over them, where there is one for all.
      options: amount ? l.names : l.labels,
      amount, place: same.length > 1 ? { nth: same.indexOf(l) + 1, of: same.length } : undefined,
      times: times.map((where, i) => where || `Time ${i + 1}`),
      goesOn: turn.each,
      switches: l.whole || (times.length < 2 && !turn.each) ? undefined : times.every((t) => /^Set \d+$/.test(t)) ? 'sets' : 'rounds',
    };
  }).filter((r) => r.times.length);
}

/**
 * A list with the pick for one time changed. What was given for other times stays, and the
 * times after the last one given go by that one, as they do in a record.
 */
export function rechoose(list, at, pick, { pickAt }) {
  const out = Array.from({ length: Math.max(list.length, at + 1) }, (_, i) => pickAt(list, i));
  out[at] = pick;
  return out;
}
