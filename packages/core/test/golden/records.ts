/**
 * The vocabulary of the other three records: goals, programs and results.
 *
 * `vocabulary.ts` is the forms of a workout. These have a line grammar of their own, so
 * no grammar rule shows that one is missing: a new field, rule or heading needs a case
 * added here by hand. A `wdl:` below is a number a record might hold, not this version.
 */
import type { Text } from './readings.ts';

const goals: [string, string][] = [
  ['a title over the rules', 'goals: Rotate\n\n  no repeat:\n    gap: 1\n\n  cover:\n    regions: upper, lower\n    at least: 2 movements'],
  ['no repeat', 'no repeat:\n  level: any\n  gap: 2\n  except: forearms, abs'],
  ['no repeat, all defaults', 'no repeat:\n  level: primary'],
  ['cover muscles, per block', 'cover:\n  muscles: lats, chest\n  at least: 50 reps\n  per: block'],
  ['cover, a bound with no unit', 'cover:\n  regions: core\n  at least: 2'],
  ['limit', 'limit:\n  muscles: shoulders\n  at most: 3 movements\n  level: any'],
  ['limit by time', 'limit:\n  regions: lower\n  at most: 600 seconds'],
  ['limit by distance', 'limit:\n  regions: lower\n  at most: 5000 m'],
  ['balance', 'balance:\n  between: upper, lower\n  within: 25%\n  measure: movements'],
  ['balance, all defaults', 'balance:\n  between: lats, chest'],
  ['progress by a share', 'progress:\n  muscles: lats, biceps\n  at least: +10%\n  measure: reps'],
  ['progress by an amount', 'progress:\n  muscles: quads\n  at least: 5 reps'],
  ['progress by load', 'progress:\n  regions: lower\n  at least: 2.5kg\n  measure: load'],
  ['progress by load in pounds', 'progress:\n  regions: lower\n  at least: 10lb\n  measure: load'],
  ['refused: an unknown rule', 'sleep more:\n  at least: 8 hours'],
  ['refused: an unknown measure', 'progress:\n  muscles: quads\n  at least: 5\n  measure: tonnage'],
  ['refused: an unknown muscle', 'cover:\n  muscles: elbow grease\n  at least: 2 movements'],
];

const programs: [string, string][] = [
  ['named slots', 'program: Winter\ngoals: ../g.wdlg\n\nweek 1:\n  - pull: a.wdl\n  - push: b.wdl\n\nweek 2:\n  - pull: c.wdl\n  - push: d.wdl'],
  ['slots with no name', 'Monday:\n  - a.wdl\n  - b.wdl'],
  ['refused: no sessions', 'program: Empty\n\nweek 1:'],
];

