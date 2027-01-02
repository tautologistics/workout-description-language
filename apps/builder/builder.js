/**
 * The builder: parse, modify, generate — over one document.
 *
 * The design decision worth stating is what *not* to build. A GUI with a field
 * per property — reps here, load there, a dropdown for laterality — would always
 * lag the grammar, and the grammar is the interesting part. `21-15-9`, `each
 * arm`, `@ 85% 1RM`, `reversed`: every one of those would need a widget, and the
 * day the spec grows another the builder silently cannot express it.
 *
 * So the outline gives you *shape* — order, nesting, copies, deletion — because
 * those are the operations that are genuinely fiddly to do by hand in text.
 * Everything a line says stays a line you type, with the movement registry as
 * autocomplete and the parser reporting what it understood. What there is to
 * press beside it, like − and + on a number, is read off the line itself.
 *
 * The text is the document. Structural operations splice the lines array in
 * place rather than regenerating from the AST, so comments, blank lines and your
 * own spacing survive being dragged around. Canonicalising is a button, not a
 * side effect of clicking something else.
 */

import { readTree } from '../../build/web/core/headers.js';
import {
  add as addLines, move as moveLines, moveTo as moveToLine, remove as removeLines,
  duplicate as duplicateLines, group as groupLines, ungroup as ungroupLines, removeAll, logicalText, replaceLogical, logicalEnd,
} from '../../build/web/core/edit.js';
import { joinWeight, numbersIn, nudge, splitWeight } from '../../build/web/core/line-numbers.js';
import { parse } from '../../build/web/core/parse.js';
import { wdl } from '../../build/web/core/grammar/parser.js';
import { blockModifierOptions, blockKindCompletions, blockTypes, retyped } from '../../build/web/core/block-affordances.js';
import { format, headerText } from '../../build/web/core/format.js';
import { compile } from '../../build/web/core/timeline.js';
import { formatQuantity, formatCount } from '../../build/web/core/units.js';
import { isImplement } from '../../build/web/core/sizes.js';
import { validate } from '../../build/web/core/validate.js';
import { run, roundLabel } from '../../build/web/core/run.js';
import { describe } from '../../build/web/core/describe.js';
import { provide, has } from '../../build/web/core/env.js';
import { isNewer, WDL_VERSION } from '../../build/web/core/version.js';
import { defaultRegistry } from '../../build/web/core/registry.js';
import { fold, foldTokens, depluralize, TOKEN_EXPANSIONS } from '../../build/web/core/fold.js';
import { parseGoals, check } from '../../build/web/core/goals.js';
import { exposures, muscleLoad, musclesFor, muscles } from '../../build/web/core/muscles.js';
import { mountBody, paintBody, aggregateStates, highlightStates, heatStates, heatColor, attachZoom } from '../shared/body-map.js';
import {
  currentUser, currentHandle, beginGoogleSignIn, refreshAuth, signOut,
  listMine, getById as pbGetById, getByAnyId, create as pbCreate, update as pbUpdate,
  remove as pbRemove, shareUrl, linkKey, searchWorkouts, getHandle,
  listMovements, createMovement, updateMovement, getMovementByMovementId, removeMovement,
  createEquipmentTerm, createPatternTerm,
} from '../shared/pocketbase.js';
import { createMovementEditor, movementRecordToEntry, movementEntryToRecord } from '../shared/movement-editor.js';
import { indexOfMovementId, layerMovements, overlayRow } from '../shared/movement-layers.js';
import { equipmentVocab, patternVocab } from '../shared/vocab.js';
import { LIBRARIES } from '../shared/libraries.js';
import { readParts, rowParts } from '../shared/workout-parts.js';
import { partNodes } from '../shared/workout-text.js';
import { savePlan, withIdHandle } from '../shared/workout-id.js';
import { copyLink } from '../shared/copy-link.js';
import { askReport, CONTACT } from '../shared/report.js';
import * as sets from '../shared/sets.js';
import * as fragments from '../shared/set-fragments.js';
import * as goalsStore from '../shared/goals-store.js';
import { editHistory, changedAt, draftStore, handedOver, markOf } from '../shared/edit-history.js';
import { drawer } from './drawer.js';
import { addSheet } from './add-sheet.js';
import { asked, written, swapped, blockAsked, loadsAsked, restsAsked, similar, partsOf } from './add-line.js';
import { rowDrag } from './row-drag.js';

const GRAMMAR = '../../spec/grammar.ohm';
const REGISTRY = '../../registry/movements.json';
const CANONICAL = '../../registry/movements.canonical.json';
const MUSCLES = '../../registry/muscles.json';
const el = (id) => document.getElementById(id);

