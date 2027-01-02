/**
 * A timeline, laid out as the ordered things an athlete actually does.
 *
 * The timeline is a tree: five rounds of a couplet is one group with two steps
 * in it. Running the workout is a walk through that tree — round one's thruster,
 * round one's pull-up, round two's thruster — and every display, timer and
 * runtime needs the walk rather than the tree.
 *
 * Three things this adds that the timeline leaves implicit:
 *
 * **Round context.** A cue knows it is round 2 of 5, and of which block, so a
 * display can say so without re-deriving it.
 *
 * **A source line.** Every cue points at the line that was written. A rep scheme
 * expands into three cues that all point at the one `21-15-9` line, because that
 * is the line a reader is looking at.
 *
 * **What repeats.** An AMRAP has no round count, so its cues are emitted once
 * and `loops` says to start again at the end. A display that expanded it would
 * have to invent a number.
 *
 * Nothing here starts a clock or holds a position. This is the script; who is
 * where in it is the runtime's business, and keeping them apart is what lets the
 * same script drive a screen, a watch, and a test.
 */

                                                         
import {
  countName, cycleLength, isInterval, itemsInRound, nameLabel, sideLabel,
                                                                                                      
} from './timeline.js';
import { alternatives, factor } from './options.js';
import { applyPerRound } from './units.js';
import { pickAt,            } from './choices.js';

/** Where a cue sits in the nesting, outermost first. */
                               
                
                                                                           
                             
                 
                
                                                                                    
              
                                                                             
                 
 

                      
                
                        
                
                                                           
                
                 
                                                                           
                   
                    
                  
     
                                                                                   
                                                                                    
                                                                                      
     
                
                                                                                                            
                                     
                                                                                       
                     
                                                                                  
                            
                                                                                                  
                  
                                                                                                     
                     
     
                                                                                      
                                                                                      
                                                                                           
                                                                                 
     
                                        
     
                                                                                       
                                                                                   
     
                               
                         
 

                      
              
     
                                                                               
                                                                             
     
                 
                                                        
                  
     
                                                         
    
                                                                                
                                                                             
                                                                                
                                                                            
                                                       
     
               
     
                                                                             
                                                                               
                                                                     
     
                  
                                                        
                        
                                                                       
                     
 

/** A stretch of the cue list that repeats until its clock or the athlete stops. */
                        
                
                  
                                                          
               
              
 

                             
     
                                                                                
                                                                         
     
                           
     
                                                                                   
                                                                            
     
                
                                                                    
                   
 

/** A step as the thing that was done, in the round it was done in. */
function workOf(s              , round = 1)         {
  const alts = alternatives({ ...s, node: 'step', comments: [], line: s.line ?? 0 }        ).map((a)       => {
    const now = a.perRound && round > 1
      ? applyPerRound(a.perRound, round - 1, a.quantity, a.targets)?.quantity : undefined;
    const quantity = now && !('value' in now && (now.value ?? 1) < 1) ? now : a.quantity;
    return { ...a, quantity, perRound: undefined };
  });
  if (alts.length === 1) return countName(alts[0]) + sideLabel(alts[0]);
  const { own, shared, nameOnly } = factor(alts);
  return alts.map((a, i) => (nameOnly[i] ? nameLabel(a) : countName(a)) + sideLabel(own[i])).join(' or ')
    + sideLabel(shared);
}

/** Groups that run their contents more than once. */
const REPEATS              = ['repeat', 'amrap', 'clock', 'attempts', 'build'];

