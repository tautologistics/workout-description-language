/**
 * The sessions page. What it knows is `session-model.js`; this puts it on the
 * page and keeps the address bar in step. Each session is a `.wdlr`, read by the
 * same code the board writes it with.
 */
import { parse } from '../../build/web/core/parse.js';
import { clockText, declaredScore } from '../../build/web/core/result.js';
import { choicesOf, picksOf } from '../../build/web/core/choices.js';
import { resolve } from '../../build/web/core/variants.js';
import { movementRecords, weightRows } from '../../build/web/core/weights.js';
import {
  beginGoogleSignIn, canShare, currentHandle, currentUser, findSession, listRuns, listSessions, refreshAuth, removeRun, removeSession,
  sharesByDefaultNow, shareSession,
} from '../shared/pocketbase.js';
import { copyLink } from '../shared/copy-link.js';
import { CONTACT } from '../shared/report.js';
import { sessionStore } from '../shared/session-store.js';
import { collectRuns } from '../shared/watch-runs.js';
import { begunWith, cuesDone, marked, merge, newestFirst, orderRows, overTime, renamed } from '../shared/session-model.js';
import {
  boardLink, make, plural, reading, sessionCard, sessionParts, sourceLine, summary, toSession, when,
} from '../shared/session-view.js';
import { OTHERS_SEE, publicPage, sendSession, textForOthers } from '../shared/share.js';
import { roundName } from '../shared/times-view.js';
import { keep } from '../display/keep.js';
import { recordPanel } from '../display/record-panel.js';
import { choiceRows, layOut, stepsOf } from '../display/choices.js';
import { within } from '../display/order.js';
import { fromWatch, sessionFrom } from '../display/watch.js';
import * as core from '../display/core.js';

const el = (id) => document.getElementById(id);
const HOME = document.title;
const publicLink = copyLink(el('title'));

/** Making a session public or private that is under way. A save goes after it, so what the answers say of one is in order. */
let sharing = Promise.resolve();
async function send(session, how) {
  const owner = currentUser()?.id;
  await sharing;
  if (currentUser()?.id !== owner) throw Object.assign(new Error('You are not signed in any more.'), { auth: 'signed-out' });
  return sendSession(session, how);
}
const store = sessionStore({ send, user: () => currentUser()?.id, storage: () => localStorage });

/** `null` until they have loaded. The newest first, whichever way round the list shows them. */
let sessions = null;
let left = { key: '', y: 0 };
/** What to say when a session is next shown. */
let note = '';
history.scrollRestoration = 'manual';

const asked = () => new URLSearchParams(location.search).get('s') ?? '';
/** Which way round the list is. The address says so, an open session's too, for the way back. */
const oldest = () => new URLSearchParams(location.search).get('sort') === 'oldest';
const listHref = (turned = oldest()) => (turned ? './?sort=oldest' : './');
const keyOf = (s) => s.id || s.sessionId;
const href = (s) => `./?s=${encodeURIComponent(keyOf(s))}${oldest() ? '&sort=oldest' : ''}`;
const editHref = (s) => `${href(s)}&edit`;
const named = (s) => `${s.title}, ${when(s)}`;

function card(s) {
  const { item, box, link } = sessionCard(s, href(s));
  link.dataset.key = keyOf(s);
  if (s.open !== false) box.append(make('p', 'tag', s.open ? 'Public' : 'May be public'));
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
  return item;
}

function drawList() {
  const signedOut = !currentUser();
  el('signed-out').hidden = !signedOut;
  el('count').hidden = signedOut;
  el('sort-by').hidden = signedOut || !(sessions?.length > 1);
  if (signedOut) { el('yours').hidden = true; el('cards').replaceChildren(); el('none').hidden = true; el('failed').hidden = true; return; }
  if (!sessions) return;
  el('sort').value = oldest() ? 'oldest' : 'newest';
  const cards = sessions.map(card);
  el('cards').replaceChildren(...(oldest() ? cards.reverse() : cards));
  el('none').hidden = sessions.length > 0 || !el('failed').hidden;
  const count = sessions.length ? plural(sessions.length, 'session') : '';
  el('count').textContent = asked() ? `That session isn't in your account. ${count}` : count;
  el('yours').hidden = !canShare() || !sessions.some((s) => s.open);
  el('yours-link').href = publicPage(currentHandle() ?? '');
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
          : m.seconds || m.about ? [make('span', 'took', `${m.about ? 'about ' : ''}${clockText(m.seconds + m.about)}${m.shared ? ' +' : ''}`)]
          : m.shared ? [make('span', 'took', 'timed together')] : []),
      ]),
    ])),
  ));
  const some = (is) => all.rows.some((r) => r.movements.some(is));
  el('compare-note').hidden = !some((m) => (m.seconds || m.about) && m.shared);
  el('compare-about').hidden = !some((m) => m.about);
  el('compare-rounds').replaceChildren(...(all.rounds.length ? [table(
    ['', ...all.rounds.map((n) => roundName({ name: all.word, round: n }))],
    all.rows.map((r) => row(r, all.rounds.map((_, i) => {
      const x = r.rounds[i];
      if (!x) return '';
      return x.seconds === null ? make('span', 'took', x.skipped ? 'skipped' : 'timed together') : clockText(x.seconds) + (x.finished ? '' : '…');
    }))),
  )] : []));
}

