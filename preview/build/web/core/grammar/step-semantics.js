/**
 * What the step-line grammar *means*.
 *
 * `spec/grammar.ohm` states the shape of a step line and carries no
 * semantic actions — that separation is the reason Ohm was chosen (see
 * docs/context/topics/settled-decisions.md). This file is the other half for the step
 * line: one action per production, mapping a parse into the `Step` in `../ast.ts`.
 *
 * The amounts, durations and thresholds a step is built out of are in
 * `lexical-semantics.ts`, because the block header is built out of the same ones;
 * `block-semantics.ts` is its counterpart for headers; `parser.ts` puts all three
 * on one semantics object and hands out the entry points.
 *
 * `parse.ts` runs this. `parseStep` matches the grammar's `step` rule and calls
 * `toStep` below; there is no other reading of a step line in the project.
 *
 * Where the meaning is already written down — thresholds, targets, durations —
 * this delegates to `../units.ts` rather than re-deriving it. Two derivations of
 * `95% of heavy-single` is exactly the duplication the grammar exists to end.
 */

                                                 
                                                        
import { parseTarget } from '../units.js';
import { readAlternatives, sayingAmount } from '../options.js';
import { blankRest } from './rest-semantics.js';
import { num, origin, distanceUnit,             } from './lexical-semantics.js';

/** `Back Squat 5x5`, split: the text before the amount, and the amount. */
                                                            

export const blankStep = (o        )       => ({
  node: 'step', movement: '', quantity: { kind: 'open' },
  targets: [], flags: [], notes: [], comments: o.comments, line: o.line,
});

/**
 * One side of `(women 105lb / men 145lb)`.
 *
 * The grammar has already proved the shape, so this reads the pieces back off
 * the matched text with the same expression `peelRx` uses — one derivation of
 * what a division load looks like, not two.
 */
