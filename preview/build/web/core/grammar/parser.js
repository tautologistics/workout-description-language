/**
 * The grammar, compiled, with every area's semantics on it.
 *
 * `spec/grammar.ohm` is one grammar with several start rules, and this is the
 * one place that compiles it and attaches meaning: the shared lexical layer from
 * `lexical-semantics.ts`, the step line from `step-semantics.ts`, the block header
 * from `block-semantics.ts`. They are separate files and a single semantics object
 * on purpose — Ohm scopes an operation to a semantics, so an operation two areas
 * both need (`unit()`) has to live on one object rather than be copied onto two.
 *
 * The grammar source is **handed in** rather than read, for the same reason the
 * movement registry is (see `../env.ts`): nothing under `src/` opens a file or
 * knows a path. A Node host reads `spec/grammar.ohm`; a browser fetches it.
 *
 * `makeParser` takes the text; `wdl()` below is the one `parse.ts` uses, which
 * asks `env.ts` for it and keeps the compiled result.
 */

// Vendored, and imported by relative path on purpose: nothing under `src/`
// resolves a bare specifier, because the browser emit has no resolver to do it
// with. See `vendor/README.md`.
import * as ohm from './vendor/ohm.js';
import { required } from '../env.js';
                                                                                  
import { installLexical, origin,             } from './lexical-semantics.js';
import { installStep } from './step-semantics.js';
import { installBlock } from './block-semantics.js';
import { installRest } from './rest-semantics.js';
import { installScore,                     } from './score-semantics.js';
import { installLoads } from './loads-semantics.js';
import {
  installPreamble,                                                 
} from './preamble-semantics.js';

                       

/** A match, reported rather than thrown. */
                                                                                 

                            
     
                                                                          
                                                                           
                                                                         
                                                                           
                                                                             
                         
     
                                                                                 
                                                                                   
                                            
                                                                                      
                                               
                                             
                                            
                                               
                                              
                                                                                       
                                                           
                                         
                                                      
                            
                                               
                                                                                    
                                                  
                                                        
                                                     
                                                           
                                                   
                                                      
                                                   
                                                     
                                                                  
                                                                               
                                                
                                                                        
                                                    
                                                             
                                                      
                                                         
                                                            
                                                                                          
                                                   
     
                                                                                   
                                                                                    
                                                           
     
                                                          
                                                                                                                     
                                                                                          
                                                                                      
                                                    
 

/**
 * Whether the pair after a Tabata's movement is what it weighs: `Wall Ball (20/14)`, and
 * not `Burpee (40/20)`. With a unit, a colon or an `on` it is times. A bare pair is a
 * weight where the times were said before it (`Tabata 20/10 KB Swing (24/12)`). Alone it
 * is a weight for men and for women when the second is over half of the first or over 60,
 * as the rest of an interval seldom is, unless it is as long as the work (`30/30`).
 */
const isWeight = (text        , { work, rest }            , before            )          =>
  /(?<![:\d])\d+\s*\/\s*\d+(?!\s*(?:\d|s|m|h|off|rest))/i.test(text)
  && (before.work !== undefined || (work !== rest && (rest  * 2 > work  || rest  > 60)));

