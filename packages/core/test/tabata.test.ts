/**
 * Tabata, and `RFT 4` (`src/tabata.ts`, DEC-081).
 *
 * A Tabata is read into the blocks somebody would write out, so what is asked here is
 * mostly which blocks. The board, the watch and the exports are tested on those.
 */
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { format } from '../src/format.ts';
import { validate } from '../src/validate.ts';
import { compile } from '../src/timeline.ts';
import { run } from '../src/run.ts';
import { wdl } from '../src/grammar/parser.ts';
import { canonicalRegistry } from '../src/registry.ts';
import { exportGarminConnect } from '../src/adapters/garmin-connect.ts';
import * as edit from '../src/edit.ts';
// @ts-ignore plain browser modules with no types
import { asked, blockAsked, swapped, written } from '../../../apps/builder/add-line.js';
// @ts-ignore
import { readParts } from '../../../apps/shared/workout-parts.js';

const fmt = (src: string) => format(parse(src).workout).trim();
const codes = (src: string) => validate(parse(src).workout).map((d) => d.code);
/** Each run of rounds as `8x 20/10 Row`, and a break as `rest 60`. */
const reads = (src: string): string[] => {
  const { workout, errors } = parse(src);
  eq(errors, [], src);
  const say = (nodes: any[]): string[] => nodes.flatMap((n) => (n.type === 'repeat' ? [`${n.count}x ${n.children.map((c: any) => (
    c.type === 'work' ? `${c.duration.seconds}/` : c.node === 'rest' ? c.duration.seconds : '?')).join(' ').replace(/\/ /g, '/')} ${n.children.flatMap((c: any) => c.children ?? []).map((s: any) => s.movement).join('+')}`]
    : n.node === 'block' ? say(n.children) : n.node === 'rest' ? [`rest ${n.duration.seconds}`] : [n.movement]));
  const got = say(workout.body);
  const once = format(workout);
  eq(format(parse(once).workout), once, `second fmt of ${src}`);
  eq(say(parse(once).workout.body), got, `the same after fmt: ${src}`);
  return got;
};

describe('Tabata — what it is', () => {
  it('eight rounds of 20 on and 10 off, with or without the colon', () => {
    for (const head of ['Tabata', 'Tabata:', 'TABATA', 'Tabata!', 'tabatas']) eq(reads(`${head}\nAir Squat`), ['8x 20/10 Air Squat'], head);
    eq(fmt('Tabata\nAir Squat'), 'Tabata:\n  8 rounds:\n    work 20s: Air Squat\n    rest 10s');
  });
  it('is four minutes', () => eq(compile(parse('Tabata\nmax Air Squat').workout).estimatedSeconds, 240));
  it('one for each movement, one after the other', () => {
    eq(reads('Tabata:\n  - Pull-Up\n  - Push-Up'), ['8x 20/10 Pull-Up', '8x 20/10 Push-Up']);
    eq(reads('Tabata Something Else\nPull-Up\nPush-Up\nSit-Up\nAir Squat').length, 4);
    eq(compile(parse('Tabata\nPull-Up\nPush-Up\nSit-Up\nAir Squat').workout).estimatedSeconds, 16 * 60);
  });
  it('on one line, as CrossFit writes "Tabata This"', () => {
    eq(reads('Tabata Row\nRest 1 minute\nTabata Squat\nRest 1 minute\nTabata Pull-Up'),
      ['8x 20/10 Row', 'rest 60', '8x 20/10 Squat', 'rest 60', '8x 20/10 Pull-Up']);
    for (const one of ['Tabata: Row', 'Tabata - Row', 'Tabata, Row', 'Tabata, 8 rounds, Row', '- Tabata Row', 'Tabata of Row', 'Tabata: { Row }', 'Tabata 4 min Row']) eq(reads(one), ['8x 20/10 Row'], one);
  });
  it('keeps what else the line says', () => {
    eq(fmt('Tabata 10 KB Swings @ 53lb, unbroken'), 'Tabata:\n  8 rounds:\n    work 20s: 10 KB Swings @ 53lb, unbroken\n    rest 10s');
    eq(fmt('Tabata Alternating DB Snatch'), 'Tabata:\n  8 rounds:\n    work 20s: DB Snatch (split), alternating\n    rest 10s');
    eq(fmt('Tabata Row or Bike x4'), 'Tabata:\n  4 rounds:\n    work 20s: Row or Bike\n    rest 10s');
    eq(fmt('Tabata\n// slow\nRow // low damper\nscore: min per round'),
      'Tabata:\n  8 rounds:\n    // slow\n    // low damper\n    work 20s: Row\n    rest 10s\n\nscore: min per round');
  });
});

