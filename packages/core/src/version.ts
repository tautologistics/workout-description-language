/**
 * Which WDL this is.
 *
 * One number, `MAJOR.MINOR`, for what text is read and what it means. It covers
 * workouts, goals, programs and result records, and nothing else: not the movement
 * registry, not the exporters, not the apps. **This list is the only place it is
 * written by hand.** `spec/versions.md` and `test/golden/ledger.json` are generated
 * from it, and `test/versions.test.ts` holds the rest to it.
 *
 * The number goes up in the pull request that changes the language, not in batches:
 * a merge is live within minutes, so a batch would leave the site reading forms that
 * no number names. Better messages, speed and registry edits are not a change, and
 * neither is that `fmt` brings a file's own `@wdl` line up to date. Add an entry at the end,
 * then run `make versions`. See docs/context/topics/running-it.md, "Changing the
 * language".
 */

import type { Diagnostic } from './validate.ts';

/**
 * What a version did.
 *
 *   added      text that was refused, held or misread into a name is read now
 *   changed    text that checked clean means something else, or is refused
 *   respelled  `fmt` writes it differently, and it means the same
 */
export type ChangeKind = 'added' | 'changed' | 'respelled';

export interface VersionChange {
  kind: ChangeKind;
  /** One line, for somebody deciding whether it touches a workout of theirs. */
  what: string;
  /** Where the specification says it, `§8.1`. */
  spec?: string;
  /** The decision behind it, `DEC-049`. */
  decision?: string;
  /** What a text has in it for this to be about it. Without one it can be any text. */
  about?: RegExp;
}

export interface Version {
  version: string;
  /** The day it was merged, which is the day it was live. */
  date: string;
  /** The last commit of it. Only for a version older than this file: the rest are found by it. */
  commit?: string;
  changes: VersionChange[];
}

/** A rest in the tree, or a line that 0.9 took for a movement by that name. */
const A_REST = /"node":"rest"|^\s*(?:-\s+rest\b|(?:-\s+)?\d[\d:]*\s*[a-z]*\s+rest\b)/im;