// The grammar, before anything else and with a top-level `await`, because
// `parse` *is* the grammar and this module's first render calls it. The registry
// fetches below are allowed to fail and take a feature with them; this one is
// not, so it is awaited here rather than raced with the first draw. A failure
// leaves a page that says so instead of a page whose buttons quietly do nothing.
try {
  const source = await fetch(new URL(GRAMMAR, location.href))
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${r.status} ${r.statusText}`))));
  provide({ grammar: () => source });
} catch (e) {
  document.body.textContent = `Cannot read ${GRAMMAR} — the parser is that file. ${e.message}`;
  throw e;
}

const START = `5 rounds for time:
  - 10 Push-Up
  - 15 Air Squat
`;

const toLines = (source) => (source || '').replace(/\n$/, '').split('\n');

/** The document, as lines. Everything else is derived. */
let lines = toLines(START);

/**
 * Every step that got the document here, and the draft of it kept on this
 * device (DEC-055). Every edit goes through `change`, and every document that is
 * opened through `openDocument`, or it can't be undone and isn't kept.
 */
const history = editHistory(START);
const docLink = copyLink(el('doc-title'));
const drafts = draftStore({ tab: () => sessionStorage, device: () => localStorage, owner: () => currentUser()?.id });

/** The workout this page's address names, if it does, and which version of it the board had changed. */
const wParam = new URLSearchParams(location.search).get('w');
const wVersion = new URLSearchParams(location.search).get('v');

/**
 * The text it carries, if it does. Out of the address at once: from here on it is a draft like any
 * other, and a reload would bring the old text back over the changes. (`history` is this file's own.)
 */
function takeHanded() {
  const source = handedOver(location.hash);
  if (location.hash) globalThis.history.replaceState(globalThis.history.state, '', location.pathname + (wParam ? `?w=${encodeURIComponent(wParam)}` : ''));
  return source;
}
const handed = takeHanded();

// Back to where this tab was before a reload or a sign-in, or else to the last
// thing a closed tab left unsaved. An address that names a workout opens that.
const kept = drafts.reopen();
const sameTab = !!kept && history.restore(kept.history);
const pickedUp = !sameTab && !wParam && !handed && history.restore(drafts.pickUp());
if (sameTab || pickedUp) lines = toLines(history.text);

let keeping = null;
const keepDraft = () => { clearTimeout(keeping); keeping = null; drafts.keep(history, wParam); };
// A phone may drop a page it has put away without another word to it.
addEventListener('pagehide', keepDraft);
document.addEventListener('visibilitychange', () => { if (document.hidden) keepDraft(); });

function showSteps() {
  el('undo').disabled = !history.canUndo;
  el('redo').disabled = !history.canRedo;
}
showSteps();

function stepsChanged() {
  showSteps();
  clearTimeout(keeping);
  keeping = setTimeout(keepDraft, 250);
  renderSave();
}

/** The document after an edit. `typing` names the place being typed in, if any. */
function change(next, typing) {
  lines = next;
  history.edit(text(), typing);
  stepsChanged();
}

/** Open another document in place of this one. `about` is `edit-history.js`'s. */
function openDocument(source, about) {
  const unsaved = history.dirty;
  nameInput.blur();   // what is typed there goes to the workout it was opened on
  lines = toLines(source);
  history.replace(text(), about);
  picked = null;
  stepsChanged();
  render();
  notice(unsaved ? 'Your unsaved changes are one Undo away.' : '', { undo: unsaved });
}

/** The line whose tools are open, and where ⌘K adds. */
let picked = null;
/** The curated registry, for per-row movement suggestions. Empty until it loads. */
let curatedMovements = [];

/**
 * What a block header can take next — the comma modifiers and the kind
 * completions, both read straight off `spec/grammar.ohm` by
 * `block-affordances.ts` so they cannot lag it. Computed once, lazily, because
 * the grammar is provided just after this module's imports and `wdl()` throws
 * before then.
 */
let blockAffordances = null;
const headerAffordances = () => (blockAffordances ??= {
  modifiers: blockModifierOptions(wdl().grammar),
  completions: blockKindCompletions(wdl().grammar),
  types: blockTypes(wdl()),
});

const text = () => `${lines.join('\n')}\n`;

// --- structure ---------------------------------------------------------------

// Every structural operation lives in @wdl/core: they are document edits any
// editor over this format would want, they are the ones with the subtle rules
// about what a thing owns, and they are testable there against the whole corpus
// rather than by clicking around in here.

const apply = (next, line) => { change(next); render(line); };

/** Draw what one of core's edits made of the document, with the row it was about picked. */
function place({ lines: next, line }) {
  if (next === lines) return false;
  apply(next, line);
  return true;
}

const move = (line, dir) => { place(moveLines(lines, line, dir)); };
const duplicate = (line) => { place(duplicateLines(lines, line)); };
const remove = (line) => { takeOut(removeLines(lines, line)); };
/** Draw what is left after a delete, and say how much went. */
function takeOut(next) {
  const count = (list) => list.filter((l) => !/^\s*-?\s*$/.test(l)).length;
  const was = lines;
  if (next.lines === lines) return;
  // What is left of an emptied block is an empty line to type in. Otherwise the
  // tools close: they would open on a line nobody picked.
  const empty = next.lines[next.line - 1]?.trim() === '-';
  apply(next.lines, empty ? next.line : null);
  if (empty && typesAtOnce()) typeInLine(); else rowOf(next.line)?.querySelector('.line').focus({ preventScroll: true });
  const gone = count(was) - count(lines);
  notice(gone > 1 ? `Deleted ${gone} lines.` : 'Deleted a line.', { undo: true });
}

// --- undo --------------------------------------------------------------------

function step(moved) {
  if (!moved) return;
  const { from, to } = moved;
  const { line, end } = changedAt(from.text, to.text);
  const typing = document.activeElement === el('text');
  lines = toLines(to.text);
  stepsChanged();
  notice('');
  // The tools follow the change if they are open, and don't open for it.
  const here = from.doc === to.doc;
  render(here && picked != null ? line : null);
  if (here) rowOf(line)?.scrollIntoView({ block: 'nearest' });
  renderMinePanel();
  if (typing) el('text').setSelectionRange(end, end);
  if (document.activeElement === nameInput) nameInput.value = currentTitle();
}
const undo = () => step(history.undo());
const redo = () => step(history.redo());
el('undo').onclick = undo;
el('redo').onclick = redo;

/**
 * Whether undo means the workout here. A search box, the goal rules and the
 * dialogs keep the browser's own. The workout's fields can't: they are redrawn
 * as you edit, and the browser forgets what it knew of a field that is replaced.
 */
const undoesHere = (target) => !document.querySelector('dialog[open]')
  && (!target.closest?.('input, textarea, select') || !!target.closest('.doc-col'));

addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || e.isComposing || !undoesHere(e.target)) return;
  const key = e.key.toLowerCase();
  const back = key === 'z' && !e.shiftKey;
  if (!back && key !== 'z' && !(key === 'y' && !e.shiftKey)) return;
  e.preventDefault();
  if (back) undo(); else redo();
});
// The same from the browser's Edit menu, or a phone's keyboard.
addEventListener('beforeinput', (e) => {
  if (!/^history(Undo|Redo)$/.test(e.inputType) || !undoesHere(e.target)) return;
  e.preventDefault();
  if (e.inputType === 'historyUndo') undo(); else redo();
});

/** One line at the foot of the page that goes away by itself. */
let noticeTimer = null;
function notice(message, { undo: offer = false } = {}) {
  clearTimeout(noticeTimer);
  el('notice-text').textContent = message;
  el('notice-undo').hidden = !offer;
  el('notice').hidden = !message;
  if (message) noticeTimer = setTimeout(() => { el('notice').hidden = true; }, 8000);
}
el('notice-undo').onclick = undo;

// --- rendering ---------------------------------------------------------------

// --- the text: the colors behind it ----------------------------------------
// A transparent `#text` <textarea> rides over `#text-hl`, a <pre> holding the
// same text in its colors, one element to a line, repainted on every `input`.
// The parts and their colors are the rows' and the workout page's too
// (`../shared/workout-text.js`). They come from the text alone, because a line
// half typed has no parse.

/** Repaint the layer from the textarea's current value and re-sync its scroll.
 *  Cheap (O(text), full re-render) — the document is small. */
function paintTextHl() {
  const ta = el('text');
  el('text-hl').replaceChildren(...readParts(ta.value).map(({ parts }) => {
    const row = document.createElement('div');
    row.append(...(parts.length ? partNodes(parts) : [document.createElement('br')]));
    return row;
  }));
  markText();
  el('text-hl').scrollTop = ta.scrollTop;
  el('text-hl').scrollLeft = ta.scrollLeft;
}

/** The line the caret is on in the text, while the text is being typed in. */
let caretLine = null;

/** Mark the line being worked on in the text, and bring it into view there. */
function markText() {
  const from = caretLine ?? picked;
  const to = from == null ? 0 : caretLine ?? logicalEnd(lines, from);
  const rows = [...el('text-hl').children];
  rows.forEach((row, i) => row.classList.toggle('on', from != null && i + 1 >= from && i + 1 <= to));
  const row = caretLine == null && rows[from - 1];
  if (!row) return;
  const ta = el('text');
  if (row.offsetTop < ta.scrollTop) ta.scrollTop = row.offsetTop - 8;
  else if (row.offsetTop + row.offsetHeight > ta.scrollTop + ta.clientHeight) ta.scrollTop = row.offsetTop + row.offsetHeight - ta.clientHeight + 8;
}

/** The other way round: the caret is in the text, so mark its row. */
function followCaret() {
  const ta = el('text');
  caretLine = document.activeElement === ta ? ta.value.slice(0, ta.selectionStart).split('\n').length : null;
  markText();
  outline.querySelector('.row.at')?.classList.remove('at');
  if (caretLine == null || !lines[caretLine - 1]?.trim()) return;
  let row = null;   // a line can go on over the next one, so its row is the last at or above the caret
  for (const r of outline.querySelectorAll('.row')) if (Number(r.dataset.line) <= caretLine && Number(r.dataset.line) > Number(row?.dataset.line ?? 0)) row = r;
  row?.classList.add('at');
  if (!narrow.matches) row?.scrollIntoView({ block: 'nearest' });
}

/** An edit made in an outline row: redraw everything but the row being typed in. */
function retype(next, typing) {
  change(next, typing);
  paintText();
  renderReading();
  renderReadsAs();
  renderFindings();
  renderBody();
}

/** Set the textarea value from `lines` and repaint the layer with it — the two
 *  always move together, on `render()` and on the outline-row write-back paths
 *  that redraw without a full `render()`. */
function paintText() {
  el('text').value = text();
  paintTextHl();
}

function render(line) {
  if (line !== undefined) picked = line;
  typed = false;
  paintText();
  renderOutline();
  renderReading();
  renderReadsAs();
  renderFindings();
  renderBody();
  const link = el('board');
  link.href = `../display/#${encodeURIComponent(text())}`;
}

/**
 * The part of a row's value that names a movement, trailing modifiers and all.
 * The row can be mid-edit and still deserves suggestions, so this never fails.
 * The grammar says how much of the front is the amount, because an amount is
 * more than digits: `400m Run`, `20 cal Row`, `1min Plank`, `5 x 5 Back Squat`.
 */
function movementFragment(value) {
  const step = value.replace(/^-\s*/, '');
  const digits = step.match(/^[\d:./x%]*\s*/i)[0].length;
  if (!digits) return step;
  const read = wdl().tryStep(step);
  if (!read.ok) return step.slice(digits);
  const { movement } = read.value;
  const at = movement ? step.indexOf(movement, digits) : step.length;
  return step.slice(at < 0 ? digits : at);
}

/**
 * Normalize a string for a builder-side movement *search* — a substring / prefix
 * test, not core's exact-key lookup — by reusing the core primitives so the
 * palette agrees with `Registry.resolve()` about what counts as the same name:
 *
 *   - `foldTokens()` — NFKD, lowercase, split on every non-alphanumeric run, and
 *     drop the same stopwords core drops (`and/or/the/a/of/to/with`). So
 *     `bent-over row`, `bent over row` and `bent  over row` fold together, and
 *     `clean and jerk` == `clean jerk`.
 *   - `TOKEN_EXPANSIONS` — `bb`→`barbell`, `db`→`dumbbell`, `t2b`→`toestobar`, …
 *     mapped per folded token exactly as `resolve()` layer 2 does, so a typed
 *     `bb bent over row` reaches the full-word haystack. Applied on both the
 *     query and the candidate text, so it stays symmetric — a stored `bb row`
 *     alias is also reachable by typing `barbell`.
 *   - `depluralize()` — the folded-key plural rules, so `bent over rows` folds
 *     to the same key as `bent over row`.
 *
 * Joins with nothing; the caller does `includes` / `startsWith` on the result,
 * so partial-word matching (`thrust` → `Thruster`) still works — this does not
 * become an exact match.
 */
const searchKey = (s) =>
  depluralize(foldTokens(s).tokens.map((t) => TOKEN_EXPANSIONS[t] ?? t).join(''));

const far = (m, q) => (searchKey(m.title).startsWith(q) ? m.title.length : Infinity);

/** Curated movements whose name plausibly matches what is being typed, either way. */
const movementSuggestions = (fragment) => {
  const q = searchKey(fragment);
  if (!q) return [];
  return curatedMovements
    .filter((m) => {
      const t = searchKey(m.title);
      return t.startsWith(q) || q.startsWith(t) || t.includes(q);
    })
    // Names that start with what was typed come first, the shortest of them on top.
    .sort((a, b) => far(a, q) - far(b, q) || 0)
    .slice(0, 20);
};

/** Rows that say something about the workout and are no work: they can just go. */
const SAYS = /^(?:[#@]|(?:score|on cap|tiebreak|loads|rests)\s*:|rest\b.*\bbetween\b.*\bsets?\b)/i;

/**
 * The directive keys the builder recognises on a zero-indent `@` line. This is
 * a *convention*, not grammar — `directiveKey = nameChar+` accepts anything —
 * so there is nothing to enumerate and the list is hand-held, one description
 * each. `fill` is what a pick lands (caret goes to its end): `@id ` leaves the
 * caret past the space ready for the value; `@x-` leaves it right after the
 * dash to finish the extension key. `@tiebreak` is deliberately absent — it is
 * a mid-line step marker (spec §9.6), never a preamble line.
 */
const DIRECTIVE_KEYS = [
  { key: '@wdl', fill: `@wdl ${WDL_VERSION}`, desc: 'syntax version, for a file that goes to other tools' },
  { key: '@id', fill: '@id ', desc: 'stable workout id, often namespace:slug' },
  { key: '@date', fill: '@date ', desc: 'when it was performed / written' },
  { key: '@tags', fill: '@tags ', desc: 'comma-separated labels' },
  { key: '@author', fill: '@author ', desc: 'who wrote it' },
  { key: '@x-', fill: '@x-', desc: 'an extension attribute (e.g. @x-gym:…)' },
];

/** Recognised directive keys matching the key fragment typed so far (the text
 *  up to the first space). `@` alone offers all of them; `@x-anything` keeps
 *  matching the `@x-` entry. */
const directiveKeySuggestions = (value) => {
  const frag = (value.split(' ', 1)[0] || '').toLowerCase();
  return DIRECTIVE_KEYS.filter(({ key }) => {
    const k = key.toLowerCase();
    return k.startsWith(frag) || frag.startsWith(k);
  });
};

/**
 * The curated entry a movement name actually resolves to — what a row's
 * modifier affordance reads, as opposed to `movementSuggestions`' fuzzy match
 * while typing a name. Goes through `Registry.resolve()`, the same
 * alias/plural/abbreviation/token-set pipeline the parser and `validate` use
 * (movement_registry_design.md §3), so an alias (`DB Curl`) or a plural
 * (`Dumbbell Curls`) finds the same entry the exact title does — an earlier
 * version of this function did a bare exact-title match and missed both.
 * `has('movements')` guards the window before the registry fetch resolves,
 * when `defaultRegistry()` would otherwise throw.
 */
const movementEntry = (title) => {
  if (!title || !has('movements')) return undefined;
  const resolution = defaultRegistry().resolve(title);
  return resolution.status === 'ok' ? resolution.entry : undefined;
};

/**
 * How many characters at the start of `fragment` the movement name occupies —
 * the seam a `»`-panel modifier splices in right after. When the typed name is
 * `entryTitle` verbatim that is `entryTitle.length`; when it is a plural or
 * other inflected form of it (`Dumbbell Snatches` for entry `Dumbbell Snatch`,
 * `Deadlift's` …) the match extends through the trailing letters/apostrophe of
 * that same word, so the token lands after the whole typed word rather than
 * mid-word (`Dumbbell Snatch (each side) es`). A name that does not start with
 * the title at all (an alias like `DB Snatch`) has no reliable seam, so the
 * caller's fallback of the whole fragment stands.
 */
const titleMatchLen = (fragment, entryTitle) => {
  if (!fragment.toLowerCase().startsWith(entryTitle.toLowerCase())) return fragment.length;
  const [tail] = fragment.slice(entryTitle.length).match(/^[a-z']*/i);
  return entryTitle.length + tail.length;
};

/** Whether a line says a weight that has no `@`, like `5x5x225lb Back Squat`. */
const weightOn = (line) => parse(line).workout.body.some((n) => n.node === 'step' && n.targets.length > 0);

/**
 * What one curated movement supports, as insertable defaults — derived from
 * the registry so this can never lag the grammar the way a hand-maintained
 * field per property would (see the file header). Canonical text per
 * movement_registry_design.md §6 (laterality) and spec §4 (measured output).
 * `equipment` is returned for context only; nothing inserts it.
 */
const movementModifiers = (entry) => {
  // Shown even when only one mode is listed: without a `defaultLaterality`,
  // the parser has nothing to assume (movement_registry_design.md §6) — a
  // single-mode entry still needs the mode written, it just has no choice
  // among alternatives.
  // `per-side` inserts the parenthesised form (`(each side)` / `(each arm)` /
  // `(each direction)`), canonical since queue item 13b (DEC-019), and names the
  // axis the count runs across from `entry.lateralityAxis` — `arm|leg|side|hand|
  // direction`, a curated field (queue item 13a-curation) with a `side` fallback
  // when the movement has not been vetted for it.
  const axis = entry.lateralityAxis ?? 'side';
  const laterality = (entry.laterality ?? []).map((mode) => ({
    text: mode === 'split' ? '(split)' : mode === 'per-side' ? `(each ${axis})` : '(both)',
    label: mode === 'split' ? 'count divided across sides'
      : mode === 'per-side' ? (entry.lateralityAxis ? `full count each ${axis}` : 'full count per side')
      : 'both sides together',
    isDefault: mode === entry.defaultLaterality,
  }));
  const measures = (entry.measures ?? []).map((mode) => ({
    text: `, count ${mode === 'calories' ? 'cal' : mode}`,
    label: mode === 'calories' ? 'measured in calories' : 'measured in distance',
  }));
  // The per-implement seed keeps the `Nx` from `entry.implements` — real
  // information (how many implements) the author would otherwise have to know to
  // type, and a bare `@ Nx` with no weight round-trips clean through parse +
  // Canonicalise + diagnostics (a bare `@ ` alone is an *unreadable step* until
  // a weight follows, so dropping the seed would read worse, not better). What
  // was cryptic mid-edit was the *reading* of `@ 2x`, not its validity — so the
  // label names the finished shape and `applyModifier` drops a transient hint by
  // the caret after the pick.
  const load = entry.load
    ? entry.load === 'per-implement' && entry.implements
      ? {
          text: `@ ${entry.implements}x`,
          label: `load, per implement (${entry.implements}) — then type the weight: @ ${entry.implements}x35lb`,
          perImplement: entry.implements,
        }
      : { text: '@ ', label: 'takes a load' }
    : null;
  // Array.isArray, not just `?? []`: registry/movements.json carried
  // `equipment` as a bare string on 669 entries until 2026-08-25 (a curated
  // seed-file inconsistency `scripts/build-movements.mjs` only normalizes on
  // the canonical merge, not here) — `?? []` lets a truthy string straight
  // through, and `.join` below then throws. See lessons-learned.md.
  const equipment = Array.isArray(entry.equipment) ? entry.equipment : [];
  return { laterality, measures, load, equipment };
};

// Laterality modes are mutually exclusive (spec §4): a title line carries at
// most one, written either parenthesised — `(both)` / `(split)` / `(per-side)` /
// `(total)` (the grammar's `lateralityWord`) or `(each <limb>)` (the grammar's
// `laterality -- perSide`; `limbWord = arm|leg|side|hand|direction`, the
// canonical per-side form since queue item 13b) — or inline as the still-read
// bare `each|per <limb>` (the grammar's `trailingQualifier -- limb`). The `»`
// panel is an editor, so applying a laterality pick *replaces* whatever is
// already there rather than appending a second, contradictory token — and
// re-picking the mode already on the line clears it (toggle off).
const LATERALITY_RE = /\s*(?:\((?:both|split|per-side|total)\)|\((?:each|per)\s+(?:arm|leg|side|hand|direction)\)|\b(?:each|per)\s+(?:arm|leg|side|hand|direction)\b)/i;
// The measured-output comma modifier (`, count cal` / `, count distance`, and
// the `calories` / `reps` spellings): `s.measures` holds exactly one value, so
// a pick replaces any existing one the same way.
const MEASURE_RE = /\s*,\s*count\s+(?:cal|calories|distance|reps)\b/i;

/** The mutually-exclusive mode a laterality token (or a panel addition) denotes,
 *  so a re-pick of the same mode toggles off. Every `each|per <limb>` form,
 *  the parenthesised `(each <limb>)` form and the `(per-side)` spelling fold to
 *  `per-side`. */
const lateralityMode = (token) => {
  const m = token.trim().toLowerCase().match(/^\((both|split|total)\)$/);
  return m ? m[1] : 'per-side';
};
/** The measured-output mode a `, count <word>` token (or addition) denotes;
 *  `calories` and `cal` are the same mode. */
const measureMode = (token) =>
  token.trim().toLowerCase().replace(/^,\s*count\s+/, '').replace(/^calories$/, 'cal');

// --- the outline ---------------------------------------------------------------
// The workout as rows, a block as a box around what it holds. A row is plain
// text until it is picked; then `#line-tools` opens for it: the line as text to
// type in, its numbers with − and +, what else it can take, and where it goes.
// There is one set of tools, under the picked row, or at the foot of the screen
// where there is no room beside the thumb.

const outline = el('outline');
const tools = el('line-tools');
const lineInput = el('line-text');
const suggestions = el('line-suggestions');

/** No room for a column beside the workout: the tools dock at the foot of the screen. */
const narrow = matchMedia('(max-width: 820px)');
/** A keyboard is at hand, so picking a line starts typing in it. */
const typesAtOnce = () => !narrow.matches && matchMedia('(pointer: fine)').matches;

/** The margin, which on a phone is a drawer. */
const margin = el('margin');
const details = drawer({ panel: margin, handle: el('pull'), opener: el('mini'), onChange: () => fitFoot() });
/** Which of the blocks and the text a phone shows. A computer always shows the blocks. */
let shownView = 'outline';

/** What the parser makes of each line, for the rows and the tools. */
let read = { parts: [], movementOf: new Map(), blockOf: new Map(), kindOf: new Map(), errorOf: new Map() };
function readOutline() {
  const { workout, errors } = parse(text());
  // Keyed by the AST's own line numbers. The row kind is driven off the parse
  // wherever the parse distinguishes it: a step, a rest, a `section` (the inert
  // labelled container `conditioning:` produces) or a `header` (every other
  // block). What the parser folds away is classed from the text, in `kindOfRow`.
  read = { parts: readParts(text()), movementOf: new Map(), blockOf: new Map(), kindOf: new Map(), errorOf: new Map() };
  for (const e of errors) if (!read.errorOf.has(e.line)) read.errorOf.set(e.line, e.message);
  const collect = (nodes) => {
    for (const n of nodes) {
      if (n.node === 'step') { read.movementOf.set(n.line, n.movement); read.kindOf.set(n.line, 'step'); }
      else if (n.made) collect(n.children ?? []);   // written on a movement's line, which is that movement's row
      else if (n.node === 'rest') read.kindOf.set(n.line, 'rest');
      else if (n.node === 'block') {
        read.blockOf.set(n.line, n);
        read.kindOf.set(n.line, n.type === 'section' ? 'section' : 'header');
        if (n.rests) read.kindOf.set(n.rests.line, 'rest');
        collect(n.children);
      } else if (n.node === 'interrupt') { read.kindOf.set(n.line, 'header'); collect(n.body); }
    }
  };
  collect(workout.body);
  if (workout.rests) read.kindOf.set(workout.rests.line, 'rest');
}

/** A line that doesn't parse is still a header if it ends like one, or else a step. */
const kindOfRow = (line, value) => (value.startsWith('//') ? 'comment'
  : value.startsWith('#') ? 'title'
  : value.startsWith('@') ? 'directive'
  : read.kindOf.get(line) ?? (value.endsWith(':') ? 'header' : 'step'));

/** What stands where the name goes while there is none. Only ever shown, never written. */
const NAME_IT = 'Name of workout';

/** The line as it is read: no `- `, no `#`, no `//` and no colon, each part in its color. */
function rowText(line, value) {
  const instead = value === '-' ? 'Empty line' : /^\/\/\s*$/.test(value) ? 'Empty comment' : /^#+\s*$/.test(value) ? NAME_IT : '';
  if (instead) {
    const e = document.createElement('i');
    e.textContent = instead;
    return [e];
  }
  const parts = rowParts(read.parts.slice(line - 1, logicalEnd(lines, line)));
  // The `@` stays on the line of its weight.
  return partNodes(parts.map((p) => (p.part === 'load' ? { ...p, text: p.text.replace(/^@ /, '@\u00a0') } : p)));
}

const rowOf = (line) => (line == null ? null : outline.querySelector(`.row[data-line="${line}"]`));

/** Write one row from what its line says now. */
function paintRow(row) {
  const line = Number(row.dataset.line);
  const value = logicalText(lines, line);
  const kind = kindOfRow(line, value);
  row.dataset.kind = kind;
  row.classList.toggle('bad', read.errorOf.has(line));
  const on = grouping ? isGrouped(row) : line === picked;
  row.classList.toggle('on', on);
  row.classList.toggle('stays', !!grouping && !canGroup(row));
  const say = row.querySelector('.line');
  say.replaceChildren(...rowText(line, value));
  say.setAttribute(grouping ? 'aria-pressed' : 'aria-expanded', String(on));
  say.removeAttribute(grouping ? 'aria-expanded' : 'aria-pressed');
}

const GRIP = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>';

function makeRow(line, { grip = true } = {}) {
  const row = document.createElement('div');
  row.className = 'row';
  row.dataset.line = String(line);
  row.innerHTML = `<span class="${grip ? 'grip' : 'no-grip'}" aria-hidden="true">${grip ? GRIP : ''}</span><button type="button" class="line"></button>`;
  paintRow(row);
  return row;
}

/** Said of the workout and not work in it: it stays where it is written. */
const STAYS = /^(?:[#@]|(?:score|on cap|tiebreak|variants|loads|rests)\s*:|rest\b.*\bbetween\b.*\bsets?\b)/i;

function renderOutline() {
  const held = focusInTools();
  setGrouping(null);   // it went by lines that may have moved
  if (outline.contains(tools)) el('dock').append(tools);   // or clearing the rows would take it along
  readOutline();
  if (picked != null && !lines[picked - 1]?.trim()) picked = null;

  const isCommentLine = (i) => /^\s*\/\//.test(lines[i - 1] ?? '');
  // `readTree` folds an own-line comment into the next real line and has no
  // node for it, so its row is made here, above the thing it is about.
  const shown = new Set();
  const commentRow = (k) => {
    shown.add(k);
    const row = makeRow(k);
    row.dataset.comment = '';
    return row;
  };

  const walk = (nodes, box, fixed) => {
    for (const n of nodes) {
      if (!n.line) continue;   // the synthetic node trailing comments produce
      const item = document.createElement('div');
      item.className = 'item';
      item.dataset.line = String(n.line);
      const stays = fixed || STAYS.test(n.text);
      if (stays) item.dataset.fixed = '';

      const above = [];
      for (let k = n.line - 1; k >= 1; k--) {
        if (!lines[k - 1].trim()) continue;
        if (!isCommentLine(k)) break;
        if (!shown.has(k)) above.unshift(k);
      }
      item.append(...above.map(commentRow), makeRow(n.line, { grip: !stays }));

      const holds = !!n.opens;
      if (holds || n.children.length) {
        item.classList.add('block');
        const kids = document.createElement('div');
        kids.className = 'kids';
        kids.dataset.end = String(n.line);
        walk(n.children, kids, stays);
        item.append(kids);
        if (holds && !stays) {
          const add = document.createElement('button');
          add.type = 'button';
          add.className = 'add-here';
          add.dataset.into = String(n.line);
          add.textContent = `+ Add to ${n.text.replace(/^-\s+/, '').replace(/:$/, '')}`;
          item.append(add);
        }
      }
      box.append(item);
    }
  };

  const all = document.createElement('div');
  all.className = 'kids';
  all.dataset.end = '';
  walk(readTree(text()), all, false);
  // Comments with nothing after them have nothing to stand above.
  for (let k = 1; k <= lines.length; k++) if (isCommentLine(k) && !shown.has(k)) all.append(commentRow(k));
  outline.querySelector(':scope > .kids').replaceWith(all);
  outline.classList.toggle('named', titleLine() != null);

  showTools();
  held?.();
}

// --- a name for a workout that has none ---
// A box to type it in, at the top of the rows. The name is written as it is
// typed. Its row stands aside until the box is left, so that leaving it draws
// nothing anew under a press that is on its way to something.

const nameInput = el('name');
/** The line with the workout's name, or null. */
function titleLine() {
  const i = lines.findIndex((l) => /^\s*#/.test(l));
  return i < 0 ? null : i + 1;
}

function rename(name) {
  const line = titleLine();
  const first = readTree(text()).find((n) => n.line)?.line ?? null;
  const next = !name ? (line ? removeLines(lines, line).lines : lines)
    : line ? lines.map((l, i) => (i === line - 1 ? `# ${name}` : l))
    : moveToLine(lines, `# ${name}`, first, first ? 'before' : 'end').lines;
  if (next === lines) return;
  change(next, 'name');
  render(null);
}

nameInput.addEventListener('input', () => rename(nameInput.value.replace(/^[#\s]+/, '').trimEnd()));
nameInput.addEventListener('focus', () => { pickLine(null); outline.classList.add('naming'); });
nameInput.addEventListener('blur', () => { outline.classList.remove('naming'); nameInput.value = ''; });
nameInput.addEventListener('keydown', (e) => {
  if (e.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
  e.preventDefault();
  const line = titleLine();
  nameInput.blur();
  rowOf(line)?.querySelector('.line').focus({ preventScroll: true });
});

/** Start typing the name, in its row if it has an empty one. */
function startNaming() {
  if (typed) render();
  if (shownView !== 'outline') setView('outline');
  const line = titleLine();
  if (line) pickLine(line, { type: true }); else nameInput.focus();
}

/** Pick a line, or none. With `type`, start typing in it. */
function pickLine(line, { type = false } = {}) {
  stopGrouping();
  const was = rowOf(picked);
  picked = line;
  if (was) paintRow(was);
  if (rowOf(line)) paintRow(rowOf(line));
  showTools();
  markText();
  if (line == null) return;
  if (type) typeInLine(); else rowOf(line)?.querySelector('.line').focus({ preventScroll: true });
}

function typeInLine(at = lineInput.value.length) {
  lineInput.focus({ preventScroll: true });
  lineInput.setSelectionRange(at, at);
}

// --- the picked line's tools ---

const ICONS = {
  swap: '<path d="M4 8h14l-3-3M20 16H6l3 3"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  insert: '<path d="M4 5h16M12 10v10M7 15h10"/>',
  group: '<path d="M8 4H5v16h3M16 4h3v16h-3M9 9h6M9 15h6"/>',
  ungroup: '<path d="M8 4H5v16h3" stroke-dasharray="3 3"/><path d="M11 9h8M11 15h8"/>',
  cancel: '<path d="m6 6 12 12M18 6 6 18"/>',
  delete: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
};

function button(key, label, act, { className = '', icon, say } = {}) {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.key = key;
  b.className = className;
  if (icon) b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[icon]}</svg>`;
  b.append(label);
  if (say) { b.title = say; b.setAttribute('aria-label', say); }
  b.onclick = act;
  return b;
}

/** Put the tools where the picked line is, showing what it can take. */
function showTools() {
  const row = rowOf(picked);
  if (!row) picked = null;
  tools.hidden = !row;
  closeSuggestions();
  setHint('');
  if (row) {
    const dock = el('dock');
    if (narrow.matches) { if (tools.parentElement !== dock) dock.append(tools); }
    else if (row.nextElementSibling !== tools) row.after(tools);
    const value = logicalText(lines, picked);
    lineInput.value = value === '-' ? '- ' : value;   // an empty line, ready to type in
    showControls();
  } else el('dock').append(tools);
  fitFoot();
  if (row && !tools.contains(document.activeElement)) reveal(row);
}

const reveal = (row) => {
  row.scrollIntoView({ block: 'nearest' });
  if (!narrow.matches) tools.scrollIntoView({ block: 'nearest' });
};

/** Everything in the tools but the text, which may be being typed in. */
function showControls() {
  if (grouping) { showGrouping(); return; }
  const line = picked;
  const value = lineInput.value;
  const error = read.errorOf.get(line);
  el('line-error').hidden = !error;
  el('line-error').textContent = error ?? '';

  el('line-numbers').replaceChildren(...numbersIn(value).map((n, i) => {
    const press = (dir) => () => {
      change(replaceLogical(lines, line, nudge(value, n, dir)), `number ${line} ${i}`);
      render(line);
    };
    const box = document.createElement('span');
    box.className = 'num';
    const shown = document.createElement('output');
    shown.textContent = n.text;
    const less = button(`less ${i}`, '−', press(-1), { say: `Less than ${n.text}` });
    less.disabled = nudge(value, n, -1) === value;
    if (n.who) {
      const who = document.createElement('span');
      who.className = 'who';
      who.textContent = n.who === 'women' ? 'Women' : 'Men';
      box.append(who);
    }
    box.append(less, shown, button(`more ${i}`, '+', press(1), { say: `More than ${n.text}` }));
    return box;
  }));

  showChips('line-types', typeChips(line, value));
  showChips('line-chips', [...weightChips(value), ...lineChips(line, value)]);

  const can = (dir) => moveLines(lines, line, dir).lines !== lines;
  const acts = [
    button('swap', 'Swap', () => openSwap(line), { icon: 'swap', say: 'Swap the movement' }),
    button('up', 'Up', () => move(line, -1), { icon: 'up' }),
    button('down', 'Down', () => move(line, 1), { icon: 'down' }),
    button('copy', 'Copy', () => duplicate(line), { icon: 'copy' }),
    button('insert', 'Insert', () => openAdd(), { icon: 'insert', say: 'Insert a line after this one (Ctrl or ⌘ K)' }),
    button('group', 'Group', () => startGrouping(line), { icon: 'group', say: 'Group: put lines in a block' }),
    button('ungroup', 'Ungroup', () => ungroup(line), { icon: 'ungroup', say: 'Ungroup: take the block away and keep its lines' }),
    button('delete', 'Delete', () => remove(line), { icon: 'delete' }),
  ];
  acts[1].disabled = !can(-1);
  acts[2].disabled = !can(1);
  acts[3].disabled = STAYS.test(value);
  const row = rowOf(line);
  const has = { swap: namesMovement(line), insert: !!placeOf(line).after, group: canGroup(row), ungroup: canGroup(row) && isBlockRow(row) };
  el('line-acts').replaceChildren(...acts.filter((b) => has[b.dataset.key] ?? true));
}

function showChips(where, chips) {
  el(where).replaceChildren(...chips.map((c, i) => {
    const b = button(`${where} ${i}`, c.label, c.act, { className: 'line-chip', say: c.say });
    if (c.on !== undefined) b.setAttribute('aria-pressed', String(c.on));
    b.disabled = !!c.disabled;
    return b;
  }));
}

// --- blocks: around lines, away again, and into another type ---

/** The lines picked to go in a block together, or null when that isn't going on. */
let grouping = null;
const setGrouping = (next) => {
  grouping = next;
  outline.classList.toggle('grouping', !!next);
  tools.classList.toggle('grouping', !!next);
};

const isBlockRow = (row) => !!row.closest('.item')?.classList.contains('block') && row.parentElement.dataset.line === row.dataset.line;
/** Work can go in a block. The title, a score, the loads and the variants can't, and a comment goes with what it is above. */
const canGroup = (row) => row.dataset.comment === undefined && !/^(?:title|directive|comment)$/.test(row.dataset.kind)
  && row.closest('.item').dataset.fixed === undefined;
/** Picked itself, or in a block that is. */
const isGrouped = (row) => {
  for (let item = canGroup(row) ? row.closest('.item') : null; item; item = item.parentElement.closest('.item')) {
    if (grouping.has(Number(item.dataset.line))) return true;
  }
  return false;
};

const paintRows = () => { for (const row of outline.querySelectorAll('.row')) paintRow(row); };

function startGrouping(line) {
  if (typed) render();
  setGrouping(new Set([line]));
  paintRows();
  showTools();
  rowOf(line)?.querySelector('.line').focus({ preventScroll: true });
}

function stopGrouping() {
  if (!grouping) return;
  setGrouping(null);
  paintRows();
}

/** Pick one more line for the block, or leave it out again. */
function toggleGrouped(row) {
  const line = Number(row.dataset.line);
  if (!canGroup(row)) return;
  if (grouping.has(line)) grouping.delete(line);
  else if (!isGrouped(row)) {
    // What is in a block goes along with it.
    for (const inside of row.closest('.item').querySelectorAll('.item')) if (isBlockRow(row)) grouping.delete(Number(inside.dataset.line));
    grouping.add(line);
  }
  paintRows();
  showControls();
  fitFoot();
}

function showGrouping() {
  const picks = [...grouping];
  setHint(`${picks.length} picked. Press the lines that go together, then the block to put them in.`);
  el('line-error').hidden = true;
  el('line-numbers').replaceChildren();
  el('line-types').replaceChildren();
  showChips('line-chips', headerAffordances().types.map((t) => ({
    label: t.label, say: `${t.label}: ${t.say}`, disabled: !picks.length,
    act: () => {
      if (place(groupLines(lines, picks, `${t.header}:`))) afterType(t);
      else setHint('These lines can’t go in one block.');
    },
  })));
  const drop = button('delete', 'Delete', () => { takeOut(removeAll(lines, picks)); }, { icon: 'delete' });
  drop.disabled = !picks.length;
  const cancel = () => { const line = picked; stopGrouping(); pickLine(line); };
  el('line-acts').replaceChildren(drop, button('cancel', 'Cancel', cancel, { icon: 'cancel' }));
}

function ungroup(line) {
  const was = said(line);
  const next = ungroupLines(lines, line);
  if (next.lines === lines) return;
  apply(next.lines, null);
  rowOf(next.line)?.querySelector('.line').focus({ preventScroll: true });
  notice(`Took away “${was}” and kept its lines.`, { undo: true });
}

/** A block's line as what is before its words, the words, and its colon and all after it. */
const headerParts = (value) => value.match(/^(\s*-?\s*)(.*?)(:(?:\s.*)?)?$/).slice(1).map((p) => p ?? '');

/** What the block is, and what else it can be made into. */
function typeChips(line, value) {
  const block = read.blockOf.get(line);
  if (!block) return [];
  const [bullet, , tail] = headerParts(value);
  return headerAffordances().types.map((t) => ({
    label: t.label, say: `${t.label}: ${t.say}`, on: t.is(block),
    act: () => {
      if (t.is(block)) return;
      rewrite(`${bullet}${retyped(block, t, wdl())}${tail || ':'}`);
      afterType(t, block);
    },
  }));
}

/** What is left to say or to type, once a block is of another type. */
function afterType(type, was) {
  const block = read.blockOf.get(picked);
  if (block?.type === 'section') {
    const [bullet, words] = headerParts(lineInput.value);
    lineInput.focus({ preventScroll: true });
    lineInput.setSelectionRange(bullet.length, bullet.length + words.split(',')[0].length);
    setHint('Type the name of this part.');
    return;
  }
  const counts = (kind) => !!block?.children.some((n) => n.node === 'step' && n.quantity.kind === kind);
  if (block?.type === 'ladder' && counts('reps')) setHint(`${type.header} counts for the lines without a count. Take a line’s own count off to use it.`);
  else if (was?.type === 'ladder' && counts('open')) setHint('The lines that went by the ladder have no count now.');
  fitFoot();
}

/** Rewrite the picked line. `at` is where to go on typing, if there is more to type. */
function rewrite(value, at) {
  place({ lines: replaceLogical(lines, picked, value), line: picked });
  if (at !== undefined) typeInLine(at);
}

/** A weight made into the women's and the men's, and back again. */
function weightChips(value) {
  const weights = numbersIn(value).flatMap((n) => {
    const split = splitWeight(value, n);
    // Of the two in a split, the men's has the button, and is the one that stays.
    const joined = n.who === 'men' ? joinWeight(value, n) : null;
    return split ? [{ n, next: split, label: 'Women / men', say: `One weight for women and one for men, from ${n.text}` }]
      : joined ? [{ n, next: joined, label: 'One weight for all', say: `The same weight for women and men, ${n.text}` }] : [];
  });
  return weights.map(({ n, next, label, say }) => ({
    label: weights.length > 1 ? `${label}: ${n.text}` : label, say, act: () => rewrite(next),
  }));
}

/**
 * What the line can take next, as things to press. A step's come from its
 * movement's registry entry and a header's from the grammar
 * (`block-affordances.ts`), so neither can fall behind what the parser accepts.
 */
function lineChips(line, value) {
  const block = read.blockOf.get(line);
  if (block) return headerChips(block, value);
  const movement = read.movementOf.get(line);
  if (!movement || movement === '-') return [];
  const chips = [];
  const entry = movementEntry(movement);
  if (entry) {
    const mods = movementModifiers(entry);
    const NAMES = { split: 'Split', both: 'Both' };
    for (const m of mods.laterality) {
      const mode = lateralityMode(m.text);
      const word = m.text.replace(/^\((.*)\)$/, '$1');
      const now = value.match(LATERALITY_RE);
      chips.push({
        label: NAMES[mode] ?? word[0].toUpperCase() + word.slice(1), say: m.label,
        on: !!now && lateralityMode(now[0]) === mode,
        act: () => rewrite(withModifier(value, entry.title, { addition: m.text, position: 'title' }).next),
      });
    }
    for (const m of mods.measures) {
      const mode = measureMode(m.text);
      const now = value.match(MEASURE_RE);
      chips.push({
        label: `Count ${mode}`, say: m.label, on: !!now && measureMode(now[0]) === mode,
        act: () => rewrite(withModifier(value, entry.title, { addition: m.text, position: 'end' }).next),
      });
    }
    if (mods.load && !value.includes('@') && !weightOn(value) && !numbersIn(value).some((n) => n.who)) {
      chips.push({
        label: 'Add a weight', say: mods.load.label,
        act: () => {
          const { next, caretAt } = withModifier(value, entry.title, { addition: mods.load.text, position: 'load' });
          rewrite(next, caretAt);
          const n = mods.load.perImplement;
          if (n) setHint(`${n}x is a weight in each of ${n}. Now type the weight, like @ ${n}x35lb.`);
        },
      });
    }
  }
  if (!/\bnote:/i.test(value)) {
    chips.push({
      label: 'Add a note', say: 'Words shown with this step',
      act: () => { const next = `${value.trimEnd()}, note: ""`; rewrite(next, next.length - 1); },
    });
  }
  // The movement itself, and not this line of it, for those who may change it.
  if (entry && currentUser()?.admin) {
    const { inDb, tier } = movementDbState(entry.id);
    const where = inDb ? '' : tier === 'curated-static' ? ' It isn’t in the database yet.' : ' It is only in the merged list.';
    chips.push({ label: 'Edit movement', say: `Change what is known of ${entry.title}.${where}`, act: () => openMovementEditor({ id: entry.id, title: entry.title }) });
    chips.push({ label: 'New movement from this', say: `Start a new movement as a copy of ${entry.title}`, act: () => openMovementEditor({ id: entry.id, title: entry.title, duplicate: true }) });
  }
  return chips;
}

function headerChips(block, value) {
  const { modifiers, completions } = headerAffordances();
  const [bullet, words, tail] = headerParts(value);
  const head = bullet + words;
  // The kind is the first comma segment. A completion applies only while that
  // is just the kind word, which also keeps `for time:` from being offered
  // `for`'s duration, since its first segment is two words.
  const first = head.replace(/^\s*-?\s*/, '').trim().split(',')[0].trim();
  const chips = [];
  for (const c of completions) {
    if (/\s/.test(first) || !c.head.test(first) || block[c.filled]) continue;
    const [, kind, more] = head.match(/^(\s*-?\s*[^\s,]+)(.*)$/);
    chips.push({ label: c.insert, say: c.label, act: () => rewrite(`${kind} ${c.insert}${more}${tail}`) });
  }
  for (const m of modifiers) {
    if (m.present?.(head)) continue;
    // A block that runs for a set time needs no cap and isn't a race.
    if (block.duration && /_(?:cap|forTime)$/.test(m.rule)) continue;
    const base = head.trimEnd();
    chips.push({ label: m.insert, say: m.label, act: () => rewrite(`${base ? `${base}, ` : ''}${m.insert}${tail}`) });
  }
  return chips;
}

/**
 * Where a modifier lands: laterality is the first inline word after the
 * movement name (spec §4: "attach to the movement and precede the target"), a
 * load follows it and precedes any comma modifiers (`10 Dumbbell Curl each arm @
 * 2x35lb`), and measured output is itself a comma modifier, so it goes last.
 */
function withModifier(value, entryTitle, { addition, position }) {
  const splice = (line, at) => {
    const [head, rest] = [line.slice(0, at), line.slice(at)];
    const lead = head && !head.endsWith(' ') ? ' ' : '';
    const trail = rest && !/^[ ,]/.test(rest) ? ' ' : '';
    return { next: `${head}${lead}${addition}${trail}${rest}`, caretAt: head.length + lead.length + addition.length };
  };
  const nameEnd = (line) => {
    const fragment = movementFragment(line);
    return line.length - fragment.length + titleMatchLen(fragment, entryTitle);
  };
  if (position === 'load') {
    const comma = value.indexOf(',', nameEnd(value));
    return splice(value, comma === -1 ? value.length : comma);
  }
  // One of a set that exclude each other: clear what the line has, then write
  // the pick, unless it is what was there, which takes it off. Every matching
  // word goes, so a line that has two is cleaned up by one press.
  const re = position === 'title' ? LATERALITY_RE : MEASURE_RE;
  const modeOf = position === 'title' ? lateralityMode : measureMode;
  const now = value.match(re);
  const base = value.replace(new RegExp(re.source, 'gi'), '').trimEnd();
  if (now && modeOf(now[0]) === modeOf(addition)) return { next: base, caretAt: base.length };
  if (position === 'end') return { next: base + addition, caretAt: base.length + addition.length };
  return splice(base, nameEnd(base));
}

function setHint(words) {
  el('line-hint').textContent = words;
  el('line-hint').hidden = !words;
}

// --- typing in the line ---

/** Typed in since the rows were last drawn as a whole. */
let typed = false;

lineInput.addEventListener('input', () => {
  // A row emptied out stays a row. With nothing on the line it would be spacing:
  // the row would vanish, and a block it was the last line of would take in
  // whatever follows it.
  const row = rowOf(picked);
  const stays = STAYS.test(lineInput.value) || /^(?:title|directive|comment)$/.test(row.dataset.kind);
  const kept = lineInput.value.trim() || stays ? lineInput.value : '-';
  retype(replaceLogical(lines, picked, kept), `row ${picked}`);
  typed = true;
  readOutline();
  if (lines[picked - 1].trim()) paintRow(row);
  setHint('');
  showControls();
  fitFoot();
  openSuggestions();
});

// What was typed can change which block a line is in, so the rows are drawn
// again, but not under a press that is on its way to one of them.
lineInput.addEventListener('blur', () => {
  closeSuggestions();
  setTimeout(() => { if (typed && document.activeElement !== lineInput) render(); }, 350);
});

function neighbour(by) {
  const rows = [...outline.querySelectorAll('.row')].map((r) => Number(r.dataset.line));
  return rows[rows.indexOf(picked) + by];
}

lineInput.addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  const open = !suggestions.hidden;
  const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
  if (by && e.altKey) {
    e.preventDefault();
    move(picked, by);
  } else if (by && open) {
    e.preventDefault();
    const count = suggestions.children.length;
    highlight((highlighted + by + (highlighted < 0 && by < 0 ? 1 : 0) + count) % count);
  } else if (by && neighbour(by)) {
    e.preventDefault();
    const next = neighbour(by);
    if (typed) render();
    pickLine(next, { type: true });
  } else if (e.key === 'Enter' && open && highlighted >= 0) {
    e.preventDefault();
    suggestions.children[highlighted].click();
  } else if (e.key === 'Escape' && open) {
    e.stopPropagation();
    closeSuggestions();
  } else if (e.key === 'Enter' || e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    if (typed) render();
    rowOf(picked)?.querySelector('.line').focus({ preventScroll: true });
  }
});

/** The movements a name being typed could be, or an `@` line's words. */
let highlighted = -1;
function closeSuggestions() {
  suggestions.hidden = true;
  suggestions.replaceChildren();
  highlighted = -1;
}

function highlight(i) {
  for (const it of suggestions.children) it.classList.remove('active');
  suggestions.children[i]?.classList.add('active');
  suggestions.children[i]?.scrollIntoView({ block: 'nearest' });
  highlighted = i;
}

function openSuggestions() {
  const value = lineInput.value;
  const take = (next, at) => () => {
    lineInput.value = next;
    lineInput.dispatchEvent(new Event('input'));
    closeSuggestions();
    typeInLine(at);
  };
  let options;
  if (value.startsWith('@')) {
    // Only while the caret is in the word after the `@`.
    const space = value.indexOf(' ');
    if (space !== -1 && lineInput.selectionStart > space) return closeSuggestions();
    options = directiveKeySuggestions(value).map((d) => [`${d.key} — ${d.desc}`, take(d.fill, d.fill.length)]);
  } else if (/^(?:#|\/\/)/.test(value) || value.includes(':')) {
    return closeSuggestions();
  } else {
    // Only the name is replaced, so the amount and what follows it stay.
    const fragment = movementFragment(value);
    const amount = value.slice(0, value.length - fragment.length);
    options = movementSuggestions(fragment).map((m) => {
      const rest = fragment.toLowerCase().startsWith(m.title.toLowerCase()) ? fragment.slice(m.title.length) : '';
      return [m.title, take(amount + m.title + rest, amount.length + m.title.length)];
    });
    if (options.length === 1 && options[0][0].toLowerCase() === fragment.trim().toLowerCase()) options = [];
  }
  if (!options.length) return closeSuggestions();
  suggestions.replaceChildren(...options.map(([label, act]) => {
    const b = button('suggestion', label, act, { className: 'suggestion' });
    b.tabIndex = -1;
    b.onpointerdown = (e) => e.preventDefault();   // the caret stays in the line
    b.onmousedown = (e) => e.preventDefault();
    return b;
  }));
  suggestions.hidden = false;
  suggestions.scrollTop = 0;
  highlighted = -1;
}

// --- presses and keys on the rows ---

outline.addEventListener('click', (e) => {
  const into = e.target.closest('.add-here')?.dataset.into;
  if (into) { openAdd({ into: Number(into) }); return; }
  const row = e.target.closest('.row');
  if (!row) return;
  const line = Number(row.dataset.line);
  if (grouping) { toggleGrouped(row); return; }
  if (typed) render();
  if (line !== picked) pickLine(line, { type: e.detail > 0 && typesAtOnce() });
  else if (e.detail > 0 && typesAtOnce()) typeInLine();
  else pickLine(null);
});
el('line-close').onclick = () => {
  const row = rowOf(picked);
  pickLine(null);
  row?.querySelector('.line').focus({ preventScroll: true });
};

outline.addEventListener('keydown', (e) => {
  if (!e.target.matches('.row .line') || e.metaKey || e.ctrlKey) return;
  const line = Number(e.target.closest('.row').dataset.line);
  const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
  if (grouping) {
    // Enter and Space press the row, which picks it.
    if (!by) return;
    e.preventDefault();
    const rows = [...outline.querySelectorAll('.row .line')];
    rows[rows.indexOf(e.target) + by]?.focus();
  } else if (by) {
    e.preventDefault();
    if (e.altKey) { move(line, by); return; }
    picked ??= line;
    const next = neighbour(by);
    if (next) pickLine(next);
  } else if (e.key === 'Enter' && line === picked) {
    e.preventDefault();
    typeInLine();
  } else if ((e.key === 'Delete' || e.key === 'Backspace') && line === picked) {
    e.preventDefault();
    remove(line);
  }
});
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && picked != null && !e.defaultPrevented && !document.querySelector('dialog[open]')) pickLine(null);
});

/** Where the focus is in the tools or on a row, as a way back to it after a redraw. */
function focusInTools() {
  const at = document.activeElement;
  if (at === lineInput) {
    const { selectionStart: a, selectionEnd: b } = lineInput;
    return () => { if (picked != null) { lineInput.focus({ preventScroll: true }); lineInput.setSelectionRange(a, b); } };
  }
  const row = () => rowOf(picked)?.querySelector('.line').focus({ preventScroll: true });
  if (outline.contains(at) && !tools.contains(at)) return row;
  if (!tools.contains(at)) return null;
  const { key } = at.dataset;
  return () => {
    const b = [...tools.querySelectorAll('[data-key]')].find((x) => x.dataset.key === key && !x.disabled);
    if (b) b.focus({ preventScroll: true }); else row();
  };
}

// The foot of a phone's screen has room for one thing. The picked line's tools
// come first, then the keyboard, and then the drawer or the map that opens it.
// The page ends above whichever it is, and so does what it says at its foot.
let dragging = false;
function fitFoot() {
  const blocks = shownView === 'outline';
  const docked = narrow.matches && blocks && !tools.hidden;
  const taken = !narrow.matches || docked || dragging || document.activeElement === el('text');
  el('mini').hidden = taken || details.open > 0;
  margin.hidden = narrow.matches && (taken || !details.open);
  if (dragging) return;   // or the page would move under the finger
  const high = docked ? el('dock').offsetHeight
    : !narrow.matches ? 0
    : !margin.hidden ? margin.offsetHeight
    : blocks && !el('mini').hidden ? el('mini').offsetHeight + 24 : 0;
  document.documentElement.style.setProperty('--dock', `${high}px`);
}
narrow.addEventListener('change', () => { fitHeader(); showViews(); showTools(); });

/**
 * On a phone, and wherever else the header runs out of room, it keeps the
 * workout's name and the way to the board, and the links, the file buttons and the account go in a menu.
 * How much room they take depends on whose account it is, so it is measured.
 */
const header = document.querySelector('header');
function fitHeader() {
  // On a phone the board opens in this tab, so that Back comes back to the text.
  el('board').textContent = narrow.matches ? 'Run' : 'Open on the board ↗';
  el('board').target = narrow.matches ? '' : '_blank';
  const cluster = document.querySelector('.file-cluster');
  const more = el('more');
  const spread = () => { more.hidden = true; header.querySelector('.mark').after(el('browse')); docLink.box.after(cluster); cluster.append(el('board'), el('movements')); header.append(el('identity')); };
  const fold = () => { more.hidden = false; el('more-panel').append(el('browse'), cluster, el('identity')); more.before(el('board')); };
  if (narrow.matches) { if (!el('more-panel').contains(cluster)) fold(); return; }
  const wasOpen = more.open;
  if (el('more-panel').contains(cluster)) spread();
  if (header.scrollWidth > header.clientWidth) fold();
  more.open = wasOpen && !more.hidden;
}
fitHeader();
addEventListener('resize', fitHeader);
el('more').addEventListener('click', (e) => { if (e.target.closest('.file-cluster, #browse')) el('more').open = false; });
// The keyboard has opened or closed, and the row may be behind it.
globalThis.visualViewport?.addEventListener('resize', () => { if (narrow.matches && picked != null) rowOf(picked)?.scrollIntoView({ block: 'nearest' }); });

// What a movement adds to the body map, while the mouse is on its row.
let hoveredRow = null;
outline.addEventListener('mouseover', (e) => {
  const row = e.target.closest('.row');
  if (row === hoveredRow) return;
  hoveredRow = row;
  const movement = row && read.movementOf.get(Number(row.dataset.line));
  if (movement) hoverBody(musclesFor(movement) ?? { primary: [], secondary: [] });
  else if (hoverMovement) unhoverBody();
});
outline.addEventListener('mouseleave', () => { hoveredRow = null; if (hoverMovement) unhoverBody(); });

rowDrag({
  outline,
  scroller: () => (outline.scrollHeight > outline.clientHeight + 1 && getComputedStyle(outline).overflowY !== 'visible' ? outline : document.querySelector('.stage')),
  label: (line) => {
    const row = rowOf(line);
    const inside = row.matches('[data-comment]') ? 0 : row.closest('.item').querySelectorAll('.kids .row').length;
    return row.querySelector('.line').textContent + (inside ? ` + ${inside} line${inside === 1 ? '' : 's'}` : '');
  },
  can: () => !grouping,
  onStart: () => { tools.hidden = true; dragging = true; fitFoot(); },
  onEnd: () => { tools.hidden = picked == null; dragging = false; fitFoot(); },
  onDrop: (line, target, where) => { place(moveToLine(lines, line, target, where)); },
});

/**
 * One cue as a row in a `.steps` list — the Reads-as tab's uncapped "show
 * every cue" expansion. The cycle-rail classes match `.steps .cue.looping`; the palette
 * cycles through four hues so two repeating blocks back to back do not read
 * as one continuous cycle.
 */
function cueRow(cue, laid) {
  const end = (c) => c.to ?? laid.cues.length;
  const cycle = laid.cycles.find((c) => cue.index >= c.from && cue.index < end(c));
  const row = document.createElement('div');
  row.className = `cue ${cue.kind}${cycle ? ' looping' : ''}`;
  if (cycle) {
    const hue = laid.cycles.indexOf(cycle) % 4;
    if (hue > 0) row.classList.add(`cycle-hue-${hue}`);
    if (cue.index === cycle.from) row.classList.add('cycle-start');
    if (cue.index === end(cycle) - 1) row.classList.add('cycle-end');
  }
  const n = document.createElement('span');
  n.className = 'n';
  n.textContent = String(cue.index + 1);
  const label = document.createElement('span');
  const round = roundLabel(cue.rounds);
  label.textContent = round ? `${cue.label}  ·  ${round}` : cue.label;
  row.append(n, label);
  return row;
}

/**
 * The `@key value` preamble as a small metadata block — read straight off
 * `parse().workout.directives` (an insertion-ordered `Record<string,string>`;
 * core never interprets the values). It *describes* the workout, so it renders
 * apart from the cue list, and only when at least one directive is set — no
 * empty block, no heading. Read-only: the outline row inputs and the Text tab
 * stay the way to edit a directive. `@tags` splits to chips; every other key —
 * including any `@x-…` extension — is a verbatim key/value row.
 */
const DIRECTIVE_LABELS = { id: 'id', wdl: 'wdl', date: 'date', tags: 'tags', author: 'author' };

function renderDirectives(directives) {
  const box = el('directives');
  box.innerHTML = '';
  const keys = directives ? Object.keys(directives) : [];
  if (!keys.length) { box.hidden = true; return; }
  box.hidden = false;

  const dl = document.createElement('dl');
  for (const key of keys) {
    const dt = document.createElement('dt');
    dt.textContent = DIRECTIVE_LABELS[key] ?? key;   // `@x-gym` etc. shown as written
    const dd = document.createElement('dd');
    const value = directives[key];
    const tags = key === 'tags'
      ? value.split(',').map((t) => t.trim()).filter(Boolean)
      : [];
    if (tags.length) {
      const chips = document.createElement('span');
      chips.className = 'chips';
      for (const tag of tags) {
        const chip = document.createElement('span');
        chip.className = 'chip';
        chip.textContent = tag;
        chips.append(chip);
      }
      dd.append(chips);
    } else {
      dd.textContent = value;
    }
    dl.append(dt, dd);
  }
  box.append(dl);
}

/**
 * A builder-only suggesting diagnostic (Chris, 2026-09-01, "unit defaults"
 * rule 2). A bare unitless count on a machine that carries no load and measures
 * calories — `15 Row` on an erg — is ambiguous: `15` reads as reps, but the
 * thing a rower actually counts is calories. Unlike a unitless *load*, which is
 * now pounds by default (DEC-022, spec §7), this is NOT defaulted anywhere —
 * the parser keeps the count as written and the board renders it verbatim.
 * Where a workout is being *authored*, we say so: registry-derived, firing only
 * when the movement resolves to an entry whose `measures` include `calories`
 * and that has no `load`. Distance-only machines are left alone — a run is
 * genuinely written as a bare count sometimes, and `distance` needs its own
 * unit anyway (spec §3).
 */
function calorieUnitHints(workout) {
  const out = [];
  const visit = (nodes) => {
    for (const n of nodes ?? []) {
      if (n.node === 'block') visit(n.children);
      else if (n.node === 'interrupt') visit(n.body);
      else if (n.node === 'step') {
        // `15 Row` parses `15` as reps; `15cal Row` parses as calories and
        // never reaches here. A step that already names a load, or already
        // carries a `, count …` measure modifier, has said what it means.
        if (n.quantity?.kind !== 'reps') continue;
        // A run (`8..1 Row`) has no calorie spelling to suggest: it counts reps.
        if (n.perRound?.to !== undefined) continue;
        if ((n.targets ?? []).some((t) => t.kind === 'load')) continue;
        if ((n.measures ?? []).length) continue;
        const entry = movementEntry(n.movement);
        if (!entry || entry.load) continue;
        if (!(entry.measures ?? []).includes('calories')) continue;
        out.push({
          severity: 'warning',
          line: n.line,
          message: `${n.movement}: a bare count on a machine that measures calories — `
            + `did you mean "${n.quantity.value}cal ${n.movement}"?`,
        });
      }
    }
  };
  visit(workout.body);
  return out;
}

/**
 * What the parser understood — the honest half of the round trip.
 *
 * A builder that only shows you what you typed is a text editor. The value is in
 * showing what it *means*: how many reps that adds up to, how long it will take,
 * what order the steps come in once a rep scheme is expanded.
 */
function renderReading() {
  const { workout, errors } = parse(text());
  // The document title lives in the header now; `render()` repaints this pane
  // on every edit, so this is where it stays current.
  if (workout.title) el('doc-title').textContent = workout.title;
  else if (!el('doc-title').querySelector('button')) el('doc-title').replaceChildren(button('name', NAME_IT, startNaming, { className: 'no-name' }));
  // The directive metadata block repaints on the same path as the summary and
  // the cue list, so it survives outline edits, text edits, Canonicalise, file
  // open and tab switches. A parse that throws never reaches here (`parse`
  // returns errors rather than throwing), and a compile failure below still
  // leaves this painted — it is read off the parsed tree, not the run.
  renderDirectives(workout.directives);
  const summary = el('summary');
  const list = el('diagnostics');
  summary.innerHTML = '';
  list.innerHTML = '';
  const problems = el('problems');
  problems.innerHTML = '';

  let laid;
  try {
    laid = run(compile(workout));
  } catch (e) {
    summary.textContent = `cannot compile: ${e.message}`;
    countProblems(errors.length || 1);
    return;
  }

  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  // Mirrors `declaredScore` in packages/core/src/result.ts (the same question
  // the board asks after a run, to know what it is allowed to claim it
  // measured) rather than reading `workout.score` alone: most real workouts
  // — a bare `for time:` or `AMRAP`, no separate `score:` line — carry their
  // only score on the one top-level block, implied by the header, and
  // `workout.score` is undefined for them. Falling back to that single
  // block's score is what makes the row appear for the common case, not just
  // the case where a score line was written out at the top.
  //
  // Blocks-carry-their-own-score is only resolved here in the one-block,
  // one-score case. More than one top-level block (so more than one
  // candidate score) is the "workout can have more than one scoring rule"
  // case the builder-ux.md item flags as a separate, undecided display
  // question — left out of scope for this pass, so the row is simply absent
  // rather than guessing which block's score to show.
  const declaredScoreNode = (w) => {
    if (w.score) return w.score;
    const blocks = w.body.filter((n) => n.node === 'block');
    return blocks.length === 1 ? blocks[0].score : undefined;
  };
  // `raw` already carries the primary phrase as written (or as implied by the
  // header, e.g. `for time` implies `time`) — an implied score reads the same
  // as a written one here, on the call that this pane is a different surface
  // from the canonical formatter, which deliberately omits them because the
  // header already states them. The summary's job is "how is this scored?",
  // and an implied score still answers that.
  const describeScore = (s) => {
    const parts = [s.raw || s.primary];
    if (s.onCap) parts.push(`on cap: ${s.onCap}`);
    if (s.tiebreak) parts.push(`tiebreak: ${s.tiebreak}`);
    return parts.join(', ');
  };
  const score = declaredScoreNode(workout);
  const dl = document.createElement('dl');
  const rows = [
    ['cues', `${laid.cues.length}${laid.loops ? ' per pass' : ''}`],
    // A window is a clock you are racing; a duration is how long the work will
    // take. Reusing one label for both, and then printing the window beside it
    // in a different format, made an AMRAP look like it still had the for-time
    // reading stuck to it — the same number twice, under a word that had
    // quietly changed meaning.
    ...(laid.window
      ? [['clock', clock(laid.window)]]
      : [['duration', laid.totalSeconds !== undefined ? clock(laid.totalSeconds) : 'athlete-paced']]),
    // And a cap is neither. It says how long you are *given*, so a capped
    // for-time workout read `duration: 12:00` — "this takes twelve minutes"
    // where the file says "you have at most twelve". Its own row, its own word,
    // and the duration beside it now says `athlete-paced`, which is the true
    // answer to the question the other row asks.
    ...(laid.cap !== undefined ? [['cap', `${clock(laid.cap)} at most`]] : []),
    // The scoring rule, including what happens at the cap — `on cap:` is the
    // whole reason a cap row above can say "at most" instead of "this takes".
    ...(score ? [['score', describeScore(score)]] : []),
    // A cycle that covers the whole workout is the workout repeating; one that
    // covers part of it is a section that does, and saying "repeats until the
    // clock stops" of the whole thing puts the buy-in and the buy-out on a
    // clock they are not on.
    ...laid.cycles.map((c) => {
      const to = c.to ?? laid.cues.length;
      const whole = c.from === 0 && to === laid.cues.length;
      const span = to - c.from === 1 ? `cue ${to}` : `cues ${c.from + 1}–${to}`;
      return [whole ? 'repeats' : `${span} repeat`,
        c.window ? `until ${clock(c.window)} is up` : 'until you stop'];
    }),
  ];
  for (const [k, v] of rows) {
    const pair = document.createElement('div');
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v;
    pair.append(dt, dd);
    dl.append(pair);
  }
  summary.append(dl);

  // No per-cue list on this tab: it was a capped duplicate of the "Reads as"
  // tab's "show every cue" expansion (same `cueRow`), and it pushed the body
  // map and the goals block — the point of this tab — off the screen. The run
  // reads on "Reads as"; this tab is the summary band, the diagnostics, the
  // body map and the goals check.

  // Registry-backed checks need the registry. Without it the parse errors still
  // show; say what is missing rather than looking clean because half the checks
  // never ran.
  const diagnostics = [
    ...errors.map((e) => ({ severity: 'error', line: e.line, message: e.message })),
    ...(has('movements') ? validate(workout) : []),
    ...(has('movements') ? calorieUnitHints(workout) : []),
  ];
  const wrong = (d) => d.severity === 'error' || d.severity === 'warning';
  countProblems(diagnostics.filter(wrong).length);
  if (!has('movements')) {
    diagnostics.push({ severity: 'warning', message: 'no movement registry loaded — name checks are off' });
  }
  for (const d of diagnostics) {
    const li = document.createElement('li');
    const where = document.createElement('span');
    where.className = 'where';
    where.textContent = d.line ? `${d.line}  ` : '';
    const body = document.createElement(d.line ? 'button' : 'span');
    body.className = d.severity;
    body.textContent = d.message;
    if (d.line) { body.type = 'button'; body.onclick = () => goTo(d.line); }
    li.append(where, body);
    for (const c of d.candidates ?? []) {
      const alt = document.createElement('div');
      alt.className = 'candidates';
      alt.textContent = `· ${c}`;
      li.append(alt);
    }
    (wrong(d) ? problems : list).append(li);
  }
  // Rewriting a workout from a newer WDL would write down whatever this misread.
  el('canon').disabled = text() === format(workout) || isNewer(workout.directives.wdl);
}

/** Say on the closed drawer how many things want a look. */
function countProblems(n) {
  el('mini-count').hidden = !n;
  el('mini-count').textContent = String(n);
  el('mini').setAttribute('aria-label', `Muscles and details${n ? `, ${n} to look at` : ''}`);
}

/** From something said about a line to the line itself. */
function goTo(line) {
  setView('outline');
  if (rowOf(line)) pickLine(line);
}

// --- the Reads-as tab: the run, two ways --------------------------------
// Two subsections, both always shown: a block-grouped reading off the parsed
// workout tree (headers carry their own rounds / scheme / window, so nothing is
// enumerated round-by-round), then the full uncapped per-cue list under it.
// This is the only place the run is enumerated; `renderReading` owns the
// summary band and the diagnostics on the Analysis tab. Separate function over
// `#view-reads`, touches neither.

/** A step as `Movement ×10`, `200m Run`, `20cal Row`, or a bare `Thruster`
 *  when the count is carried by an enclosing scheme. */
function stepRead(s) {
  const q = formatCount(s.quantity, s.perRound);     // `×8..1` for a run
  const k = s.quantity.kind;
  if (k === 'reps' || k === 'range' || k === 'floor') return `${s.movement} ×${q}`;
  if (!q) return s.movement;                        // open / scheme-driven / max
  return `${q} ${s.movement}`;                      // distance, calories, duration
}

/** A rest as `rest 1:00` / `rest as needed` / `rest = work` / `rest 200m Jog`. */
function restRead(r) {
  if (r.active) return `rest ${formatQuantity(r.active.quantity)} ${r.active.movement}`;
  if (r.dynamic === 'as-needed') return 'rest as needed';
  if (r.dynamic === 'equal-to-work') return 'rest = work';
  return r.duration ? `rest ${formatQuantity(r.duration)}` : 'rest';
}

/** A block / interrupt header as its group label: the raw source line as
 *  written (the whiteboard reading), trailing `:` and any inline body dropped.
 *  Falls back to the kind + count / scheme / window when the node has no
 *  physical line of its own (an adopted or synthesised header). */
function headerRead(b) {
  if (b.made) return headerText(b).replace(/:$/, '');
  const raw = (lines[b.line - 1] ?? '').trim().replace(/:.*/s, '');
  if (raw) return raw;
  if (b.node === 'interrupt') return `every ${formatQuantity(b.every)}`;
  if (b.scheme) return b.scheme.join('-');
  if (b.count) return `${b.count} rounds`;
  if (b.type === 'amrap' && b.duration) return `AMRAP ${formatQuantity(b.duration)}`;
  return b.name || b.type;
}

/** One node of the grouped reading: a line for a step / rest, or a titled
 *  group for a block / interrupt whose direct steps and rests collapse onto
 *  one inline row and whose nested blocks recurse. */
function readsNode(node) {
  if (node.node === 'step') {
    const d = document.createElement('div');
    d.className = 'reads-line';
    d.textContent = stepRead(node);
    return d;
  }
  if (node.node === 'rest') {
    const d = document.createElement('div');
    d.className = 'reads-line rest';
    d.textContent = restRead(node);
    return d;
  }
  const group = document.createElement('div');
  group.className = 'reads-group';
  const head = document.createElement('div');
  head.className = 'reads-head';
  head.textContent = headerRead(node);
  group.append(head);

  const kids = node.node === 'interrupt' ? node.body : node.children;
  let inline = [];
  const flush = () => {
    if (!inline.length) return;
    const row = document.createElement('div');
    row.className = 'reads-body';
    row.textContent = inline.join('  ·  ');
    group.append(row);
    inline = [];
  };
  for (const c of kids) {
    if (c.node === 'step') inline.push(stepRead(c));
    else if (c.node === 'rest') inline.push(restRead(c));
    else { flush(); group.append(readsNode(c)); }
  }
  flush();
  return group;
}

function renderReadsAs() {
  const box = el('view-reads');
  box.innerHTML = '';
  const { workout } = parse(text());

  let laid;
  try {
    laid = run(compile(workout));
  } catch (e) {
    const p = document.createElement('p');
    p.className = 'placeholder';
    p.textContent = `cannot compile: ${e.message}`;
    box.append(p);
    return;
  }

  if (!workout.body.length) {
    const p = document.createElement('p');
    p.className = 'placeholder';
    p.textContent = 'Nothing to read yet.';
    box.append(p);
    return;
  }

  // Two subsections, both always shown: the terse block-grouped reading, then
  // the full uncapped per-cue list under it. The cue list sits at the bottom of
  // this panel and pushes nothing out of view, so there is nothing to gain by
  // hiding it behind a toggle.
  const groups = document.createElement('div');
  groups.className = 'reads';
  for (const n of workout.body) groups.append(readsNode(n));
  box.append(groups);

  const head = document.createElement('div');
  head.className = 'reads-cues-head';
  head.textContent = `every cue (${laid.cues.length})`;
  box.append(head);

  const full = document.createElement('div');
  full.className = 'steps reads-cues';
  let prevRound;
  laid.cues.forEach((cue, i) => {
    const row = cueRow(cue, laid);
    // A half-line gap where the round ticks over, so `5 rounds` reads as five
    // groups rather than one long column. The `round N/5` suffix and the rail
    // colour already say it; this just makes it scannable at speed.
    const round = roundLabel(cue.rounds);
    if (i > 0 && round && round !== prevRound) row.classList.add('round-start');
    prevRound = round;
    full.append(row);
  });
  box.append(full);
}

// --- the body map --------------------------------------------------------------

const AGG_COLOR = 'var(--accent)';
const HI_COLOR = 'var(--ask)';

attachZoom(mountBody(el('bodymap')));
mountBody(el('mini-body'));

/** The same muscles on the map and on the closed drawer. */
const paintMaps = (states) => { paintBody(el('bodymap'), states); paintBody(el('mini-body'), states); };

/**
 * Which movement, if any, to show against the aggregate — set by hovering a
 * palette entry or an outline row, cleared on mouseleave. `null` means "just
 * the aggregate", which is also what a compile error or a missing muscle
 * registry falls back to.
 */
let hoverMovement = null;

const HINTS = {
  aggregate: 'Opacity: solid is a primary mover, faint is a muscle a step only assists. '
    + 'Point at a movement, among the blocks or in the list, to see what it adds.',
  'heat-frequency': 'How many steps touch each muscle, primary or secondary — always defined.',
  'heat-volume': 'Reps attributed to each muscle. Hatched means the muscle was worked but by a '
    + 'carry, a hold or a max effort — none of which have a rep count to show.',
};

function renderBody() {
  renderBlockAdds();
  const mode = el('body-mode').value;
  el('body-hint').textContent = HINTS[mode];
  if (!has('muscles') || !has('canonicalMovements')) { paintMaps({}); return; }

  const { workout } = parse(text());
  let timeline;
  try { timeline = compile(workout); } catch { paintMaps({}); return; }

  const list = exposures(timeline).list;
  if (mode === 'aggregate') {
    paintMaps(hoverMovement
      ? highlightStates(list, hoverMovement, AGG_COLOR, HI_COLOR)
      : aggregateStates(list, AGG_COLOR));
    return;
  }
  const report = muscleLoad(timeline);
  paintMaps(heatStates(report.byMuscle, mode === 'heat-frequency' ? 'frequency' : 'volume', heatColor));
}

// --- per-section muscle "adds" ---------------------------------------------
// Below the body map, one terse line per top-level named section naming the
// distinct muscles that section brings in — its contribution, without splitting
// the one whole-workout map. Named-section workouts only: a plain sectionless
// workout renders nothing here (no container content, no heading). Shares
// `renderBody`'s inputs — it is called from there, so it survives every
// re-render path the same way — but re-derives from scratch to stay standalone.
const ADDS_CAP = 6;

function renderBlockAdds() {
  const box = el('block-adds');
  if (!box) return;
  box.innerHTML = '';
  if (!has('muscles') || !has('canonicalMovements')) return;

  const { workout } = parse(text());
  const sections = (workout.body ?? [])
    .filter((n) => n.node === 'block' && n.type === 'section');
  if (!sections.length) return;

  let timeline;
  try { timeline = compile(workout); } catch { return; }
  const list = exposures(timeline).list;
  const known = muscles();
  const nameOf = (id) => known.get(id).name.toLowerCase();

  for (const n of sections) {
    // Match the compiled top-level item by source line, not by position: a
    // top-level `xN` step or `every` interrupt can shift `root.items` out of
    // step with `workout.body`, but a section always compiles to one item.
    const ri = timeline.root.items.findIndex((it) => it.line === n.line);
    if (ri < 0) continue;

    const scoped = list.filter((e) => e.path[0] === ri && !e.unattributed);
    const seen = new Set();
    const primary = [];
    const secondary = [];
    for (const e of scoped) for (const id of e.primary)
      if (known.has(id) && !seen.has(id)) { seen.add(id); primary.push(id); }
    for (const e of scoped) for (const id of e.secondary)
      if (known.has(id) && !seen.has(id)) { seen.add(id); secondary.push(id); }

    let parts = [...primary.map(nameOf), ...secondary.map((id) => `${nameOf(id)} (light)`)];
    const over = parts.length > ADDS_CAP;
    if (over) parts = parts.slice(0, ADDS_CAP);
    const body = parts.length ? parts.join(', ') + (over ? ', …' : '') : '—';

    const label = (lines[n.line - 1] ?? '').trim().replace(/:.*/s, '') || n.name || 'section';
    const row = document.createElement('div');
    row.className = 'adds-line';
    const strong = document.createElement('span');
    strong.className = 'adds-label';
    strong.textContent = label;
    row.append(strong, document.createTextNode(` adds: ${body}`));
    box.append(row);
  }
}

const hoverBody = (attribution) => { hoverMovement = attribution; renderBody(); };
const unhoverBody = () => { hoverMovement = null; renderBody(); };

el('body-mode').addEventListener('change', renderBody);

// --- the blocks, the text and the margin -------------------------------------
// The blocks and the text are two views of the same `lines`, and `render()`
// paints both, so all of this is show and hide. On a computer the blocks always
// show and the margin's tabs pick what stands beside them, the text to begin
// with. On a phone the blocks and the text take turns, and the margin is the
// drawer. There is one text pane, which moves between the two places. What was
// last picked is remembered; `#bodymap` stays put, because `attachZoom` holds it.
const remembered = (key, choices) => { const v = localStorage.getItem(key); return choices.includes(v) ? v : choices[0]; };
let view = remembered('wdl.editor-tab', ['outline', 'text']);
let side = remembered('wdl.side', ['text', 'analysis', 'reads']);

function showViews() {
  const phone = narrow.matches;
  const textPane = el('view-text');
  const home = phone ? document.querySelector('.doc-col') : margin;
  if (textPane.parentElement !== home) {
    if (phone) home.append(textPane); else el('summary').after(textPane);
    el(phone ? 'doc-tabs' : 'side-tabs').append(el('canon'));
  }
  // In a phone's header the workout's name needs the room.
  if (phone) el('doc-tabs').append(el('steps')); else el('mine').before(el('steps'));
  el('doc-tabs').hidden = !phone;
  document.querySelector('[data-side="text"]').hidden = phone;
  shownView = phone ? view : 'outline';
  const panel = phone && side === 'text' ? 'analysis' : side;
  const textShows = phone ? view === 'text' : side === 'text';
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-selected', String(b.dataset.view === view));
  for (const b of document.querySelectorAll('[data-side]')) b.setAttribute('aria-selected', String(b.dataset.side === panel));
  el('view-outline').hidden = shownView !== 'outline';
  textPane.hidden = !textShows;
  el('canon').hidden = !textShows;
  el('view-analysis').hidden = panel !== 'analysis';
  el('view-reads').hidden = panel !== 'reads';
  fitFoot();
  markText();
}
function setView(next) { view = next; localStorage.setItem('wdl.editor-tab', next); showViews(); }
function setSide(next) { side = next; localStorage.setItem('wdl.side', next); showViews(); }
for (const b of document.querySelectorAll('[data-view]')) b.addEventListener('click', () => setView(b.dataset.view));
for (const b of document.querySelectorAll('[data-side]')) b.addEventListener('click', () => setSide(b.dataset.side));
for (const on of ['focus', 'blur']) el('text').addEventListener(on, () => { followCaret(); fitFoot(); });
document.addEventListener('selectionchange', () => { if (document.activeElement === el('text')) followCaret(); });
new ResizeObserver(fitFoot).observe(el('dock'));
new ResizeObserver(fitFoot).observe(margin);
showViews();

// --- the column splitter -----------------------------------------------
// A drag handle on the editor/margin border. The margin width is a CSS var on
// `.sheet` (`--right-col-w`); this sets it — clamped so neither column starves
// — and persists it. With nothing stored, the stylesheet's per-breakpoint
// fallback stands. Below 820px the sheet is one column and the handle is
// `display: none`, so this is inert there.
{
  const sheet = document.querySelector('.sheet');
  const splitter = document.querySelector('.col-resize');
  const RIGHT_MIN = 288;                        // 18rem — the summary <dl> + tabs
  const EDITOR_MIN = 22 * 16;                   // matches the grid's 22rem floor
  const clamp = (px) =>
    Math.round(Math.min(Math.max(px, RIGHT_MIN), Math.max(RIGHT_MIN, sheet.clientWidth - EDITOR_MIN - 6)));

  // `intended` is the user's chosen width, unclamped; it is re-clamped to the
  // current sheet on every paint, so shrinking the window narrows the margin
  // without losing the intent when the window grows back. `null` = no override,
  // the stylesheet's per-breakpoint fallback stands.
  let intended = Number(localStorage.getItem('wdl.right-col-w')) || null;
  const paint = () => {
    if (intended == null) sheet.style.removeProperty('--right-col-w');
    else sheet.style.setProperty('--right-col-w', `${clamp(intended)}px`);
  };
  const set = (px, persist) => {
    intended = px;
    paint();
    if (persist) { try { localStorage.setItem('wdl.right-col-w', String(clamp(px))); } catch { /* private mode */ } }
  };
  paint();

  if (splitter) {
    // Track the drag on `window`, not a captured pointer on the handle: the
    // move then fires for a plain mouse drag too, and an add-on-press /
    // remove-on-release listener pair needs no capture bookkeeping.
    const onMove = (e) => set(sheet.getBoundingClientRect().right - e.clientX, false);
    const end = () => {
      removeEventListener('pointermove', onMove);
      removeEventListener('mousemove', onMove);
      removeEventListener('pointerup', end);
      removeEventListener('mouseup', end);
      splitter.classList.remove('dragging');
      document.body.classList.remove('col-resizing');
      if (intended != null) set(clamp(intended), true);   // persist the settled width
    };
    const start = (e) => {
      if (e.button) return;                    // primary button / touch only
      addEventListener('pointermove', onMove);
      addEventListener('mousemove', onMove);
      addEventListener('pointerup', end);
      addEventListener('mouseup', end);
      splitter.classList.add('dragging');
      document.body.classList.add('col-resizing');
      e.preventDefault();
    };
    splitter.addEventListener('pointerdown', start);
    splitter.addEventListener('mousedown', start);
    // Double-click clears the override — back to the stylesheet default.
    splitter.addEventListener('dblclick', () => {
      intended = null;
      paint();
      try { localStorage.removeItem('wdl.right-col-w'); } catch { /* private mode */ }
    });
    splitter.addEventListener('keydown', (e) => {
      const base = intended != null ? clamp(intended) : splitter.nextElementSibling.getBoundingClientRect().width;
      const step = e.shiftKey ? 48 : 16;
      if (e.key === 'ArrowLeft') { set(base + step, true); e.preventDefault(); }
      else if (e.key === 'ArrowRight') { set(base - step, true); e.preventDefault(); }
    });
    // Re-clamp the intent to the new sheet width; never widens past the intent.
    addEventListener('resize', paint);
  }
}

// --- adding and swapping -----------------------------------------------------
// One sheet for both (add-sheet.js): type a line, see what it would write, and
// Enter adds the first. It stays open for the next line. ⌘K / Ctrl-K opens it
// anywhere, and so do the Add under a block and at the end of the workout, and
// Insert among a step's tools.

const sheet = addSheet({
  dialog: el('add-sheet'), title: el('add-title'), form: el('add-form'), input: el('add-input'), hint: el('add-hint'),
  list: el('add-list'), said: el('add-said'), done: el('add-done'),
});

const namesMovement = (line) => { const m = read.movementOf.get(line); return !!m && m !== '-'; };

/**
 * Where new lines go: at the end of a block (`into` its line), at the end of the
 * workout (`into` null), or below a step (`after`).
 */
function placeOf(line) {
  const row = rowOf(line);
  const item = row?.closest('.item');
  if (!item || item.dataset.fixed !== undefined || row.dataset.comment !== undefined || /^(?:title|directive)$/.test(row.dataset.kind)) return { into: null };
  return item.querySelector(':scope > .add-here') ? { into: line } : { after: line };
}

const said = (line) => logicalText(lines, line).trim().replace(/^-\s+/, '').replace(/:$/, '') || 'the empty line';
const placeName = ({ into, after }) => (after ? `Add after ${said(after)}` : into ? `Add to ${said(into)}` : 'Add to the workout');

/** The line of the block that a line is in, or null at the top of the workout. */
function blockOf(line) {
  const find = (nodes, up) => {
    for (const n of nodes) {
      if (n.line === line) return up;
      const found = find(n.children, n.line);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  return find(readTree(text()), null) ?? null;
}

function openAdd(where = placeOf(picked)) {
  stopGrouping();
  if (typed) render();
  let added = false;
  const fromText = document.activeElement === el('text');

  /** Add lines there, and move on to where the next ones go. */
  const put = (content, words) => {
    const { into, after } = where;
    const comment = typeof content === 'string' && content.startsWith('//');
    const next = after || comment ? addLines(lines, after ?? into, content) : moveToLine(lines, content, into, 'end');
    if (!place(next)) return 'That doesn’t fit here.';
    added = true;
    if (comment) return '';   // it is empty, and is written on its own row
    if (typeof content === 'string' && content.endsWith(':')) where = { into: next.line };
    else if (after) where = { after: next.line + (Array.isArray(content) ? content.length - 1 : 0) };
    else where = { into: blockOf(next.line) };
    show();
    return `Added ${words}.`;
  };
  kindPicked = (content) => {
    const words = put(content, content.replace(/:$/, ''));
    if (!words) { sheet.close(); typeInLine(); }
    return words;
  };

  const show = () => sheet.open({
    title: placeName(where), placeholder: '20 wall ball 14lb', done: 'Done',
    hint: 'Type the count and weight too, if you like. Enter adds the first one.',
    offers: (value) => toAdd(value, put),
    closed: () => {
      if (!added || fromText) return false;
      // On a phone the tools would cover what was just added.
      const { line } = rowOf(picked)?.dataset ?? {};
      if (narrow.matches && picked != null) pickLine(null);
      const row = rowOf(Number(line));
      row?.scrollIntoView({ block: 'nearest' });
      row?.querySelector('.line').focus({ preventScroll: true });
      return !!row;
    },
  });
  showFilters('add-sheet');
  show();
}

let kindPicked = null;
el('add-kinds').addEventListener('click', (e) => {
  const kind = e.target.closest('[data-kind]')?.dataset.kind;
  if (kind) sheet.say(kindPicked(kind));
});

/** Put another movement in a step, keeping the rest of it. */
function openSwap(line) {
  if (typed) render();
  const value = logicalText(lines, line);
  const was = read.movementOf.get(line);
  const entry = movementEntry(was);
  showFilters('add-sheet');
  sheet.open({
    title: `Swap ${entry?.title ?? was}`, placeholder: 'goblet squat', done: 'Cancel', swap: true,
    hint: 'The count and the weight stay, unless you type new ones.',
    offers: (typedNow) => {
      const what = asked(typedNow, wdl());
      const self = entry && catalogue.find((m) => m.id === entry.id);
      const list = what.name || chosenMuscles.size ? found(what.name)
        : similar(self ?? entry ?? {}, curatedMovements);
      const to = (m, note) => {
        const next = swapped(value, m, what, wdl());
        return { ...offerOf(next.replace(/^-\s*/, ''), m.title, note), act: () => { place({ lines: replaceLogical(lines, line, next), line }); } };
      };
      const offers = list.filter((m) => m.id !== entry?.id).slice(0, 40).map((m) => to(m, worksOn(m)));
      if (what.name && !isKnown(what.name)) offers.push(to({ title: what.name }, 'as you wrote it'));
      return offers;
    },
    closed: () => { rowOf(line)?.querySelector('.line').focus({ preventScroll: true }); return true; },
  });
}

/** What the sheet shows for a line: the text, and how much of it is the amount. */
const offerOf = (line, title, note) => ({ text: line, amount: line.slice(0, Math.max(0, line.indexOf(title))), note });
const worksOn = (m) => (m.muscles?.primary ?? []).slice(0, 2).join(', ');

const isKnown = (name) => !!resolvedMovement(name) || catalogue.some((m) => searchKey(m.title) === searchKey(name));

/** The movements a name could mean, the likeliest first. Without a name, the everyday ones. */
function found(name) {
  const all = catalogue.length ? catalogue : curatedMovements;
  const key = searchKey(name);
  const exact = resolvedMovement(name);
  const curated = new Set(curatedMovements.map((m) => m.id));
  const rank = (m) => (m.id === exact?.id ? 0
    : searchKey(m.title) === key ? 1
    : (searchKey(m.title).startsWith(key) ? 2 : 3) + (curated.has(m.id) ? 0 : 2));
  const list = all.filter((m) => matches(m, name));
  if (exact && worksAll(exact) && !list.includes(exact)) list.push(exact);
  return !key ? list : list.map((m) => [rank(m), m]).sort((a, b) => a[0] - b[0] || a[1].title.length - b[1].title.length).map(([, m]) => m);
}

/** The lines that what is typed could add, best first. */
function toAdd(value, put) {
  const what = asked(value, wdl());
  const step = (m, note) => {
    const line = written(m, what);
    return { ...offerOf(line, m.title, note), act: () => put(`- ${line}`, line) };
  };

  const set = setByKey(el('add-set').value);
  if (set) return fromSet(set, what, put);

  const typedLine = value.trim();
  const special = [];
  const part = blockAsked(typedLine, wdl());
  if (typedLine.startsWith('//')) return [{ text: typedLine, note: 'a comment', act: () => put(typedLine, 'a comment') || 'Added a comment.' }];
  if (part && part.part !== 'maybe') special.push({ text: part.text, note: part.part ? 'a new part of the workout' : 'a new block', act: () => put(part.text, part.text.replace(/:$/, '')) });
  const loads = loadsAsked(typedLine, wdl(), (name) => isImplement(name) && !isKnown(name));
  if (loads) special.push({ text: loads, note: 'once, for every line that uses it', act: () => put(loads, loads) });
  for (const { text, note } of restsAsked(typedLine, wdl())) special.push({ text, note, act: () => put(text, text) });
  if (special.length) return special;

  // Nothing named yet: what the workout has already, then the everyday ones.
  if (!what.name) {
    const here = new Set([...read.movementOf.values()].map((n) => movementEntry(n)?.id).filter(Boolean));
    const used = [...here].map((id) => catalogue.find((m) => m.id === id)).filter((m) => m && worksAll(m));
    return [...used.map((m) => step(m, 'in this workout')), ...found('').filter((m) => !here.has(m.id)).slice(0, 60).map((m) => step(m, worksOn(m)))];
  }
  const offers = found(what.name).slice(0, 40).map((m) => step(m, worksOn(m)));
  if (!isKnown(what.name)) offers.push(step({ title: what.name }, 'as you wrote it'));
  if (part && !isKnown(what.name)) offers.push({ text: part.text, note: 'a new part of the workout', act: () => put(part.text, part.text.replace(/:$/, '')) });
  return offers;
}

/** A saved set's own lines, with an amount or a weight that was typed over theirs. */
function fromSet(set, what, put) {
  const rd = setReader();
  // DEC-030: the stored text is WDL already. One that isn't a step would put an
  // error in the workout, so it stays in the set, where it is marked.
  const entries = localMovements(set).filter((e) => rd.read(e).status !== 'malformed');
  const key = searchKey(what.name);
  const offers = entries.filter((e) => searchKey(e).includes(key)).map((e) => {
    const name = partsOf(e, wdl())?.name ?? e;
    const line = what.amount || what.rest ? swapped(e, { title: name }, what, wdl()) : e;
    return { ...offerOf(line, name), act: () => put(fragments.outlineLine(line), line) };
  });
  if (!what.name && !what.amount && offers.length > 1) {
    offers.unshift({ text: `All ${offers.length} lines`, note: set.name, act: () => put(entries.map((e) => fragments.outlineLine(e)), `${entries.length} lines`) });
  }
  return offers;
}

/** The muscle filter is one thing, and stands in whichever window is open. */
function showFilters(where) {
  el(where).querySelector('.filters').prepend(el('muscle-filter'));
}

// Always the workout itself, whatever is picked. It stands under the last row as the Add of a block does.
el('add').onclick = () => openAdd({ into: null });
el('add-set').addEventListener('change', () => { sheet.draw(); el('add-input').focus(); });

// --- the Movements window ------------------------------------------------------
// Behind its own button in the header, for whoever is signed in: their sets, and
// for an admin the movements themselves, to edit, copy or start. Adding to the
// workout is the sheet's, which can go by a set too (DEC-061).
const paletteModal = el('palette-modal');
/** The element to hand focus back to when the modal closes. */
let paletteReturnFocus = null;

function openPalette() {
  if (paletteModal.open) return;
  paletteReturnFocus = document.activeElement;
  showFilters('palette-modal');
  renderPalette();
  paletteModal.showModal();
  if (!narrow.matches) el('search').focus();
}
el('movements').onclick = openPalette;

function closePalette() {
  if (!paletteModal.open) return;
  paletteModal.close();
  const back = paletteReturnFocus;
  paletteReturnFocus = null;
  if (back && back.isConnected && typeof back.focus === 'function') back.focus();
}

// Every close routes through `closePalette` so focus is handed back. Esc while
// composing a set exits compose mode first (the old drawer behaviour), leaving
// the modal open.
paletteModal.addEventListener('cancel', (e) => {
  e.preventDefault();
  if (composing) { commitComposeName(); composing = null; renderSetList(); renderPalette(); return; }
  closePalette();
});
paletteModal.addEventListener('click', (e) => {
  if (e.target === paletteModal) closePalette();   // backdrop
});
el('palette-close').onclick = () => closePalette();

addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.key === 'k' || e.key === 'K')) {
    if (e.isComposing) return;
    e.preventDefault();
    if (sheet.isOpen) sheet.close();
    else if (!document.querySelector('dialog[open]')) openAdd(document.activeElement === el('text') ? placeOf(caretLine) : undefined);
  }
});

// --- the movement editor modal -------------------------------------------
// M5: the reusable `apps/shared/movement-editor.js` form, hosted here first.
// Reached from "＋ new movement" in the palette modal, an "edit" control on a
// palette card, and "Edit this movement…" in the step row's `»` panel. It
// writes a `scope: "global"` row via `/api` (`POST`/`PATCH`); signed out or
// non-admin, `requireAccount` answers with a notice before it opens, and a write
// the server still refuses shows `call()`'s auth message inline. On a successful save
// `absorbMovement` folds the row into the in-memory registries so it shows in
// the palette / the `»` panel without a reload.
//
// **The editor opens on the DB row, never on an in-memory entry** (Chris,
// 2026-09-02, fixing a defect that shipped with M5). The three entry points used
// to hand `createMovementEditor` whichever movement object they had to hand, and
// two of them had the *canonical* merge (`registry/movements.canonical.json`,
// 5 sources unioned) rather than the curated layer the editor exists to edit. So
// the form showed merge output and a save wrote merge output into the curated
// row: `deadlift` gained equipment `["Barbell"]` that curation deliberately
// omits, `skierg` lost the alias `ski erg`, `muscles` carried the merge's
// `support` / `sources` metadata in, and six movements gained an alias another
// record holds as its name — which, since an alias outranks a name in
// `fold.ts`'s `lookup`, silently moved what that word resolves to everywhere.
// Nothing in the form said so and no test could see it.
//
// The fix is structural rather than per-call-site: this function takes an
// **identity** — `null` to create, or `{ id, title }` — and nothing else. It
// cannot be handed a record to display, so no caller can leak merge output into
// the form again by passing the object it happened to be holding. When a DB row
// exists, what fills the fields is always `getMovementByMovementId`, i.e.
// exactly the row a save will `PATCH` against.
//
// **X3 (2026-09-06) — the no-DB-row branch now pre-fills from the static file.**
// a643824's "id/title only, inventing nothing" was too austere for that case:
// promoting a movement meant retyping muscles / equipment / pattern / … that the
// curated `registry/movements.json` already holds. The static file is real
// curated data, not merge output, so when there is no DB row the form pre-fills
// from `movementEntryToRecord(curated ?? canonical)` — editor-owned fields only,
// canonical `support` / `sources` / `origin` / `muscleClaims` dropped, so a Save
// still cannot PATCH merge metadata in. a643824 stands unchanged where a DB row
// *does* exist.
const movementEditorModal = el('movement-editor-modal');
let movementEditorHandle = null;
/** Guards against a second open racing the first one's fetch. */
let movementEditorSeq = 0;

/**
 * Open the editor on a movement's **database row**.
 *
 * @param {null | {id: string, title?: string, duplicate?: boolean}} ref
 *   `null` creates a blank movement. Otherwise the row for `ref.id` is fetched
 *   and edited; if there is no row — the movement is in the merged corpus but
 *   not yet in the curated layer, which is true of most of it — the form
 *   pre-fills from the static registry record (X3), editor-owned fields only,
 *   and a Save commits it as a real DB row.
 *
 *   `ref.duplicate` (2026-09-06): the DB row for `ref.id` is fetched as the
 *   *source* for a brand-new movement — the "Duplicate movement" action. The row
 *   is sanitised through `movementRecordToEntry` → `movementEntryToRecord` (the
 *   X3 mappers: editor-owned keys only, `muscles` rebuilt as `{primary,
 *   secondary}`, canonical `support` / `sources` / `origin` dropped) and handed
 *   to the editor with `duplicate: true`, which opens create mode with every
 *   field kept and `movementId` blank + required. The source row is never
 *   touched; a Save `POST`s a new row.
 */
/**
 * V9: persist a curator's "＋ new term" from a token-input picker, then bust the
 * matching `dbVocab` cache so the next editor open re-fetches it. Throws on a
 * failed `POST` (e.g. a non-admin's refused write) — `createTokenInput` catches that,
 * rolls its optimistic add back and shows the message inline.
 */
async function createVocabTermLive(createTerm, vocabClosure, { termId, name }) {
  await createTerm({ termId, name, synonyms: [] });
  vocabClosure.reset();
}

async function openMovementEditor(ref = null) {
  if (movementEditorModal.open) return;
  const seq = ++movementEditorSeq;
  const host = el('movement-editor-host');
  movementEditorHandle?.destroy();
  movementEditorHandle = null;

  // Open first, fill second: the fetch is same-origin and quick, but a click
  // with no response is worse than a moment of "Loading…", and a failure needs
  // somewhere to be shown.
  host.textContent = ref ? `Loading ${ref.id}…` : '';
  host.className = ref ? 'me-loading' : '';
  movementEditorModal.showModal();

  let record = null;
  if (ref?.id) {
    try {
      record = await getMovementByMovementId(ref.id);
    } catch (e) {
      if (seq !== movementEditorSeq || !movementEditorModal.open) return;
      // The read failed. If the X1 layer knows a live DB row backs this id, we
      // must not open a form off the static file — a Save would re-find that row
      // and PATCH file-derived values over it (the a643824 failure mode). So
      // keep the dead-end only then. Otherwise (`inDb` false — no row, or `/api`
      // absent entirely under `WDL_MOCK_API=0`, where `markStaticProvenance`
      // stamped every id false) fall through to the X3 static pre-fill below.
      if (movementDbState(ref.id).inDb) {
        host.textContent = `Could not read ${ref.id} from the movement database: ${e.message}`;
        return;
      }
      console.warn(`no /api movement row for ${ref.id} — opening the editor from the static file:`, e.message);
    }
    if (seq !== movementEditorSeq || !movementEditorModal.open) return;
    // No DB row yet (X3, 2026-09-06): pre-fill from the full static registry
    // record — the curated `registry/movements.json` entry first, else the
    // merged `registry/movements.canonical.json` one — mapped down to the fields
    // the editor owns (`movementEntryToRecord` drops canonical `support` /
    // `sources` / `origin` / `muscleClaims` etc.). The static file is real
    // curated data, so Saving is a review-and-commit and a `make movements:dump`
    // straight after shows 0 diff. This is the deliberate partial reversal of
    // a643824's "id/title only" — for the no-DB-row case only; a real row is
    // still fetched and used untouched above. Falls back to identity if the
    // movement is in neither static list.
    record ??= movementEntryToRecord(
      curatedMovements.find((m) => m.id === ref.id) ?? catalogue.find((m) => m.id === ref.id),
    ) ?? { id: ref.id, title: ref.title ?? '' };

    // Duplicate: the fetched row is the *source* for a new movement, not the row
    // to edit. Run it through the same X3 mappers the no-DB-row branch uses so
    // canonical cruft and nested `muscles` metadata can't ride along, and drop
    // the identity — the editor (`duplicate: true`) opens create mode with a
    // blank id. If the row is somehow missing, `record` stays as the static
    // pre-fill / identity and the editor still opens a sane create form.
    if (ref.duplicate && record && 'movementId' in record) {
      record = movementEntryToRecord(movementRecordToEntry(record));
    }
  }

  // X2: opened on a movement with no DB row. The title already reads "New
  // movement"; this adds which static source it came from — and distinguishes
  // the two tiers X3 will pre-fill from. `null` for `＋ new movement` (no ref)
  // and for a real DB row.
  // A duplicate opens in create mode from a real row — it is not a "no DB row"
  // case even though the sanitised source carries no `movementId`.
  const noDbRow = Boolean(ref?.id) && !ref?.duplicate && !(record && 'movementId' in record);
  const provenance = noDbRow ? { notInDb: true, tier: movementDbState(ref.id).tier } : null;

  host.textContent = '';
  host.className = '';
  movementEditorHandle = createMovementEditor({
    container: host,
    record,
    provenance,
    duplicate: Boolean(ref?.duplicate),
    api: { createMovement, updateMovement, getMovementByMovementId },
    // V5: the two id-valued token fields type-ahead over the movement lists this
    // page already holds — `related` over the curated registry, `sameAs` over the
    // merged corpus, matching what each field means. Read through a function so a
    // list still loading (or absorbed since) is picked up at open time. Equipment,
    // patterns and muscles need no override: `vocab.js` is their source.
    vocab: {
      related: () => (curatedMovements ?? []).map((m) => m.id).filter(Boolean).sort(),
      sameAs: () => (catalogue ?? []).map((m) => m.id).filter(Boolean).sort(),
    },
    // V9: an admin can mint a new global equipment / pattern term without leaving
    // the editor. Gated on `currentUser()?.admin` so a non-admin never sees the
    // row; the `@request.auth.admin = true` server rule (DEC-025) is the real
    // boundary and a refusal surfaces inline in the picker if it is ever shown. After
    // the POST the `dbVocab` cache is busted so the *next* editor open re-fetches
    // — the widget it was added from has already spliced it in live.
    onCreateTerm: currentUser()?.admin ? {
      equipment: (f) => createVocabTermLive(createEquipmentTerm, equipmentVocab, f),
      pattern: (f) => createVocabTermLive(createPatternTerm, patternVocab, f),
    } : undefined,
    // D5: an admin can soft-delete an existing movement from the editor — the
    // one record surface that never had a delete control. Gated on
    // `currentUser()?.admin` and on `record` being a real DB row (a movement
    // with no curated row yet opens in create mode and has nothing to delete);
    // the `@request.auth.admin = true` server rule is the real boundary. On
    // success `dropMovement` splices it out of the in-memory lists so the
    // palette loses it without a reload, then closes the modal.
    onDelete: (currentUser()?.admin && record && 'movementId' in record)
      ? () => dropMovement(record.id, record.movementId)
      : undefined,
    // Duplicate: same gate as Delete (admin + real DB row). Re-opens the editor
    // as a copy of this row — `openMovementEditor` re-fetches so the seed is the
    // authoritative current row, not the (possibly edited) open form. The editor
    // also gates the button on `state.pbId`, so this is belt-and-braces.
    onDuplicate: (currentUser()?.admin && record && 'movementId' in record)
      ? () => {
          const { movementId, title } = record;
          closeMovementEditor();
          openMovementEditor({ id: movementId, title, duplicate: true });
        }
      : undefined,
    onSaved: (entry) => { absorbMovement(entry); },
    onCancel: () => closeMovementEditor(),
  });
  movementEditorHandle.focus();
}

function closeMovementEditor() {
  if (movementEditorModal.open) movementEditorModal.close();
  movementEditorHandle?.destroy();
  movementEditorHandle = null;
}

movementEditorModal.addEventListener('cancel', (e) => { e.preventDefault(); closeMovementEditor(); });
movementEditorModal.addEventListener('click', (e) => {
  if (e.target === movementEditorModal) closeMovementEditor();
});

/**
 * Merge a just-saved movement (registry-entry shape) into the two in-memory
 * movement lists and re-provide them, so `defaultRegistry()` /
 * `canonicalRegistry()` rebuild and the palette / `»` panel see it at once. The
 * search box is pointed at the new movement so it surfaces in the palette even
 * though a fresh row carries no `core` flag.
 */
function absorbMovement(entry) {
  const merge = (arr) => {
    const i = indexOfMovementId(arr, entry.id, fold);
    const next = arr.slice();
    // X1: a just-saved movement now has a live DB row — stamp the provenance flag
    // so it matches what `applyDbLayer` would set on the next reload.
    if (i >= 0) next[i] = { ...next[i], ...entry, inDb: true };
    else next.push({ ...entry, inDb: true });
    return next;
  };
  if (Array.isArray(curatedMovements)) {
    curatedMovements = merge(curatedMovements);
    provide({ movements: () => curatedMovements });
  }
  if (Array.isArray(catalogue) && catalogue.length) {
    catalogue = merge(catalogue);
    provide({ canonicalMovements: () => catalogue });
  }
  closeMovementEditor();
  const search = el('search');
  if (search && paletteModal.open) { search.value = entry.title; }
  renderPalette();
  render();
}

/**
 * Soft-delete a movement (DEC-029), then splice it out of the two in-memory
 * movement lists and re-provide them — the mirror of `absorbMovement` — so the
 * palette / `»` panel lose it without a page reload. The server `PATCH` runs
 * first; on failure the editor keeps the modal open and shows the message, so
 * this only reaches the splice once the row is actually tombstoned. A fresh
 * page load would have dropped it anyway via the D2 `listMovements` filter and,
 * after `make movements:dump`, out of `registry/movements.json`.
 *
 * X1 soft-delete limitation (the accepted smaller scope): a movement that also
 * exists in `registry/movements.json` is spliced out here for the session, but a
 * reload rebuilds the static layer and `applyDbLayer` — seeing no DB row — keeps
 * the static-curated record (with `inDb:false`). So a soft-delete only *stays*
 * hidden across reloads for a movement that has **no** static-file record (one
 * created through the editor). Hiding a static-file movement for good needs a
 * tombstone the merge can see, or an X-series follow-up — flagged to Chris, not
 * built here.
 */
async function dropMovement(pbId, movementId) {
  await removeMovement(pbId);
  const without = (arr) => arr.filter((m) => m.id !== movementId);
  if (Array.isArray(curatedMovements)) {
    curatedMovements = without(curatedMovements);
    provide({ movements: () => curatedMovements });
  }
  if (Array.isArray(catalogue) && catalogue.length) {
    catalogue = without(catalogue);
    provide({ canonicalMovements: () => catalogue });
  }
  closeMovementEditor();
  renderPalette();
  render();
}

/**
 * X1 (Chris, 2026-09-06) — layer the DB movement list over the static curated
 * file. See DEC-020's *Corrected/extended 2026-09-06* note: the builder's
 * palette + analysis read `registry/movements.json` and
 * `registry/movements.canonical.json` as static files and never called
 * `listMovements()`, so the `movements` DB collection was invisible to them —
 * an editor create / edit / soft-delete showed for the session (via
 * `absorbMovement` / `dropMovement`) but reverted on a hard reload.
 *
 * Now `listMovements()` is fetched on bootstrap and merged into the in-memory
 * lists by `layerMovements`: matched on `movementId` / `id`, else on the folded
 * id, since the two files and the DB can spell one movement's id differently:
 *
 *   - **Curated list** (`curatedMovements`, what `provide({ movements })` hands
 *     core for `validate` name-checks and `resolve()`): a DB row **replaces**
 *     the static curated record of the same id — the DB is authoritative for the
 *     curated layer. DB-only rows are appended. Static records with no DB row
 *     keep their file values.
 *   - **Canonical corpus** (`catalogue`, what `renderPalette` and
 *     `canonicalRegistry()` / `musclesFor` read): the DB entry is **overlaid**
 *     onto the canonical record (`{ ...canonical, ...db }`) so canonical-only
 *     search fields (`external`, cross-source `aliases`, `muscleClaims`) survive
 *     while the curated fields win — the same shape `absorbMovement` already
 *     used for an in-session save. DB-only rows are appended; they carry no
 *     `core` flag, so they surface on a title search rather than in the default
 *     palette view. `registry/movements.canonical.json` itself stays a static
 *     build artefact (DEC-020) — only the in-memory array is layered.
 *
 * Provenance: every merged entry carries `inDb: boolean` — `true` iff a live DB
 * row backs it. X2 renders a "not in the database" marker off this; X3 pre-fills
 * the editor from the static record when it is `false`. X1 only has to set it
 * correctly and does not render it. (`inDb`, not a `source: 'db' | 'static-*'`
 * enum, because `source` is already a movement field — the upstream dataset
 * name; the static-curated vs static-canonical tier X2 wants is derivable from
 * whether the id is in `curatedMovements`.)
 *
 * `/api` absent or failing → `markStaticProvenance()` stamps `inDb:false` and
 * the static files stand unchanged (mirrors `apps/shared/vocab.js`'s
 * degrade-to-bundled-list pattern). `listMovements()`'s read rule is open
 * (`scope = "global" && deleted = null`), so this works signed out too.
 */
function applyDbLayer(rows) {
  // `movementRecordToEntry` maps a PB row to the registry-entry shape and drops
  // the canonical-only sub-objects (`support` / `sources` / `origin` /
  // `muscleClaims`) — only the fields the curated layer owns.
  const entries = rows.map(movementRecordToEntry);
  const inFile = new Map((curatedMovements ?? []).map((m) => [fold(m.id), m]));

  if (Array.isArray(curatedMovements)) {
    // DB wins — replace outright
    curatedMovements = layerMovements(curatedMovements, entries, { fold, combine: (_, db) => db });
    provide({ movements: () => curatedMovements });
  }

  if (Array.isArray(catalogue) && catalogue.length) {
    // overlay — keep canonical-only fields, and every source's names
    catalogue = layerMovements(catalogue, entries, {
      fold,
      combine: (m, db) => overlayRow(m, db, { fold, was: inFile.get(fold(db.id)) }),
    });
    provide({ canonicalMovements: () => catalogue });
  }

  renderPalette();
  render();
}

/**
 * The `/api`-absent fallback for `applyDbLayer`: stamp `inDb:false` on every
 * static entry so X2 / X3 always find the flag, without re-providing or
 * re-rendering — core reads nothing off `inDb`, and the palette is already
 * painted from these same objects.
 */
function markStaticProvenance() {
  for (const m of (curatedMovements ?? [])) if (m.inDb === undefined) m.inDb = false;
  for (const m of (catalogue ?? [])) if (m.inDb === undefined) m.inDb = false;
  // X2: the first `renderPalette()` on the `/api`-absent path ran before these
  // flags were stamped. The marker logic already treats a falsy `inDb` as
  // "no row" (so that first paint is not wrong), but re-render so the DOM
  // settles on the explicit `false` — cheap (≤300 cards, no `provide()` /
  // core round-trip, which is what X1 was avoiding here).
  renderPalette();
}

el('movement-new').onclick = () => {
  if (requireAccount('Creating a movement', { admin: true })) openMovementEditor(null);
};

// --- wiring ------------------------------------------------------------------

el('text').addEventListener('input', () => {
  change(toLines(el('text').value), 'text');
  picked = null;
  paintTextHl();
  renderOutline();
  renderReading();
  renderReadsAs();
  renderFindings();
  renderBody();
  followCaret();
  el('board').href = `../display/#${encodeURIComponent(text())}`;
});

// Keep the highlight layer locked to the textarea at every scroll offset.
el('text').addEventListener('scroll', () => {
  el('text-hl').scrollTop = el('text').scrollTop;
  el('text-hl').scrollLeft = el('text').scrollLeft;
});

// Replace the textarea's current selection (or insert at the caret) with `str`,
// via `execCommand` where it exists so the edit joins the native undo stack and
// fires `input` on its own; `setRangeText` is the fallback. Either way the
// existing `input` handler re-splits `lines` and repaints the layer.
function typeInText(ta, str) {
  ta.focus();
  let ok = false;
  try { ok = document.execCommand('insertText', false, str); } catch { ok = false; }
  if (!ok) {
    const { selectionStart: s, selectionEnd: e } = ta;
    ta.setRangeText(str, s, e, 'end');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

// Tab / Shift-Tab / Enter carry canonical two-space indent (spec §2) inside the
// raw editor instead of escaping it, selection-aware, and `lines`-preserving —
// every branch goes through `typeInText`, so "Tidy up" and undo keep
// working.
el('text').addEventListener('keydown', (e) => {
  if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
  const ta = e.target;
  const val = ta.value;
  const a = ta.selectionStart;
  const b = ta.selectionEnd;
  const lineStart = val.lastIndexOf('\n', a - 1) + 1;

  if (e.key === 'Tab' && a === b && !e.shiftKey) {
    e.preventDefault();
    typeInText(ta, '  ');
    return;
  }

  if (e.key === 'Tab') {
    // Selection or Shift-Tab: indent / dedent every touched line and hold the
    // selection over the same text.
    e.preventDefault();
    const selEnd = b > a && val[b - 1] === '\n' ? b - 1 : b;   // a trailing newline is not its own line
    let blockEnd = val.indexOf('\n', selEnd);
    if (blockEnd === -1) blockEnd = val.length;
    const block = val.slice(lineStart, blockEnd);   // whole lines, start of first to end of last
    let headDelta = 0;
    let totalDelta = 0;
    const out = block.split('\n').map((row, i) => {
      if (e.shiftKey) {
        const drop = row.startsWith('  ') ? 2 : row.startsWith(' ') ? 1 : 0;
        if (i === 0) headDelta = -drop;
        totalDelta -= drop;
        return row.slice(drop);
      }
      if (i === 0) headDelta = 2;
      totalDelta += 2;
      return '  ' + row;
    }).join('\n');
    if (out === block) return;   // Shift-Tab on already-flush lines — no edit, no undo entry
    ta.setSelectionRange(lineStart, lineStart + block.length);
    typeInText(ta, out);
    ta.setSelectionRange(Math.max(lineStart, a + headDelta), Math.max(lineStart, b + totalDelta));
    return;
  }

  if (e.key === 'Enter' && a === b) {
    // Carry the current line's leading indent onto the new line, plus two more
    // spaces when the line being left ends in `:` (indent into the block).
    const before = val.slice(lineStart, a);
    const indent = before.match(/^ */)[0];
    const extra = before.trimEnd().endsWith(':') ? '  ' : '';
    if (!indent && !extra) return;   // nothing to carry — leave Enter to the browser
    e.preventDefault();
    typeInText(ta, '\n' + indent + extra);
  }
});

// Canonicalising is deliberately a button. Reformatting as a side effect of an
// edit moves the caret and rewrites lines you did not touch, which is how a
// builder earns a reputation for fighting you.
el('canon').onclick = () => {
  const { workout } = parse(text());
  apply(toLines(format(workout)), null);
};

el('download').onclick = () => {
  const { workout } = parse(text());
  const name = (workout.title ?? 'workout').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const url = URL.createObjectURL(new Blob([text()], { type: 'text/plain' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name || 'workout'}.wdl`;
  a.click();
  URL.revokeObjectURL(url);
};

el('new').onclick = () => { openDocument(START); renderMinePanel(); };

el('open').onclick = () => el('file').click();
el('file').addEventListener('change', async () => {
  const file = el('file').files?.[0];
  el('file').value = '';   // or opening the same file again says nothing changed
  if (!file) return;
  openDocument(await file.text());
  renderMinePanel();
});

addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', async (e) => {
  e.preventDefault();
  const file = e.dataTransfer?.files?.[0];
  if (!file) return;
  openDocument(await file.text());
  renderMinePanel();
});



// --- the palette -------------------------------------------------------------

/**
 * Movements you can click or drag in.
 *
 * Drawn from the core set rather than all three thousand: the long tail is
 * machine variants and rehab work nobody writes into a workout, and a palette
 * you have to fight is not a palette. Search reaches the whole registry.
 *
 * A "set" is a named, ordered list of movement ids. Since S2 (DEC-027) it is a
 * row in the `movement_sets` PocketBase collection, reached through the
 * host-agnostic `apps/shared/sets.js` model — `sets.list()` is the cache the
 * three views below render from, and every edit is an async write through
 * `sets.create` / `rename` / `setMovements` / `remove`. There is **no
 * `localStorage` store and no signed-out path**: signed out, the "Sets" section
 * and the `#set-pick` filter are hidden entirely (mirroring the *My workouts*
 * panel). A set can be composed by hand (drag a movement onto it, or "compose"
 * it from the palette), reordered, renamed, dropped whole into the outline, and
 * — so it can move between accounts — exported to and imported from a plain JSON
 * file (`movement-sets.json`, `{ format, version, sets }`). The file is a
 * carrier for the same shape, not a format a workout is ever written in.
 */
let catalogue = [];
let vocabulary = [];
/** The record id of the set currently being composed from the palette, if any. */
let composing = null;
// While a set is being composed its name is edited inline on the card, not
// through a `prompt()`. Held here (rather than read straight off the <input>) so
// a compose-click re-render — every palette pick calls `renderSetList` — keeps
// an uncommitted edit instead of snapping back to the stored name. Committed to
// the row on Enter / blur / "Done" via `commitComposeName`.
let composeName = null;
// One-shot: focus the name field the first render after "New set", and never
// again — a later refocus would steal the caret from the palette mid-compose.
let focusComposeName = false;
/** Which set cards are expanded (by record id), so a redraw keeps them that way. */
const openSets = new Set();

/** One set from the model cache by record id (the `#set-pick` option value). */
const setByKey = (key) => sets.list().find((s) => s.id === key) ?? null;

// Movement-list edits (reorder, compose-toggle, drag-in, ⊕) are applied to an
// in-memory overlay and re-rendered at once, then written on a trailing edge —
// so clicking through a compose session or the ↑/↓ buttons does not fire a
// PATCH per click. `sets.setMovements` refreshes the model cache on success.
const pendingMovements = new Map();   // set id -> movements[] not yet written
const movementTimers = new Map();     // set id -> trailing-flush timer

/**
 * Reader over the set's cue-line fragments (DEC-030, MS1): the core parser finds
 * the movement in a fragment, the registry resolves it, and a legacy entry that
 * is exactly a registry id reads as that movement's bare cue. Rebuilt per call —
 * the catalogue is a module `let` that is replaced as layers load.
 */
const setReader = () => fragments.reader({
  parse,
  resolve: (name) => (has('movements') ? defaultRegistry().resolve(name) : { status: 'unregistered' }),
  catalogue,
});

/**
 * A set's cue-fragment list, pending overlay first, then the last-loaded row,
 * with legacy id entries normalised to their bare cue. Every write goes through
 * this, so a legacy row is rewritten as fragments the next time it is saved.
 */
const localMovements = (set) => setReader().normalizeAll(pendingMovements.get(set.id) ?? set.movements ?? []);

/** Re-render the three views of the repertoire from the model cache. */
function renderRepertoire() {
  renderSets();
  renderSetList();
  renderPalette();
}

/**
 * Write the in-progress compose name to its row, if it changed. Called on every
 * deliberate end of composing (the ＋ toggle, "Done", Esc) — not on the delete
 * path, which drops the name unwritten.
 */
function commitComposeName() {
  if (composeName == null) return;
  const set = composing ? setByKey(composing) : null;
  const next = composeName.trim();
  composeName = null;
  if (set && next && next !== set.name) editSet(() => sets.rename(set.id, next));
}

/**
 * Keep the repertoire-level tools in step with compose mode: while a set is
 * being composed, "Save showing" would spawn a *second* set, so it becomes
 * "Add showing" (fold the shown movements into the set you are on), and an
 * explicit "Done" appears to end composing without hunting for Esc.
 */
function syncRepertoireTools() {
  const done = el('set-done');
  if (done) done.hidden = !composing;
  const save = el('set-save');
  if (save) {
    save.textContent = composing ? 'Add showing' : 'Save showing';
    save.title = composing
      ? 'Add the movements now showing in the palette to the set you are composing'
      : 'Save the movements now showing in the palette as a new set';
  }
}

/** Run a repertoire write, re-render regardless, and surface a failure inline-ish. */
async function editSet(op) {
  try { await op(); }
  catch (e) { alert(`Could not save that change: ${e.message}`); }
  renderRepertoire();
}

/** Optimistically set a set's movement list; flush the write on a trailing edge. */
function queueMovements(set, next) {
  pendingMovements.set(set.id, next);
  renderRepertoire();
  clearTimeout(movementTimers.get(set.id));
  movementTimers.set(set.id, setTimeout(() => flushMovements(set.id), 500));
}

async function flushMovements(id) {
  movementTimers.delete(id);
  const next = pendingMovements.get(id);
  if (!next) return;
  try {
    await sets.setMovements(id, next);
  } catch (e) {
    alert(`Could not save that change: ${e.message}`);
  } finally {
    if (pendingMovements.get(id) === next) pendingMovements.delete(id);
    renderRepertoire();
  }
}
/**
 * Muscles the movement must work — all of them, not any of them.
 *
 * Picking lats and biceps means "a movement that works both", which is a
 * pull-up. Or-semantics would mean "lats or biceps", which is most of the upper
 * body and no narrower than picking one. Selecting a second thing should always
 * show you less.
 */
const chosenMuscles = new Set();

/**
 * Matched against primary movers only, the same reading `level: primary` has
 * everywhere else in this project. Counting a muscle a movement merely assists
 * makes "hits the lats" true of almost anything you can hang from.
 */
const worksAll = (m) => {
  if (!chosenMuscles.size) return true;
  const primary = m.muscles?.primary ?? [];
  for (const id of chosenMuscles) if (!primary.includes(id)) return false;
  return true;
};

const haystacks = new WeakMap();
const matches = (m, q) => {
  if (!worksAll(m)) return false;
  // No text: the core set. A muscle filter narrows that rather than widening to
  // the whole registry — picking a filter and getting *more* than you had is a
  // thing no filter should ever do. Typing is how you reach past the core.
  if (!q) return m.core;
  // Fold both sides through `searchKey` so the palette matches names the way
  // core `resolve()` does — separators collapse, plurals and `bb`/`db`-style
  // shorthand expand — instead of raw-lowercase substring (which is why
  // `bb bent over row` used to find nothing). Each haystack piece is folded on
  // its own and the pieces are space-joined, so a needle can't bridge two of
  // them; each query word is folded on its own, so a multi-word query still
  // ANDs its parts and `thrust` → `Thruster` still matches on `includes`.
  const needles = q.split(/\s+/).map(searchKey).filter(Boolean);
  if (!needles.length) return m.core;
  // A phone folds three thousand movements slowly, and they don't change between keys.
  if (!haystacks.has(m)) {
    haystacks.set(m, [
      m.title, ...(m.pattern ?? []), ...(m.equipment ?? []),
      ...(m.muscles?.primary ?? []), ...(m.aliases ?? []),
    ].map(searchKey).filter(Boolean).join(' '));
  }
  const hay = haystacks.get(m);
  return needles.every((n) => hay.includes(n));
};

/**
 * The single movement a typed query resolves to through core `Registry.resolve()`,
 * mapped into `catalogue` for rendering — or `undefined` when the name is
 * ambiguous, unregistered, or the registry has not loaded yet.
 *
 * Consults the **curated** registry only, like `movementEntry`. That is
 * deliberate: the alias-over-id ranking that makes this pin meaningful
 * (`bent over row` → Barbell Row, `squat` → Air Squat, both via an alias —
 * DEC-014) is a curated-layer property, and resolving over the full 3109-row
 * canonical corpus carries a much larger collision surface (e.g. the deliberate
 * `assault bike` → `Bike`, DEC-015) with no upside a "the answer is…" marker
 * could honestly claim. A name that lives only in the canonical corpus simply
 * gets no pin and stays in the folded list. A curated id is in `catalogue` once
 * the DB rows are in; from the files alone, one that the canonical merge
 * absorbed (`rack-pulls` into `rack-pull`) isn't, and gets no pin either.
 */
function resolvedMovement(query) {
  if (!query || !has('movements')) return undefined;
  let res;
  try { res = defaultRegistry().resolve(query); } catch { return undefined; }
  if (res.status !== 'ok') return undefined;
  return catalogue.find((m) => m.id === res.entry.id);
}

function renderMuscleChips() {
  const box = el('muscle-chips');
  box.innerHTML = '';
  let region = null;
  for (const m of vocabulary) {
    if (m.region !== region) {
      region = m.region;
      const head = document.createElement('span');
      head.className = 'chip-region';
      head.textContent = region;
      box.append(head);
    }
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.textContent = m.name;
    chip.setAttribute('aria-pressed', String(chosenMuscles.has(m.id)));
    chip.onclick = () => {
      if (chosenMuscles.has(m.id)) chosenMuscles.delete(m.id);
      else chosenMuscles.add(m.id);
      // A chosen set is a saved list of ids, so a muscle filter cannot narrow it
      // further without meaning two different things at once.
      el('set-pick').value = '';
      renderMuscleChips();
      renderPalette();
      sheet.draw();
    };
    box.append(chip);
  }
  el('muscle-chosen').textContent = chosenMuscles.size
    ? `· ${[...chosenMuscles].map((id) => vocabulary.find((v) => v.id === id)?.name ?? id).join(' + ')}`
    : '';
}

/** A movement id as its title, or the raw id if the catalogue has not loaded it. */
const titleOf = (id) => catalogue.find((m) => m.id === id)?.title ?? id;

/**
 * The movements the palette is currently showing — factored out of
 * `renderPalette` so a set card's "add the movements now showing" affordance
 * and the palette agree on what "showing" means. While composing, the set-pick
 * filter is ignored, exactly as in `renderPalette`.
 */
function shownMovements() {
  const q = el('search').value.trim();
  const chosen = composing ? null : setByKey(el('set-pick').value);
  const inSet = chosen ? setReader().membership(localMovements(chosen)) : null;
  return inSet
    ? catalogue.filter(inSet)
    : catalogue.filter((m) => matches(m, q));
}

/**
 * X2 (Chris, 2026-09-06): provenance of a movement id against the X1 layered
 * lists — for the "not in the database" marker on the palette card, the step
 * `»` panel and the editor header.
 *
 *   - `inDb` — a live DB row backs this movement. Falsy also covers the
 *     `WDL_MOCK_API=0` window before `markStaticProvenance()` stamps the flag:
 *     the layer never confirmed a row, so "not in the DB" is the right reading
 *     either way (`m.inDb === undefined` and `=== false` are treated alike).
 *   - `tier` (only meaningful when `!inDb`) — `'curated-static'` if the id is in
 *     `curatedMovements` (i.e. `registry/movements.json`; a movement worth
 *     promoting), else `'canonical-only'` (only in the 5-source merge, never
 *     curated — e.g. `sandbag-bear-hug-squat`). Derived from curated-list
 *     membership, not a new `source` field: a DB-only row in `curatedMovements`
 *     carries `inDb:true`, so it never reaches the `tier` branch.
 */
function movementDbState(id) {
  const cat = catalogue.find((m) => m.id === id);
  const cur = curatedMovements.find((m) => m.id === id);
  const inDb = Boolean(cat?.inDb || cur?.inDb);
  return { inDb, tier: (!inDb && cur) ? 'curated-static' : 'canonical-only' };
}

function renderPalette() {
  const box = el('palette');
  const keepScroll = box.scrollTop;
  // While composing, the palette is a place to pick movements *into* a set, so
  // it ignores the set-pick filter and searches the whole catalogue.
  const composed = composing ? setByKey(composing) : null;
  const chosen = composing ? undefined : setByKey(el('set-pick').value);
  const shown = shownMovements();

  const inComposed = composed ? setReader().membership(localMovements(composed)) : null;

  // X2: which ids are in the curated layer (`registry/movements.json`), so a
  // card with no DB row can say whether it is a curated-static movement (worth
  // promoting) or a canonical-only one. A DB-only row here is `inDb:true`, so it
  // never reaches the marker. Built once per render.
  const curatedIds = new Set(curatedMovements.map((m) => m.id));

  box.innerHTML = '';

  // P2: build one palette card. Extracted so the resolve-winner pin and the
  // folded-list body render identically.
  const movementCard = (m) => {
    const item = document.createElement('button');
    item.className = 'movement';
    item.type = 'button';
    item.draggable = true;
    item.dataset.id = m.id;
    item.title = [
      (m.muscles?.primary ?? []).join(', '),
      (m.equipment ?? []).join(', '),
    ].filter(Boolean).join('  ·  ');

    if (composed) {
      const held = inComposed(m);
      item.classList.toggle('in-set', held);
      item.setAttribute('aria-pressed', String(held));
      const tick = document.createElement('span');
      tick.className = 'tick';
      tick.textContent = held ? '✓' : '+';
      item.append(tick);
    }

    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = m.title;
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = (m.muscles?.primary ?? []).slice(0, 3).join(' ');
    item.append(name, meta);

    // X2: a quiet marker when no live DB row backs this movement — so Chris can
    // see at a glance what he still needs / wants to commit. `●` curated-static
    // (in `registry/movements.json`, no DB row — edit + Save promotes it), `○`
    // canonical-only (only in the 5-source merge). Falsy `inDb` (incl. the
    // `WDL_MOCK_API=0` window before `markStaticProvenance()` runs) counts as
    // "no row". A glyph, `aria-hidden`; the `title` carries the words.
    if (!m.inDb) {
      const curated = curatedIds.has(m.id);
      const mark = document.createElement('span');
      mark.className = curated ? 'db-mark' : 'db-mark db-mark--canonical-only';
      mark.textContent = curated ? '●' : '○';
      mark.setAttribute('aria-hidden', 'true');
      mark.title = curated
        ? 'Not in the movement database yet — edit and Save to commit it'
        : 'Not curated — only in the merged movement corpus';
      name.after(mark);
    }

    // M5: edit this movement's curated fields in the DB. Its own click stops the
    // card's "insert at caret" from also firing. Not shown while composing a set.
    if (!composed && currentUser()?.admin) {
      const edit = document.createElement('span');
      edit.className = 'movement-edit';
      edit.setAttribute('role', 'button');
      edit.tabIndex = 0;
      edit.title = `Edit “${m.title}”`;
      edit.textContent = '✎';
      const openEdit = (e) => {
        e.stopPropagation(); e.preventDefault();
        openMovementEditor({ id: m.id, title: m.title });
      };
      edit.addEventListener('click', openEdit);
      edit.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') openEdit(e); });
      edit.addEventListener('dragstart', (e) => { e.preventDefault(); e.stopPropagation(); });

      // Duplicate: open "New movement" pre-filled from this one — every field
      // but the id (2026-10-06). Works for a static-only movement too: the
      // editor's own Duplicate needs a DB row, but `openMovementEditor` already
      // falls back to the static record as the seed.
      const copy = document.createElement('span');
      copy.className = 'movement-edit movement-copy';
      copy.setAttribute('role', 'button');
      copy.tabIndex = 0;
      copy.title = `Duplicate “${m.title}” as a new movement`;
      copy.textContent = '⧉';
      const openCopy = (e) => {
        e.stopPropagation(); e.preventDefault();
        openMovementEditor({ id: m.id, title: m.title, duplicate: true });
      };
      copy.addEventListener('click', openCopy);
      copy.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') openCopy(e); });
      copy.addEventListener('dragstart', (e) => { e.preventDefault(); e.stopPropagation(); });
      // One flex item for the pair, so the card's `space-between` still lays
      // out name · meta · actions the way it did with ✎ alone.
      const actions = document.createElement('span');
      actions.className = 'movement-actions';
      actions.append(edit, copy);
      item.append(actions);
    }

    // Composing: a click toggles the movement in the set being built. Otherwise
    // it opens the movement, for an admin. Anyone can drag it onto a set.
    item.onclick = composed
      ? () => {
          // In the set -> drop its untouched entries, never one the author has
          // added a count, load or note to; otherwise append its default cue.
          const cur = localMovements(composed);
          const rd = setReader();
          if (rd.indexOfMovement(cur, m) < 0) {
            queueMovements(composed, [...cur, fragments.defaultCue(m)]);
            return;
          }
          const { next, kept } = rd.untick(cur, m);
          if (next.length < cur.length) queueMovements(composed, next);
          if (kept) {
            alert(`${kept} line${kept === 1 ? '' : 's'} for ${m.title} in “${composed.name}” ${kept === 1 ? 'has' : 'have'} your own details and ${kept === 1 ? 'was' : 'were'} kept. Remove ${kept === 1 ? 'it' : 'them'} with ✕ on the set card.`);
          }
        }
      : currentUser()?.admin ? () => openMovementEditor({ id: m.id, title: m.title }) : null;
    if (!item.onclick) item.tabIndex = -1;
    item.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/wdl-movement-id', m.id);
      e.dataTransfer.effectAllowed = 'copy';
    });
    item.addEventListener('mouseenter', () =>
      hoverBody({ primary: m.muscles?.primary ?? [], secondary: m.muscles?.secondary ?? [] }));
    item.addEventListener('mouseleave', unhoverBody);
    return item;
  };

  // P2: the movement this query resolves to through core `Registry.resolve()` —
  // pinned above the folded list with a marker so a name with one standard
  // answer (`bent over row` → Barbell Row, `squat` → Air Squat, both via an
  // alias — DEC-014) reads as that answer, not one of a dozen near-matches.
  // Plain free-text search only: a set-pick filter or a set being composed is a
  // different question. De-duplicated from the list body so it never shows twice.
  const query = el('search').value.trim();
  const pinned = (!composed && !chosen && query) ? resolvedMovement(query) : undefined;
  const body = pinned ? shown.filter((m) => m.id !== pinned.id) : shown;
  if (pinned) {
    const card = movementCard(pinned);
    card.classList.add('pinned');
    const mark = document.createElement('span');
    mark.className = 'pin-mark';
    mark.textContent = `↳ matches “${query}”`;
    card.insertBefore(mark, card.querySelector('.meta'));
    box.append(card);
  }
  for (const m of body.slice(0, 300 - (pinned ? 1 : 0))) box.append(movementCard(m));

  const scope = chosen ? 'in this set' : el('search').value.trim() ? 'of all movements' : 'of the core set';
  el('palette-count').textContent = shown.length > 300
    ? `${shown.length} ${scope}, showing 300`
    : `${shown.length} ${scope}`;

  const hint = el('compose-hint');
  hint.hidden = !composed;
  if (composed) {
    hint.textContent = `Composing “${composed.name}” — click a movement to add or remove it. Esc when done.`;
  }
  // While composing, the search below the set reads as "add movements to it".
  el('search').placeholder = composed ? `Add movements to “${composed.name}”` : 'Search movements';
  box.scrollTop = keepScroll;
}

/**
 * The set-pick filter dropdown: choose a set to show only its movements.
 * Hidden entirely when signed out (DEC-027 — sets are a signed-in feature).
 */
function renderSets() {
  for (const pick of [el('set-pick'), el('add-set')]) fillSetPick(pick);
  el('add-set').hidden ||= !sets.list().length;
}
function fillSetPick(pick) {
  if (!currentUser()) { pick.hidden = true; pick.innerHTML = ''; return; }
  pick.hidden = false;
  const was = pick.value;
  pick.innerHTML = '';
  const none = document.createElement('option');
  none.value = '';
  none.textContent = pick.id === 'add-set' ? 'From a set…' : 'All movements';
  pick.append(none);
  for (const s of sets.list()) {
    const o = document.createElement('option');
    o.value = s.id;
    o.textContent = s.mine ? s.name : `${s.name} (library)`;
    pick.append(o);
  }
  pick.value = [...pick.options].some((o) => o.value === was) ? was : '';
}

/**
 * The repertoire: one card per set. Hidden entirely when signed out. A set you
 * do not own (an `org-library` set, or another person's public one) renders
 * read-only — the movement list and `↧` only, no compose / rename / reorder.
 */
function renderSetList() {
  syncRepertoireTools();
  const box = el('set-list');
  box.innerHTML = '';
  const section = el('repertoire');
  if (!currentUser()) { if (section) section.hidden = true; return; }
  if (section) section.hidden = false;
  const all = sets.list();
  el('repertoire-count').textContent = all.length ? `· ${all.length}` : '';
  if (!all.length) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = 'No sets yet. “New set”, or search then “Save showing”.';
    box.append(p);
    return;
  }
  // The set being composed is the subject of the dialog — float it to the top.
  const ordered = composing
    ? [...all].sort((a, b) => (b.id === composing) - (a.id === composing))
    : all;
  for (const s of ordered) box.append(renderSetCard(s));
}

function renderSetCard(set) {
  const ids = localMovements(set);
  const rd = setReader();
  const editable = set.mine;
  const card = document.createElement('details');
  card.className = 'set-card';
  card.classList.toggle('readonly', !editable);
  card.classList.toggle('composing', composing === set.id);
  card.dataset.setId = set.setId;
  card.open = openSets.has(set.id) || composing === set.id;
  card.addEventListener('toggle', () => {
    if (card.open) openSets.add(set.id); else openSets.delete(set.id);
  });

  const summary = document.createElement('summary');
  // The set being composed carries its name as an inline field — "New set" drops
  // straight here, no modal prompt. Clicks/keys are kept off the <summary> so
  // typing does not toggle the card open/shut.
  const editingName = editable && composing === set.id;
  let label;
  if (editingName) {
    label = document.createElement('input');
    label.className = 'set-name set-name-input';
    label.value = composeName ?? set.name;
    label.placeholder = 'Set name';
    label.setAttribute('aria-label', 'Set name');
    label.addEventListener('pointerdown', (e) => e.stopPropagation());
    label.addEventListener('click', (e) => e.stopPropagation());
    label.addEventListener('input', () => { composeName = label.value; });
    label.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); label.blur(); }
      else if (e.key === 'Escape') { e.preventDefault(); composeName = null; label.value = set.name; label.blur(); }
    });
    label.addEventListener('blur', commitComposeName);
    if (focusComposeName) {
      focusComposeName = false;
      setTimeout(() => { label.focus(); label.select(); }, 0);
    }
  } else {
    label = document.createElement('span');
    label.className = 'set-name';
    label.textContent = set.name;
    if (!editable) {
      const tag = document.createElement('span');
      tag.className = 'set-tag';
      tag.textContent = 'Library';
      label.append(tag);
    }
  }
  const count = document.createElement('span');
  count.className = 'set-n';
  count.textContent = ids.length;
  count.title = `${ids.length} line${ids.length === 1 ? '' : 's'}`;
  const actions = document.createElement('span');
  actions.className = 'set-actions';

  const act = (glyph, title, fn, { pressed, danger } = {}) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = glyph;
    b.title = title;
    b.setAttribute('aria-label', title);
    if (danger) b.className = 'danger';
    if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
    b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); fn(); };
    actions.append(b);
    return b;
  };

  // "Act on this set" — the per-card cluster, ordered edit-first: compose,
  // add-showing, then drop-into-outline, rename, delete. A read-only library
  // set gets only the one action that makes sense on it (drop into outline).
  if (editable) {
    act('＋',
      composing === set.id ? 'Done composing' : 'Compose — click palette movements to add or remove them',
      () => {
        if (composing === set.id) { commitComposeName(); composing = null; }
        else { commitComposeName(); composing = set.id; composeName = null; el('set-pick').value = ''; openSets.add(set.id); }
        renderSetList();
        renderPalette();
      }, { pressed: composing === set.id });
    act('⊕', 'Add the movements now showing in the palette to this set',
      () => addShowingToSet(set));
  }
  if (editable) {
    act('✎', 'Rename this set', () => renameSet(set));
    act('✕', 'Delete this set', () => {
      if (!confirm(`Delete the set “${set.name}”? It can be restored by an admin.`)) return;
      openSets.delete(set.id);
      if (composing === set.id) { composing = null; composeName = null; }
      if (el('set-pick').value === set.id) el('set-pick').value = '';
      editSet(() => sets.remove(set.id));
    }, { danger: true });
  }

  summary.append(label, count, actions);
  card.append(summary);

  const list = document.createElement('ol');
  list.className = 'set-movements';
  if (!ids.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = editable
      ? 'Empty — drag a movement here, or use Compose.'
      : 'Empty.';
    list.append(li);
  }
  ids.forEach((text, i) => {
    // Each entry is one WDL cue line (DEC-030). Free text on an editable set —
    // the stored string is exactly what is typed — with a flag when it does not
    // read as a step of a known movement; it is kept either way, never dropped.
    const info = rd.read(text);
    const li = document.createElement('li');
    if (info.status !== 'ok') li.dataset.flag = info.status;
    let nm;
    if (editable) {
      nm = document.createElement('input');
      nm.className = 'mv-name mv-fragment';
      nm.value = text;
      nm.spellcheck = false;
      nm.setAttribute('aria-label', 'Cue line');
      nm.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); nm.blur(); }
        else if (e.key === 'Escape') { e.preventDefault(); nm.value = text; nm.blur(); }
      });
      nm.addEventListener('change', () => {
        const next = fragments.cleanFragment(nm.value);
        const a = [...localMovements(set)];
        if (!next) a.splice(i, 1);
        else if (next === a[i]) { nm.value = next; return; }
        else a[i] = next;
        queueMovements(set, a);
      });
    } else {
      nm = document.createElement('span');
      nm.className = 'mv-name';
      nm.textContent = text;
    }
    li.append(nm);
    if (info.status !== 'ok') {
      const flag = document.createElement('span');
      flag.className = 'mv-flag';
      flag.textContent = '⚠';
      flag.title = info.status === 'unresolved'
        ? `“${info.name}” is not in the movement registry — kept as written`
        : 'This does not read as a single WDL cue line — kept as written';
      li.append(flag);
    }
    if (editable) {
      const tools = document.createElement('span');
      tools.className = 'mv-tools';
      const up = document.createElement('button');
      up.type = 'button'; up.textContent = '↑'; up.title = 'Move up'; up.disabled = i === 0;
      up.onclick = () => {
        const a = [...localMovements(set)];
        [a[i - 1], a[i]] = [a[i], a[i - 1]];
        queueMovements(set, a);
      };
      const down = document.createElement('button');
      down.type = 'button'; down.textContent = '↓'; down.title = 'Move down'; down.disabled = i === ids.length - 1;
      down.onclick = () => {
        const a = [...localMovements(set)];
        [a[i + 1], a[i]] = [a[i], a[i + 1]];
        queueMovements(set, a);
      };
      const rm = document.createElement('button');
      rm.type = 'button'; rm.textContent = '✕'; rm.title = 'Remove from this set';
      rm.onclick = () => queueMovements(set, localMovements(set).filter((_, j) => j !== i));
      tools.append(up, down, rm);
      li.append(tools);
    }
    list.append(li);
  });
  card.append(list);

  if (editable) {
    // A movement dragged from the palette lands in the set.
    card.addEventListener('dragover', (e) => {
      if (![...(e.dataTransfer?.types ?? [])].includes('text/wdl-movement-id')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      card.dataset.drop = '';
    });
    card.addEventListener('dragleave', () => delete card.dataset.drop);
    card.addEventListener('drop', (e) => {
      delete card.dataset.drop;
      const id = e.dataTransfer.getData('text/wdl-movement-id');
      if (!id) return;
      e.preventDefault();
      e.stopPropagation();
      const cur = localMovements(set);
      const m = catalogue.find((x) => x.id === id);
      if (m ? rd.indexOfMovement(cur, m) < 0 : rd.indexOfId(cur, id) < 0) {
        openSets.add(set.id);
        queueMovements(set, [...cur, m ? fragments.defaultCue(m) : titleOf(id)]);
      }
    });
  }

  return card;
}

function renameSet(set) {
  const next = (prompt('Rename set', set.name) ?? '').trim();
  if (!next || next === set.name) return;
  editSet(() => sets.rename(set.id, next));
}

/**
 * Fold the movements the palette is currently showing into a set — the
 * "from the current results" half of composing, the counterpart to the
 * checklist toggle. Order is preserved; movements already in the set are left
 * where they are, new ones are appended.
 */
function addShowingToSet(set) {
  const shown = shownMovements();
  if (!shown.length) return;
  const merged = [...localMovements(set)];
  const rd = setReader();
  for (const m of shown) if (rd.indexOfMovement(merged, m) < 0) merged.push(fragments.defaultCue(m));
  openSets.add(set.id);
  queueMovements(set, merged);
}

el('search').addEventListener('input', () => { el('set-pick').value = ''; renderPalette(); });
el('set-pick').addEventListener('change', renderPalette);
el('muscle-clear').onclick = () => {
  chosenMuscles.clear();
  renderMuscleChips();
  renderPalette();
  sheet.draw();
};

addEventListener('keydown', (e) => {
  // While the modal is open its own `cancel` handler owns Esc (exit compose,
  // else close). This covers the edge case of compose mode outliving a close.
  if (e.key === 'Escape' && composing && !paletteModal.open) {
    commitComposeName();
    composing = null;
    renderSetList();
    renderPalette();
  }
});

// New set → an empty set, straight into compose mode with the name field
// focused. One path: name it, click palette movements to add them, "Done".
// No modal prompt, and no separate "now save it" step (each add live-PATCHes).
el('set-new').onclick = async () => {
  commitComposeName();
  try {
    const created = await sets.create({ name: 'New set', movements: [] });
    openSets.add(created.id);
    composing = created.id;
    composeName = created.name;
    focusComposeName = true;
    el('set-pick').value = '';
  } catch (e) {
    alert(`Could not create that set: ${e.message}`);
  }
  renderRepertoire();
};

// Not composing: snapshot the shown movements as a *new* named set (a prompt is
// fine — it is the only name entry). Composing: the same button reads "Add
// showing" and folds the shown movements into the set you are on, rather than
// spawning a parallel set with a second name prompt.
el('set-save').onclick = async () => {
  if (composing) {
    const set = setByKey(composing);
    if (set) addShowingToSet(set);
    return;
  }
  const q = el('search').value.trim();
  const name = (prompt('Name this set', q || 'My set') ?? '').trim();
  if (!name) return;
  const movements = catalogue.filter((m) => matches(m, q)).map((m) => fragments.defaultCue(m));
  try {
    const created = await sets.create({ name, movements });
    openSets.add(created.id);
  } catch (e) {
    alert(`Could not create that set: ${e.message}`);
  }
  renderRepertoire();
};

// Explicit end to composing — commit the name, drop out of compose mode. The
// per-card ＋ toggle and Esc do the same; this is the signposted one.
el('set-done').onclick = () => {
  commitComposeName();
  composing = null;
  renderRepertoire();
};

el('set-export').onclick = () => {
  // The `movement-sets.json` carrier (DEC-027, DEC-030) — a name-keyed
  // `{ name: [cue fragments] }` map inside `{ format, version, sets }`, the shape
  // Import round-trips. Version 2 = fragments; legacy id rows are normalised on
  // the way out so the file never mixes the two.
  const map = {};
  const rd = setReader();
  for (const s of sets.list()) map[s.name] = rd.normalizeAll(s.movements ?? []);
  const payload = JSON.stringify({ format: 'wdl-movement-sets', version: 2, sets: map }, null, 2);
  const url = URL.createObjectURL(new Blob([payload], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'movement-sets.json';
  a.click();
  URL.revokeObjectURL(url);
};

el('set-import').onclick = () => el('set-file').click();
el('set-file').addEventListener('change', async () => {
  const file = el('set-file').files?.[0];
  el('set-file').value = '';
  if (!file) return;
  if (!requireAccount('Importing sets to your account')) return;
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    alert('That file is not valid JSON.');
    return;
  }
  // Accept the exported envelope (v1 = registry ids, v2 = cue fragments) or a
  // bare {name: [ids-or-fragments]} object. Ids read as their bare cue.
  const incoming = data && typeof data === 'object' && !Array.isArray(data)
    ? (data.sets && typeof data.sets === 'object' && !Array.isArray(data.sets) ? data.sets : data)
    : null;
  if (!incoming) {
    alert('No movement sets found in that file.');
    return;
  }
  // Each entry becomes a *new* set of your own (DEC-027 — the carrier moves a
  // set between accounts; `setId` disambiguates a name clash with `-2`/`-3`).
  let created = 0, skipped = 0, failed = 0;
  const rd = setReader();
  for (const [name, ids] of Object.entries(incoming)) {
    if (!Array.isArray(ids) || !ids.every((x) => typeof x === 'string')) { skipped++; continue; }
    try {
      await sets.create({ name, movements: rd.importList(ids) });
      created++;
    } catch {
      failed++;
    }
  }
  await sets.load();
  renderRepertoire();
  alert(`Imported ${created} new set${created === 1 ? '' : 's'}`
    + `${skipped ? `, skipped ${skipped} malformed` : ''}`
    + `${failed ? `, ${failed} failed to save` : ''}.`);
});

// --- goals -------------------------------------------------------------------

/**
 * The workout measured against what it is for.
 *
 * The rules live in a goals file, checked by the same code the CLI runs, so the
 * builder has no opinion of its own about what a good workout is. It only asks
 * the question continuously instead of when you remember to.
 */
/**
 * The rules the workout is measured against — the shipped defaults, and yours.
 *
 * Since the goals database epic ([DEC-028]) both live in the `goals` PocketBase
 * collection, reached through `apps/shared/goals-store.js`: the `global`
 * rulesets (the `examples/goals/*.wdlg` defaults, ingested as ownerless rows —
 * with the bundled files as an offline fallback) and, signed in, your own
 * `Saved` rulesets. `localStorage['wdl.goals']` is retired with no migration;
 * Saved is a signed-in-only feature, like Save to workouts.
 *
 * `Download` still writes the buffer out as a `.wdlg`, the same file
 * `wdl goals --goals` reads. Nothing here is a private format.
 */
let goals = null;
let goalSource = '';

const GLOBAL = 'global:';
const SAVED = 'saved:';

// The picker reopens on the last ruleset you chose (2026-10-08), per browser —
// a convenience, so `localStorage`, not the DB. With nothing remembered it opens
// on `rotate-muscles` (upper/lower balance, no primary muscle twice in a row),
// the default before goals moved to the DB. `unsaved rules` is never
// remembered: its text is not persisted, so restoring it would restore nothing.
const GOAL_PICK_KEY = 'wdl.goal-pick';
const DEFAULT_GOAL = GLOBAL + 'wdl:rotate-muscles';
/**
 * The remembered pick, while it is still waiting for its option to exist — a
 * Saved ruleset only appears once sign-in resolves and `loadMine` returns, well
 * after the globals render. Cleared once applied or once you pick something
 * yourself, so a late-arriving list never overrides a choice made meanwhile.
 */
let wantedGoal = (() => { try { return localStorage.getItem(GOAL_PICK_KEY); } catch { return null; } })();

function rememberGoalPick(value) {
  if (value === 'custom') return;
  wantedGoal = null;
  try { localStorage.setItem(GOAL_PICK_KEY, value); } catch { /* private mode */ }
}

function forgetGoalPick() {
  wantedGoal = null;
  try { localStorage.removeItem(GOAL_PICK_KEY); } catch { /* private mode */ }
}

/** The `change` the page fires itself to load a ruleset — not remembered as a choice. */
const goalLoadEvent = () => new CustomEvent('change', { detail: { pageLoad: true } });

/** Select the remembered pick if its option has turned up since the first render. */
function restoreWantedGoal() {
  const pick = el('goal-pick');
  if (wantedGoal == null || pick.value === 'custom') return;
  if (pick.value === wantedGoal) { wantedGoal = null; return; }
  if (![...pick.options].some((o) => o.value === wantedGoal)) return;
  pick.value = wantedGoal;
  wantedGoal = null;
  pick.dispatchEvent(goalLoadEvent());
}

/** Surface a one-off goals error in the block's diagnostics list (cleared by the next parse). */
function showGoalError(message) {
  const li = document.createElement('li');
  const body = document.createElement('span');
  body.className = 'error';
  body.textContent = message;
  li.append(body);
  el('goal-errors').prepend(li);
}

function renderGoalPicker(select) {
  const pick = el('goal-pick');
  const was = select ?? pick.value;
  pick.innerHTML = '';
  const add = (value, label, into) => {
    const o = document.createElement('option');
    o.value = value; o.textContent = label;
    (into ?? pick).append(o);
  };
  add('', 'no goals');
  const global = document.createElement('optgroup');
  global.label = 'Global';
  for (const g of goalsStore.globals()) add(GLOBAL + g.goalId, g.title, global);
  if (global.childElementCount) pick.append(global);
  if (currentUser()) {
    const mine = goalsStore.mine();
    if (mine.length) {
      const group = document.createElement('optgroup');
      group.label = 'Saved';
      for (const g of mine) add(SAVED + g.goalId, g.title, group);
      pick.append(group);
    }
  }
  add('custom', 'unsaved rules');
  pick.value = [...pick.options].some((o) => o.value === was) ? was : '';
  el('goal-drop').hidden = !pick.value.startsWith(SAVED);
}

/** Parse whatever is in the editor and report both halves: the rules, and the workout. */
function readGoals() {
  const errors = el('goal-errors');
  errors.innerHTML = '';
  if (!goalSource.trim()) { goals = null; return renderFindings(); }
  const parsed = parseGoals(goalSource);
  for (const e of parsed.errors) {
    const li = document.createElement('li');
    const where = document.createElement('span');
    where.className = 'where';
    where.textContent = e.line ? `${e.line}  ` : '';
    const body = document.createElement('span');
    body.className = 'error';
    body.textContent = e.message;
    li.append(where, body);
    errors.append(li);
  }
  // Rules that did parse still apply. Refusing to check anything because one
  // line is wrong hides the answer to a question you already asked correctly.
  goals = parsed;
  renderFindings();
}

function setGoalSource(text) {
  goalSource = text;
  el('goal-text').value = text;
  readGoals();
}

/**
 * What the rules made of the workout.
 *
 * A caveat is not a finding. "The amounts are floors" is true of every AMRAP
 * ever written and says how to *read* the findings; "quads: 2 movements, at
 * most 1" says the workout breaks a rule you set. Listed together in the same
 * colour, the first reads as a fifth complaint about a workout that has one.
 * So they are separated: notes above, in the margin's voice, and the list holds
 * only things that are actually wrong.
 */
function renderFindings() {
  const list = el('findings');
  const notes = el('goal-notes');
  list.innerHTML = '';
  notes.replaceChildren();
  notes.hidden = true;

  // One per line. Concatenated into a paragraph they ran together into a single
  // sentence about two unrelated things — "…no fixed rep count. No muscle data
  // for bike or rower or skierg, tiebreak: time + rounds, so no rule can see
  // them." — which reads as one long complaint rather than two short facts.
  const note = (message) => {
    const div = document.createElement('div');
    div.textContent = message;
    notes.append(div);
    notes.hidden = false;
  };
  const say = (severity, message) => {
    const li = document.createElement('li');
    const body = document.createElement('span');
    body.className = severity;
    body.textContent = message;
    li.append(body);
    list.append(li);
  };

  if (!goals || !goals.rules.length) return note('No rules to check against.');
  if (!has('canonicalMovements') || !has('muscles')) {
    return say('warning', 'no muscle data loaded — nothing can be checked');
  }
  let report;
  try {
    report = check(compile(parse(text()).workout), goals);
  } catch (e) {
    return say('error', `cannot check: ${e.message}`);
  }

  // Both of these change what the numbers mean, so they are said before them.
  if (report.unbounded) {
    note('Open-ended, so the amounts are floors — an AMRAP has no fixed rep count.');
  }
  for (const name of report.unresolved) {
    note(`No muscle data for “${name}” — no rule can see it.`);
  }

  if (!report.findings.length) return say('ok', 'every rule satisfied');
  for (const f of report.findings) {
    say('error', `${f.rule}: ${f.message}${f.count > 1 ? `  (×${f.count})` : ''}`);
  }
}

el('goal-pick').addEventListener('change', async (e) => {
  const value = el('goal-pick').value;
  // Only a choice is remembered — not the `change` the page dispatches itself
  // to load the initial / restored ruleset (`goalLoadEvent`, marked by `detail`).
  if (!e.detail?.pageLoad) rememberGoalPick(value);
  el('goal-drop').hidden = !value.startsWith(SAVED);
  if (!value || value === 'custom') return setGoalSource(value === 'custom' ? goalSource : '');
  const key = value.startsWith(SAVED) ? value.slice(SAVED.length) : value.slice(GLOBAL.length);
  try {
    const entry = await goalsStore.get(key);
    setGoalSource(entry?.source ?? '');
  } catch (e) {
    console.warn('no goals:', e.message);
    setGoalSource('');
  }
});

el('goal-edit').onclick = () => {
  const box = el('goal-text');
  box.hidden = !box.hidden;
  el('goal-edit').textContent = box.hidden ? 'Edit rules' : 'Hide rules';
  if (!box.hidden) box.focus();
};

// Editing detaches from whatever it was loaded from: what is in the box is what
// is being checked, and leaving the picker on `rotate muscles` while the rules
// say something else would be a lie about which is which.
el('goal-text').addEventListener('input', () => {
  goalSource = el('goal-text').value;
  const pick = el('goal-pick');
  if (pick.value !== 'custom') { pick.value = 'custom'; el('goal-drop').hidden = true; }
  readGoals();
});

el('goal-open').onclick = () => el('goal-file').click();
el('goal-file').addEventListener('change', async () => {
  const file = el('goal-file').files?.[0];
  if (!file) return;
  el('goal-text').hidden = false;
  el('goal-edit').textContent = 'Hide rules';
  setGoalSource(await file.text());
  el('goal-pick').value = 'custom';
  el('goal-drop').hidden = true;
});

// A ruleset's name is its `.wdlg` `goals:` title (DEC-028 — `title` is
// `parseGoals(source).title`), not a prompted label; the collection needs it.
// Signed-in only, like Save to workouts. Re-saving the same title PATCHes the
// row it already resolves to rather than colliding on the unique `goalId`.
el('goal-save').onclick = async () => {
  if (!goalSource.trim()) return;
  if (!currentUser()) { showGoalError('Sign in to save rules to your account.'); return; }
  const title = (parseGoals(goalSource).title ?? '').trim();
  if (!title) { showGoalError('Add a `goals: <name>` header line before saving.'); return; }
  const existing = goalsStore.mine().find((g) => g.title === title);
  try {
    if (existing) {
      await goalsStore.update(existing.id, { title, source: goalSource });
    } else {
      const wait = goalsStore.create({ title, source: goalSource });
      renderGoalPicker();                       // the optimistic row is in the cache now
      await wait;
    }
    const saved = goalsStore.mine().find((g) => g.title === title);
    renderGoalPicker(saved ? SAVED + saved.goalId : '');
    if (saved) rememberGoalPick(SAVED + saved.goalId);
  } catch (e) {
    renderGoalPicker('custom');                 // roll the optimistic row back
    showGoalError(`Could not save: ${e.message}`);
  }
};

// The file this writes is the one `wdl goals --goals` reads. Rules drafted here
// are not in a private format; they are the same artifact, earlier.
el('goal-download').onclick = () => {
  if (!goalSource.trim()) return;
  const base = parseGoals(goalSource).title ?? 'goals';
  const name = base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'goals';
  const url = URL.createObjectURL(new Blob([goalSource], { type: 'text/plain' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}.wdlg`;
  a.click();
  URL.revokeObjectURL(url);
};

el('goal-drop').onclick = async () => {
  const value = el('goal-pick').value;
  if (!value.startsWith(SAVED)) return;
  const entry = goalsStore.mine().find((g) => g.goalId === value.slice(SAVED.length));
  if (!entry || !confirm(`Delete the rules "${entry.title}"? It can be restored by an admin.`)) return;
  try {
    await goalsStore.remove(entry.id);
  } catch (e) {
    showGoalError(`Could not delete: ${e.message}`);
    return;
  }
  renderGoalPicker('');
  // The remembered ruleset is gone; the next load falls back to the default
  // rather than opening on "no goals" nobody chose.
  forgetGoalPick();
  setGoalSource('');
};

// --- accounts: sign in, Workouts menu, sharing -----------------------------
//
// Additive on top of everything above. Signed out, the builder is exactly what
// it was — Download .wdl / Open… a local file still the only persistence, and
// none of this shown. Signed in (Google, via PocketBase — DEC-016), the current
// buffer can be saved to an account, listed, reopened, renamed, deleted, and
// given a share link. `packages/core` never hears about any of it: a stored
// workout is just its `.wdl` text in a column.

/**
 * The saved workout this document is attached to, or `null`: what Save updates.
 * Set by opening one from the list or by the first Save, and kept with the
 * document, so undoing back to a workout brings back where it is saved. Editing
 * keeps the attachment, so Save updates the same record rather than forking.
 *
 * It holds only for the account that opened it, which is why signing out does
 * not have to clear anything. `org` is set (the `LIBRARIES` entry) when an admin
 * has an organization's workout open (DEC-048). `savePlan` says when a save goes
 * somewhere else all the same.
 */
function opened() {
  const { open } = history.doc;
  const user = currentUser();
  return open && user && open.by === user.id && (!open.org || user.admin) ? open : null;
}
/** The signed-in user's workouts, newest edit first. Refreshed after each write. */
let mineList = [];
/** A one-line status shown in the panel — the outcome of the last action. */
let mineNote = '';

// --- search over own + public workouts (task L4, DEC-021) -------------------
// A debounced search box in the My-workouts panel. Non-empty query → the panel
// shows `searchWorkouts` hits (own + any public, each labelled whose) instead
// of the plain list; cleared → the plain list is back. Your own are newest edit
// first, and a library is A to Z.

/** `null` while not searching; otherwise `[{ rec, label }]` for the last query. */
let mineSearchResults = null;
/** The live query string, kept so a panel re-render doesn't drop it. */
let mineSearchQuery = '';
/** Monotonic token — a slow search that resolves after a newer one is discarded. */
let mineSearchSeq = 0;
let mineSearchTimer = null;
/** The one persistent <input> node — re-appended (not rebuilt) so focus survives. */
let mineSearchInput = null;

function getMineSearchInput() {
  if (mineSearchInput) return mineSearchInput;
  const input = document.createElement('input');
  input.type = 'search';
  input.className = 'mine-search';
  input.placeholder = 'Search workouts by name or @id…';
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.value = mineSearchQuery;
  input.oninput = () => onMineSearchInput(input.value);
  mineSearchInput = input;
  return input;
}

function onMineSearchInput(value) {
  mineSearchQuery = value;
  clearTimeout(mineSearchTimer);
  const term = value.trim();
  if (!term) {
    mineSearchResults = null;
    mineSearchSeq++; // cancel any in-flight resolve
    if (mineNote.startsWith('Search')) mineNote = '';
    renderMinePanel();
    return;
  }
  mineSearchTimer = setTimeout(() => runMineSearch(term), 220);
}

async function runMineSearch(term) {
  const seq = ++mineSearchSeq;
  try {
    const hits = await searchWorkouts(term);
    if (seq !== mineSearchSeq) return;
    const me = currentUser()?.id;
    const labelled = await Promise.all(hits.map(async (rec) => {
      if (rec.owner === me) return { rec, label: 'mine', mine: true };
      const h = await getHandle(rec.owner);
      return { rec, label: h ? `@${h}` : 'public', mine: false };
    }));
    if (seq !== mineSearchSeq) return;
    mineSearchResults = labelled;
    if (mineNote.startsWith('Search')) mineNote = '';
  } catch (e) {
    if (seq !== mineSearchSeq) return;
    mineSearchResults = [];
    mineNote = `Search failed: ${e.message}`;
  }
  renderMinePanel();
}

/**
 * Load a fetched workout row into the editor, making the one attach-vs-detach
 * call the builder makes everywhere: a row the signed-in user owns **attaches**
 * (`opened()`, Save updates it), and so does an organization's for an
 * admin, who can save over it (DEC-048); anyone else's —
 * or any row while signed out — opens as a **detached editable copy**
 * (nothing `opened()`, so the first Save creates a fresh row re-namespaced to the user's handle by
 * `pocketbase.js`, the DEC-021 copy flow, no fork concept). Shared by the
 * *Workouts* panel's search hits (`openFoundWorkout`) and the board's Edit
 * round-trip (`?w=` on load, in the bootstrap).
 */
function openRecord(rec, mine) {
  openDocument(rec.source, about(rec, mine));
  mineNote = opened()
    ? ''
    : `Opened ${rec.wdlId || rec.title || 'workout'} — a read-only copy; Save makes it yours.`;
  el('mine').open = false;
  renderMinePanel();
}

/** What `edit-history.js` keeps of a saved workout that is opened. */
function about(rec, mine) {
  const org = currentUser()?.admin ? LIBRARIES.find((l) => l.id === rec.owner) : undefined;
  return { row: rec.id, server: rec.source, open: mine || org ? attachment(rec, org) : null };
}

const attachment = (rec, org) =>
  ({ id: rec.id, title: rec.title, visibility: rec.visibility, hidden: rec.hidden, wdlId: rec.wdlId, org, by: currentUser()?.id });

/**
 * A document was saved as `rec`. It may not be the one on screen any more, and
 * the text may have moved on while the save was on its way. The search results
 * may hold that row from before, and reopening it there must not bring back the
 * old text, so they get the new one too.
 *
 * The text stored has the whole ID on its `@id` line. If nothing was typed meanwhile
 * the editor shows that, rather than the prefix or the taken ID it was saved from.
 */
function savedAs(doc, source, rec, org) {
  if (history.doc === doc && text() === source && rec.source !== source) {
    lines = toLines(rec.source);
    source = text();
    history.amend(source);
    picked = null;
    render();
  }
  Object.assign(doc, { open: attachment(rec, org), row: rec.id, saved: source, server: rec.source });
  for (const hit of mineSearchResults ?? []) if (hit.rec.id === rec.id) hit.rec = rec;
  stepsChanged();
}

/**
 * Open a search hit into the editor — `openRecord` with the hit's precomputed
 * `mine` flag (`rec.owner === currentUser()?.id`, set in `runMineSearch`).
 */
function openFoundWorkout(hit) {
  openRecord(hit.rec, hit.mine);
}

/**
 * Open a search hit on the board in a new tab, addressed by `linkKey` — a
 * public one by its `wdlId` (`<handle>:<slug>`, which `getByAnyId` resolves
 * there), any other by record id. The builder header's *Open on the board ↗*
 * covers the *current buffer* (via the `#<source>` hash); this is the per-row
 * shortcut for a workout you have not opened.
 */
function openHitOnBoard(rec) {
  window.open(`../display/?w=${encodeURIComponent(linkKey(rec))}`, '_blank', 'noopener');
}

/**
 * A list of search hits. Each row: the title, an owner label, an `↗` "open on
 * the board" shortcut, and click-to-open into the editor (`openFoundWorkout` —
 * your own attaches, a public one opens as a detached read-only copy, the
 * DEC-021 copy flow, unless you are an admin and it is an organization's).
 */
function renderHitList(hits, emptyMessage) {
  const list = document.createElement('div');
  list.className = 'mine-list';
  if (!hits.length) {
    list.append(hintP(emptyMessage));
    return list;
  }
  for (const hit of hits) {
    const row = document.createElement('div');
    row.className = 'mine-row';
    if (opened()?.id === hit.rec.id) row.classList.add('current');

    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'mine-open';
    const title = document.createElement('span');
    title.className = 'mine-title';
    title.textContent = hit.rec.title || hit.rec.wdlId || 'Untitled workout';
    const who = document.createElement('span');
    who.className = 'mine-label';
    if (hit.mine) who.classList.add('is-mine');
    who.textContent = hit.label;
    open.append(title, who);
    open.onclick = () => openFoundWorkout(hit);

    row.append(open, iconBtn('↗', 'Open on the board', () => openHitOnBoard(hit.rec)));
    if (!hit.mine && !LIBRARIES.some((l) => l.id === hit.rec.owner)) {
      row.append(iconBtn('⚑', 'Report', () => askReport({ kind: 'workout', item: hit.rec.id, name: title.textContent })));
    }
    list.append(row);
  }
  return list;
}

function renderSearchResults() {
  return renderHitList(mineSearchResults, 'No matches.');
}

// --- the Libraries chip row (task V2, DEC-021) -----------------------------
// The curated org accounts own the library. A chip is pure sugar over the search
// box above: it types `<handle>:` into the field and lets the normal debounced
// `searchWorkouts` path run, which takes that prefix as a search of the library:
// all of its workouts, from A to Z.

/** True when the live query is exactly `<handle>:` — the chip's lit state. */
const libraryChipActive = (handle) =>
  mineSearchQuery.trim().toLowerCase() === `${handle}:`;

/** The "Libraries" chip row — one chip per curated org; a click fills the
 *  search box with `<handle>:` (re-click or clearing the box returns to the
 *  plain saved list). The `.mine-examples` / `.examples-label` class names are
 *  L7's and stay — only the label the reader sees changed. */
function renderLibrariesRow() {
  const row = document.createElement('div');
  row.className = 'menu-row mine-examples';
  const label = document.createElement('span');
  label.className = 'examples-label';
  label.textContent = 'Libraries';
  row.append(label);
  for (const org of LIBRARIES) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'mine-chip';
    if (libraryChipActive(org.handle)) chip.classList.add('active');
    chip.textContent = org.label;
    chip.title = `Search @${org.handle}'s library`;
    chip.onclick = () => {
      const input = getMineSearchInput();
      input.value = libraryChipActive(org.handle) ? '' : `${org.handle}:`;
      onMineSearchInput(input.value);
    };
    row.append(chip);
  }
  return row;
}

/** The `#` title the parser reads off the current buffer, if any. */
const currentTitle = () => parse(text()).workout.title ?? '';

const flashMine = (message) => { mineNote = message; renderMinePanel(); };

/** `updated` as a coarse "when" — PocketBase autodate is `YYYY-MM-DD HH:MM:SS.sssZ`. */
function relTime(s) {
  if (!s) return '';
  const then = new Date(s.replace(' ', 'T'));
  const secs = (Date.now() - then.getTime()) / 1000;
  if (!Number.isFinite(secs)) return '';
  if (secs < 60) return 'just now';
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)}h ago`;
  if (secs < 604800) return `${Math.floor(secs / 86400)}d ago`;
  return then.toLocaleDateString();
}

// --- "this needs an account" ---------------------------------------------------
// 2026-10-06: a signed-out "Create movement" used to go all the way to the
// server and come back as PocketBase's bare `400 "Failed to create record."`.
// Every control that writes stays clickable, but checks first and answers with
// this notice instead of a request the server is bound to refuse. The server
// rules stay the real boundary; `call()` in pocketbase.js rewrites the error a
// refused write still produces (expired session, revoked admin) into the same
// words, and `e.auth` routes it back here.
const authNotice = el('auth-notice');

function showAuthNotice(message, { offerSignIn = !currentUser() } = {}) {
  el('auth-notice-msg').textContent = message;
  el('auth-notice-signin').hidden = !offerSignIn;
  if (!authNotice.open) authNotice.showModal();
  el(offerSignIn ? 'auth-notice-signin' : 'auth-notice-close').focus();
}
el('auth-notice-close').onclick = () => authNotice.close();
el('auth-notice-signin').onclick = () => { authNotice.close(); startSignIn(); };
authNotice.addEventListener('click', (e) => { if (e.target === authNotice) authNotice.close(); });

/**
 * True when the signed-in account may do `what` (a sentence-start gerund
 * phrase — "Saving a workout"); otherwise shows the notice and returns false.
 * `admin` is for the global layers (movements, vocabularies) whose write rule
 * is `@request.auth.admin = true`.
 */
function requireAccount(what, { admin = false } = {}) {
  const user = currentUser();
  if (!user) {
    showAuthNotice(`${what} requires being signed in.`);
    return false;
  }
  if (admin && !user.admin) {
    const who = user.name || user.email || 'this account';
    showAuthNotice(`${what} requires an admin account — you are signed in as ${who}, which is not an admin.`, { offerSignIn: false });
    return false;
  }
  return true;
}

// The session can end mid-page (`call()` finding the token expired on a
// refused write) — repaint whatever shows who you are.
window.addEventListener('wdl-auth-change', () => { renderIdentity(); renderMinePanel(); });

async function startSignIn() {
  try {
    keepDraft();   // the redirect leaves the page and comes back to it
    await beginGoogleSignIn(location.href);
  } catch (e) {
    flashMine(`Sign-in could not start: ${e.message}`);
    alert(`Sign-in could not start: ${e.message}`);
  }
}

function renderIdentity() {
  drawIdentity();
  fitHeader();
}

function drawIdentity() {
  const box = el('identity');
  box.innerHTML = '';
  const user = currentUser();
  el('movements').hidden = !user;
  el('movement-new').hidden = !user?.admin;
  if (!user) {
    // Save stays visible signed out (2026-10-06): it says that saving needs an
    // account.
    el('mine').hidden = false;
    const b = document.createElement('button');
    b.id = 'signin';
    b.textContent = 'Sign in with Google';
    b.onclick = startSignIn;
    box.append(b);
    return;
  }
  el('mine').hidden = false;
  if (user.avatarUrl) {
    const img = document.createElement('img');
    img.className = 'avatar';
    img.src = user.avatarUrl;
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => img.remove();
    box.append(img);
  }
  const who = document.createElement('span');
  who.className = 'who';
  // The handle is missing right after a first sign-in, while `ensureHandle()` assigns one.
  who.textContent = [user.name || user.email || 'Signed in', user.handle && `@${user.handle}`].filter(Boolean).join(' ');
  const settings = document.createElement('a');   // where the handle is changed (DEC-065)
  settings.className = 'to-settings';
  settings.href = '../settings/';
  settings.textContent = 'Settings';
  const out = document.createElement('button');
  out.textContent = 'Sign out';
  out.onclick = () => {
    keepDraft();   // while it is known whose it is
    signOut();
    mineList = [];
    mineNote = '';
    mineSearchResults = null;
    mineSearchQuery = '';
    mineSearchInput = null;
    sets.clear();
    goalsStore.clearMine();
    composing = null;
    composeName = null;
    openSets.clear();
    renderIdentity();
    renderMinePanel();
    renderRepertoire();
    renderGoalPicker();
  };
  // An admin gets a link to the PocketBase admin UI, served same-origin at `/_/`
  // (deploy/nginx/wdl.conf). It opens in its own tab and asks for a superuser
  // sign-in of its own: this app's `admin` flag is not a PocketBase superuser.
  if (user.admin) {
    const adminLink = document.createElement('a');
    adminLink.id = 'admin-link';
    adminLink.className = 'button';
    adminLink.href = `${location.origin}/_/`;
    adminLink.target = '_blank';
    adminLink.rel = 'noopener';
    adminLink.textContent = 'Admin';
    adminLink.title = 'Open the PocketBase admin';
    box.append(adminLink);
  }
  box.append(who, settings, out);
}

async function refreshMineList() {
  try {
    mineList = await listMine();
  } catch (e) {
    mineList = [];
    mineNote = `Could not load your workouts: ${e.message}`;
  }
}

function hintP(text) {
  const p = document.createElement('p');
  p.className = 'menu-hint';
  p.textContent = text;
  return p;
}

function iconBtn(glyph, title, fn) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'menu-icon';
  b.textContent = glyph;
  b.title = title;
  b.onclick = fn;
  return b;
}

/** What Save will do with the text as it stands: `savePlan`'s answer. */
const planned = () => savePlan(text(), {
  open: opened(), saved: history.doc.saved ?? '', handle: currentHandle(), admin: !!currentUser()?.admin,
});

// --- Save ---
// One button in the header. Where saving can mean only one thing it does that,
// and where it can't, it opens its panel: an organization's workout is
// everyone's, a changed ID makes another workout, an admin picks whose a new one
// is, and the ID can name an account the user can't save to (DEC-059). The panel
// is drawn again as you type, because its words say what a press will do.

const savePanel = el('save-panel');

function openSave(open) {
  savePanel.hidden = !open;
  el('save-more').setAttribute('aria-expanded', String(open));
  renderSave();
}

/** Nothing to save: no changes, and the text doesn't ask for another ID or account either. */
const isSaved = (isNew) => !!opened() && !history.dirty && !isNew;

function pressSave() {
  if (!currentUser()) { saveWorkout(); return; }   // which says what it needs
  const { org, isNew, unmet } = planned();
  const asks = org || unmet || (isNew && (opened() || currentUser().admin));
  if (asks || isSaved(isNew)) openSave(savePanel.hidden); else saveWorkout();
}
el('save-now').onclick = pressSave;
el('save-more').onclick = () => openSave(savePanel.hidden);
addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's' && !document.querySelector('dialog[open]')) {
    e.preventDefault();
    pressSave();
  }
});

/** What came of saving or sharing. */
function saidOfSave(message) {
  openSave(false);
  renderMinePanel();
  notice(message);
}

/** The header's menus close on a press anywhere else, and on Escape. */
function closeMenus(but) {
  for (const menu of document.querySelectorAll('details.menu[open]')) if (menu !== but) menu.open = false;
  if (!savePanel.hidden && el('save') !== but) openSave(false);
}
addEventListener('pointerdown', (e) => closeMenus(e.target.closest?.('.menu')));
header.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  const back = e.target.closest('.menu')?.querySelector('summary, #save-more');
  closeMenus();
  back?.focus();
});

function renderSave() {
  const user = currentUser();
  el('save-more').hidden = !user;
  if (!user) savePanel.hidden = true;
  const open = opened();
  docLink.to(open && (open.visibility || 'private') !== 'private' ? shareUrl(open.id) : '');
  const { org, isNew, wdlId, unmet } = user ? planned() : {};
  const done = isSaved(isNew);
  el('save-now').textContent = done ? 'Saved' : 'Save';
  el('save').classList.toggle('wanted', !done && (history.dirty || !!open));
  if (savePanel.hidden) return;
  const actions = document.createElement('div');
  actions.className = 'menu-row';
  const button = (label, onclick) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = onclick;
    actions.append(b);
  };
  const say = [];

  button(isNew && (open || org) ? `Save as new to ${org?.label ?? 'my workouts'}`
    : org ? `Save to ${org.label}` : open ? 'Save' : 'Save to my workouts', () => saveWorkout());
  if (isNew) {
    if (org) say.push(`Adds ${wdlId}, which everyone can see.`);
    else if (open || unmet) say.push(`Adds ${wdlId} to your workouts.`);
    if (open) say.push(`${open.wdlId || 'The one you opened'} stays as it was.`);
    if (open && open.org?.handle === org?.handle) button('Change its ID instead…', () => changeId(open, wdlId));
  } else if (org) {
    say.push(`Changes ${open.wdlId} for everyone. To save a new one, change the ID.`);
  } else {
    button('Save as copy', saveAsCopy);
  }
  if (unmet) {
    const theirs = LIBRARIES.find((l) => l.handle === unmet);
    say.push(theirs ? `Only an admin can save to ${theirs.label}.` : `“${unmet}:” is no account you can save to.`);
  }

  const rows = [actions];
  if (currentUser().admin) rows.unshift(renderDestination(org));
  if (say.length) rows.push(hintP(say.join(' ')));
  // An admin's edit can't change who sees an organization's workout (DEC-048).
  if (open && !open.org) rows.push(renderShareRow(open));
  savePanel.replaceChildren(...rows);
}

/**
 * Whose workout it will be, for an admin (DEC-059). The answer is the prefix in the
 * text's `@id` line, so picking one writes it there and typing one picks it here.
 */
function renderDestination(org) {
  const row = document.createElement('label');
  row.className = 'menu-row';
  const pick = document.createElement('select');
  for (const [value, label] of [['', 'My workouts'], ...LIBRARIES.map((l) => [l.handle, l.label])]) {
    pick.append(new Option(label, value));
  }
  pick.value = org?.handle ?? '';
  pick.onchange = () => {
    const mine = currentHandle();
    if (!pick.value && !mine) return;
    change(toLines(withIdHandle(text(), pick.value || mine, [mine])));
    render();
  };
  row.append('Save to', pick);
  return row;
}

function renderMinePanel() {
  const panel = el('mine-panel');
  if (!panel) return;
  renderSave();
  // `innerHTML = ''` blurs the search box; refocus it below if it was active.
  const searchWasActive = mineSearchInput && document.activeElement === mineSearchInput;
  panel.innerHTML = '';

  if (!currentUser()) {
    panel.append(hintP('Sign in to save workouts to your account.'));
    return;
  }

  panel.append(getMineSearchInput());
  if (searchWasActive) {
    const n = mineSearchInput.value.length;
    mineSearchInput.focus();
    mineSearchInput.setSelectionRange(n, n);
  }
  panel.append(renderLibrariesRow());

  if (mineNote) panel.append(hintP(mineNote));

  if (mineSearchResults !== null) {
    panel.append(renderSearchResults());
    return;
  }

  const list = document.createElement('div');
  list.className = 'mine-list';
  if (!mineList.length) {
    list.append(hintP('No saved workouts yet.'));
  } else {
    for (const w of mineList) list.append(renderMineRow(w));
  }
  panel.append(list);
}

function renderShareRow(open) {
  const row = document.createElement('div');
  row.className = 'menu-row share-row';

  const label = document.createElement('span');
  label.className = 'share-label';
  label.textContent = 'Sharing';

  const sel = document.createElement('select');
  for (const v of ['private', 'unlisted', 'public']) {
    const o = document.createElement('option');
    o.value = v;
    o.textContent = v;
    sel.append(o);
  }
  sel.value = open.visibility || 'private';
  sel.onchange = async () => {
    const want = sel.value;
    try {
      const rec = await pbUpdate(open.id, { visibility: want });
      open.visibility = rec.visibility;
      await refreshMineList();
      saidOfSave(want === 'private'
        ? 'Now private — the link resolves only for you.'
        : want === 'unlisted'
          ? 'Now unlisted — anyone with the link can open it. The button by the title copies it.'
          : 'Now public.');
    } catch (e) {
      sel.value = open.visibility || 'private';
      saidOfSave(`Could not change sharing: ${e.message}`);
    }
  };

  row.append(label, sel);
  if (open.hidden || currentUser()?.blocked) row.append(hintP(`WEX keeps this from everyone but you, whatever is picked here. To ask why, write to ${CONTACT}.`));
  return row;
}

function renderMineRow(w) {
  const row = document.createElement('div');
  row.className = 'mine-row';
  if (opened()?.id === w.id) row.classList.add('current');

  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'mine-open';
  const title = document.createElement('span');
  title.className = 'mine-title';
  title.textContent = w.title || 'Untitled workout';
  const when = document.createElement('span');
  when.className = 'mine-when';
  when.textContent = relTime(w.updated);
  open.append(title, when);
  open.onclick = () => openMine(w);

  row.append(open, iconBtn('✎', 'Rename', () => renameMine(w)), iconBtn('✕', 'Delete', () => deleteMine(w)));
  return row;
}

let saving = false;

/** What the browse page filters by goes with each save, once the movements are here to name. */
const facts = () => (has('canonicalMovements') ? { describe } : {});

/**
 * Save the text as the Save panel says it will be (DEC-059): over the workout that is open,
 * or as a new one when the ID or the account is another. `newId` is `changeId`'s, to
 * save over the open one and give it the ID the text asks for.
 */
async function saveWorkout({ newId = false } = {}) {
  if (saving || !requireAccount('Saving a workout')) return;
  saving = true;
  const { doc } = history;
  const source = text();
  const open = opened();
  const { org, isNew } = planned();
  const title = currentTitle() || open?.title || 'Untitled workout';
  const over = open && (newId || !isNew);
  try {
    const rec = !over ? await pbCreate({ title, source, org, ...facts() })
      : await pbUpdate(open.id, { source, title }, { ...(newId ? { org } : open), ...facts() });
    savedAs(doc, source, rec, org ?? undefined);
    await refreshMineList();
    const where = org ? ` to ${org.label}` : '';
    if (over && open.wdlId && rec.wdlId !== open.wdlId) {
      saidOfSave(`Saved${where}. Its ID changed from ${open.wdlId} to ${rec.wdlId}, so links with the old one no longer open it.`);
    } else if (!over && (open || org)) {
      saidOfSave(`Saved${where} as a new workout, ${rec.wdlId}.${open ? ` ${open.wdlId || 'The other one'} is unchanged.` : ''}`);
    } else saidOfSave(org ? `Saved to ${org.label} as ${rec.wdlId}.` : over ? 'Saved.' : `Saved to your workouts as ${rec.wdlId}.`);
  } catch (e) {
    saidOfSave(`Could not save: ${e.message}`);
    if (e.auth) showAuthNotice(e.message, { offerSignIn: e.auth !== 'forbidden' });
  } finally {
    saving = false;
  }
}

/** The one way an open workout gets another ID: it breaks links, so it is asked for by name. */
function changeId(open, to) {
  if (!confirm(`Change the ID of this workout from ${open.wdlId} to ${to}? Links with the old ID will stop opening it.`)) return;
  return saveWorkout({ newId: true });
}

async function saveAsCopy() {
  if (!requireAccount('Saving a workout')) return;
  const { doc } = history;
  const source = text();
  const base = currentTitle() || opened()?.title || 'Untitled workout';
  try {
    const rec = await pbCreate({ title: `${base} (copy)`, source, ...facts() });
    savedAs(doc, source, rec);
    await refreshMineList();
    saidOfSave('Saved as a new copy.');
  } catch (e) {
    saidOfSave(`Could not save a copy: ${e.message}`);
    if (e.auth) showAuthNotice(e.message, { offerSignIn: e.auth !== 'forbidden' });
  }
}

async function openMine(w) {
  try {
    openRecord(await pbGetById(w.id), true);
  } catch (e) {
    flashMine(`Could not open “${w.title || 'Untitled workout'}”: ${e.message}`);
  }
}

async function renameMine(w) {
  const next = (prompt('Rename workout', w.title || '') ?? '').trim();
  if (!next || next === w.title) return;
  try {
    const rec = await pbUpdate(w.id, { title: next });
    const open = opened();
    if (open?.id === w.id) { open.title = rec.title; stepsChanged(); }
    await refreshMineList();
    flashMine('Renamed.');
  } catch (e) {
    flashMine(`Could not rename: ${e.message}`);
  }
}

async function deleteMine(w) {
  if (!confirm(`Delete “${w.title || 'Untitled workout'}”? It can be restored by an admin.`)) return;
  try {
    await pbRemove(w.id);
    history.forget(w.id);
    stepsChanged();
    await refreshMineList();
    flashMine('Deleted.');
  } catch (e) {
    flashMine(`Could not delete: ${e.message}`);
  }
}

// --- bootstrap ---------------------------------------------------------------
// Last, because everything above declares what it needs and this hands it over.

// The core is handed its data; it reads no files itself. Each of these makes a
// different part of the app work, and each is loaded separately so that missing
// one degrades that part rather than taking the builder down with it.
const load = (url) => fetch(new URL(url, location.href))
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status} ${url}`))));

