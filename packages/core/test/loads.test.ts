/**
 * `loads:`, what each implement weighs, said once (spec §7.2): which step takes which,
 * what wins over it, and what `check` says where no answer is the right one.
 */
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { format } from '../src/format.ts';
import { compile, outline } from '../src/timeline.ts';
import { validate } from '../src/validate.ts';
import { divisions, resolve } from '../src/variants.ts';
import { tonnage } from '../src/volume.ts';
import { run } from '../src/run.ts';
import { weightRows, movementRecords, isImplement } from '../src/weights.ts';
import { withLoads } from '../src/loads.ts';
import { remove, ungroup, group } from '../src/edit.ts';
import { numbersIn } from '../src/line-numbers.ts';
// @ts-ignore a plain browser module with no types
import { loadsAsked } from '../../../apps/builder/add-line.js';
import { wdl } from '../src/grammar/parser.ts';

const read = (src: string) => { const { workout, errors } = parse(src); eq(errors, []); return workout; };
const cues = (w: ReturnType<typeof read>) => run(compile(w)).cues.map((c) => c.label);
const under = (loads: string, ...steps: string[]) => cues(read(`loads: ${loads}\nfor time:\n${steps.map((s) => `  - ${s}`).join('\n')}`));
const said = (src: string) => validate(read(src)).map((d) => `${d.severity} ${d.code}`);

describe('loads — who takes what', () => {
  it('a name that says it', () => {
    eq(under('KB 50lb, DB 30lb, box 24in', '12 KB Swings', '8 Dumbbell Snatches', '12 Box Jumps', '10 Push-Ups'),
      ['12 KB Swings @ 50lb', '8 Dumbbell Snatches @ 30lb', '12 Box Jumps @ 24in', '10 Push-Ups']);
  });
  it('the author\'s words for it, whichever they are', () => {
    for (const kb of ['KB', 'kb', 'KBs', 'kettlebell', 'Kettlebells', 'kettle bell']) eq(under(`${kb} 50lb`, '5 Kettlebell Swings', '5 KB Press'), ['5 Kettlebell Swings @ 50lb', '5 KB Presses @ 50lb'], kb);
    for (const bar of ['bar', 'BB', 'barbell', 'Olympic bar']) eq(under(`${bar} 95lb`, '5 Thrusters', '5 Toes-to-Bar', '5 Barbell Rows'), ['5 Thrusters @ 95lb', '5 Toes-to-Bar', '5 Barbell Rows @ 95lb'], bar);
  });
  it('a name that says nothing, by the movement list', () => {
    eq(under('KB 50lb, barbell 95lb', '10 Goblet Squats', '5 Deadlifts', '5 Russian Swings', '10 Air Squats'),
      ['10 Goblet Squats @ 50lb', '5 Deadlifts @ 95lb', '5 Russian Swings @ 50lb', '10 Air Squats']);
  });
  it('how heavy and how high are two questions', () => {
    eq(under('DB 50lb, box 20in', '10 DB Box Step-Ups', '10 Burpee Box Jump-Overs'), ['10 DB Box Step-Ups @ 50lb @ 20in', '10 Burpee Box Jump-Overs @ 20in']);
    eq(under('DB 50lb, box 24in', '10 DB Step-Ups', '10 Step-Ups', '10 Weighted Step-Ups'), ['10 DB Step-Ups @ 50lb @ 24in', '10 Step-Ups @ 24in', '10 Weighted Step-Ups @ 24in']);
    eq(under('wall ball 20lb to 10ft', '10 Wall Balls'), ['10 Wall Balls @ 20lb @ 10ft']);
  });
  it('more of the name beats less of it', () => {
    eq(under('med ball 20lb, wall ball 14lb', '10 Wall Balls', '10 Ball Slams'), ['10 Wall Balls @ 14lb', '10 Ball Slams @ 20lb']);
    eq(under('KB 50lb, Goblet Squat 35lb', '10 Goblet Squats', '10 KB Swings'), ['10 Goblet Squats @ 35lb', '10 KB Swings @ 50lb']);
  });
  it('nothing for what is jumped over, faced, or rowed on a machine', () => {
    eq(under('barbell 95lb, DB 50lb', '10 Bar-Facing Burpees', '10 Lateral Burpees over Dumbbell', '500m Row', '10 Bent-Over DB Rows', '10 Bent Over Dumbbell Rows'),
      ['10 Bar-Facing Burpees', '10 Lateral Burpees over Dumbbell', '500m Row', '10 Bent-Over DB Rows @ 50lb', '10 Bent Over Dumbbell Rows @ 50lb']);
  });
  it('no weight where two fit, or none is as likely', () => {
    eq(under('KB 50lb, DB 30lb', '200m Farmers Carry', '20 Russian Twists'), ['200m Farmers Carry', '20 Russian Twists']);
    eq(under('KB 50lb, DB 30lb', '200m KB Farmers Carry'), ['200m KB Farmers Carry @ 50lb']);
  });
  it('each alternative its own, and only what it doesn\'t say itself', () => {
    eq(under('KB 50lb, DB 30lb', '20 KB Swings or 15 DB Snatches or 10 Pull-Ups'), ['20 KB Swings @ 50lb or 15 DB Snatches @ 30lb or 10 Pull-Ups']);
    eq(under('KB 50lb', '20 KB Swings @ 24kg', '5 KB Press (35/53)'), ['20 KB Swings @ 24kg', '5 KB Presses (women 35 / men 53)']);
  });
  it('a weight that climbs, from the shared one', () => {
    eq(cues(read('loads: barbell 135lb\n3 rounds:\n  - 5 Deadlifts, +10lb each round')), ['5 Deadlifts @ 135lb', '5 Deadlifts @ 145lb', '5 Deadlifts @ 155lb']);
  });
});