export const VERSIONS: Version[] = [
  // The parser as it stood the day the site first went public. Nobody could have
  // kept a workout in it before that, so its own history isn't numbered.
  { version: '0.1', date: '2026-08-30', commit: '973d80a', changes: [] },
  {
    version: '0.2',
    date: '2026-12-29',
    changes: [
      { kind: 'added', what: 'A set count in front of any amount: `3x8-12`, `3x30s`, `3 sets of 10`', spec: '§4', decision: 'DEC-040' },
      { kind: 'added', what: 'A unit attached any way: `5k`, `30-second`, `AMRAP 20 min:`', spec: '§3', decision: 'DEC-040' },
      { kind: 'added', what: 'A side beside the amount: `12/leg Lunge`, `10 per side Lunge`', spec: '§4', decision: 'DEC-040' },
      { kind: 'added', what: 'A `max` that names what it counts: `max cal Row`, `max reps Pull-Up`', spec: '§4', decision: 'DEC-040' },
      { kind: 'added', what: 'The amount after the movement: `Back Squat 5x5 @ 225lb`', spec: '§4', decision: 'DEC-041' },
      { kind: 'added', what: 'The rest between sets on the line: `5x5 Back Squat, rest 3min`', spec: '§4', decision: 'DEC-042' },
      { kind: 'added', what: '`10x Curl` as ten reps', spec: '§4' },
      { kind: 'added', what: 'A run as a step\'s count: `8..1 Burpee`', spec: '§8.1', decision: 'DEC-049' },
      { kind: 'added', what: 'A count that goes down: `-1 each round`', spec: '§8.1' },
      { kind: 'added', what: 'A change each round with a unit: `+10lb each round`', spec: '§8.1', decision: 'DEC-037' },
      { kind: 'added', what: '`±N each round` worked out inside a counted interval', spec: '§8.1', decision: 'DEC-031' },
      { kind: 'added', what: '`score: tonnage`, and `unscored` on a step', spec: '§9.7', decision: 'DEC-036' },
      { kind: 'added', what: 'Any plain label as a section: `Barbell movements:`', spec: '§11.1', decision: 'DEC-018' },
      { kind: 'added', what: 'A side count in brackets, `(each arm)`, and `(each direction)`', spec: '§4', decision: 'DEC-019' },
      { kind: 'added', what: 'An `or` separates only as a word of its own, so `Floor Press` is one movement' },
      { kind: 'added', what: 'In a result: `times:`, `paused:`, `wdl:`, and a weight that changes between rounds', decision: 'DEC-050' },
      { kind: 'changed', what: 'A load with no unit is pounds: `@ 95` is `@ 95lb`', spec: '§7' },
      { kind: 'changed', what: 'An amount that 0.1 left in a load or a loose name is read: `Bike @ zone 2 x 20min`, `30 seconds of Plank`', spec: '§4', decision: 'DEC-041' },
      { kind: 'changed', what: 'What follows the last `or` is said of every choice, and a choice keeps its own sets, where 0.1 dropped both', spec: '"Pick one of"', decision: 'DEC-053' },
      { kind: 'changed', what: 'Each `min N:` of an EMOM counts once a cycle, where 0.1 counted it every minute', spec: '§5.5' },
      { kind: 'changed', what: 'A line indented under a step is an error, where 0.1 dropped it', spec: '§11.1', decision: 'DEC-038' },
      { kind: 'respelled', what: '`each arm` is written `(each arm)`', spec: '§4', decision: 'DEC-019' },
      { kind: 'respelled', what: 'After a number with no unit the sets go behind a comma: `@ RPE 8, 5 sets`', spec: '§4', decision: 'DEC-066' },
      { kind: 'respelled', what: '`count distance` is written back, where 0.1 lost it', spec: '§4' },
      { kind: 'respelled', what: '`@tiebreak` goes before the commas', decision: 'DEC-066' },
    ],
  },
  {
    version: '0.3',
    date: '2026-12-30',
    changes: [
      { kind: 'added', what: 'A block header without its colon: `AMRAP 12`, `5 rounds for time`, `21-15-9`, `Strength`', spec: '§2', decision: 'DEC-080' },
      { kind: 'added', what: 'Any plain name with work indented under it as a section, without its colon', spec: '§2', decision: 'DEC-080' },
    ],
  },
  {
    version: '0.4',
    date: '2026-12-30',
    changes: [
      { kind: 'added', what: 'A Tabata on one line, with its clock: `Tabata Row`, `Tabata 40/20 x 6 - Burpee`', spec: '§5.5.1', decision: 'DEC-081' },
      { kind: 'added', what: 'The count after `RFT`: `RFT 4`', spec: '§5.2', decision: 'DEC-081' },
      { kind: 'changed', what: '`Tabata:` gives each movement under it 8 rounds of 20 seconds on and 10 off, where it was only a name', spec: '§5.5.1', decision: 'DEC-081', about: /\btabata/i },
    ],
  },
  {
    version: '0.5',
    date: '2026-12-31',
    changes: [
      { kind: 'added', what: 'In a result: `choices:`, the movement picked where the workout offers several, for each round', decision: 'DEC-083' },
    ],
  },
  {
    version: '0.6',
    date: '2027-01-01',
    changes: [
      { kind: 'changed', what: 'In a result: `, about 1:10` after a movement under `together` is an estimate of its part of the time, where it was read into the name', decision: 'DEC-085', about: /, about \d/ },
    ],
  },
  {
    version: '0.7',
    date: '2027-01-01',
    changes: [
      { kind: 'added', what: 'In a result: `- 15 Pull-Ups, skipped`, with no time, for a movement that was not done', decision: 'DEC-086' },
      { kind: 'changed', what: 'In a result: `, skipped` after a movement under `together` says it was not done, where it was read into the name', decision: 'DEC-086', about: /^\s*- (?!.* in \d).*, skipped\s*$/m },
    ],
  },
  {
    version: '0.8',
    date: '2027-01-02',
    changes: [
      { kind: 'added', what: 'The weight or height of each implement, said once: `loads: KB 50lb, DB (women 35lb / men 50lb), box 24in`', spec: '§7.2', decision: 'DEC-090' },
      { kind: 'changed', what: '`loads:` over lines of its own is that too, where it was a part of the workout called `loads`', spec: '§7.2', decision: 'DEC-090', about: /^\s*loads\s*:|"loads":/im },
    ],
  },
  {
    version: '0.9',
    date: '2027-01-02',
    changes: [
      { kind: 'changed', what: 'A title or an `@` line is only words, and no longer takes in the work under it where it ends in `:`, has an open `{` or stands over lines indented more: `# Day 1:`', spec: '§2', decision: 'DEC-061', about: /^[ \t]*[#@].*(?:(?::|\{[^}\n]*)[ \t]*$|\n\s*\n?[ \t]+\S)/m },
    ],
  },
  {
    version: '0.10',
    date: '2027-01-02',
    changes: [
      { kind: 'changed', what: 'A rest with a dash is the same rest as without one: `- rest 3min` is `rest 3min`, where it was a movement called `rest`', spec: '§6', decision: 'DEC-092', about: A_REST },
      { kind: 'changed', what: 'The time of a rest may come first on its own line too: `3min rest`, where that was a movement as well', spec: '§6', decision: 'DEC-092', about: A_REST },
      { kind: 'changed', what: 'More behind a rest is kept and is an error, and the rest keeps its time: `rest 3min, easy`, `rest 3min (walk)`', spec: '§6', decision: 'DEC-092', about: A_REST },
      { kind: 'changed', what: 'A line indented under a rest is an error, where it was dropped', spec: '§6', decision: 'DEC-092', about: A_REST },
      { kind: 'added', what: 'A movement whose name begins with "Rest" is one: `Rest-Pause Squat`', spec: '§6', decision: 'DEC-092' },
    ],
  },
  {
    version: '0.11',
    date: '2027-01-02',
    changes: [
      { kind: 'added', what: 'Sets, reps and weight in one go: `5x5x225lb Back Squat`', spec: '§4', decision: 'DEC-093' },
      { kind: 'added', what: 'A weight by its unit, with no `@`: `21 Thrusters 95lb`, `10 95lb Thrusters`', spec: '§4', decision: 'DEC-093' },
      { kind: 'added', what: 'The rest between all the sets, said once: `rest 2min between sets`, or with no length for one that is given before the start', spec: '§6.1', decision: 'DEC-094' },
      { kind: 'added', what: 'A rest on the line of a step with no sets, which comes after it: `10 Back Squat, rest 3min` in `5 rounds:`. In a Tabata it is the break after that movement', spec: '§4', decision: 'DEC-094' },
      { kind: 'added', what: 'A rest with no length on a sets line, `5x5 Back Squat, rest`, and one with two ends, `rest 2-3min`', spec: '§6', decision: 'DEC-094' },
      { kind: 'added', what: 'A superset with its sets: `superset x3`', spec: '§5.7', decision: 'DEC-094' },
      { kind: 'added', what: 'In a result: `rests:`, the rest between sets that was given before the start', decision: 'DEC-094' },
      { kind: 'changed', what: 'A `superset:` with one set count on all its lines is that many rounds of them, where it was all the sets of one and then of the next', spec: '§5.7', decision: 'DEC-094', about: /superset/i },
      { kind: 'changed', what: 'A rest in the middle of a round is in the last round too, and one at the end of a rep scheme is not after its last tier', spec: '§5.2', decision: 'DEC-094', about: /^([ \t]+)rest\b.*\n(?:[ \t]*\n)*\1\S|^\s*(?:\d+(?:-\d+)+|\d+\.\.[\d.]+)\b[\s\S]*\brest\b/im },
      { kind: 'changed', what: '`rest 2min between sets` is two minutes, where it was two minutes of a movement called `between sets`', spec: '§6.1', decision: 'DEC-094', about: /\brest\b.*\bbetween\b/i },
    ],
  },
];

/** The version this core reads and writes. */
export const WDL_VERSION = VERSIONS[VERSIONS.length - 1].version;

/** Below zero where `a` is the older. Undefined where either is not a version. */
export function compareVersions(a: string, b: string): number | undefined {
  const [x, y] = [a, b].map((v) => /^(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number));
  return x && y ? x[0] - y[0] || x[1] - y[1] : undefined;
}

/** Whether text that says this about itself may hold what this core can't read. */
export const isNewer = (version?: string): boolean => (compareVersions(version ?? '', WDL_VERSION) ?? 0) > 0;

/**
 * What there is to say about text made with another version. There is one parser, the
 * current one, so an older text is worth a word only where something in the language
 * came to mean something else since, and a newer one always. `text` is what was written,
 * where a change is only `about` some of it.
 */
export function checkVersion(version: string, made = 'written for', versions = VERSIONS, text?: string): Diagnostic | undefined {
  const now = versions[versions.length - 1].version;
  const order = compareVersions(version, now);
  if (order === undefined) {
    return { severity: 'warning', code: 'unread-version',
      message: `\`${version}\` is not a version like ${now}, so this is read as WDL ${now}` };
  }
  if (order > 0) {
    return { severity: 'warning', code: 'newer-version',
      message: `${made} WDL ${version}, and this reads ${now}: what is newer in it may be misread` };
  }
  const changed = versions.filter((v) => compareVersions(v.version, version)! > 0)
    .flatMap((v) => v.changes.filter((c) => c.kind === 'changed' && (text === undefined || !c.about || c.about.test(text))).map((c) => c.what));
  if (!changed.length) return undefined;
  return { severity: 'note', code: 'older-version', candidates: changed,
    message: `${made} WDL ${version} and read as ${now}, where some text means something else` };
}
