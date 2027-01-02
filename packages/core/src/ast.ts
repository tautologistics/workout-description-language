/** WDL abstract syntax tree. This is the semantic contract (roadmap §5). */

export type Unit =
  | { kind: 'reps'; value: number }
  | { kind: 'distance'; value: number; unit: 'm' | 'km' | 'mi' | 'ft' | 'yd' }
  | { kind: 'calories'; value: number }
  | { kind: 'duration'; seconds: number }
  | { kind: 'max' }                                   // remainder of enclosing clock
  | { kind: 'floor'; value: number }                  // `5+` — at least N, then open
  | { kind: 'range'; min: number; max: number }       // `8-12` — a rep range
  | { kind: 'maxEffort' }                             // `max` with no clock — to failure
  /**
   * Ends when a sensor reading crosses a bound — `until HR < 130bpm`. Neither
   * the clock nor the athlete decides; the device does. Both FIT and Garmin
   * Connect have carried this all along (`hr_less_than`, `heart.rate` with a
   * comparison), and recovery intervals are written this way constantly.
   */
  | {
      kind: 'threshold';
      metric: 'hr' | 'power';
      compare: 'lt' | 'gt';
      /** An absolute reading — 130bpm, 250W. */
      value?: number;
      unit?: string;
      /** Or a zone, which Connect stores in its own `endConditionZone` field. */
      zone?: number;
    }
  | { kind: 'open' };

export type Load =
  /**
   * The unit is optional because an unlabelled rx split states two magnitudes
   * and no unit at all — `(105/65)` is a real prescription on a whiteboard, and
   * inventing `lb` for it would be guessing at the gym's plates. Every other
   * way of writing a load carries one.
   */
  | { kind: 'absolute'; value: number; unit?: 'lb' | 'kg'; implements?: number }
  | { kind: 'percent'; value: number; of?: string }    // 75%, 85% TM, 95% FTP
  | { kind: 'multiple'; value: number; of: string }    // 1.5x BW
  | { kind: 'reference'; name: string }                // 85% of heavy-single
  /**
   * A load stated on a coach's scale rather than a number — `@ heavy`. A small
   * closed vocabulary, read exactly like the words a coach says out loud. It
   * carries no kilograms and never will: `loadKilograms` returns `undefined`
   * for it on purpose, the same silence a percentage of an unknown 1RM already
   * has, because inventing a number would be a guess dressed as a measurement.
   * What it buys over holding the text raw is that a step wearing it is still
   * a `Load` — visible to anything that asks "was this step given a load" —
   * rather than falling out of every load-aware check the way free text does.
   */
  | { kind: 'qualitative'; value: 'heavy' | 'moderate' | 'light' | 'unloaded' };

export type Target =
  | { kind: 'load'; load: Load }
  | { kind: 'height'; value: number; unit: string }
  | { kind: 'pace'; text: string }
  | { kind: 'power'; text: string }
  | { kind: 'heartRate'; text: string }
  | { kind: 'effort'; text: string }
  | { kind: 'raw'; text: string };

/** How a step's reps are distributed across two limbs (registry §6). */
export type Laterality = 'both' | 'split' | 'per-side';

/** One of several things the athlete may pick between for a single step. */
export interface StepOption {
  movement: string;
  quantity: Unit;
  /** Set only where this alternative's own count is a run (`4..1 Muscle-Up`). */
  perRound?: PerRound;
  /**
   * Everything else this alternative says, set only where it differs from the
   * step: `20 KB Swing @ 24kg or 15 DB Snatch @ 50lb`. Absent means it is done
   * the way the step is, which is what `A or B, unscored` means. Read through
   * `alternatives()` in `options.ts` rather than directly.
   */
  parts?: StepParts;
  /** Own-line comments and unread child lines, in a `choice:` block, where an
   *  alternative has a line of its own. The first one's are the step's. */
  comments?: string[];
  strayLines?: string[];
}