describe('loads — which one holds', () => {
  it('the nearest block\'s, and its header only for the rest', () => {
    eq(cues(read('loads: KB 50lb, DB 30lb\n2 rounds:\n  loads: KB 35lb\n  - 5 KB Swings\n  - 5 DB Snatches\n- 9 KB Swings')).filter((_, i) => i !== 2 && i !== 3),
      ['5 KB Swings @ 35lb', '5 DB Snatches @ 30lb', '9 KB Swings @ 50lb']);
    eq(cues(read('loads: KB 50lb\nfor time @ 95lb:\n  - 5 KB Swings\n  - 5 Thrusters')), ['5 KB Swings @ 95lb', '5 Thrusters @ 95lb']);
    eq(cues(read('for time @ 95lb:\n  loads: KB 50lb\n  - 5 KB Swings\n  - 5 Thrusters')), ['5 KB Swings @ 50lb', '5 Thrusters @ 95lb']);
  });
  it('the workout\'s, for a line nobody indented, wherever it stands', () => {
    for (const src of ['loads: KB 50lb\nAMRAP 12\n9 KB Swings', 'AMRAP 12\nloads: KB 50lb\n9 KB Swings', 'AMRAP 12\n9 KB Swings\nloads: KB 50lb', 'loads:\n  KB 50lb\nAMRAP 12\n9 KB Swings']) {
      const w = read(src);
      eq(w.loads?.items.length, 1, src);
      eq(cues(w), ['9 KB Swings @ 50lb'], src);
      eq(format(w), 'loads: KB 50lb\nAMRAP 12min:\n  - 9 KB Swings\n');
    }
  });
  it('an empty line takes in none of the work under it', () => {
    eq(format(read('loads:\n5 rounds:\n- 9 KB Swings')), 'loads:\n5 rounds:\n  - 9 KB Swings\n');
  });
  it('read twice, it is read once', () => {
    const w = read('loads: KB (35/53), box 24in\n3 rounds:\n  - 9 KB Swings\n  - 9 Box Jumps or KB Press');
    eq(withLoads(withLoads(w)), withLoads(w));
  });
});

