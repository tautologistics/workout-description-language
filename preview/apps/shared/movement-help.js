/**
 * The movement editor's help text — one short explanation per field, keyed by
 * the field's name. Rendered by `movement-editor.js` behind each "?" button.
 *
 * **The source is docs/context/topics/movement-vocabulary.md.** This file is
 * the editor's copy of it: when the meaning of a field changes, change the doc
 * first and then this text, so the two cannot drift. A test
 * (packages/core/test/movement-help.test.ts) checks that every help key the
 * editor uses has an entry here.
 */
export const MOVEMENT_HELP = {
  force: 'The direction of effort: push, pull or static (held). Advisory, used for filtering.',
  mechanic: 'Compound moves several joints (squat, row); isolation moves one (curl, leg extension).',
  load: 'How a bare load on a line is read. Per-implement is each hand or each bell (2x24kg is a pair of 24kg). Total is the whole weight, however many implements there are. A bare 24kg is never doubled by a counting mode.',
  defaultLaterality: 'The counting mode used when a line says nothing, for example 14 DB Curl with no (each arm). It must be one of the counting modes ticked; picking one ticks it for you.',
  lateralityAxis: 'Only for per-side counts: the word in (each arm). One of arm, leg, side, hand or direction. Leave it unset for a movement counted both. It unlocks when per-side is ticked.',
  implements: 'How many implements one rep uses: 2 for a pair of dumbbells or kettlebells, 1 for a single bell or a barbell. Pairs with Load.',
  laterality: 'The ways a line may count this movement. Both: both limbs work together, so 14 DB Curl is 14 reps. Split: the 14 is shared across the sides, 7 each. Per-side: 14 on each side, written (each arm), 28 performed. Tick every mode the movement admits; the default is chosen separately.',
  measures: 'The units this movement can be measured in besides reps: distance, calories, or both (an erg is normally both).',
  aliases: 'Other names this movement answers to. Store the full word, not an abbreviation: db, bb and kb expand on what the user types but not on stored aliases. Case, hyphens and plurals already fold away, so do not add them.',
  equipment: 'What the movement needs: the equipment vocabulary, or a new term if the implement is not listed.',
  pattern: 'The movement pattern, for push-against-pull balance analysis only. The frame of reference is the torso, not the floor: horizontal push is away from the torso, vertical push is along the trunk line. A bench press and a floor press are both horizontal push. Lunges, step-ups and split squats are squat.',
  related: 'Ids of movements worth suggesting alongside this one. Not an alias: they are different movements.',
  sameAs: 'Ids in the merged corpus that are the same movement under another name.',
  musclesPrimary: 'The muscles that do most of the work. From the fixed muscle list; a name outside it is a typo.',
  musclesSecondary: 'The muscles that assist. From the fixed muscle list; a name outside it is a typo.',
};
