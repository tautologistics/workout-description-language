/**
 * What a `loads:` line says, read onto the steps (spec §7.2).
 *
 *     loads: KB 50lb, DB (women 35lb / men 50lb), box 24in
 *
 * A board states these once, in a corner, and every line that uses a kettlebell takes
 * the kettlebell's weight. `withLoads` writes each one into the steps that take it, as
 * `resolve` does for a division, so a cue, a total, an export and the form for the
 * weights all read an ordinary step and none of them knows of the line.
 *
 * **Which entry a step takes is asked of its name first.** `KB Swing` says it. Where the
 * name says nothing (`Goblet Squat`, `Deadlift`) the registry is asked what the movement
 * is done with, and `validate` says which steps went by that. Where two entries fit, or
 * the movement is as often done with nothing, the step gets no weight and is asked about:
 * a weight somebody didn't write is worse than none.
 *
 * How heavy and how high are two questions, so `DB Box Step-Up` takes one entry for each.
 */

                                                                                          
import { mapAlternatives } from './options.js';
import { movementRecords, sizesOf, words,           } from './sizes.js';
import { depluralize, fold } from './fold.js';
import { formatRx, formatTarget } from './units.js';

                              

/** What became of one question about one step: the entry it took, or the ones it could have. */
                        
               
                   
             
                                               
                    
                                                            
                   
                                                                                              
                     
                                                                        
                    
     
                                                                                           
                                                                                  
     
                                  
                                                                           
                 
 

// --- names -------------------------------------------------------------------

/** `bar` is the barbell where it is a whole entry, and not in `Toes-to-Bar`. */
const BARBELL = /^(?:(?:olympic |oly |empty )?bar|bb)$/;

/** Words that are one implement, written one way. */
const canon = (text        ) => words(text)
  .replace(/\b(kettle|bar) bell\b/g, '$1bell').replace(/\bdumb?b? ?bell\b/g, 'dumbbell')
  .replace(/\bsand bag\b/g, 'sandbag').replace(/\bwallball\b/g, 'wall ball').replace(/\b(?:med|medicine) ?ball\b/g, 'medicine ball');

const implement = (item            ) => { const of = canon(item.of); return BARBELL.test(of) ? 'barbell' : of; };

/**
 * A name without what is jumped over or faced: the dumbbell of `Lateral Burpee over
 * Dumbbell` and the bar of `Bar-Facing Burpee` are on the floor. `Bent-Over DB Row`
 * keeps its own.
 */
const lifted = (name        ) => name
  .replace(/\b(burpee|hop|jump|step|shuffle)s?[\s-]+over\b.*$/i, '$1').replace(/^.*\bfacing\b/i, '');

/** A ball to throw has several names, and a gym has one of them. */
const BALL = /\b(?:medicine|wall|slam|d) ball\b|\bball slam\b/;

/** How much of a text an implement's name is, in words; 0 where it isn't in it. */
function found(of        , text        )         {
  if (!of) return 0;
  if (` ${text} `.includes(` ${of} `)) return 1 + of.split(' ').length;
  return /^(?:medicine )?ball$/.test(of) && BALL.test(text) ? 1 : 0;
}

/** The entries whose name is most of what one of the texts says. `wall ball` beats `ball`. */
function closest(items              , texts          )               {
  const scored = items.map((item) => [item, Math.max(0, ...texts.map((t) => found(implement(item), t)))]         );
  const best = Math.max(0, ...scored.map(([, n]) => n));
  return best ? scored.filter(([, n]) => n === best).map(([item]) => item) : [];
}

// --- one step ----------------------------------------------------------------

const says = (item            , size      ) =>
  item.targets.some((t) => t.kind === size) || (size === 'load' && !!item.rx);
/**
 * Whether targets answer how heavy, or how high. `@ bodyweight`, `@ 1RM` and `@ RPE 8`
 * say how heavy too, in words that are no `Load`.
 */
const answers = (targets          , size      ) =>
  targets.some((t) => t.kind === size || (size === 'load' && (t.kind === 'raw' || t.kind === 'effort')));
/** It says so in words, which may be about something else (`@ easy`), so `validate` mentions it. */
const inWords = (targets          ) => answers(targets, 'load') && !targets.some((t) => t.kind === 'load');
/** The athlete finds it: `building`, `ramp 50% -> 70%`. */
const climbs = (s      ) => s.flags.includes('building') || s.notes.some((n) => /^ramp\b/i.test(n));
/** Whether a step says its own, in whichever way. */
const has = (s      , size      ) => answers(s.targets, size) || (size === 'load' && (!!s.rx || climbs(s)));
/**
 * A block whose weight is what the athlete is there to find, so none from outside is its.
 * Not `3 attempts`, which are as often at a weight that is set.
 */
const finds = (b       ) => b.type === 'build' || b.flags.includes('building')
  || /\bload\b|^\d+ ?RM\b/i.test(b.score?.primary ?? '');

                                                              

function answer(name        , all              , size      , look      )         {
  const items = all.filter((i) => says(i, size));
  if (!items.length) return {};
  const said = size === 'load' ? lifted(name) : name;
  const named = closest(items, [canon(said)]);
  if (named.length) return named.length > 1 ? { ask: named } : { item: named[0] };
  if (said !== name) return {};

  const entries = look(name);
  const sizes = sizesOf(name, entries);
  if (size === 'load' ? !sizes.weight && !sizes.optional : !sizes.height) return {};
  const titled = closest(items, entries.map((e) => canon(e.title)));
  if (titled.length === 1) return { item: titled[0], listed: true };
  // Where there is a height to ask for, what has it is a box, in the record or not.
  const kit = [...entries.flatMap((e) => e.equipment ?? []), ...(size === 'height' ? ['box'] : [])];
  const fits = items.filter((i) => closest([i], kit.map(canon)).length);
  const without = size === 'load' && sizes.optional;
  if (!fits.length) return without ? {} : { none: true };
  return fits.length > 1 || without ? { ask: fits } : { item: fits[0], listed: true };
}

