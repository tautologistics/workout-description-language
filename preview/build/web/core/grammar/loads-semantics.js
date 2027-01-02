/**
 * What a `loads:` line *means*: each implement it names, and its weight or height.
 *
 * Which steps take one is not here. That is a question about several lines
 * (`../loads.ts`), and this is a grammar over one.
 *
 * Every action spells out one parameter per child, ignored ones included: Ohm's
 * arity check reads `fn.length` and a rest parameter reports zero.
 */

                                                                  
                                            
import { parseTarget } from '../units.js';
import { readRx } from './step-semantics.js';

                                                

/** `box 24` is no weight, and whether it is inches or centimetres it doesn't say. */
const isHeight = (name        ) => /\bbox(es)?\b/i.test(name);

export function installLoads(semantics           )       {
  semantics.addOperation       ('loadsSaid()', {
    loadsValue_rx(split) {
      const [, , a, , , , b] = split.children;
      return { rx: readRx(a.sourceString, b.sourceString), targets: [] };
    },
    loadsValue_sizes(first, _s1, _to, _s2, more) {
      return { targets: [first, ...more.children].map((n) => parseTarget(n.sourceString)) };
    },
  });

  const entry = (whole        , name         , value         )               => {
    const of = name.sourceString.trim();
    if (isHeight(of) && /^\d+(?:\.\d+)?$/.test(value.sourceString)) return [{ of, targets: [], unread: whole.trim() }];
    return [{ of, ...value.loadsSaid() }];
  };
  semantics.addOperation              ('sharedLoads()', {
    loadsLine(_word, _s, _colon, entries) { return entries.sharedLoads(); },
    loadsEntries(first, _commas, more) { return [first, ...more.children].flatMap((n) => n.sharedLoads()); },
    loadsEntry_valueFirst(_s1, value, _s2, name, _end) { return entry(this.sourceString, name, value); },
    loadsEntry_nameFirst(_s, name, _at, value, _end) { return entry(this.sourceString, name, value); },
    loadsEntry_unread(text) {
      const unread = text.sourceString.trim();
      return unread ? [{ of: '', targets: [], unread }] : [];
    },
  });
}