export function makeParser(grammarSource        )            {
  const grammar = ohm.grammar(grammarSource);
  const semantics = grammar.createSemantics();
  installLexical(semantics);
  installStep(semantics);
  installBlock(semantics);
  installRest(semantics);
  installScore(semantics);
  installLoads(semantics);
  installPreamble(semantics);

  /**
   * One shape for every start rule: match, then walk.
   *
   * `startRule` is Ohm's own mechanism for "parse this as a header, not as a
   * step" — which is how the grammar gets away with never stating the `- ` or the
   * `:`. `21-15-9` is a ladder here and `8-12` is a rep range there, and no rule
   * has to tell them apart.
   */
  const at =    (startRule        , walk                               ) =>
    (text        , o         )             => {
      const m = grammar.match(text, startRule);
      if (m.failed()) return { ok: false, message: m.shortMessage ?? 'no match' };
      return { ok: true, value: walk(semantics(m)         , origin(o)) };
    };
  const orThrow =    (what        , attempt                                       ) =>
    (text        , o         )    => {
      const got = attempt(text, o);
      if (!got.ok) throw new Error(`grammar: ${what}: ${got.message}`);
      return got.value;
    };

  const tryStep = at      ('step', (n, o) => (n                               ).toStep(o));
  const tryHeader = at       ('blockHeader', (n, o) => (n                                 ).toBlock(o));
  const tryRest = at      ('restLine', (n, o) => (n                               ).toRest(o));
  // A score has no origin of its own: it is a field on a workout or a block, not
  // a node with a line of its own in the AST.
  const tryScore = at       ('scoreLine', (n) => (n                        ).toScore());
  const tryQualifier = at                ('scoreQualifierLine',
    (n) => (n                                   ).qualifier());
  const tryLoads = at              ('loadsLine', (n) => (n                                   ).sharedLoads());
  const tryRests = at      ('restsLine', (n, o) => (n                               ).toRest(o));
  const tryDirective = at           ('directiveLine',
    (n) => (n                              ).directive());
  const tryTitle = at        ('titleLine', (n) => (n                       ).title());
  const tryVariant = at         ('variantLine', (n) => (n                          ).variant());
  const tryField = at              ('fieldLine', (n) => (n                             ).field());
  const tryAmountLast = at            ('amountLast',
    (n) => (n                                ).amountLast());

  const saidOf = (n         ) => (n                                ).tabataSaid();
  const tryTabataLine = at('tabataLine', (n) => {
    const said = saidOf(n);
    const line = n                                                                                                   ;
    const step = line.tabataStepText();
    const after = line.tabataAfterStep();
    if (!after) return { said, step, after: '' };
    return isWeight(after.text, after.said, said) ? { said, step: step + after.text, after: '' } : { said: { ...said, ...after.said, name: said.name }, step, after: after.text };
  });
  const tryTabataFacts = at            ('tabataFacts', saidOf);

  const tryBareHeader = (text        , o         )                 => {
    const m = grammar.match(text, 'bareHeader');
    if (m.failed()) return { ok: false, message: m.shortMessage ?? 'no match' };
    const got = tryHeader(text, o);
    return got.ok && got.value.unknown?.length ? { ok: false, message: 'a modifier is not read' } : got;
  };

  return {
    grammar,
    tryBareHeader,
    tryTabataLine,
    tryTabataFacts,
    tryStep,
    tryHeader,
    tryRest,
    tryScore,
    tryQualifier,
    tryLoads,
    tryRests,
    tryDirective,
    tryTitle,
    tryVariant,
    tryField,
    tryAmountLast,
    parseStep: orThrow('step', tryStep),
    parseHeader: orThrow('block header', tryHeader),
    parseRest: orThrow('rest', tryRest),
    parseScore: orThrow('score', tryScore),
    parseQualifier: orThrow('score qualifier', tryQualifier),
    parseDirective: orThrow('directive', tryDirective),
    parseTitle: orThrow('title', tryTitle),
    parseVariant: orThrow('variant', tryVariant),
    parseField: orThrow('variant field', tryField),
  };
}

/**
 * The parser `parse.ts` runs, built from the grammar the host provided.
 *
 * Compiling a grammar is the expensive part — Ohm builds a matcher out of the
 * source text — and `parse` is called once per document, so the result is kept.
 * Keyed on the source itself rather than on "have I done this once", so a host
 * that hands over a different grammar (a test, an editor holding an unsaved
 * spec) gets a parser for the grammar it handed over and not the previous one.
 * `required('grammar')` returns the same string identity until a provider is
 * replaced, so the check below is a pointer comparison in the ordinary case.
 */
let compiled                                                   ;

export function wdl()            {
  const source = required('grammar');
  if (!compiled || compiled.source !== source) compiled = { source, parser: makeParser(source) };
  return compiled.parser;
}
