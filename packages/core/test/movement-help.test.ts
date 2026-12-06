/**
 * The movement editor's help text (ME2): every help key the editor passes to
 * `field()` / `group()` has an entry in apps/shared/movement-help.js, and every
 * entry is used and non-empty. App-side, no DOM.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, ok, eq } from './lib.ts';
// @ts-ignore — plain ESM shared with the browser
import { MOVEMENT_HELP } from '../../../apps/shared/movement-help.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const src = readFileSync(join(root, 'apps/shared/movement-editor.js'), 'utf8');
// The last argument of each `field(` / `group(` call in the form: `, 'key')`.
const used = [...src.matchAll(/(?:field|group)\('[^']+', controls\.\w+, (?:null|'[^']*'), '(\w+)'\)/g)].map((m) => m[1]);

describe('movement editor help text (ME2)', () => {
  it('the editor passes a help key to the fields it explains', () => {
    ok(used.length >= 15, `found ${used.length} help keys`);
  });
  it('every help key the editor uses has an entry', () => {
    for (const k of used) ok(typeof MOVEMENT_HELP[k] === 'string' && MOVEMENT_HELP[k].length > 20, `no help for ${k}`);
  });
  it('every entry is used by the editor', () => {
    eq(Object.keys(MOVEMENT_HELP).sort(), [...new Set(used)].sort());
  });
});
