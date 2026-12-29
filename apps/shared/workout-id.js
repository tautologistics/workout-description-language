/**
 * A workout's `@id` line, as every writer of a hosted workout reads and writes it:
 * the apps' save (`pocketbase.js`), the library load and dump
 * (`scripts/lib/workout-files.mjs`) and the mock `/api`. An ID is
 * `<owner's handle>:<slug>` (DEC-021); this says which slug the text asks for.
 *
 * The grammar doesn't interpret `@id` (spec §2), so a light regex on the
 * zero-indent line is enough and `packages/core` isn't needed.
 */
import { LIBRARIES } from './libraries.js';

/** lower-case; non-alnum runs collapse to one `-`; ends trimmed (cf. `handle.js`). */
export function slugify(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** The value on the zero-indent `@id` preamble line of `source`, or `''`. */
function readIdValue(source) {
  const m = String(source ?? '').match(/^@id[ \t]+(\S.*?)[ \t]*$/m);
  return m ? m[1] : '';
}

/** The zero-indent `# title` line of `source`, or `''`. */
export function readTitleLine(source) {
  const m = String(source ?? '').match(/^#[ \t]+(\S.*?)[ \t]*$/m);
  return m ? m[1] : '';
}

/**
 * The two halves of an `@id` value, either of them `''` when it isn't there. With no
 * `:` the whole value is the slug (`@id fran`), unless it is a handle: then it is what
 * was left when the rest of an ID was deleted. Taking that for a slug is how
 * `@id crossfit` was saved as `crossfit:crossfit`. A workout can still be called
 * that, by writing both halves.
 *
 * `handles` are those to know besides the library accounts'.
 */
function idParts(v, handles = []) {
  const value = String(v ?? '');
  const colon = value.indexOf(':');
  const slug = slugify(value.slice(colon + 1));
  if (colon !== -1) return { handle: slugify(value.slice(0, colon)), slug };
  const isHandle = LIBRARIES.some((l) => l.handle === slug) || handles.includes(slug);
  return isHandle ? { handle: slug, slug: '' } : { handle: '', slug };
}

/** The slug in an `@id` value. */
export const slugOfIdValue = (v, handles) => idParts(v, handles).slug;

/** The un-suffixed slug for a workout: `@id` slug, else `# title` slug, else `untitled`. */
export function baseSlug(source, handles) {
  return slugOfIdValue(readIdValue(source), handles) || slugify(readTitleLine(source)) || 'untitled';
}

/**
 * Write (or rewrite) the zero-indent `@id` line of `source` to `id`. Overwrites
 * in place when an `@id` line exists; otherwise inserts it into the preamble —
 * after a leading `# title` / `@`-directive run — with a blank line before the
 * body so the at-rest text still reads on a whiteboard.
 */
export function writeIdLine(source, id) {
  const lines = String(source ?? '').split('\n');
  const at = lines.findIndex((l) => /^@id(?:\s|$)/.test(l));
  if (at !== -1) {
    lines[at] = `@id ${id}`;
    return lines.join('\n');
  }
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

/**
 * What a save of `text` does (DEC-059). A workout's ID is which workout it is, so a
 * save under another ID, or to another account, makes a new one and leaves the one
 * that is open as it was.
 *
 *   open    the saved workout the text was read from, `{ wdlId, org }`, or null
 *   saved   the text when that was opened or last saved
 *   handle  the signed-in user's
 *   admin   whether they may save to an organization
 *
 * Returns `org`, the `LIBRARIES` entry it goes to or null for the user's own;
 * `isNew`; `wdlId`, before any `-2` for one that is taken; and `unmet`, a prefix the
 * text has and the save can't honor, or `''`.
 *
 * A prefix the user may save to always decides, also when `saved` had it already:
 * a workout is stored under its owner's, so another one there was never honored.
 * A slug counts only where it differs from the one in `saved`. A text can be stored
 * under another than it asks for (that `-2`, or a line with none), and saving it again
 * isn't asking for a new workout.
 */
export function savePlan(text, { open = null, saved = '', handle, admin = false }) {
  const says = idParts(readIdValue(text), [handle]);
  const said = idParts(readIdValue(saved), [handle]);
  let org = open?.org ?? null;
  if (admin) {
    const named = LIBRARIES.find((l) => l.handle === says.handle);
    if (named || says.handle === handle) org = named ?? null;
  }
  const slug = baseSlug(text, [handle]);
  const had = slugOfIdValue(open?.wdlId);
  const isNew = !open || org?.handle !== open.org?.handle || (had !== '' && says.slug !== said.slug && slug !== had);
  const to = org?.handle ?? handle;
  return { org, isNew, wdlId: `${to}:${(!isNew && had) || slug}`, unmet: says.handle === to ? '' : says.handle };
}

/** `text` with `handle` as its ID's prefix. Without a slug the title still gives it one. */
export function withIdHandle(text, handle, handles) {
  return writeIdLine(text, `${handle}:${idParts(readIdValue(text), handles).slug}`);
}
