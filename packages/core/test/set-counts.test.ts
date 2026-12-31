/**
 * A set count survives `fmt`, whatever stands in front of it (DEC-066).
 *
 * `5x5 Back Squat @ RPE 8` used to come out as `@ RPE 8 x5`, which reads as eight
 * sets of five. Every check on `fmt` passed: they ask whether a *second* format
 * changes anything, and the damage was done by the first. So these compare what the
 * line meant with what its formatted text means.
 */
import { describe, it, eq } from './lib.ts';
import { parse } from '../src/parse.ts';
import { format } from '../src/format.ts';
import { pluralize } from '../src/fold.ts';
import { allCases, strip } from './golden/vocabulary.ts';
import type { Step } from '../src/ast.ts';

const step = (line: string): Step => parse(`- ${line}`).workout.body[0] as Step;
const fmt = (line: string): string => format(parse(`- ${line}`).workout).trim().replace(/^- /, '');

/**
 * What a tree says, without what `fmt` may change on purpose: the plural of a name,
 * the order of flags, the wording of a score, an axis nobody stated (`(per-side)` is
 * `(each side)`), whether lines were indented into their block or adopted by it, and
 * whether a choice is on one line, and whether a Tabata's blocks were written out. Nor the `@wdl` line, which it brings up to date.
 */
const meaning = (src: string): string => JSON.stringify(strip(parse(src).workout), (k, v) => (
  k === 'wdl' || k === 'adopted' || k === 'bare' || k === 'made' || k === 'headerWords' || k === 'optionsForm' || k === 'raw' || (k === 'limb' && v === 'side') ? undefined
    : k === 'movement' ? pluralize(v)
      : k === 'flags' ? [...v].sort() : v));

/** The line means the same after one `fmt`, and a second one changes nothing. */
function survives(src: string) {
  const once = format(parse(src).workout);
  eq(meaning(once), meaning(src), `${src.trim()} -> ${once.trim()}`);
  eq(format(parse(once).workout), once, `second fmt of ${src.trim()}`);
}

/** One or more of every kind of target spec §7 names, and prose it does not. */
const TARGETS = [
  '100kg', '225lb', '2x24kg', '1.5pood', '95', '80%', '80% 1RM', '85% of heavy-single', '1.5x BW',
  'of heavy-single', 'of week 1', 'heavy', '24in', '9kg to 10ft', '1:45/500m', '5k pace', '200W',
  '95% FTP', 'power zone 3', 'Z2', '140bpm', '24spm', 'easy',
  'RPE 8', 'rpe 9', 'RPE 7.5', 'RPE 7-8', 'RPE8', 'RPE 8 or less', 'RIR 2',
  'tempo 3010', 'tempo 30X1', 'tempo 3-0-1-0', 'tempo 3 0 1 0',
  'zone 2', 'HR zone 2', 'level 5', 'damper 5', 'cadence 90', 'gear 3 of 7',
];

describe('set counts — after any target', () => {
  for (const target of TARGETS) {
    it(`@ ${target}`, () => {
      const lines = [
        ...['3x5', '3x30s', '3x500m', '3xmax', '3x8-12', '3 sets of'].map((lead) => `${lead} Back Squat @ ${target}`),
        ...[', rest 2min', ' shared', ' @tiebreak', ', unbroken'].map((tail) => `3x5 Back Squat @ ${target}${tail}`),
      ];
      for (const line of lines) {
        eq(step(line).sets, 3, line);
        survives(`- ${line}\n`);
      }
    });
  }

  it('after a name that ends in a number', () => {
    for (const lead of ['3x5', '3x30s', '3 sets of']) survives(`- ${lead} Bear Walk 2\n`);
  });

  it('is written behind a comma after a bare number, and as xN otherwise', () => {
    eq(fmt('5x5 Back Squat @ RPE 8'), '5 Back Squats @ RPE 8, 5 sets');
    eq(fmt('5x5 Back Squat @ RPE 8, rest 2min'), '5 Back Squats @ RPE 8, 5 sets, rest 2min');
    eq(fmt('3 sets of Bear Walk 2'), 'Bear Walk 2, 3 sets');
    eq(fmt('1x5 Back Squat @ RPE 8'), '5 Back Squats @ RPE 8, 1 set');
    for (const t of ['RPE 7.5', 'RPE 7-8', 'tempo 3-0-1-0', 'tempo 30X1', 'damper 5']) {
      eq(fmt(`5x5 Back Squat @ ${t}`), `5 Back Squats @ ${t}, 5 sets`);
    }
    eq(fmt('5x5 Back Squat @ 100kg'), '5 Back Squats @ 100kg x5');
    eq(fmt('3x500m Row @ Z2'), '500m Row @ Z2 x3');
    eq(fmt('5x5 Back Squat @ RPE 8 shared'), '5 Back Squats @ RPE 8 shared x5');
  });

  it('survives in every place a step can stand', () => {
    for (const src of [
      '- 5x5 Back Squat @ RPE 8 or 3x3 Front Squat @ RPE 7\n',
      '- 5x5 Back Squat or Front Squat @ RPE 8\n',
      'choice:\n  - 5x5 Back Squat @ RPE 8\n  - 3x500m Row @ zone 2\n',
      'E2MOM 10min:\n  min 1: 3x5 Back Squat @ RPE 8\n  min 2: rest\n',
      '5-3-1:\n  - 3 sets of Back Squat @ RPE 8\n',
      'strength:\n  - 5x5 Back Squat @ RPE 8, rest 2min\n',
    ]) survives(src);
  });
});

