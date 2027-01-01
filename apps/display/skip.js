/**
 * What was not done: a round that was skipped, or a movement.
 *
 * One press of the board skips what is left of the round it stands in, and at the start of a
 * round with rounds in it that whole one (`skipFrom`). The marks it goes past say so. Afterwards any round or movement can be marked, or the mark taken
 * off, in the result (`skipRows`). A skipped movement stays in the record, with the time the
 * marker stood on it, which is nearly always none. It is never a time anybody worked.
 *
 * Inside a section that comes round until its clock stops there is nothing to skip: nobody
 * owes it another round.
 *
 * Pure, like `session.js`. A place is `cue/lap`: which cue, and which pass of its section.
 */
import { onPass } from './stats.js';

export const placeOf = ({ cue, lap }) => `${cue}/${lap}`;

/** The counted rounds a cue is in, outermost first, or nothing in a section that repeats, once it is `entered`. */
function countedAt(levels, cycles, at, entered) {
  const cycle = cycles.find((c) => at >= c.from && at < (c.to ?? levels.length));
  if (!cycle) return levels[at];
  const loop = levels[at].findIndex((l) => l.loops);
  return entered || at !== cycle.from ? undefined : levels[at].slice(0, loop < 0 ? 0 : loop);
}

/**
 * What one press skips, from where the board stands: the rest of the innermost round, or the one
 * movement where it is in none. At the start of a round that has others in it, it is that one.
 * During a rest it is about the work after it. `{ to, name }`, where `to` is the cue it goes on
 * with. Nothing where that would be the whole workout.
 */
export function skipFrom({ cues, cycles, levels }, at) {
  const on = cues.findIndex((c, i) => i >= at && c.kind === 'step');
  if (at < 0 || on < 0) return undefined;
  const around = (i) => cycles.find((c) => i >= c.from && i < (c.to ?? cues.length));
  // The rest at the end of a pass is followed by another pass, and not by what stands after it.
  if (around(at) && around(at) !== around(on)) return undefined;
  const rounds = countedAt(levels, cycles, on, on === at);
  if (!rounds || (!rounds.length && cycles.some((c) => c.from === on))) return undefined;
  const opens = (l) => on === cues.findIndex((c, i) => c.kind === 'step' && levels[i].some((x) => x.key === l.key));
  const round = rounds.find(opens) ?? rounds[rounds.length - 1];
  // The board's bar calls it that too, where a round is in a round.
  const inner = rounds.some((l) => l !== round && l.word === round.word && rounds.indexOf(l) < rounds.indexOf(round));
  let to = on + 1;
  if (round) while (to < cues.length && levels[to].some((l) => l.key === round.key)) to++;
  if (!cues.some((c, i) => c.kind === 'step' && (i < on || i >= to))) return undefined;
  return { to, name: round ? `${inner ? 'inner ' : ''}${round.word.toLowerCase()} ${round.round}` : '' };
}

/** Whether there is anything to skip in this workout, wherever the board stands. */
export const canSkip = (laid) => laid.cues.some((_, i) => skipFrom(laid, i));

const isRest = (w) => w.text === 'rest';

/** The same runs of work as times of a record: what was skipped at either end of a shared time is out of it. */
export function settle({ seconds, work, unfinished }) {
  // A rest after something that was skipped was no rest from it.
  const all = work.map((w, i) => ({ w, not: w.skipped || (isRest(w) && i > 0 && !!work[i - 1].skipped) }));
  const first = all.findIndex((x) => !x.not);
  const last = all.findLastIndex((x) => !x.not);
  const alone = ({ w }, n) => { const { skipped, about, ...rest } = w; return { seconds: n, work: [rest], skipped: true }; };
  const zero = (list) => list.filter((x) => !isRest(x.w)).map((x) => alone(x, 0));
  if (first < 0) {
    const [one, ...others] = all.filter((x) => !isRest(x.w));
    return [{ ...alone(one ?? all[0], seconds), ...(unfinished ? { unfinished } : {}) }, ...zero(others)];
  }
  const inside = all.slice(first, last + 1).filter((x) => !x.not || !isRest(x.w));
  const whole = inside.length === work.length;
  return [
    ...zero(all.slice(0, first)),
    {
      seconds,
      // How an estimate split the time stands only while it is over the same work.
      work: inside.map(({ w }) => { const { about, skipped, ...rest } = w; return { ...rest, ...(skipped ? { skipped } : whole && about !== undefined ? { about } : {}) }; }),
      ...(unfinished && last === all.length - 1 ? { unfinished } : {}),
    },
    ...zero(all.slice(last + 1)),
  ];
}