export function run(t          , opts             = {})      {
  const maxCues = opts.maxCues ?? 2000;
  const cues        = [];
  const warnings = [...t.warnings];
  let loops = false;
  let window                    ;
  const cycles          = [];
  let truncated = false;

  /**
   * `window` and `loops` describe the *workout*, so only a group that spans the
   * whole of it may set them. A group is on the spine when it and every group
   * above it is an only child: an `AMRAP 20min:` alone is the workout and its
   * clock is the workout's clock, while the same block sitting between a run
   * and a row is one part of three.
   *
   * Hoisting from anywhere reported a buy-in, a 20-minute AMRAP and a buy-out
   * as a seven-cue loop on a 20-minute clock — which is neither the number of
   * cues that repeat nor a clock the run and the row are on.
   */
  /** How many cues there were after the rest of an interval's last round. */
  let closing = 0;
  const rest = (item              , rounds                ) => cues.push({
    index: cues.length, kind: 'rest', label: item.label, line: item.line, ...(item.under !== undefined ? { under: item.under } : {}),
    pacing: item.pacing, seconds: item.seconds, work: 'rest', rounds,
  });

  const stepCue = (item              , index        , rounds                )      => ({
    index, kind: 'step', label: item.label, line: item.line,
    pacing: item.pacing, seconds: item.seconds,
    movement: item.movement, quantity: item.quantity, work: workOf(item), targets: item.targets,
    ...(item.rx ? { rx: item.rx } : {}),
    ...(item.perRound ? { workAt: (n        ) => workOf(item, n) } : {}),
    choices: item.options?.map((o) => o.movement), rounds,
  });
  /** How often each line with a choice has come round, and the cues it made with what each may be. */
  const met = new Map                ();
  const choosing                                       = [];

  const walk = (item              , rounds                , spine         , closes = false) => {
    const from = cues.length;
    lay(item, rounds, spine, closes);
    if (item.kind !== 'group' || !item.equipment.length) return;
    for (const cue of cues.slice(from)) if (cue.kind === 'step') cue.worn = [...item.equipment, ...(cue.worn ?? [])];
  };
  /** `closes` is whether nothing comes after it in a round of the nearest block that repeats. */
  const lay = (item              , rounds                , spine         , closes = false) => {
    if (cues.length >= maxCues) { truncated = true; return; }

    if (item.kind === 'step') {
      const cue = stepCue(item, cues.length, rounds);
      if (item.each && item.line !== undefined) {
        const nth = met.get(item.line) ?? 0;
        met.set(item.line, nth + 1);
        cue.turn = { nth };
        choosing.push({ cue, each: item.each });
      }
      cues.push(cue);
      return;
    }
    if (item.kind === 'rest') {
      // A rest at the end of a round fires between rounds, so it is no cue after the
      // last one. One in the middle of a round is between two pieces of work in every one.
      const last = rounds[rounds.length - 1];
      if (closes && !item.afterLast && last?.of !== undefined && last.round === last.of) return;
      rest(item, rounds);
      return;
    }

    if (spine && item.window !== undefined) window ??= item.window;

    // A block written out round by round: each item is a round of the original,
    // so it carries that block's round context and not one of its own.
    if (item.unrolled) {
      const of = item.items.length;
      item.items.forEach((one, i) => {
        if (one.kind !== 'group') return;
        const inner = [...rounds, { label: item.label, type: item.unrolled , round: i + 1, of, every: one.every }];
        one.items.forEach((child, n) => walk(child, inner, false, n === one.items.length - 1));
      });
      return;
    }

    const repeats = REPEATS.includes(item.type);
    const bounded = repeats && item.rounds !== undefined && !item.untilFailure;
    // An unordered block still has to be shown in some order; the file's order is
    // the only one there is, and the label says it is not prescribed.
    const passes = bounded ? item.rounds 
      : repeats ? (opts.unboundedRounds || 1)
      : 1;
    if (spine && repeats && !bounded && !opts.unboundedRounds) loops = true;
    // Whether it spans everything or not, an unbounded repeat is worth knowing
    // about: the caller needs to say which part comes round again.
    const cycle                    = repeats && !bounded && !opts.unboundedRounds
      ? { label: item.label, window: item.window, from: cues.length } : undefined;
    if (cycle) cycles.push(cycle);
    const length = cycleLength(item);
    // With no count there is one pass to show, and it is every entry once.
    const every = length && !bounded ? item.every && item.every * length : item.every;

    for (let r = 1; r <= passes; r++) {
      const inner = repeats
        ? [...rounds, { label: item.label, type: item.type, round: r, of: bounded ? item.rounds : undefined, every }]
        : rounds;
      const onSpine = spine && item.items.length === 1;
      const children = bounded ? itemsInRound(item, r) : item.items;
      const interval = isInterval(item);
      for (const [n, child] of children.entries()) {
        if (interval && child.kind === 'rest') { rest(child, inner); closing = r === passes && !child.afterLast ? cues.length : 0; }
        else walk(child, inner, onSpine, n === children.length - 1 && (repeats || closes));
      }
      // An interrupt is a periodic overlay rather than a position in the order;
      // it is emitted after the round's contents so it appears at all, and the
      // warning from compilation already says an ordered list misrepresents it.
      for (const child of item.interrupt?.items ?? []) walk(child, inner, false);
      if (cues.length >= maxCues) { truncated = true; return; }
    }
    if (cycle) cycle.to = cues.length;
  };

  walk(t.root, [], true);
  // An interval's rest is in every round (spec §5.2), so that it stands between one
  // movement and the next. After the last work of all there is nothing to rest for.
  if (closing === cues.length && cues.length && !cycles.some((c) => c.to === undefined || c.to === closing)) cues.pop();
  const around = ({ index }     ) => cycles.find((c) => index >= c.from && index < (c.to ?? cues.length));
  const sections = new Map                      ();
  for (const { cue } of choosing) sections.set(cue.line , (sections.get(cue.line ) ?? new Set()).add(around(cue)));
  for (const { cue, each } of choosing) {
    const { index, line, rounds } = cue;
    const turn = { nth: cue.turn .nth, ...(around(cue) && sections.get(line ) .size === 1 ? { each: met.get(line )  } : {}) };
    cue.turn = turn;
    const list = opts.picks?.get(line );
    if (!list) continue;
    /** The cue as the alternative picked that time, or the choice where nobody said. */
    const on = (n        )      => {
      const one = each[pickAt(list, n)];
      return one ? { ...stepCue(one, index, rounds), turn, ...(cue.worn ? { worn: cue.worn } : {}) } : cue;
    };
    if (turn.each) cue.atLap = (lap) => on(turn.nth + lap * turn.each );
    else cues[index] = on(turn.nth);
  }
  if (truncated) warnings.push(`run truncated at ${maxCues} cues`);

  // Summing the cues answers a question the tree cannot once a caller has asked
  // for an unbounded block to be laid out flat, so the sum stands — but a cap
  // stops the clock whatever the cues add up to. Without this a fully-timed
  // workout under a five-minute cap reported eight minutes of work beside the
  // five minutes it is given, which is two rows contradicting each other.
  const summed = cues.every((c) => c.seconds !== undefined) && !loops
    ? cues.reduce((n, c) => n + (c.seconds ?? 0), 0)
    : undefined;
  // The cap is taken from the timeline rather than hoisted in the walk above,
  // because the rule is the same one and it is stated there: only a group on
  // the spine may speak for the workout.
  const cap = t.cap;
  const totalSeconds = summed === undefined ? t.estimatedSeconds
    : cap !== undefined ? Math.min(summed, cap)
    : summed;

  // The cap comes from the timeline rather than from this walk, because the
  // rule is the same one and it is stated there: only a group on the spine may
  // speak for the workout.
  return { cues, loops, window, cap, cycles, totalSeconds, warnings };
}

/**
 * How a round context reads on a display: `round 2/5`, or `round 2` where there
 * is no count.
 *
 * Three cases say nothing and are dropped. A block that runs once is not a round.
 * And the single pass emitted for an unbounded block is not "round 1" — an
 * AMRAP has no rounds until you have done some, and the runtime counts those.
 * A rep scheme's tier is left out because the cue's own count already says it.
 */
export function roundLabel(rounds                )         {
  return rounds
    .filter((r) => r.type !== 'ladder' && r.of !== 1 && !(r.of === undefined && r.round === 1))
    .map((r) => `round ${r.round}${r.of ? `/${r.of}` : ''}`)
    .join(' · ');
}
