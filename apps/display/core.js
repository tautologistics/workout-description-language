/** What `measure.js` and `watch.js` need of the core, in one piece. A test hands them the source instead. */
export { choiceLines, choicesOf, pickAt, picksOf, withPicks } from '../../build/web/core/choices.js';
export { loadsLines } from '../../build/web/core/loads.js';
export { parse } from '../../build/web/core/parse.js';
export { clockText, declaredScore, formatResult, loadsOf, parseResult } from '../../build/web/core/result.js';
export { giveRests, isOpen, readRest, restPlaces } from '../../build/web/core/rests.js';
export { run } from '../../build/web/core/run.js';
export { compile } from '../../build/web/core/timeline.js';
export { formatTarget } from '../../build/web/core/units.js';
export { divisions, resolve } from '../../build/web/core/variants.js';
export { WDL_VERSION } from '../../build/web/core/version.js';
export { compose, fields, movementKey } from '../../build/web/core/weights.js';