// The curated registry: autocomplete, and the name checks in `validate`.
const curated = load(REGISTRY)
  .then((data) => {
    provide({ movements: () => data.movements });
    curatedMovements = data.movements;
  })
  .catch((e) => console.warn('no movement registry:', e.message));

// The merged corpus: the palette, and everything the goal rules read. Larger,
// and wanted a moment later, so it does not hold up the first render.
const analysis = Promise.all([load(CANONICAL), load(MUSCLES)])
  .then(([movements, muscles]) => {
    provide({ canonicalMovements: () => movements.movements, muscles: () => muscles.muscles });
    catalogue = movements.movements;
    vocabulary = muscles.muscles;
    renderMuscleChips();
    renderPalette();
    renderSetList();
    renderFindings();
    renderBody();
  })
  .catch((e) => {
    console.warn('no analysis data:', e.message);
    el('palette-count').textContent = 'movement data unavailable';
  });

// X1: the DB movement list, layered over the static curated file once both file
// loads have settled (so `curatedMovements` / `catalogue` are populated to merge
// into). Fetched now, in parallel with the files, so a slow `/api` never blanks
// the palette the files already filled. `/api` absent or failing → keep the
// file-only list, with `inDb:false` stamped for X2 / X3. See `applyDbLayer`.
const dbMovements = listMovements().catch((e) => {
  console.warn('no /api movement list — palette shows the static files only:', e.message);
  return null;
});
Promise.all([curated, analysis, dbMovements]).then(([, , rows]) => {
  if (Array.isArray(rows)) applyDbLayer(rows);
  else markStaticProvenance();
});