const day = 'result: crossfit:fran\ndate: 2026-08-23';
const deadlifts = 'snapshot:\n  3 rounds:\n    - 5 Deadlift @ 95lb';
const results: [string, string][] = [
  ['every plain field', `${day}\nathlete: sam\ndivision: women\nslot: pull\nscore: 8:42\nsplits: 2:50, 3:01, 2:51\nnotes: grip gave out`],
  ['a time of day', 'result: crossfit:fran\ndate: 2026-08-23 06:30'],
  ['no id, and everything under it', 'result:\n  date: 2026-08-23\n  score: 8:42\n  snapshot:\n    for time:\n      - 21 Thruster'],
  ['a snapshot kept word for word', `${day}\n\nsnapshot:\n  # Fran\n\n  21-15-9:\n     - Thruster  // light\n     - Pull-Up`],
  ['two notes', `${day}\nnotes: "one"\nnote: two`],
  ['loads', `${day}\n\nloads:\n  - Thruster @ 95lb\n  - Dumbbell Row @ 2x24kg`],
  ['loads that change between rounds', `${day}\n\nloads:\n  - Deadlift @ 135lb, 155lb, 185lb\n\n${deadlifts}`],
  ['a rest for all the sets', `${day}\n\nrests: 2min\n\nsnapshot:\n  rest between sets\n  - 5x5 Back Squat\n  - 3x10 Curl`],
  ['a rest for one of the lines', `${day}\n\nrests: 90s\n  - Back Squat: 3min\n\nsnapshot:\n  rest between sets\n  - 5x5 Back Squat\n  - 3x10 Curl`],
  ['a rest inside a range', `${day}\n\nrests:\n  - Back Squat: 2:30\n\nsnapshot:\n  - 5x5 Back Squat, rest 2-3min`],
  ['refused: a rest with no length', `${day}\n\nrests: a while`],
  ['a pick for every round', `${day}\n\nchoices:\n  - Run or Row: Row\n\nsnapshot:\n  3 rounds:\n    - 400m Run or Row`],
  ['a pick that changes between rounds', `${day}\n\nchoices:\n  - Run or Row or Bike: Row, ?, Bike\n\nsnapshot:\n  3 rounds:\n    - 400m Run or Row or Bike`],
  ['a pick for each of two lines', `${day}\n\nchoices:\n  - Run or Row: Run\n  - Run or Row: Row\n\nsnapshot:\n  - 800m Run or Row\n  - 10 Burpee\n  - 800m Run or Row`],
  ['refused: a pick of nothing', `${day}\n\nchoices:\n  - Run or Row`],
  ['a load over the one prescribed', `${day}\n\nloads:\n  - Deadlift @ 135lb\n\n${deadlifts}`],
  ['a load over a height', `${day}\n\nloads:\n  - Wall Ball @ 6kg to 9ft\n\nsnapshot:\n  for time:\n    - 50 Wall Ball @ 9kg to 10ft`],
  ['a division', `${day}\ndivision: women\n\nsnapshot:\n  for time:\n    - 21 Thruster @ 95lb\n\n  variants:\n    women:\n      thruster: 65lb`],
  ['paused', `${day}\npaused: 1:30`],
  ['wdl', `${day}\nwdl: 0.2`],
  ['times', `${day}\n\ntimes:\n  - 400m Run in 1:30\n  - rest in 0:20`],
  ['times in rounds', `${day}\n\ntimes:\n  round 1 of 2:\n    - 21 Thrusters in 1:35\n  round 2 of 2:\n    - 15 Thrusters in 1:04:19`],
  ['times in rounds inside rounds', `${day}\n\ntimes:\n  round 1:\n    set 1 of 2:\n      - 5 Squats in 0:20\n    attempt 2:\n      - 5 Squats in 0:25`],
  ['times shared across a round', `${day}\n\ntimes:\n  together in 4:16:\n    round 1 of 2:\n      - 21 Pull-Ups\n    round 2 of 2:\n      - 15 Thrusters\n  round 2 of 2:\n    - 15 Pull-Ups in 0:40`],
  ['times shared, with estimates', `${day}\n\ntimes:\n  round 1 of 2:\n    together in 1:55:\n      - 21 Thrusters, about 1:10\n      - 21 Pull-Ups, about 0:45\n  round 2 of 2:\n    - 15 Thrusters in 1:02`],
  ['times unfinished and skipped', `${day}\n\ntimes:\n  - 9 Thrusters in 0:40, skipped\n  - 9 Pull-Ups in 0:07, unfinished`],
  ['times skipped, with no time and under a shared one', `${day}\n\ntimes:\n  together in 1:30:\n    round 1 of 3:\n      - 10 Dips\n    round 2 of 3:\n      - 10 Dips, skipped\n    round 3 of 3:\n      - 10 Dips\n  - 15 Pull-Ups, skipped`],
  ['refused: a time with no amount', `${day}\n\ntimes:\n  - 9 Thrusters`],
  ['refused: a load with no weight', `${day}\n\nloads:\n  - Thruster`],
  ['refused: a load that is no weight', `${day}\n\nloads:\n  - Deadlift @ very heavy\n\n${deadlifts}`],
  ['refused: an unknown field', `${day}\nmood: fine`],
  ['refused: another way to write the day', 'result: crossfit:fran\ndate: 23/08/2026'],
  ['refused: nothing says what it is of', 'date: 2026-08-23'],
];

export const records = (): Text[] => [
  ...goals.map(([name, src]) => ({ key: `goals :: ${name}`, src, is: 'goals' as const })),
  ...programs.map(([name, src]) => ({ key: `program :: ${name}`, src, is: 'program' as const })),
  ...results.map(([name, src]) => ({ key: `result :: ${name}`, src, is: 'result' as const })),
];
