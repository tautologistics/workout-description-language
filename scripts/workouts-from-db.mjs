#!/usr/bin/env node
/**
 * Copy the library workouts on the site back into their `.wdl` files (DEC-052):
 * the way back from `scripts/workouts-to-db.mjs`. An admin can save over an
 * organization's workout in the builder (DEC-048), and a load makes the database
 * match the files, so run this before a load and those edits are in the files.
 *
 *   make workouts:dump                                               # the libraries in this repo
 *   make workouts:dump ARGS="--to <folder> --library breakfast-club" # one kept outside it
 *   make workouts:dump ARGS="… --dry-run"                            # say what would change, write nothing
 *
 * **What it does to each file** (`plan()`):
 *   - changed on the site only: takes the site's text;
 *   - changed in the file only: leaves it for the next load;
 *   - changed in both: takes the site's, and keeps yours beside it as `<name>.wdl.old`;
 *   - renamed on the site: the file is renamed, if it was named after its ID;
 *   - only on the site: a new file, `<slug>.wdl`;
 *   - gone from the site: the file becomes `<name>.wdl.old`, so a load can't bring
 *     the workout back;
 *   - only in the folder and never loaded from here: left alone and listed, because
 *     it may be new, or gone or renamed on the site since before there was a note.
 * So an edit made in a file is never lost. A load doesn't read `.old` files.
 *
 * Which side changed comes from the note that each load and dump leaves in the folder
 * (`.wdl-synced.json`, per database). With no note, a file that differs counts as
 * changed in both.
 *
 * **It can't put an outside library in this repo** (DEC-047). Without `--to` it
 * skips the accounts marked `outsideRepo` in `apps/shared/libraries.js`, and `--to`
 * refuses a folder inside any checkout of this repo.
 *
 * In this repo the git diff is the review, as with `make movements:dump`, and
 * `fixtures/workouts.json` is rewritten to match the files.
 *
 * **Target**: `--api <base>` or `WDL_PB_URL`, default `http://localhost:8081`.
 * It reads what any visitor can, so it needs no sign-in, and a workout that was
 * hidden or removed counts as gone. The database is never written to.
 */
import { existsSync, mkdirSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIBRARIES } from '../apps/shared/libraries.js';
import { baseSlug, slugOfIdValue, writeIdLine } from '../apps/shared/workout-id.js';
import {
  LIB_DIR, hash, ownerId, readFolder, readSynced, regenerateFixtures, unique, writeSynced,
} from './lib/workout-files.mjs';

let BASE = 'http://localhost:8081';

/**
 * What to do with one library's files.
 *
 * @param files  `readFolder()`'s rows
 * @param live   the site's rows, `{ id, wdlId, source }`
 * @param synced `readSynced()`'s note
 * @returns `steps`, one per workout: `{ what, file, to?, aside?, source?, noNote? }`, and the
 *   `note` to leave once they are done.
 */
export function plan(files, live, synced) {
  const byName = new Map(files.map((f) => [f.file, f]));
  const byWdlId = new Map(files.map((f) => [f.wdlId, f]));
  const noteOfFile = new Map(Object.values(synced).map((n) => [n.file, n]));

  // A row's file: the one it was in last time, which survives a rename, else the one with its ID.
  const fileOf = new Map();
  const claimed = new Set();
  const claim = (row, f) => { if (f && !claimed.has(f)) { fileOf.set(row.id, f); claimed.add(f); } };
  for (const row of live) claim(row, byName.get(synced[row.id]?.file));
  for (const row of live) if (!fileOf.has(row.id)) claim(row, byWdlId.get(row.wdlId));

  const steps = [];
  const note = {};
  const names = new Set(files.map((f) => f.file.toLowerCase()));
  const toName = []; // settled last, once every name that is given up is known

  for (const row of live) {
    const slug = slugOfIdValue(row.wdlId);
    const f = fileOf.get(row.id);
    if (!f) { toName.push({ row, slug, step: { what: 'added', source: row.source } }); continue; }

    const was = (synced[row.id] ?? noteOfFile.get(f.file))?.hash;
    const now = hash(row.source);
    let step;
    if (hash(f.source) === now) step = { what: 'unchanged', file: f.file };
    else if (was === now) step = { what: 'yours', file: f.file };
    else if (was === hash(f.source)) step = { what: 'updated', file: f.file, source: row.source };
    else step = { what: 'both', file: f.file, source: row.source, aside: true, noNote: was === undefined };

    const own = slugOfIdValue(f.wdlId);
    if (step.source !== undefined && own !== slug && f.file === `${own}.wdl`) {
      names.delete(f.file.toLowerCase());
      toName.push({ row, slug, step });
      continue;
    }
    steps.push(step);
    note[row.id] = { file: f.file, hash: now }; // for 'yours' that is what it was before, too
  }

  for (const f of files) {
    if (claimed.has(f)) continue;
    if (noteOfFile.has(f.file)) { names.delete(f.file.toLowerCase()); steps.push({ what: 'gone', file: f.file, aside: true }); }
    else steps.push({ what: 'filesOnly', file: f.file });
  }

  for (const { row, slug, step } of toName) {
    let to = `${slug}.wdl`;
    for (let n = 2; names.has(to); n++) to = `${slug}-${n}.wdl`;
    names.add(to);
    steps.push(step.file ? { ...step, to } : { ...step, file: to });
    note[row.id] = { file: to, hash: hash(row.source) };
  }
  return { steps, note };
}

