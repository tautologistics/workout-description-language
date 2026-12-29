/**
 * The builder's "what can this block header take next" affordance is derived
 * from `spec/grammar-0.1.ohm`, and this file is what keeps the derivation
 * honest: the moment the grammar grows a `blockModifier_*` case with no
 * annotation, or an annotation names a rule the grammar dropped, or an
 * annotation's "already present" probe uses a word the rule cannot match, one
 * of these fails. That is the difference between this and the hand-maintained
 * modifier table `docs/context/topics/deliberately-not-done.md` rejects.
 */
import { describe, it, eq, ok } from './lib.ts';
import { wdl } from '../src/grammar/parser.ts';
import {
  blockModifierOptions, blockKindCompletions, blockTypes, retyped, affordanceCoverage,
} from '../src/block-affordances.ts';

const g = wdl().grammar;

describe('block affordances — grammar coverage', () => {
  it('every blockModifier_* case is annotated, and no annotation is stale', () => {
    const { unannotatedModifiers, staleKeys } = affordanceCoverage(g);
    eq(unannotatedModifiers, [], 'grammar has blockModifier cases with no entry in block-affordances.ts');
    eq(staleKeys, [], 'block-affordances.ts names rules the grammar no longer has');
  });

  it('every blockKind_* case is offered as a type, or left out on purpose', () => {
    eq(affordanceCoverage(g).unannotatedKinds, [], 'grammar has kinds with no entry in TYPE_NOTES');
  });

  it('every "already present" probe uses words its grammar rule actually matches', () => {
    eq(affordanceCoverage(g).badProbes, []);
  });

  it('every kind completion offers the quantity its grammar rule requires', () => {
    eq(affordanceCoverage(g).kindsWithoutDuration, []);
  });

  it('the modifier set matches the grammar, case for case', () => {
    const fromGrammar = Object.keys(g.rules)
      .filter((r) => /^blockModifier_[a-z]/i.test(r))
      .filter((r) => !['blockModifier_kind', 'blockModifier_unknown'].includes(r))
      .sort();
    const offered = blockModifierOptions(g).map((o) => o.rule).sort();
    eq(offered, fromGrammar);
  });
});

describe('block affordances — modifier options', () => {
  const byRule = Object.fromEntries(blockModifierOptions(g).map((o) => [o.rule, o]));

  it('each default is a grammatically valid comma modifier on its own', () => {
    for (const o of blockModifierOptions(g)) {
      const m = g.match(`AMRAP 12min, ${o.insert}`, 'blockHeader');
      ok(m.succeeded(), `"AMRAP 12min, ${o.insert}" should parse — ${o.rule}`);
    }
  });

  it('cap / for time / label / wearing / overrun are recognised as already present', () => {
    ok(byRule.blockModifier_cap.present!('for time, cap 12min'));
    ok(!byRule.blockModifier_cap.present!('AMRAP 12min'));
    ok(byRule.blockModifier_forTime.present!('5 rounds for time'));
    ok(byRule.blockModifier_label.present!('3 rounds, as the-ladder'));
    ok(byRule.blockModifier_wearing.present!('for time, wearing a vest'));
    ok(byRule.blockModifier_overrun.present!('AMRAP 12min, cut on overrun'));
  });

  it('the flag option lists the grammar’s block flags', () => {
    const flag = byRule.blockModifier_flag;
    for (const word of ['building', 'unbroken', 'synchronized', 'shared']) {
      ok(flag.label.includes(word), `flag label should mention ${word}`);
    }
  });
});

