/**
 * Strength sessions: sets, reps and weight in one go (spec §4, DEC-093), and the rest
 * between sets, on a line, said once for all of them, or given before the start
 * (§6.1, DEC-094). Both shapes of a session are here: all the sets of one exercise and
 * then the next, and supersets.
 */
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { format } from '../src/format.ts';
import { compile } from '../src/timeline.ts';
import { validate, NOT_ACTED_ON } from '../src/validate.ts';
import { run } from '../src/run.ts';
import * as resting from '../src/rests.ts';
import * as picking from '../src/choices.ts';
import { checkResult, formatResult, instantiate, parseResult, resultData } from '../src/result.ts';
import { wdl } from '../src/grammar/parser.ts';
import { numbersIn } from '../src/line-numbers.ts';
import { remove } from '../src/edit.ts';
// @ts-ignore plain browser modules with no types
import { rowOf, rowsOf } from '../../../apps/display/rows.js';
// @ts-ignore
import { layOut } from '../../../apps/display/choices.js';
// @ts-ignore
import { roundsClosed } from '../../../apps/display/session.js';
// @ts-ignore
import { asked, restsAsked } from '../../../apps/builder/add-line.js';
// @ts-ignore
import { coming, said as spoken } from '../../../apps/display/glance.js';

const read = (src: string) => { const { workout, errors } = parse(src); eq(errors, [], src); return workout; };
const cuesOf = (src: string) => run(compile(read(src))).cues;
/** What is done, in order: `S` for the sets of each exercise by its first letter, and a rest by its seconds. */
const order = (src: string, given: resting.ResultRest[] = []) =>
  run(compile(resting.giveRests(read(src), given))).cues.map((c) => (c.kind === 'rest' ? String(c.seconds ?? 'open') : c.movement![0])).join(' ');
const codes = (src: string) => validate(read(src)).map((d) => d.code);
const canon = (src: string) => format(read(src)).trim();
const given = (...values: [string | undefined, string][]) => values.map(([of, value]) => ({ ...(of ? { of } : {}), value, line: 0 }));

describe('strength — sets, reps and weight in one go', () => {
  it('reads as the long form does', () => {
    for (const [short, long] of [
      ['5x5x30lb Curl', '5 Curls @ 30lb x5'], ['Curl 5x5x30lb', '5 Curls @ 30lb x5'], ['5 x 5 x 30 pounds Curl', '5 Curls @ 30lb x5'],
      ['5 sets of 5 x 30lb Curl', '5 Curls @ 30lb x5'], ['5x10x30 Curl', '10 Curls @ 30lb x5'], ['3x8x80% Back Squat', '8 Back Squats @ 80% x3'],
      ['5x5x1.5x BW Back Squat', '5 Back Squats @ 1.5x BW x5'], ['3x10x2x35lb DB Press', '10 DB Presses @ 2x35lb x3'], ['5×5×100kg Deadlift', '5 Deadlifts @ 100kg x5'],
      ['5x5x225lb Back Squat, rest 3min', '5 Back Squats @ 225lb x5, rest 3min'],
    ]) eq(canon(`- ${short}`), `- ${long}`, short);
  });
  it('a third number that says another unit is no weight', () => {
    ok(!canon('- 3x5x100m Run').includes('@'), canon('- 3x5x100m Run'));
    ok(!canon('- 3x5x30s Plank').includes('@'), canon('- 3x5x30s Plank'));
  });
  it('the weight first is sets, and check says so', () => {
    eq(codes('- 225x5x5 Back Squat'), ['weight-first']);
    for (const fine of ['5x5x225lb Back Squat', '10x10x10lb Curl', '20x3x5lb Curl', '50x1x225lb Deadlift']) eq(codes(`- ${fine}`), [], fine);
  });
  it('a weight is one by its unit, wherever it stands beside a movement', () => {
    for (const [short, long] of [
      ['21 Thruster 95lb', '21 Thrusters @ 95lb'], ['10 95lb Thruster', '10 Thrusters @ 95lb'], ['5x5 30lb Curl', '5 Curls @ 30lb x5'],
      ['Back Squat 225lb 5x5', '5 Back Squats @ 225lb x5'], ['10 2x35lb DB Snatch', '10 DB Snatches @ 2x35lb'], ['5 Deadlift 100 kilos, rest 2min', '5 Deadlifts @ 100kg, rest 2min'],
    ]) eq(canon(`- ${short}`), `- ${long}`, short);
  });
  it('and never where it would be a guess', () => {
    for (const same of ['24 Box Jumps', '10 Bear Crawls 2', '8 Kettlebell Figure 8s']) eq(canon(`- ${same}`).includes('@'), false, same);
  });
});

