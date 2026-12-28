/**
 * The numbers an editor puts − and + on, and what a press makes of the line.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, eq, ok } from './lib.ts';
import { numbersIn, nudge } from '../src/line-numbers.ts';
import { parse } from '../src/parse.ts';

const shown = (line: string) => numbersIn(line).map((n) => n.text);
const press = (line: string, i: number, dir: -1 | 1) => nudge(line, numbersIn(line)[i], dir);

describe('line numbers: finding them', () => {
  it('shows each with its unit', () => {
    eq(shown('- 15 Air Squat'), ['15']);
    eq(shown('  - 400m Run'), ['400m']);
    eq(shown('- 20 cal Row'), ['20cal']);
    eq(shown('- 5x5 Back Squat @ 70%'), ['5 ×', '5', '70%']);
    eq(shown('- 10 Dumbbell Curl @ 2x35lb'), ['10', '2 ×', '35lb']);
    eq(shown('AMRAP 12min, cap 1:30:'), ['12min', '1:30']);
    eq(shown('E2MOM 10min:'), ['2min', '10min']);
  });

  it('gives a run of numbers the unit that ends it', () => {
    eq(shown('21-15-9:'), ['21', '15', '9']);
    eq(shown('- 250-500-750m Row'), ['250m', '500m', '750m']);
    eq(shown('- 20 Thruster @ 95/65lb'), ['20', '95lb', '65lb']);
    eq(shown('- 8..1 Burpee'), ['8', '1']);
  });

  it('leaves names, notes, comments and what is about the workout alone', () => {
    eq(shown('- 10 90 Degree Push-Up'), ['10']);
    eq(shown('- 10 Row, note: "keep it under 2:10"'), ['10']);
    eq(shown('- 10 Row // 3 of us'), ['10']);
    eq(shown('- 10 T2B'), ['10']);
    for (const line of ['# Day 3', '@date 2026-12-28', '// 5 minutes', '-', 'warmup:']) eq(shown(line), [], line);
  });
});

describe('line numbers: a press', () => {
  it('goes to the next round figure for its unit', () => {
    eq(press('- 15 Air Squat', 0, 1), '- 16 Air Squat');
    eq(press('- 10 Swing @ 35lb', 1, 1), '- 10 Swing @ 40lb');
    eq(press('- 10 Swing @ 33lb', 1, 1), '- 10 Swing @ 35lb');
    eq(press('- 10 Swing @ 33lb', 1, -1), '- 10 Swing @ 30lb');
    eq(press('- 400m Run', 0, 1), '- 500m Run');
    eq(press('- 200m Run', 0, 1), '- 300m Run');
    eq(press('- 200m Run', 0, -1), '- 190m Run');
    eq(press('- 1:50 Plank', 0, 1), '- 2:00 Plank');
    eq(press('- 30s Plank', 0, -1), '- 25s Plank');
    eq(press('- 10s Plank', 0, -1), '- 9s Plank');
    eq(press('- 1.5mi Run', 0, 1), '- 2mi Run');
  });

  it('stops above nothing', () => {
    eq(press('1 rounds:', 0, -1), '1 rounds:');
    eq(press('- 10 Swing @ 5lb', 1, -1), '- 10 Swing @ 5lb');
  });

  it('changes one number of any line in the library, and the line still reads', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '../../../examples');
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.wdl'));
    let tried = 0;
    const wrong: string[] = [];
    for (const f of files) {
      const lines = readFileSync(join(dir, f), 'utf8').split('\n');
      const errors = parse(lines.join('\n')).errors.length;
      lines.forEach((line, k) => {
        if (/[{}]/.test(line)) return;
        for (const n of numbersIn(line)) for (const dir of [-1, 1] as const) {
          const next = nudge(line, n, dir);
          if (next === line) continue;
          tried++;
          const here = numbersIn(next);
          const others = (list: { text: string }[]) => list.map((x) => x.text).filter((_, i) => i !== numbersIn(line).findIndex((x) => x.at === n.at)).join();
          if (others(here) !== others(numbersIn(line))) wrong.push(`${f}: ${line.trim()} -> ${next.trim()}`);
          else if (parse(lines.with(k, next).join('\n')).errors.length > errors) wrong.push(`${f}: ${next.trim()} doesn't read`);
        }
      });
    }
    ok(tried > 500, `${tried} presses`);
    eq(wrong, []);
  });
});
