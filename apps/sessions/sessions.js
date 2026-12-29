/**
 * The sessions page. What it knows is `session-model.js`; this puts it on the
 * page and keeps the address bar in step. Each session is a `.wdlr`, read by the
 * same code the board writes it with.
 */
import { provide } from '../../build/web/core/env.js';
import { parse } from '../../build/web/core/parse.js';
import { clockText, declaredScore, loadsOf, parseResult, resultData, roundsOf, totalOf } from '../../build/web/core/result.js';
import { run } from '../../build/web/core/run.js';
import { compile } from '../../build/web/core/timeline.js';
import { resolve } from '../../build/web/core/variants.js';
import { movementRecords, weightRows } from '../../build/web/core/weights.js';
import {
  beginGoogleSignIn, currentUser, getByAnyId, linkKey, listSessions, refreshAuth, removeSession, saveSession,
} from '../shared/pocketbase.js';
import { sessionStore } from '../shared/session-store.js';
import { cuesDone, merge, newestFirst, overTime, savedId, titleOf, workoutKey, workoutLink } from '../shared/session-model.js';
import { board } from '../shared/browse-model.js';
import { roundName, timesView } from '../shared/times-view.js';
import { keep } from '../display/keep.js';
import { recordPanel } from '../display/record-panel.js';
import { levels, onPass } from '../display/stats.js';

const GRAMMAR = '../../spec/grammar-0.1.ohm';
// Both lists, as on the board: a weight is kept under the name either one gives its
// movement, and with one list missing it is matched to nothing, with no word said.
const REGISTRY = '../../registry/movements.json';
const CANONICAL = '../../registry/movements.canonical.json';

const el = (id) => document.getElementById(id);
const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const HOME = document.title;
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

const store = sessionStore({ send: saveSession, user: () => currentUser()?.id, storage: () => localStorage });

/** `null` until they have loaded. */
let sessions = null;
let left = { key: '', y: 0 };
/** What to say when a session is next shown. */
let note = '';
history.scrollRestoration = 'manual';

const asked = () => new URLSearchParams(location.search).get('s') ?? '';
const keyOf = (s) => s.id || s.sessionId;
const href = (s) => `./?s=${encodeURIComponent(keyOf(s))}`;
const editHref = (s) => `${href(s)}&edit`;
const named = (s) => `${s.title}, ${when(s)}`;

function toSession(row) {
  const result = parseResult(row.source);
  return {
    ...row, result, title: titleOf(result), workout: workoutKey(result), total: totalOf(result),
    /** The whole record worked out, which only the sessions of the open workout need. */
    get data() { return (this.worked ??= resultData(result)); },
  };
}

/** The day and time as written on the record: where the person was, not where this page is. */
function when(s, style = { dateStyle: 'medium', timeStyle: 'short' }) {
  const { date } = s.result;
  if (!date) return new Date(String(s.at).replace(' ', 'T')).toLocaleString([], style);
  if (!/\d:\d/.test(date)) return new Date(`${date}T00:00`).toLocaleDateString([], { dateStyle: style.dateStyle });
  return new Date(date.replace(' ', 'T')).toLocaleString([], style);
}

const numbers = (s) => {
  const total = s.total === undefined ? '' : clockText(s.total);
  const rounds = roundsOf(s.result).filter((r) => !r.within.length && !r.unfinished);
  return [
    s.result.score && s.result.score !== total ? `Score ${s.result.score}` : '', total,
    rounds.length > 1 ? plural(rounds.length, rounds[0].is.word) : '',
  ].filter(Boolean).join(' · ');
};

const used = (load) => `${load.movement} ${loadsOf(load).join(', ')}`;

