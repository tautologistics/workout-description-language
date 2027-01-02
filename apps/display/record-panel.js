/**
 * The result, as something to look at, correct and keep.
 *
 * There is one record and it is a `Result`. The measured half comes from the
 * board, the rest is typed here, and every view of it, the table of times, the
 * weights, the text and the file, is drawn from that one object. The text can be
 * edited too: it is read back into the record, so an edit there is an edit
 * everywhere.
 *
 * The sessions page corrects a saved session with this same panel. There the
 * measured half is what the record already says.
 */

import {
  parseResult, formatResult, resultData, totalOf, roundsOf, clockText, loadsOf,
} from '../../build/web/core/result.js';
import { pickAt } from '../../build/web/core/choices.js';
import {
  asWritten, compose, fields, followPicks, join, recorded, withLoad,
} from '../../build/web/core/weights.js';
import { readRest, restFor } from '../../build/web/core/rests.js';
import { formatRestRange } from '../../build/web/core/units.js';
import { keepEstimates, withEstimates } from '../../build/web/core/estimate.js';
import { timesView } from '../shared/times-view.js';
import { rechoose } from './choices.js';
import { estimates } from './estimates.js';
import { holdButton } from './hold.js';
import { roundsView } from './rounds-view.js';

const UNIT = 'wdl.unit';
const el = (id) => document.getElementById(id);
const node = (tag, props = {}, ...children) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
};

/** What goes in `<section id="record">`. A page shows the parts it has a use for. */
const PARTS = `
  <div class="record-head">
    <div>
      <h2 id="record-title">Result</h2>
      <p class="hint" id="record-when"></p>
    </div>
    <button id="record-undo" class="phone" type="button">Undo the finish</button>
    <button id="record-close" type="button">Close</button>
  </div>

  <div class="record-part after">
    <label class="record-field">Score
      <input id="record-score" autocomplete="off">
    </label>
    <p class="hint" id="record-score-note"></p>
    <div id="record-reps" class="phone">
      <span id="record-reps-where"></span>
      <span class="stepper">
        <button type="button" class="nudge" data-by="-1" aria-label="One rep less">−</button>
        <output id="record-reps-n">0</output>
        <button type="button" class="nudge" data-by="1" aria-label="One rep more">+</button>
      </span>
    </div>
  </div>

  <!-- Where the workout leaves the rest between sets open. Only before the start: during it the clock has them.
       First of all, since the weights can wait and these can't. -->
  <div class="record-part" id="rests-part" hidden>
    <div class="part-head">
      <h3>Rest between sets</h3>
      <button id="rests-each" class="quiet" type="button"></button>
    </div>
    <div id="rests"></div>
    <p class="hint" id="rests-hint"></p>
  </div>

  <div class="record-part" id="weights-part">
    <!-- On a phone the division is chosen on the screen this one covers. -->
    <div id="weights-division" class="choice phone" role="group" aria-label="Division"></div>
    <!-- Where the workout says "Run or Row": which one, for every round or for each. -->
    <h3 class="after" id="choices-title">Movements done</h3>
    <div id="choices"></div>
    <div class="part-head">
      <h3 class="after" id="weights-title">Weights used</h3>
      <button id="weights-as-written" type="button" hidden>Used the weights as written</button>
    </div>
    <div id="weights"></div>
    <select id="weight-add" aria-label="Add a weight to another movement"></select>
  </div>

  <div class="record-part after">
    <h3>Times</h3>
    <div id="times"></div>
    <div id="skips"></div>
    <select id="skip-add" aria-label="Mark what was skipped"></select>
    <p id="estimate-none" class="hint" hidden></p>
    <button id="estimate-open" type="button" hidden>Estimate the missing times</button>
    <div id="estimates" class="estimates" hidden></div>
  </div>

  <div class="record-part after">
    <label class="record-field">Notes
      <textarea id="record-notes" rows="2"></textarea>
    </label>
  </div>

  <details class="record-part after">
    <summary>As text</summary>
    <textarea id="record-text" spellcheck="false" aria-label="The result as text"></textarea>
  </details>

  <!-- Who can see it, where the account can share sessions: ../shared/share.js. -->
  <div class="record-part after" id="record-share" hidden></div>

  <div class="record-go"><button id="record-done" type="button">Done</button></div>
  <p id="record-problem" class="record-problem" role="alert" hidden></p>
  <div class="record-actions after">
    <button id="record-account" class="primary" type="button" hidden>Save to your account</button>
    <a id="record-sessions" href="../sessions/" hidden>Your sessions</a>
    <button id="record-ways" class="phone" type="button" aria-expanded="false">Other ways to save</button>
    <button id="record-json" type="button">Save as JSON</button>
    <button id="record-save" type="button">Save as .wdlr</button>
    <button id="record-copy" type="button">Copy text</button>
    <span id="record-said" class="said" role="status"></span>
  </div>
`;

