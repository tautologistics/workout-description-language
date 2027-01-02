/**
 * What a list of workouts can be narrowed by: how a workout is done, and the
 * movements in it. The only place either is worked out, for the builder, the
 * loaders and a backfill alike. They can still name a movement differently, where
 * the database has one that the registry's files don't have yet.
 *
 * It says what the text says. A workout that states no clock and no score is
 * `untimed`, and nothing here guesses how long one takes.
 */
import { depluralize } from './fold.js';
import { parse } from './parse.js';
import { canonicalRegistry } from './registry.js';
import { compile,                                       } from './timeline.js';

/** Raise it when the same text would be described differently, so that stored facts are written again. */
export const FACTS_VERSION = 1;

                                                                                                  

                        
            
                        
     
                                                                                
                                                                               
                                                                                    
     
                    
 

export function describe(source        )        {
  const { workout } = parse(source);
  const t = compile(workout);
  return { v: FACTS_VERSION, format: formatOf(t.root, t.estimatedSeconds), moves: movesOf(t.root) };
}

const groupsIn = (g               )                  =>
  [g, ...g.items.flatMap((i) => (i.kind === 'group' ? groupsIn(i) : []))];

/** The parts of a workout: what is left once a block that only holds the rest is looked through. */
function parts(g               )                 {
  return g.items.flatMap((i) => (i.kind === 'group' && i.type === 'sequence' && i.score?.primary !== 'time' ? parts(i) : [i]));
}

const STRENGTH = new Set        (['attempts', 'build']);

/** The first of these that fits. An AMRAP beside other work is still what somebody looking for one wants. */
function formatOf(root               , seconds                    )                {
  const all = groupsIn(root);
  const has = (is                               ) => all.some(is);
  if (parts(root).some((i) => i.kind === 'group' && i.type === 'amrap')) return 'amrap';
  if (has((g) => g.score?.primary === 'time')) return 'for-time';
  if (has((g) => g.type === 'amrap')) return 'amrap';
  // Work on a clock all the way through is intervals, unless it is one piece: a 30 minute run has nothing between.
  if (has((g) => g.type === 'clock') || (seconds && count(root) > 1)) return 'intervals';
  if (has((g) => STRENGTH.has(g.type))) return 'strength';
  // A cap or a score of reps says something about the clock or the aim, and not which of these it is.
  return seconds || root.score || has((g) => g.cap !== undefined || g.score !== undefined) ? 'other' : 'untimed';
}

/** How many times work starts, up to two, which is all that is asked. */
function count(g               )         {
  let n = 0;
  for (const i of g.items) n += i.kind === 'step' ? 1 : i.kind === 'group' ? count(i) : 0;
  return Math.min(2, n * (g.rounds ?? 1));
}

function movesOf(root               )             {
  const found = new Map                  ();
  const walk = (items                ) => {
    for (const i of items) {
      if (i.kind === 'group') { walk(i.items); walk(i.interrupt?.items ?? []); continue; }
      const offered                          = i.kind === 'rest' ? activeIn(i.movement)
        : i.kind === 'step' && i.options?.length ? i.options : [i];
      // `? squat` is a hole in a template, not a movement.
      const names = [...new Set(offered.map((o) => o.movement).filter((m)              => !!m && !m.startsWith('?')).map(nameOf))];
      const line = [...names].sort().join('|');
      if (names.length && !found.has(line)) found.set(line, names);
    }
  };
  walk(root.items);
  return [...found.values()];
}

/**
 * An active rest, `rest 400m Run`, is running too. The text keeps all that follows the amount as it
 * is, which can also be `easy Row` or `between rounds`, so it counts from where the registry knows it.
 */
function activeIn(text = '')                         {
  const known = text.split(/\s+or\s+/i).map((one) => {
    const words = one.trim().split(/\s+/);
    while (words.length && canonicalRegistry().resolve(words.join(' ')).status !== 'ok') words.shift();
    return words.join(' ');
  });
  return known.every(Boolean) ? known.map((movement) => ({ movement })) : [];
}

const SPELLED                         = { db: 'Dumbbell', kb: 'Kettlebell', bb: 'Barbell' };

/** As the registry has it, or as it is written, for one of it, where the registry has nothing. */
function nameOf(movement        )         {
  const found = canonicalRegistry().resolve(movement);
  if (found.status === 'ok') return found.entry.title;
  const words = movement.trim().split(/\s+/).map((w) => SPELLED[w.toLowerCase()] ?? w);
  const last = words[words.length - 1];
  const one = depluralize(last.toLowerCase());
  if (last.toLowerCase().startsWith(one)) words[words.length - 1] = last.slice(0, one.length);
  return words.join(' ');
}