describe('strength — a rest on the line', () => {
  // Word for word what Chris ran on the board on 2027-01-02, with no rest to be seen.
  it('in rounds, after that exercise each round and not after the last', () => {
    eq(order('# Poop\n5 Rounds:\n  - 10 Back Squats @ 50lbs, rest 3min'), 'B 180 B 180 B 180 B 180 B');
    eq(codes('5 Rounds:\n  - 10 Back Squats @ 50lbs, rest 3min'), []);
  });
  it('in the middle of a round, in every round', () => {
    eq(order('3 rounds:\n  - 10 Curl, rest 30s\n  - 10 Dip'), 'C 30 D C 30 D C 30 D');
    eq(order('3 rounds:\n  - 10 Curl, rest 30s\n  - 10 Dip, rest 1min'), 'C 30 D 60 C 30 D 60 C 30 D');
  });
  it('outside any block, between that line and the next', () => {
    eq(order('- 10 Curl, rest 30s\n- 10 Dip, rest 30s'), 'C 30 D');
    eq(order('for time:\n  - 400m Run, rest 1min\n  - 400m Run'), 'R 60 R');
  });
  it('with a rest of the block\'s own right under it there is one, the block\'s', () => {
    const src = '3 rounds:\n  - 10 Curl, rest 30s\n  rest 2min';
    eq(order(src), 'C 120 C 120 C');
    eq(codes(src), ['rest-twice']);
  });
  it('a block after it still has the rest before it', () => {
    eq(order('2 rounds:\n  - 10 Curl, rest 30s\n- 10 Dip'), 'C 30 C D');
  });
  it('two ends: the clock runs to the longer', () => {
    for (const r of ['2-3min', '120-180s', '2:00-3:00', '2 to 3 min', '2-3']) {
      const [, rest] = cuesOf(`- 2x5 Curl, rest ${r}`);
      eq([rest.seconds, rest.label], [180, 'rest 2-3min'], r);
    }
    eq(canon('- 2x5 Curl, rest 60-90s'), '- 5 Curls x2, rest 60-90s');
  });
  it('words that say no length are reported, and the board shows that', () => {
    eq(codes('- 5x5 Curl, rest a bit'), ['step-rest']);
    ok(NOT_ACTED_ON.has('step-rest'));
  });
});

