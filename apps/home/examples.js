/**
 * The workouts on the front page: what its buttons run, what its box starts with, and
 * what `scripts/home-shots.mjs` photographs. Written for this page, so nobody else's
 * workout is used to promote it. `packages/core/test/home.test.ts` reads each one.
 */
export const EXAMPLES = [
  { id: 'time', kind: 'For time', source: `# Lunch Rush

4 rounds for time, cap 20min:
  - 400m Run
  - 15 Wall Balls @ 20lb
  - 12 Toes-to-Bar
  - 9 Power Cleans @ 135lb` },
  { id: 'race', kind: 'Station race', source: `# Six Doors

for time:
  - 1km Run
  - 50m Sled Push
  - 1km Run
  - 1000m Row
  - 1km Run
  - 200m Farmers Carry @ 2x24kg
  - 1km Run
  - 60 Wall Balls @ 6kg` },
  { id: 'amrap', kind: 'AMRAP', source: `# Front Porch

AMRAP 12min:
  - 10 Kettlebell Swings @ 53lb
  - 8 Goblet Squats @ 53lb
  - 6 Burpees` },
  { id: 'lift', kind: 'Lift, then sprint', source: `# Heavy, Then Fast

5x5 Back Squat @ 225lb, rest 3min

21-15-9 for time:
  - Thrusters @ 95lb
  - Pull-Ups` },
];

export const example = (id) => EXAMPLES.find((e) => e.id === id).source;

/**
 * The board with this workout on it. `try` has the board show Start without asking for
 * weights first (`firstLook` in board.js): a first look shouldn't open on a form.
 */
export const boardLink = (source) => `/apps/display/?try#${encodeURIComponent(source.trimEnd())}`;
/** The builder with this workout in it. */
export const builderLink = (source) => `/apps/builder/#${encodeURIComponent(source.trimEnd())}`;
