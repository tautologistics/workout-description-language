/**
 * A block header without its colon (`src/headers.ts`, DEC-080).
 *
 * The rule is that such a line reads exactly as it would with the colon, and that no
 * line which could be work is taken for one. So the first half takes the colons, dashes
 * and indentation off every workout in the repo and asks for the same workout back,
 * and the second is boards as gyms write them.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { format } from '../src/format.ts';
import { validate } from '../src/validate.ts';
import { readLines } from '../src/lines.ts';
import { bareHeader, isPreamble, marked, readTree } from '../src/headers.ts';
import { canonicalRegistry } from '../src/registry.ts';
import * as edit from '../src/edit.ts';
import { allCases } from './golden/vocabulary.ts';

const examples = join(dirname(fileURLToPath(import.meta.url)), '../../../examples');
const files = (readdirSync(examples, { recursive: true }) as string[]).filter((f) => f.endsWith('.wdl'))
  .map((f): [string, string] => [f, readFileSync(join(examples, f), 'utf8')]);
const fmt = (src: string) => format(parse(src).workout).trim();
const tree = (src: string) => JSON.stringify(parse(src).workout, (k, v) => (
  k === 'bare' || k === 'line' ? undefined : v));

/** Every header's colon off, with the headers that were in it. */
function uncolon(src: string): { text: string; heads: string[] } {
  const heads: string[] = [];
  const text = src.replace(/^(\s*)([^-#@/\s].*):([ \t]*(?:\/\/.*)?)$/gm, (_, pad, head, rest) => {
    heads.push(head);
    return `${pad}${head}${rest}`;
  });
  return { text, heads };
}

describe('a header without its colon — every workout in the repo', () => {
  // A table's names and an inline block have colons that are not a header's.
  const plain = files.filter(([, src]) => !/^\s*variants:|\{/m.test(src));

  it('one that `fmt` wrote reads as it did: it is never asked', () => {
    for (const [name, src] of [...files, ...allCases().map(({ key, src }) => [key, src])]) {
      let text = src;
      try { text = format(parse(src).workout); } catch { continue; }
      if (parse(text).errors.length) continue;
      eq(readTree(text), readLines(text, { words: isPreamble }), name);
    }
  });

  it('is the same workout with no dash and no colon', () => {
    let n = 0;
    for (const [name, src] of plain) {
      const bullets = src.replace(/^(\s*)- /gm, '$1');
      const { text, heads } = uncolon(bullets);
      n += heads.length;
      eq(tree(text), tree(bullets), name);
    }
    ok(n > 300, `${n} headers`);
  });

  it('and with no indentation either, but for a build', () => {
    for (const [name, src] of plain) {
      const flat = src.replace(/^\s*(?:- )?/gm, '');
      const { text, heads } = uncolon(flat);
      if (heads.some((h) => /^build/i.test(h))) continue;
      eq(tree(text), tree(flat), name);
    }
  });

  it('no movement in the registry is called what a header is', () => {
    const names = canonicalRegistry().entries.flatMap((m) => [m.title, ...(m.aliases ?? [])]);
    ok(names.length > 3000, `${names.length} names`);
    eq(names.filter((n) => bareHeader(n)), []);
  });
});

/** Boards as gyms write them, and what they come to. */
const BOARDS: [string, string, string][] = [
  ['a class with four parts', `Warm-up
500m Row

Strength
Back Squat 5x5 @ 225
rest 3min

Metcon
5 Rounds For Time
12 Deadlifts (155/105)
9 Hang Power Cleans

Cash out
1 mile Run`, `warm-up:
  - 500m Row
strength:
  - 5 Back Squats @ 225lb x5
  rest 3min
Metcon:
  5 rounds for time:
    - 12 Deadlifts (women 105 / men 155)
    - 9 Hang Power Cleans
Cash out:
  - 1mi Run`],
  ['a couplet with its name over it', 'Fran\nFor Time\n21-15-9\n\nThrusters @ 95\nPull-ups', `- Fran
for time:
  21-15-9:
    - Thrusters @ 95lb
    - Pull-ups`],
  ['a team', 'Team of 2\nAMRAP 20\n100 Double Unders\n50 Wall Balls', `team of 2:
  AMRAP 20min:
    - 100 Double Unders
    - 50 Wall Balls`],
  ['a blank line after everything', 'EMOM 12\n\nMin 1: 12 cal Row\n\nMin 2: 10 Burpees', `EMOM 12min:
  min 1: 12cal Row
  min 2: 10 Burpees`],
  ['two pieces with a rest between', 'AMRAP 7\n3 Thrusters\nRest 3 min\nAMRAP 7\n6 Thrusters', `AMRAP 7min:
  - 3 Thrusters
  rest 3min
AMRAP 7min:
  - 6 Thrusters`],
  ['a comment on the header', 'AMRAP 12 // go hard\n10 Burpees', '// go hard\nAMRAP 12min:\n  - 10 Burpees'],
  ['half of the colons', 'For time:\n21-15-9\nThrusters\nPull-ups\n\nCool down:\n400m Walk', `for time:
  21-15-9:
    - Thrusters
    - Pull-ups
Cool down:
  - 400m Walk`],
];

describe('a header without its colon — boards', () => {
  for (const [name, board, reads] of BOARDS) {
    it(name, () => {
      eq(fmt(board), reads);
      eq(parse(board).errors, []);
    });
  }
});

describe('a header without its colon — what stays a step', () => {
  const steps = (src: string) => parse(src).workout.body.map((n) => (n.node === 'block' ? n.type : n.node));
  it('sets and schemes of the movement above, where the paragraph ends', () => {
    eq(steps('Back Squat\n5-5-5-5-5\n\nFor time\n10 Burpee'), ['step', 'step', 'sequence']);
    eq(steps('Back Squat\n3 sets\n\nBench Press\n3 sets'), ['step', 'step', 'step', 'step']);
    eq(steps('10 Burpee\n400m Run\nfor time\n\n1 mile Run'), ['step', 'step', 'step', 'step']);
  });
  it('a line with nothing under it, or only a score', () => {
    eq(steps('10 Burpee\nAny order'), ['step', 'step']);
    eq(steps('10 Burpee\nFor time\nscore: time'), ['step', 'step']);
    eq(steps('3 rounds:\n  10 Burpee\n  for time\n400m Run'), ['repeat', 'step']);
  });
  it('a count between a movement and a rest, and no other header over one', () => {
    eq(steps('Back Squat\n5-5-5-5-5\n2 min rest\nBench Press\n3-3-3-3-3\n2 min rest'), ['step', 'step', 'rest', 'step', 'step', 'rest']);
    eq(steps('Back Squat\n5-5-5-5-5\n2-3 min rest\nBench Press'), ['step', 'step', 'rest', 'step']);
    // Said of the squat also where nothing can read how long it is.
    for (const rest of ['90" rest', 'full rest']) {
      eq(steps(`Back Squat\n5-5-5-5-5\n${rest}\nBench Press\n3-3-3-3-3\n${rest}`), Array(6).fill('step'), rest);
    }
    eq(steps('AMRAP 20\nRest as needed\n5 Pull-Up'), ['amrap']);
    eq(steps('3 rounds for time\nRest 1 min\n400m Run'), ['repeat']);
    eq(steps('Strength\nRest 2 min\n5x5 Back Squat'), ['section']);
    eq(steps('Fran\n\n21-15-9\nRest as needed\nThruster'), ['step', 'ladder']);
    eq(steps('Back Squat\n5-5-5-5-5\nRest 2 min\n\nFor time\n10 Burpee'), ['step', 'step', 'rest', 'sequence']);
    eq(steps('10 Burpee\n3 rounds\nRest 2 min\n\nAMRAP 5\n10 Burpee'), ['step', 'step', 'rest', 'amrap']);
  });
  it('a rest, a choice and a table with lines indented under them', () => {
    for (const word of ['Rest', 'Rest up', 'Choice', 'Variants']) {
      const src = `3 rounds\n  10 Burpee\n  ${word}\n    2 min between\n20 Sit-Up`;
      const once = fmt(src);
      ok(once.includes('20 Sit-Up'), once);
      eq(fmt(once), once, word);
    }
  });
  it('dates and rep ranges', () => {
    for (const text of ['12-30-2026', '2026-12-30', '12-30-26', '30-12-26', '8-12', '15-9']) eq(bareHeader(text), undefined, text);
    for (const text of ['21-15-9', '10-20-30', '5-10-5', '1..10', '50-40-30-20-10', '10-8-6']) ok(bareHeader(text), text);
  });
  it('a dash says step, whatever the words', () => {
    eq(steps('- AMRAP 12\n- 10 Burpee'), ['step', 'step']);
    eq(steps('- Bike\n  - 3 Air Squat'), ['step']);
  });
});

describe('a header without its colon — what the checker says', () => {
  const codes = (src: string) => validate(parse(src).workout, { corpus: canonicalRegistry() }).map((d) => d.code);
  it('names a header that was read as a step', () => {
    const [d] = validate(parse('- AMRAP 12\n- 10 Burpee').workout);
    eq([d.code, d.severity, d.line], ['header-as-step', 'warning', 1]);
    ok(d.message.includes('colon'), d.message);
    ok(codes('8 rounds\nWork 20s\nPush-Up').includes('header-as-step'));
  });
  it('asks about a movement that became the name of a part', () => {
    ok(codes('For time\n  50 Wall Ball\n  Run\n    400m easy').includes('movement-as-section'));
    ok(!codes('Barbell work\n  10 Deadlift').includes('movement-as-section'));
    ok(!codes('Run:\n  400m easy').includes('movement-as-section'));
  });
  it('asks about a scheme between two movements, and not under a title', () => {
    ok(codes('Back Squat\n5-5-5-5-5\nBench Press').includes('count-under-movement'));
    ok(!codes('Fran\n21-15-9\nThruster\nPull-Up').includes('count-under-movement'));
    ok(!codes('Back Squat\n5-5-5-5-5:\nBench Press').includes('count-under-movement'));
  });
});

describe('a header without its colon — edits', () => {
  it('a header still waiting for its work takes it', () => {
    eq(edit.add(['AMRAP 12'], null, '- 10 Burpee').lines, ['AMRAP 12:', '  - 10 Burpee']);
    eq(edit.add(['Strength', '5x5 Back Squat', '', 'Metcon'], null, '- 10 Burpee').lines,
      ['Strength:', '5x5 Back Squat', '', 'Metcon:', '  - 10 Burpee']);
    eq(parse(edit.add(['5x5 Back Squat', 'Metcon'], null, '10 Burpee').lines.join('\n')).workout.body.map((n: any) => n.type ?? n.node), ['step', 'section']);
  });
  it('a step with a header\'s words stays one', () => {
    const board = ['Back Squat', '5-5-5-5-5', '', 'For time', '30 Snatch'];
    eq(edit.remove(board, 1).lines, ['- 5-5-5-5-5', '', 'For time:', '30 Snatch']);
    eq(edit.add(board, 2, '10 Burpee').lines, ['Back Squat', '- 5-5-5-5-5', '10 Burpee', '', 'For time:', '30 Snatch']);
    eq(edit.move(['Pull-Up', 'For time'], 1, 1).lines, ['- For time', 'Pull-Up']);
  });
  it('takes every edit that the same board takes with its colons and dashes written', () => {
    const pool = ['AMRAP 12', 'For time', '21-15-9', '3 rounds', 'Strength', 'Metcon', 'Back Squat', '10 Burpee', '400m Run', 'Rest 2 min', '', '', 'Build to a heavy single in 15min', 'Min 1'];
    let seed = 7;
    const random = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    const refused: string[] = [];
    for (let i = 0; i < 400; i++) {
      const board = Array.from({ length: 2 + random(6) }, () => pool[random(pool.length)]);
      const said = marked(board);
      const at = 1 + random(board.length);
      const to = 1 + random(board.length);
      const edits: ((lines: string[]) => edit.Placed)[] = [
        (l) => edit.move(l, at, 1), (l) => edit.move(l, at, -1), (l) => edit.remove(l, at), (l) => edit.duplicate(l, at),
        (l) => edit.nest(l, at, 1), (l) => edit.nest(l, at, -1), (l) => edit.moveTo(l, at, to, 'before'),
        (l) => edit.add(l, at, '5 Pull-Up'), (l) => edit.add(l, null, '5 Pull-Up'), (l) => edit.moveTo(l, '5 Pull-Up', null, 'end'),
      ];
      const n = random(edits.length);
      const [bare, full] = [edits[n](board), edits[n](said)];
      if (full.lines.join('\n') !== said.join('\n') && bare.lines.join('\n') !== full.lines.join('\n')) refused.push(`${n} at ${at}, ${to}: ${board.join(' / ')}`);
    }
    eq(refused, []);
  });
  const board = ['AMRAP 12 // hard', '10 Burpee', '400m Run', '', 'For time', '30 Snatch'];
  it('writes the colon, since what is around the line changes', () => {
    eq(edit.move(board, 3, -1).lines, ['AMRAP 12: // hard', '400m Run', '10 Burpee', '', 'For time:', '30 Snatch']);
  });
  it('keeps a header one when its last line goes', () => {
    const { lines } = edit.remove(['For time', '30 Snatch'], 2);
    eq(parse(lines.join('\n')).workout.body.map((n: any) => n.type), ['sequence']);
  });
  it('leaves the text alone where nothing is edited', () => {
    const { lines } = edit.move(['AMRAP 12', '10 Burpee'], 1, -1);
    eq(lines, ['AMRAP 12', '10 Burpee']);
  });
  it('adds to the block', () => {
    eq(edit.add(['AMRAP 12', '10 Burpee'], 1, '5 Pull-Up').lines, ['AMRAP 12:', '10 Burpee', '5 Pull-Up']);
  });
});