describe('loads — women and men', () => {
  const w = read('loads: KB (women 35lb / men 53lb), DB (35/50lb), box 24in\nfor time:\n  - 9 KB Swings\n  - 9 DB Snatches\n  - 9 Goblet Squats\n  - 9 Box Jumps');
  it('both, until one is picked', () => {
    eq(cues(w), ['9 KB Swings (women 35lb / men 53lb)', '9 DB Snatches (women 35lb / men 50lb)', '9 Goblet Squats (women 35lb / men 53lb)', '9 Box Jumps @ 24in']);
  });
  it('and then that one, for every step that takes it', () => {
    eq(divisions(w), ['women', 'men']);
    eq(cues(resolve(w, 'women').workout), ['9 KB Swings @ 35lb', '9 DB Snatches @ 35lb', '9 Goblet Squats @ 35lb', '9 Box Jumps @ 24in']);
    eq(format(resolve(w, 'men').workout).split('\n')[0], 'loads: KB 53lb, DB 50lb, box 24in');
  });
  it('a division that is no side of it leaves it as it was, and a table wins over it', () => {
    const t = read('loads: KB (women 35lb / men 53lb)\nfor time:\n  - 9 KB Swings\nvariants:\n  women:\n    kb-swing: 26lb\n  scaled:\n    kb-swing: 20lb');
    eq(cues(resolve(t, 'women').workout), ['9 KB Swings @ 26lb']);
    eq(cues(resolve(t, 'scaled').workout), ['9 KB Swings @ 20lb']);
  });
});

describe('loads — writing it back', () => {
  it('on one line, in the author\'s words for what, and one way for how much', () => {
    eq(format(read('# T\n// corner\nloads: 50lb KB,DB @ 2x30 lb , box 24", sandbag Heavy\n- 9 KB Swings')), '# T\n\n// corner\nloads: KB 50lb, DB 2x30lb, box 24in, sandbag heavy\n- 9 KB Swings\n');
  });
  it('what can\'t be read as it was, and it gives nobody anything', () => {
    const src = 'loads: KB, box 24, DB 53/35lb, sandbag 50lb\n- 9 DB Snatches\n- 9 Box Jumps\n';
    eq(format(read(src)), src);
    eq(cues(read(src)), ['9 DB Snatches', '9 Box Jumps']);
  });
  it('between two headers, or under one with nothing else, changes what neither holds', () => {
    const has = ['for time:', '21-15-9:', '- KB Swings'];
    const at = (i: number) => [...has.slice(0, i), 'loads: KB 50lb', ...has.slice(i)].join('\n');
    const plain = outline(compile(read(has.join('\n')))).map((l) => l.replace('KB Swings', 'KB Swings @ 50lb')).join('\n');
    for (let i = 0; i <= has.length; i++) {
      eq(outline(compile(read(at(i)))).join('\n'), plain, at(i));
      eq(format(read(format(read(at(i))))), format(read(at(i))), at(i));
    }
  });
});