describe('strength — one rest for all the sets', () => {
  const R = 'rest 2min between sets\n';
  it('straight sets: between the sets of each, and none from one exercise to the next', () => {
    eq(order(`${R}- 3x5 Back Squat\n- 2x10 Curl`), 'B 120 B 120 B C 120 C');
  });
  it('supersets: after each round but the last, and not between the exercises', () => {
    for (const head of ['superset x3', '3x superset', '3 sets of superset', '3 sets', '3 rounds']) {
      eq(order(`${R}${head}:\n  - 10 Curl\n  - 10 Dip\n  - 10 Row`), 'C D R 120 C D R 120 C D R', head);
    }
    eq(order(`${R}superset:\n  - 3x10 Curl\n  - 3x10 Dip`), 'C D 120 C D 120 C D');
  });
  it('what a line or a block says itself wins', () => {
    eq(order(`${R}- 2x5 Back Squat, rest 3min\n- 2x10 Curl\n2 sets:\n  - 10 Dip\n  rest 30s`), 'B 180 B C 120 C D 30 D');
  });
  it('lines one after another of one lift are its sets', () => {
    eq(order(`${R}- 5 Back Squat @ 65% TM\n- 5 Back Squat @ 75% TM\n- 5+ Back Squat @ 85% TM\n- 10 Curl`), 'B 120 B 120 B C');
  });
  it('every spelling of it', () => {
    for (const line of ['rests: 2min', 'rest between sets: 2min', '2min rest between sets', 'rest 2min between all sets', 'rest 2 min between each set', 'Rest 2:00 between the sets']) {
      eq(canon(`${line}\n- 3x5 Back Squat`), canon(`${R}- 3x5 Back Squat`), line);
    }
    const { errors } = parse('rest: 2min\n- 3x5 Back Squat');
    eq(errors.length, 1);
    ok(/rest 2min between sets/.test(errors[0].message), errors[0].message);
  });
  it('not for time, on a clock, in teams, or in a warm-up', () => {
    for (const block of [
      '5 rounds for time:\n  - 5 Curl', 'AMRAP 5min:\n  - 2x5 Curl', 'EMOM 4min:\n  - 5 Curl', '21-15-9 for time:\n  - Curl\n  - Dip',
      'team of 2:\n  3 rounds:\n    - 5 Curl', 'any order:\n  - 2x5 Curl', 'warm-up:\n  - 2x5 Curl', '8 rounds:\n  work 20s: Curl\n  rest 10s',
      'build to a heavy single in 12min:\n  - 1 Curl',
    ]) {
      const plain = cuesOf(block).filter((c) => c.kind === 'rest').length;
      eq(cuesOf(R + block).filter((c) => c.kind === 'rest').length, plain, block);
      ok(codes(R + block).includes('rests-unused'), block);
    }
    ok(!order(`${R}- 3x5 Curl\nscore: time`).includes('120'), 'a workout that is for time');
  });
  it('rounds with a run in them aren\'t taken for sets, and check says that', () => {
    const src = `${R}- 2x5 Curl\n3 rounds:\n  - 400m Run\n  - 10 Dip`;
    eq(order(src), 'C 120 C R D R D R D');
    eq(codes(src), ['rests-not-sets']);
    eq(order(`${R}3 sets:\n  - 400m Run`), 'R 120 R 120 R');
  });
  it('for one block, and the nearest one wins', () => {
    eq(order(`${R}superset x2:\n  rest 30s between sets\n  - 10 Curl\n  - 10 Dip\n- 2x5 Row`), 'C D 30 C D R 120 R');
  });
  it('is written back, and moves with nothing it isn\'t about', () => {
    const src = 'rest 2-3min between sets\n- 5x5 Back Squat';
    eq(canon(src), 'rest 2-3min between sets\n- 5 Back Squats x5');
    eq(canon(canon(src)), canon(src));
  });
  it('one exercise of a choice has its rests too', () => {
    const w = read(`${R}- 2x5 Curl or 3x5 Dip`);
    const cues = (i: number) => run(compile(picking.withPicks(w, new Map([[2, [i]]])))).cues.map((c) => c.seconds ?? 'x').join(' ');
    eq([cues(0), cues(1)], ['x 120 x', 'x 120 x 120 x']);
  });
});

describe('strength — a superset', () => {
  it('a rest on its last line is the one after the round', () => {
    eq(order('superset:\n  - 3x10 Curl\n  - 3x10 Dip, rest 90s'), 'C D 90 C D 90 C D');
    eq(order('superset x3:\n  - 10 Curl\n  - 10 Dip\n  rest 90s'), 'C D 90 C D 90 C D');
  });
  it('lines with other numbers of sets are no rounds, and check says so', () => {
    const src = 'superset:\n  - 3x10 Curl\n  - 2x10 Dip';
    eq(order(src), 'C C C D D');
    eq(codes(src), ['superset-sets']);
  });
  it('is written back the way it reads best', () => {
    eq(canon('3x superset:\n  - 10 Curl\n  - 10 Dip'), 'superset x3:\n  - 10 Curls\n  - 10 Dips');
  });
});