describe('Tabata — other times and rounds', () => {
  it('every way of saying the times', () => {
    for (const t of ['40/20', ':40/:20', '40s/20s', '(40/20)', '40 / 20', '40:20', '40s on / 20s off', '40 on, 20 off', '40 sec on 20 sec off',
      '40 seconds work, 20 seconds rest', 'work 40s, rest 20s', '40s on and 20s off', ': 40s on, 20s off', '- 40/20']) {
      eq(reads(`Tabata ${t}\nRow`), ['8x 40/20 Row'], t);
      eq(reads(`Tabata ${t}:\n  - Row`), ['8x 40/20 Row'], `${t}:`);
    }
    eq(reads('Tabata 1 min on, 30 sec off\nRow'), ['8x 60/30 Row']);
    for (const t of ['6 x 40/20', '6 rounds of 40s on, 20s off']) for (const s of [`Tabata ${t}\nRow`, `Tabata\n${t}\nRow`, `Tabata ${t} Row`]) eq(reads(s), ['6x 40/20 Row'], s);
    for (const t of ['40/20', '40 sec on / 20 sec off', '(:40/:20)', '- 40s on, 20s off']) eq(reads(`Tabata\n${t}\nRow\nBike`), ['8x 40/20 Row', '8x 40/20 Bike'], t);
  });
  it('and the rounds', () => {
    for (const n of ['x 6', 'x6', '6x', '6 rounds', ', 6 rounds', '6 sets', '6 intervals', 'for 6 rounds', '6 rounds of each', '(6 rounds)', '3 min']) {
      eq(reads(`Tabata ${n}\nRow`), ['6x 20/10 Row'], n);
    }
    eq(reads('Tabata 40/20 x 6 - Burpee'), ['6x 40/20 Burpee']);
    eq(reads('Tabata 6 rounds of Burpee'), ['6x 20/10 Burpee']);
    eq(reads('Tabata, 6 rounds, 40/20:\n  - Row'), ['6x 40/20 Row']);
    eq(reads('Tabata 8 min\nRow\nBike'), ['8x 20/10 Row', '8x 20/10 Bike'], 'all of it');
    eq(reads('Tabata:\n  - Row x4\n  - Bike'), ['4x 20/10 Row', '8x 20/10 Bike']);
  });
  it('a movement that says its own', () => {
    eq(reads('Tabata\n20s Row\nRest 10s\n30s Bike\n15s rest'), ['8x 20/10 Row', '8x 30/15 Bike']);
    eq(reads('Tabata\nRow\nRest 10s\nBike\nRest 1 min\nRun'), ['8x 20/10 Row', '8x 20/10 Bike', 'rest 60', '8x 20/10 Run']);
    eq(fmt('Tabata\n20s max cal Row'), 'Tabata:\n  8 rounds:\n    work 20s: max Row, count cal\n    rest 10s');
  });
  it('after the movement too', () => {
    for (const t of [' 40/20', ' (40/20)', ', 40/20', ' - 40/20', ': 40/20', ' :40/:20', ' 40s/20s', ' 40 sec on 20 sec off', ', 40s on, 20s off']) {
      eq(reads(`Tabata Air Squat${t}`), ['8x 40/20 Air Squat'], t);
    }
    for (const t of [' 40/20 x 6', ' x 6, 40/20', ', 6 rounds, 40/20', ', 6 x 40/20', ' 6x40/20', ', 6 rounds of 40/20', ' 6 sets of (40/20)']) eq(reads(`Tabata Row${t}`), ['6x 40/20 Row'], t);
    for (const t of [': 6 rounds', ': x 6', ': 3 min', ' x 6']) eq(reads(`Tabata Row${t}`), ['6x 20/10 Row'], t);
    eq(reads('Tabata Row 30/30'), ['8x 30/30 Row']);
    eq(fmt('Tabata Thruster @ 95lb, 40/20').split('\n')[2], '    work 40s: Thruster @ 95lb');
  });
  it('but a pair there that looks like the weight is the weight', () => {
    eq(fmt('Tabata Wall Ball (20/14)').split('\n')[2], fmt('Tabata\nWall Ball (20/14)').split('\n')[2]);
    eq(reads('Tabata Wall Ball (20/14)'), ['8x 20/10 Wall Ball']);
    eq(fmt('Tabata Thruster @ 50/25').split('\n')[2], '    work 20s: Thruster @ 50/25');
    eq(reads('Tabata Deadlift (225/95)'), ['8x 20/10 Deadlift']);
    eq(fmt('Tabata 30/15 KB Swing (24/12)').split('\n').slice(2), ['    work 30s: KB Swing (women 12 / men 24)', '    rest 15s'], 'the times are there already');
  });
  it('nor are calories, or a weight in front, its times', () => {
    for (const n of ['20/16 cal Row', '24/16 kg KB Swing']) eq(fmt(`Tabata ${n}`), fmt(`Tabata\n${n}`));
    eq(reads('Tabata 95/65 Thruster'), ['8x 20/10 95/65 Thruster']);
    eq(reads('Tabata 90/90 x 6\nRow'), ['6x 90/90 Row']);
  });
  it('an amount is not a time', () => {
    eq(fmt('Tabata 400m Run').split('\n')[2], '    work 20s: 400m Run');
    eq(fmt('Tabata 10 Burpee').split('\n')[2], '    work 20s: 10 Burpees');
    eq(fmt('Tabata 20 Burpee').split('\n')[2], '    work 20s: 20 Burpees');
  });
});