/** What a step says besides which movement and how much of it. */
export type StepParts = Partial<Pick<Step,
  | 'rx' | 'targets' | 'measures' | 'laterality' | 'side' | 'limb' | 'tempo' | 'sets' | 'rest'
  | 'perRound' | 'team' | 'flags' | 'notes' | 'unknown'>>;

/**
 * How a step changes from one round to the next (spec §8.1).
 *
 * `to` is set only where the change was written as a run, `8..1 Burpee`: the
 * count the author stated for the last round. A run is `delta: ±1` in reps from
 * the step's own count, so everything that resolves a change reads both
 * spellings the same way, and `to` is what lets `fmt` write the run back and
 * `validate` compare its length with the rounds.
 */
export interface PerRound {
  delta: number;
  unit: string;
  to?: number;
}

export interface Step {
  node: 'step';
  movement: string;
  quantity: Unit;
  /**
   * Alternatives, when the step was written as `A or B`. The first is the
   * prescription and is duplicated in `movement`/`quantity` above, so anything
   * that does not care about the choice keeps working unchanged.
   *
   * Two shapes, both common on a whiteboard: one measure across several
   * machines — `1min Bike or Row or SkiErg` — and a different measure for each,
   * which is how a run becomes a machine when it rains: `800m Run or 25cal Bike
   * or 20cal Row`.
   */
  options?: StepOption[];
  /**
   * Which shape they were written in. Inline stays inline and a `choice:` block
   * stays a block: the block form exists because three options each with their
   * own measure is a mouthful on one line, and rewriting it back to one line
   * would undo the reason it was chosen.
   */
  optionsForm?: 'inline' | 'block';
  /**
   * What each division is prescribed, written `(women 105lb / men 145lb)` or,
   * minimally, `(105/145)`.
   *
   * Unlabelled, the *larger* number is the men's — not the first one. Position
   * is the usual convention and it is not safe: whiteboards write `95/65`
   * meaning men first, so reading position would put the heavier bar on the
   * lighter athlete for anyone who writes it the other way round. Magnitude
   * cannot be written backwards.
   */
  rx?: Record<string, Load>;
  targets: Target[];
  /** Measured output for scoring, distinct from what ends the step (spec §4, N6). */
  measures?: 'reps' | 'calories' | 'distance';
  laterality?: Laterality;
  side?: 'first' | 'second' | 'left' | 'right';
  /** The limb noun the author used, preserved for display: arm, leg, side, hand. */
  limb?: string;
  tempo?: string;
  /** Repeat this exact step N times — `3 Bench Press @ 80% 1RM x5`.
   *  Percentage waves are written this way everywhere strength work is
   *  programmed, and spelling out five identical lines is how errors get in. */
  sets?: number;
  /**
   * The rest between those sets, `5x5 Back Squat, rest 3min`. Only ever present
   * beside `sets` of two or more, and it means what `5 sets:` over the step and a
   * `rest` line means (spec §5.2): not after the last one unless it says so.
   */
  rest?: Rest;
  /** Per-round change: `+3 each round`, `-1 each round`, or a run, `8..1` (spec §8.1). */
  perRound?: PerRound;
  /**
   * This step as it was done in each round, where a record says that the pick of a
   * choice changed (`choices.ts`). The last one holds for the rest. Never parsed.
   */
  byRound?: Step[];
  team?: 'shared' | 'each' | 'synchronized';
  flags: string[];                                     // unbroken, building, tiebreak…
  notes: string[];
  /**
   * Text the language does not read, held verbatim and meaning nothing.
   *
   * **Unknown is a first-class state — not an error and not a guess.** A
   * modifier the grammar has no rule for is kept here, survives a round trip,
   * and is deliberately absent from everything that derives meaning: it never
   * reaches the timeline, so no cue, no export and no analysis can act on it.
   * It is *reported*, informationally, by `validate` — held-and-inert is not the
   * same as silent, and `10 Thruster, unbrokn` should say something.
   *
   * Kept apart from `notes` because that array is *rendered*: an authored
   * `note: "…"` is written for the athlete, and a token the parser could not
   * read is not. Until 2026-08-15 both landed in `notes`, so an unknown token
   * silently acquired the meaning "the author wrote a note" — and a bare
   * `warmup` in it turned into a warmup segment in a Garmin export.
   */
  unknown?: string[];
  /**
   * The line, where its words are a block header's (`5-5-5-5-5`, `- AMRAP 12`) and it
   * was read as a step all the same (`src/headers.ts`). `validate` says so.
   */
  headerWords?: string;
  /**
   * Lines indented under this step, which the language has no reading for
   * (`- Bike` then an indented `note: "easy"`). Held verbatim, one entry per
   * source line, each indented two spaces per level *relative to the step*, own-line
   * comments kept as `// …` entries. `wdl fmt` writes them back under the step,
   * and each is reported as a parse error: a step takes its note after a comma,
   * and before this field the whole subtree was dropped without a word (DEC-038).
   */
  strayLines?: string[];
  comments: string[];
  line: number;
}

