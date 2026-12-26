/**
 * Correctness, not stability. Round-tripping proves the parser and formatter
 * agree with each other; it does not prove either is right. These assertions
 * pin the AST to what the workout actually means.
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { format } from '../src/format.ts';
import { compile } from '../src/timeline.ts';
import type { Block, Step, Rest, Interrupt } from '../src/ast.ts';

const dir = join(dirname(fileURLToPath(import.meta.url)), '../../../examples/corpus');
const load = (f: string) => parse(readFileSync(join(dir, f), 'utf8')).workout;
const b = (n: unknown) => n as Block;
const s = (n: unknown) => n as Step;

describe('structure', () => {
  it('Fran is a ladder of two movements inside a for-time block', () => {
    const top = b(load('04-fran.wdl').body[0]);
    eq(top.score?.primary, 'time');
    ok(top.score?.implied, 'for time is implied by the header');
    const ladder = b(top.children[0]);
    eq(ladder.type, 'ladder');
    eq(ladder.scheme, [21, 15, 9]);
    eq(ladder.children.map((c) => s(c).movement), ['Thrusters', 'Pull-Ups']);
  });

  it('Annie descends 50 to 10', () => {
    const ladder = b(b(load('08-annie.wdl').body[0]).children[0]);
    eq(ladder.scheme, [50, 40, 30, 20, 10]);
  });

  it('DT states its load once on the header and inherits it', () => {
    const top = b(load('12-dt.wdl').body[0]);
    eq(top.type, 'repeat');
    eq(top.count, 5);
    eq(top.inherited.length, 1);
    eq(top.inherited[0], { kind: 'load', load: { kind: 'absolute', value: 155, unit: 'lb' } });
    ok(top.children.every((c) => s(c).targets.length === 0), 'no step repeats the load');
  });

  it('Kalsu is an interrupt overlay, not a sequence', () => {
    const top = b(load('17-kalsu.wdl').body[0]);
    eq(s(top.children[0]).quantity, { kind: 'reps', value: 100 });
    const int = top.children[1] as Interrupt;
    eq(int.node, 'interrupt');
    eq(int.every, { kind: 'duration', seconds: 60 });
    eq(s(int.body[0]).movement, 'Burpees');
  });

  it('Murph partitions freely and carries a vest', () => {
    const top = b(load('14-murph.wdl').body[0]);
    eq(top.equipment, ['20lb Vest']);
    const tally = top.children.find((c) => c.node === 'block' && c.type === 'tally') as Block;
    ok(tally, 'has a tally block');
    eq(tally.children.map((c) => s(c).quantity), [
      { kind: 'reps', value: 100 }, { kind: 'reps', value: 200 }, { kind: 'reps', value: 300 },
    ]);
  });

  it('Death by Burpees is unbounded and ascends by one', () => {
    const top = b(load('20-death-by-burpees.wdl').body[0]);
    eq(top.type, 'clock');
    ok(top.untilFailure, 'runs until failure');
    eq(s(top.children[0]).perRound, { delta: 1, unit: 'reps' });
    eq(load('20-death-by-burpees.wdl').score?.primary, 'rounds');
  });

  it('Open 25.1 ascends two of its three movements', () => {
    const top = b(load('24-open-25-1.wdl').body[0]);
    eq(top.type, 'amrap');
    eq(top.children.map((c) => s(c).perRound?.delta ?? null), [3, 3, null]);
  });

  it('the remainder step is a max, not an open step', () => {
    const top = b(load('27-remainder.wdl').body[0]);
    eq(top.type, 'clock');
    eq(top.every, { kind: 'duration', seconds: 180 });
    eq(top.count, 5);
    eq(s(top.children[1]).quantity, { kind: 'max' });
  });

  it('Chelsea ends the workout on overrun', () => {
    const top = b(load('10-chelsea.wdl').body[0]);
    eq(top.onOverrun, 'fail');
    eq(top.duration, { kind: 'duration', seconds: 1800 });
  });

  it('the swim send-off is the same container as an EMOM', () => {
    const swim = b(load('38-swim-send-off.wdl').body[0]);
    const emom = b(load('10-chelsea.wdl').body[0]);
    eq(swim.type, emom.type);
    eq(swim.every, { kind: 'duration', seconds: 105 });
    eq(swim.count, 10);
  });
});

describe('prescriptions', () => {
  it('Linda loads relative to bodyweight', () => {
    const ladder = b(b(load('15-linda.wdl').body[0]).children[0]);
    eq(ladder.children.map((c) => s(c).targets[0]), [
      { kind: 'load', load: { kind: 'multiple', value: 1.5, of: 'BW' } },
      { kind: 'load', load: { kind: 'multiple', value: 1, of: 'BW' } },
      { kind: 'load', load: { kind: 'multiple', value: 0.75, of: 'BW' } },
    ]);
  });

  it('5/3/1 ends on a floor-then-open set', () => {
    const sec = b(load('30-5-3-1-week-1.wdl').body[0]);
    eq(sec.type, 'section');
    eq(sec.children.map((c) => s(c).quantity.kind), ['reps', 'reps', 'floor']);
    eq(s(sec.children[2]).targets[0], { kind: 'load', load: { kind: 'percent', value: 85, of: 'TM' } });
  });

  it('a later block references an earlier one by label', () => {
    const w = load('32-cross-block-reference.wdl');
    eq(b(w.body[0]).label, 'heavy-single');
    eq(s(b(w.body[1]).children[0]).targets[0],
       { kind: 'load', load: { kind: 'percent', value: 85, of: 'heavy-single' } });
  });

  it('the rowing pyramid is a distance scheme with dynamic rest', () => {
    const ladder = b(load('36-rowing-pyramid.wdl').body[0]);
    eq(ladder.type, 'ladder');
    eq(ladder.scheme, [250, 500, 750, 1000, 750, 500, 250]);
    eq(ladder.schemeUnit, 'm');
    eq((ladder.children[1] as Rest).dynamic, 'equal-to-work');
  });

  it('Hyrox carries two implements, not one', () => {
    const carry = b(load('39-hyrox-open.wdl').body[0]).children
      .map(s).find((x) => x.movement === 'Farmers Carry')!;
    eq(carry.targets[0], { kind: 'load', load: { kind: 'absolute', value: 24, unit: 'kg', implements: 2 } });
    eq(carry.quantity, { kind: 'distance', value: 200, unit: 'm' });
  });

  it('Hyrox divisions are variants, not separate workouts', () => {
    const v = load('39-hyrox-open.wdl').variants!;
    eq(Object.keys(v), ['women']);
    eq(v.women['sled-push'], '102kg');
    eq(v.women['wall-ball'], '6kg to 9ft');
  });
});

describe('laterality and teams', () => {
  it('Mary splits pistols across legs', () => {
    const top = b(load('11-mary.wdl').body[0]);
    eq(s(top.children[1]).laterality, 'split');
    eq(s(top.children[1]).quantity, { kind: 'reps', value: 10 });
  });

  it('Open 24.1 selects a side rather than a counting mode', () => {
    const ladder = b(b(load('21-open-24-1.wdl').body[0]).children[0]);
    const snatches = ladder.children.map(s).filter((x) => x.movement === 'DB Snatches');
    eq(snatches.map((x) => x.side), ['first', 'second']);
    ok(snatches.every((x) => x.laterality === undefined), 'a side selector needs no counting mode');
  });

  it('a partner workout shares totals and marks synchronized reps', () => {
    const team = b(load('02-partner-amrap.wdl').body[0]);
    eq(team.type, 'team');
    eq(team.count, 2);
    eq(b(team.children[0]).children.map((c) => s(c).team), ['synchronized', 'shared', 'shared']);
  });
});

describe('scoring', () => {
  it('Barbara scores every round separately', () => {
    eq(load('09-barbara.wdl').score?.perRound, true);
  });

  it('Fight Gone Bad measures calories on a duration-completed step', () => {
    const row = b(load('18-fight-gone-bad.wdl').body[0]).children
      .map(s).find((x) => x.movement === 'Row')!;
    eq(row.quantity, { kind: 'duration', seconds: 60 });
    eq(row.measures, 'calories');
    eq(load('18-fight-gone-bad.wdl').score?.primary, 'reps');
  });

  it('Tabata This aggregates per block and sums across blocks', () => {
    const w = load('19-tabata-this.wdl');
    const seq = b(w.body[0]);
    const rounds = seq.children.filter((c) => c.node === 'block' && c.type === 'repeat') as Block[];
    eq(rounds.length, 5);
    ok(rounds.every((r) => r.score?.aggregate === 'min' && r.score?.perRound), 'each block takes its lowest round');
    eq(w.score?.aggregate, 'sum');
  });

  it('CrossFit Total takes the best of each set of attempts', () => {
    const w = load('33-crossfit-total.wdl');
    const attempts = b(w.body[0]).children as Block[];
    eq(attempts.map((a) => a.type), ['attempts', 'attempts', 'attempts']);
    eq(attempts.map((a) => a.count), [3, 3, 3]);
    ok(attempts.every((a) => a.score?.primary === 'best'), 'each lift scores its best attempt');
    eq(w.score?.aggregate, 'sum');
  });

  it('Open 25.3 records a tiebreak at every wall-walk set', () => {
    const w = load('26-open-25-3.wdl');
    const marked = b(w.body[0]).children.map(s).filter((x) => x.flags.includes('tiebreak'));
    eq(marked.length, 5);
    eq(w.score?.tiebreak, 'checkpoints');
    // `on cap: reps` is the default and no longer written out — stating the
    // default was the only reason the score needed a nested object at all.
    eq(w.score?.onCap, undefined);
  });

  it('a cap is recorded separately from the score', () => {
    eq(b(load('25-open-25-2.wdl').body[0]).cap, { kind: 'duration', seconds: 720 });
  });
});

describe('pick one of', () => {
  const step = (src: string) => (parse(`sequence:\n${src}\n`).workout.body[0] as any).children[0];
  const canon = (src: string) => format(parse(`sequence:\n${src}\n`).workout).trim();

  it('takes `or`, `/` and `|` as the same thing', () => {
    for (const src of ['  - 30cal Bike or Row', '  - 30cal Bike/Row', '  - 30cal Bike|Row']) {
      eq(step(src).options?.map((o: any) => o.movement), ['Bike', 'Row'], src);
    }
  });

  it('gives an option with no measure of its own the first one’s', () => {
    // `1min Bike or Row` is a minute of either, and nobody writes the minute twice.
    const s = step('  - 1min Bike or Row or SkiErg');
    eq(s.options.map((o: any) => o.quantity.seconds), [60, 60, 60]);
  });

  it('lets each option carry its own, which is how a run becomes a machine', () => {
    const s = step('  - 800m Run or 25cal Bike or 20cal Row');
    eq(s.options.map((o: any) => [o.movement, o.quantity.kind]),
       [['Run', 'distance'], ['Bike', 'calories'], ['Row', 'calories']]);
  });

  it('does not cut a movement whose name contains a slash', () => {
    eq(step('  - 10 3/4 Sit-Up').options, undefined);
    eq(step('  - 10 3/4 Sit-Up').movement, '3/4 Sit-Up');
  });

  it('does not cut a movement whose name has a word ending in `or` (OR1)', () => {
    // `Floor Press` was read as `Flo` or `Press`: the separator was tested at
    // every character, so the `or` at the end of `Floor` matched.
    for (const name of ['Floor Press', 'Dumbbell Floor Press', 'Adductor', 'Door Pull', 'Mirror Climber']) {
      const st = step(`  - 10 ${name}`);
      eq(st.options, undefined, name);
      eq(st.movement, name);
    }
  });

  it('reads a set count in front of any amount, as the tree the trailing spelling makes', () => {
    // Field order is not meaning, and the two spellings set fields in different orders.
    const bare = (line: string) => Object.entries({ ...step(`  - ${line}`), line: 0 }).sort();
    for (const amount of ['10', '8-12', '5+', '30s', '1min30s', '400m', '5km', '15cal', 'max', '1min max']) {
      const want = bare(`${amount} Row x3`);
      for (const lead of ['3x', '3 x ', '3X', '3×', '3 × ', '3 sets of ', '3 sets x ', '3 sets ', '3 rounds of ']) {
        eq(bare(`${lead}${amount} Row`), want, `${lead}${amount} Row`);
      }
      for (const tail of [' x 3', ' ×3', ' x3 sets', ' for 3 sets', ', 3 sets', ', x3']) {
        eq(bare(`${amount} Row${tail}`), want, `${amount} Row${tail}`);
      }
    }
  });

  it('reads an amount after the movement as the tree the amount in front makes', () => {
    const bare = (line: string) => Object.entries({ ...step(`  - ${line}`), line: 0 }).sort();
    for (const amount of ['5x5', '3x8-12', '3 x 10', '3×10', '1x5+', '3x30s', '4 x 500m', '3xmax', '3 sets of 10',
      '5k', '400m', '30 seconds', '15cal', '8-12', '10 reps', '3x12/leg']) {
      const want = bare(`${amount} Row @ RPE 8`);
      eq(bare(`Row ${amount} @ RPE 8`), want, `Row ${amount} @ RPE 8`);
      eq(bare(`Row, ${amount}, @ RPE 8`), want, `Row, ${amount}, @ RPE 8`);
    }
    eq(bare('Row @ 95lb 5x5'), bare('5x5 Row @ 95lb'));
    eq(step('  - Run 800m or Row 1k').options!.map((o) => o.quantity),
      [{ kind: 'distance', value: 800, unit: 'm' }, { kind: 'distance', value: 1, unit: 'km' }]);
  });

  it('does not let a second amount replace the first, or a name lose its number', () => {
    const lunge = step('  - 20 Walking Lunge 50ft');
    eq([lunge.movement, lunge.quantity, lunge.unknown], ['Walking Lunge', { kind: 'reps', value: 20 }, ['50ft']]);
    const press = step('  - Bench Press 4x5, 1x5+');
    eq([press.sets, press.quantity, press.unknown], [4, { kind: 'reps', value: 5 }, ['1x5+']]);
    for (const name of ['Bear Walk 2', 'Kettlebell Figure 8', 'Limber 11', 'Run Until 5']) {
      eq(step(`  - ${name}`).movement, name);
    }
    eq(step('  - 400m Run @ 95% 5k').targets, [{ kind: 'load', load: { kind: 'percent', value: 95, of: '5k' } }]);
  });

  it('leaves a name alone when it only looks like the end of an amount', () => {
    // A unit that stops mid-word is not a unit, and a number that says *which*
    // movement is not a count.
    for (const name of ['c&j', 'Foot-SMR', 'X Abs', 'Round The World Shoulder Stretch', 'K-Tape Walk',
      '45 degree Back Extension', '2 Handed Kettlebell Swing', '3 Way Calf Raise']) {
      const st = step(`  - 10 ${name}`);
      eq(st.movement, name, name);
      eq(st.quantity, { kind: 'reps', value: 10 }, name);
      eq(st.sets, undefined, name);
    }
    eq(step('  - 45 degree Back Extension').movement, '45 degree Back Extension');
    eq(step('  - 2x35lb Farmers Carry').sets, undefined, 'a load is not a set count');
  });

  it('reads one duration the same way on a step, a header, a rest and an interval', () => {
    // Three rules read a duration until 2026-12-26 and they had drifted: `20 min`
    // was a step and not an AMRAP, `1 min 30 s` a rest and not a step.
    const spellings: [string, number][] = [
      ['90s', 90], ['90 s', 90], ['90sec', 90], ['90 seconds', 90], ['90-second', 90], ['1:30', 90],
      ['1min30s', 90], ['1 min 30 sec', 90], ['1 minute 30 seconds', 90], ['1.5 min', 90],
      ['20 min', 1200], ['20 mins', 1200], ['20-minute', 1200], ['1 hr', 3600], ['1h30min', 5400],
      ['1 hour 30 minutes', 5400], ['1:04:19', 3859],
    ];
    const body = (src: string) => parse(src).workout.body[0] as any;
    for (const [text, seconds] of spellings) {
      const want = { kind: 'duration', seconds };
      eq(body(`- ${text} Row`).quantity, want, `step ${text}`);
      eq(body(`AMRAP ${text}:\n  - 5 Burpee`).duration, want, `AMRAP ${text}`);
      eq(body(`every ${text} x 5:\n  - 5 Burpee`).every, want, `every ${text}`);
      eq(body(`3 rounds, cap ${text}:\n  - 5 Burpee`).cap, want, `cap ${text}`);
      eq(body(`3 rounds:\n  work ${text}: Burpee\n  rest ${text}`).children[0].duration, want, `work ${text}`);
      eq(body(`3 rounds:\n  - 5 Burpee\n  rest ${text}`).children[1].duration, want, `rest ${text}`);
    }
  });

  it('does not read a qualifier word out of the middle of a name', () => {
    // The same shape as the `or` bug: `each`, `per` and `alt` were tested at every
    // character, so a word that merely *ends* in one lost its tail to a qualifier.
    for (const name of ['Standing Reach', 'Sit and Reach', 'Upper Arm', 'Super Side', 'Copper Hand', 'Basalt']) {
      const st = step(`  - 10 ${name}`);
      eq(st.movement, name, name);
      eq(st.laterality, undefined, name);
      eq(st.team, undefined, name);
    }
  });

  it('still reads a qualifier that starts a word', () => {
    const arm = step('  - 10 Burpee each arm');
    eq([arm.movement, arm.laterality, arm.limb], ['Burpee', 'per-side', 'arm']);
    eq(step('  - 10 DB Curl (each arm)').movement, 'DB Curl');
    eq(step('  - 10 DB Curl right arm').side, 'right');
    eq(step('  - 10 Curl alt').laterality, 'split');
    eq(step('  - 10 Thruster@95lb').movement, 'Thruster');
  });

  it('still cuts at a real `or` after a word that ends in `or`', () => {
    const st = step('  - 10 Floor Press or Bench Press');
    eq(st.options.map((o: any) => o.movement), ['Floor Press', 'Bench Press']);
    eq(canon('  - 10 Door Pull OR Row'), 'sequence:\n  - 10 Door Pulls or Rows');
  });

  it('reads the block form, and writes it back as a block', () => {
    const src = '  choice:\n    - 800m Run\n    - 25cal Bike\n    - 20cal Row';
    eq(step(src).options.map((o: any) => o.movement), ['Run', 'Bike', 'Row']);
    eq(step(src).optionsForm, 'block');
    eq(canon(src), `sequence:\n${src}`, 'the shape it was written in survives');
  });

  it('is one step however many ways there are to do it', () => {
    // The athlete does one of them, so it takes one place in the order.
    const t = compile(parse('sequence:\n  choice:\n    - 800m Run\n    - 25cal Bike\n').workout);
    eq((t.root.items[0] as any).items.length, 1);
  });

  it('prescribes the first, so analysis reads what you would do by default', () => {
    const s = step('  - 800m Run or 25cal Bike');
    eq(s.movement, 'Run');
    eq(s.quantity, { kind: 'distance', value: 800, unit: 'm' });
  });

  it('reports a choice with nothing in it', () => {
    const r = parse('sequence:\n  choice:\n');
    ok(r.errors[0].message.includes('nothing to choose between'), JSON.stringify(r.errors));
  });
});

describe('Rx by division', () => {
  const step = (src: string) => (parse(`sequence:\n  ${src}\n`).workout.body[0] as any).children[0];
  const canon = (src: string) => format(parse(`sequence:\n  ${src}\n`).workout).trim().split('\n')[1].trim();

  it('takes the larger number as the men’s, whichever side it is written on', () => {
    // Position is the usual convention and is not safe: whiteboards write
    // `95/65` meaning men first, so reading position would put the heavier bar
    // on the lighter athlete for anyone who writes it the other way round.
    for (const src of ['- 10 Deadlifts (105lb/145lb)', '- 10 Deadlifts (145lb/105lb)']) {
      eq(step(src).rx.women.value, 105, src);
      eq(step(src).rx.men.value, 145, src);
    }
  });

  it('lets a label say something magnitude would not', () => {
    const s = step('- 10 Deadlifts (women 145lb / men 105lb)');
    eq(s.rx.women.value, 145, 'the label wins over the heavier-is-men rule');
    eq(s.rx.men.value, 105);
  });

  it('shares a unit written on one side only, and allows none at all', () => {
    eq(step('- 10 Deadlifts (105/145lb)').rx.women.unit, 'lb');
    eq(step('- 20cal Row (15/20)').rx.women.unit, undefined, 'bare numbers stay bare');
  });

  it('takes it off the movement name', () => {
    // Left in, it became a movement called `Deadlifts (105lb/145lb)`, which
    // resolved to nothing and took the step out of every rule's sight — and
    // then had an `s` appended by the pluralizer.
    eq(step('- 10 Deadlifts (105lb/145lb)').movement, 'Deadlifts');
  });

  it('writes it back labelled, whichever way it came in', () => {
    // `(105/145)` is readable once you know the rule; the explicit form needs
    // no rule, and canonical output is where the ambiguity should stop.
    eq(canon('- 10 Deadlifts (105lb/145lb)'), '- 10 Deadlifts (women 105lb / men 145lb)');
    eq(canon('- 10 Deadlifts (145lb/105lb)'), '- 10 Deadlifts (women 105lb / men 145lb)');
  });

  it('leaves alone what is not a division pair', () => {
    eq(step('- 10 3/4 Sit-Up').rx, undefined);
    eq(step('- 10 3/4 Sit-Up').movement, '3/4 Sit-Up');
    eq(step('- 10 Dumbbell Curl (split)').rx, undefined, 'a laterality qualifier is not a pair');
    eq(step('- 30cal Bike/Row').rx, undefined, 'nor is a choice of movement');
  });
});

/**
 * Unknown, and the line between it and a note.
 *
 * Both are free text a step carries and neither means anything to execution, so
 * it would be easy to file them together — which is precisely what the parser
 * did until 2026-08-15, and the cost was not tidiness. A note is *written for
 * the athlete* and is rendered; an unknown is a token the parser could not read
 * and is shown to nobody as a cue. Conflated, every unknown quietly became a
 * note, and `- 10min Bike, warmup pace` exported as a warmup segment.
 */
