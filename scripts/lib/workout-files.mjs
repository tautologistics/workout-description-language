/**
 * A library's `.wdl` files, as `workouts-to-db.mjs` (files -> database) and
 * `workouts-from-db.mjs` (database -> files) both see them: one folder per
 * library account, one file per workout, matched to a row by the `@id` line.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { LIBRARIES } from '../../apps/shared/libraries.js';

/** A library account's handle -> its `users` row's fixed id. */
export const ORG_IDS = Object.fromEntries(LIBRARIES.map((l) => [l.handle, l.id]));

/** Where the libraries that are in this repo live, one folder per handle. */
export const LIB_DIR = 'examples/workouts';

export function ownerId(handle) {
  const id = ORG_IDS[handle];
  if (!id) throw new Error(`"${handle}" is not a library account (expected one of ${Object.keys(ORG_IDS).join(', ')})`);
  return id;
}

/** Every `.wdl` directly in `dir`, as `handle`'s rows. */
export function readFolder(dir, handle) {
  const owner = ownerId(handle);
  return readdirSync(dir, { withFileTypes: true })
    .filter((f) => f.isFile() && f.name.endsWith('.wdl') && !f.name.startsWith('.'))
    .map((f) => {
      const body = readFileSync(join(dir, f.name), 'utf8');
      const slug = slugOf(body);
      const wdlId = `${handle}:${slug}`;
      return {
        dir,
        file: f.name,
        wdlId,
        owner,
        title: readTitleLine(body) || slug,
        source: writeIdLine(body, wdlId),
        visibility: 'public',
      };
    });
}

/** Sorted by `wdlId`, and no two rows with the same one. */
export function unique(rows) {
  const out = [...rows].sort((a, b) => (a.wdlId < b.wdlId ? -1 : a.wdlId > b.wdlId ? 1 : 0));
  out.forEach((r, i) => {
    if (i && r.wdlId === out[i - 1].wdlId) throw new Error(`two files resolve to the same wdlId: ${r.wdlId}`);
  });
  return out;
}

// --- @id / slug helper (a port of apps/shared/pocketbase.js's block) ---------
// `@id`'s value is uninterpreted by the grammar (spec §2), so a light regex on
// the zero-indent preamble line is all this needs — no `packages/core` import.