describe('loads — a weight that is somebody else\'s to say', () => {
  it('said on the line in words', () => {
    for (const at of ['bodyweight', '1RM', 'AHAP', 'empty bar', 'RPE 8', 'heavy', '75%']) {
      const plain = cues(read(`- 5 Deadlifts @ ${at}`));
      eq(cues(read(`loads: barbell 95lb\n- 5 Deadlifts @ ${at}`)), plain, at);
    }
  });
  it('found by the athlete, in a step or a block', () => {
    for (const [head, step] of [['build to a heavy single in 12min', 'Back Squat'], ['5 rounds, building', '5 Deadlifts'],
      ['3 rounds', '5 Deadlifts, building'], ['3 rounds', '5 Deadlifts, ramp 50% -> 70% 1RM']]) {
      const body = `${head}:\n  - ${step}`;
      eq(cues(read(`loads: barbell 95lb\n${body}`)), cues(read(body)), body);
    }
    eq(cues(read('loads: barbell 95lb\nfor 12min:\n  - 1 Clean\n  score: max load\n3 rounds:\n  - 5 Deadlifts')).map((l) => l.includes('95lb')), [false, true, true, true]);
  });
  it('and check says why it takes none', () => {
    for (const body of ['build to a heavy single in 12min:\n  - 1 Deadlift', '5 rounds, building:\n  - 5 Deadlifts', '3 rounds:\n  - 5 Deadlifts, building']) {
      eq(said(`loads: barbell 95lb\n${body}`).filter((l) => l.includes('loads')), ['note loads-to-find'], body);
    }
  });
  it('or that the weight is there already, where that leaves an entry to nobody', () => {
    for (const body of ['3 attempts @ 90%:\n  - 1 Back Squat', '- 5 Back Squat @ 185lb', '- 5 Back Squat (95/135lb)']) {
      eq(validate(read(`loads: BB 225lb\n${body}`)).filter((d) => d.code.startsWith('loads')).map((d) => d.message),
        ['no step takes `BB 225lb`. `Back Squat`: the weight is said there already'], body);
    }
    eq(said('loads: BB 225lb\n- 5 Back Squat @ 185lb\n- 5 Back Squat').filter((l) => l.includes('loads')), ['note loads-by-list']);
  });
  it('but attempts take it: three singles at a weight that is set', () => {
    const w = read('loads: BB (women 155lb / men 225lb)\n3 attempts:\n  - 1 Back Squat\n  score: best');
    eq(validate(w).map((d) => d.code), ['loads-by-list']);
    eq(cues(resolve(w, 'men').workout)[0], '1 Back Squat @ 225lb');
    const rows = (v: typeof w) => weightRows(run(compile(v)).cues.map((cue) => ({ cue, where: '' })), movementRecords());
    eq(rows(resolve(w, 'men').workout)[0].times[0].written, '225lb');
    eq([rows(w)[0].times[0].written, rows(w)[0].times[0].split], ['', 'women 155lb / men 225lb']);
    const sets = rows(read('- 5 Deadlift (155/225lb)\n- 3 Deadlift (185/275lb)\n- 1 Deadlift @ 315lb'))[0].times;
    eq(sets.map((t) => t.split ?? t.written), ['women 155lb / men 225lb', 'women 185lb / men 275lb', '315lb'], 'each time its own');
  });
  it('and a line in that block is for it all the same', () => {
    eq(cues(read('loads: barbell 95lb\nbuild to a heavy single in 12min:\n  loads: barbell 135lb\n  - 1 Deadlift')), ['1 Deadlift @ 135lb']);
  });
});

describe('loads — the line after it', () => {
  it('is work, and is asked about where it looks like an entry', () => {
    for (const src of ['loads: KB 50lb,\n  DB 30lb', 'loads: KB 50lb\n       DB 30lb', 'loads: KB 50lb,\nDB 30lb', 'loads: KB 50lb\n  Goblet Squat 35lb']) {
      const list = validate(read(`${src}\n- 9 KB Swings`)).filter((d) => d.code === 'loads-goes-on');
      eq(list.map((d) => d.line), [2], src);
    }
  });
  it('and isn\'t where it looks like work', () => {
    for (const step of ['- 9 KB Swings', '9 KB Swings', 'KB Swings', '- Sled @ 90lb', 'Wall Ball @ 20lb', 'Run 400m', '- DB Snatch 30lb']) {
      const src = `2 rounds:\nloads: KB 50lb\n  ${step}\n  - 9 Burpees`;
      eq([run(compile(read(src))).cues.length, said(src).includes('warning loads-goes-on')], [4, false], step);
    }
  });
  it('an edit elsewhere leaves the line as it is', () => {
    for (const lines of [['loads:', '  KB 50lb', '  DB 30lb', '- 9 KB Swings', '- 9 Burpees'], ['loads: KB 50lb', '  DB 30lb', '- 9 KB Swings', '- 9 Burpees']]) {
      eq(remove(lines, lines.length).lines, lines.slice(0, -1));
    }
  });
});

