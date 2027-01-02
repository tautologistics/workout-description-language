#!/usr/bin/env node
/**
 * Store what the browse page filters by, format and movements, beside each library workout
 * in the database (DEC-087). A save in the builder and `make workouts:load` store it too, so
 * this is for the workouts from before that, and for all of them after `describe()` in the
 * core or a movement's name changes (`FACTS_VERSION`).
 *
 *   make workouts:describe ARGS=--dry-run   # say which ones would change, and to what
 *   make workouts:describe
 *
 * **Movements are named by the registry's files.** Where one was added or renamed in the movement
 * editor, `make movements:dump` and `make registry` come first, or this stores the name as typed.
 *
 * It writes the one column `facts` and nothing else, and only where that says something else
 * than the text does, so it can be run again at any time. Where the text and the facts come
 * from different moments, `apps/shared/facts.js` takes the facts as none.
 *
 * **Library workouts only.** A write makes a row the last one edited, and people's own lists are
 * in that order. The page shows no one else's yet.
 *
 * **Target**: `--api <base>` or `WDL_PB_URL`, default `http://localhost:8081`, signed in as
 * for `make workouts:load`.
 */
import { describe } from '../packages/core/node.ts';
import { factsFor, sameFacts } from '../apps/shared/facts.js';
import { LIBRARIES } from '../apps/shared/libraries.js';
import { database } from './lib/database.mjs';

const args = process.argv.slice(2);
const DRY_RUN = args.includes('--dry-run');
const api = args.indexOf('--api');
const BASE = ((api >= 0 && args[api + 1]) || process.env.WDL_PB_URL || 'http://localhost:8081').replace(/\/+$/, '');

async function main() {
  const db = await database(BASE, 'workouts:describe');
  const filter = `(${LIBRARIES.map((l) => `owner="${l.id}"`).join(' || ')}) && deleted = null`;
  const rows = await db.rows({ filter });
  console.log(`workouts:describe: ${rows.length} library workout(s) at ${BASE}${DRY_RUN ? '  (dry run: no writes)' : ''}`);
  if (rows.length && !rows.some((r) => 'facts' in r)) {
    throw new Error('this database has no place for facts yet. Run the Deploy workflow with "database" ticked first (deploy/README.md, section 11).');
  }
  let changed = 0;
  for (const row of rows) {
    const facts = factsFor(row.source, describe);
    if (sameFacts(facts, row.facts)) continue;
    changed++;
    if (DRY_RUN) console.log(`  ${row.wdlId}: ${facts ? `${facts.format}, ${facts.moves.map((line) => line.join(' or ')).join(', ')}` : 'none'}`);
    else await db.change(row.id, { facts });
  }
  console.log(`${DRY_RUN ? 'would be: ' : 'done: '}${changed} changed, ${rows.length - changed} unchanged`);
}

main().catch((e) => {
  console.error(`\nworkouts:describe: ${e.message}`);
  process.exit(1);
});