export interface Rest {
  node: 'rest';
  duration?: Unit;
  dynamic?: 'as-needed' | 'equal-to-work';
  /** The shorter end of `rest 2-3min`, in seconds. `duration` is the longer one. */
  atLeast?: number;
  /** The line this comes after, where it has none of its own: it is said on that line, or once for all sets. Put there by `rests.ts`. */
  under?: number;
  /** Active recovery — `rest 400m Jog`. The interval is work, not a clock. */
  active?: { quantity: Unit; movement: string };
  afterLast: boolean;                                  // spec §5.2, N1
  /** The rest of a Tabata nobody wrote a rest in, see `Block.made`. */
  made?: boolean;
  /**
   * The bound's text when it was written in a spelling the language does not
   * read (`rest a while`), held verbatim. No `duration`/`dynamic`/`active` is set
   * with it, and a rest with none of those means *unbounded*, so `wdl fmt` must
   * write this back or the line changes meaning. Reported as a parse error.
   *
   * With a bound it is what came after a comma (`rest 3min, easy`), and the rest is
   * still three minutes.
   */
  unknown?: string[];
  /** Lines indented under it, held as on a step: see `Step.strayLines`. */
  strayLines?: string[];
  comments: string[];
  line: number;
}

/** Kalsu's shape: a periodic interruption of the surrounding work (spec §5.8). */
export interface Interrupt {
  node: 'interrupt';
  every: Unit;
  /**
   * The overlay's interval is bounded the same four ways a clock-driven block
   * header is (spec §5.5): by a count of cycles (`every 90s x 5:`), by a window
   * (`every 90s for 12min:`), by failure (`every 1min until failure:`), or by
   * nothing at all. These field names mirror `Block`'s clock fields on purpose —
   * the overlay and the block header state the *same* bound, so they read it off
   * one grammar production (`every`) and carry it in one spelling, the way an rx
   * split and a `variants:` table resolve through one path.
   */
  count?: number;
  duration?: Unit;
  untilFailure?: boolean;
  body: Node[];
  comments: string[];
  line: number;
}

export type BlockType =
  | 'sequence' | 'repeat' | 'ladder' | 'amrap' | 'clock'
  | 'superset' | 'complex' | 'tally' | 'team' | 'partnerRotation' | 'attempts'
  | 'build' | 'section' | 'cycleEntry' | 'work';