describe('loads — what check says', () => {
  it('soon, whatever the line is', () => {
    const t = performance.now();
    for (const text of ['0'.repeat(5000), `0${' '.repeat(5000)}x`, '0/'.repeat(2500), '( '.repeat(2500)]) validate(parse(`loads: ${text}\n- 9 Burpees`).workout);
    ok(performance.now() - t < 5000, `${Math.round(performance.now() - t)}ms`);
  });
  it('which steps take none because words say how heavy, as those may be about something else', () => {
    eq(said('loads: KB 50lb\n- 9 KB Snatch @ easy').filter((l) => l.includes('loads')), ['note loads-in-words']);
    eq(said('loads: KB 50lb\nAMRAP 10min @ RPE 7:\n  - 9 KB Swings').filter((l) => l.includes('loads')), ['note loads-in-words']);
  });
  it('how two weights and one height are written', () => {
    const [d] = validate(read('loads: wall ball 20/14lb to 10ft\n- 9 Burpees'));
    eq([d.code, d.message.includes('`wall ball (20/14lb) to 10ft`')], ['ambiguous-load-split', true]);
    for (const kb of ['KB 53/35lb', 'KB 53lb / 35lb', 'KB 53 / 35 lb']) {
      const [q] = validate(read(`loads: ${kb}\n- 9 Burpees`));
      eq([q.code, /write `(KB \(53(?:lb)?\/35lb\))`/.test(q.message)], ['ambiguous-load-split', true], `${kb}: ${q.message}`);
    }
    for (const at of ['to', '@']) {
      const w = read(`loads: wall ball (20/14lb) ${at} 10ft\n- 9 Wall Balls\n`);
      eq(format(w), 'loads: wall ball (women 14lb / men 20lb) to 10ft\n- 9 Wall Balls\n');
      eq(cues(resolve(w, 'women').workout), ['9 Wall Balls @ 14lb @ 10ft']);
      eq(format(resolve(w, 'men').workout), 'loads: wall ball 20lb to 10ft\n- 9 Wall Balls\n');
    }
  });
  it('that an entry isn\'t read, where a comma is missing or it says too much', () => {
    for (const entry of ['DB 50lb x 2', 'KB 50lb / DB 30lb', 'KB 50lb and DB 30lb', 'KB 50 / DB 30', 'KB 50lb; DB 30lb', 'KB (53/35lb) and DB (50/35lb)', 'KB 50 / box 24in', '12 KB Swings']) {
      eq(said(`loads: ${entry}\n- 9 Burpees`), ['error loads-unread'], entry);
      eq(format(read(`loads: ${entry}\n- 9 Burpees\n`)), `loads: ${entry}\n- 9 Burpees\n`);
    }
  });
  it('that two heights are for a variants: table, which takes them', () => {
    for (const box of ['box 24/20in', 'box (24/20in)', 'box 24/20', 'box (women 20in / men 24in)', 'box (24/20)', 'box 24in / 20 in', 'medicine ball 20/14lb to 10/9ft']) {
      const [d] = validate(read(`loads: ${box}\n- 9 Burpees`));
      eq([d.code, d.message.includes('two heights')], ['loads-unread', true], box);
    }
    const w = read('loads: box 24in\n- 9 Box Jumps\nvariants:\n  women:\n    box-jump: 20in');
    eq(cues(resolve(w, 'women').workout), ['9 Box Jumps @ 20in']);
  });
  it('nothing, where every name says it', () => eq(said('loads: KB 50lb, box 24in\nfor time:\n  - 9 KB Swings\n  - 9 Box Jumps'), []));
  it('which steps went by the movement list, in one note', () => {
    const list = validate(read('loads: KB 50lb, barbell 95lb\nfor time:\n  - 9 Goblet Squats\n  - 9 Clean and Press\n  - 9 Goblet Squats'));
    eq(list.map((d) => d.code), ['loads-by-list']);
    ok(list[0].message.includes('`Goblet Squats @ KB 50lb`, `Clean and Press @ barbell 95lb`'), list[0].message);
  });
  it('a question where two fit, or the movement is done without one too', () => {
    eq(said('loads: KB 50lb, DB 30lb\nfor time:\n  - 9 KB Swings\n  - 9 DB Snatches\n  - 200m Farmers Carry'), ['question loads-which']);
    eq(said('loads: KB 50lb\nfor time:\n  - 9 KB Swings\n  - 20 Russian Twists\n  - 20 Russian Twists @ unloaded'), ['question loads-which']);
    eq(said('loads: DB 50lb, box 24in\nfor time:\n  - 9 DB Snatches\n  - 20 Step-Ups').sort(), ['note loads-by-list', 'question loads-which']);
  });
  it('an entry nobody takes, and a lift that takes none', () => {
    eq(said('loads: KB 50lb, sandbag 100lb\nfor time:\n  - 9 KB Swings\n  - 5 Deadlifts').sort(), ['note loads-none', 'warning loads-unused']);
  });
  it('an entry with no size, one said twice, and none at all', () => {
    eq(said('loads: KB 50lb, kettlebells 35lb, DB, box 24, sled 90/70lb\nfor time:\n  - 9 KB Swings'),
      ['error loads-unread', 'error loads-unread', 'question ambiguous-load-split', 'error loads-twice']);
    eq(cues(read('loads: KB 50lb, kettlebells 35lb\n- 9 KB Swings')), ['9 KB Swings @ 50lb']);
    eq(said('loads:\n- 9 Burpees'), ['warning loads-empty']);
  });
  it('the same of a shared weight as of one on the line', () => {
    eq(said('loads: DB 30lb\n- 9 Bicep Curls (each arm)').includes('question implement-arity'), true);
  });
});

