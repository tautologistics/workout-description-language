/**
 * `A or B`: every part of the line belongs to somebody (spec, "Pick one of").
 *
 * What was wrong was not one modifier but all of them: an alternative kept its
 * movement and its amount and the rest of what it said was read and dropped. So
 * the last suite here writes hundreds of lines out of every part a step takes and
 * asks one thing of each: that `fmt` changes nothing the parser can see.
 */
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { format } from '../src/format.ts';
import { alternatives } from '../src/options.ts';
import { compile, type TimelineStep } from '../src/timeline.ts';
import { run } from '../src/run.ts';
import { tonnage, volume } from '../src/volume.ts';
import { validate } from '../src/validate.ts';
import { canonicalRegistry } from '../src/registry.ts';
import { divisions, resolve } from '../src/variants.ts';
import type { Step } from '../src/ast.ts';

const doc = (src: string) => parse(src).workout;
const step = (line: string) => doc(`3 rounds:\n  - ${line}`).body[0] as any as { children: Step[] };
const alts = (line: string) => alternatives(step(line).children[0]);
const canon = (line: string) => format(doc(`3 rounds:\n  - ${line}`)).split('\n')[1].replace(/^ {2}- /, '');
const codes = (line: string) => validate(doc(`3 rounds:\n  - ${line}`), { corpus: canonicalRegistry() }).map((d) => d.code);
const cue = (src: string) => {
  let i: any = compile(doc(src)).root;
  while (i.items) i = i.items[0];
  return i as TimelineStep;
};

describe('A or B — what follows the last one is said of all', () => {
  it('keeps every modifier, on every alternative', () => {
    for (const [tail, field, value] of [
      [', unscored', 'flags', ['unscored']],
      [', unbroken', 'flags', ['unbroken']],
      [', note: "strict, no kip"', 'notes', ['strict, no kip']],
      [', +1 each round', 'perRound', { delta: 1, unit: 'reps' }],
      [', tempo 30X1', 'tempo', '30X1'],
      [', count cal', 'measures', 'calories'],
      [' x3', 'sets', 3],
      [' shared', 'team', 'shared'],
      [' each arm', 'laterality', 'per-side'],
      [' @tiebreak', 'flags', ['tiebreak']],
      [', wibble', 'unknown', ['wibble']],
      [' (wibble)', 'unknown', ['(wibble)']],
    ] as const) {
      eq(alts(`8 Pull-Up or Ring Row${tail}`).map((a) => a[field]), [value, value], tail);
      eq(canon(canon(`8 Pull-Up or Ring Row${tail}`)), canon(`8 Pull-Up or Ring Row${tail}`), tail);
      ok(/Pull-Ups or Ring Rows/.test(canon(`8 Pull-Up or Ring Row${tail}`)), tail);
    }
    eq(canon('8 Pull-Up or Ring Row, unscored'), '8 Pull-Ups or Ring Rows, unscored');
    eq(canon('10 Deadlift or Kettlebell Swing @ 50lb'), '10 Deadlifts or Kettlebell Swings @ 50lb');
  });

  it('says when it cannot read what follows', () => {
    eq(codes('8 Pull-Up or Ring Row, wibble'), ['unrecognized-text']);
    eq(codes('8 Pull-Up or Ring Row, unscored'), []);
  });

  it('gives an earlier alternative what it says for itself', () => {
    const [a, b] = alts('20 Kettlebell Swing @ 24kg or 15 Dumbbell Snatch @ 50lb, unscored');
    eq([a, b].map((s) => (s.targets[0] as any).load.value), [24, 50]);
    eq([a.flags, b.flags], [['unscored'], ['unscored']]);
    eq(canon('20 Kettlebell Swing @ 24kg or 15 Dumbbell Snatch @ 50lb, unscored'),
      '20 Kettlebell Swings @ 24kg or 15 Dumbbell Snatches @ 50lb, unscored');
    eq(alts('8 Pull-Up, unbroken or Ring Row').map((s) => s.flags), [['unbroken'], []]);
    eq(alts('8 Pull-Up, unscored or Ring Row').map((s) => s.flags), [['unscored'], []]);
    eq(alts('10 Deadlift (155/225) or 20 Swing (35/53)').map((s) => (s.rx!.women as any).value), [155, 35]);
  });

  it('writes what they agree on once', () => {
    eq(canon('10 Squat @ 50lb or Lunge @ 50lb'), '10 Squats or Lunges @ 50lb');
  });

  it('takes the first one’s whole amount where a later one names none', () => {
    eq(alts('5x5 Back Squat or Front Squat').map((s) => s.sets), [5, 5]);
    eq(alts('12/leg Lunge or Step-Up').map((s) => s.limb), ['leg', 'leg']);
    eq(alts('1min max cal Bike or Row').map((s) => s.measures), ['calories', 'calories']);
    eq(alts('5x5 Back Squat or 3x10 Front Squat').map((s) => s.sets), [5, 3]);
    eq(alts('10 Squat or 5x5 Lunge').map((s) => s.sets), [undefined, 5]);
    eq(canon('10 Squat or 12/leg Lunge'), '10 Squats or 12 (each leg) Lunges');
  });

  it('puts a rest between the sets of whichever has sets', () => {
    const [a, b] = alts('5x5 Back Squat or Front Squat, rest 3min');
    eq([a.rest?.duration, b.rest?.duration], [{ kind: 'duration', seconds: 180 }, { kind: 'duration', seconds: 180 }]);
    eq(alts('5x5 Back Squat or 10 Front Squat, rest 3min').map((s) => !!s.rest), [true, false]);
    // With no sets there is nothing to rest between, and that is still said.
    eq(alts('10 Squat or Lunge, rest 3min').map((s) => s.unknown), [['rest 3min'], ['rest 3min']]);
    eq(codes('10 Squat or Lunge, rest 3min'), ['step-rest']);
  });

  it('holds a second change beside a run', () => {
    eq(canon('8..1 Pull-Up or Ring Row, +1 each round'), '8..1 Pull-Ups or Ring Rows, +1 each round');
    eq(alts('8..1 Pull-Up or Ring Row, +1 each round')[0].unknown, ['+1 each round']);
  });
});