describe('set counts — xN after a word and its number', () => {
  const five = (line: string, text: string) => {
    const s = step(line);
    eq([s.sets, s.quantity, s.targets.map((t) => (t as { text?: string }).text), s.unknown],
      [5, { kind: 'reps', value: 5 }, [text], undefined], line);
  };

  it('is the set count, as fmt wrote it from 2026-12-26 to 2026-12-29', () => {
    for (const t of ['RPE 8', 'RIR 2', 'zone 2', 'HR zone 2', 'level 5', 'tempo 3010', 'tempo 30X1']) {
      five(`5 Back Squat @ ${t} x5`, t);
      five(`5 Back Squat @ ${t} x 5`, t);
      five(`Back Squat @ ${t} 5x5`, t);
      five(`Back Squat @ ${t} 5 x 5`, t);
    }
  });

  it('leaves an amount after a target that is whole without one', () => {
    for (const t of ['heavy', '225lb', '80% 1RM', 'easy', 'marathon pace']) {
      for (const amount of ['5x5', '5 x 5', '5 x5']) {
        const s = step(`Back Squat @ ${t} ${amount}`);
        eq([s.sets, s.quantity], [5, { kind: 'reps', value: 5 }], `@ ${t} ${amount}`);
      }
    }
  });

  it('leaves a number that more than a set count follows', () => {
    const km = { kind: 'distance', value: 1, unit: 'km' };
    const min = (n: number) => ({ kind: 'duration', seconds: n * 60 });
    for (const [line, sets, quantity] of [
      ['Run @ tempo 5 x 1km', 5, km], ['Run @ tempo 10x1 km', 10, km], ['Run @ tempo 10x 1km', 10, km],
      ['Run @ tempo 12x1 min, rest 1min', 12, min(1)], ['Bike @ zone 2 x 20min', 2, min(20)],
      ['Back Squat @ tempo 10x5', 10, { kind: 'reps', value: 5 }],
      ['Back Squat @ RPE 8 x 5 reps', 8, { kind: 'reps', value: 5 }],
      ['Back Squat @ RPE 8 x 8-12', 8, { kind: 'range', min: 8, max: 12 }],
      ['Row @ level 5 rounds', 5, { kind: 'open' }],
    ] as const) {
      const s = step(line);
      eq([s.sets, s.quantity], [sets, quantity], line);
    }
  });

  it('on a block header, which has no set count to lose', () => {
    for (const t of ['RPE 8', 'tempo 30X1', 'zone 2']) {
      const { workout, errors } = parse(`3 rounds @ ${t}:\n  - 5 Back Squat\n`);
      eq([errors.length, (workout.body[0] as { inherited: { text: string }[] }).inherited[0].text], [0, t]);
      survives(`3 rounds @ ${t}:\n  - 5 Back Squat\n`);
    }
  });
});

/** Lost by `fmt` today, each in known-debts. One that starts surviving fails here. */
const LOST_BY_FMT = ['block/modifier :: as label'];

describe('fmt keeps the meaning', () => {
  it('of every form in the vocabulary that reads', () => {
    const changed = allCases()
      .filter(({ src }) => !parse(src).errors.length)
      .filter(({ src }) => {
        const once = format(parse(src).workout);
        return parse(once).errors.length > 0 || meaning(once) !== meaning(src);
      }).map((c) => c.key);
    eq(changed, LOST_BY_FMT);
  });

  it('of a tiebreak mark beside a modifier', () => {
    eq(fmt('10 Row @tiebreak, unbroken'), '10 Rows @tiebreak, unbroken');
    eq(fmt('10 Row @tiebreak, 3 sets, rest 1min'), '10 Rows x3 @tiebreak, rest 1min');
  });
});
