/**
 * What the grammar's shared lexical layer *means*: amounts, durations,
 * thresholds and note bodies.
 *
 * This is the half of phase 2 the step line and the block header have in common,
 * and it is a file of its own for the same reason the grammar states those
 * productions once. A duration appears in `12min Bike`, in `cap 12min`, in
 * `every 90s` and in `AMRAP 12min`; if `12min` were read by two operations they
 * could disagree, and one of them would be wrong somewhere nobody was looking.
 *
 * Operations installed here — `unit()` and `noteText()` — go on the one
 * semantics object `parser.ts` builds, alongside the step and block actions.
 * Ohm scopes an operation to a semantics rather than to a rule, so sharing means
 * sharing the object and not copying the actions into two of them.
 *
 * **Every action spells out one parameter per child, including the ones it
 * ignores.** Ohm's arity check reads `fn.length`, so a rest parameter reports
 * zero and is rejected — see lessons-learned.md.
 */

                                                 
                                      
import { parseDuration, parseThreshold } from '../units.js';

/** What a host supplies alongside a line: where it came from. */
                                                            

export const origin = (o         )         => o ?? { line: 0, comments: [] };

export const num = (n                          ) => Number(n.sourceString);

/**
 * `400 meters`, `400 m` and `400-metre` are the same distance, and `5k` is
 * `5km`. The grammar's `distWord` is the list; this only names the unit, and the
 * first letters are enough to tell them apart (`mi…` before the metres).
 */
export function distanceUnit(word        )                                  {
  const u = word.toLowerCase();
  if (u.startsWith('k')) return 'km';
  if (u.startsWith('mi')) return 'mi';
  if (u.startsWith('f')) return 'ft';
  if (u.startsWith('y')) return 'yd';
  return 'm';
}

export function installLexical(semantics           )       {
  // `unit()` answers "what amount is this?" and nothing else. Every duration
  // form routes through `parseDuration`, so `1min30s`, `1:30` and `90 seconds`
  // cannot drift apart from the way the rest of the core reads them.
  semantics.addOperation      ('unit()', {
    // No amount has a bare terminal for its meaning, and a default that
    // returned `open` would turn a missing action into a step with no
    // measure — the quietest wrong answer available.
    _terminal()       { throw new Error('grammar: asked a terminal for an amount'); },
    _nonterminal(...children) {
      // `quantityBody` and `headerDuration_exact` are pass-throughs: an
      // alternation with no meaning of its own. Anything else reaching here is a
      // missing action, and saying which one beats a plausible wrong amount.
      if (children.length === 1) return children[0].unit();
      throw new Error(`grammar: no unit action for \`${this.ctorName}\``);
    },

    anyQuantity(body, _end) { return body.unit(); },

    statedAmount_range(a, _to, b, _gap, _reps, _end) {
      return { kind: 'range', min: num(a), max: num(b) };
    },
    statedAmount_floor(i, _plus, _gap, _reps, _end) { return { kind: 'floor', value: num(i) }; },
    statedAmount_cal(n, _gap, _w, _end) { return { kind: 'calories', value: num(n) }; },
    statedAmount_reps(n, _gap, _w, _end) { return { kind: 'reps', value: num(n) }; },
    statedAmount_distance(n, _gap, w, _end) {
      return { kind: 'distance', value: num(n), unit: distanceUnit(w.sourceString) };
    },
    bareCount(i, _end) { return { kind: 'reps', value: num(i) }; },

    statedAmount_compound(d, _end) { return d.unit(); },
    statedAmount_duration(d, _end) { return d.unit(); },

    // Every duration spelling means the same thing to `parseDuration`, and the
    // grammar has already ruled out the spellings it must not accept here.
    durationQty(_d) { return parseDuration(this.sourceString, true) ; },
    compoundDuration(_d) { return parseDuration(this.sourceString, true) ; },

    // A bare number in a *header* duration position is minutes — `AMRAP 12`,
    // `every 5`. That is precisely what `parseDuration`'s second argument means,
    // so it is that call rather than a multiplication written out again here.
    headerDuration_minutes(_i) { return parseDuration(this.sourceString, true) ; },

    // `until HR < Z2` and `until power > 250W`. The grammar has proved the
    // shape; `parseThreshold` is where what it means already lives.
    threshold_zone(_u, _s1, _metric, _s2, _cmp, _s3, _zone) {
      return parseThreshold(this.sourceString) ;
    },
    threshold_value(_u, _s1, _metric, _s2, _cmp, _s3, _n, _s4, _rate) {
      return parseThreshold(this.sourceString) ;
    },
  });

  semantics.addOperation        ('noteText()', {
    quotedOrRest_quoted(_open, inner, _close) { return inner.sourceString; },
    quotedOrRest_bare(rest) { return rest.sourceString.trim(); },
  });
}
