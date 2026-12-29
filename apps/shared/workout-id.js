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
 * The slug in an `@id` value: what follows the first `:`. With no `:` the whole
 * value is the slug (`@id fran`), unless it is a handle: then it is what was left
 * when the rest of an ID was deleted, and holds no slug. Taking it for one is how
 * `@id crossfit` was saved as `crossfit:crossfit`. A workout can still be called
 * that, by writing both halves.
 *
 * `handles` are those to know besides the library accounts'.
 */
export function slugOfIdValue(v, handles = []) {
  const value = String(v ?? '');
  const colon = value.indexOf(':');
  const slug = slugify(value.slice(colon + 1));
  const isHandle = colon === -1 && (LIBRARIES.some((l) => l.handle === slug) || handles.includes(slug));
  return isHandle ? '' : slug;
}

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
