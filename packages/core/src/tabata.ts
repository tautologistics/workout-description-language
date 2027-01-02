/**
 * What a Tabata is, in the blocks there are (spec §5.5.1, DEC-081).
 *
 * `Tabata` names an interval, 20 seconds on and 10 off, 8 times. `parse` reads it into
 * the block somebody would write out in full, so the timeline, the board, the watch and
 * the exports know nothing of it:
 *
 *     Tabata                  Tabata:
 *     Air Squat                 8 rounds:
 *                                 work 20s: Air Squat
 *                                 rest 10s
 *
 * **Each movement gets a Tabata of its own**, one after the other, which is what
 * CrossFit's "Tabata Something Else" and "Tabata This" are. `Alternating Tabata` has
 * them take turns, and `8 rounds` on a line of its own is a block, so its lines go
 * round as they do in any other.
 *
 * What is in blocks already is somebody's own clock and stays as it is. So the long form
 * reads back as itself, and `Tabata:` over it is a name, as it was before this.
 */

import type { Block, Node, Rest, Step, TabataSaid, Unit } from './ast.ts';
import { mapAlternatives } from './options.ts';

const WORK = 20;
const REST = 10;
const ROUNDS = 8;

/** From here a time is how long a whole Tabata takes, and under it one interval: `4min Row`, `20s Row`. */
const WHOLE = 120;

const seconds = (value: number): Unit => ({ kind: 'duration', seconds: value });

const made = (type: Block['type'], from: Node, children: Node[], more: Partial<Block> = {}): Block => ({
  node: 'block', type, inherited: [], equipment: [], flags: [], children, comments: [], line: from.line, made: true, ...more,
});

const inRounds = (count: number, from: Node, children: Node[]): Block => made('repeat', from, children, { count, flags: ['rounds'] });

const without = (step: Step, fields: (keyof Step)[]): Step =>
  Object.fromEntries(Object.entries(step).filter(([k]) => !fields.includes(k as keyof Step))) as unknown as Step;

/** The step with the time taken off that its interval now says. In `20s max Row` the most is still asked. */
function untimed(step: Step): Step {
  if (step.quantity.kind !== 'duration') return step;
  if (!step.flags.includes('max')) return { ...step, quantity: { kind: 'open' } };
  const most: Step = { ...step, quantity: { kind: 'max' }, flags: step.flags.filter((f) => f !== 'max') };
  return most.measures === 'reps' ? without(most, ['measures']) : most;
}

/** A movement with what it says of its own Tabata. */
interface Turn { step: Step; work: number; rest: Rest | undefined; rounds?: number; whole?: number }

/**
 * The movements in a run of lines, each with the rest that is said right after it.
 * `isOwn` says whether that rest is in the interval, or a break before the next.
 */
function turnsOf(nodes: Node[], said: TabataSaid, isOwn: (rest: Rest, step: Step) => boolean, whole: boolean): (Turn | Node)[] {
  const out: (Turn | Node)[] = [];
  for (const n of nodes) {
    const last = out.at(-1);
    if (n.node === 'rest' && last && 'step' in last && !last.rest && isOwn(n, last.step)) { last.rest = n; continue; }
    if (n.node !== 'step') { out.push(n); continue; }
    const time = n.quantity.kind === 'duration' ? n.quantity.seconds : undefined;
    const all = whole && time !== undefined && time >= WHOLE;
    out.push({
      step: n, work: (all ? undefined : time) ?? said.work ?? WORK, rest: n.rest,
      ...(whole && n.sets ? { rounds: n.sets } : {}), ...(all ? { whole: time } : {}),
    });
  }
  return out;
}

/** `work 20s: Air Squat` and `rest 10s`. */
function interval({ step, work, rest }: Turn, said: TabataSaid, whole: boolean): Node[] {
  const { comments } = step;
  const own = mapAlternatives(step, (s) => without(untimed(s), ['rest', ...(whole ? ['sets' as const] : [])]));
  const off: Rest = rest ?? { node: 'rest', duration: seconds(said.rest ?? REST), afterLast: false, comments: [], line: step.line, made: true };
  return [
    made('work', step, [{ ...own, comments: [] }], { duration: seconds(work), comments }),
    ...(off.duration?.seconds === 0 ? [] : [off]),
  ];
}