/**
 *   measured()  `{ fields, note, scoredBy, partway }`: what the board observed, as fields
 *               of a `Result`, what it could not tell, what the workout is scored by, and
 *               the full rounds and the movement it was left on, where reps are left to count
 *   rows(record) the rows of `weightRows` for this session
 *   choices()   the rows of `choiceRows` for it
 *   choose(line, list, record) takes the picks for one line with a choice: they are the page's,
 *               like the times, since they say which steps there are. `measured` has them after
 *   rests()     the places between sets where the workout leaves the rest to be said, while it still can be
 *   rest(list)  takes what was given for them, as a record has it. `measured` has it after
 *   skips(record) the rows of `skipRows` for it: what can be marked as skipped, and what is
 *   skip(row, on, record) marks one, or takes the mark off. The page's too, and in `measured` after
 *   typed(record) the text was edited, and this is what it says now
 *   look        registry records for a name
 *   live()      whether the clock is running
 *   small()     whether this is a phone, where the times are drawn a round at a time
 *   undo()      what takes the finish back, where there is one to take back
 *   lists()     settles when the movement lists are in, or are not coming
 *   changed()   something here is worth keeping
 *   shown()     what the panel shows has moved on
 *   closed()    it was put away by the person
 *   title()     what the panel is called, once there is a result in it
 *   saved       the record is of a session that is over and saved, so every part shows
 */