describe('block affordances — kind completions', () => {
  const byRule = Object.fromEntries(blockKindCompletions(g).map((c) => [c.rule, c]));

  it('AMRAP, EMOM, every and work name themselves and nothing else', () => {
    ok(byRule.blockKind_amrap.head.test('AMRAP'));
    ok(byRule.blockKind_emom.head.test('EMOM'));
    ok(byRule.blockKind_emom.head.test('E2MOM'));
    ok(byRule.blockKind_every.head.test('every'));
    ok(byRule.blockKind_work.head.test('work'));
    ok(!byRule.blockKind_amrap.head.test('amraps'), 'anchored, not a prefix match');
    ok(!byRule.blockKind_emom.head.test('every'), 'EMOM matcher must not catch every');
  });

  it('splicing a completion’s default after the kind word yields a header the grammar reads', () => {
    for (const [head, rule] of [['AMRAP', 'blockKind_amrap'], ['EMOM', 'blockKind_emom'],
      ['every', 'blockKind_every'], ['work', 'blockKind_work']] as const) {
      const c = byRule[rule];
      const m = g.match(`${head} ${c.insert}`, 'blockHeader');
      ok(m.succeeded(), `"${head} ${c.insert}" should parse — ${rule}`);
    }
  });
});

describe('block affordances — what a block is', () => {
  const types = blockTypes(wdl());
  const read = (header: string) => {
    const r = wdl().tryHeader(header);
    if (!r.ok) throw new Error(`doesn’t read: ${header}`);
    return r.value;
  };
  const is = (header: string) => types.filter((t) => t.is(read(header))).map((t) => t.label);
  const to = (header: string, label: string) => retyped(read(header), types.find((t) => t.label === label)!, wdl());

  it('knows each type’s own line as that type, and as no other', () => {
    for (const t of types) eq(is(t.header), [t.label], t.header);
  });

  it('knows the other ways to say one, and leaves alone what it doesn’t offer', () => {
    eq(is('5 sets, unbroken'), ['Rounds']);
    eq(is('3 RFT'), ['Rounds']);
    eq(is('every 90s x 6'), ['EMOM']);
    eq(is('for time, cap 20min'), ['For time']);
    eq(is('1..10'), ['Ladder']);
    eq(is('cooldown'), ['Section']);
    for (const h of ['sequence', 'team of 2', 'build to a heavy single in 12min', '3 rounds of madness']) eq(is(h), [], h);
  });

  it('keeps the count or the time where the new type has one', () => {
    eq(to('AMRAP 12', 'EMOM'), 'EMOM 12min');
    eq(to('EMOM 20min', 'AMRAP'), 'AMRAP 20min');
    eq(to('5 attempts', 'Rounds'), '5 rounds');
    eq(to('every 90s x 6', 'Rounds'), '3 rounds', 'six clocks are not six rounds');
    eq(to('21-15-9', 'Rounds'), '3 rounds');
  });

  it('turns a cap into the time and drops the clock’s score where the block has a set time', () => {
    eq(to('5 rounds for time, cap 20min', 'AMRAP'), 'AMRAP 20min');
    eq(to('for time', 'AMRAP'), 'AMRAP 12min');
    eq(to('AMRAP 12min', 'For time'), 'for time');
    eq(to('5 rounds for time, cap 20min', 'Ladder'), '21-15-9 for time, cap 20min');
    eq(to('for time', 'Rounds'), '3 rounds for time');
    eq(to('for time', 'Section'), 'warmup');
  });

  it('keeps everything else the line says', () => {
    eq(to('5 rounds for time @ 95lb, wearing a vest, unbroken, as part-one', 'AMRAP'), 'AMRAP 12min @ 95lb, wearing a vest, unbroken, as part-one');
    eq(to('5 rounds, with a partner', 'EMOM'), 'EMOM 10min, with a partner');
  });

  it('writes a line that reads back as the type it was asked for, from every kind of block', () => {
    const from = ['5 rounds for time, cap 20min', '3 sets @ 95lb', 'AMRAP 12min, carry on overrun', 'E2MOM 20min, fail on overrun', 'every 1min until failure',
      '1..10 for time', 'team of 2', 'any order', 'build to a heavy single in 12min as heavy-single', 'conditioning', 'for 12min', 'work 30s', '3 rounds of madness', 'complex, unbroken'];
    for (const h of from) for (const t of types) {
      const line = to(h, t.label);
      const back = read(line);
      eq([t.is(back), back.unknown ?? []], [true, []], `${h} → ${t.label}: ${line}`);
    }
  });
});