/**
 * The times of a record with some work marked as skipped, or with the mark taken off. What was
 * done after all and has no time of its own shares the one before it, as on the board, and else
 * the one after.
 *
 *   picked(work)   whether this is one of them
 *   least(work)    the seconds it takes at the least
 */
export function withSkipped(times, on, picked, least) {
  const open = (t) => t.work.some((w) => !w.skipped && !isRest(w));
  // Every mark on the work itself, so that one way of reading does for all of them.
  const was = new Map();
  const marked = (w) => { const now = { ...w, skipped: true }; was.set(now, w); return now; };
  const all = times.map(({ skipped, ...t }) => ({ ...t, work: skipped ? t.work.map(marked) : t.work }));
  const mine = (w) => picked(was.get(w) ?? w);
  // Another split than the one an estimate was of.
  const bare = (w) => { const { about, ...rest } = w; return rest; };
  if (on) {
    return all.flatMap((t, i) => {
      const is = (w) => !isRest(w) && !w.skipped && mine(w);
      return !t.work.some(is) ? [times[i]] : settle({ ...t, work: t.work.map((w) => (is(w) ? { ...bare(w), skipped: true } : bare(w))) });
    });
  }

  const out = [];
  let joins = false;   // the last one had too little time, and nothing before it to share
  for (const t of all) {
    const back = t.work.some((w) => w.skipped && mine(w));
    const now = { ...t, work: t.work.map((w) => { if (!w.skipped || !mine(w)) return back ? bare(w) : w; const { skipped, ...rest } = w; return rest; }) };
    const short = back && now.work.length === 1 && now.seconds < least(was.get(t.work[0]) ?? t.work[0]);
    const into = (from) => {
      const [first, ...others] = out.splice(from);
      const both = [first, ...others, now];
      out.push({
        ...(now.unfinished ? { unfinished: true } : {}),
        seconds: both.reduce((n, x) => n + x.seconds, 0), work: both.flatMap((x) => x.work).map(bare),
      });
    };
    if (joins && open(now)) { into(out.length - 1); joins = false; continue; }
    joins = false;
    if (!short) { out.push(now); continue; }
    // Over what was skipped at no time, to the last thing that was done.
    let k = out.length - 1;
    while (k >= 0 && out[k].seconds === 0 && out[k].work.every((w) => w.skipped)) k--;
    if (k >= 0 && open(out[k])) into(k);
    else { out.push(now); joins = true; }
  }
  return out.flatMap(settle);
}

/**
 * Every round and movement that can be marked as skipped, in the order of the session, and which
 * are: `{ places, name, on }`. What is skipped is named once, by the largest round that it is all of.
 *
 *   laid    the workout as it was done: `{ cues, cycles, levels }`
 *   done    what is in the record, `{ cue, lap, text, skipped }` each
 */
export function skipRows({ cycles, levels }, done) {
  const rows = [];
  const rounds = new Map();
  for (const d of done) {
    if (cycles.some((c) => d.cue >= c.from && d.cue < (c.to ?? levels.length))) continue;
    const at = onPass(levels[d.cue], d.lap);
    at.forEach((l, k) => {
      if (!rounds.has(l.key)) {
        const row = { rounds: at.slice(0, k + 1), of: [] };
        rounds.set(l.key, row);
        rows.push(row);
      }
      rounds.get(l.key).of.push(d);
    });
    rows.push({ rounds: at, of: [d], one: d.text });
  }
  const named = rows
    // A round with one movement in it is that movement.
    .filter((r, i) => !rows.slice(0, i).some((x) => x.of.length === r.of.length && x.of.every((d, k) => d === r.of[k])))
    .map((r) => {
      const where = r.rounds.map((l, k) => `${k ? l.word.toLowerCase() : l.word} ${l.round}`).join(', ');
      const only = r.one ?? (r.of.length === 1 ? r.of[0].text : '');
      return { ...r, on: r.of.every((d) => d.skipped), name: [where, only].filter(Boolean).join(': ') };
    });
  const shown = named.filter((r) => !named.some((x) => x !== r && x.on && x.of.length > r.of.length && r.of.every((d) => x.of.includes(d))));
  // Two parts may each have a round 1.
  const apart = (r) => {
    const same = shown.filter((x) => x.name === r.name);
    return same.length > 1 ? `${r.name} (${same.indexOf(r) + 1} of ${same.length})` : r.name;
  };
  return shown.map((r) => ({ name: apart(r), on: r.on, places: r.of.map(placeOf) }));
}
