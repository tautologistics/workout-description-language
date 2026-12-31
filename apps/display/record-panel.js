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
import {
  asWritten, compose, fields, join, recorded, withLoad,
} from '../../build/web/core/weights.js';
import { timesView } from '../shared/times-view.js';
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

  <div class="record-part" id="weights-part">
    <!-- On a phone the division is chosen on the screen this one covers. -->
    <div id="weights-division" class="choice phone" role="group" aria-label="Division"></div>
    <div class="part-head">
      <h3 class="after">Weights used</h3>
      <button id="weights-as-written" type="button" hidden>Used the weights as written</button>
    </div>
    <div id="weights"></div>
    <select id="weight-add" aria-label="Add a weight to another movement"></select>
  </div>

  <div class="record-part after">
    <h3>Times</h3>
    <div id="times"></div>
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
  measured, rows, look, live, small, undo, lists, changed, shown = () => {}, closed = () => {}, title = () => 'Result', saved = false,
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
  const byRound = new Set();
  const added = new Set();   // movements with nothing to choose, given a weight anyway

  const empty = () => {
    record = { ...parseResult('result: x'), workout: undefined };
    raw = undefined; broken = ''; seen = ''; scored = undefined; shape = '';
    asked = false;
    byRound.clear();
    added.clear();
  };
  empty();

  /**
   * Take what the board has measured since the last time. Anything typed stays:
   * weights, notes, and a score that is no longer the one the board put there.
   */
  function refresh() {
    const now = measured();
    const state = JSON.stringify([now.fields.times, now.fields.paused, now.fields.division]);
    if (state === seen) return false;
    const typed = record.score !== undefined && record.score !== scored;
    record = { ...record, ...now.fields, score: typed ? record.score : now.fields.score };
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
    const skip = asking && !record.loads.length;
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
    const button = (sign, text, label) => {
      const b = node('button', { type: 'button', className: 'phone nudge', textContent: text });
      b.setAttribute('aria-label', `${name}, ${label}`);
      let held;
      let ran = false;   // letting go of a held button clicks it too
      const stop = () => { clearTimeout(held); clearInterval(held); };
      b.onpointerdown = () => {
        stop();
        ran = false;
        held = setTimeout(() => { ran = true; held = setInterval(() => nudge(sign), 120); }, 450);
      };
      b.onpointerup = b.onpointerleave = b.onpointercancel = stop;
      b.oncontextmenu = (e) => e.preventDefault();
      b.onclick = () => { if (!ran) nudge(sign); ran = false; };
      return b;
    };
    return node('span', { className: 'stepper' }, button(-1, '−', 'less'), input, button(1, '+', 'more'));
  }

  /** The rows with something to choose, and those with a weight given anyway. */
  const showing = (all) => all.filter((r) => r.sized || added.has(r.key) || recorded(record.loads, r, look));

  function weights() {
    const all = rows(record);
    const shown = showing(all)
      .map((r) => (r.sized ? r : { ...r, sizes: { ...r.sizes, weight: true } }));
    const usual = usualUnit(all);
    const box = el('weights');
    box.replaceChildren();
    for (const row of shown) {
      const now = recorded(record.loads, row, look)?.value ?? '';
      const [values, asked] = [loadsOf({ value: now }), row.times.map((t) => t.written)];
      const changes = new Set(asked).size > 1;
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
        const v = value(row, values[Math.min(i, values.length - 1)] ?? '', asked[i] ?? '', usual, where ? `${row.movement}, ${where}` : row.movement, save);
        read.push(v);
        list.append(node('div', { className: 'weight-value' }, ...(where ? [node('span', { className: 'where', textContent: where })] : []), v.box));
      }
      const state = node('span', { className: 'weight-state' });
      const mark = () => {
        const has = !!recorded(record.loads, row, look);
        state.textContent = has ? 'recorded' : asked.some(Boolean) ? 'not recorded yet' : row.hint ? `written as ${row.hint}` : '';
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
    const rest = all.filter((r) => !shown.some((x) => x.key === r.key));
    const add = el('weight-add');
    add.hidden = !rest.length;
    add.replaceChildren(node('option', { value: '', textContent: 'Add a weight to…' }),
      ...rest.map((r) => node('option', { value: r.key, textContent: r.movement })));
    add.onchange = () => {
      const row = rest.find((r) => r.key === add.value);
      if (row) added.add(row.key);
      weights();
    };
    el('weights-part').hidden = !all.length;
    offer(all);
    shape = shapeOf(all);
  }
  const shapeOf = (all) => JSON.stringify(all.map((r) => [r.key, r.sized, r.times]));

  /** One press for a workout done as written, there while any of it is unrecorded. */
  function offer(all) {
    const open = all.filter((r) => asWritten(r) && !recorded(record.loads, r, look));
    const b = el('weights-as-written');
    b.hidden = !open.length;
    b.onclick = () => {
      record = { ...record, loads: open.reduce((loads, r) => withLoad(loads, r, asWritten(r), look), record.loads) };
      edited();
      weights();
    };
  }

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

  function draw() {
    const { note, scoredBy, partway } = measured();
    const data = resultData(record);
    const begun = saved || record.times.length > 0;
    panel.classList.toggle('before', !begun);
    panel.classList.toggle('asking', asking);
    el('record-title').textContent = begun ? title() : asking ? 'What weights will you use?' : 'Weights';
    const rounds = roundsOf(record).filter((r) => !r.within.length && !r.unfinished);
    el('record-when').textContent = begun ? [
      dayAndTime(data.date), record.times.length ? clockText(totalOf(record)) : '', rounds.length > 1 ? `${rounds.length} ${rounds[0].is.word}s` : '',
      record.paused ? `paused ${clockText(record.paused)}` : '',
    ].filter(Boolean).join(' · ')
      : asking ? `For your own record${data.title ? ` of ${data.title}` : ''}, so you can compare next time. You can also do it afterwards.`
      : 'Set what you will use, or do it afterwards.';
    el('weights-as-written').textContent = begun ? 'Used the weights as written' : 'Use the weights as written';
    if (document.activeElement !== el('record-score')) el('record-score').value = record.score ?? '';
    el('record-score').placeholder = scoredBy ?? '';
    el('record-score-note').textContent = note ?? '';
    drawReps(partway);
    el('record-undo').hidden = !undo();
    if (document.activeElement !== el('record-notes')) el('record-notes').value = record.notes.join('\n');
    el('times').replaceChildren(small() ? roundsView(data, el('times')) : timesView(data));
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
      if (shape !== shapeOf(rows(record)) && !el('weights').contains(document.activeElement)) weights();
    },
    /** The screen turned into a phone's, or out of one. */
    redraw() { if (!panel.hidden) draw(); },
    /** How many movements take a weight, and how many have one. */
    tally() {
      const list = showing(rows(record));
      return { all: list.length, set: list.filter((r) => recorded(record.loads, r, look)).length };
    },
    clear() { empty(); api.close(); },
    /** The weights set before the start, each with what it was set for, to go along to a changed text. */
    set() {
      const weights = rows(record).flatMap((r) => {
        const load = recorded(record.loads, r, look);
        return load ? [{ key: r.key, written: asWritten(r), times: r.times.length, value: load.value }] : [];
      });
      return { asked, weights };
    },
    /**
     * Take them, for a movement that is still there and asks for the same weight. One given by
     * the round needs as many rounds. Whoever was asked already isn't asked again.
     */
    keepSet(was) {
      const all = rows(record);
      for (const { key, written, times, value } of was.weights) {
        const row = all.find((r) => r.key === key);
        if (!row || asWritten(row) !== written || (row.times.length !== times && loadsOf({ value }).length > 1)) continue;
        record = { ...record, loads: withLoad(record.loads, row, value, look) };
      }
      raw = undefined;
      asked = was.asked;
      if (asked) api.close(); else if (!panel.hidden) { draw(); weights(); }
    },
    /** The record as text, for keeping. Broken text is not kept; the last that read is. */
    dump() { refresh(); return source(); },
    restore(kept) {
      const read = parseResult(kept);
      if (read.errors.length) return;
      record = read;
      const now = measured();
      seen = JSON.stringify([now.fields.times, now.fields.paused, now.fields.division]);
      scored = now.fields.score;
      raw = formatResult(read) === kept ? undefined : kept;
    },
    /** What was typed into another copy of this record, where this one has gone on since. */
    take(kept) {
      const { loads, notes, errors } = parseResult(kept);
      if (errors.length) return;
      record = { ...record, loads, notes };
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
