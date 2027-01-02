/**
 * What can be chosen for a movement: whether it has a weight, a height or a band, and
 * whether its implement comes in pairs. Asked of its name and of the registry, by the
 * form for the weights (`weights.ts`) and by a `loads:` line (`loads.ts`).
 */

import { depluralize, TOKEN_EXPANSIONS,                    } from './fold.js';
import { defaultRegistry, canonicalRegistry } from './registry.js';
import { has } from './env.js';

/** The registry records for a name, best first. */
                                                     

/**
 * Every record that answers to a name, from whichever registries the host has.
 *
 * Both, where `movementLookup` takes the first that answers: the curated record
 * is the better one and often leaves its equipment out.
 */
export function movementRecords()       {
  const held = new Map                         ();
  const from = [has('movements') && defaultRegistry(), has('canonicalMovements') && canonicalRegistry()];
  return (name) => {
    if (!held.has(name)) {
      held.set(name, from.flatMap((r) => {
        const hit = r && r.resolve(name);
        return hit && hit.status === 'ok' ? [hit.entry] : [];
      }));
    }
    return held.get(name) ;
  };
}

/** What can be chosen for a movement. */
                        
                  
                                                                                                                          
                    
                  
                
                                                        
                 
                                             
                
 

/**
 * A name as the lists below are written: lower case, one space, no plurals, and
 * shorthand in full, so `KB Swings`, `Kettle-bell swing` and `kettlebell swing` are
 * one thing to them. Words stay apart, where `fold` joins them.
 */
export function words(text        )         {
  return text.normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase()
    .split(/[^a-z0-9]+/).filter(Boolean)
    .map((w) => {
      const one = [w, w.replace(/s$/, '')].find((x) => Object.hasOwn(TOKEN_EXPANSIONS, x));
      return one ? TOKEN_EXPANSIONS[one] : depluralize(w);
    })
    .join(' ');
}

const anyOf = (...parts          ) => new RegExp(`\\b(?:${parts.join('|')})\\b`);

/** What is picked up, pushed or loaded, in the words of `words`. Each comes in more than one weight. */
const IMPLEMENT = anyOf(
  '(?:bar|dumb?|kettle|club|circus) ?bell', '(?:e ?z|sz|curl|trap|hex|t|body|safety|safety squat) bar', 'axle', 'landmine',
  'log (?:lift|clean|press|carry)', 'med(?:icine)? ?ball', '(?:wall|slam|d) ?ball', 'ball slam', '(?:sand|bulgarian|power) ?bag',
  'sled', 'prowler', 'yoke', 'stone', 'keg', 'rickshaw', 'sledge ?hammer', 't[iy]re flip', 'farmer', 'ruck', 'vest',
  'cable', 'pulley', 'smith', 'multi ?press', 'hammer ?strength', 'pec deck', 'plate',
);
/** The name says there is a weight, and not what it is. */
const WEIGHTED = anyOf('weight', 'weighted', 'loaded');
/** And that there is none. */
const UNWEIGHTED = /\b(?:body ?|own |no |non |without )(?:any |added )?weight(?:ed)?\b/g;
/** Done with a weight, or it is called something else. `\w*` is for shorthand in full: `sumodeadlifthighpull`. */
const LIFT = anyOf(
  '\\w*clean', '\\w*snatch', 'jerk', '\\w*deadlift\\w*', 'rdl', 'high ?pull', 'thruster', 'cluster', 'bear complex', 'man ?maker', 'turkish',
  'goblet', 'zercher', 'suitcase', 'front rack', '(?:back|front|hack|belt|jefferson) squat', 'good ?morning',
  'carry', '(?:overhead|oh) ?(?:squat|bulgarian|walk|walking|lunge|hold)',
  '(?:shoulder|ground)(?: to)? ?overhead', '(?:american|russian|one arm|single ?arm) swing',
  '^(?:(?:close|wide|grip|incline|decline|flat|pause|paused) )*bench$',
  // `Press-Up` and `Curl-Up` are done without one.
  'press(?! ?up)', 'curl(?! ?up)', '(?:press|push|pull) ?down', 'pull ?over', 'skull ?crush(?:er)?', 'shrug', 'flye?', 'face pull', 'scaption',
  '(?:lateral|front|rear delt|deltoid|shoulder) raise', '(?:tricep|leg) extension', 'tricep kick ?back',
  '(?:bent ?over|bent|upright|low|high|seated|pendlay|kroc|renegade|gorilla|seal|meadow|one arm|single ?arm) row',
);
/** The name of a lift on something done against a band, a strap or the body. */
const UNLIFTED = anyOf(
  'unweighted', 'freehand', 'band(?:ed)?', 'suspen(?:sion|ded)', 'trx', 'ring', 'towel', '(?:buddy|partner|fireman) carry', 'pancake',
  'handstand', 'pike', 'inverted', 'stretch', 'on floor', 'nordic', 'slid(?:er|ing)', 'glider', 'ball (?:leg|hamstring) curl', 'ball hip raise',
  'bridge with leg', 'rear leg', 'back curl', 'curl and lift', '(?:serratus|scapular)(?: chair)? shrug', '(?:hip|glute|frog|ab|abdominal|body tricep) press',
);
/**
 * Equipment that doesn't say what is lifted. Any other that is not an implement says it is the body.
 * `none (bodyweight exercise)` is among these: one source gives it to `Single Leg RDL` and `Shoulder Shrug`.
 */
