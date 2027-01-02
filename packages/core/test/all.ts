/**
 * Entry point: every check, one summary. Run with `npm test`.
 *
 * The node entry comes first because it is what hands the core its data. Nothing
 * under src/ reads a file, so without this the first test to consult the
 * movement registry throws.
 */
import '../node.ts';
import './portable.test.ts';
import './units.test.ts';
import './fold.test.ts';
import './lines.test.ts';
import './headers.test.ts';
import './rest-lines.test.ts';
import './tabata.test.ts';
import './semantics.test.ts';
import './per-round-units.test.ts';
import './rep-runs.test.ts';
import './set-counts.test.ts';
import './corpus.test.ts';
import './corpus2.test.ts';
import './everyday.test.ts';
import './timeline.test.ts';
import './cycles.test.ts';
import './alternatives.test.ts';
import './run.test.ts';
import './board-stats.test.ts';
import './session.test.ts';
import './watch.test.ts';
import './watch-build.test.ts';
import './glance.test.ts';
import './weights.test.ts';
import './loads.test.ts';
import './rests.test.ts';
import './choices.test.ts';
import './edit.test.ts';
import './line-numbers.test.ts';
import './accepted.test.ts';
import './errors.test.ts';
import './validate.test.ts';
import './variants.test.ts';
import './truth.test.ts';
import './golden.test.ts';
import './workouts-canonical.test.ts';
import './vocabulary.test.ts';
import './versions.test.ts';
import './grammar.test.ts';
import './block-affordances.test.ts';
import './interop.test.ts';
import './export.test.ts';
import './connect.test.ts';
import './muscles.test.ts';
import './goals.test.ts';
import './generate.test.ts';
import './program.test.ts';
import './result.test.ts';
import './estimate.test.ts';
import './skip.test.ts';
import './set-fragments.test.ts';
import './add-line.test.ts';
import './edit-history.test.ts';
// Awaited, so it runs after the imports: it stands in for the browser's globals.
await import('./listing.test.ts');
await import('./workout-lists.test.ts');
await import('./library-load.test.ts');
await import('./library-dump.test.ts');
await import('./org-save.test.ts');
import './movement-help.test.ts';
import './movement-layers.test.ts';
import './workout-parts.test.ts';
// Awaited, so it runs after the imports: it stands in for the browser's globals,
// and two files that await while imported would swap them under each other.
await import('./describe.test.ts');
await import('./browse.test.ts');
await import('./sessions.test.ts');
await import('./awake.test.ts');
await import('./countdown.test.ts');
await import('./home.test.ts');
await import('./press.test.ts');
await import('./copy-link.test.ts');
import { report } from './lib.ts';
process.exit(report());