export function recordPanel({
  measured, rows, choices, choose, rests = () => [], rest = () => {}, skips, skip, typed, look, live, small, undo, lists, changed, shown = () => {}, closed = () => {}, title = () => 'Result', saved = false,
}) {
  const panel = el('record');
  panel.innerHTML = PARTS;
  const text = el('record-text');
  const said = (message) => { el('record-said').textContent = message; };

  let record = parseResult('result: x');
  let raw;            // the text as typed, while the record is exactly what it says
  let broken = '';    // why the text cannot be read, when it cannot
  let seen = '';      // the state of the session the measured half was taken from
  let scored;         // the score the board measured then, to know one that was typed
  let shape = '';     // which rows are drawn
  let drawn = '';     // the state of the session on the screen
  let asked = false;  // the weights have been put to this person, for this session
  let asking = false; // and are on the screen because the board opened them
  let each = false;   // a rest for each exercise, and not one for all
  const byRound = new Set();
  const added = new Set();   // movements with nothing to choose, given a weight anyway
  const apart = new Set();   // lines with a choice made round by round
  const more = new Map();    // and how many rounds to show of one that goes on
  const put = new Map();     // the weight of a movement that was picked and then wasn't

  const empty = () => {
    record = { ...parseResult('result: x'), workout: undefined };
    raw = undefined; broken = ''; seen = ''; scored = undefined; shape = '';
    asked = false;
    each = false;
    byRound.clear();
    added.clear();
    apart.clear();
    more.clear();
    put.clear();
  };
  empty();

  const stateOf = ({ fields: f }) => JSON.stringify([f.times, f.paused, f.division, f.choices, f.rests]);

  /**
   * Take what the board has measured since the last time. Anything typed stays:
   * weights, notes, and a score that is no longer the one the board put there.
   */
  function refresh() {
    const now = measured();
    const state = stateOf(now);
    if (state === seen) return false;
    const typed = record.score !== undefined && record.score !== scored;
    record = {
      ...record, ...now.fields, score: typed ? record.score : now.fields.score,
      times: keepEstimates(record.times, now.fields.times ?? record.times),
    };
    scored = now.fields.score;
    seen = state;
    raw = undefined;
    broken = '';
    return true;
  }

  const source = () => raw ?? formatResult(record);

  function edited() {
    raw = undefined;
    broken = '';
    if (document.activeElement !== text) text.value = source();
    problem();
    said('');
    changed();
  }

  const problem = () => {
    el('record-problem').textContent = broken;
    el('record-problem').hidden = !broken;
    // Asked for, there is one button, and it says whether anything was answered.
    const skip = asking && !record.loads.length && !record.choices.length && !record.rests.length;
    el('record-done').textContent = skip ? 'Skip for now' : 'Done';
    el('record-done').classList.toggle('primary', !skip);
    for (const id of ['record-json', 'record-save', 'record-copy']) el(id).disabled = !!broken;
    shown();
  };

  // --- weights ---------------------------------------------------------------

  const unit = () => { try { return localStorage.getItem(UNIT) || ''; } catch { return ''; } };
  const keepUnit = (u) => { try { localStorage.setItem(UNIT, u); } catch { /* refused */ } };

  function usualUnit(all) {
    for (const r of all) for (const t of r.times) { const u = fields(t.written).unit; if (u) return u; }
    return unit() || 'lb';
  }

  const pick = (options, value, label, onchange) => {
    const s = node('select', { onchange });
    s.setAttribute('aria-label', label);
    for (const [v, name] of options) s.append(node('option', { value: v, textContent: name, selected: String(v) === String(value) }));
    return s;
  };

  /** The fields for one value: how many, how heavy, how high, or which band. */
  function value(row, now, written, usual, name, onchange) {
    const [is, asked] = [fields(now), fields(written)];
    const box = node('span', { className: 'value-fields' });
    const type = (key, placeholder, label, wide) => {
      const i = node('input', { value: is[key] ?? '', placeholder: placeholder ?? '', oninput: onchange, size: wide ? 8 : 4 });
      if (!wide) i.inputMode = 'decimal';
      i.setAttribute('aria-label', `${name}, ${label}`);
      i.autocomplete = 'off';
      return i;
    };
    const parts = {};
    if (is.other !== undefined) {
      parts.other = type('other', '', 'as typed', true);
      box.append(parts.other);
      return { box, read: () => compose({ other: parts.other.value }), hint() {} };
    }
    if (row.sizes.weight) {
      if (row.sizes.height) box.append(node('span', { className: 'of-what of-weight', textContent: 'weight' }));
      const count = is.count ?? asked.count ?? (row.sizes.pair ? 2 : 1);
      if (row.sizes.pairs || count > 1) {
        box.append(parts.count = pick([[1, 'one'], [2, 'pair of'], ...(count > 2 ? [[count, `${count} ×`]] : [])], count, `${name}, how many`, onchange));
      }
      const u = is.unit ?? asked.unit ?? usual;
      parts.unit = pick(['lb', 'kg', ...(['lb', 'kg'].includes(u) ? [] : [u])].map((x) => [x, x]), u, `${name}, unit`,
        () => { keepUnit(parts.unit.value); onchange(); });
      parts.weight = type('weight', asked.weight, 'weight');
      box.append(stepper(parts.weight, name, () => heavier(parts.unit.value, Number(parts.weight.value)), onchange), parts.unit);
    }
    if (row.sizes.height) {
      const u = is.heightUnit ?? asked.heightUnit ?? (usual === 'kg' ? 'cm' : 'in');
      parts.heightUnit = pick([...new Set(['in', 'cm', u])].map((x) => [x, x]), u, `${name}, height unit`, onchange);
      box.append(node('span', { className: 'of-what', textContent: 'height' }), parts.height = type('height', asked.height, 'height'), parts.heightUnit);
    }
    if (row.sizes.band) box.append(parts.band = type('band', 'color', 'band', true), node('span', { className: 'of-what', textContent: 'band' }));
    return {
      box,
      read: () => compose(Object.fromEntries(Object.entries(parts).map(([k, i]) => [k, k === 'count' ? Number(i.value) : i.value]))),
      /** What an empty field stands for, shown in it. */
      hint(value) {
        const f = fields(value);
        for (const k of ['weight', 'height', 'band']) if (parts[k] && f[k]) parts[k].placeholder = f[k];
      },
    };
  }

  /** A plate or the next bell along: the least that is worth a press. */
  const heavier = (unit, now) => (unit !== 'kg' ? 5 : now < 30 ? 1 : 2.5);

  /**
   * A field with less and more beside it, for a hand that should not have to type.
   * The first press takes the weight that stands in the empty field, if one does;
   * holding goes on. Only a phone shows the two buttons.
   */
  function stepper(input, name, by, onchange) {
    const nudge = (sign) => {
      const [now, asked] = [parseFloat(input.value), parseFloat(input.placeholder)];
      const to = !Number.isNaN(now) ? now + sign * by() : !Number.isNaN(asked) ? asked : sign > 0 ? by() : NaN;
      if (Number.isNaN(to)) return;
      input.value = to > 0 ? String(Math.round(to * 100) / 100) : '';
      onchange();
    };
    const button = (sign, text, label) => holdButton({ text, label: `${name}, ${label}`, className: 'phone nudge', act: () => nudge(sign) });
    return node('span', { className: 'stepper' }, button(-1, '−', 'less'), input, button(1, '+', 'more'));
  }

  // --- which movement ----------------------------------------------------------

  /** A row of buttons, one for each movement. `is` is the one picked, and `held` that it goes by the round before. */
  function picker(row, at, is, held, label, pick) {
    const box = node('div', { className: `pick-one${held ? ' held' : ''}` });
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', label);
    row.options.forEach((text, i) => {
      const b = node('button', { type: 'button', textContent: text, onclick: () => pick(i === is && !held ? -1 : i) });
      b.setAttribute('aria-pressed', String(i === is));
      b.dataset.is = `${row.line}.${at}.${i}`;
      box.append(b);
    });
    return box;
  }

  /** What was picked, where the workout says "Run or Row". The weights under it are for the ones picked. */
  function picks() {
    const all = choices();
    const pressed = el('choices').contains(document.activeElement) && document.activeElement.dataset.is;
    el('choices').replaceChildren(...all.map((row) => {
      const { line, list, times } = row;
      const name = `${row.amount ? `${row.amount}, which one?` : 'Which one?'}${row.place ? ` (${row.place.nth} of ${row.place.of})` : ''}`;
      const set = (next) => {
        const was = rows(record);
        refresh();
        choose(line, next, record);
        refresh();
        record = { ...record, loads: followPicks(record.loads, was, rows(record), look, put) };
        edited();
        draw();
        weights();
      };
      const is = pickAt(list, 0);
      const changes = list.some((i) => i !== is);
      const each = changes || apart.has(line);
      const said = list.some((i) => i >= 0);
      const values = node('div', { className: 'weight-values' });
      let another;
      if (!each) values.append(picker(row, 0, is, false, `${name} ${row.of}`, (i) => set(i < 0 ? [] : [i])));
      else {
        // Nobody knows how often an AMRAP comes round, so there it is a few, and as many more as are asked for.
        const ahead = row.goesOn && !record.times.length;
        const shown = ahead ? Math.max(times.length, more.get(line) ?? 3 * row.goesOn) : times.length;
        for (let i = 0; i < shown; i++) {
          const where = times[i] ?? `${times[i % row.goesOn].replace(/\d+/, String(Math.floor(i / row.goesOn) + 1))}`;
          const last = ahead && i >= shown - row.goesOn ? ' and after' : '';
          values.append(node('div', { className: 'weight-value' }, node('span', { className: 'where', textContent: where + last }),
            picker(row, i, pickAt(list, i), i >= list.length, `${name} ${where}`, (k) => set(rechoose(list, i, k, { pickAt })))));
        }
        if (ahead) {
          another = node('button', { type: 'button', className: 'quiet', textContent: 'One more round',
            onclick: () => { more.set(line, shown + row.goesOn); picks(); } });
          another.dataset.is = `${line}.more`;
        }
      }
      const state = node('span', { className: `weight-state${said ? ' has' : ''}`, textContent: said ? 'recorded' : 'not picked yet' });
      const box = node('div', { className: 'weight choice-of' },
        node('div', { className: 'weight-name' }, node('span', { textContent: name }), state), values);
      if (another) box.append(another);
      if (row.switches || each) {
        const b = node('button', {
          type: 'button', className: 'quiet',
          textContent: each ? 'Same every time' : `${record.times.length ? 'Changed' : 'Changes'} between ${row.switches}`,
          onclick: () => {
            if (each) { apart.delete(line); if (list.length > 1) { set(is < 0 ? [] : [is]); return; } } else apart.add(line);
            picks();
          },
        });
        b.dataset.is = `${line}.each`;
        box.append(b);
      }
      return box;
    }));
    // The buttons are new ones, and whoever goes by the keyboard is still on the one they pressed.
    if (pressed) el('choices').querySelector(`[data-is="${pressed}"]`)?.focus({ preventScroll: true });
    return all;
  }

  /**
   * The rows with something to choose, and those with a weight given anyway. Not a movement
   * that is only one of several to pick from: what it weighs is asked once it is picked.
   */
  const showing = (all) => all.filter((r) => (r.sized && !r.open) || added.has(r.key) || recorded(record.loads, r, look));

  /** And which fields it has: those it is asked for, a weight it was given anyway, and whatever is recorded, so that none of it is lost. */
  function fieldsOf(row) {
    const values = loadsOf({ value: recorded(record.loads, row, look)?.value ?? '' }).map(fields);
    const has = (key) => values.some((f) => f[key]);
    // A value is a band or a weight, so a band that is there takes the place of the weight it isn't asked for beside.
    const banded = has('band') && !row.sizes.band;
    return {
      ...row.sizes,
      weight: has('weight') || (!banded && (row.sizes.weight || !row.sized || added.has(row.key))),
      height: row.sizes.height || has('height'),
      band: row.sizes.band || has('band'),
    };
  }

  function weights() {
    const choosing = picks();
    const all = rows(record);
    const shown = showing(all).map((r) => ({ ...r, sizes: fieldsOf(r) }));
    const usual = usualUnit(all);
    const box = el('weights');
    box.replaceChildren();
    for (const row of shown) {
      const now = recorded(record.loads, row, look)?.value ?? '';
      const [values, asked] = [loadsOf({ value: now }), row.times.map((t) => t.written)];
      const hint = row.hint && !asked.some((t) => fields(t).weight) ? `written as ${row.hint}` : '';
      const changes = new Set(row.times.map((t) => t.split ?? t.written)).size > 1;
      const apart = row.times.length > 1 && (byRound.has(row.key) || values.length > 1 || (changes && row.times.length <= 12));
      const count = apart ? Math.max(row.times.length, values.length) : 1;
      const read = [];
      const save = () => {
        const typed = read.map((v) => v.read());
        // A round left empty is the same as the one before it, so say that one.
        typed.reduce((before, t, k) => { if (!t && before) read[k].hint(before); return t || before; }, '');
        record = { ...record, loads: withLoad(record.loads, row, join(typed), look) };
        mark();
        edited();
        offer(all);
      };
      const list = node('div', { className: 'weight-values' });
      for (let i = 0; i < count; i++) {
        const where = apart ? row.times[i]?.where || `time ${i + 1}` : '';
        const split = changes && apart ? row.times[i]?.split : '';
        const v = value(row, values[Math.min(i, values.length - 1)] ?? '', asked[i] ?? '', usual, where ? `${row.movement}, ${where}` : row.movement, save);
        read.push(v);
        list.append(node('div', { className: 'weight-value' }, ...(where ? [node('span', { className: 'where', textContent: split ? `${where} · ${split}` : where })] : []), v.box));
      }
      const state = node('span', { className: 'weight-state' });
      const mark = () => {
        const has = !!recorded(record.loads, row, look);
        state.textContent = has ? 'recorded' : !changes && row.times[0]?.split ? row.times[0].split : hint || (asked.some(Boolean) ? 'not recorded yet' : '');
        state.classList.toggle('has', has);
      };
      mark();
      const name = node('div', { className: 'weight-name' }, node('span', { textContent: row.movement }), state);
      const line = node('div', { className: 'weight' }, name, list);
      if (row.times.length > 1 && !values[1] && !(changes && row.times.length <= 12)) {
        line.append(node('button', {
          type: 'button', className: 'quiet',
          textContent: apart ? 'Same every time' : record.times.length ? 'Changed between rounds' : 'Changes between rounds',
          onclick: () => { if (apart) byRound.delete(row.key); else byRound.add(row.key); weights(); },
        }));
      }
      box.append(line);
    }
    // A band has no weight beside it, and a box may have.
    const rest = all.filter((r) => !shown.some((x) => x.key === r.key && (x.sizes.weight || x.sizes.band)));
    const add = el('weight-add');
    add.hidden = !rest.length;
    add.replaceChildren(node('option', { value: '', textContent: 'Add a weight to…' }),
      ...rest.map((r) => node('option', { value: r.key, textContent: r.movement })));
    add.onchange = () => {
      const row = rest.find((r) => r.key === add.value);
      if (row) added.add(row.key);
      weights();
    };
    el('weights-part').hidden = !all.length && !choosing.length;
    el('choices-title').hidden = !choosing.length;
    el('weights-title').hidden = !all.length;
    offer(all);
    restFields();
    naming();
    shape = shapeOf(all, choosing);
  }
  // The whole of each row, since any of it can change what is drawn: the larger movement list
  // may arrive after this opened, and give a lift its weight or take away its `pair of`.
  const shapeOf = (all, choosing) => JSON.stringify([all, choosing, rests()]);

  /** One press for a workout done as written, there while any of it is unrecorded. */
  function offer(all) {
    const open = all.filter((r) => !r.open && asWritten(r) && !recorded(record.loads, r, look));
    const b = el('weights-as-written');
    b.hidden = !open.length;
    b.onclick = () => {
      record = { ...record, loads: open.reduce((loads, r) => withLoad(loads, r, asWritten(r), look), record.loads) };
      edited();
      weights();
    };
  }

  // --- the rest between sets ---------------------------------------------------

  const SECONDS = 15;
  /** What was typed, in seconds: `2` is minutes and `90` is not. Undefined where it is no length. */
  function lengthOf(typed) {
    const text = typed.trim();
    if (/^\d+([.,]\d+)?$/.test(text)) {
      const n = Number(text.replace(',', '.'));
      return Math.round(n <= 10 ? n * 60 : n);
    }
    const d = readRest(text)?.duration;
    return d?.kind === 'duration' ? d.seconds : undefined;
  }

  function restFields() {
    const open = rests();
    el('rests-part').hidden = !open.length;
    if (!open.length) return;
    const names = [...new Set(open.map((p) => p.of))];
    const given = restFor(open, record.rests);
    const apart = names.length > 1 && (each || record.rests.some((r) => r.of !== undefined));
    const fields = (apart ? names : [undefined]).map((name) => {
      const at = open.findIndex((p) => name === undefined || p.of === name);
      const { rest: said } = open[at];
      const input = node('input', {
        type: 'text', inputMode: 'decimal', autocomplete: 'off', className: 'rest-length',
        value: given[at]?.value ?? '', placeholder: said?.atLeast ? formatRestRange(said.atLeast, said.duration.seconds) : 'min:sec',
        onchange: () => save(),
      });
      input.setAttribute('aria-label', name ? `Rest between sets of ${name}` : 'Rest between sets');
      const nudge = (sign) => {
        const now = lengthOf(input.value);
        const to = now === undefined ? said?.duration?.seconds ?? 120 : now + sign * SECONDS;
        input.value = to > 0 ? clockText(to) : '';
        save();
      };
      const button = (sign, text, label) => holdButton({ text, label: `${input.getAttribute('aria-label')}, ${label}`, className: 'phone nudge', act: () => nudge(sign) });
      const state = node('span', { className: 'weight-state' });
      const line = node('div', { className: 'weight' },
        node('div', { className: 'weight-name' }, node('span', { textContent: name ?? 'All sets' }), state),
        node('div', { className: 'weight-values' }, node('span', { className: 'stepper' }, button(-1, '−', 'less'), input, button(1, '+', 'more'))));
      return { name, input, state, line };
    });
    const save = () => {
      const list = [];
      for (const { name, input, state } of fields) {
        const typed = input.value.trim();
        const seconds = lengthOf(typed);
        const wrong = !!typed && seconds === undefined;
        state.textContent = wrong ? 'not a length, like 2 or 1:30' : '';
        input.toggleAttribute('aria-invalid', wrong);
        if (!seconds) continue;
        input.value = clockText(seconds);
        list.push({ ...(name === undefined ? {} : { of: name }), value: clockText(seconds) });
      }
      rest(list);
      refresh();
      edited();
    };
    el('rests').replaceChildren(...fields.map((f) => f.line));
    const b = el('rests-each');
    b.hidden = names.length < 2;
    b.textContent = apart ? 'Same for all' : 'Different for each';
    b.onclick = () => {
      const first = record.rests[0]?.value;
      each = !apart;
      rest(!first ? [] : each ? names.map((of) => ({ of, value: first })) : [{ value: first }]);
      refresh();
      edited();
      restFields();
    };
    const said = open.filter((p) => p.rest);
    const ranges = said.filter((p) => p.rest.atLeast).length;
    el('rests-hint').textContent = ranges && ranges === said.length ? 'Left empty, a rest is the longest the workout gives.'
      : ranges ? 'Left empty, a rest is the longest the workout gives, or lasts until you press Next.'
      : said.length ? 'Left empty, a rest lasts until you press Next.' : 'Left empty, there is no rest on the clock.';
  }

  /** What wasn't done: what is marked, and the rest to choose from. */
  let listed = '';
  function drawSkips() {
    const all = record.times.length ? skips(record) : [];
    // The times move on every second while the clock runs, and somebody may have the list open.
    const now = JSON.stringify(all);
    if (now === listed) return;
    listed = now;
    const set = (row, on) => { refresh(); skip(row, on, record); refresh(); edited(); draw(); weights(); el('skip-add').focus({ preventScroll: true }); };
    el('skips').replaceChildren(...all.filter((r) => r.on).map((r) => node('p', { className: 'skip-of' }, `${r.name}, skipped`,
      node('button', { type: 'button', className: 'quiet', textContent: 'I did it', onclick: () => set(r, false) }))));
    const rest = all.filter((r) => !r.on);
    const add = el('skip-add');
    add.hidden = !rest.length;
    add.replaceChildren(node('option', { value: '', textContent: 'Mark something you skipped…' }), ...rest.map((r, i) => node('option', { value: i, textContent: r.name })));
    add.onchange = () => set(rest[add.value], true);
  }

  /** For a press that was forgotten. It only ever changes the record when it is told to. */
  const guesses = estimates({
    button: el('estimate-open'),
    box: el('estimates'),
    take(parts) { record = withEstimates(record, parts); edited(); draw(); },
  });

  // --- drawing ---------------------------------------------------------------

  /** A record kept by hand may have a day and no time. */
  const dayAndTime = (date) => (!date ? '' : date.includes('T')
    ? new Date(date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
    : new Date(`${date}T00:00`).toLocaleDateString([], { dateStyle: 'medium' }));

  /** The rounds are the board's to count; the reps of the last one are asked for, by a phone's buttons. */
  let reps;
  function drawReps(partway) {
    const typed = partway && /^(\d+)(?:\s*\+\s*(\d+))?$/.exec(record.score ?? '');
    const n = typed && typed[1] === partway.rounds ? Number(typed[2] ?? 0) : undefined;
    el('record-reps').hidden = n === undefined;
    if (n === undefined) return;
    el('record-reps-where').textContent = `Reps in round ${Number(partway.rounds) + 1}, where you got to ${partway.at}`;
    el('record-reps-n').textContent = String(n);
    reps = (by) => {
      const to = Math.max(0, n + by);
      record = { ...record, score: to ? `${partway.rounds} + ${to}` : partway.rounds };
      edited();
      draw();
    };
  }
  for (const b of el('record-reps').querySelectorAll('.nudge')) b.onclick = () => reps(Number(b.dataset.by));

  /** What there is to fill in before the start, and what the panel is then called, asked and not. */
  const TITLES = {
    weights: ['What weights will you use?', 'Weights'],
    movements: ['Which movements will you do?', 'Movements'],
    'movements and weights': ['What will you use?', 'Movements and weights'],
    rests: ['How long will you rest?', 'Rests'],
  };
  const titles = () => {
    const { picks: toPick, rests: toRest, all } = api.tally();
    const list = rows(record);
    const asked = [...new Set([...list.filter((r) => r.sized), ...showing(list)])].map(fieldsOf);
    const sizes = asked.length && asked.every((f) => !f.weight && !f.band) ? 'heights' : 'weights';
    const sized = all > toPick + toRest || asked.length;
    const kinds = [rests().length && 'rests', toPick && 'movements', sized && sizes].filter(Boolean);
    const said = [kinds.slice(0, -1).join(', '), kinds[kinds.length - 1]].filter(Boolean).join(' and ') || 'weights';
    return TITLES[said] ?? [`What ${said} will you use?`, `${said[0].toUpperCase()}${said.slice(1)}`];
  };

  /** The title goes by the fields, and those also change where the session didn't: a weight added, or the larger movement list. */
  const naming = () => {
    el('record-title').textContent = saved || record.times.length ? title() : titles()[asking ? 0 : 1];
  };

  function draw() {
    const { note, scoredBy, partway } = measured();
    const data = resultData(record);
    const begun = saved || record.times.length > 0;
    panel.classList.toggle('before', !begun);
    panel.classList.toggle('asking', asking);
    naming();
    const rounds = roundsOf(record).filter((r) => !r.within.length && !r.unfinished && !r.skipped && !r.partly);
    el('record-when').textContent = begun ? [
      dayAndTime(data.date), record.times.length ? clockText(totalOf(record)) : '', rounds.length > 1 ? `${rounds.length} ${rounds[0].is.word}s` : '',
      record.paused ? `paused ${clockText(record.paused)}` : '',
    ].filter(Boolean).join(' · ')
      : rests().length ? 'The clock has your rests from the start. Anything else can wait until afterwards.'
      : asking ? `For your own record${data.title ? ` of ${data.title}` : ''}, so you can compare next time. You can also do it afterwards.`
      : 'Set what you will use, or do it afterwards.';
    el('weights-as-written').textContent = begun ? 'Used the weights as written' : 'Use the weights as written';
    if (document.activeElement !== el('record-score')) el('record-score').value = record.score ?? '';
    el('record-score').placeholder = scoredBy ?? '';
    el('record-score-note').textContent = note ?? '';
    drawReps(partway);
    el('record-undo').hidden = !undo();
    if (document.activeElement !== el('record-notes')) el('record-notes').value = record.notes.join('\n');
    guesses.update(record, data, live());
    el('estimate-none').textContent = guesses.none.join(' ');
    el('estimate-none').hidden = !guesses.none.length;
    el('times').replaceChildren(small() ? roundsView(data, el('times')) : timesView(data));
    drawSkips();
    text.readOnly = live();
    if (document.activeElement !== text) text.value = source();
    problem();
    drawn = seen;
  }

  text.oninput = () => {
    const read = parseResult(text.value);
    if (read.errors.length) {
      broken = `Line ${read.errors[0].line} cannot be read: ${read.errors[0].message}. Nothing is saved until it can.`;
      problem();
      return;
    }
    record = read;
    typed(read);
    seen = stateOf(measured());
    raw = text.value;
    broken = '';
    draw();
    weights();
    changed();
  };
  el('record-score').oninput = (e) => { record = { ...record, score: e.target.value.trim() || undefined }; edited(); };
  el('record-notes').oninput = (e) => {
    record = { ...record, notes: e.target.value.split('\n').map((l) => l.trim()).filter(Boolean) };
    edited();
  };

  /** The filename a person would have chosen: the date and what it was. */
  const fileName = (ext) => {
    const title = (resultData({ ...record, times: [] }).title || 'result').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return `${(record.date ?? '').slice(0, 10)}-${title || 'result'}.${ext}`;
  };
  const download = (body, type, ext) => {
    const a = node('a', { href: URL.createObjectURL(new Blob([body], { type })), download: fileName(ext) });
    a.click();
    URL.revokeObjectURL(a.href);
    said(`Saved ${a.download}`);
  };
  // The weights are matched to their movements by name, which takes the movement lists.
  el('record-json').onclick = async () => {
    await lists();
    download(`${JSON.stringify(resultData(record), null, 2)}\n`, 'application/json', 'json');
  };
  el('record-save').onclick = () => download(source(), 'text/plain', 'wdlr');
  el('record-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(source()); said('Copied'); } catch (e) { said(`Could not copy: ${e.message}`); }
  };

  const api = {
    get isOpen() { return !panel.hidden; },
    /** The record as it stands, when it began, and whether the text on the screen can be read. */
    get now() { return { source: source(), date: record.date, broken: !!broken }; },
    said,
    /** `at` is the part to show first, by id. */
    open(at, byItself = false) {
      asked = true;
      asking = byItself;
      refresh();
      draw();
      weights();
      said('');
      panel.hidden = false;
      document.body.classList.add('recording');
      ways(false);
      if (at) el(at).scrollIntoView(); else panel.scrollTop = 0;
    },
    /**
     * Opened by the board, before the start, where a movement has a weight to put
     * down: once for a session, however it is put away.
     */
    ask() { if (!asked && api.tally().all) api.open(undefined, true); },
    close() {
      panel.hidden = true;
      asking = false;
      document.body.classList.remove('recording');
    },
    /** The session moved on, or the registry arrived, while this may be open. */
    update() {
      if (panel.hidden) return;
      refresh();
      if (seen !== drawn) draw();
      if (shape !== shapeOf(rows(record), choices()) && ![el('weights'), el('rests')].some((e) => e.contains(document.activeElement))) weights();
    },
    /** The screen turned into a phone's, or out of one. */
    redraw() { if (!panel.hidden) draw(); },
    /** How many choices, weights and open rests there are to give, how many are choices and how many rests, and how many are given. Open rests count as one, and only where the workout has them. */
    tally() {
      const list = showing(rows(record));
      const toPick = choices();
      const open = rests();
      const toRest = open.some((p) => p.rest) ? 1 : 0;
      const rested = toRest && restFor(open, record.rests).every((r, i) => r || !open[i].rest) ? 1 : 0;
      return {
        all: list.length + toPick.length + toRest,
        picks: toPick.length,
        rests: toRest,
        set: list.filter((r) => recorded(record.loads, r, look)).length + toPick.filter((r) => r.list.some((i) => i >= 0)).length + rested,
      };
    },
    /** What the button that opens it is called before the start. */
    get name() { return titles()[1]; },
    clear() { empty(); api.close(); },
    /** The picks, the rests and the weights set before the start, each with what it was set for, to go along to a changed text. */
    set() {
      const weights = rows(record).flatMap((r) => {
        const load = recorded(record.loads, r, look);
        return load ? [{ key: r.key, asks: r.asks, value: load.value }] : [];
      });
      return { asked, weights, rests: record.rests, picks: choices().filter((r) => r.list.length) };
    },
    /**
     * Take them, for a movement that is still there and asks for the same: each time, where the
     * weights were given by the round. Whoever was asked already isn't asked again.
     */
    keepSet(was) {
      const like = (r) => JSON.stringify([r.labels, r.place?.nth]);
      for (const row of choices()) {
        const had = was.picks.find((r) => like(r) === like(row));
        if (had) choose(row.line, had.list, record);
      }
      const open = rests();
      const still = was.rests.filter((r) => open.length && (r.of === undefined || open.some((p) => p.of === r.of)));
      if (still.length) rest(still);
      refresh();
      const all = rows(record);
      for (const { key, asks, value } of was.weights) {
        const row = all.find((r) => r.key === key);
        const said = (list) => (loadsOf({ value }).length > 1 ? list : [...new Set(list)]).join('\n');
        if (!row || said(row.asks) !== said(asks)) continue;
        record = { ...record, loads: withLoad(record.loads, row, value, look) };
      }
      raw = undefined;
      if (was.asked) { asked = true; api.close(); } else if (!panel.hidden) { draw(); weights(); }
    },
    /** The record as text, for keeping. Broken text is not kept; the last that read is. */
    dump() { refresh(); return source(); },
    restore(kept) {
      const read = parseResult(kept);
      if (read.errors.length) return;
      record = read;
      typed(read);
      const now = measured();
      seen = stateOf(now);
      scored = now.fields.score;
      raw = formatResult(read) === kept ? undefined : kept;
    },
    /** What was typed into another copy of this record, where this one has gone on since. */
    take(kept) {
      const read = parseResult(kept);
      const { choices: picked, loads, notes, errors } = read;
      if (errors.length) return;
      record = { ...record, choices: picked, loads, notes };
      typed(read);
      refresh();
      record = { ...record, times: keepEstimates(read.times, record.times) };
      raw = undefined;
    },
  };
  /** On a phone the files wait behind one button, under the way that needs no file. */
  function ways(shown) {
    panel.classList.toggle('all-ways', shown);
    el('record-ways').setAttribute('aria-expanded', String(shown));
  }
  el('record-ways').onclick = () => ways(!panel.classList.contains('all-ways'));
  el('record-undo').onclick = () => { api.close(); undo()?.(); };
  el('record-close').onclick = el('record-done').onclick = () => { api.close(); closed(); };
  return api;
}