describe('A or B — where an `or` is not another movement', () => {
  it('leaves the `or` of a target in the target', () => {
    for (const t of ['95lb or 65lb', 'RPE 8 or less', '2:00/500m or faster', '20in or 24in', 'moderate or heavy']) {
      eq(canon(`10 Thruster @ ${t}`), `10 Thrusters @ ${t}`);
      eq(step(`10 Thruster @ ${t}`).children[0].options, undefined, t);
      eq(codes(`10 Thruster @ ${t}`).includes('or-in-target'), false, t);
    }
  });
  it('says so when a movement went into a load', () => {
    eq(codes('20 Kettlebell Swing @ 24kg or Dumbbell Snatch'), ['or-in-target']);
    eq(codes('20 Kettlebell Swing @ 24kg or 20 Dumbbell Snatch'), []);
  });
});

describe('A or B — a `choice:` block', () => {
  const src = 'choice:\n  - 5 Back Squats @ 80% x5, rest 2min\n  // when it rains\n  - 400m Run, unscored\n  - 20cal Row @ RPE 8';
  it('gives each line what is on it, and writes it back', () => {
    eq(format(doc(src)).trim(), src);
    eq(alternatives(doc(src).body[0] as Step).map((s) => s.flags), [[], ['unscored'], []]);
  });
  it('reports a line indented under one, and keeps it', () => {
    const p = parse('choice:\n  - 400m Run\n    note: "easy"\n  - 20cal Row');
    eq(p.errors.length, 1);
    ok(/note: "easy"/.test(format(p.workout)));
  });
  it('gives a line the sets above it, and a rest between them', () => {
    const [, b] = alternatives(doc('choice:\n  - 5x5 Back Squat\n  - Front Squat, rest 2min').body[0] as Step);
    eq([b.sets, (b.rest?.duration as any)?.seconds, b.unknown], [5, 120, undefined]);
  });
  it('takes an `or` on one of its lines as two more choices', () => {
    eq(format(doc('choice:\n  - 800m Run or 25cal Bike\n  - 20cal Row')),
      'choice:\n  - 800m Run\n  - 25cal Bike\n  - 20cal Row\n');
  });
  it('is what `fmt` writes when one line cannot say it', () => {
    // `Thruster @ 95lb or Burpee` would read back as a load called that.
    const men = resolve(doc('21-15-9:\n  - Thruster (65lb/95lb) or Burpee'), 'men').workout;
    eq(format(men), '21-15-9:\n  choice:\n    - Thrusters @ 95lb\n    - Burpees\n');
  });
});