const isClocked = (n: Node) => n.node === 'interrupt' || (n.node === 'block' && ['work', 'cycleEntry', 'clock', 'amrap'].includes(n.type));

/** `10s rest`, said the other way round. */
const asRest = (n: Node): Node => (n.node === 'step' && /^rest$/i.test(n.movement) && n.quantity.kind === 'duration'
  ? { node: 'rest', duration: n.quantity, afterLast: false, comments: n.comments, line: n.line } : n);

/**
 * Write a Tabata's clock into the block that is called one. `used` is whether there was
 * anything to put it in, and `wrong` what is the matter where the rounds don't come
 * out: then the block is left as it was written.
 */
export function clockTabata(block: Block, all: TabataSaid): { used: boolean; wrong?: string } {
  const { whole: short, ...plain } = all;
  const said: TabataSaid = short !== undefined && short < WHOLE ? { ...plain, work: all.work ?? short } : all;
  // `- Row, rest 1min` says what the next line would.
  const kids = block.children.map(asRest).flatMap((n, i, all): Node[] => {
    const rest = n.node === 'step' && !((n.sets ?? 1) > 1) ? n.rest : undefined;
    if (n.node !== 'step' || !rest) return [n];
    const step = mapAlternatives(n, (s) => without(s, ['rest']));
    return all[i + 1]?.node === 'rest' ? [step] : [step, { ...rest, line: n.line, under: n.line, comments: [] }];
  });
  const time = (said.work ?? WORK) + (said.rest ?? REST);
  const isStep = (n: Node): n is Step => n.node === 'step';

  // Rounds somebody wrote out: only their lines get a clock.
  let used = false;
  for (const n of kids) {
    if (n.node !== 'block' || n.type !== 'repeat' || !n.children.some(isStep) || n.children.some(isClocked)) continue;
    n.children = turnsOf(n.children.map(asRest), said, () => true, false).flatMap((t) => ('step' in t ? interval(t, said, false) : [t]));
    used = true;
  }

  if (kids.some(isStep)) {
    const isOwn = (rest: Rest, step: Step) => step.quantity.kind === 'duration'
      || rest.duration?.seconds === (said.rest ?? REST);
    const turns = !!said.turns && kids.every((n) => n.node !== 'block' && n.node !== 'interrupt') && kids.filter(isStep).length > 1;
    const list = turnsOf(kids, said, turns ? () => true : isOwn, true);
    const movements = list.filter((t): t is Turn => 'step' in t);
    const whole = (all: number, share: number) => all / time / share;
    const counts = turns
      ? [(said.whole ? whole(said.whole, 1) : said.rounds ?? ROUNDS) / movements.length]
      : movements.map((t) => t.rounds ?? (t.whole ? t.whole / (t.work + (t.rest?.duration?.seconds ?? said.rest ?? REST))
        : said.whole ? whole(said.whole, movements.length) : said.rounds ?? ROUNDS));
    if (counts.some((n) => !Number.isInteger(n) || n < 1)) {
      const of = `${movements.length} movement${movements.length === 1 ? '' : 's'}`;
      const wrong = turns && !said.whole
        ? `${said.rounds ?? ROUNDS} intervals don't share out over ${of} that take turns. Say how many rounds, like \`${said.name}, ${movements.length * 4} rounds${/\balt/i.test(said.name) ? '' : ', alternating'}\``
        : `the time doesn't come out in whole intervals of ${said.work ?? WORK}s and ${said.rest ?? REST}s for ${of}. Say how many rounds instead`;
      return { used: false, wrong };
    }
    block.children = turns
      ? [inRounds(counts[0], movements[0].step, list.flatMap((t) => ('step' in t ? interval(t, said, true) : [t])))]
      : list.map((t) => ('step' in t ? inRounds(counts[movements.indexOf(t)], t.step, interval(t, said, true)) : t));
    used = true;
  }
  if (used) block.name = said.turns && !/\balt/i.test(said.name) && kids.filter(isStep).length > 1 ? `Alternating ${said.name}` : said.name;
  return { used };
}

/** What a line under the header adds, or the header's own where it said it first. */
export const alsoSaid = (said: TabataSaid, more: TabataSaid): TabataSaid => ({ ...more, ...said });