describe('Tabata — taking turns', () => {
  it('shares the eight intervals', () => {
    for (const head of ['Alternating Tabata', 'Alt Tabata', 'Tabata, alternating', 'Tabata alternating']) {
      eq(reads(`${head}\nBurpee\nPlank`), ['4x 20/10 20/10 Burpee+Plank'], head);
    }
    eq(reads('Alternating Tabata, 16 rounds\nBurpee\nPlank'), ['8x 20/10 20/10 Burpee+Plank']);
    eq(reads('Alternating Tabata\nBurpee'), ['8x 20/10 Burpee'], 'with one there is nothing to take turns with');
  });
  it('asks where they do not come out, and loses nothing', () => {
    const src = 'Tabata, alternating\n- 10 rounds\n- Burpee\n- Plank\n- Row';
    eq(parse(src).errors.length, 1);
    ok(parse(src).errors[0].message.includes('12 rounds'), parse(src).errors[0].message);
    eq(fmt(src), 'Tabata, alternating, 10 rounds:\n  - Burpee\n  - Plank\n  - Row');
    eq(fmt(fmt(src)), fmt(src));
  });
  it('rounds on a line of their own go round, as in any block', () => {
    eq(reads('Tabata\n8 rounds\n20s on, 10s off\nBurpee\nPlank'), ['8x 20/10 20/10 Burpee+Plank']);
    eq(reads('Tabata:\n  - 8 rounds\n  - Burpee\n  - Plank'), ['8x 20/10 Burpee', '8x 20/10 Plank']);
  });
});

