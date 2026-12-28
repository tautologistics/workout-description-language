/**
 * Lines people actually write, from outside the CrossFit and Hyrox canon.
 *
 * `corpus.test.ts` is 190 benchmark workouts, transcribed into WDL by someone who
 * knew the language, so it cannot say how an ordinary training log reads. These
 * were collected on 2026-12-26 from lifting, running, rowing, swimming, kettlebell
 * and bodyweight plans, and each is kept as its page writes it. Three things were
 * normalised, because they are layout rather than notation: list and superset tags
 * (`A1`, `Day 2:`), a colon or table cell between the name and the numbers, and a
 * movement the page names once above a group, which is put back on the line.
 *
 * Every line is one of four kinds, and the suite holds each to its claim, so a line
 * that starts or stops reading is a diff rather than a surprise:
 *
 *   reads     the canonical text it is read as
 *   reversed  the same, for a line that puts the amount after the movement. Kept
 *             apart because it is the larger group and a rule of its own (DEC-041)
 *   rest      the same, for a line that carries the rest between its sets (DEC-042)
 *   unread    not read, and why
 */
import { describe, it, eq, ok } from './lib.ts';
import { parse } from '../src/parse.ts';
import { format } from '../src/format.ts';
import { validate } from '../src/validate.ts';
import { canonicalRegistry } from '../src/registry.ts';
import type { Step } from '../src/ast.ts';

interface Everyday { line: string; reads?: string; reversed?: string; rest?: string; unread?: string }