renderGoalPicker();
renderSets();
renderSetList();
curated.finally(render);

// The Global rulesets come from the `goals` collection, with the bundled
// `.wdlg` files as the offline fallback; select the default once it resolves,
// and load + check it once the muscle data is in too (the check needs both).
//
// The remembered pick wins if it is a global (or "no goals"); a remembered
// Saved ruleset waits in `wantedGoal` for `loadMine`. Otherwise the default is
// `rotate-muscles`, as before goals moved to the DB (`GOALS[0]` pre-G2). G2
// (`2512c23`) switched to "the first global", and globals sort by `goalId`,
// which silently made `ramp-the-pull` the default (restored 2026-10-08).
const goalsReady = goalsStore.loadGlobal()
  .then(() => {
    const values = ['', ...goalsStore.globals().map((g) => GLOBAL + g.goalId)];
    const initial = wantedGoal != null && values.includes(wantedGoal) ? wantedGoal
      : values.includes(DEFAULT_GOAL) ? DEFAULT_GOAL
      : values[1] ?? '';
    if (initial === wantedGoal) wantedGoal = null;
    renderGoalPicker(initial);
  })
  .catch(() => {});
Promise.all([analysis.catch(() => {}), goalsReady])
  .then(() => el('goal-pick').dispatchEvent(goalLoadEvent()));