describe('strength — rests given before the start', () => {
  const OPEN = 'rest between sets\n- 3x5 Back Squat\n- 2x10 Curl\n';
  it('with none given they last until somebody goes on', () => eq(order(OPEN), 'B open B open B C open C'));
  it('one for all of them, and one for an exercise', () => {
    eq(order(OPEN, given([undefined, '2min'])), 'B 120 B 120 B C 120 C');
    eq(order(OPEN, given([undefined, '2min'], ['back squats', '3:00'])), 'B 180 B 180 B C 120 C');
    eq(order(OPEN, given(['Curl', '45s'])), 'B open B open B C 45 C');
  });
  it('a length the workout gives stands, and a range takes one', () => {
    eq(order('- 2x5 Back Squat, rest 3min\n- 2x10 Curl, rest\n- 2x10 Dip, rest 60-90s', given([undefined, '2min'])), 'B 180 B C 120 C D 120 D');
  });
  it('the places to ask about: one for a line, one for a superset', () => {
    const places = (src: string) => resting.restPlaces(read(src)).filter(resting.isOpen).map((p) => [p.of, !!p.rest]);
    eq(places(`${OPEN}superset x3:\n  - 10 Dip\n  - 10 Row\n- 2x5 Press, rest 1min`), [['Back Squat', true], ['Curl', true], ['Dip + Row', true]]);
    // Sets that say nothing of a rest may have one too, and nobody is asked for it.
    eq(places('- 5x5 Back Squat'), [['Back Squat', false]]);
    eq(places('5 rounds for time:\n  - 10 Burpee'), []);
  });
  it('doing it twice changes nothing', () => {
    const once = resting.giveRests(read(OPEN), given([undefined, '2min']));
    eq(run(compile(resting.giveRests(once, given([undefined, '2min'])))).cues.length, run(compile(once)).cues.length);
  });
  it('the record has them, and is laid out with them', () => {
    const text = 'result: x\ndate: 2027-01-02\n\nrests: 2:00\n  - Back Squat: 3:00\n\nsnapshot:\n  rest between sets\n  - 3x5 Back Squat\n  - 2x10 Curl\n';
    const r = parseResult(text);
    eq(r.errors, []);
    eq(formatResult(r).trim(), text.trim());
    eq(resultData(r).rests, [{ movement: null, text: '2:00' }, { movement: 'Back Squat', text: '3:00' }]);
    eq(run(compile(instantiate(read(OPEN), r).workout)).cues.map((c) => c.seconds ?? 'x').join(' '), 'x 180 x 180 x x 120 x');
    eq(checkResult(parseResult(`${text}\nwdl: 0.11\nscore: 1:00`)).diagnostics, []);
    ok(checkResult(parseResult(text.replace('- Back Squat: 3:00', '- Deadlift: 3:00'))).diagnostics.some((d) => d.code === 'result-rest-unmatched'));
    eq(parseResult('result: x\nrests: a while').errors.length, 1);
  });
});

