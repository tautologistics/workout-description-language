/**
 * Negative cases. What the parser rejects today is thin — semantic validation
 * (spec §12, the never-guess rule) is the next layer and is not built. The
 * `pending` entries below keep that gap visible in the suite rather than
 * letting silence imply coverage.
 */
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { format } from '../src/format.ts';

const errs = (src: string) => parse(src).errors;

describe('errors', () => {
  it('rejects an unrecognized block header', () => {
    const e = errs('frobnicate 5:\n  - 10 Burpee');
    eq(e.length, 1);
    ok(/unrecognized block header/.test(e[0].message), e[0]?.message);
    eq(e[0].line, 1);
  });

  it('rejects an unreadable rest duration', () => {
    const e = errs('5 sets:\n  - 5 Back Squat\n  rest banana');
    eq(e.length, 1);
    ok(/unreadable rest duration/.test(e[0].message), e[0]?.message);
    eq(e[0].line, 3);
  });

  // W1: a rest with no bound means *unbounded*, so dropping the text of one the
  // language cannot read flipped its meaning. The error stays; the text is held.
  for (const bound of ['a while', 'banana', 'banana after last', 'for a bit']) {
    it(`fmt round-trips an unreadable rest "${bound}" and stays reported`, () => {
      const src = `5 sets:\n  - 5 Back Squat\n  rest ${bound}\n`;
      const first = format(parse(src).workout);
      ok(first.includes(`rest ${bound}`), first);
      eq(format(parse(first).workout), first);
      eq(parse(first).errors.length, 1);
      ok(/unreadable rest duration/.test(parse(first).errors[0].message));
    });
  }

  // DEC-038: a line indented under a step used to be dropped (check clean, fmt
  // deleting it). It is held verbatim, written back, and reported per line.
  for (const [name, src, n] of [
    ['a note child', '- Bike\n  note: "easy"\n- 5 Pull-Ups\n', 1],
    ['a note child in a block', '3 rounds:\n  - 5 Pull-Ups\n    note: "slow"\n  - 5min Bike\n    note: "easy"\n', 2],
    ['a nested step child', '- Bike\n  - 3 Squats\n    note: "x"\n', 2],
    ['a comment among children', '- Bike\n  // keep\n  note: "easy"\n', 1],
  ] as const) {
    it(`fmt keeps ${name} indented under a step and reports it`, () => {
      const r = parse(src);
      const lines = src.split('\n').filter((l) => l.trim() && !l.includes('//'));
      eq(r.errors.length, n);
      ok(r.errors.every((e) => /indented under a step/.test(e.message)), r.errors[0]?.message);
      const out = format(r.workout);
      eq(out, src);                       // fmt of the source equals the source
      for (const l of lines) ok(out.includes(l.trim()), `lost ${l}`);
      eq(format(parse(out).workout), out); // and it is stable
    });
  }

  it('a step with no child lines carries no held lines', () => {
    const r = parse('- 5min Bike, note: "easy"\n');
    eq(r.errors.length, 0);
    ok(!('strayLines' in (r.workout.body[0] as object)));
  });

  it('reports the source line for every error', () => {
    // A digit on the head keeps it an unreadable kind rather than a bare section
    // label — see `grammar.test.ts` "reads a bare-label header as a section".
    const e = errs('# T\n\n\nfrobnicate 5:\n  - 1 Burpee');
    eq(e[0].line, 4);
  });

  it('still produces a usable AST alongside errors', () => {
    const { workout, errors } = parse('frobnicate 5:\n  - 10 Burpee');
    ok(errors.length, 'errored');
    ok(workout.body.length === 1, 'body survived');
  });

  it('accepts an unregistered movement without complaint', () => {
    const { workout, errors } = parse('for time:\n  - 20 Sandbag Bear Hug Carry');
    eq(errors.length, 0);
    eq((workout.body[0] as any).children[0].movement, 'Sandbag Bear Hug Carry');
  });

  it('does not silently drop unknown qualifiers', () => {
    const { workout } = parse('for time:\n  - 10 Thruster @ 95lb, wearing a hat');
    eq((workout.body[0] as any).children[0].notes, ['wearing a hat']);
  });

  // The eight cases formerly pending here are now enforced in validate.test.ts.
});

describe('scoring a workout twice', () => {
  it('reports a second `score:` rather than keeping the last one', () => {
    // Silently overwriting sent the author to a validation error about a score
    // they had not chosen, with no hint their first line had been discarded.
    const { workout, errors } = parse('for time:\n  - 10 Burpees\nscore: time\nscore: rounds + reps\n');
    eq(workout.score?.primary, 'time', 'the one written first stands');
    eq(errors.length, 1);
    eq(errors[0].line, 4);
    ok(errors[0].message.includes('already scored by `time`'), errors[0].message);
    ok(errors[0].message.includes('tiebreak'), 'and says what to do instead');
  });

  it('leaves the two legitimate ways to score twice alone', () => {
    // A tiebreak is a second measure of the same workout...
    const tie = parse('for time:\n  - 10 Burpees\nscore: time\ntiebreak: rounds + reps\n');
    eq(tie.errors, []);
    eq(tie.workout.score?.tiebreak, 'rounds + reps');

    // ...and a nested block keeps its own, which is how a buy-in around an
    // AMRAP is scored by rounds inside and by total time overall.
    const nested = parse('for time:\n  - 800m Run\n  AMRAP 20min:\n    - 30 Air Squats\n  - 800m Run\nscore: time\n');
    eq(nested.errors, []);
    eq(nested.workout.score?.primary, 'time');
    const inner = (nested.workout.body[0] as any).children.find((c: any) => c.node === 'block');
    eq(inner.score.primary, 'rounds + reps');
  });
});

describe('a qualifier with nothing to qualify', () => {
  it('reports `tiebreak:` with no score rather than making it a movement', () => {
    // It used to fall through to the step grammar and become a movement called
    // `tiebreak: time + rounds` — which parsed, validated, and turned up in the
    // cue list as something to do.
    const { workout, errors } = parse('For time:\n  - 10 Burpees\ntiebreak: time + rounds\n');
    eq(workout.body.filter((n) => n.node === 'step').length, 0, 'not a step');
    eq(errors.length, 1);
    ok(errors[0].message.includes('no `score:` above it'), errors[0].message);
  });

  it('does the same for `on cap:`', () => {
    ok(parse('For time:\n  - 10 Burpees\non cap: reps\n').errors[0].message.includes('on cap'));
  });

  it('accepts either once there is a score to qualify', () => {
    const r = parse('For time:\n  - 10 Burpees\nscore: time\ntiebreak: rounds\n');
    eq(r.errors, []);
    eq(r.workout.score?.tiebreak, 'rounds');
  });
});