export interface Block {
  node: 'block';
  type: BlockType;
  /** repeat/attempts/team size */
  count?: number;
  /** ladder rep scheme */
  scheme?: number[];
  /** What the scheme's numbers are. Reps unless stated — `1..5..1 min:`. */
  schemeUnit?: string;
  /** amrap/clock/build window */
  duration?: Unit;
  /** clock cadence */
  every?: Unit;
  untilFailure?: boolean;
  onOverrun?: 'carry' | 'cut' | 'fail';
  cap?: Unit;
  label?: string;                                      // `as heavy-single`
  buildTarget?: string;                                // `a heavy single`
  name?: string;                                       // section name
  /** Targets on the header, inherited by children (spec §5.0, N5). */
  inherited: Target[];
  equipment: string[];
  flags: string[];
  /**
   * The header's twin of `Step.unknown`, and it exists for the same reason:
   * an unrecognized header modifier used to land in `flags`, beside `unbroken`
   * and `rounds`, so nothing afterwards could tell a token nobody taught the
   * language from a flag the language defines.
   *
   * This is the *modifier* position only. A header whose **kind** is
   * unrecognized (`3 rounds of madness:`) is a different thing and stays a
   * reported error: the kind decides how the block executes, so failing to read
   * it loses the three rounds. A modifier the grammar cannot read costs nothing
   * that runs.
   */
  unknown?: string[];
  score?: Score;
  /** A `loads:` line in this block, for the steps in it. */
  loads?: LoadsLine;
  /** A `rest 2min between sets` in this block, for the sets in it. */
  rests?: Rest;
  /**
   * This header was never indented into the block that holds it — it is here by
   * the adoption rule (spec §2), not because anyone wrote it here. Carried so
   * `validate` can say so: a guess that changes structure should not also be
   * silent. `format` writes the indentation, which settles it on the next pass.
   */
  adopted?: boolean;
  /** Written without the colon that ends a header (`src/headers.ts`). `format` writes it. */
  bare?: boolean;
  /** Not on a line of its own: `src/tabata.ts` made it out of a movement's line. */
  made?: boolean;
  /** What a header says of a Tabata, until `src/tabata.ts` has written it out. `parse` never returns it. */
  tabata?: TabataSaid;
  children: Node[];
  comments: string[];
  line: number;
}

export type Node = Step | Rest | Block | Interrupt;

/**
 * `loads: KB 50lb, DB 30lb, box 24in` — what each implement weighs or how high it is,
 * said once for the steps that take it (spec §7.2). The line stays as it was written, and
 * `withLoads` in `loads.ts` is what reads it onto the steps.
 */
export interface LoadsLine {
  items: SharedLoad[];
  comments: string[];
  line: number;
  /** The line after it, where that is read as work and looks like an entry. `validate` says so. */
  next?: { line: number; text: string };
}

/** One entry of it. It says the same things a step does, in the same fields. */
export interface SharedLoad {
  /** The implement, in the author's words: `KB`, `barbell`, `Goblet Squat`. */
  of: string;
  rx?: Record<string, Load>;
  targets: Target[];
  /** The entry's text, where its size can't be read. Nothing takes it, and `fmt` writes it back. */
  unread?: string;
}

/** The parts of `Tabata 40/20 x 6`. What is not said is 20 seconds, 10 seconds, 8 times. */
export interface TabataSaid {
  work?: number;
  rest?: number;
  rounds?: number;
  /** `4 min`: how long all of it takes, in seconds. */
  whole?: number;
  /** The movements take turns, and share the rounds. */
  turns?: boolean;
  /** What it is called without what is said of it: `Tabata This`. */
  name: string;
}

export interface Score {
  primary: string;
  /** Derived from the block header (`for time`, AMRAP, build) rather than written.
   *  The formatter must not re-emit these or the header would state the score twice. */
  implied?: boolean;
  perRound?: boolean;
  aggregate?: 'min' | 'max' | 'sum';
  onCap?: string;
  tiebreak?: string;
  raw: string;
}

export interface Workout {
  node: 'workout';
  directives: Record<string, string>;
  title?: string;
  body: Node[];
  score?: Score;
  /** A `loads:` line for the whole workout. */
  loads?: LoadsLine;
  /** `rest 2min between sets`, said once of every set (`rests.ts`). With no bound it is asked before the start. */
  rests?: Rest;
  variants?: Record<string, Record<string, string>>;
  comments: string[];
}