function card(s) {
  const item = make('li');
  const box = make('div', 'card');
  const heading = make('h2');
  const link = make('a', '', s.title);
  link.href = href(s);
  link.dataset.key = keyOf(s);
  heading.append(link);
  box.append(heading, make('p', 'from', when(s)), make('p', 'numbers', numbers(s)));
  if (s.result.loads.length) box.append(make('p', 'used', s.result.loads.map(used).join(' · ')));
  if (s.waiting) box.append(make('p', 'tag', 'Not in your account yet'));
  const edit = make('a', '', 'Edit');
  edit.href = editHref(s);
  edit.dataset.key = keyOf(s);
  edit.setAttribute('aria-label', `Edit ${named(s)}`);
  const del = make('button', '', 'Delete');
  del.type = 'button';
  del.setAttribute('aria-label', `Delete ${named(s)}`);
  del.onclick = () => discard(s);
  const acts = make('div', 'card-do');
  acts.append(edit, del);
  box.append(acts);
  item.append(box);
  return item;
}

function drawList() {
  const signedOut = !currentUser();
  el('signed-out').hidden = !signedOut;
  el('count').hidden = signedOut;
  if (signedOut) { el('cards').replaceChildren(); el('none').hidden = true; el('failed').hidden = true; return; }
  if (!sessions) return;
  el('cards').replaceChildren(...sessions.map(card));
  el('none').hidden = sessions.length > 0 || !el('failed').hidden;
  const count = sessions.length ? plural(sessions.length, 'session') : '';
  el('count').textContent = asked() ? `That session isn't in your account. ${count}` : count;
}

function table(head, rows) {
  // Two on one day are told apart by the hour.
  const days = rows.map(({ s }) => when(s, { dateStyle: 'medium' }));
  const twice = (day) => days.indexOf(day) !== days.lastIndexOf(day);
  const wrap = make('div', 'times-scroll');
  const t = make('table', 'times-table compare');
  const top = t.createTHead().insertRow();
  for (const text of head) { const th = make('th', '', text); th.scope = 'col'; top.append(th); }
  const body = t.createTBody();
  for (const [i, { s, here, cells }] of rows.entries()) {
    const row = body.insertRow();
    if (here) { row.className = 'here'; row.setAttribute('aria-current', 'true'); }
    const th = make('th');
    th.scope = 'row';
    const day = twice(days[i]) ? when(s) : days[i];
    if (here) th.append(day);
    else { const a = make('a', '', day); a.href = href(s); a.dataset.key = keyOf(s); th.append(a); }
    row.append(th);
    for (const c of cells) row.insertCell().append(...[c].flat());
  }
  wrap.append(t);
  return wrap;
}

/** This workout, each time it was done, the newest first. */
function drawOverTime(open) {
  const same = sessions.filter((s) => s.workout === open.workout);
  el('over-time').hidden = same.length < 2;
  if (same.length < 2) return;
  const all = overTime(same.map((s) => ({ s, score: s.result.score, data: s.data })));
  // Where the score is the time, once is enough.
  const scored = all.rows.some((r) => r.score && r.score !== clockText(r.total ?? 0));
  const row = (r, cells) => ({ s: r.s, here: r.s === open, cells });
  el('compare').replaceChildren(table(
    ['', ...(scored ? ['Score'] : []), 'Time', ...all.movements],
    all.rows.map((r) => row(r, [
      ...(scored ? [r.score ?? ''] : []),
      r.total === null ? '' : clockText(r.total),
      ...r.movements.map((m) => [
        ...(m.used ? [make('span', 'load', m.used)] : []),
        ...(m.skipped ? [make('span', 'took', 'skipped')]
          : m.seconds || m.shared ? [make('span', 'took', m.seconds ? clockText(m.seconds) + (m.shared ? ' +' : '') : 'timed together')] : []),
      ]),
    ])),
  ));
  el('compare-note').hidden = !all.rows.some((r) => r.movements.some((m) => m.seconds && m.shared));
  el('compare-rounds').replaceChildren(...(all.rounds.length ? [table(
    ['', ...all.rounds.map((n) => roundName({ name: all.word, round: n }))],
    all.rows.map((r) => row(r, all.rounds.map((_, i) => {
      const x = r.rounds[i];
      if (!x) return '';
      return x.seconds === null ? make('span', 'took', x.skipped ? 'skipped' : 'timed together') : clockText(x.seconds) + (x.finished ? '' : '…');
    }))),
  )] : []));
}