const LINES: { from: string; lines: Everyday[] }[] = [
  { from: 'https://oren.github.io/strength-training/ppl', lines: [
    { line: 'Bench press 5x5', reversed: '5 Bench presses x5' },
    { line: '3x8-12 incline dumbbell press', reads: '8-12 incline dumbbell presses x3' },
    { line: 'Overhead press 5x5', reversed: '5 Overhead presses x5' },
    { line: 'Triceps pushdowns 3x8-12', reversed: '8-12 Triceps pushdowns x3' },
    { line: 'lateral raises 3x15-20', reversed: '15-20 lateral raises x3' },
    { line: 'Deadlifts 3x5', reversed: '5 Deadlifts x3' },
    { line: 'Barbell rows 4x5', reversed: '5 Barbell rows x4' },
    { line: 'Pullups 3x8-12', reversed: '8-12 Pullups x3' },
    { line: 'Face pulls 5x15-20', reversed: '15-20 Face pulls x5' },
    { line: 'Hammer curls 4x8-12', reversed: '8-12 Hammer curls x4' },
    { line: 'Back Squats 3x5', reversed: '5 Back Squats x3' },
    { line: 'Romanian Deadlift 3x8-12', reversed: '8-12 Romanian Deadlifts x3' },
    { line: 'Calf Raises 5x15', reversed: '15 Calf Raises x5' },
  ] },
  { from: 'https://liftvault.com/programs/strength/reddit-ppl/', lines: [
    { line: 'Deadlift 1×5+', reversed: '5+ Deadlifts x1' },
    { line: 'Rows 3×8-12', reversed: '8-12 Rows x3' },
    { line: 'Bench Press 4×5, 1×5+', unread: 'two set schemes on one line; the first is named by the warning' },
    { line: 'Incline DB Press 3×8-12', reversed: '8-12 Incline DB Presses x3' },
    { line: 'Leg Curls 3×8-12', reversed: '8-12 Leg Curls x3' },
    { line: 'Calf Raises 5×8-12', reversed: '8-12 Calf Raises x5' },
  ] },
  { from: 'https://muscleevo.net/full-body-dumbbell-workout/', lines: [
    { line: 'Push-Ups 3 sets x 20-30 reps', reversed: '20-30 Push-Ups x3' },
    { line: 'Single-Arm Dumbbell Row 3 sets x 8-12 reps', reversed: '8-12 Single-Arm Dumbbell Rows x3' },
    { line: 'Bulgarian Split Squat 3 sets x 10-15 reps', reversed: '10-15 Bulgarian Split Squats x3' },
    { line: 'Dumbbell Hammer Curl 2 sets x 10-15 reps', reversed: '10-15 Dumbbell Hammer Curls x2' },
    { line: 'Lateral Raise 3 sets x 15-20 reps', reversed: '15-20 Lateral Raises x3' },
  ] },
  { from: 'https://mainemaritime.edu/student-life/wp-content/uploads/sites/5/2020/05/NSO-RPT-Summer-Training-Plan.pdf', lines: [
    { line: 'Bodyweight Jump Squats 4x5', reversed: '5 Bodyweight Jump Squats x4' },
    { line: 'Cable/Band One-Arm Row 4x12ea arm', unread: '`ea` stapled to the count' },
    { line: 'DB Goblet Squat 4x10', reversed: '10 DB Goblet Squats x4' },
    { line: 'Bodyweight Hip Bridge Hold 4x30 sec', reversed: '30s Bodyweight Hip Bridge Hold x4' },
    { line: 'Flutter Kicks 3x30 sec', reversed: '30s Flutter Kicks x3' },
    { line: 'Leg Raises 3x10', reversed: '10 Leg Raises x3' },
    { line: 'Jumping Jacks 3x90 sec', reversed: '1min30s Jumping Jacks x3' },
    { line: 'Jump Lunges 4x6ea', unread: 'a bare `ea` does not say each what' },
    { line: 'DB Front Foot Elevated Split Squat 4x6ea leg', unread: '`ea` stapled to the count' },
    { line: 'Side Plank 3x30 sec ea', unread: 'a bare `ea` does not say each what' },
    { line: 'Mountain Climbers 4x30 sec', reversed: '30s Mountain Climbers x4' },
    { line: 'Walking Lunge 4x60 sec', reversed: '1min Walking Lunge x4' },
    { line: 'Jump Rope 4x90sec', reversed: '1min30s Jump Rope x4' },
  ] },
  { from: 'https://redditbwf.github.io/wiki/recommended_routine.html', lines: [
    { line: '5-10 Squat Sky Reaches', reads: '5-10 Squat Sky Reaches' },
    { line: '30s Deadbugs', reads: '30s Deadbugs' },
    { line: '30s Support Hold', reads: '30s Support Hold' },
    { line: '10 Arch Hangs', reads: '10 Arch Hangs' },
    { line: '3x5-8 Pull-up progression', reads: '5-8 Pull-up progressions x3' },
    { line: '3x5-8 Dip progression', reads: '5-8 Dip progressions x3' },
    { line: '3x8-12 Anti-Extension progression', reads: '8-12 Anti-Extension progressions x3' },
  ] },
  { from: 'https://concept2.com/training/plans/2k-erg-test-4-week', lines: [
    { line: '2000m row', reads: '2000m row' },
    { line: '4 x 500m row', reads: '500m row x4' },
    { line: '4 x 500m row, 2 min rest', rest: '500m row x4, rest 2min' },
    { line: '6 x 2 minutes row, 1 min rest', rest: '2min row x6, rest 1min' },
    { line: '3 x 1000m row, 3 min rest', rest: '1000m row x3, rest 3min' },
    { line: '4 x 4 minutes row, 2 min rest', rest: '4min row x4, rest 2min' },
  ] },
  { from: 'https://www.britishrowing.org/wp-content/uploads/2016/10/BR_Go_Row_A4_Beginners_Training_Plan_P3.pdf', lines: [
    { line: '1 min row at low intensity', reads: '1min row at low intensity' },
    { line: '5 min row', reads: '5min row' },
    { line: '500m row', reads: '500m row' },
  ] },
  { from: 'https://rec.virginia.edu/system/files/swim-workout-week4-Beginner.pdf', lines: [
    { line: '4 x 50yd Freestyle Swim', reads: '50yd Freestyle Swim x4' },
    { line: '5 x 50yd Freestyle Pull with a pull buoy', reads: '50yd Freestyle Pull with a pull buoy x5' },
    { line: '6 x 25yd Breaststroke Swim', reads: '25yd Breaststroke Swim x6' },
    { line: '8 x 25yd Freestyle DPS, rest 0:15', rest: '25yd Freestyle DPS x8, rest 15s' },
  ] },
  { from: 'https://swimswam.com/swim-workouts-for-beginners/', lines: [
    { line: '16×50 freestyle swim', unread: 'no unit, so 50 reads as reps; a pool means its own length' },
    { line: '10×25 freestyle', unread: 'no unit, so 25 reads as reps; a pool means its own length' },
    { line: '100m swim easy', reads: '100m swim easy' },
  ] },
  { from: 'https://www.active.com/running/articles/expert-5k-training-plan-5-weeks', lines: [
    { line: '4 miles easy run', reads: '4mi easy run' },
    { line: '4 x 20-second strides', reads: '20s strides x4' },
    { line: '6 x 400m run', reads: '400m run x6' },
    { line: '2-min jog', reads: '2min jog' },
    { line: '90-second jog', reads: '1min30s jog' },
  ] },
  { from: 'https://www.utoledo.edu/med/wellness/docs/couch-to-5k-training-plan.pdf', lines: [
    { line: '5 min brisk warm-up walk', reads: '5min brisk warm-up walk' },
    { line: '60 s jog', reads: '1min jog' },
    { line: '90 s walk', reads: '1min30s walk' },
    { line: 'jog 90 s', reversed: '1min30s jog' },
    { line: 'walk 2.5 min', reversed: '2min30s walk' },
    { line: 'jog 5 min', reversed: '5min jog' },
    { line: 'jog 2 miles', reversed: '2mi jog' },
  ] },
  { from: 'https://thefitness.wiki/5-3-1-primer/', lines: [
    { line: '5 reps at 65%', unread: '`at` for `@`, and no movement on the line' },
    { line: '5 sets of 5 reps at 65%', unread: '`at` for `@`, and no movement on the line' },
    { line: '5 sets of 10 reps', unread: 'no movement on the line' },
    { line: '1 set of 15-20 reps', unread: 'no movement on the line' },
  ] },
  { from: 'https://jimwendler.com/blogs/jimwendler-com/101077382-boring-but-big', lines: [
    { line: 'Press, 5 sets x 10 reps', reversed: '10 Presses x5' },
    { line: 'Deadlift, 5 sets x 10 reps', reversed: '10 Deadlifts x5' },
    { line: 'Lat work, 5 sets x 10 reps', reversed: '10 Lat works x5' },
  ] },
  { from: 'https://www.mcconnell.af.mil/Portals/27/Bodyweight-Only%20At-Home%20Routine%202.0.pdf', lines: [
    { line: 'Supermans x 10 reps', reversed: '10 Supermans' },
    { line: 'Inch Worms x 5', unread: 'a trailing `x5` is five sets (Chris, 2026-09-03); here it meant reps' },
    { line: 'Iron Cross x 8 each side', unread: 'a trailing `x8` is eight sets (Chris, 2026-09-03); here it meant reps' },
    { line: 'Standard Pushups 3 sets x 15 reps', reversed: '15 Standard Pushups x3' },
    { line: 'Squats 3 sets x 10 reps', reversed: '10 Squats x3' },
    { line: 'Standard Lunges w/ Towel 3 sets x 10 each side', unread: 'the slash of `w/` reads as `or`' },
  ] },
  { from: 'https://www.yahoo.com/lifestyle/only-kettlebell-workout-3-circuits-132813527.html', lines: [
    { line: '3 sets of 10–12 reps Goblet squat', reads: '10-12 Goblet squats x3' },
    { line: '3 sets of 10–12 reps per side Bulgarian split squat', reads: '10-12 Bulgarian split squats (each side) x3' },
    { line: '3 sets of 15–20 reps Swings', reads: '15-20 Swings x3' },
  ] },
];