const slugify = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const readIdValue = (src) => (String(src ?? '').match(/^@id[ \t]+(\S.*?)[ \t]*$/m) || [, ''])[1];
const readTitleLine = (src) => (String(src ?? '').match(/^#[ \t]+(\S.*?)[ \t]*$/m) || [, ''])[1];

/** The part of an ID after its handle. */
export const slugOfIdValue = (v) => (v ? slugify(v.includes(':') ? v.slice(v.indexOf(':') + 1) : v) : '');

/** The slug a workout's text asks for: its `@id`, else its title. */
export const slugOf = (src) => slugOfIdValue(readIdValue(src)) || slugify(readTitleLine(src)) || 'untitled';

/** Write (or rewrite) the zero-indent `@id` line of `source` to `id`. */
export function writeIdLine(source, id) {
  const lines = String(source ?? '').split('\n');
  const at = lines.findIndex((l) => /^@id(?:\s|$)/.test(l));
  if (at !== -1) { lines[at] = `@id ${id}`; return lines.join('\n'); }
  let ins = 0;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if ((t === '' || t.startsWith('//')) && i === ins) { ins = i + 1; continue; }
    if (t.startsWith('#') || /^@[A-Za-z][\w-]*(?:\s|$)/.test(t)) { ins = i + 1; continue; }
    break;
  }
  const chunk = [`@id ${id}`];
  if (lines[ins] !== undefined && lines[ins].trim() !== '') chunk.push('');
  lines.splice(ins, 0, ...chunk);
  return lines.join('\n');
}

// --- what the files and a database last agreed on ----------------------------
// Two texts that differ don't say which one was edited. So each load and each
// dump leaves a note in the folder: per database, per row, the file it was in
// and a hash of the text both had. It is this machine's own, and git-ignored.

const NOTE = '.wdl-synced.json';

/** Newlines at the very end don't count: an editor adds or drops them unasked. */
export const hash = (source) => createHash('sha256').update(source.replace(/\n+$/, '')).digest('hex').slice(0, 16);

const readNote = (dir) => {
  let text;
  try { text = readFileSync(join(dir, NOTE), 'utf8'); } catch { return {}; }
  return JSON.parse(text);
};

/** `{ [record id]: { file, hash } }`, empty when this folder never met `base`. */
export const readSynced = (dir, base) => readNote(dir)[base] ?? {};

export function writeSynced(dir, base, rows) {
  writeFileSync(join(dir, NOTE), JSON.stringify({ ...readNote(dir), [base]: rows }, null, 1) + '\n');
}

// --- fixture regeneration ------------------------------------------------

const FIXTURE_TS = '2026-09-01 00:00:00.000Z';

/** Rewrite the two committed fixtures from the in-repo libraries' `rows`. */
export function regenerateFixtures(rows) {
  rewriteWorkoutsFixture(rows);
  rewriteUsersFixture();
}

const P = (...p) => join(process.cwd(), ...p);

/** Rewrite `fixtures/workouts.json` iff its content changes. */
function rewriteWorkoutsFixture(rows) {
  const path = P('fixtures/workouts.json');
  const current = readJson(path);
  const kept = (current.workouts ?? []).filter(
    (w) => !Object.values(ORG_IDS).includes(w.owner),
  );
  const library = rows.map((r) => ({
    id: fixtureId(r.wdlId),
    collectionId: 'mock_workouts',
    collectionName: 'workouts',
    owner: r.owner,
    title: r.title,
    source: r.source,
    wdlId: r.wdlId,
    visibility: r.visibility,
    created: FIXTURE_TS,
    updated: FIXTURE_TS,
  }));
  const next = {
    $comment: 'Seed rows for the local dev mock /api `workouts` collection (scripts/mock-api.mjs). The library rows (owner = an org row, visibility:public, wdlId set) are regenerated from examples/workouts/**/*.wdl by `make workouts:load` (scripts/workouts-to-db.mjs) — do not hand-edit them; edit the .wdl file and re-run. Rows owned by a non-org user (the mock signed-in user, users[0] in fixtures/users.json) are hand-kept seed data for the builder’s My workouts list and are preserved across regenerations. Runtime create/update/delete land in fixtures/workouts.local.json (git-ignored); delete it to reset. Shape follows deploy/pocketbase/pb_migrations/1756600000_create_workouts.js.',
    workouts: [...kept, ...library],
  };
  writeJsonIfChanged(path, next, 'fixtures/workouts.json');
}

/** Rewrite `fixtures/users.json` iff its content changes. */
function rewriteUsersFixture() {
  const path = P('fixtures/users.json');
  const current = readJson(path);
  const users = current.users ?? [];
  const nonOrg = users.filter((u) => !Object.values(ORG_IDS).includes(u.id));
  const orgRows = LIBRARIES.map(({ id, handle }) => {
    const prev = users.find((u) => u.id === id) ?? {};
    return {
      id,
      collectionId: '_pb_users_auth_',
      collectionName: 'users',
      email: `${handle}@orgs.wdl.invalid`,
      emailVisibility: false,
      verified: true,
      name: handle,
      avatar: '',
      admin: false,
      org: true,
      handle,
      created: prev.created ?? FIXTURE_TS,
      updated: prev.updated ?? FIXTURE_TS,
    };
  });
  const next = { $comment: current.$comment, users: [...nonOrg, ...orgRows] };
  if (!next.$comment) delete next.$comment;
  writeJsonIfChanged(path, next, 'fixtures/users.json');
}

/** A deterministic 15-char PocketBase-shaped record id for a library row. */
function fixtureId(wdlId) {
  let h = 5381;
  for (let i = 0; i < wdlId.length; i++) h = ((h << 5) + h + wdlId.charCodeAt(i)) >>> 0;
  return ('wk' + h.toString(36).padStart(13, '0')).slice(0, 15);
}

function readJson(p) {
  try { return JSON.parse(readFileSync(p, 'utf8')); }
  catch { return {}; }
}

function writeJsonIfChanged(path, obj, label) {
  const text = JSON.stringify(obj, null, 2) + '\n';
  let prev = '';
  try { prev = readFileSync(path, 'utf8'); } catch { /* new file */ }
  if (prev === text) {
    console.log(`  ${label}: unchanged`);
    return;
  }
  writeFileSync(path, text);
  console.log(`  ${label}: rewritten`);
}