/** Do the steps in `dir`. Every old name is given up before any new one is taken. */
function apply(dir, steps) {
  for (const s of steps) {
    const path = join(dir, s.file);
    if (s.aside) {
      let old = `${path}.old`;
      for (let n = 2; existsSync(old); n++) old = `${path}.old${n}`;
      renameSync(path, old);
      s.kept = basename(old);
    } else if (s.to) unlinkSync(path);
  }
  for (const s of steps) if (s.source !== undefined) writeFileSync(join(dir, s.to ?? s.file), s.source);
}

// --- the site ----------------------------------------------------------------

/** `handle`'s workouts as any visitor sees them. */
async function fetchLive(handle) {
  const filter = `owner="${ownerId(handle)}" && visibility="public" && deleted = null`;
  const rows = [];
  for (let page = 1; ; page++) {
    const q = new URLSearchParams({ filter, sort: 'wdlId', perPage: '500', page: String(page) });
    const res = await fetch(`${BASE}/api/collections/workouts/records?${q}`);
    const env = await res.json().catch(() => ({}));
    if (!res.ok || !Array.isArray(env.items)) throw new Error(`could not read ${BASE}: ${res.status} ${env.message || res.statusText}`);
    rows.push(...env.items);
    if (page >= (env.totalPages ?? 1)) break;
  }
  const seen = new Set();
  return rows.map((r) => {
    // The ID column is what a load looks a row up by, so it wins over the text's own `@id`.
    const wdlId = `${handle}:${slugOfIdValue(r.wdlId) || baseSlug(r.source)}`;
    if (seen.has(wdlId)) throw new Error(`two workouts on the site have the ID ${wdlId}: remove or rename one there first`);
    seen.add(wdlId);
    return { id: r.id, wdlId, source: writeIdLine(String(r.source ?? '').replace(/\n*$/, '\n'), wdlId) };
  });
}

// --- which folders -------------------------------------------------------------

/** The libraries to dump and where, `[{ handle, dir }]`. */
function targets(to, handle) {
  if ((to === undefined) !== (handle === undefined)) throw new Error('--to <folder> and --library <handle> go together');
  if (to === undefined) {
    return LIBRARIES.filter((l) => !l.outsideRepo).map((l) => ({ handle: l.handle, dir: join(process.cwd(), LIB_DIR, l.handle) }));
  }
  ownerId(handle);
  if (!to || !existsSync(to)) throw new Error(`no folder at ${to || '(nothing given)'}: make it first`);
  const dir = realpathSync(resolve(to));
  for (let up = dir; ; up = dirname(up)) {
    if (existsSync(join(up, 'scripts/workouts-to-db.mjs'))) {
      throw new Error(`${dir} is inside this repo, which is public. --to is for a folder outside it`);
    }
    if (up === dirname(up)) return [{ handle, dir }];
  }
}

// --- entry point ---------------------------------------------------------

const SAYS = {
  updated: ['updated', () => ''],
  both: ['replaced', (s) => `${s.noNote ? 'differs, and no earlier load or dump here says which is newer' : 'changed here and on the site'}; yours is ${s.kept ? `in ${s.kept}` : 'kept beside it as .old'}`],
  added: ['added', () => 'only on the site'],
  gone: ['removed', (s) => `no longer on the site; ${s.kept ? `now ${s.kept}` : 'kept as .old'}`],
  yours: ['left', () => 'changed here only; the next load puts it on the site'],
  filesOnly: ['left', () => 'not on the site; the next load adds it. If you removed or renamed it there, delete this file'],
};

async function main() {
  const args = process.argv.slice(2);
  const flag = (name) => (args.includes(name) ? (args[args.indexOf(name) + 1] ?? '') : undefined);
  const dryRun = args.includes('--dry-run');
  const outside = flag('--to') !== undefined;
  const todo = targets(flag('--to'), flag('--library'));
  BASE = (flag('--api') ?? process.env.WDL_PB_URL ?? BASE).replace(/\/+$/, '');
  console.log(`workouts:dump: ${BASE} -> ${outside ? todo[0].dir : `${LIB_DIR}/`}${dryRun ? '  (dry run: no writes)' : ''}`);

  // Everything is read and planned before anything is written.
  const plans = [];
  for (const { handle, dir } of todo) {
    const live = await fetchLive(handle);
    const synced = readSynced(dir, BASE);
    if (!live.length && Object.keys(synced).length) {
      throw new Error(`the site lists no ${handle} workouts at all, so nothing was changed. If that is right, empty ${dir} by hand`);
    }
    plans.push({ handle, dir, ...plan(existsSync(dir) ? unique(readFolder(dir, handle)) : [], live, synced) });
  }

  const count = {};
  for (const { handle, dir, steps, note } of plans) {
    if (!dryRun) {
      mkdirSync(dir, { recursive: true });
      apply(dir, steps);
      writeSynced(dir, BASE, note);
    }
    for (const s of steps) {
      count[s.what] = (count[s.what] ?? 0) + 1;
      if (s.what === 'unchanged') continue;
      const [verb, why] = SAYS[s.what];
      const name = `${outside ? '' : `${handle}/`}${s.file}${s.to ? ` -> ${s.to}` : ''}`;
      console.log(`  ${verb.padEnd(8)} ${name}${why(s) ? `  (${why(s)})` : ''}`);
    }
  }
  const n = (k) => count[k] ?? 0;
  console.log(`\n${dryRun ? 'would be' : 'done'}: ${n('updated') + n('both')} updated, ${n('added')} added, ${n('gone')} removed, `
    + `${n('yours') + n('filesOnly')} left as they are here, ${n('unchanged')} unchanged`);
  if (!outside && !dryRun) regenerateFixtures(unique(todo.flatMap((t) => readFolder(t.dir, t.handle))));
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(`\nworkouts:dump: ${e.message}`);
    process.exit(1);
  });
}