const UNREAD_TODAY: string[] = [
  '5 Bench Presses x4, 1×5+',
  'Cable or Band One-Arm Row 4x12ea arm',
  'Jump Lunges 4x6ea',
  'DB Front Foot Elevated Split Squat 4x6ea leg',
  'Side Plank 3x30 sec ea',
  '50 freestyle swims x16',
  '25 freestyles x10',
  '5 ats 65%',
  '5 ats 65% x5',
  '10 reps x5',
  '15-20 reps x1',
  'Inch Worms x5',
  'Iron Cross (each side) x8',
  'Standard Lunges w or 3x10 (each side) Towels',
];

const read = (line: string) => {
  const { workout, errors } = parse(`- ${line}`);
  const found = validate(workout, { corpus: canonicalRegistry() });
  return {
    errors, step: workout.body[0] as Step, text: format(workout).trim().replace(/^- /, ''),
    codes: found.map((d) => d.code),
  };
};

const all = LINES.flatMap((s) => s.lines);
const count = (kind: keyof Everyday) => all.filter((l) => l[kind] !== undefined).length;

describe(`everyday lines: ${all.length - count('unread')} read, ${count('reversed')} of them movement first, of ${all.length}`, () => {
  for (const l of all) {
    it(l.line, () => {
      const got = read(l.line);
      if (l.unread === undefined) {
        eq(got.errors, [], 'errors');
        eq(got.text, l.reads ?? l.reversed ?? l.rest, 'reads as');
        ok(got.step.quantity.kind !== 'open', 'the amount is read');
        eq(got.step.rest !== undefined, l.rest !== undefined, 'the rest between sets is read');
        eq(got.codes.includes('unrecognized-text'), false, 'nothing else is left over');
      }
    });
  }

  it('the lines listed as unread are still not read as meant', () => {
    // Pinned as their present reading, so that teaching one of them something fails here.
    eq(all.filter((l) => l.unread !== undefined).map((l) => read(l.line).text), UNREAD_TODAY);
  });
});
