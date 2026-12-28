/**
 * The result, as something to look at, correct and keep.
 *
 * There is one record and it is a `Result`. The measured half comes from the
 * board, the rest is typed here, and every view of it, the table of times, the
 * weights, the text and the file, is drawn from that one object. The text can be
 * edited too: it is read back into the record, so an edit there is an edit
 * everywhere.
 */

import {
  parseResult, formatResult, resultData, totalOf, roundsOf, clockText, loadsOf,
} from '../../build/web/core/result.js';
import {
  asWritten, compose, fields, join, recorded, withLoad,
} from '../../build/web/core/weights.js';
import { timesView } from '../shared/times-view.js';

const UNIT = 'wdl.unit';
const el = (id) => document.getElementById(id);
const node = (tag, props = {}, ...children) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
};

/**
 *   measured()  `{ fields, note, scored }`: what the board observed, as fields of a
 *               `Result`, what it could not tell, and what the workout is scored by
 *   rows()      the rows of `weightRows` for this session
 *   look        registry records for a name
 *   live()      whether the clock is running
 *   lists()     settles when the movement lists are in, or are not coming
 *   changed()   something here is worth keeping
 *   shown()     what the panel shows has moved on
 */
export function recordPanel({ measured, rows, look, live, lists, changed, shown = () => {} }) {
  const panel = el('record');
  const text = el('record-text');
  const said = (message) => { el('record-said').textContent = message; };

  let record = parseResult('result: x');
  let raw;            // the text as typed, while the record is exactly what it says
  let broken = '';    // why the text cannot be read, when it cannot
  let seen = '';      // the state of the session the measured half was taken from
  let scored;         // the score the board measured then, to know one that was typed
  let shape = '';     // which rows are drawn
  let drawn = '';     // the state of the session on the screen
  const byRound = new Set();
  const added = new Set();   // movements with nothing to choose, given a weight anyway

  const empty = () => {
    record = { ...parseResult('result: x'), workout: undefined };
    raw = undefined; broken = ''; seen = ''; scored = undefined; shape = '';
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
      box.append(parts.weight = type('weight', asked.weight, 'weight'), parts.unit);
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

  function weights() {
    const all = rows();
    const shown = all.filter((r) => r.sized || added.has(r.key) || recorded(record.loads, r, look))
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
          textContent: apart ? 'Same every time' : 'Changed between rounds',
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

  function draw() {
    const { note, scoredBy } = measured();
    const data = resultData(record);
    const begun = record.times.length > 0;
    panel.classList.toggle('before', !begun);
    el('record-title').textContent = begun ? 'Result' : 'Weights';
    const rounds = roundsOf(record).filter((r) => !r.within.length && !r.unfinished);
    el('record-when').textContent = begun ? [
      data.date ? new Date(data.date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '',
      clockText(totalOf(record)), rounds.length > 1 ? `${rounds.length} ${rounds[0].is.word}s` : '',
      record.paused ? `paused ${clockText(record.paused)}` : '',
    ].filter(Boolean).join(' · ') : 'Set what you will use, or do it afterwards.';
    if (document.activeElement !== el('record-score')) el('record-score').value = record.score ?? '';
    el('record-score').placeholder = scoredBy ?? '';
    el('record-score-note').textContent = note ?? '';
    if (document.activeElement !== el('record-notes')) el('record-notes').value = record.notes.join('\n');
    el('times').replaceChildren(timesView(data));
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
    open() {
      refresh();
      draw();
      weights();
      said('');
      panel.hidden = false;
      document.body.classList.add('recording');
    },
    close() {
      panel.hidden = true;
      document.body.classList.remove('recording');
    },
    /** The session moved on, or the registry arrived, while this may be open. */
    update() {
      if (panel.hidden) return;
      refresh();
      if (seen !== drawn) draw();
      if (shape !== shapeOf(rows()) && !el('weights').contains(document.activeElement)) weights();
    },
    clear() { empty(); api.close(); },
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
  };
  el('record-close').onclick = api.close;
  return api;
}
