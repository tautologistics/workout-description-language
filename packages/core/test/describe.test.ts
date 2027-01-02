/**
 * What a list of workouts is narrowed by: `describe()`, the facts stored beside a text
 * (`apps/shared/facts.js`), and that a save, a load and a backfill all store the same.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe as facts } from '../src/describe.ts';
import { describe, it, eq, ok } from './lib.ts';
// @ts-ignore plain browser modules with no types
import { factsFor, factsOf, markOf, sameFacts } from '../../../apps/shared/facts.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const rows = JSON.parse(readFileSync(join(root, 'fixtures/workouts.json'), 'utf8')).workouts.filter((r: any) => r.visibility === 'public' && r.wdlId);
const format = (source: string) => facts(source).format;
const moves = (source: string) => facts(source).moves;

describe('describe — the format', () => {
  it('of the 43 library workouts', () => {
    const by: Record<string, string[]> = {};
    for (const r of rows) (by[format(r.source)] ??= []).push(r.wdlId);
    eq(by['for-time'].length, 33);
    delete by['for-time'];
    eq(Object.fromEntries(Object.entries(by).sort()), {
      amrap: ['crossfit:cindy', 'crossfit:mary', 'crossfit:nate', 'crossfit:nicole'],
      intervals: ['crossfit:chelsea', 'crossfit:fight-gone-bad', 'tabata:protocol', 'tabata:something-else', 'tabata:this'],
      strength: ['crossfit:crossfit-total'],
    });
  });
  it('is an AMRAP with something before or after it, and several in a row', () => {
    eq(format('- 500m Row\nAMRAP 10min:\n  - 5 Burpees\n'), 'amrap');
    eq(format('AMRAP 5min:\n  - 5 Burpees\nrest 1min\nAMRAP 5min:\n  - 5 Push-Ups\n'), 'amrap');
  });
  it('is for time where the whole is, whatever is in it', () => {
    eq(format('for time:\n  - 800m Run\n  AMRAP 10min:\n    - 5 Burpees\n  - 800m Run\n'), 'for-time');
    eq(format('5 rounds:\n  - 20 Pull-Ups\n\nscore: time per round\n'), 'for-time');
  });
  it('says so where no clock and no score is written, and guesses none', () => {
    eq(format('3 rounds:\n  - 10 Push-Ups\n  - 400m Run\n'), 'untimed');
    eq(format('- 10 Push-Ups\n'), 'untimed');
    eq(format(''), 'untimed');
  });
  it('is neither where a cap or another score is written', () => {
    for (const s of ['5 rounds, cap 20min:\n  - 10 Push-Ups\n', '21-15-9, cap 10min:\n  - Push-Ups\n', '5 rounds:\n  - max Pull-Up\n\nscore: reps\n']) eq(format(s), 'other', s);
  });
  it('is not intervals for one piece of work', () => {
    eq(format('- 30min Run\n'), 'other');
    eq(format('5 rounds:\n  - 3min Run\n  rest 1min\n'), 'intervals');
  });
});

describe('describe — the movements', () => {
  it('are named as the registry names them, however they are written', () => {
    eq(moves('- 10 T2B\n- 500m Ski Erg\n- 12 KB Swings\n'), [['Toes-to-Bar'], ['SkiErg'], ['Kettlebell Swing']]);
  });
  it('are named as written, for one, where the registry has none', () => {
    eq(moves('- 10 DB Wobbles\n- 5 Sky Presses\n'), [['Dumbbell Wobble'], ['Sky Press']]);
  });
  it('are together where a line offers a choice, and each line once', () => {
    eq(moves('3 rounds:\n  - 400m Run or Row\n  - 10 Burpees\n- 200m Row or Run\n- 5 Burpees\n- 1mi Run\n'), [['Run', 'Row'], ['Burpee'], ['Run']]);
  });
  it('of an active rest count, since somebody does them', () => {
    eq(moves('5 rounds:\n  - 10 Thrusters\n  rest 400m Run\n'), [['Thruster'], ['Run']]);
    eq(moves('5 rounds:\n  - 10 Thrusters\n  rest 1min\n'), [['Thruster']]);
    eq(moves('5 rounds:\n  - 10 Thrusters\n  rest 400m Run or Row\n'), [['Thruster'], ['Run', 'Row']]);
    eq(moves('5 rounds:\n  - 10 Thrusters\n  rest 1min easy Row\n'), [['Thruster'], ['Row']]);
    eq(moves('5 rounds:\n  - 10 Thrusters\n  rest 1min between rounds\n'), [['Thruster']]);
  });
  it('of a rep scheme, an interruption and a superset are all there', () => {
    eq(moves('for time:\n  21-15-9:\n    - Thrusters\n    - Pull-Ups\n'), [['Thruster'], ['Pull-Up']]);
    const all = rows.flatMap((r: any) => moves(r.source).flat());
    ok(all.length > 80 && all.every((m: string) => m && !m.startsWith('?')));
  });
  it('can be read from every file of the corpus', () => {
    const dir = join(root, 'examples/corpus');
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.wdl'))) ok(facts(readFileSync(join(dir, f), 'utf8')).format, f);
  });
});

describe('facts — beside the text they are of', () => {
  const source = '# A\n\n- 10 Burpees\n';
  const stored = factsFor(source, facts);
  it('hold while the text does, and count as none once it is another', () => {
    eq(factsOf({ facts: stored, source }), stored);
    eq(factsOf({ facts: stored, source: source.replaceAll('\n', '\r\n') }), stored);
    eq(factsOf({ facts: stored, source: '# A\n\n- 12 Burpees\n' }), null);
    for (const none of [undefined, null, '', {}, { of: markOf(source) }]) eq(factsOf({ facts: none, source }), null);
  });
  it('are the same in whatever order the database gives them', () => {
    const { v, format: f, moves: m, of } = stored;
    ok(sameFacts(stored, { format: f, moves: m, of, v }));
    ok(!sameFacts(stored, { ...stored, v: v + 1 }) && !sameFacts(stored, null) && sameFacts(null, undefined));
  });
  it('are none for a text that cannot be described, so that it is still saved', () => {
    const { warn } = console;
    console.warn = () => {};
    try { eq(factsFor(source, () => { throw new Error('no grammar'); }), null); } finally { console.warn = warn; }
  });
  it('of the committed library are what the text says (if not: make workouts:load against make serve)', () => {
    for (const r of rows) eq(r.facts, factsFor(r.source, facts), r.wdlId);
  });
});