/** The rows looked up so far, by id. The page is short-lived, and a workout is looked up when it is asked for. */
const found = new Map();

/**
 * The workout this session was of, as it is now. What was done is the session's
 * own copy, further down; this is the way to the one that may have changed since.
 */
async function drawSource(s) {
  const box = el('source');
  const id = savedId(s.result);
  box.hidden = true;
  if (!id) return;
  if (!found.has(id)) found.set(id, getByAnyId(id));
  let said;
  try {
    const row = await found.get(id);
    const { href, title, from } = workoutLink(row, linkKey(row));
    const link = make('a', '', title);
    link.href = href;
    said = ['Workout: ', link, from && ` in ${from}`];
  } catch (e) {
    if (e.status !== 404) found.delete(id);
    said = [e.status === 404
      ? `The workout ${id} can't be opened: it isn't saved here, or it was renamed, deleted or made private.`
      : `The workout ${id} could not be looked up just now.`];
  }
  if (opened() !== s) return;   // another session was opened meanwhile
  box.replaceChildren(...said.filter(Boolean));
  box.hidden = false;
}

function drawSession(s) {
  const { result, data } = s;
  el('title').textContent = s.title;
  el('when').textContent = [when(s), numbers(s), result.division, result.paused ? `paused ${clockText(result.paused)}` : '']
    .filter(Boolean).join(' · ');
  el('unsaved').hidden = !s.waiting;
  drawSource(s);
  drawOverTime(s);
  el('used').hidden = !result.loads.length;
  el('used-list').replaceChildren(...result.loads.map((l) => make('li', '', used(l))));
  el('took').hidden = !data.movements.length;
  el('took-each').replaceChildren(timesView(data));
  el('notes').hidden = !result.notes.length;
  el('notes-text').textContent = result.notes.join('\n');
  el('workout').hidden = !result.snapshot;
  el('text').textContent = board(result.snapshot);
  el('again').hidden = !result.snapshot;
  el('again').href = `../display/#${encodeURIComponent(`${result.snapshot ?? ''}\n`)}`
    + (result.division ? `&division=${encodeURIComponent(result.division)}` : '');
  el('edit').href = editHref(s);
  el('edit').dataset.key = keyOf(s);
  el('said').textContent = note;
  note = '';
}

const editing = () => new URLSearchParams(location.search).has('edit');
const opened = () => sessions?.find((s) => asked() && (s.id === asked() || s.sessionId === asked()));

/** `moved` is a change of view someone made, so focus and scroll follow it. */
function draw({ moved = false } = {}) {
  const s = currentUser() ? opened() : undefined;
  const wasList = !el('list').hidden;
  if (s && wasList && moved) left.y = scrollY;
  if (s) { drawSession(s); if (wasList) left.key = keyOf(s); } else drawList();
  const edit = !!s && editing();
  if (edit) openEditor(s); else closeEditor();
  el('list').hidden = !!s;
  el('session').hidden = !s || edit;
  document.title = s ? `${edit ? 'Edit ' : ''}${s.title} — WEX` : HOME;
  if (!moved) return;
  if (s) { scrollTo(0, 0); el(edit ? 'record-title' : 'title').focus({ preventScroll: true }); return; }
  const link = [...el('cards').querySelectorAll('a')].find((a) => a.dataset.key === left.key);
  (link ?? el('list-title')).focus({ preventScroll: true });
  scrollTo(0, left.y);
}

const plain = (e) => e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);
document.querySelector('main').addEventListener('click', (e) => {
  const link = e.target.closest('a[data-key]');
  if (!link || !plain(e)) return;
  e.preventDefault();
  history.pushState({ from: location.search }, '', link.href);
  draw({ moved: true });
});
el('back').addEventListener('click', (e) => {
  if (!plain(e)) return;
  e.preventDefault();
  toList();
});
function toList() {
  history.pushState({}, '', './');
  draw({ moved: true });
}
addEventListener('popstate', () => {
  // Back out of the editor has left it already, so staying is going forward again.
  if (editor.open && !editing() && !mayLeave()) { history.forward(); return; }
  draw({ moved: true });
});