describe('A or B — on the board and in the totals', () => {
  it('shows each with its own load, and what they share once', () => {
    eq(cue('20 Kettlebell Swing @ 24kg or 15 Dumbbell Snatch @ 50lb').label,
      '20 Kettlebell Swings @ 24kg or 15 Dumbbell Snatches @ 50lb');
    eq(cue('10 Squat or Lunge @ 50lb').label, '10 Squats or Lunges @ 50lb');
    eq(cue('21-15-9 @ 95lb:\n  - Thruster or Burpee').label, '21 Thrusters or Burpees @ 95lb');
  });
  it('steps every alternative by the round', () => {
    const labels = (compile(doc('3 rounds:\n  - 8 Pull-Up or 12 Ring Row, +1 each round')).root.items[0] as any)
      .items.map((r: any) => r.items[0].label);
    eq(labels, ['8 Pull-Ups or 12 Ring Rows', '9 Pull-Ups or 13 Ring Rows', '10 Pull-Ups or 14 Ring Rows']);
  });
  it('records what was offered, each with its own side and round', () => {
    const work = (l: string) => run(compile(doc(`AMRAP 10min:\n  - ${l}`))).cues[0];
    eq(work('10 Curl (each arm) @ 20lb or 12 Row @ 50lb').work, '10 Curls each arm or 12 Rows');
    eq(work('8 Pull-Up or 12 Ring Row, +1 each round').workAt!(3), '10 Pull-Ups or 14 Ring Rows');
    eq(work('8 Pull-Up or Ring Row, +1 each round').workAt!(3), '10 Pull-Ups or Ring Rows');
  });
  it('leaves an unscored step out of tonnage', () => {
    eq(tonnage(compile(doc('3 rounds:\n  - 10 Deadlift or Swing @ 100kg, unscored'))).kg, 0);
    eq(volume(compile(doc('3 rounds:\n  - 10 Deadlift or Swing, unscored'))).totals.reps, 30);
  });
  it('picks a division for every alternative', () => {
    const w = doc('10 Burpee or Deadlift (155lb/225lb)');
    eq(divisions(w), ['women', 'men']);
    eq(format(resolve(doc('10 Deadlift (155lb/225lb) or 20 Swing (35lb/53lb)'), 'women').workout).trim(),
      '- 10 Deadlifts @ 155lb or 20 Swings @ 35lb');
  });
});

describe('A or B — `fmt` changes nothing the parser can see', () => {
  const LEADS = ['10 ', '', '5x5 ', '12/leg ', '1min max ', '1min max cal ', '400m ', '8..1 ', '3 sets of '];
  const TRAILS = ['', ' @ 50lb', ' (75/105)', ' each arm', ' x3', ' shared', ' left arm', ', unscored', ', unbroken',
    ', tempo 30X1', ', +1 each round', ', note: "easy"', ', rest 2min', ', count cal', ', wibble', ' @ 20lb to 9ft',
    ' @ heavy, building', ' (wibble)', ' (split) @ 24kg, unscored, note: "x"'];
  // Reading back is what is compared, so the plural `fmt` writes is not a change,
  // and neither is the order the fields were set in.
  const seen = (src: string) => JSON.stringify(doc(src), (k, v) => (
    ['line', 'optionsForm'].includes(k) ? undefined : typeof v === 'string' ? v.replace(/^(Lunge|Curl)s$/, '$1')
      : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));

  it('over 600 lines made of every pair of parts', () => {
    // Every trail meets every other; the leads and the three shapes go round.
    let n = 0;
    for (const [i, a] of TRAILS.entries()) for (const [j, b] of TRAILS.entries()) {
      const [x, y] = [LEADS[(i + 2 * j) % LEADS.length], LEADS[(3 * i + j + 1) % LEADS.length]];
      // Two answers about one count, held rather than read: covered above.
      if (`${x}${y}`.includes('..') && /x3|each round|rest/.test(a + b)) continue;
      for (const src of [`3 rounds:\n  - ${x}Lunge${a} or ${y}Curl${b}\n`,
        `21-15-9:\n  choice:\n    - ${x}Lunge${a}\n    - ${y}Curl${b}\n`]) {
        const once = format(doc(src));
        eq(format(doc(once)), once, src);
        eq(seen(once), seen(src), src);
        n++;
      }
    }
    ok(n > 600, `only ${n}`);
  });
});