describe('loads — in everything after', () => {
  it('a total', () => eq(tonnage(compile(read('loads: KB 24kg\n3 rounds:\n  - 10 KB Swings'))).kg, 720));
  it('the form for the weights offers it', () => {
    const laid = run(compile(read('loads: KB 24kg, box 24in\n- 10 Goblet Squats\n- 10 Box Jumps')));
    eq(weightRows(laid.cues.map((cue) => ({ cue, where: '' })), movementRecords()).map((r) => r.times[0].written), ['24kg', '24in']);
  });
  it('an outline of what runs', () => eq(outline(compile(read('loads: KB 24kg\n- 10 KB Swings'))).join(), '10 KB Swings @ 24kg  [athlete]'));
});

describe('loads — in the builder', () => {
  it('each number on the line has its buttons', () => {
    eq(numbersIn('loads: KB 50lb, DB (35/50lb), box 24in').map((n) => n.text), ['50lb', '35lb', '50lb', '24in']);
  });
  it('a block that is taken away leaves its own line', () => {
    eq(ungroup(['loads: DB 30lb', '3 rounds:', '  loads: KB 50lb', '  - 9 KB Swings'], 2).lines.join('|'), 'loads: DB 30lb|loads: KB 50lb|- 9 KB Swings');
  });
  it('the line goes in no block, and can be taken out', () => {
    const lines = ['loads: KB 50lb', '- 9 KB Swings'];
    eq(group(lines, [1], '3 rounds:').lines, lines);
    eq(remove(lines, 1).lines, ['- 9 KB Swings']);
  });
  it('is offered for implements with a size, and for no movement', () => {
    const asked = (t: string) => loadsAsked(t, wdl(), isImplement);
    eq(asked('KB 50lb'), 'loads: KB 50lb');
    eq(asked('50lb KB, box 24in'), 'loads: 50lb KB, box 24in');
    eq(asked('loads: Goblet Squat 35lb'), 'loads: Goblet Squat 35lb');
    for (const t of ['KB', 'KB Swing 50lb', '20 KB Swing @ 50lb', 'Row 500m', 'KB 50lb, Burpee', 'rest 90s', '']) eq(asked(t), null, t);
  });
});