// --- what can be done with one --------------------------------------------------

function download(body, type, ext) {
  const s = opened();
  const slug = s.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'result';
  const a = make('a');
  a.href = URL.createObjectURL(new Blob([body], { type }));
  a.download = `${[(s.result.date ?? '').slice(0, 10), slug].filter(Boolean).join('-')}.${ext}`;
  a.click();
  URL.revokeObjectURL(a.href);
  el('said').textContent = `Saved ${a.download}`;
}
el('json').addEventListener('click', () => download(`${JSON.stringify(opened().data, null, 2)}\n`, 'application/json', 'json'));
el('wdlr').addEventListener('click', () => download(opened().source, 'text/plain', 'wdlr'));
el('delete').addEventListener('click', () => discard(opened()));

async function discard(s) {
  if (!confirm(`Delete ${named(s)}? Its times and weights go with it.`)) return;
  const say = (text) => { el(el('list').hidden ? 'said' : 'count').textContent = text; };
  try {
    if (s.id) await removeSession(s.id);
    store.drop(s.sessionId);
    sessions = sessions.filter((x) => x !== s);
    if (opened() || asked()) toList();
    else { draw(); el('list-title').focus({ preventScroll: true }); }
    say(`Deleted ${named(s)}. ${el('count').textContent}`);
  } catch (e) {
    say(`It could not be deleted: ${e.message}`);
  }
}

// --- correcting one -------------------------------------------------------------

/** The session in the editor, and its form, which is the board's and made when it is first wanted. */
const editor = { open: undefined, panel: undefined, busy: false };
const changed = () => editor.open && editor.panel.now.source !== editor.open.source;
const mayLeave = () => !changed() || confirm('Leave without saving your changes?');

/** The movements of a session with a weight or a size to put down, as the board had them. */
function rowsOf(record) {
  const { workout } = parse(record.snapshot ?? '');
  const read = record.division ? resolve(workout, record.division) : undefined;
  const { cues, cycles } = run(compile(read && !read.diagnostics.some((d) => d.severity === 'error') ? read.workout : workout));
  const rounds = levels(cues, cycles);
  const done = cycles.length ? cuesDone(cues, rounds, record.times) : cues.map((_, i) => ({ cue: i, lap: 0 }));
  return weightRows(done.map(({ cue, lap }) => ({
    cue: cues[cue], where: onPass(rounds[cue], lap).map((l) => `${l.word} ${l.round}`).join(', '),
  })), look);
}
let look;

function form() {
  look = movementRecords();
  const panel = recordPanel({
    saved: true,
    title: () => `Edit ${editor.open.title}`,
    measured: () => {
      const { times, paused, division, score, snapshot } = editor.open.result;
      return { fields: { times, paused, division, score }, scoredBy: declaredScore(parse(snapshot ?? '').workout) };
    },
    rows: rowsOf,
    look,
    live: () => false,
    small: () => false,
    undo: () => undefined,
    lists: () => reading,
    changed() {},
    shown: drawSave,
  });
  // The session's own page has these.
  for (const id of ['record-json', 'record-save', 'record-copy']) el(id).hidden = true;
  el('record-title').tabIndex = -1;
  el('record-close').textContent = 'Cancel';
  el('record-close').onclick = () => { if (mayLeave()) leaveEditor(); };
  el('record-account').onclick = saveEdit;
  return panel;
}

function openEditor(s) {
  if (editor.open === s) return;
  editor.panel ??= form();
  editor.open = s;
  editor.panel.clear();
  editor.panel.restore(s.source);
  editor.panel.open();
}
function closeEditor() {
  if (!editor.open) return;
  editor.open = undefined;
  editor.panel.close();
}

function drawSave() {
  const b = el('record-account');
  b.hidden = false;
  b.textContent = editor.busy ? 'Saving…' : 'Save the changes';
  b.disabled = editor.busy || !editor.panel || editor.panel.now.broken || !changed();
}