describe('strength — what the review of it found', () => {
  it('a line of work that ends in `between sets` stays where it is', () => {
    const src = '3 rounds:\n- 5x5 Back Squat\n- 3x10 Curl, rest 60s between sets\n- 3x10 Row';
    eq(canon(src), '3 rounds:\n  - 5 Back Squats x5\n  - 10 Curls x3, rest 1min\n  - 10 Rows x3');
    const parts = read('Strength:\n- 5x5 Curl, rest 2min between sets\n- 3x10 Dip, 1 min rest between sets\nConditioning:\n- 400m Run').body;
    eq(parts.map((n: any) => [n.name, n.children.length]), [['strength', 2], ['conditioning', 1]]);
  });
  it('sets inside rounds have their rest, and the rounds around them have none', () => {
    eq(order('rest 2min between sets\n2 rounds:\n  400m Run\n  superset x2:\n    10 Curl\n    10 Dip'), 'R C D 120 C D R C D 120 C D');
    eq(order('2 sets:\n  strength:\n    rest 1min between sets\n    2x10 Dip'), 'D 60 D D 60 D');
  });
  it('a rest on a line of a Tabata is the break after its rounds', () => {
    const src = 'tabata:\n  - Row, rest 1min\n  - Burpee';
    eq(canon(src), canon('tabata:\n  - Row\n  rest 1min\n  - Burpee'));
    eq(canon('tabata:\n  - 40s Row, rest 20s\n  - 20s Burpee'), canon('tabata:\n  - 40s Row\n  rest 20s\n  - 20s Burpee'));
  });
  it('a length that is given keeps `after last`', () =>
    eq(order('3x5 Dip, rest 2-3min after last', given([undefined, '1:30'])), 'D 90 D 90 D 90'));
  it('what comes every minute has its rest too', () =>
    eq(order('AMRAP 3min:\n  10 Curl\n  every 1min: 5 Burpee, rest 10s'), 'C B 10'));
  it('a superset takes its picks round by round, with a rest given or without', () => {
    const w = read('superset:\n  3x10 Curl or Dip\n  3x10 Row');
    const picks = picking.picksOf(w, [{ of: 'Curl or Dip', picks: ['Curl', 'Dip', 'Curl'], line: 0 } as any]);
    eq(run(compile(picking.asPicked(w, picks))).cues.map((c) => c.label), ['10 Curls', '10 Rows', '10 Dips', '10 Rows', '10 Curls', '10 Rows']);
  });
  it('two rests under one line have a row each', () => {
    const rows = rowsOf(['- 10 Curl, rest 30s'], [{ line: 1, label: '10 Curls' }, { line: 1, under: 1, label: 'rest 30s' }, { line: 9, under: 1, label: 'rest 3:00' }]);
    eq(rows.map((r: any) => [r.id, r.text]), [['1', '- 10 Curl'], ['1+1', '  rest 30s'], ['1+9', 'rest 3:00']]);
  });
  it('the words can be written out with the signs', () =>
    eq(canon('- 5 sets x 5 reps x 225lb Back Squat'), canon('- 5x5x225lb Back Squat')));
});

describe('strength — a rest with a dash, or with its time first', () => {
  it('is all of them where it says so, and one where it does not', () => {
    for (const line of ['- rest 2min between sets', '- 2min rest between sets', '2min rest between sets']) eq(order(`${line}\n- 2x5 Curl\n- 2x5 Dip`), 'C 120 C D 120 D', line);
    eq(order('- 2x5 Curl\n- rest 2min\n- 2x5 Dip'), 'C C 120 D D');
  });
  it('is the rest after the round in a superset', () => {
    for (const line of ['- rest 2min', '- 2min rest', '- 1-2min rest']) eq(order(`superset x2:\n- 10 Curl\n- 10 Dip\n${line}`), 'C D 120 C D', line);
  });
  it('and `rest:` is still asked about', () => {
    const { errors } = parse('- rest: 2min\n- 3x5 Curl');
    ok(/between sets/.test(errors[0]?.message ?? ''), JSON.stringify(errors));
  });
});