// --- the workout -------------------------------------------------------------

/** What is said around a step, from the outside in. `over` is what a header says of everything in it. */
                                                                        

/** What a line gives to its steps. An implement said twice is the first one's. */
const given = (l                       )               => {
  const again = l ? saidTwice(l) : [];
  return l?.items.filter((i) => !again.includes(i)) ?? [];
};

const linesIn = (nodes        )              => nodes.flatMap((n) =>
  (n.node === 'block' ? [...(n.loads ? [n.loads] : []), ...linesIn(n.children)] : []));
/** Every `loads:` line of a workout, its own first. */
export const loadsLines = (w         )              => [...(w.loads ? [w.loads] : []), ...linesIn(w.body)];

/**
 * The workout with each step's shared size written on it, and what became of each.
 *
 * A step's own always wins, and so does work whose weight the athlete is to find. Around it the nearest block that says something wins, and in
 * one block what is said of the implement wins over what the header says of everything.
 * Steps that have taken theirs have one of their own, so reading this twice is reading it once.
 */
export function readLoads(w         , look       )                                       {
  const taken          = [];
  if (!loadsLines(w).length) return { workout: w, taken };
  const records = look ?? movementRecords();

  const kept = (s      , scopes         , line        , why              ) => {
    for (const { items } of [...scopes].reverse()) {
      const { item } = answer(s.movement, items, 'load', records);
      if (item) { taken.push({ line, movement: s.movement, size: 'load', kept: item, why }); return; }
    }
  };
  const one = (s      , scopes         , line        )       => {
    let out = s;
    if (!s.movement || s.movement.startsWith('?')) return s;
    for (const size of ['load', 'height']         ) {
      if (has(s, size)) {
        if (size === 'load') kept(s, scopes, line, inWords(s.targets) ? 'words' : s.rx || answers(s.targets, size) ? 'has' : 'found');
        continue;
      }
      let none = false;
      for (const { items, over, finds: open } of [...scopes].reverse()) {
        const got = answer(s.movement, items, size, records);
        const header = answers(over, size) || (!!open && size === 'load');
        none ||= !!got.none;
        if (got.item) {
          taken.push({ line, movement: s.movement, size, ...got });
          out = { ...out, targets: [...out.targets, ...got.item.targets.filter((t) => t.kind === size)], ...(size === 'load' && got.item.rx ? { rx: got.item.rx } : {}) };
        } else if (got.ask && !header) taken.push({ line, movement: s.movement, size, ...got });
        else if (size === 'load' && header) kept(s, scopes, line, inWords(over) ? 'words' : answers(over, size) ? 'has' : 'found');
        if (got.item || got.ask || header) { none = false; break; }
      }
      if (none) taken.push({ line, movement: s.movement, size, none });
    }
    return out;
  };
  const step = (s      , scopes         )       => {
    if (s.byRound) return { ...s, byRound: s.byRound.map((r) => step(r, scopes)) };
    return mapAlternatives(s, (a) => one(a, scopes, s.line));
  };
  const walk = (n      , scopes         )       => {
    if (n.node === 'step') return step(n, scopes);
    if (n.node === 'interrupt') return { ...n, body: n.body.map((c) => walk(c, scopes)) };
    if (n.node !== 'block') return n;
    const inner = [...scopes, { items: given(n.loads), over: n.inherited, finds: finds(n) }];
    return { ...n, children: n.children.map((c) => walk(c, inner)) };
  };
  const body = w.body.map((n) => walk(n, [{ items: given(w.loads), over: [] }]));
  return { workout: { ...w, body }, taken };
}

/** The workout with each step's shared size written on it. */
export const withLoads = (w         , look       )          => readLoads(w, look).workout;

// --- divisions and writing ---------------------------------------------------

/** Every `loads:` line changed by the same rule. */
export function mapLoads(w         , f                                  )          {
  const line = (l                       ) => (l ? { loads: { ...l, items: l.items.map(f) } } : {});
  const walk = (n      )       => (n.node === 'block' ? { ...n, ...line((n         ).loads), children: n.children.map(walk) } : n);
  return { ...w, ...line(w.loads), body: w.body.map(walk) };
}

/** One entry as `fmt` writes it: `KB 50lb`, `KB (women 35lb / men 53lb)`. */
export function loadText({ of, rx, targets, unread }            )         {
  if (unread !== undefined) return unread;
  return `${of} ${[...(rx ? [`(${formatRx(rx)})`] : []), ...targets.map(formatTarget)].join(' to ')}`;
}
export const loadsText = (l           )         => `loads: ${l.items.map(loadText).join(', ')}`.trimEnd();

/** Entries that are one implement, said twice. */
export const saidTwice = (l           )               => l.items.filter((item, i) => item.unread === undefined
  && l.items.slice(0, i).some((b) => b.unread === undefined && depluralize(fold(implement(b))) === depluralize(fold(implement(item)))
    && (['load', 'height']         ).some((size) => says(b, size) && says(item, size))));

