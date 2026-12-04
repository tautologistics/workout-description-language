/**
 * Movement-set items as WDL cue-line fragments — DEC-030 (task MS1).
 *
 * Each entry in `movement_sets.movements` is the text of one cue line without
 * its leading `- `: `"10 Back Squat @ 100kg"`, `"400m Run"`, or a bare
 * `"Back Squat"` (the default cue). Stored text is WDL, so it reads on a
 * whiteboard like everything else at rest.
 *
 * Pure, no DOM, no `window`, and **no import of the core**: the parser and the
 * registry resolver are handed in (`reader({ parse, resolve, catalogue })`), so
 * the builder passes its `build/web/core` copies and the test suite passes the
 * source ones. Nothing here touches the network.
 *
 * Reading rule (DEC-030): an entry is parsed with the core parser as a one-line
 * `- <fragment>` workout; its movement name is resolved through the registry
 * the way a workout's cue lines are. Three outcomes, never a drop:
 *   - `ok`         — a step whose movement resolves; `id` is the registry id.
 *   - `unresolved` — parses as a step, but the movement is not in the registry.
 *   - `malformed`  — empty, multi-line, parse errors, or not a single step.
 * `unresolved` and `malformed` entries are kept as typed and flagged by the UI.
 */

/** Strip a leading `- ` and surrounding space: what is stored is the line without its bullet. */
export function cleanFragment(text) {
  return String(text ?? '').replace(/^\s*-\s+/, '').trim();
}

/** The bare default cue for a catalogue movement — what a drop / click adds (`lineFor` minus `- `). */
export function defaultCue(m) {
  const measures = m.measures ?? [];
  if (measures.includes('distance')) return `400m ${m.title}`;
  if (measures.includes('calories')) return `20cal ${m.title}`;
  return `10 ${m.title}`;
}

/**
 * Build a reader over a parser, a resolver and the movement catalogue.
 *
 *   parse(source)  -> { workout, errors }          (core `parse`)
 *   resolve(name)  -> { status, entry? }           (core `Registry.resolve`)
 *   catalogue      -> [{ id, title, … }]           (the builder's movement list)
 */