/** The way to the workout this session was of, as it is now. The copy that was done is further down. */
async function drawSource(s) {
  const box = el('source');
  box.hidden = true;
  const said = await sourceLine(s.result, (id, gone) => [gone
    ? `The workout ${id} can't be opened: it isn't saved here, or it was renamed, deleted or made private.`
    : `The workout ${id} could not be looked up just now.`]);
  if (!said || opened() !== s) return;   // another session was opened meanwhile
  box.replaceChildren(...said);
  box.hidden = false;
}

/** Who sees it, and the way to change that. One not in the account yet has nobody to show it to. `open` is null
 * where a change may or may not have arrived, and then the way offered is the one that can't do harm. */
function drawShare(s) {
  el('share').hidden = !s.id || !canShare();
  el('share-is').textContent = s.open && (s.hidden || currentUser()?.blocked) ? `WEX keeps this session from everyone but you. To ask why, write to ${CONTACT}.`
    : s.open ? 'Everyone can see this session.'
    : s.open === false ? 'Only you can see this session.' : 'Everyone may be able to see this session.';
  el('share-see').hidden = !s.open;
  el('share-see').href = publicPage(currentHandle() ?? '', s.id);
  // This page is its owner's alone, so the link is to the public one, and only while there is one.
  publicLink.to(s.id && canShare() && s.open ? publicPage(currentHandle() ?? '', s.id) : '');
  el('share-set').textContent = s.open === false ? 'Make it public' : 'Make it private';
}

