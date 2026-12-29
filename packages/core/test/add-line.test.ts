/** What is typed to add a line or swap a movement (`apps/builder/add-line.js`). */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, eq, ok } from './lib.ts';
import { wdl } from '../src/grammar/parser.ts';
import { parse } from '../src/parse.ts';
// @ts-ignore — plain ESM shared with the browser, no types
import { asked, written, swapped, blockAsked, similar } from '../../../apps/builder/add-line.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const list = JSON.parse(readFileSync(join(root, 'registry/movements.json'), 'utf8')).movements as any[];
const named = (title: string) => list.find((m) => m.title === title)!;
const g = wdl();
const add = (typed: string, title: string) => written(named(title), asked(typed, g));
const swap = (line: string, title: string, typed = '') => swapped(line, named(title), asked(typed, g), g);

describe('add-line: what was typed', () => {
  it('finds the amount, the movement and the weight, with or without the @', () => {
    eq(asked('20 wall ball 14lb', g), { amount: '20 ', name: 'wall ball', rest: ' @ 14lb' });
    eq(asked('20 wall ball @ 14lb', g), { amount: '20 ', name: 'wall ball', rest: ' @ 14lb' });
    eq(asked('10 db curl 2x35lb', g), { amount: '10 ', name: 'db curl', rest: ' @ 2x35lb' });
    eq(asked('20 wall ball 20/14lb', g).rest, ' @ 20/14lb');
    eq(asked('20 box jump 24in', g).rest, ' @ 24in');
    eq(asked('5x5 back squat 70%', g), { amount: '5x5 ', name: 'back squat', rest: ' @ 70%' });
  });
  it('takes an amount with a unit, a word for one, and one written last', () => {
    eq(asked('400m run', g).amount, '400m ');
    eq(asked('max pull-up', g), { amount: 'max ', name: 'pull-up', rest: '' });
    eq(asked('row 400m', g), { amount: '400m ', name: 'row', rest: '' });
    eq(asked('wall ball 20', g), { amount: '20 ', name: 'wall ball', rest: '' });
    eq(asked('wall ball 20 14lb', g), { amount: '20 ', name: 'wall ball', rest: ' @ 14lb' });
  });
  it('reads a line that is still being typed', () => {
    eq(asked('', g), { amount: '', name: '', rest: '' });
    eq(asked('20', g), { amount: '20 ', name: '', rest: '' });
    eq(asked('20 ', g), { amount: '20 ', name: '', rest: '' });
    eq(asked('400m', g), { amount: '400m ', name: '', rest: '' });
    eq(asked('20 wall ball @', g).name, 'wall ball');
    eq(asked('20 wall ball, note: "', g).name, 'wall ball');
  });
  it('keeps what follows the movement', () => {
    eq(asked('10 dumbbell snatch 50lb, alternating', g).rest, ' @ 50lb, alternating');
  });
});

describe('add-line: the line it adds', () => {
  it('is the movement by its own name, with what was typed', () => {
    eq(add('20 wall ball 14lb', 'Air Squat'), '20 Air Squat @ 14lb');
    eq(add('run', 'Run'), '400m Run');
    eq(add('squat', 'Air Squat'), '10 Air Squat');
    eq(add('1 mile run', 'Run'), '1 mile Run');
  });
  it('reads back with nothing to complain of, whatever the movement', () => {
    const bad = list.filter((m) => parse(`- ${written(m, asked('20 x 14lb', g))}\n`).errors.length);
    eq(bad.map((m) => m.title), []);
  });
});

describe('add-line: a swap', () => {
  it('changes the movement and nothing else', () => {
    eq(swap('- 10 Front Squat @ 95lb, note: "slow"', 'Back Squat'), '- 10 Back Squat @ 95lb, note: "slow"');
    eq(swap('10 Push-Ups', 'Pull-Up'), '10 Pull-Up');
    eq(swap('- 5x5 Back Squat', 'Deadlift'), '- 5x5 Deadlift');
  });
  it('takes the count and the weight that were typed with it', () => {
    eq(swap('- 10 Front Squat @ 95lb, note: "slow"', 'Back Squat', '8 back squat 135lb'), '- 8 Back Squat @ 135lb, note: "slow"');
    eq(swap('- 10 Front Squat @ 95lb', 'Back Squat', '8 back squat'), '- 8 Back Squat @ 95lb');
  });
  it('drops an amount the new movement can’t have', () => {
    eq(swap('- 400m Run', 'Row'), '- 400m Row');
    eq(swap('- 400m Run', 'Pull-Up'), '- 10 Pull-Up');
    eq(swap('- 10 Pull-Up', 'Run'), '- 400m Run');
    eq(swap('- 10 Air Squat', 'Walking Lunge'), '- 10 Walking Lunge', 'measured in distance, and counted too');
    eq(swap('- max Pull-Up', 'Push-Up'), '- max Push-Up');
  });
  it('drops a side the new movement doesn’t have', () => {
    eq(swap('- 10 Dumbbell Snatch (split) @ 50lb', 'Back Squat'), '- 10 Back Squat @ 50lb');
  });
  it('offers what does the same work first', () => {
    const near = similar(named('Back Squat'), list).map((m: any) => m.title);
    ok(near.length > 3 && near.every((t: string) => t !== 'Back Squat'));
    ok(near.some((t: string) => /squat/i.test(t)), near.join(', '));
  });
});

describe('add-line: a block', () => {
  it('is known without its colon when it can be nothing else', () => {
    for (const t of ['5 rounds', 'AMRAP 12min', 'emom 8', 'for time', '21-15-9', '5 rounds:']) eq(blockAsked(t, g), { text: `${t.replace(':', '')}:` });
    eq(blockAsked('20 wall ball', g), null);
    eq(blockAsked('Warmup', g), { text: 'Warmup:', part: 'known' });
    eq(blockAsked('thruster', g)!.part, 'maybe');
    eq(blockAsked('warmup:', g), { text: 'warmup:' });
  });
});
