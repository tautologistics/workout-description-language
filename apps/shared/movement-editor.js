/**
 * A reusable form over one movement's curated fields — queue task M5, DEC-020.
 *
 * The curated movement layer now lives in a PocketBase `movements` collection
 * (`deploy/pocketbase/pb_migrations/1756800000_create_movements.js`), one column
 * per per-movement field in `registry/movements.json`. This widget edits one
 * such row and writes it back over `/api` — `POST` a new movement, `PATCH` an
 * existing one — always at `scope: "global"` (Phase 1 is global, admin-edited
 * movements only). It is the "one-at-a-time create/edit while building a
 * workout" surface the CSV curation flow was too coarse for (see
 * `docs/context/topics/builder-ux.md` "Accounts, IDs and layout").
 *
 * **Host-agnostic on purpose.** It touches no builder globals: the caller hands
 * it a container element, the three `/api` functions it needs, an optional
 * starting record, and an `onSaved` callback. So the same widget drops into a
 * standalone admin page or the board later with no edit here — the builder is
 * just its first consumer.
 *
 * **Enum controls validate against the registry vocabularies** spelled out in
 * `packages/core/src/fold.ts` (`MovementEntry`) and
 * `scripts/import-movement-curation.mjs`:
 *   force              push | pull | static
 *   mechanic           compound | isolation
 *   load               total | per-implement
 *   defaultLaterality  both | split | per-side
 *   lateralityAxis     arm | leg | side | hand | direction
 *   laterality         subset of { both, split, per-side }   (multi)
 *   measures           subset of { distance, calories }       (multi)
 * A `<select>` only offers its vocabulary plus an explicit "— unset —"; a value
 * outside it is never sent (and is defensively dropped in `collect()`).
 *
 * **Record shape written** mirrors `scripts/movements-to-db.mjs` (M3) so an M4
 * dump round-trips: the nine json fields pass shape-for-shape, the scalars map
 * straight, `scope: "global"`, `user` untouched. A field left empty is omitted
 * on create and cleared on update (json → `null`, scalar → `""`), exactly as M3
 * does, and `source` / `user` / timestamps are never written by this form.
 *
 * **The seven list fields are token inputs** (V5, 2026-09-02) — `aliases`,
 * `equipment`, `pattern`, `related`, `sameAs` and the two muscle lists render
 * `apps/shared/token-input.js` (chips + type-ahead + a filter/select picker)
 * instead of the comma-separated `<input>`s they shipped as. `collect()` emits
 * the same arrays it always did, so the request body, the write path and both
 * cross-field validations are untouched. Vocabularies come from
 * `apps/shared/vocab.js` — equipment and patterns fetched from `/api` with a
 * bundled offline fallback (V8), muscles from `registry/muscles.json` — except
 * `related` / `sameAs`, which type-ahead over whatever movement ids the host
 * passes in `opts.vocab`: the editor holds no movement list of its own, and
 * stays host-agnostic by asking for one rather than reaching for it.
 *
 * No `packages/core` change, no grammar/spec change, no registry-file write —
 * this is DB-only, same as M3.
 */

import { createTokenInput } from './token-input.js';
import { MOVEMENT_HELP } from './movement-help.js';
import { equipmentVocab, patternVocab, muscleIds } from './vocab.js';

/** json (array/object) columns — order matches the M1 migration + M3 script. */
const LIST_FIELDS = ['aliases', 'equipment', 'pattern', 'related', 'sameAs'];
/** Single-value enum columns and their exact vocabularies. */
const ENUMS = {
  force: ['push', 'pull', 'static'],
  mechanic: ['compound', 'isolation'],
  load: ['total', 'per-implement'],
  defaultLaterality: ['both', 'split', 'per-side'],
  lateralityAxis: ['arm', 'leg', 'side', 'hand', 'direction'],
};
/** Multi-value enum columns (a small checkbox group each). */
const MULTIS = {
  laterality: ['both', 'split', 'per-side'],
  measures: ['distance', 'calories'],
};
/**
 * The fields rendered as token inputs, and how each one behaves. `vocab` is the
 * default source; `opts.vocab[name]` overrides it, which is how the host feeds
 * `related` / `sameAs` the movement ids it already has in memory.
 *
 * `allowCustom` is false only for the two muscle fields: that vocabulary is
 * closed — the body map has one path per id and the registry build fails on
 * anything else — so an unrecognised muscle is a typo, not a new term. The
 * others are open, because a curator meeting a new implement should not have to
 * wait for a vocabulary release to write it down.
 */