describe('unknown text', () => {
  const step = (src: string) => (parse(`sequence:\n  ${src}\n`).workout.body[0] as any).children[0];
  const canon = (src: string) => format(parse(`sequence:\n  ${src}\n`).workout).trim().split('\n')[1].trim();
  const block = (src: string) => parse(`${src}\n  - 10 Push-Up\n`).workout.body[0] as any;

  it('holds what it cannot read, apart from what it can', () => {
    const one = step('- 10 Thruster, note: "keep the elbows up", with a band');
    eq(one.notes, ['keep the elbows up'], 'the authored note');
    eq(one.unknown, ['with a band'], 'and the text nobody taught the parser');
  });

  it('keeps an unknown out of the flags a header defines', () => {
    const one = block('3 rounds, unbroken, wibble:');
    eq(one.flags, ['rounds', 'unbroken']);
    eq(one.unknown, ['wibble']);
  });

  it('carries none of it into the timeline', () => {
    // The whole of "inert": a cue is what the athlete is shown and what every
    // exporter reads, so text the parser did not understand must not reach one.
    const w = parse('sequence:\n  - 10 Thruster, note: "elbows up", warmup pace\n').workout;
    const cue = (compile(w).root as any).items[0].items[0];
    eq(cue.notes, ['elbows up']);
    eq(cue.unknown, undefined, 'a timeline step has no unknown to read');
    eq(cue.label, '10 Thrusters', 'and the label says only what was understood');
  });

  it('writes it back where it can be read again', () => {
    // Text survival is the requirement; the position is normalised, like every
    // other modifier's. An unknown re-parses as an unknown because a bare phrase
    // after a comma is exactly what the `unknown` production matches.
    eq(canon('- 10 Thruster, with a band'), '- 10 Thrusters, with a band');
    eq(step('- 10 Thrusters, with a band').unknown, ['with a band']);
    // And the header, which had the same defect one level up.
    eq(format(parse('3 rounds, wibble:\n  - 10 Push-Up\n').workout).trim().split('\n')[0],
      '3 rounds, wibble:');
    eq(block('3 rounds, wibble:').unknown, ['wibble']);
  });

  /**
   * **Every note comes back a note, whichever spelling it wears.**
   *
   * This is the property that made the `note:` marker load-bearing: once a bare
   * phrase means *unrecognized*, a note emitted bare would come back an unknown
   * and one `wdl fmt` would demote something written for the athlete into
   * something nothing renders. The list is deliberately mixed — spellings the
   * grammar reads bare (`alternating`, `ramp …`, `wearing …`), spellings that
   * would be read as something else entirely (`unbroken` is a flag, `x3` is a
   * set count), one that only quoting survives (a comma), and the two an
   * importer writes (`warmup`, `cooldown`), because that is where the round trip
   * used to work only by accident.
   */
  it('writes a note in a spelling that comes back a note', () => {
    for (const n of ['alternating', 'ramp 50% -> 75% FTP', 'wearing a 20lb vest',
                     'keep the elbows up', 'warmup', 'cooldown', 'unbroken', 'x3',
                     'hold at the top, then lower']) {
      const w = parse('sequence:\n  - 10 Thruster\n').workout;
      ((w.body[0] as any).children[0] as Step).notes.push(n);
      const back = step(format(w).trim().split('\n')[1].trim());
      eq(back.notes, [n], `\`${n}\` must survive as a note`);
      eq(back.unknown, undefined, `\`${n}\` must not become an unknown`);
    }
  });
});