describe('strength — on the board', () => {
  const board = (src: string, rests = given()) => {
    const laid = layOut(read(src), new Map(), undefined, { compile, run, ...picking, ...resting }, rests);
    return { ...laid, rows: rowsOf(src.split('\n'), laid.cues), on: laid.cues.map(rowOf) };
  };
  it('a rest on a line has a row of its own under it', () => {
    const { rows, on } = board('5 Rounds:\n  - 10 Back Squats @ 50lbs, rest 3min');
    eq(rows.map((r: any) => r.text), ['5 Rounds:', '  - 10 Back Squats @ 50lbs', '    rest 3:00']);
    eq(on.slice(0, 3), ['2', '2+2', '2']);
  });
  it('and so has one that is said once for all sets, or given before the start', () => {
    eq(board('rest between sets\n- 2x5 Curl // light\nsuperset x2:\n  - 5 Dip\n    // slow\n  - 5 Row', given([undefined, '90s'])).rows.map((r: any) => r.text),
      ['rest between sets', '- 2x5 Curl // light', '  rest 1:30', 'superset x2:', '  - 5 Dip', '    // slow', '  - 5 Row', '  rest 1:30']);
    eq(board('rest between sets\n- 2x5 Curl', given([undefined, '1:30'])).rows.map((r: any) => r.text), ['rest between sets', '- 2x5 Curl', '  rest 1:30']);
  });
  it('a rest with a line of its own stays on it', () => {
    const { rows, on } = board('2 sets:\n  - 5 Curl\n  rest 1min');
    eq([rows.length, on], [3, ['2', '3', '2']]);
  });
  it('only the rest leaves the line, and a line that runs on keeps it', () => {
    const text = (line: string) => board(`- ${line}`).rows[0].text;
    eq(text('5x5 Curl, 2 min rest, tempo 31X1'), '- 5x5 Curl, tempo 31X1');
    eq(text('5x5 Curl @ 30lb, rest 2min // slow'), '- 5x5 Curl @ 30lb // slow');
    eq(text('5x5 Curl, rest 200m Walk, note: "rest well, then go"'), '- 5x5 Curl, note: "rest well, then go"');
  });
  it('every cue has its row, over every form there is', async () => {
    const { allCases } = await import('./golden/vocabulary.ts');
    for (const { key, src } of allCases()) {
      const { workout, errors } = parse(src);
      if (errors.length) continue;
      const { cues } = run(compile(workout));
      const ids = new Set(rowsOf(src.split('\n'), cues).map((r: any) => r.id));
      for (const c of cues) ok(c.line === undefined || ids.has(rowOf(c)), `${key}: ${c.label}`);
    }
  });
  it('what comes next is the rest, while the exercise is on', () => {
    const { cues, cycles, levels } = board('- 2x5 Curl, rest 1min');
    eq(spoken(coming({ cues, cycles, levels, at: 0, lap: 0 }).cue, 1), 'Rest 1:00');
  });
  it('a rest on the line is not another round', () => {
    const { cues } = board('- 3x5 Curl, rest 1min');
    eq(roundsClosed(cues.map((_: unknown, cue: number) => ({ cue, lap: 0, at: cue, by: 'press' })), cues, true), 3);
  });
  it('what it shows of a workout it doesn\'t act on all of is no more than that', () => {
    const shown = (src: string) => validate(read(src)).filter((d) => NOT_ACTED_ON.has(d.code)).map((d) => d.code);
    eq(shown('- 21-15-9 Thruster'), ['step-rep-scheme']);
    eq(shown('- 10 Burpee, 45lb plate overhead'), [], 'it is on the board as written');
    eq(shown('5 rounds for time:\n  - 10 Burpee'), []);
  });
});

describe('strength — editing', () => {
  it('every number of it has its − and +', () => {
    const numbers = (line: string) => numbersIn(line).map((n) => n.text);
    eq(numbers('rest 2min between sets'), ['2min']);
    eq(numbers('- 5x5x225lb Back Squat'), ['5 ×', '5 ×', '225lb']);
    eq(numbers('- 3x10 Curl, rest 60-90s'), ['3 ×', '10', '60s', '90s']);
    eq(numbers('superset x3:'), ['3']);
  });
  it('taking an exercise out leaves the shared rest', () => {
    const lines = ['rest 2min between sets', '- 5x5 Curl', '- 5x5 Dip'];
    eq(remove(lines, 2).lines.join('\n').trim(), 'rest 2min between sets\n- 5x5 Dip');
  });
  it('a rest that is typed can be one rest or all of them', () => {
    const offers = (typed: string) => restsAsked(typed, wdl()).map((o: any) => o.text);
    eq(offers('rest 2min'), ['rest 2min', 'rest 2min between sets']);
    eq(offers('rest'), ['rest', 'rest between sets']);
    eq(offers('rest 2min between sets'), ['rest 2min between sets']);
    eq(offers('rest 400m Jog'), ['rest 400m Jog']);
    eq(offers('20 squats'), []);
    eq(asked('5x5x225lb back squat, rest 2min', wdl()), { amount: '5x5x225lb ', name: 'back squat', rest: ', rest 2min' });
  });
});