/** Back to where Edit was pressed. A saved session is shown, whichever that was. */
function leaveEditor(saved = false) {
  const from = history.state?.from;
  closeEditor();
  if (from !== undefined && (!saved || new URLSearchParams(from).has('s'))) { history.back(); return; }
  history.replaceState({}, '', href(opened()));
  draw({ moved: true });
}

/** The time it began orders the list. It is kept to the second unless the date was corrected. */
function beganAt(s, date) {
  if (date === s.result.date) return s.at;
  const d = new Date((date ?? '').replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? s.at : d.toISOString();
}

async function saveEdit() {
  const s = editor.open;
  const { source, date } = editor.panel.now;
  const entry = { sessionId: s.sessionId, at: beganAt(s, date), source };
  const owner = currentUser()?.id;
  editor.busy = true;
  editor.panel.said('');
  drawSave();
  let row;
  let why = '';
  try { row = await store.save(entry); }
  catch (e) {
    why = !e.kept ? `It could not be saved: ${e.message}`
      : e.auth === 'expired' || e.auth === 'signed-out' ? 'Your sign-in has run out. The change is kept on this device: sign in to save it.'
      : `It could not be saved just now. The change is kept on this device and will be sent when you open this page again. (${e.message})`;
    if (!e.kept) { editor.busy = false; drawSave(); editor.panel.said(why); return; }
  }
  editor.busy = false;
  keep.correct(s.sessionId, source, row && { owner, source });
  // Signed out meanwhile: the list went with the account.
  if (!sessions) { el('signed-out-why').textContent = why; closeEditor(); return; }
  const now = toSession({ ...s, ...entry, id: row?.id ?? s.id, waiting: !row });
  sessions = sessions.map((x) => (x === s ? now : x)).sort(newestFirst);
  note = why || 'Saved.';
  leaveEditor(true);
}
addEventListener('beforeunload', (e) => { if (changed()) e.preventDefault(); });

// --- loading ------------------------------------------------------------------

const reading = Promise.all([
  fetch(new URL(GRAMMAR, location.href)).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${r.status}`))))
    .then((text) => provide({ grammar: () => text })),
  fetch(new URL(REGISTRY, location.href)).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status}`))))
    .then((data) => provide({ movements: () => data.movements })),
  fetch(new URL(CANONICAL, location.href)).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status}`))))
    .then((data) => provide({ canonicalMovements: () => data.movements })),
]);
reading.catch(() => {});   // `load` says so

async function load() {
  el('failed').hidden = true;
  if (!currentUser()) { drawList(); return; }
  el('count').textContent = 'Loading your sessions…';
  let rows = [];
  let why = '';
  try { await reading; } catch { why = 'This page could not be loaded in full. Reload it to try again.'; }
  if (!why) {
    try {
      // A sign-in that ran out reads as an account with nothing in it, so ask first.
      await refreshAuth();
      if (!currentUser()) { drawList(); return; }
      await store.flush();
      rows = await listSessions();
    } catch (e) {
      console.warn('could not load the sessions —', e.message);
      why = 'Your saved sessions could not be loaded. Check your connection, then try again.';
    }
    sessions = merge(rows, store.waiting()).map(toSession);
  }
  el('failed-why').textContent = why;
  el('failed').hidden = !why;
  draw();
  if (why) el('count').textContent = sessions?.length ? `${plural(sessions.length, 'session')} on this device` : '';
}
el('retry').addEventListener('click', load);

const signIn = async () => {
  try { await beginGoogleSignIn(location.href); }
  catch (e) { el('count').hidden = false; el('count').textContent = `Sign-in could not start: ${e.message}`; }
};
el('sign-in').addEventListener('click', signIn);

function drawIdentity() {
  const user = currentUser();
  if (!user) { el('identity').replaceChildren(); return; }
  // Signing out is the builder's.
  const link = make('a', '', user.name || user.handle || 'Your account');
  link.href = '../builder/';
  el('identity').replaceChildren(link);
}
addEventListener('wdl-auth-change', () => { drawIdentity(); if (!currentUser()) { sessions = null; draw(); } });

drawIdentity();
load();
