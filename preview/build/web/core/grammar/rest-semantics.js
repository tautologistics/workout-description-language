/**
 * What the rest line *means*.
 *
 * Small, because a rest is a small idea: one bound, plus whether it applies after
 * the last round. What makes it worth its own file is that the bound is *five*
 * different kinds of thing — a clock, the athlete's discretion, the preceding
 * work, a sensor reading, or work of its own — and the AST keeps them apart
 * (`duration`, `dynamic`, `active`) because a timeline compiles each differently.
 *
 * Every action spells out one parameter per child, ignored ones included: Ohm's
 * arity check reads `fn.length` and a rest parameter reports zero.
 */

                                                                  
                                      
import { origin,             } from './lexical-semantics.js';
import { parseDuration } from '../units.js';

export const blankRest = (o        )       => ({
  node: 'rest', afterLast: false, comments: o.comments, line: o.line,
});

/** Both ends of `2-3min`, `60 to 90 sec` or `1:30-2:00`, in seconds and the shorter first. */
function rangeIn(text        )                   {
  const [a, b] = text.split(/\s*[-–]\s*(?=\d)|\s+to\s+/i).map((t) => t.trim());
  const unit = /^[\d.]+[-\s]*([a-z]+)/i.exec(b)?.[1] ?? 'min';
  const seconds = (t        ) => (parseDuration(/^[\d.]+$/.test(t) ? `${t}${unit}` : t, true)                       ).seconds;
  return [seconds(a), seconds(b)].sort((x, y) => x - y)                    ;
}

/** A rest with the one bound it was given, or with none. */
function bounded(o        , [bound]           )       {
  const rest = blankRest(origin(o));
  bound?.addToRest(rest);
  return rest;
}

export function installRest(semantics           )       {
  semantics.addOperation      ('addToRest(rest)', {
    _nonterminal(...children) {
      if (children.length === 1) { children[0].addToRest(this.args.rest); return; }
      throw new Error(`rest-semantics: no addToRest action for \`${this.ctorName}\``);
    },

    // A threshold is filed as the rest's `duration` rather than a kind of its
    // own: what ends the interval is one fact, and a sensor reading is one of the
    // things that can end it (spec §4).
    restSpec_threshold(t) { this.args.rest.duration = t.unit(); },
    restSpec_asNeeded(_a) { this.args.rest.dynamic = 'as-needed'; },
    restSpec_equalToWork(_e) { this.args.rest.dynamic = 'equal-to-work'; },
    restSpec_duration(d) { this.args.rest.duration = d.unit(); },
    headerDuration(_d) { this.args.rest.duration = this.unit(); },
    durationQty(_d) { this.args.rest.duration = this.unit(); },
    // `2-3min`: the clock runs to the longer, and the shorter is from when it may end.
    restRange(_r) {
      const [from, to] = rangeIn(this.sourceString);
      this.args.rest.duration = { kind: 'duration', seconds: to };
      if (from < to) this.args.rest.atLeast = from;
    },

    stepRestSpec_threshold(t) { this.args.rest.duration = t.unit(); },
    stepRestSpec_asNeeded(_a) { this.args.rest.dynamic = 'as-needed'; },
    stepRestSpec_equalToWork(_e) { this.args.rest.dynamic = 'equal-to-work'; },
    stepRestSpec_duration(d) { this.args.rest.duration = d.unit(); },
    stepRestSpec_active(quantity, _s, movement) {
      this.args.rest.active = { quantity: quantity.unit(), movement: movement.sourceString.trim() };
    },

    restsSpec(_s, spec) { spec.addToRest(this.args.rest); },

    activeRecovery(quantity, _s, movement) {
      this.args.rest.active = {
        quantity: quantity.unit(),
        movement: movement.sourceString.trim(),
      };
    },
  });

  semantics.addOperation      ('toRest(origin)', {
    restsLine_word(_word, _s, _colon, spec) { return bounded(this.args.origin, spec.children); },
    restsLine_last(_word, _between, _s, _colon, spec) { return bounded(this.args.origin, spec.children); },
    restsLine_first(_word, spec, _between, _s, _colon) { return bounded(this.args.origin, [spec]); },
    restsLine_trailing(spec, _s, _word, _between) { return bounded(this.args.origin, [spec]); },
    restLine_timeFirst(time, _s, _word, afterLast) {
      const rest = blankRest(origin(this.args.origin));
      time.addToRest(rest);
      rest.afterLast = afterLast.numChildren > 0;
      return rest;
    },
    restLine_restFirst(_word, body, _between, afterLast) {
      const rest = blankRest(origin(this.args.origin));
      if (body.numChildren) body.child(0).child(1).addToRest(rest);
      rest.afterLast = afterLast.numChildren > 0;
      return rest;
    },
  });
}