const AROUND = anyOf('other', 'none', 'bench', 'rack', 'box', 'block');
/** A machine to go somewhere on. Its work is a distance, a time or calories. */
const CARDIO = anyOf('stationary', 'bike', 'treadmill', 'elliptical', 'stair ?\\w*', 'step ?mill', 'climb ?mill', 'ski machine', 'rowing machine');
const PAIRABLE = anyOf('dumb?b?ell', 'kettle ?bell', 'farmer handle');
/** The record says it is also done with nothing. Not `none (bodyweight exercise)`, which one source gives to lifts. */
const BODYWEIGHT = /^body ?weight$/;
/** What is stepped up on has a height, whether or not the name says it is a box. */
const BOX = anyOf('box', 'step ?ups?');
const BAND = /\b(exercise |resistance )?band(s|ed)?\b/i;

/**
 * What can be chosen for a movement, from every record that knows it.
 *
 * Each source has holes, and for a name no record answers to there is only the
 * name. So, the surest first: the registry saying its load is counted (`load`); an
 * implement, in the equipment or in the name; a name that says *weighted*; and a name
 * that is a lift, unless the name, or equipment such as a band, says it is done another way.
 *
 * An implement in the equipment is no answer where bodyweight is there too. Then the record
 * says that there can be a weight, and only the name says that there is one.
 */
export function sizesOf(name        , entries                  = [])        {
  const kit = entries.flatMap((e) => e.equipment ?? []);
  const titles = [name, ...entries.map((e) => e.title)];
  const said = [...titles, ...kit];
  const any = (re        ) => said.some((t) => re.test(t));
  const [called, uses] = [titles, kit].map((list) => list.map((t) => words(t).replace(UNWEIGHTED, 'unweighted')));
  const isIn = (re        , list = [...called, ...uses]) => list.some((t) => re.test(t));

  const implement = isIn(IMPLEMENT) || (isIn(/\bmachine\b/) && !isIn(CARDIO, called));
  const weighted = isIn(WEIGHTED);
  const named = isIn(LIFT, called) && !isIn(UNLIFTED, called);
  const lift = named && uses.every((t) => AROUND.test(t));
  const either = implement && !isIn(IMPLEMENT, called) && !named && kit.some((k) => BODYWEIGHT.test(words(k)));
  const erg = entries.some((e) => e.measures?.includes('calories'));
  const weight = weighted || (!erg && (entries.some((e) => e.load) || (implement && !either) || lift));
  return {
    weight,
    optional: either && !weight,
    height: isIn(BOX),
    band: any(BAND),
    // Where nothing says what is lifted, it may be one in each hand, as for `Weighted Lunge`.
    pairs: isIn(PAIRABLE) || (weight && !implement),
    pair: entries.some((e) => e.implements === 2 || e.load === 'per-implement'),
  };
}

/** Whether a name is something to lift or to jump on, and not a movement: `KB`, `box`, `bar`. */
export function isImplement(name        )          {
  const said = words(name);
  const all = new RegExp(`^(?:(?:bar|box|plate|sand bag|slam ball)|${IMPLEMENT.source})$`);
  return all.test(said);
}