const TOKEN_FIELDS = {
  aliases: { allowCustom: true, vocab: () => [], placeholder: 'type a name, Enter to add' },
  equipment: { allowCustom: true, vocab: equipmentVocab, placeholder: 'type or browse' },
  pattern: { allowCustom: true, vocab: patternVocab, placeholder: 'type or browse' },
  related: { allowCustom: true, vocab: () => [], placeholder: 'type a movement id' },
  sameAs: { allowCustom: true, vocab: () => [], placeholder: 'type a movement id' },
  musclesPrimary: { allowCustom: false, vocab: muscleIds, placeholder: 'type or browse' },
  musclesSecondary: { allowCustom: false, vocab: muscleIds, placeholder: 'type or browse' },
};

/** A readable-slug id: lowercase alphanumerics joined by single hyphens.
 *  Matches how registry ids look (`dumbbell-snatch`, `3-4-sit-up`, `90-90-hamstring`). */
const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * A title → the id `ID_RE` accepts: accents folded, lowercased, every run of
 * anything else collapsed to one hyphen. `"3/4 Sit-Up"` → `3-4-sit-up`,
 * `"Reverse Lunge with Rotation"` → `reverse-lunge-with-rotation` — the shape
 * the registry's own ids already have.
 */
export function slugifyTitle(title) {
  return String(title ?? '')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const h = (tag, attrs = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  for (const kid of kids) if (kid != null) node.append(kid);
  return node;
};

/**
 * Normalise whatever the caller passed as `record` to the field set this form
 * edits. Accepts a PocketBase record (`{ id, movementId, … }`), a registry
 * entry (`{ id, title, … }`), or `null` (create mode).
 *
 * `opts.duplicate` (2026-09-06): the record is edit-shaped but the editor must
 * open in **create** mode carrying its field values — the "Duplicate movement"
 * action. `readRecord` otherwise derives `mode` from the record shape alone, so
 * this is the one deliberate override: `mode:'create'`, `pbId:null`, and
 * `movementId` cleared (a copy cannot share the unique id), while every other
 * field — `title` included, verbatim — is kept. `duplicateFromId` remembers the
 * source id so `save()` can refuse a copy that never changed it.
 */
function readRecord(record, { duplicate = false } = {}) {
  if (!record) return { mode: 'create', pbId: null, movementId: '', duplicateFromId: null, fields: {} };
  const isPb = 'movementId' in record;
  const movementId = isPb ? record.movementId : record.id;
  const fields = {};
  for (const k of LIST_FIELDS) fields[k] = Array.isArray(record[k]) ? record[k] : [];
  for (const k of Object.keys(ENUMS)) fields[k] = typeof record[k] === 'string' ? record[k] : '';
  for (const k of Object.keys(MULTIS)) fields[k] = Array.isArray(record[k]) ? record[k] : [];
  fields.implements = Number.isFinite(record.implements) ? record.implements
    : record.implements ? Number(record.implements) : null;
  fields.title = record.title ?? '';
  fields.muscles = (record.muscles && typeof record.muscles === 'object') ? record.muscles : null;
  if (duplicate) return { mode: 'create', pbId: null, movementId: '', duplicateFromId: movementId, fields };
  return { mode: 'edit', pbId: isPb ? record.id : null, movementId, duplicateFromId: null, fields };
}

/**
 * A static registry entry → the field set this form edits — the inverse
 * direction of `movementRecordToEntry` (X3, 2026-09-06).
 *
 * A host opening the editor on a movement with **no DB row** hands this the
 * curated `registry/movements.json` entry (else the merged
 * `registry/movements.canonical.json` one), so the form pre-fills from real
 * curated data rather than opening near-blank on id + title. This is the
 * deliberate partial reversal of a643824's "id/title only, inventing nothing"
 * — for the no-DB-row case only; when a DB row exists a643824 stands and the
 * row is used untouched.
 *
 * Only the fields the editor owns are carried across. Canonical-only cruft is
 * dropped: `support` / `sources` nested inside `muscles` (which a643824 caught
 * the old code PATCHing into the DB), and top-level `origin` / `sources` /
 * `muscleClaims` / `external` / `family` / `core` / `commonality*` / … which
 * `readRecord` never reads anyway but are dropped here so intent is explicit.
 * `id` is the identity; the result keeps registry-entry shape (`id`, no
 * `movementId`), so `readRecord` still yields `mode:'edit', pbId:null` and the
 * host's X2 provenance line still renders.
 */
export function movementEntryToRecord(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const out = { id: entry.id, title: entry.title ?? '' };
  for (const k of LIST_FIELDS) if (Array.isArray(entry[k]) && entry[k].length) out[k] = entry[k];
  for (const k of Object.keys(MULTIS)) if (Array.isArray(entry[k]) && entry[k].length) out[k] = entry[k];
  for (const k of Object.keys(ENUMS)) if (typeof entry[k] === 'string' && entry[k]) out[k] = entry[k];
  const impl = Number(entry.implements);
  if (Number.isInteger(impl) && impl > 0) out.implements = impl;
  const m = entry.muscles;
  if (m && typeof m === 'object') {
    const muscles = {};
    if (Array.isArray(m.primary) && m.primary.length) muscles.primary = m.primary;
    if (Array.isArray(m.secondary) && m.secondary.length) muscles.secondary = m.secondary;
    if (Object.keys(muscles).length) out.muscles = muscles;
  }
  return out;
}

/** A saved PocketBase record → the registry-entry shape a host keeps in memory. */
export function movementRecordToEntry(rec) {
  const entry = { id: rec.movementId, title: rec.title ?? '' };
  for (const k of [...LIST_FIELDS, ...Object.keys(MULTIS)]) {
    if (Array.isArray(rec[k]) && rec[k].length) entry[k] = rec[k];
  }
  if (rec.muscles && typeof rec.muscles === 'object' && Object.keys(rec.muscles).length) {
    entry.muscles = rec.muscles;
  }
  for (const k of Object.keys(ENUMS)) if (rec[k]) entry[k] = rec[k];
  if (rec.source) entry.source = rec.source;
  const impl = Number(rec.implements);
  if (Number.isInteger(impl) && impl > 0) entry.implements = impl;
  return entry;
}

/**
 * Mount the editor into `container`.
 *
 * @param {object}   opts
 * @param {Element}  opts.container   element the form's DOM is scoped to (cleared on mount)
 * @param {object|null} [opts.record] starting record — PB record, registry entry, or null to create
 * @param {object}   opts.api         { createMovement(fields), updateMovement(pbId, patch), getMovementByMovementId(id) }
 * @param {object}   [opts.vocab]     per-token-field vocabulary overrides, keyed by field name
 *                                    (`equipment`, `pattern`, `related`, `sameAs`, `musclesPrimary`,
 *                                    `musclesSecondary`, `aliases`) — each a `string[]` or a function
 *                                    returning one, possibly async. Anything not given falls back to
 *                                    `TOKEN_FIELDS`, so a host that passes nothing still works.
 * @param {object}   [opts.onCreateTerm] per-token-field "＋ new term" handlers, keyed by field name —
 *                                    each `async ({ termId, name }) => void`. Only the fields the host
 *                                    supplies get the affordance; the builder wires `equipment` /
 *                                    `pattern` for an admin (V9) and nothing else.
 * @param {object}   [opts.provenance] X2: `{ notInDb: true, tier: 'curated-static' | 'canonical-only' }`
 *                                    when the host opened this editor on a movement with no live DB
 *                                    row. Renders a dim line under the title saying so; omitted for
 *                                    `＋ new movement` and for a real DB row.
 * @param {Function} [opts.onSaved]   called with the saved record in registry-entry shape
 * @param {Function} [opts.onCancel]  called when the user cancels
 * @param {Function} [opts.onDelete]  `async () => void` — soft-deletes this movement (DEC-029).
 *                                    Supplied only for an existing row and only by an admin host
 *                                    (the builder gates on `currentUser()?.admin`); when absent no
 *                                    Delete button renders. The `confirm()` is the editor's; the
 *                                    handler does the `PATCH` and closes/refreshes the host.
 * @param {boolean}  [opts.duplicate] open the editor in create mode carrying every field value from
 *                                    `record` except `movementId` (blank + required + `ID_RE`) — the
 *                                    "Duplicate movement" action. `readRecord` handles the mode flip.
 * @param {Function} [opts.onDuplicate] `() => void` — the host re-opens the editor as a duplicate of
 *                                    the current row. Supplied only for an existing DB-backed row and
 *                                    only by an admin host (same gate as `onDelete`); when absent no
 *                                    Duplicate button renders. Not destructive — no `confirm()`.
 * @returns {{ destroy(): void, focus(): void }}
 */
export function createMovementEditor({ container, record = null, api, vocab = {}, onCreateTerm = {}, provenance = null, duplicate = false, onSaved, onCancel, onDelete, onDuplicate }) {
  const state = readRecord(record, { duplicate });
  container.innerHTML = '';

  const controls = {};
  const errorBox = h('ul', { class: 'me-errors', hidden: true });
  const status = h('p', { class: 'me-status', hidden: true });

  // --- help buttons (ME2) -------------------------------------------------
  // A circled "?" beside a label shows a short explanation from `MOVEMENT_HELP`
  // (apps/shared/movement-help.js, the editor's copy of movement-vocabulary.md)
  // in a floating box: it appears on hover or keyboard focus, and a click (or
  // Enter / Space) pins it open for touch. It is `position: fixed`, placed under
  // the button and clamped to the viewport, so it never moves the form's layout.
  // A real `<button type="button">` (never submits the form) with `aria-expanded`
  // and `aria-controls`; the text stays in the DOM so a screen reader reads it.
  // Escape and a click elsewhere close it. The button lives *outside* any
  // `<label>`: a button is labelable, so inside one it would steal the caption's
  // click-through.
  let helpSeq = 0;
  let openHelp = null; // { btn, panel, pinned }
  const closeHelp = (refocus) => {
    if (!openHelp) return;
    const { btn, panel } = openHelp;
    openHelp = null;
    panel.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    if (refocus) btn.focus();
  };
  const showHelp = (btn, panel, pinned) => {
    if (openHelp && openHelp.btn !== btn) closeHelp(false);
    panel.hidden = false;
    const r = btn.getBoundingClientRect();
    const w = Math.min(panel.offsetWidth, window.innerWidth - 16);
    panel.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - w - 8))}px`;
    const below = r.bottom + 6;
    panel.style.top = below + panel.offsetHeight > window.innerHeight - 8
      ? `${Math.max(8, r.top - 6 - panel.offsetHeight)}px` : `${below}px`;
    btn.setAttribute('aria-expanded', 'true');
    openHelp = { btn, panel, pinned };
  };
  const onDocKey = (e) => {
    if (e.key !== 'Escape' || !openHelp) return;
    // Keep Escape from also closing the surrounding dialog.
    e.preventDefault();
    e.stopPropagation();
    closeHelp(true);
  };
  const onDocPointer = (e) => {
    if (openHelp && !openHelp.btn.contains(e.target) && !openHelp.panel.contains(e.target)) closeHelp(false);
  };
  document.addEventListener('keydown', onDocKey, true);
  document.addEventListener('pointerdown', onDocPointer, true);
  const onScroll = () => closeHelp(false); // a fixed box would be left behind
  document.addEventListener('scroll', onScroll, true);
  const help = (key, label) => {
    const text = MOVEMENT_HELP[key];
    if (!text) return {};
    const id = `me-help${++helpSeq}`;
    const panel = h('p', { class: 'me-help-text', id, role: 'tooltip', hidden: true, text });
    const btn = h('button', {
      type: 'button', class: 'me-help', text: '?',
      'aria-label': `About ${label}`, 'aria-expanded': 'false', 'aria-controls': id,
    });
    const hoverOpen = () => { if (!openHelp) showHelp(btn, panel, false); };
    const softClose = () => { if (openHelp?.btn === btn && !openHelp.pinned) closeHelp(false); };
    btn.addEventListener('mouseenter', hoverOpen);
    btn.addEventListener('focus', hoverOpen);
    btn.addEventListener('mouseleave', softClose);
    btn.addEventListener('blur', softClose);
    btn.addEventListener('click', () => {
      if (openHelp?.btn === btn && openHelp.pinned) closeHelp(false);
      else showHelp(btn, panel, true);
    });
    return { btn, panel };
  };

  /**
   * A field whose control is a single `<input>` / `<select>`. The `<label>`
   * (the caption alone, tied to the control by `for`) is what makes the caption
   * click through to it.
   */
  let fieldSeq = 0;
  const field = (label, control, hint, helpKey) => {
    const { btn, panel } = help(helpKey, label);
    if (!control.id) control.id = `me-f${++fieldSeq}`;
    return h(
      'div', { class: 'me-field' },
      h('div', { class: 'me-caption' },
        h('label', { class: 'me-label', htmlFor: control.id, text: label }), btn),
      panel,
      control,
      hint ? h('span', { class: 'me-hint', text: hint }) : null,
    );
  };

  /**
   * A field whose control holds a *group* of inputs — the checkbox groups, and
   * every token input.
   *
   * **Any control containing more than one input must use this, not `field()`.**
   * `field()` ties the caption to one control by `for`, so the caption of a
   * group would click through to a single member (clicking the words "COUNTING
   * MODES" ticked `both`, and "MEASURED OUTPUT" ticked `distance`: found
   * 2026-09-02, fixed in V5). Stated as the rule rather than as the two fields
   * that broke, because the next grouped field added to this form inherits the
   * bug otherwise — same shape of mistake as *A CSS rule with a `display`
   * silently overrules `hidden`* in `docs/context/topics/lessons-learned.md`.
   *
   * A `<div role="group" aria-labelledby>` names the set for assistive tech
   * without binding the caption to any one member of it.
   */
  let groupSeq = 0;
  const group = (label, control, hint, helpKey) => {
    const capId = `me-g${++groupSeq}`;
    const { btn, panel } = help(helpKey, label);
    return h(
      'div', { class: 'me-field', role: 'group', 'aria-labelledby': capId },
      h('div', { class: 'me-caption' },
        h('span', { class: 'me-label', id: capId, text: label }), btn),
      panel,
      control,
      hint ? h('span', { class: 'me-hint', text: hint }) : null,
    );
  };

  // --- movementId + title -------------------------------------------------
  controls.movementId = h('input', {
    type: 'text', class: 'me-input', value: state.movementId,
    autocapitalize: 'off', autocomplete: 'off', spellcheck: false,
    readOnly: state.mode === 'edit',
  });
  controls.title = h('input', {
    type: 'text', class: 'me-input', value: state.fields.title ?? '',
    autocapitalize: 'off', autocomplete: 'off', spellcheck: false,
  });

  // Create mode: the id follows the title (slugified) until the curator types
  // an id of their own; clearing the id hands it back to the title. Only the
  // title's `input` drives it, never the mount — a Duplicate opens with the
  // source's title verbatim, and pre-filling from that would just re-mint the
  // source's own (taken) id.
  if (state.mode === 'create') {
    let idFollowsTitle = !state.movementId;
    controls.movementId.addEventListener('input', () => {
      idFollowsTitle = controls.movementId.value.trim() === '';
    });
    controls.title.addEventListener('input', () => {
      if (idFollowsTitle) controls.movementId.value = slugifyTitle(controls.title.value);
    });
  }

  // --- enum <select>s ---------------------------------------------------
  for (const [name, vocab] of Object.entries(ENUMS)) {
    const sel = h('select', { class: 'me-select' }, h('option', { value: '', text: '— unset —' }));
    for (const v of vocab) sel.append(h('option', { value: v, text: v }));
    sel.value = vocab.includes(state.fields[name]) ? state.fields[name] : '';
    controls[name] = sel;
  }

  // --- multi checkbox groups -----------------------------------------
  const multiGroups = {};
  for (const [name, vocab] of Object.entries(MULTIS)) {
    const chosen = new Set(state.fields[name] ?? []);
    const boxes = vocab.map((v) => {
      const cb = h('input', { type: 'checkbox', value: v, checked: chosen.has(v) });
      return { v, cb, label: h('label', { class: 'me-check' }, cb, h('span', { text: v })) };
    });
    multiGroups[name] = boxes;
    controls[name] = h('div', { class: 'me-checks' }, ...boxes.map((b) => b.label));
  }

  // --- implements -----------------------------------------------------
  controls.implements = h('input', {
    type: 'number', class: 'me-input me-num', min: '1', step: '1',
    value: state.fields.implements != null ? String(state.fields.implements) : '',
  });

  // --- the seven token inputs (V5) -----------------------------------
  // The five json list columns plus the two muscle lists. Each is a
  // `createTokenInput` — chips + type-ahead + a filter/select picker — mounted
  // into its own container so `collect()` can read the value back and
  // `destroy()` can tear it down.
  const m0 = state.fields.muscles ?? {};
  const startValue = {
    ...Object.fromEntries(LIST_FIELDS.map((k) => [k, state.fields[k] ?? []])),
    musclesPrimary: Array.isArray(m0.primary) ? m0.primary : [],
    musclesSecondary: Array.isArray(m0.secondary) ? m0.secondary : [],
  };
  const tokens = {};
  for (const [name, spec] of Object.entries(TOKEN_FIELDS)) {
    const host = h('div', { class: 'me-tokens' });
    controls[name] = host;
    tokens[name] = createTokenInput({
      container: host,
      value: startValue[name],
      vocab: vocab[name] ?? spec.vocab,
      allowCustom: spec.allowCustom,
      placeholder: spec.placeholder,
      onCreateTerm: onCreateTerm[name],
    });
  }

  // --- buttons ------------------------------------------------------
  const saveBtn = h('button', { type: 'button', class: 'me-save', text: state.mode === 'create' ? 'Create movement' : 'Save movement' });
  const cancelBtn = h('button', { type: 'button', class: 'me-cancel', text: 'Cancel' });
  // Admin-only, existing rows only: the movement editor was the one record
  // surface with no delete control (D5). Soft-delete via DEC-029 — recoverable
  // in principle by an admin, so the confirm does not say "cannot be undone".
  const deleteBtn = (onDelete && state.mode === 'edit')
    ? h('button', { type: 'button', class: 'me-delete', text: 'Delete movement' })
    : null;
  // Admin-only, real DB rows only (`state.pbId`): seed a brand-new row from this
  // one. Not offered in create mode (nothing to copy) nor for a static-only
  // movement opened create-ish with `pbId:null` — the X3 static pre-fill already
  // is the "seed a new row from static data" path. Not destructive, so no red
  // and no confirm; the host does the re-open.
  const duplicateBtn = (onDuplicate && state.mode === 'edit' && state.pbId)
    ? h('button', { type: 'button', class: 'me-copy', text: 'Duplicate movement' })
    : null;

  const form = h(
    'form', { class: 'movement-editor' },
    h('h3', { class: 'me-title', text: state.mode === 'create' ? 'New movement' : `Edit ${state.movementId}` }),
    // X2: opened on a movement with no DB row — say which static source it is in.
    provenance?.notInDb
      ? h('p', { class: 'me-provenance', text: provenance.tier === 'canonical-only'
          ? 'Not in the movement database — only in the merged corpus. Saving adds it.'
          : 'Not in the movement database yet — Saving commits it.' })
      : null,
    field('Movement id', controls.movementId,
      state.mode === 'create' ? 'filled in from the title until you type your own — lowercase, words joined by hyphens (dumbbell-snatch)' : 'the registry id — fixed once created'),
    field('Title', controls.title, 'how the movement reads on a line'),
    h('div', { class: 'me-row' },
      field('Force', controls.force, null, 'force'),
      field('Mechanic', controls.mechanic, null, 'mechanic'),
      field('Load', controls.load, null, 'load')),
    h('div', { class: 'me-row' },
      field('Default laterality', controls.defaultLaterality, 'used when a line gives no mode; picking one ticks it below', 'defaultLaterality'),
      field('Laterality axis', controls.lateralityAxis, 'only for per-side counts: the “each ___” word (each arm)', 'lateralityAxis'),
      field('Implements', controls.implements, 'per-implement count', 'implements')),
    h('div', { class: 'me-row' },
      group('Counting modes', controls.laterality, null, 'laterality'),
      group('Measured output', controls.measures, 'the units this movement can be measured in — both is normal for an erg', 'measures')),
    group('Aliases', controls.aliases, 'other names this movement answers to', 'aliases'),
    group('Equipment', controls.equipment, null, 'equipment'),
    group('Movement patterns', controls.pattern, 'balance analysis only', 'pattern'),
    group('Related', controls.related, 'movement ids', 'related'),
    group('Same as', controls.sameAs, 'ids in the merged corpus', 'sameAs'),
    h('div', { class: 'me-row' },
      group('Muscles — primary', controls.musclesPrimary, null, 'musclesPrimary'),
      group('Muscles — secondary', controls.musclesSecondary, null, 'musclesSecondary')),
    errorBox,
    status,
    h('div', { class: 'me-actions' }, saveBtn, cancelBtn, duplicateBtn, deleteBtn),
  );
  form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
  container.append(form);

  // --- the counting modes, the default and the axis stay consistent (ME1) --------
  // "Counting modes" is the set of ways the movement may be counted; the default
  // is one of them; an axis only labels a per-side count (the rules in
  // `collect()` below, kept as the backstop). Saying a mode twice is what made a
  // `both`-only floor press look broken, so choosing a default ticks its mode, and
  // the axis is locked until `per-side` is ticked. Unticking a mode drops the
  // choice that depended on it. The first pass changes nothing, so a stored record
  // that already breaks a rule is shown as it is and flagged on Save.
  const ticked = () => multiGroups.laterality.filter((b) => b.cb.checked).map((b) => b.v);
  function syncLaterality(clear) {
    const modes = ticked();
    const def = controls.defaultLaterality;
    if (clear && def.value && !modes.includes(def.value)) def.value = '';
    const axis = controls.lateralityAxis;
    const perSide = modes.includes('per-side');
    if (clear && !perSide) axis.value = '';
    // A record that already carries a stray axis stays editable so it can be
    // cleared; an empty axis is locked until `per-side` is ticked.
    axis.disabled = !perSide && !axis.value;
    axis.title = axis.disabled ? 'Tick “per-side” first: an axis only labels a per-side count.' : '';
  }
  for (const b of multiGroups.laterality) b.cb.addEventListener('change', () => syncLaterality(true));
  controls.defaultLaterality.addEventListener('change', () => {
    const v = controls.defaultLaterality.value;
    const box = multiGroups.laterality.find((b) => b.v === v);
    if (box && !box.cb.checked) box.cb.checked = true;
    syncLaterality(false);
  });
  syncLaterality(false);

  // --- collect + validate --------------------------------------------
  function collect() {
    const errors = [];
    const movementId = controls.movementId.value.trim();
    const title = controls.title.value.trim();
    if (!movementId) errors.push('Movement id is required.');
    else if (state.mode === 'create' && !ID_RE.test(movementId)) {
      errors.push('Movement id must be lowercase alphanumerics joined by single hyphens (like "dumbbell-snatch").');
    }
    if (!title) errors.push('Title is required.');

    const fields = {};
    for (const [name, vocab] of Object.entries(ENUMS)) {
      const v = controls[name].value;
      if (v && !vocab.includes(v)) errors.push(`${name} "${v}" is not one of ${vocab.join(' / ')}.`);
      fields[name] = vocab.includes(v) ? v : '';
    }
    for (const [name, vocab] of Object.entries(MULTIS)) {
      fields[name] = multiGroups[name].filter((b) => b.cb.checked && vocab.includes(b.v)).map((b) => b.v);
    }
    // An axis only means something for a per-side count (import-movement-curation.mjs).
    if (fields.lateralityAxis && !fields.laterality.includes('per-side')) {
      errors.push('Laterality axis is set but "per-side" is not a counting mode — an axis only labels a per-side count.');
    }
    if (fields.defaultLaterality && !fields.laterality.includes(fields.defaultLaterality)) {
      errors.push(`Default laterality "${fields.defaultLaterality}" is not one of the ticked counting modes.`);
    }

    const implRaw = controls.implements.value.trim();
    if (implRaw) {
      const n = Number(implRaw);
      if (!Number.isInteger(n) || n < 1) errors.push('Implements must be a whole number ≥ 1.');
      else fields.implements = n;
    }

    for (const k of LIST_FIELDS) fields[k] = tokens[k].value();

    const primary = tokens.musclesPrimary.value();
    const secondary = tokens.musclesSecondary.value();
    const muscles = (state.fields.muscles && typeof state.fields.muscles === 'object')
      ? { ...state.fields.muscles } : {};
    if (primary.length) muscles.primary = primary; else delete muscles.primary;
    if (secondary.length) muscles.secondary = secondary; else delete muscles.secondary;
    fields.muscles = Object.keys(muscles).length ? muscles : null;

    return { movementId, title, fields, errors };
  }

  /** The request body — omit-empty on create, clear-empty on update (as M3 does). */
  function buildBody({ create }, movementId, title, fields) {
    const body = { movementId, title, scope: 'global' };
    const put = (k, val, empty) => {
      const isEmpty = val == null || val === '' || (Array.isArray(val) && val.length === 0);
      if (create) { if (!isEmpty) body[k] = val; }
      else body[k] = isEmpty ? empty : val;
    };
    for (const k of LIST_FIELDS) put(k, fields[k], null);
    for (const k of Object.keys(ENUMS)) put(k, fields[k], '');
    for (const k of Object.keys(MULTIS)) put(k, fields[k], null);
    put('implements', fields.implements ?? null, null);
    put('muscles', fields.muscles, null);
    return body;
  }

  function showErrors(list) {
    errorBox.innerHTML = '';
    for (const msg of list) errorBox.append(h('li', { text: msg }));
    errorBox.hidden = list.length === 0;
  }
  function setStatus(msg, kind) {
    status.textContent = msg;
    status.hidden = !msg;
    status.dataset.kind = kind || '';
  }

  let busy = false;
  async function save() {
    if (busy) return;
    const { movementId, title, fields, errors } = collect();
    showErrors(errors);
    if (errors.length) { setStatus('', ''); return; }

    busy = true;
    saveBtn.disabled = true;
    cancelBtn.disabled = true;
    if (duplicateBtn) duplicateBtn.disabled = true;

    // A duplicate must never overwrite an existing row. Production PocketBase
    // 400s on the unique `movementId` index, but the mock `/api` upserts, so the
    // guard lives here: re-find the id before the `POST` and refuse if it is
    // taken (whether the curator left it as the source id or typed another that
    // already exists). A clean inline message beats a silent clobber or a raw
    // 400. `state.duplicateFromId` is only set in Duplicate mode.
    if (state.duplicateFromId != null) {
      try {
        const clash = await api.getMovementByMovementId(movementId);
        if (clash) {
          showErrors([`A movement with id “${movementId}” already exists — give the copy a new id.`]);
          setStatus('', '');
          busy = false;
          saveBtn.disabled = false;
          cancelBtn.disabled = false;
          if (duplicateBtn) duplicateBtn.disabled = false;
          controls.movementId.focus();
          return;
        }
      } catch { /* the read failing is not proof the id is free — fall through and let the write decide */ }
    }

    setStatus('Saving…', 'busy');
    try {
      let saved;
      if (state.mode === 'create') {
        saved = await api.createMovement(buildBody({ create: true }, movementId, title, fields));
      } else {
        let pbId = state.pbId;
        if (!pbId) {
          const found = await api.getMovementByMovementId(movementId);
          pbId = found?.id ?? null;
        }
        saved = pbId
          ? await api.updateMovement(pbId, buildBody({ create: false }, movementId, title, fields))
          : await api.createMovement(buildBody({ create: true }, movementId, title, fields));
      }
      setStatus('Saved.', 'ok');
      onSaved?.(movementRecordToEntry(saved), saved);
    } catch (e) {
      setStatus(e?.message || 'The save failed.', 'error');
    } finally {
      busy = false;
      saveBtn.disabled = false;
      cancelBtn.disabled = false;
      if (duplicateBtn) duplicateBtn.disabled = false;
    }
  }

  async function del() {
    if (busy) return;
    if (!confirm(`Delete the movement “${state.movementId}”? It can be restored by an admin.`)) return;
    busy = true;
    saveBtn.disabled = true;
    cancelBtn.disabled = true;
    deleteBtn.disabled = true;
    if (duplicateBtn) duplicateBtn.disabled = true;
    setStatus('Deleting…', 'busy');
    try {
      await onDelete();
      // The host closes and refreshes on success; nothing more to do here.
    } catch (e) {
      setStatus(e?.message || 'The delete failed.', 'error');
      busy = false;
      saveBtn.disabled = false;
      cancelBtn.disabled = false;
      deleteBtn.disabled = false;
      if (duplicateBtn) duplicateBtn.disabled = false;
    }
  }

  saveBtn.onclick = () => save();
  cancelBtn.onclick = () => onCancel?.();
  if (deleteBtn) deleteBtn.onclick = () => del();
  if (duplicateBtn) duplicateBtn.onclick = () => { if (!busy) onDuplicate(); };

  return {
    destroy() {
      document.removeEventListener('keydown', onDocKey, true);
      document.removeEventListener('pointerdown', onDocPointer, true);
      document.removeEventListener('scroll', onScroll, true);
      for (const t of Object.values(tokens)) t.destroy();
      container.innerHTML = '';
    },
    // The title, in both modes: in create mode the id fills itself from it.
    focus() { controls.title.focus(); },
  };
}
