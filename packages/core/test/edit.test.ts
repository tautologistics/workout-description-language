/**
 * Structural edits on a workout file.
 *
 * The invariant these are all built around: an edit changes what was asked for
 * and nothing else. Move something down and back and you have the file you
 * started with, byte for byte — comments where they were, blank lines where they
 * were, and the meaning unchanged.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { format } from '../src/format.ts';
import { readLines } from '../src/lines.ts';
import * as edit from '../src/edit.ts';
import { spans, logicalText, replaceLogical, logicalEnd } from '../src/edit.ts';

// Most of what follows asks what became of the text. Where the thing went is
// asked by name, further down.
const move = (l: string[], line: number, dir: -1 | 1) => edit.move(l, line, dir).lines;
const moveTo = (l: string[], what: number | string | string[], target: number | null, where?: 'before' | 'after' | 'end') => edit.moveTo(l, what, target, where).lines;
const nest = (l: string[], line: number, dir: -1 | 1) => edit.nest(l, line, dir).lines;
const remove = (l: string[], line: number) => edit.remove(l, line).lines;
const duplicate = (l: string[], line: number) => edit.duplicate(l, line).lines;
const add = (l: string[], near: number | null, content: string | string[]) => edit.add(l, near, content).lines;

const L = (s: string) => s.replace(/\n$/, '').split('\n');
const T = (l: string[]) => `${l.join('\n')}\n`;
const corpus = join(dirname(fileURLToPath(import.meta.url)), '../../../examples/corpus');

const NESTED = L(`# Nested
for time:
  // the buy-in
  sequence:
    - 800m Run

  21-15-9:
    - Thruster @ 95lb
    - Pull-Up

  // the cash-out
  sequence:
    - 800m Run
`);

describe('edit: what a thing occupies', () => {
  it('takes its contents with it', () => {
    const s = spans(NESTED).get(7)!;   // the 21-15-9 block
    eq(s.node.text, '21-15-9:');
    eq(NESTED.slice(s.from - 1, s.to), ['  21-15-9:', '    - Thruster @ 95lb', '    - Pull-Up', '']);
  });

  it('takes the comment written above it', () => {
    // Moving a block without its comment leaves the comment describing whatever
    // lands there instead, which is worse than losing it.
    const s = spans(NESTED).get(4)!;   // the buy-in sequence
    eq(s.from, 3, 'starts at the comment');
    eq(NESTED[s.from - 1].trim(), '// the buy-in');
  });

  it('leaves a comment at another indent to its own block', () => {
    const lines = L('for time:\n// about the workout\n  sequence:\n    - 10 Push-Up\n');
    eq(spans(lines).get(3)!.from, 3, 'the comment is outdented, so it is not this block’s');
  });

  it('joins a wrapped inline block into one logical line', () => {
    const lines = L('variants:\n  women: { a: 1kg,\n           b: 2kg }\n');
    eq(logicalEnd(lines, 2), 3);
    eq(logicalText(lines, 2), 'women: { a: 1kg, b: 2kg }');
  });
});

describe('edit: moving', () => {
  it('swaps two blocks, contents and all', () => {
    const out = move(NESTED, 7, -1);
    eq(out.slice(2, 6), ['  21-15-9:', '    - Thruster @ 95lb', '    - Pull-Up', '']);
    eq(out[6].trim(), '// the buy-in', 'the comment travelled with its block');
  });

  it('down and back again is the file you started with', () => {
    // Without the blank lines travelling too, spacing creeps a line per edit.
    // A move renumbers, so the way back is found by what the line says.
    const lineOf = (lines: string[], text: string) => lines.findIndex((l) => l.trim() === text) + 1;
    const there = move(NESTED, 7, -1);
    eq(move(there, lineOf(there, '21-15-9:'), 1), NESTED);
    const other = move(NESTED, 4, 1);
    eq(move(other, lineOf(other, 'sequence:'), -1), NESTED);
  });

  it('does nothing at the ends', () => {
    eq(move(NESTED, 1, -1), NESTED, 'nothing above it');
    eq(move(NESTED, 2, -1), NESTED, 'only the title above it');
    eq(move(NESTED, 2, 1), NESTED, 'nothing below it');
  });

  it('takes a thing out of its block at the edge, and leaves the block a line', () => {
    // *Changed 2026-12-28.* It used to do nothing, so a step could not leave its
    // block with the buttons at all.
    eq(move(NESTED, 5, 1).slice(2, 7), ['  // the buy-in', '  sequence:', '    -', '', '  - 800m Run']);
  });
});

describe('edit: indenting, duplicating, deleting', () => {
  it('puts a block in the one above it, with everything under it', () => {
    const out = nest(NESTED, 7, 1);
    eq(out.slice(3, 9), ['  sequence:', '    - 800m Run', '    21-15-9:', '      - Thruster @ 95lb', '      - Pull-Up', '']);
  });

  it('takes a thing out of its block, to stand after it', () => {
    const src = L('5 rounds:\n  - 10 Push-Up\n  - 15 Air Squat\n  - 5 Pull-Up\n');
    eq(nest(src, 3, -1), ['5 rounds:', '  - 10 Push-Up', '  - 5 Pull-Up', '', '- 15 Air Squat']);
  });

  it('puts nothing under a step, which would drop it from the workout', () => {
    const src = L('5 rounds:\n  - 10 Push-Up\n  - 15 Air Squat\n');
    eq(nest(src, 3, 1), src);
  });

  it('leaves a thing with nothing above it, or nothing around it', () => {
    eq(nest(NESTED, 4, 1), NESTED);
    eq(nest(NESTED, 2, -1), NESTED);
    eq(nest(NESTED, 1, 1), NESTED);
  });

  it('duplicates a block below itself', () => {
    const out = duplicate(NESTED, 7);
    eq(out.length, NESTED.length + 4);
    eq(out.slice(9, 13), ['', '  21-15-9:', '    - Thruster @ 95lb', '    - Pull-Up']);
  });

  it('deletes a block and its contents', () => {
    const out = remove(NESTED, 7);
    ok(!T(out).includes('Thruster'), T(out));
    ok(T(out).includes('the cash-out'), 'and nothing else');
  });

  it('never leaves nothing at all', () => {
    eq(remove(['- 10 Push-Up'], 1), ['']);
  });

  it('inserts at the indent of what it follows', () => {
    const out = add(NESTED, 5, '- 400m Run');
    eq(out[5], '    - 400m Run');
  });
});

describe('edit: a wrapped line is one line', () => {
  it('writes an edit over every physical line it spans', () => {
    // Writing back to only the first would silently drop the rest, which is the
    // worst kind of bug in an editor: it looks like it worked.
    const lines = L('variants:\n  women: { a: 1kg,\n           b: 2kg }\n  men: { a: 3kg }\n');
    const out = replaceLogical(lines, 2, 'women: { a: 9kg, b: 8kg }');
    eq(out, ['variants:', '  women: { a: 9kg, b: 8kg }', '  men: { a: 3kg }']);
  });
});

describe('edit: the round trip over the corpus', () => {
  it('touching every line changes nothing about what it means', () => {
    let checked = 0, touched = 0;
    const changed: string[] = [];
    for (const f of readdirSync(corpus).filter((x) => x.endsWith('.wdl'))) {
      const src = readFileSync(join(corpus, f), 'utf8');
      let lines = L(src);
      for (const [line] of spans(lines)) {
        lines = replaceLogical(lines, line, logicalText(lines, line));
        touched++;
      }
      if (format(parse(T(lines)).workout) !== format(parse(src).workout)) changed.push(f);
      checked++;
    }
    ok(checked > 150, `${checked} workouts`);
    ok(touched > 1000, `${touched} lines`);
    eq(changed, [], 'workouts whose meaning a no-op edit changed');
  });

  it('moves the first block of every corpus workout down and back', () => {
    const changed: string[] = [];
    for (const f of readdirSync(corpus).filter((x) => x.endsWith('.wdl'))) {
      const lines = L(readFileSync(join(corpus, f), 'utf8'));
      const top = [...spans(lines).values()].filter((s) => s.siblings === [...spans(lines).values()][0].siblings);
      if (top.length < 2) continue;
      const there = move(lines, top[0].node.line, 1);
      const back = move(there, top[0].node.line, -1);
      if (T(back) !== T(lines)) changed.push(f);
    }
    eq(changed, [], 'workouts a move-and-move-back did not restore');
  });
});

describe('edit: comment lines are addressable', () => {
  const DOC = L(`# Comments
for time:
  // the buy-in
  - 800m Run
  - 21 Thrusters
  // a note on the thrusters, on its own line
  - 21 Pull-Ups
// trailing at end of file
`);

  it('gives every own-line comment its own single-line span', () => {
    const s = spans(DOC).get(3)!;
    eq([s.from, s.to, s.contentEnd], [3, 3, 3], 'just the one line');
    eq(s.node.text, '// the buy-in');
    ok(spans(DOC).has(6), 'a comment between two steps');
    ok(spans(DOC).has(8), 'the end-of-file trailing comment');
  });

  it('still lets the following node swallow the comment written above it', () => {
    // The dual reading: line 3 is its own span *and* inside line 4's span, so a
    // move of the run still carries its buy-in comment.
    eq(spans(DOC).get(4)!.from, 3, 'the run’s span starts at its comment');
  });

  it('edits a comment in place, keeping its indent', () => {
    eq(replaceLogical(DOC, 3, '// the warm-up')[2], '  // the warm-up');
  });

  it('deletes exactly the comment line', () => {
    const out = remove(DOC, 6);
    ok(!T(out).includes('a note on the thrusters'), T(out));
    ok(T(out).includes('21 Thrusters') && T(out).includes('21 Pull-Ups'), 'and nothing else');
  });

  it('inserts after a comment at the comment’s indent', () => {
    eq(add(DOC, 3, '- 400m Row')[3], '  - 400m Row');
  });

  it('moves a comment down past the next step', () => {
    const out = move(DOC, 6, 1);
    eq(out.slice(4, 7), ['  - 21 Thrusters', '  - 21 Pull-Ups', '  // a note on the thrusters, on its own line']);
  });

  it('moves a comment up past the step above it', () => {
    const out = move(DOC, 6, -1);
    eq(out.slice(3, 6), ['  - 800m Run', '  // a note on the thrusters, on its own line', '  - 21 Thrusters']);
  });

  it('down and back again is the file it started with', () => {
    const there = move(DOC, 6, 1);
    const commentAt = there.findIndex((l) => l.includes('a note on the thrusters')) + 1;
    eq(move(there, commentAt, -1), DOC);
  });

  it('swaps two adjacent comment lines', () => {
    const two = L('// first\n// second\n- 10 Push-Up\n');
    eq(move(two, 1, 1), ['// second', '// first', '- 10 Push-Up']);
    eq(move(move(two, 1, 1), 2, -1), two, 'and back');
  });

  it('moves a comment past a whole block, contents and all', () => {
    const src = L('// note\n5 rounds:\n  - 10 Push-Up\n  - 15 Air Squat\n- 400m Run\n');
    eq(move(src, 1, 1), ['5 rounds:', '  - 10 Push-Up', '  - 15 Air Squat', '// note', '- 400m Run']);
  });

  it('drags a comment onto another row, re-indenting to match', () => {
    const out = moveTo(DOC, 8, 4, 'after');   // the end-of-file comment, into the block
    eq(out.slice(3, 5), ['  - 800m Run', '  // trailing at end of file']);
    ok(!out[out.length - 1].includes('trailing'), 'no longer at the end');
  });

  it('drags a real step to sit after a comment row', () => {
    const out = moveTo(DOC, 5, 3, 'after');
    eq(out.slice(2, 4), ['  // the buy-in', '  - 21 Thrusters']);
  });
});

describe('moveTo: dragging a thing somewhere else', () => {
  const doc = [
    'for time:',
    '  // the couplet',
    '  - 21 Thrusters',
    '  - 21 Pull-Ups',
    '  - 9 Burpees',
  ];

  it('drops a thing after another, taking its comment with it', () => {
    const out = moveTo(doc, 3, 5, 'after');
    eq(out, ['for time:', '  - 21 Pull-Ups', '  - 9 Burpees', '  // the couplet', '  - 21 Thrusters']);
  });

  it('drops a thing before another', () => {
    eq(moveTo(doc, 5, 3, 'before'), ['for time:', '  - 9 Burpees', '  // the couplet', '  - 21 Thrusters', '  - 21 Pull-Ups']);
  });

  it('re-indents to match where it lands', () => {
    // Dragging a top-level step into a block has to nest it, or the drop
    // produces something that reads as a sibling of the block it is inside.
    const src = ['5 rounds:', '  - 10 Push-Ups', '- 400m Run'];
    eq(moveTo(src, 3, 2, 'after'), ['5 rounds:', '  - 10 Push-Ups', '  - 400m Run']);
    // And back out again, by dropping it before the block rather than after it.
    eq(moveTo(['5 rounds:', '  - 10 Push-Ups', '  - 400m Run'], 3, 1, 'before'),
       ['- 400m Run', '', '5 rounds:', '  - 10 Push-Ups']);
  });

  it('drops under a block\u2019s own line, meaning the top of the block', () => {
    // *Changed 2026-12-28.* It used to mean past everything in the block, while
    // the editor drew the drop line directly under the header.
    const src = ['5 rounds:', '  - 10 Push-Ups', '- 400m Run'];
    eq(moveTo(src, 3, 1, 'after'), ['5 rounds:', '  - 400m Run', '  - 10 Push-Ups']);
  });

  it('drops at the end of the workout, above what is said of the whole of it', () => {
    const src = ['5 rounds:', '  - 10 Push-Ups', '  - 400m Run', '', 'score: time'];
    eq(moveTo(src, 2, null), ['5 rounds:', '  - 400m Run', '', '- 10 Push-Ups', '', 'score: time']);
  });

  it('drops at the end of a block, below a block inside it', () => {
    const src = ['conditioning:', '  5 rounds:', '    - 10 Push-Ups', '    - 5 Row', '', '- 400m Run'];
    eq(moveTo(src, 3, 1, 'end'), ['conditioning:', '  5 rounds:', '    - 5 Row', '  - 10 Push-Ups', '', '- 400m Run']);
    eq(moveTo(src, 6, 2, 'end').slice(3), ['    - 5 Row', '    - 400m Run']);
    eq(moveTo(['5 rounds:', '  -', '', '- 5 Row'], 4, 1, 'end'), ['5 rounds:', '  - 5 Row'], 'in place of an empty line');
  });

  it('drops a comment at the end of the workout, and at the end of no block', () => {
    const src = ['5 rounds:', '  // easy', '  - 10 Push-Ups'];
    eq(edit.moveTo(src, 2, null), { lines: ['5 rounds:', '  - 10 Push-Ups', '// easy'], line: 3 });
    eq(moveTo(src, 2, 1, 'end'), src);
  });

  it('carries a block and everything under it', () => {
    const src = ['for time:', '  5 rounds:', '    - 10 Push-Ups', '  - 400m Run'];
    eq(moveTo(src, 2, 4, 'after'), ['for time:', '  - 400m Run', '  5 rounds:', '    - 10 Push-Ups']);
  });

  it('refuses to drop a thing inside itself', () => {
    // The naive splice for this deletes the block outright.
    const src = ['5 rounds:', '  - 10 Push-Ups', '  - 15 Air Squats'];
    eq(moveTo(src, 1, 2, 'after'), src);
    eq(moveTo(src, 1, 1, 'after'), src);
  });

  it('is an identity when the thing is put back', () => {
    const once = moveTo(doc, 3, 5, 'after');
    eq(moveTo(once, 5, 2, 'before'), doc);
  });
});

describe('edit: what is written reads back as what was meant', () => {
  const FLAT = L('warmup:\n- 400m Run\n- 10 Air Squat\nconditioning:\nAMRAP 12min:\n- 5 Pull-Up\n- 10 Push-Up\nscore: rounds\n');

  it('keeps a flat file flat where that still says it', () => {
    eq(move(FLAT, 2, 1).slice(0, 3), ['warmup:', '- 10 Air Squat', '- 400m Run']);
    eq(add(FLAT, 2, '- 20 Lunge').slice(0, 4), ['warmup:', '- 400m Run', '- 20 Lunge', '- 10 Air Squat']);
  });

  it('writes the spacing out where flat would be read as something else', () => {
    // Flat, a step after the AMRAP is in it. And once `conditioning:` indents
    // its body, a flat `warmup:` above would take the whole of it in.
    const out = nest(FLAT, 7, -1);
    eq(out, ['warmup:', '  - 400m Run', '  - 10 Air Squat', 'conditioning:', '  AMRAP 12min:', '    - 5 Pull-Up', '  - 10 Push-Up', 'score: rounds']);
  });

  it('never leaves a block empty, because it would take in what follows', () => {
    const src = L('5 rounds:\n  - 10 Push-Up\n\nAMRAP 5min:\n  - 5 Row\n');
    eq(remove(src, 2), ['5 rounds:', '  -', '', 'AMRAP 5min:', '  - 5 Row']);
    eq(edit.remove(src, 2).line, 2, 'and it is the one to type in');
    eq(remove(remove(src, 2), 2), ['AMRAP 5min:', '  - 5 Row'], 'and without that line there is no block');
    eq(add(remove(src, 2), 1, '- 9 Burpee'), ['5 rounds:', '  - 9 Burpee', '', 'AMRAP 5min:', '  - 5 Row'], 'filled in');
  });

  it('keeps the title on top', () => {
    const src = L('# T\n@id a:b\n\n- 10 Push-Up\n- 5 Row\n');
    eq(move(src, 4, -1), src);
    eq(moveTo(src, 5, 1, 'before'), ['# T', '@id a:b', '', '- 5 Row', '- 10 Push-Up']);
    eq(move(src, 1, 1).slice(0, 2), ['@id a:b', '# T']);
  });

  it('leaves the blank lines where they are when two things change places', () => {
    const src = L('for time:\n  - 10 Push-Up\n  - 5 Row\n\nscore: time\n');
    eq(move(src, 2, 1), ['for time:', '  - 5 Row', '  - 10 Push-Up', '', 'score: time']);
  });

  it('keeps work out of the variants, and the variants out of the work', () => {
    const src = L('for time:\n  - 10 Push-Up\n\nvariants:\n  women:\n    load: 65lb\n');
    eq(nest(src, 4, 1), src);
    eq(moveTo(src, 2, 4, 'after'), src);
    eq(moveTo(src, 6, 2, 'after'), src);
    eq(add(src, 6, '- 5 Row').slice(0, 3), ['for time:', '  - 10 Push-Up', '  - 5 Row']);
  });

  it('does not part `on cap:` from its score', () => {
    const src = L('for time, cap 9min:\n  - 10 Push-Up\n\nscore: time\non cap: reps\n');
    eq(move(src, 4, 1), src);
    eq(move(src, 5, -1), src);
  });
});

describe('edit: adding', () => {
  const NEW = L('# New\n');

  it('makes two blocks in a row with block, step, block, step', () => {
    let at = edit.add(NEW, null, '5 rounds:');
    eq(at.lines, ['# New', '', '5 rounds:', '  -']);
    at = edit.add(at.lines, at.line, '- 10 Push-Up');
    eq(at, { lines: ['# New', '', '5 rounds:', '  - 10 Push-Up'], line: 4 });
    at = edit.add(at.lines, at.line, '3 rounds:');
    at = edit.add(at.lines, at.line, '- 5 Row');
    eq(at.lines, ['# New', '', '5 rounds:', '  - 10 Push-Up', '', '3 rounds:', '  - 5 Row']);
  });

  it('puts a step in the block that is picked, or the last one', () => {
    const src = L('# T\n\n5 rounds:\n  - 10 Push-Up\n\nconditioning:\n  AMRAP 5min:\n    - 5 Row\n\nscore: reps\n');
    eq(add(src, 3, '- 1 Burpee')[4], '  - 1 Burpee');
    for (const near of [null, 1, 10]) eq(add(src, near, '- 1 Burpee')[8], '    - 1 Burpee', String(near));
    eq(add(src, 10, '3 rounds:').slice(8), ['', '3 rounds:', '  -', '', 'score: reps'], 'a block goes above the score');
  });

  it('adds several lines in order', () => {
    eq(edit.add(['5 rounds:', '  - 10 Push-Up'], 2, ['- 1 Burpee', '- 2 Row']),
      { lines: ['5 rounds:', '  - 10 Push-Up', '  - 1 Burpee', '  - 2 Row'], line: 3 });
  });

  it('adds a comment beside a row without touching the rest', () => {
    eq(add(['5 rounds:', '  - 10 Push-Up'], 1, '// steady'), ['5 rounds:', '  // steady', '  - 10 Push-Up']);
  });
});

describe('edit: a block around lines, and away again', () => {
  const TWO = L('# T\nfor time:\n  - 10 Push-Up\n  - 15 Air Squat\n  - 20 Pull-Up\n\ncooldown:\n  - 400m Run\n');
  const at = (l: string[], text: string) => l.findIndex((x) => x.trim() === text) + 1;

  it('puts lines that stand together in a block, where they were', () => {
    const out = edit.group(TWO, [4, 5], '3 rounds:');
    eq(T(out.lines), '# T\nfor time:\n  - 10 Push-Up\n  3 rounds:\n    - 15 Air Squat\n    - 20 Pull-Up\n\ncooldown:\n  - 400m Run\n');
    eq(out.line, 4);
  });

  it('brings lines from elsewhere to the first of them, and leaves an empty line in a block they emptied', () => {
    const { lines } = edit.group(TWO, [8, 5, 3], '3 rounds:');
    eq(T(lines), '# T\nfor time:\n  3 rounds:\n    - 10 Push-Up\n    - 20 Pull-Up\n    - 400m Run\n  - 15 Air Squat\n\ncooldown:\n  -\n');
  });

  it('takes whole blocks, with the blank line between them, and what is in one goes along once', () => {
    const { lines } = edit.group(TWO, [2, 4, 7], '3 rounds:');
    eq(T(lines), '# T\n\n3 rounds:\n  for time:\n    - 10 Push-Up\n    - 15 Air Squat\n    - 20 Pull-Up\n\n  cooldown:\n    - 400m Run\n');
  });

  it('shows the new block as one in a file that nobody indented', () => {
    const flat = L('for time:\n- 10 Push-Up\n- 15 Air Squat\n- 20 Pull-Up\n');
    eq(T(edit.group(flat, [3, 4], '3 rounds:').lines), 'for time:\n  - 10 Push-Up\n  3 rounds:\n    - 15 Air Squat\n    - 20 Pull-Up\n');
  });

  it('leaves the title, a score and a table of variants alone', () => {
    const lines = L('# T\nscore: reps\n\nfor time:\n  - 10 Push-Up\n\nvariants:\n  women: @ 65lb\n');
    for (const line of [1, 2, 7, 8]) {
      eq(edit.group(lines, [line, 5], '3 rounds:').lines, lines, `line ${line} in a block`);
      eq(edit.ungroup(lines, line).lines, lines, `line ${line} ungrouped`);
    }
  });

  it('takes a block away and keeps its lines, and the comments', () => {
    const lines = L('# T\n// the buy-in\nfor time:\n  // easy\n  - 10 Push-Up\n  - 15 Air Squat\n\ncooldown:\n  - 400m Run\n');
    const out = edit.ungroup(lines, 3);
    eq(T(out.lines), '# T\n// the buy-in\n// easy\n- 10 Push-Up\n- 15 Air Squat\n\ncooldown:\n  - 400m Run\n');
    eq(out.lines[out.line - 1], '- 10 Push-Up');
  });

  it('keeps the lines out of a block above that would take them in', () => {
    const flat = L('for time:\n- 10 Push-Up\ncooldown:\n- 400m Run\n');
    const { lines } = edit.ungroup(flat, 3);
    eq(readLines(T(lines)).map((n) => n.text), ['for time:', '- 400m Run']);
  });

  it('gives a block’s score to what it was in, unless that has one', () => {
    const block = 'for time:\n  - 10 Push-Up\n  score: load\n';
    eq(T(edit.ungroup(L(block), 1).lines), '- 10 Push-Up\nscore: load\n');
    eq(T(edit.ungroup(L(`score: reps\n\n${block}`), 3).lines), 'score: reps\n\n- 10 Push-Up\n');
  });

  it('takes several lines out at once', () => {
    eq(T(edit.removeAll(TWO, [3, 5]).lines), '# T\nfor time:\n  - 15 Air Squat\n\ncooldown:\n  - 400m Run\n');
    eq(edit.removeAll(TWO, [2, 4, 8]).lines.filter((l) => l.trim()), ['# T', 'cooldown:', '  -']);
    ok(at(edit.removeAll(TWO, [3, 4, 5]).lines, '-') === 3, 'an emptied block stays, with an empty line');
  });
});

describe('edit: every move of every library workout', () => {
  // The rule these edits exist to keep: nothing is lost, and nothing ends up
  // where the parser doesn't read it. Tried on each workout as written and with
  // its indentation taken off, which is where the old edits went wrong.
  const files = ['crossfit', 'hyrox', 'tabata'].flatMap((d) => {
    const dir = join(corpus, '../workouts', d);
    return readdirSync(dir).filter((f) => f.endsWith('.wdl')).map((f) => join(dir, f));
  });
  const words = (l: string[]) => l.map((x) => x.trim()).filter((x) => x && x !== '-').sort();
  const errors = (l: string[]) => parse(T(l)).errors.length;
  /** Each line's text with its parent's and the one before it, off the tree. */
  const around = (l: string[], line: number) => {
    let found: string[] | null = null;
    const walk = (nodes: any[], up: string) => nodes.forEach((n, i) => {
      if (n.line === line) found = [up, nodes[i - 1]?.text ?? '', nodes[i + 1]?.text ?? ''];
      walk(n.children, n.text);
    });
    walk(readLines(T(l)), '');
    return found!;
  };

  it('loses nothing, and lands where it was put', () => {
    let tried = 0;
    const wrong = new Set<string>();
    for (const f of files) for (const flat of [false, true]) {
      const lines = L(readFileSync(f, 'utf8')).map((l) => (flat ? l.trimStart() : l));
      const [was, bad] = [words(lines), errors(lines)];
      const map = spans(lines);
      const rows = [...map.keys()];
      const text = (n: number) => lines[n - 1].trim();
      const check = (what: string, a: number, out: edit.Placed) => {
        tried++;
        const ok = String(words(out.lines)) === String(was) && errors(out.lines) <= bad && out.lines[out.line - 1].trim() === text(a);
        if (!ok) wrong.add(`${f.split('/').pop()}${flat ? ' flat' : ''}: ${what} ${text(a)}`);
      };
      for (const a of rows) {
        for (const dir of [-1, 1] as const) {
          check('move', a, edit.move(lines, a, dir));
          check('nest', a, edit.nest(lines, a, dir));
        }
        if (rows.length > 8) continue;
        for (const b of rows) {
          const out = edit.moveTo(lines, a, b, 'before');
          check(`before ${text(b)}:`, a, out);
          const inside = (() => { const s = map.get(a)!; return b >= s.from && b <= s.to; })();
          const plain = [a, b].every((n) => !/^(?:[#@]|\/\/|score|on cap|tiebreak)/.test(text(n)));
          if (plain && !inside && !new Set(lines.map((l) => l.trim())).has('variants:')
            && around(out.lines, out.line)[2] !== text(b).replace(/\s+\/\/.*$/, '')) wrong.add(`${f.split('/').pop()}: ${text(a)} is not before ${text(b)}`);
        }
      }
    }
    ok(tried > 3000, `${tried} moves`);
    eq([...wrong], []);
  });

  it('groups any two lines and takes any block away, and loses nothing else', () => {
    let tried = 0;
    const wrong = new Set<string>();
    for (const f of files) for (const flat of [false, true]) {
      const lines = L(readFileSync(f, 'utf8')).map((l) => (flat ? l.trimStart() : l));
      const [was, bad] = [words(lines), errors(lines)];
      const name = `${f.split('/').pop()}${flat ? ' flat' : ''}`;
      const map = spans(lines);
      const work: number[] = [];
      const walk = (nodes: any[]) => nodes.forEach((n) => {
        if (!n.line || /^(?:[#@]|score|on cap|tiebreak|variants)/i.test(n.text)) return;
        work.push(n.line);
        walk(n.children);
      });
      walk(readLines(T(lines)));
      const texts = (nodes: any[]): string[] => nodes.flatMap((n) => [n.text, ...texts(n.children)]);
      for (const a of work) for (const b of work) {
        if (b < a || (work.length > 6 && b > work[work.indexOf(a) + 2])) continue;
        tried++;
        const out = edit.group(lines, [a, b], '97 rounds:');
        const box = (function find(nodes: any[]): any { for (const n of nodes) { if (n.line === out.line) return n; const x = find(n.children); if (x) return x; } })(readLines(T(out.lines)));
        const holds = [a, b].every((l) => texts(box?.children ?? []).includes(map.get(l)!.node.text));
        if (box?.text !== '97 rounds:' || !holds || errors(out.lines) > bad || String(words(out.lines)) !== String([...was, '97 rounds:'].sort())) wrong.add(`${name}: group ${a} and ${b}`);
        // And away again: the same words, and nothing left of the block.
        const back = edit.ungroup(out.lines, out.line);
        if (String(words(back.lines)) !== String(was) || errors(back.lines) > bad) wrong.add(`${name}: group ${a} and ${b}, and back`);
      }
      for (const a of work) {
        const { node } = map.get(a)!;
        if (!node.text.endsWith(':') || !node.children.length) continue;
        tried++;
        const out = edit.ungroup(lines, a);
        const left = words(out.lines).length;
        if (out.lines === lines || left < was.length - 1 - node.children.filter((k) => /^(?:score|on cap|tiebreak)/i.test(k.text)).length) wrong.add(`${name}: ungroup ${node.text}`);
      }
    }
    ok(tried > 1000, `${tried} tried`);
    eq([...wrong], []);
  });
});

describe('edit — a title is only words', () => {
  const body = ['', '5 rounds:', '  - 10 Burpee', '  - 5 Pull-Up'];
  for (const title of ['# Day 1:', '# Partner WOD {', '# 21-15-9:', '@source The board:']) {
    it(`\`${title}\` takes nothing in`, () => {
      const lines = [title, ...body];
      const { workout, errors } = parse(T(lines));
      eq(errors, []);
      eq(workout.body.length, 1);
      eq(logicalEnd(lines, 1), 1);
      eq(remove(lines, 1), body.slice(1));
      eq(replaceLogical(lines, 1, '# Day 2:'), ['# Day 2:', ...body]);
      const tidy = format(workout);
      eq(format(parse(tidy).workout), tidy);
      eq(parse(tidy).workout.body.length, 1);
    });
    it(`\`${title}\` takes nothing in that is indented either`, () => {
      const under = body.slice(1).map((l) => `  ${l}`);
      const lines = [title, ...under];
      const { workout, errors } = parse(T(lines));
      eq(errors, []);
      eq(workout.body.length, 1);
      eq(remove(lines, 1), under);
      eq(moveTo(under, title, 1, 'before').filter((l) => l), [`  ${title}`, ...under]);
    });
    it(`\`${title}\` goes on top, and nothing with it`, () => {
      const lines = body.slice(1);
      eq(moveTo(lines, title, 1, 'before').filter((l) => l), [title, ...lines]);
      eq(add([title, ...body], null, 'AMRAP 5min:').slice(0, 5), [title, ...body]);
    });
  }
});