describe('Tabata — what stays as it was', () => {
  it('blocks with a clock of their own', () => {
    const long = 'Tabata:\n  8 rounds:\n    work 20s: Row\n    rest 10s';
    eq(fmt(long), long);
    eq(codes(long), []);
    eq(fmt('Tabata 40/20:\n  8 rounds:\n    work 20s: Row\n    rest 10s').split('\n')[0], 'Tabata 40/20:');
    eq(codes('Tabata 40/20:\n  8 rounds:\n    work 20s: Row\n    rest 10s'), ['tabata-clocked-already']);
  });
  it('a dash over dashes says step, and says so', () => {
    eq(codes('- Tabata\n- Row'), ['header-as-step']);
  });
  it('no movement in the registry is a Tabata of something', () => {
    const names = canonicalRegistry().entries.flatMap((m) => [m.title, ...(m.aliases ?? [])]);
    eq(names.filter((n) => wdl().tryTabataLine(n).ok || wdl().tryTabataFacts(n).ok), []);
  });
});

describe('Tabata — a name on it', () => {
  it('with a colon, or with its lines indented', () => {
    eq(reads('Tabata Leg Day:\n  - Lunge'), ['8x 20/10 Lunge']);
    eq(reads('Tabata Leg Day\n  Lunge\n  Air Squat'), ['8x 20/10 Lunge', '8x 20/10 Air Squat']);
    eq(reads('Tabata Core\nPlank\nHollow Hold'), ['8x 20/10 Plank', '8x 20/10 Hollow Hold']);
    eq(fmt('Tabata Leg Day:\n  - Lunge').split('\n')[0], 'Tabata Leg Day:');
  });
});

describe('Tabata — the clock runs', () => {
  const cues = (src: string) => run(compile(parse(src).workout)).cues;
  it('every interval counts, whatever the line says of it', () => {
    for (const step of ['Air Squat', 'max Air Squat', '10 Air Squat', 'max cal Row', '400m Run', 'Row or Bike']) {
      const list = cues(`Tabata\n${step}`);
      eq(list.length, 15, step);
      ok(list.every((c) => c.pacing === 'timed' && c.seconds === (c.kind === 'rest' ? 10 : 20)), `${step}: ${JSON.stringify(list[0])}`);
    }
  });
  it('comes round as a whole in a block that repeats', () => {
    const { cycles } = run(compile(parse('AMRAP 20\n  Tabata Row\n  400m Run').workout));
    eq(cycles.map((c) => [c.from, c.to]), [[0, 17]]);
  });
  it('rests after the last too where that is asked for', () => {
    eq(cues('8 rounds:\n  work 20s: Row\n  rest 10s after last').length, 16);
  });
  it('Connect rests between the movements as well', () => {
    const { output } = exportGarminConnect(compile(parse('Tabata\nRow\nBike').workout));
    eq([...output.matchAll(/"skipLastRestStep": ?(\w+)/g)].map((m) => m[1]), ['false', 'true']);
    const again = exportGarminConnect(compile(parse('3 attempts:\n  Tabata Row').workout)).output;
    ok(!/"skipLastRestStep": ?true/.test(again), 'where it comes round again');
  });
  it('rests between one movement and the next, and not after the last', () => {
    const list = cues('Tabata\nPull-Up\nPush-Up');
    eq(list.length, 31);
    eq([list[14], list[15], list[16]].map((c) => c.label), ['20s Pull-Up', 'rest 10s', '20s Push-Up']);
    eq(list.at(-1)!.kind, 'step');
    eq(cues('AMRAP 20\n  Tabata Row').at(-1)!.kind, 'rest', 'where it comes round again');
    eq(cues('3 rounds:\n  - 400m Run\n  rest 1min').length, 5, 'a rest between rounds is still only between them');
  });
});