function drawSession(s) {
  el('back').href = listHref();
  el('title').textContent = s.title;
  el('when').textContent = summary(s);
  el('unsaved').hidden = !s.waiting;
  drawSource(s);
  drawShare(s);
  drawOverTime(s);
  el('parts').replaceChildren(...sessionParts(s));
  el('again').hidden = !s.result.snapshot;
  el('again').href = boardLink(s.result);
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
el('sort').addEventListener('change', () => {
  history.replaceState(history.state, '', listHref(el('sort').value === 'oldest'));
  draw();
});
function toList() {
  history.pushState({}, '', listHref());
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

el('share-set').addEventListener('click', () => { sharing = share(opened()); });
async function share(s) {
  const open = s.open === false;
  if (open && !confirm(`Make ${named(s)} public? ${OTHERS_SEE}`)) return;
  el('share-set').disabled = true;
  let row;
  let why = '';
  try { row = await shareSession(s.id, open ? textForOthers : undefined); }
  catch (e) {
    // It may have arrived with the answer lost, so ask what is so. `null` is that nobody could say.
    const ask = e.sent || e.status === 404;
    row = ask ? await findSession(s.sessionId).catch(() => null) : undefined;
    if (ask && row === undefined) why = 'This session is not in your account any more.';
    else if (!row || !!row.shared !== open) why = `It ${row === null ? 'may not have been' : 'could not be'} changed: ${e.message}`;
  }
  el('share-set').disabled = false;
  if (row) keep.saved(s.sessionId, { owner: row.owner, source: row.source });
  if (row !== undefined) s.open = row && !!row.shared;
  // Gone on to something else meanwhile, or signed out.
  if (opened() !== s || editing()) return;
  // Corrected elsewhere since this page read it: what others see is the newer one, so show that.
  if (row && !s.waiting && row.source !== s.source) {
    const now = toSession({ ...s, at: row.at, source: row.source });
    sessions = sessions.map((x) => (x === s ? now : x)).sort(newestFirst);
  }
  draw();
  el('said').textContent = why || (row.shared ? 'Anyone can see it now, by its link or on your public page.' : 'It is off the public pages.');
}

async function discard(s) {
  if (!confirm(`Delete ${named(s)}? Its times, weights and notes are erased, and can't be brought back.`)) return;
  const say = (text) => { el(el('list').hidden ? 'said' : 'count').textContent = text; };
  try {
    // Its first save may have arrived with the answer lost, so one without an id is looked for.
    // A sign-in that ran out would find nothing.
    if (!s.id) { await refreshAuth(); if (!currentUser()) throw new Error('your sign-in has run out. Sign in and try again.'); }
    const id = s.id || (await findSession(s.sessionId))?.id;
    if (id) await removeSession(id);
    store.drop(s.sessionId);
    keep.drop(s.sessionId);
    if (!sessions) return;   // signed out meanwhile
    sessions = sessions.filter((x) => x !== s);
    if (opened() || asked()) toList();
    else { draw(); el('list-title').focus({ preventScroll: true }); }
    say(`Deleted ${named(s)}. ${el('count').textContent}`);
  } catch (e) {
    say(`It could not be deleted: ${e.message}`);
  }
}

// --- correcting one -------------------------------------------------------------

/**
 * The session in the editor, and its form, which is the board's and made when it is first
 * wanted. `over` is every text of it that a save may replace: the one shown, and one the
 * person was told of. `workout` is the one that was done, its choices open, with `picks`
 * what was picked there now, `begun` the ones its steps were laid out with, and `said` what
 * the record says of it. The `times` name the movements, so another pick is another name in them.
 * `blocks` is what was marked here as done out of order, and `times` are without that, so that it
 * can be taken back. What the record had marked already is in them.
 */
const editor = { open: undefined, panel: undefined, busy: false, over: [], workout: undefined, picks: new Map(), said: [], begun: new Map(), times: [], blocks: [] };
const changed = () => editor.open && editor.panel.now.source !== editor.open.source;
const mayLeave = () => !changed() || confirm('Leave without saving your changes?');

/** The workout a record is of, as its division does it. */
function workoutOf(record) {
  const { workout } = parse(record.snapshot ?? '');
  const read = record.division ? resolve(workout, record.division) : undefined;
  return read && !read.diagnostics.some((d) => d.severity === 'error') ? read.workout : workout;
}
const laidOut = (picks) => layOut(editor.workout, picks, editor.begun, core);

/** The movements of a session with a weight or a size to put down, as the board had them. */
function rowsOf(record) {
  const laid = laidOut(editor.picks);
  return weightRows(stepsOf(laid, laid.cycles.length ? cuesDone(laid.cues, laid.levels, record.times) : [], editor.picks), look);
}

/** And what there was to pick in it. */
function choicesIn() {
  const laid = laidOut(editor.picks);
  const laps = laid.cycles.length ? Math.max(0, ...cuesDone(laid.cues, laid.levels, editor.times).map((d) => d.lap)) + 1 : 1;
  return choiceRows(editor.workout, editor.picks, { begun: editor.begun, laps }, core);
}

function choose(line, list) {
  const was = laidOut(editor.picks);
  editor.picks = new Map([...editor.picks, [line, list]]);
  editor.times = renamed(editor.times, was, laidOut(editor.picks));
}
/** What a record says by itself: one that was opened, or that was changed as text. */
function typed(record) {
  // With the times as they are, what was marked here can still be taken back.
  const bare = (times) => JSON.stringify(times.map((t) => ({ ...t, work: t.work.map(({ about, ...w }) => w) })));
  const same = () => bare(timesNow()) === bare(record.times);
  const before = editor.blocks.length > 0 && same();
  editor.workout = workoutOf(record);
  editor.said = record.choices;
  editor.picks = picksOf(editor.workout, record.choices, byName);
  if (before && same()) return;
  editor.times = record.times;
  editor.blocks = [];
}
const timesNow = () => marked(laidOut(editor.picks), editor.times, editor.blocks);
/** Marked as done out of order, or not after all. */
function order(block, on) {
  editor.blocks = editor.blocks.filter((b) => !within(b, block) && !within(block, b));
  if (on) editor.blocks.push(block);
  else editor.times = marked(laidOut(editor.picks), editor.times, [], block);
}
let look;
/** A name as the record reads it, so `Rower` is the `Row` that was offered. */
const byName = (name) => core.movementKey(name, look);

function form() {
  look = movementRecords();
  const panel = recordPanel({
    saved: true,
    title: () => `Edit ${editor.open.title}`,
    measured: () => {
      const { paused, division, score, snapshot } = editor.open.result;
      return { fields: { times: timesNow(), paused, division, score, choices: choicesOf(editor.workout, editor.picks, editor.said, byName) }, scoredBy: declaredScore(parse(snapshot ?? '').workout) };
    },
    rows: rowsOf,
    choices: choicesIn,
    choose,
    orders: (record) => orderRows(laidOut(editor.picks), record.times),
    order,
    typed,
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
  editor.over = [s.source];
  editor.blocks = [];
  typed(s.result);
  editor.begun = begunWith(editor.workout, editor.picks, editor.times, core);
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
  const entry = { sessionId: s.sessionId, at: beganAt(s, date), source, ...(fromWatch(s.sessionId) && { over: editor.over }) };
  const owner = currentUser()?.id;
  editor.busy = true;
  editor.panel.said('');
  drawSave();
  let row;
  let why = '';
  try { row = await store.save(entry); }
  catch (e) {
    if (e.there) {
      editor.over = [...editor.over, e.there.source];
      editor.panel.said('There is another version of this session, saved before. Saving the changes replaces it.');
      // Not with the second half of a double press.
      setTimeout(() => { editor.busy = false; drawSave(); }, 1000);
      return;
    }
    why = !e.kept ? `It could not be saved: ${e.message}`
      : e.auth === 'expired' || e.auth === 'signed-out' ? 'Your sign-in has run out. The change is kept on this device: sign in to save it.'
      : `It could not be saved just now. The change is kept on this device and will be sent when you open this page again. (${e.message})`;
    if (!e.kept) { editor.busy = false; drawSave(); editor.panel.said(why); return; }
  }
  editor.busy = false;
  keep.correct(s.sessionId, source, row && { owner, source });
  // Signed out meanwhile: the list went with the account.
  if (!sessions) { el('signed-out-why').textContent = why; closeEditor(); return; }
  const now = toSession({ ...entry, id: row?.id ?? s.id, waiting: !row, open: row ? !!row.shared : s.open, hidden: s.hidden });
  sessions = sessions.map((x) => (x === s ? now : x)).sort(newestFirst);
  note = why || 'Saved.';
  leaveEditor(true);
}
addEventListener('beforeunload', (e) => { if (changed()) e.preventDefault(); });

// --- from a watch ---------------------------------------------------------------

/** What was done on a watch goes into the account. Without it the page still has the rest. */
async function collect(owner) {
  let got = {};
  try {
    got = await collectRuns({
      list: listRuns, remove: removeRun, read: (run) => sessionFrom(run, core), save: sendSession,
      shares: sharesByDefaultNow, share: (id) => shareSession(id, textForOthers),
      mine: () => currentUser()?.id === owner,
    });
  } catch (e) { console.warn('could not look for workouts from a watch —', e.message); }
  if (currentUser()?.id === owner) drawUnread(got.unread, got.closed);
}

/** What went wrong with the ones from the watch, as `collectRuns` says it. */
function drawUnread(unread = [], closed = []) {
  const dayOf = (began) => began.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  const closedNote = ({ began, asked }) => make('p', 'notice', `The workout from your watch of ${dayOf(began)} is saved, ${asked
    ? 'but making it public may not have worked. Open it below to see who can see it.'
    : 'for you alone. Whether your new sessions are public could not be looked up.'}`);
  el('unread').replaceChildren(...closed.map(closedNote), ...unread.map(({ id, began, why }) => {
    const day = dayOf(began);
    const item = make('div', 'notice');
    const del = make('button', '', 'Delete it');
    del.type = 'button';
    del.onclick = async () => {
      if (!confirm(`Delete the workout from your watch of ${day}? It is not in your sessions.`)) return;
      del.disabled = true;
      try { await removeRun(id); item.remove(); }
      catch (e) { del.disabled = false; said.textContent = `It could not be deleted: ${e.message}`; }
    };
    const said = make('p', '', `The workout from your watch of ${day} could not be read: ${why}. It is kept, and tried again each time you open this page.`);
    item.append(said, del);
    return item;
  }));
}

// --- loading ------------------------------------------------------------------

async function load() {
  el('failed').hidden = true;
  if (!currentUser()) { drawList(); return; }
  el('count').textContent = 'Loading your sessions…';
  const owner = currentUser().id;
  let rows = [];
  let why = '';
  try { await reading; } catch { why = 'This page could not be loaded in full. Reload it to try again.'; }
  if (!why) {
    try {
      // A sign-in that ran out reads as an account with nothing in it, so ask first.
      await refreshAuth();
      if (!currentUser()) { drawList(); return; }
      await store.flush();
      await collect(owner);
      rows = await listSessions();
    } catch (e) {
      console.warn('could not load the sessions —', e.message);
      why = 'Your saved sessions could not be loaded. Check your connection, then try again.';
    }
    // Somebody else signed in meanwhile, in another tab, and theirs are being loaded.
    if (currentUser()?.id !== owner) return;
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
  const link = make('a', '', user.name || user.handle || 'Your account');
  link.href = '../settings/';
  el('identity').replaceChildren(link);
}
let whose = currentUser()?.id;
addEventListener('wdl-auth-change', () => {
  drawIdentity();
  if (whose === currentUser()?.id) return;
  whose = currentUser()?.id;
  sessions = null;
  drawUnread();
  draw();
  if (whose) load();
});

drawIdentity();
load();
