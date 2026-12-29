/**
 * `apps/shared/workout-parts.js` reads a workout's text for its colors without
 * the core. This holds it to the grammar: over every workout, every documented
 * form and every example in the spec, it has to find the movement the parser
 * finds, and see a weight, an amount, a rest or a block where the parser does.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { allCases } from './golden/vocabulary.ts';
// @ts-ignore a plain browser module with no types
import { readParts } from '../../../apps/shared/workout-parts.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const examples = (readdirSync(join(root, 'examples'), { recursive: true }) as string[])
  .filter((f) => f.endsWith('.wdl')).map((f) => [f, readFileSync(join(root, 'examples', f), 'utf8')]);
const spec = [...readFileSync(join(root, 'spec/spec-0.1.md'), 'utf8').matchAll(/```[a-z]*\n([^]*?)```/g)]
  .map((m, i) => [`spec example ${i + 1}`, m[1]]);
const sources = [...examples, ...spec, ...allCases().map(({ key, src }) => [key, src])];

const joined = (line: any) => line.parts.map((p: any) => p.text).join('');
const said = (source: string) => readParts(source)
  .map((l: any) => l.parts.filter((p: any) => p.part).map((p: any) => `${p.part}:${p.text}`).join(' '));

/** Where the two readings of one source differ. */
function differences(source: string): string[] {
  const lines = readParts(source);
  const raw = source.split('\n');
  const { workout, errors } = parse(source);
  const unread = new Set(errors.map((e) => e.line));
  const out: string[] = [];
  const walk = (nodes: any[]) => {
    for (const n of nodes) {
      const text = raw[n?.line - 1];
      if (text === undefined || unread.has(n.line)) continue;
      const line = lines[n.line - 1];
      const has = (part: string) => line.parts.filter((p: any) => p.part === part).map((p: any) => p.text);
      const same = (what: string, parser: unknown, parts: unknown) => {
        if (JSON.stringify(parser) !== JSON.stringify(parts)) out.push(`${text.trim()} — ${what}: the parser has ${JSON.stringify(parser)}, the parts ${JSON.stringify(parts)}`);
      };
      if (n.node === 'block') {
        same('kind', n.type === 'section' ? 'section' : 'header', line.kind);
        walk(n.children);
      } else if (n.node === 'interrupt') {
        same('kind', 'header', line.kind);
        walk(n.body);
      } else if (n.node === 'rest') same('rest', true, has('rest').length > 0);
      else if (n.node === 'step' && n.optionsForm !== 'block' && !text.includes('{')) {
        const others = (n.options ?? []).slice(1);
        same('movement', [n.movement, ...others.map((o: any) => o.movement)], has('movement'));
        const weighed = [n, ...others.map((o: any) => o.parts ?? {})].some((s) => s.targets?.length || s.rx);
        if (!/wearing/i.test(text)) same('weight', weighed, has('load').length > 0);
        // An amount the language holds unread (`100-150ft`) is still colored as one.
        if (!n.unknown?.length) same('amount', n.quantity.kind !== 'open' || !!n.sets || !!n.perRound, has('amount').length > 0);
      }
    }
  };
  walk(workout.body);
  return out;
}

describe('workout parts — the same workout the parser reads', () => {
  it('loses and adds nothing: the parts of a line are the line', () => {
    for (const [name, source] of sources) eq(readParts(source).map(joined).join('\n'), source, name);
  });
  it('agrees with the parser over every example, form and spec block', () => {
    ok(sources.length > 900, `${sources.length} sources`);
    eq(sources.flatMap(([name, source]) => differences(source).map((d) => `${name}: ${d}`)), []);
  });
});

describe('workout parts — what is what', () => {
  it('a header, by what makes it end', () => {
    eq(said('5 rounds for time @ 155lb:'), ['repeat:5 rounds clock:for time load:@ 155lb mark::']);
    eq(said('AMRAP 20min:\n21-15-9:\nany order:\nBarbell work:'),
      ['clock:AMRAP 20min mark::', 'repeat:21-15-9 mark::', 'order:any order mark::', 'section:Barbell work mark::']);
    eq(said('for time, cap 12min, wearing 20lb Vest:'), ['clock:for time mark:, clock:cap 12min mark:, load:wearing 20lb Vest mark::']);
  });
  it('a step with everything on it', () => {
    eq(said('- 4x8-12 DB Rows (each arm) @ 50lb, tempo 3010, rest 90s // slow'),
      ['mark:- amount:4x8-12 movement:DB Rows detail:(each arm) load:@ 50lb mark:, detail:tempo 3010 mark:, rest:rest 90s comment:// slow']);
    eq(said('- 12 KB Swings @ 24kg or 200m Run'), ['mark:- amount:12 movement:KB Swings load:@ 24kg mark:or amount:200m movement:Run']);
  });
  it('a header with its work on the same line', () => {
    eq(said('work 20s: max Row'), ['clock:work 20s mark:: amount:max movement:Row']);
    eq(said('8 rounds: { work 20s: Pull-Up, rest 10s }'),
      ['repeat:8 rounds mark:: mark:{ clock:work 20s mark:: movement:Pull-Up mark:, rest:rest 10s mark:}']);
  });
  it('the variants, whose lines look like blocks', () => {
    eq(said('variants:\n  women:\n    sled-push: 102kg\nscore: time'),
      ['section:variants mark::', 'section:women mark::', 'movement:sled-push mark:: load:102kg', 'score:score: score:time']);
  });
  it('text nobody has finished typing', () => {
    for (const half of ['-', '- ', '- 10', '@', '#', ':', '{', '8 rounds: { work', '- 5 Squat @', '- 5 Squat,', '- 5 or', 'rest', '"', '- (', '\r', '- 5 x']) {
      eq(readParts(half).map(joined).join('\n'), half, JSON.stringify(half));
      // Text shown with no parts at all is how it looks when one went missing.
      ok(!half.trim() || readParts(half).some((l: any) => l.parts.some((p: any) => p.part)), JSON.stringify(half));
    }
  });
  it('every workout as it is typed, letter by letter', () => {
    for (const [name, source] of examples.filter((_, i) => i % 12 === 0)) {
      for (let n = 1; n <= source.length; n++) {
        const typed = source.slice(0, n);
        const lines = readParts(typed);
        eq(lines.map(joined).join('\n'), typed, name);
        ok(lines.every((l: any) => !joined(l).trim() || l.parts.some((p: any) => p.part)), `${name}: ${JSON.stringify(typed.slice(-30))}`);
      }
    }
  });
  it('a long line of nothing sensible, in no time', () => {
    const start = Date.now();
    for (const bit of ['5 sets ', '1m ', '1', '5 x ', '(', '@ 1 ', 'or ', ', ', '{', '1-', 'a: ']) readParts(`- ${bit.repeat(3000)}`);
    ok(Date.now() - start < 3000, `${Date.now() - start} ms`);
  });
});