describe('RFT with its count after it', () => {
  it('is the same block as with its count in front', () => {
    for (const head of ['RFT 4', 'RFT x 4', 'RFT x4', 'rft 4 rounds', 'RFT 4:']) eq(fmt(`${head}\n10 Burpee\n400m Run`), fmt('4 RFT:\n10 Burpee\n400m Run'), head);
    eq(fmt('RFT 4, cap 12\n10 Burpee'), '4 rounds for time, cap 12min:\n  - 10 Burpees');
    ok(parse('RFT:\n  - 10 Burpee').errors.length === 1, 'and with none it is still asked for');
  });
});

describe('Tabata — with the app\'s help', () => {
  const g = wdl();
  it('the Add box takes it as a block, and a movement as a movement', () => {
    eq(blockAsked('tabata', g), { text: 'tabata:', part: 'known' });
    eq(blockAsked('Tabata 40/20 x 6', g)?.part, 'known');
    eq(blockAsked('rft 4', g), { text: 'rft 4:' });
    eq(asked('Tabata row', g), { amount: 'Tabata ', name: 'row', rest: '' });
    eq(written({ title: 'Row' }, asked('Tabata 40/20 row', g)), 'Tabata 40/20 Row');
  });
  it('another movement keeps the Tabata', () => {
    eq(swapped('- Tabata Row', { title: 'Bike' }, asked('bike', g), g), '- Tabata Bike');
    eq(swapped('Tabata Row, 40s on, 20s off', { title: 'Bike' }, asked('bike', g), g), 'Tabata Bike, 40s on, 20s off');
    eq(swapped('Tabata: 10 Burpee', { title: 'Push-Up' }, asked('push-up', g), g), 'Tabata: 10 Push-Up');
  });
  it('edits move the line, or what is under the header', () => {
    eq(edit.move(['Tabata Row', 'Rest 1 min', 'Tabata Bike'], 3, -1).lines, ['Tabata Row', 'Tabata Bike', 'Rest 1 min']);
    eq(edit.add(['Tabata'], null, '- Row').lines, ['Tabata:', '  - Row']);
    eq(edit.add(['Tabata', 'Row'], 1, 'Bike').lines, ['Tabata:', 'Row', 'Bike']);
  });
  it('a long line takes no time to color', () => {
    for (const x of ['20/10 ', '4 min ', '20 on 10 off ', ':20/:10 ', '6x ', ', 20/10', '(20/10) ', '20/', ' ']) {
      for (const [a, b] of [['Tabata ', '!~\nRow'], ['Tabata Row ', '!~'], ['Tabata\n', '!~']]) {
        const from = performance.now();
        readParts(a + x.repeat(200) + b);
        ok(performance.now() - from < 1000, `${a}${x}…`);
      }
    }
  });
  it('its words have the color of a clock', () => {
    const said = (src: string) => readParts(src).map((l: any) => l.parts.filter((p: any) => p.part).map((p: any) => `${p.part}:${p.text}`).join(' '));
    eq(said('Tabata 40/20, 6 rounds:\n  - Row'), ['clock:Tabata 40/20, 6 rounds mark::', 'mark:- movement:Row']);
    eq(said('Tabata\n20s on, 10s off\n8 rounds\nRow @ easy'), ['clock:Tabata', 'clock:20s on, 10s off', 'repeat:8 rounds', 'movement:Row load:@ easy']);
    eq(said('Tabata x 6 - 10 Burpee'), ['clock:Tabata x 6 - amount:10 movement:Burpee']);
    eq(said('Tabata Row, 40s on, 20s off'), ['clock:Tabata movement:Row clock:, 40s on, 20s off']);
    eq(said('Tabata 20/10 KB Swing (24/12)'), ['clock:Tabata 20/10 movement:KB Swing load:(24/12)']);
    eq(said('Tabata Row, 6 rounds of 40/20'), ['clock:Tabata movement:Row clock:, 6 rounds of 40/20']);
    eq(said('RFT 4\n10 Burpee')[0], 'clock:RFT repeat:4');
  });
});
