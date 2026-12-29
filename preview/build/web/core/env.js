/**
 * The data the core needs, and the one place it comes from.
 *
 * Nothing under `src/` reads a file, knows a path, or imports a `node:` module.
 * The parser, the timeline compiler, the validator, the goal checker and the
 * generator all run unchanged in a browser, on a watch, or anywhere else,
 * because the corpora they consult are handed to them rather than fetched.
 *
 * A host provides them once at startup: `packages/core/node.ts` reads them off
 * disk, a web app fetches them. Providers are thunks, so nothing is read until
 * something actually asks — a `wdl fmt` never touches the three-thousand-record
 * canonical corpus.
 *
 * Asking for data nobody provided throws, naming what is missing. The quiet
 * alternative is worse than a crash: an empty movement registry makes every
 * movement unregistered, and half of `validate` silently stops having an
 * opinion.
 */

                                               

                                  
                       
                                                                    
 

                               
             
               
                                     
 

/** Everything the core can be given. Each is optional; each throws where used if absent. */
                           
     
                                                                                
                                                                              
                                                                                 
                                                                             
                                                              
                                            
     
                  
                                                          
                             
                                                                                       
                                      
                                      
                          
                                                             
                                   
 

                                                               

const providers            = {};
const cache = new Map                         ();

const WHERE                                 = {
  grammar: 'spec/grammar-0.1.ohm',
  movements: 'registry/movements.json',
  canonicalMovements: 'registry/movements.canonical.json',
  muscles: 'registry/muscles.json',
  garminExercises: 'registry/garmin-exercises.json',
};

/**
 * Hand the core its data. Call more than once to replace what was given — a
 * test that swaps in a three-movement registry, an app that loads the canonical
 * corpus only once the user asks for analysis.
 */
export function provide(next           )       {
  for (const [key, fn] of Object.entries(next)                                     ) {
    if (fn === undefined) continue;
    providers[key] = fn         ;
    cache.delete(key);   // a replaced provider must not serve the old value
  }
}

/** True when this data has been provided, so a caller can offer or withhold a feature. */
export function has(key                )          {
  return providers[key] !== undefined;
}

/** The data, read on first use and kept. Throws, by name, if nobody provided it. */
export function required                          (key   )              {
  if (!cache.has(key)) {
    const fn = providers[key];
    if (!fn) {
      throw new Error(
        `@wdl/core needs \`${key}\` and nobody provided it. On Node, import "@wdl/core/node" `
        + `instead of "@wdl/core/src/index.ts"; in a browser, call provide({ ${key}: () => data }) `
        + `with the contents of ${WHERE[key]} before parsing.`,
      );
    }
    cache.set(key, fn());
  }
  return cache.get(key)               ;
}

/**
 * Forget a provider and anything read through it — or all of them, given no
 * argument. For tests, and for a host that wants to hand over different data.
 */
export function reset(key                 )       {
  if (key) { delete providers[key]; cache.delete(key); return; }
  for (const k of Object.keys(providers)                      ) delete providers[k];
  cache.clear();
}