function rxSide(text        )                                                 {
  const g = text.trim().match(/^(?:(women|men|w|m)\s+)?(\d+(?:\.\d+)?)\s*([a-z#]*)$/i) ;
  const who = g[1] ? (/^w/i.test(g[1]) ? 'women' : 'men') : undefined;
  const unit = g[3] ? (g[3] === '#' ? 'lb' : g[3].toLowerCase().replace(/s$/, '')) : undefined;
  return { who, value: Number(g[2]), unit };
}

/** Both sides of a split, on a step's line or a `loads:` line. */
export function readRx(a        , b        )                       {
  const left = rxSide(a), right = rxSide(b);
  // A unit on one side covers both: `(105/145lb)` is two weights in pounds.
  const unit = left.unit ?? right.unit;
  // Labels win. Unlabelled, the heavier is the men's, whichever side it is on.
  const [women, men] = left.who && right.who
    ? (left.who === 'women' ? [left, right] : [right, left])
    : (left.value <= right.value ? [left, right] : [right, left]);
  const load = (side             )       =>
    ({ kind: 'absolute', value: side.value, unit: (side.unit ?? unit)          });
  return { women: load(women), men: load(men) };
}

/** The run a step's count was written as, `8..1`, or undefined. */
const runOf = (s      )                     =>
  s.perRound?.to !== undefined && s.quantity.kind === 'reps'
    ? `${s.quantity.value}..${s.perRound.to}` : undefined;

/** A weight with no `@`: `225lb`, `225 pounds`, `75% 1RM`, or a bare `225`, which is pounds. */
const weightOf = (text        ) => parseTarget(text.trim()
  .replace(/^(\d+(?:\.\d+)?)-(?=[a-z#])/i, '$1').replace(/pounds?$/i, 'lb').replace(/kilo(?:gram)?s?$/i, 'kg'));

const holdAmount = (step      , text        ) => { (step.unknown ??= []).push(text.trim()); };

export function installStep(semantics           )       {
  // `addTo` mutates rather than returning, because a step line's parts are not
  // independent: `@ 20lb shared` puts a load in one place and a team mode in
  // another, and the order the parts arrive in is the order the old parser
  // applied them.
  semantics.addOperation      ('addTo(step)', {
    _nonterminal(...children) {
      // `stepPart` is a pass-through: an alternation with exactly one child and
      // no meaning of its own. Anything else reaching here is a missing action,
      // and saying so by name beats a silent no-op that drops a load.
      if (children.length === 1) { children[0].addTo(this.args.step); return; }
      throw new Error(`step-semantics: no addTo action for \`${this.ctorName}\``);
    },

    // --- the leading amount ---
    //
    // Sets and amount are independent facts, so each production below sets its own
    // field and none of them knows about the others: `3x30s Plank` is `sets: 3`
    // from one and a duration from the other, the tree `30s Plank x3` makes. A
    // trailing `x3` as well wins, because it is read later — the reading already
    // settled for every part of a step stated twice.
    leadQuantity_threshold(t) { this.args.step.quantity = t.unit(); },
    leadQuantity_byWeight(all, tail) { all.addTo(this.args.step); tail.addTo(this.args.step); },
    leadQuantity_sets(sets, amount, tail, weight) {
      for (const part of [sets, amount, tail, ...weight.children]) part.addTo(this.args.step);
    },
    leadQuantity_setsOnly(sets, tail) { sets.addTo(this.args.step); tail.addTo(this.args.step); },
    leadQuantity_xReps(reps, tail, weight) { for (const part of [reps, tail, ...weight.children]) part.addTo(this.args.step); },
    leadQuantity_amount(amount, tail, weight) { for (const part of [amount, tail, ...weight.children]) part.addTo(this.args.step); },

    // `5x5x225lb`: sets, reps and weight. What an `@` would say, so it is read as one.
    setsByWeight(sets, count, _gap, _reps, _s1, _x, _s2, weight) { for (const part of [sets, count, weight]) part.addTo(this.args.step); },
    setCount_range(a, _to, b) { this.args.step.quantity = { kind: 'range', min: num(a), max: num(b) }; },
    setCount_floor(n, _plus) { this.args.step.quantity = { kind: 'floor', value: num(n) }; },
    setCount_max(_max) { this.args.step.quantity = { kind: 'max' }; },
    setCount_reps(n) { this.args.step.quantity = { kind: 'reps', value: num(n) }; },
    byWeight(_w) { this.args.step.targets.push(weightOf(this.sourceString)); },
    weightFirst(_two, _s1, _x, _s2, _weight, _end, _s) { this.args.step.targets.push(weightOf(this.sourceString)); },
    weightAlone(weight, _end, _s) { weight.addTo(this.args.step); },
    weightSaid(_n, _gap, _unit) { this.args.step.targets.push(weightOf(this.sourceString)); },

    setsLead_times(n, _s1, _x, _s2) { this.args.step.sets = num(n); },
    setsLead_word(n, _gap, _word, _s1, _join, _s2) { this.args.step.sets = num(n); },
    setsOnly(n, _gap, _word) { this.args.step.sets = num(n); },
    /**
     * `10x Curl` — a bare leading `Nx` says exactly what the plain `10` says and
     * carries no `sets`. An amount after the `x` is matched ahead of this
     * (`setsLead`). Chris, 2026-09-03.
     */
    xReps_tight(n, _x) { this.args.step.quantity = { kind: 'reps', value: num(n) }; },
    xReps_spaced(n, _s, _x) { this.args.step.quantity = { kind: 'reps', value: num(n) }; },

    amountTail(side, _of, _space, _s) { if (side.numChildren) side.child(0).addTo(this.args.step); },
    amountSide_slash(_slash, limb) {
      const step = this.args.step;
      step.laterality = 'per-side';
      step.limb = limb.sourceString.toLowerCase();
    },
    amountSide_paren(_s, laterality) { laterality.addTo(this.args.step); },
    amountSide_limb(_s1, _each, _s2, limb) {
      const step = this.args.step;
      step.laterality = 'per-side';
      step.limb = limb.sourceString.toLowerCase();
    },

    statedAmount(_q) { this.args.step.quantity = this.unit(); },
    bareCount(_n, _end) { this.args.step.quantity = this.unit(); },
    quantityBody(_q) { this.args.step.quantity = this.unit(); },
    // `2min max Push-Up` — the clock ends the step, the reps are what it
    // measures. Completion and measurement are different facts (spec §4, N6).
    // `1min max cal Row` says which measurement, so `maxOf` runs after the default.
    timedMax(d, _s, max) {
      const step = this.args.step;
      step.measures = 'reps';
      max.addTo(step);
      step.quantity = d.unit();
      step.flags.push('max');
    },
    maxAmount(_max, _gap, of) {
      this.args.step.quantity = { kind: 'max' };
      if (of.numChildren) of.child(0).addTo(this.args.step);
    },
    // Reps are what a bare `max` already counts, so naming them adds nothing.
    maxOf_reps(_w) {},
    maxOf_effort(_w) {},
    maxOf_cal(_w) { this.args.step.measures = 'calories'; },
    maxOf_distance(_w) { this.args.step.measures = 'distance'; },

    // `100-150ft` — a range wearing a unit the language does not read (spec §3
    // gives a range to reps and nothing else). Held the way an unrecognized
    // comma modifier is: quantity stays `open` rather than a guess, the raw
    // text goes in `unknown` so `validate.ts`'s existing `unread()` reports it,
    // and the movement name is left correctly *without* the digits, so the step
    // still resolves against the registry. See `unreadableRange` in the grammar.
    unreadableRange(_a, _to, _b, _unit) {
      const step = this.args.step;
      step.quantity = { kind: 'open' };
      (step.unknown ??= []).push(this.sourceString.trim());
    },
    // `- 8..1 Jump Squats` is `8 Jump Squat, -1 each round` that also says where
    // it stops. `5..5` goes nowhere, so there is no change to read; and after an
    // explicit `±N each round` it is a second answer to the same question.
    repRun(from, _s1, _to, _s2, to, _gap, _reps, _end) {
      const step = this.args.step;
      const a = num(from), b = num(to);
      if (a === b || step.perRound) { holdAmount(step, `${a}..${b}`); return; }
      step.quantity = { kind: 'reps', value: a };
      step.perRound = { delta: Math.sign(b - a), unit: 'reps', to: b };
    },
    // `- 21-15-9 Thruster`: a block's rep scheme on a step, held the same way.
    // See `heldScheme` in the grammar.
    heldScheme(_scheme) {
      const step = this.args.step;
      step.quantity = { kind: 'open' };
      (step.unknown ??= []).push(this.sourceString.trim());
    },

    // --- what may trail a movement ---
    targetGroup_flag(_at, name) { this.args.step.flags.push(name.sourceString); },
    targetGroup_target(_at, _s, text) { text.addTo(this.args.step); },

    targetText(atom, tails) {
      const step = this.args.step;
      step.targets.push(parseTarget(atom.sourceString));
      // `9kg to 10ft` is a load plus a target height.
      for (const tail of tails.children) step.targets.push(parseTarget(tail.child(3).sourceString));
    },

    laterality_word(_open, word, _close) {
      const m = word.sourceString.toLowerCase();
      this.args.step.laterality = (m === 'total' ? 'split' : m)              ;
    },
    // `(each arm)` — the parenthesised spelling of the bare `each arm` below, and
    // the canonical one (queue item 13b). Same two fields it sets: `per-side`
    // plus the axis the count is performed across (`arm` | `leg` | `side` |
    // `hand` | `direction`).
    laterality_perSide(_open, _each, _s, limb, _close) {
      const step = this.args.step;
      step.laterality = 'per-side';
      step.limb = limb.sourceString.toLowerCase();
    },

    rxSplit(_o, _s1, a, _s2, _slash, _s3, b, _s4, _c) {
      this.args.step.rx = readRx(a.sourceString, b.sourceString);
    },

    thresholdPart(t) { this.args.step.quantity = t.unit(); },

    // `(Clean Grip)`, `(wibble)` — a parenthetical the language has no reading
    // for. `laterality` and `rxSplit` are tried first, so `(split)`, `(each arm)`
    // and `(105/145)` still win; this is strictly the fallback. Held exactly the way
    // an unrecognized comma modifier is: the whole parenthetical, parens
    // included, goes verbatim into `unknown` so `validate.ts`'s `unread()`
    // reports it as a `note`, and the movement name is left clean so the step
    // still resolves against the registry. `format` writes it back after the
    // modifiers it did read, so `pluralize` never sees it. See `unreadableParen`
    // in the grammar for why the match stops at the first `)`.
    unreadableParen(_open, _inner, _close) {
      const step = this.args.step;
      (step.unknown ??= []).push(this.sourceString.trim());
    },

    // An amount after the name fills whatever is still empty, so `3 sets Plank 30s`
    // is three sets of thirty seconds. Where the front of the line already said how
    // much, this is a second answer to the same question: held and reported, never
    // allowed to replace the first (`20 Walking Lunge 50ft`).
    setsAfter_byWeight(all, side) {
      const step = this.args.step;
      if (step.quantity.kind !== 'open' || step.sets) { holdAmount(step, this.sourceString); return; }
      sayingAmount(step, () => { all.addTo(step); if (side.numChildren) side.child(0).addTo(step); });
    },
    setsAfter_plain(sets, amount, side) {
      const step = this.args.step;
      if (step.quantity.kind !== 'open' || step.sets) { holdAmount(step, this.sourceString); return; }
      sayingAmount(step, () => {
        sets.addTo(step); amount.addTo(step);
        if (side.numChildren) side.child(0).addTo(step);
      });
    },
    oneAfter_perSide(amount, side) {
      const step = this.args.step;
      if (step.quantity.kind !== 'open') { holdAmount(step, this.sourceString); return; }
      sayingAmount(step, () => { amount.addTo(step); side.addTo(step); });
    },
    oneAfter_stated(_join, amount, side) {
      const step = this.args.step;
      if (step.quantity.kind !== 'open') { holdAmount(step, this.sourceString); return; }
      sayingAmount(step, () => {
        amount.addTo(step);
        if (side.numChildren) side.child(0).addTo(step);
      });
    },
    modifier_amount(a) { a.addTo(this.args.step); },

    trailingQualifier_limb(_each, _s, limb) {
      const step = this.args.step;
      step.laterality = 'per-side';
      step.limb = limb.sourceString.toLowerCase();
    },
    trailingQualifier_side(side, _s, limb) {
      const step = this.args.step;
      step.side = side.sourceString.toLowerCase()         ;
      step.limb = limb.sourceString.toLowerCase();
    },
    trailingQualifier_team(word) { this.args.step.team = word.sourceString.toLowerCase()         ; },
    trailingQualifier_alternating(_word) {
      // A counting mode, not part of the name (registry §6): it maps to `split`
      // and survives as a note.
      const step = this.args.step;
      step.laterality = 'split';
      step.notes.push('alternating');
    },
    trailingQualifier_flag(word) { this.args.step.flags.push(word.sourceString.toLowerCase()); },
    trailingSets_times(_x, _s, n, _gap, _word) { this.args.step.sets = num(n); },
    trailingSets_word(_for, _s, n, _gap, _word) { this.args.step.sets = num(n); },

    // --- comma-separated modifiers ---
    modifier_tempo(_t, _s, word) { this.args.step.tempo = word.sourceString; },
    modifier_count(_c, _s, word) {
      const w = word.sourceString.toLowerCase();
      this.args.step.measures = (w.startsWith('cal') ? 'calories' : w)         ;
    },
    // `+N` climbs and `-N` descends; the sign is the only difference (§8.1).
    // A run in front has already said how the step changes, so beside one it is
    // held: overwriting it would leave a different workout and say nothing.
    modifier_perRound(sign, n, _s1, _each, _s2, _round) {
      const delta = num(n) * (sign.sourceString === '-' ? -1 : 1);
      if (runOf(this.args.step)) { holdAmount(this.args.step, this.sourceString); return; }
      this.args.step.perRound = { delta, unit: 'reps' };
    },
    // `+10lb` / `+100m` / `+10s each round`: the unit says which field moves
    // (spec §8.1, DEC-037). Stored in the unit as written, so `fmt` writes back
    // what was typed; only the spelling is normalised (`lbs`/`#` -> `lb`,
    // `meters` -> `m`, `sec`/`seconds` -> `s`, `minutes` -> `min`, `hour` -> `h`).
    modifier_perRoundUnit(sign, n, unit, _s1, _each, _s2, _round) {
      const delta = num(n) * (sign.sourceString === '-' ? -1 : 1);
      const w = unit.sourceString.trim().toLowerCase();
      const u = /^(lbs?|#)$/.test(w) ? 'lb'
        : /^kgs?$/.test(w) ? 'kg'
          : /^h/.test(w) ? 'h'
            : /^min/.test(w) ? 'min'
              : /^s/.test(w) ? 's'
                : distanceUnit(w);
      if (runOf(this.args.step)) { holdAmount(this.args.step, this.sourceString); return; }
      this.args.step.perRound = { delta, unit: u };
    },
    modifier_qualifier(q) { q.addTo(this.args.step); },
    modifier_note(_note, _s, body) { this.args.step.notes.push(body.noteText()); },
    modifier_flag(word) { this.args.step.flags.push(word.sourceString.toLowerCase()); },
    modifier_prose(_word, _rest) { this.args.step.notes.push(this.sourceString.trim()); },
    modifier_rest(r) { r.addTo(this.args.step); },
    stepRest_first(_rest, _s, spec, _between, afterLast) {
      const rest = blankRest({ line: this.args.step.line, comments: [] });
      if (spec.numChildren) spec.child(0).addToRest(rest);
      rest.afterLast = afterLast.numChildren > 0;
      this.args.step.rest = rest;
    },
    stepRest_last(d, _s, _rest, _between) {
      const rest = blankRest({ line: this.args.step.line, comments: [] });
      d.addToRest(rest);
      this.args.step.rest = rest;
    },
    modifier_target(g) { g.addTo(this.args.step); },
    // Unrecognized input, held verbatim in a field of its own — a production,
    // not a failure and not a guess. It used to land in `notes`, the same array
    // as an authored `note: "…"`, which meant an unknown token silently acquired
    // the meaning "the author wrote a note" and was rendered as one. `unknown`
    // is carried by nothing downstream: closed 2026-08-15 by queue item 0d.
    modifier_unknown(_rest) {
      const step = this.args.step;
      (step.unknown ??= []).push(this.sourceString.trim());
    },
  });

  // The two halves of a line written name first, each as the author wrote it.
  semantics.addOperation            ('amountLast()', {
    amountLast(name, _s, amount, _end) {
      return { name: name.sourceString.trim(), amount: amount.child(1).sourceString };
    },
  });

  semantics.addOperation      ('toStep(origin)', {
    step(one, tails) {
      // `A or B or C` — one step, several ways to do it. The first is the
      // prescription and stays in `movement`/`quantity`, so every consumer that
      // does not care about the choice is untouched. Which alternative each part
      // of the line belongs to is `readAlternatives`'s question.
      const parsed = [one, ...tails.children.map((t) => t.child(3))]
        .map((s) => s.toStep(this.args.origin)        );
      return readAlternatives(parsed, true);
    },

    oneStep(lead, alt, movement, parts, mods) {
      const step = blankStep(origin(this.args.origin));
      sayingAmount(step, () => {
        if (lead.numChildren) lead.child(0).addTo(step);
        if (alt.numChildren) {
          // `10 alternating DB Snatch` — the word sits before the movement name,
          // which is how it is written on a whiteboard.
          step.laterality = 'split';
          step.notes.push('alternating');
        }
      });
      step.movement = movement.sourceString.trim();
      for (const p of parts.children) p.child(1).addTo(step);
      // A comma with nothing after it contributes nothing — the modifier is
      // optional in the grammar, so this is an iteration of nought or one.
      for (const m of mods.children) {
        const mod = m.child(3);
        if (mod.numChildren) mod.child(0).addTo(step);
      }
      return step;
    },
  });
}