export function reader({ parse, resolve, catalogue = [] }) {
  const byId = new Map(catalogue.map((m) => [m.id, m]));

  /**
   * Legacy → fragment: an entry that is exactly a registry id is that movement's
   * bare cue (its title) — **when the title reads back as the same movement**.
   * The core parser strips some modifier words from a name (`Alternating
   * Deltoid Raise` parses as `Deltoid Raise`; about 5% of registry titles do not
   * round-trip), and rewriting such an id to a title that resolves elsewhere or
   * nowhere would lose it. Those stay as the id string they were stored as.
   */
  function normalize(entry) {
    if (typeof entry !== 'string') return entry;
    const m = byId.get(entry);
    if (!m) return entry;
    return roundTrips(m) ? m.title : entry;
  }

  function roundTrips(m) {
    let parsed;
    try { parsed = parse(`- ${m.title}`); } catch { return false; }
    const step = parsed?.workout?.body?.length === 1 ? parsed.workout.body[0] : null;
    if (!step || step.node !== 'step' || parsed.errors?.length || !step.movement) return false;
    try { const r = resolve(step.movement); return r?.status === 'ok' && r.entry?.id === m.id; } catch { return false; }
  }

  /** A whole stored list, normalised, order kept. Non-strings pass through untouched. */
  const normalizeAll = (list) => (Array.isArray(list) ? list.map(normalize) : []);

  /** Classify one entry (already normalised or not — it is normalised first). */
  function read(entry) {
    const text = normalize(entry);
    if (typeof text !== 'string' || !text.trim() || /[\r\n]/.test(text)) {
      return { text, id: null, name: null, status: 'malformed' };
    }
    let parsed;
    try { parsed = parse(`- ${text.trim()}`); } catch { return { text, id: null, name: null, status: 'malformed' }; }
    const body = parsed?.workout?.body ?? [];
    const step = body.length === 1 ? body[0] : null;
    if (!step || step.node !== 'step' || parsed.errors?.length || !step.movement || step.movement === '-') {
      return { text, id: null, name: null, status: 'malformed' };
    }
    let res;
    try { res = resolve(step.movement); } catch { res = null; }
    const id = res?.status === 'ok' ? res.entry?.id ?? null : null;
    return { text, id, name: step.movement, status: id ? 'ok' : 'unresolved' };
  }

  /** The registry ids a set's entries resolve to (unresolved / malformed entries contribute nothing). */
  const idsOf = (list) => (list ?? []).map((e) => read(e).id).filter(Boolean);

  /** Index of the first entry that resolves to `id`, or -1. */
  const indexOfId = (list, id) => (list ?? []).findIndex((e) => read(e).id === id);

  /**
   * Whether `entry` is catalogue movement `m`: it parses and resolves to `m.id`,
   * or — for the ~5% of titles the parser rewrites — its text is exactly `m`'s
   * id, title or default cue. The second half is what lets a palette click on
   * `Alternating Deltoid Raise` tick it in a set even though `10 Alternating
   * Deltoid Raise` resolves to nothing.
   */
  function isMovement(entry, m) {
    if (read(entry).id === m.id) return true;
    const t = typeof entry === 'string' ? entry.trim().toLowerCase() : '';
    return t === m.id || t === String(m.title).toLowerCase() || t === defaultCue(m).toLowerCase();
  }

  /** Index of the first entry that is movement `m`, or -1. */
  const indexOfMovement = (list, m) => (list ?? []).findIndex((e) => isMovement(e, m));

  /** `(m) => boolean` over a list, reading each entry once — for filters over the whole catalogue. */
  function membership(list) {
    const reads = (list ?? []).map((e) => ({ id: read(e).id, t: typeof e === 'string' ? e.trim().toLowerCase() : '' }));
    return (m) => {
      const cue = defaultCue(m).toLowerCase();
      const title = String(m.title).toLowerCase();
      return reads.some((r) => r.id === m.id || r.t === m.id || r.t === title || r.t === cue);
    };
  }

  /**
   * Un-ticking movement `m`: drop only the lines nobody has added anything to
   * (its id, title or default cue). A line with a count, load or note of the
   * author's own stays; `kept` says how many did.
   */
  function untick(list, m) {
    const plain = new Set([m.id, m.title, defaultCue(m)].map((t) => String(t).toLowerCase()));
    const next = (list ?? []).filter((e) =>
      !(typeof e === 'string' && plain.has(e.trim().toLowerCase())));
    return { next, kept: next.filter((e) => isMovement(e, m)).length };
  }

  /** An imported list as it is stored: normalised and cleaned, repeats and order kept. */
  const importList = (list) => cleanList(normalizeAll(list)).movements;

  return { normalize, normalizeAll, read, idsOf, indexOfId, isMovement, indexOfMovement, membership, untick, importList };
}

/**
 * A fragment as an outline line at `indent` columns: prefix `- ` and indent.
 * This is the whole of the `↧` splice's per-line work (DEC-030).
 */
export function outlineLine(fragment, indent = '') {
  return `${indent}- ${cleanFragment(fragment)}`;
}

/**
 * Validate / clean a list bound for storage: strings only, bullet-stripped,
 * empties dropped. Returns `{ movements, rejected }` where `rejected` counts
 * non-string entries (the carrier import reports them).
 */
export function cleanList(list) {
  const movements = [];
  let rejected = 0;
  for (const e of list ?? []) {
    if (typeof e !== 'string') { rejected++; continue; }
    const t = cleanFragment(e).replace(/\s*[\r\n]+\s*/g, ' ');
    if (t) movements.push(t);
  }
  return { movements, rejected };
}