// Accounts: paint the signed-out state immediately (a stored token, if any, is
// still unverified), then revalidate it against the server and, if it holds,
// pull the workout list.
renderIdentity();
renderMinePanel();

/**
 * Put a text that was handed over in the editor. It was typed somewhere else and saved nowhere, so
 * it counts as unsaved. The same text again, after Back, is what is here already.
 */
function openHanded(source) {
  if (source && `${source}\n` !== text()) openDocument(source, { saved: null });
  return history.doc;
}
const handedDoc = handed && openHanded(handed);
addEventListener('hashchange', () => openHanded(takeHanded()));

if (pickedUp) { stepsChanged(); notice('This is the workout you hadn\'t saved. “New” starts another.'); }

// `?w=<id|handle:slug>` — the board's "Edit in builder" round-trip. Load that
// saved workout into the editor once auth is settled (the attach-vs-detached
// call needs `currentUser()`), degrading to the default buffer with a warning
// on a failed fetch the way the registry loads above do. `?w=` is left in the
// address bar untouched. A reload keeps what this tab had open instead, which
// may be that workout with changes, or another one.
const keepsPlace = sameTab && kept.page === wParam && (history.dirty || history.canUndo || !!history.doc.row);

refreshAuth().then(async (user) => {
  renderIdentity();
  renderMinePanel();
  if (user) {
    refreshMineList().then(renderMinePanel);
    sets.load().then(renderRepertoire).catch(() => {});
    goalsStore.loadMine().then(() => { renderGoalPicker(); restoreWantedGoal(); }).catch(() => {});
  }
  if (wParam && handed) {
    // A saved workout with changes made on the board. Save may go on updating it if it is theirs, and
    // its text is still the one the board got (`checkSaved` has the same rule).
    try {
      const rec = await getByAnyId(wParam);
      if (markOf(rec.source) !== wVersion) { handedDoc.open = null; stepsChanged(); notice('This workout was changed somewhere else since. Saving makes a new one.'); return; }
      Object.assign(handedDoc, about(rec, rec.owner === currentUser()?.id), { saved: `${toLines(rec.source).join('\n')}\n` });
      stepsChanged();
      renderMinePanel();
      if (history.doc === handedDoc && history.dirty) notice(`This is ${rec.title ? `“${rec.title}”` : 'the saved workout'} with your changes from the board. They are not saved yet.`);
    } catch (e) {
      console.warn('could not load that workout, so Save makes a new one —', wParam, e.message);
    }
  } else if (wParam && !keepsPlace) {
    try {
      const rec = await getByAnyId(wParam);
      openRecord(rec, rec.owner === currentUser()?.id);
    } catch (e) {
      console.warn('could not load that workout —', wParam, e.message);
    }
  } else {
    await checkSaved();
  }
});

/**
 * A kept draft can be days old, or from before a sign-in. Look at the saved
 * workout it came from again: with no changes of yours, take what is there now.
 * With changes, Save may go on updating it only if nobody else has since.
 */
async function checkSaved() {
  const { doc } = history;
  if (!doc.row) return;
  let rec;
  try {
    rec = await getByAnyId(doc.row);
  } catch (e) {
    if (e.status !== 404 || !currentUser()) return;   // offline, or not theirs to see signed out
  }
  if (history.doc !== doc) return;
  const mine = !!rec && rec.owner === currentUser()?.id;
  if (rec && !history.dirty) { openRecord(rec, mine); return; }
  const org = currentUser()?.admin ? LIBRARIES.find((l) => l.id === rec?.owner) : undefined;
  const had = opened();
  const same = !!rec && rec.source === doc.server;
  doc.open = same && (mine || org) ? attachment(rec, org) : null;
  if (had && !same) {
    notice(rec ? 'This workout was changed somewhere else since. Saving makes a new one.'
      : 'The saved workout was deleted since. Saving makes a new one.');
  }
  stepsChanged();
  renderMinePanel();
}
