/**
 * What people have made public: one person's sessions (DEC-065), or everyone's of one
 * workout (DEC-070). A session is drawn by the same code as on its owner's page, from
 * the text its owner's app wrote for others.
 */
import {
  currentHandle, getByAnyId, getPublicSession, headcount, linkKey, listPublicSessions, listWorkoutSessions,
} from '../shared/pocketbase.js';
import { sessionsBy, sessionsOf } from '../shared/browse-model.js';
import { savedId, workoutLink } from '../shared/session-model.js';
import {
  boardLink, make, plural, reading, sessionCard, sessionParts, sourceLine, summary, toSession,
} from '../shared/session-view.js';
import { copyLink } from '../shared/copy-link.js';
import { askReport } from '../shared/report.js';
import { publicPage } from '../shared/share.js';

const el = (id) => document.getElementById(id);
const asked = () => {
  const q = new URLSearchParams(location.search);
  const handle = (q.get('u') ?? '').trim().toLowerCase().replace(/^@/, '');
  const workout = handle ? '' : (q.get('w') ?? '').trim().toLowerCase();
  return { handle, workout, id: q.get('s') ?? '', list: workout || `@${handle}` };
};

/** The newest day first. The time of day isn't shared, so two on one day have no order to show. */
const byDay = (a, b) => (b.result.date ?? '').localeCompare(a.result.date ?? '');

/** Anyone can write anything into a session of theirs, and one that can't be read must not take the others with it. */
const readable = (rows) => rows.flatMap((row) => {
  try { return [toSession(row)]; }
  catch (e) { console.warn(`could not read session ${row.id} —`, e.message); return []; }
});

/** The list that was asked for last: whose or of what, as `asked` has it, and its sessions. */
let shown = { list: '', sessions: undefined, of: undefined };
/** Which look at the page this is: an answer to an earlier one is dropped. */
let turn = 0;
/** The session opened last, and where its list was left. */
let from = { list: '', id: '', y: 0 };
history.scrollRestoration = 'manual';
const personLink = copyLink(el('who'));
const sessionLink = copyLink(el('title'));

function view(is) {
  el('list').hidden = is === 'session';
  el('session').hidden = is !== 'session';
  el('failed').hidden = is !== 'failed';
  el('none').hidden = is !== 'none';
  el('workout').hidden = true;
  if (is !== 'list') el('count').textContent = '';
  personLink.to('');   // until there is a list to show
}

/** `go` is where to go from here, `[address, words]`. */
function none(name, why, go = ['../browse/', 'Find a workout']) {
  view('none');
  el('cards').replaceChildren();
  el('who').textContent = name || 'Shared sessions';
  document.title = `${el('who').textContent} — WEX`;
  el('none-why').textContent = why;
  [el('none-go').href, el('none-go').textContent] = go;
}

function drawList({ handle, workout }, { sessions, of }) {
  // A workout nobody here may open, or that is gone, is called by its ID, which is in the address.
  const name = workout ? of?.title ?? workout : `@${handle}`;
  if (!sessions.length) {
    // The same for nobody by that name and for somebody who shares nothing.
    if (!workout) none(name, `Nothing public under ${name}.`);
    else none(name, 'No public sessions of this workout.', of && [of.href, 'See the workout']);
    return;
  }
  view('list');
  el('who').textContent = name;
  document.title = `${workout ? `${name}, public sessions` : name} — WEX`;
  personLink.to(workout ? sessionsOf(workout) : publicPage(handle));
  el('count').textContent = workout ? sessionsBy(headcount(sessions)) : plural(sessions.length, 'public session');
  if (of) el('workout').href = of.href;
  el('workout').hidden = !of;
  el('cards').replaceChildren(...sessions.map((s) => {
    const { item, link } = sessionCard(s, publicPage(s.handle, s.id), workout ? `@${s.handle}` : s.title);
    link.dataset.key = s.id;
    return item;
  }));
}

/** The workout as it is now, `{ href, title }`, or nothing where it can't be opened. */
const workoutNow = (id) => getByAnyId(id).then((row) => workoutLink(row, linkKey(row)), () => undefined);

function drawSession(s) {
  view('session');
  document.title = `${s.title}, @${s.handle} — WEX`;
  el('back').href = publicPage(s.handle);
  el('back').textContent = `All of @${s.handle}'s public sessions`;
  el('title').textContent = s.title;
  sessionLink.to(publicPage(s.handle, s.id));
  el('when').textContent = summary(s);
  el('parts').replaceChildren(...sessionParts(s));
  el('again').hidden = !s.result.snapshot;
  el('again').href = boardLink(s.result);
  el('report').hidden = s.handle === currentHandle();
  el('report').onclick = () => askReport({ kind: 'session', item: s.id, name: `${s.title}, @${s.handle}` });
  const mine = turn;
  el('source').hidden = true;
  // Where it can't be opened there is nothing to tell a stranger about it.
  sourceLine(s.result, () => undefined).then((said) => {
    if (!said || mine !== turn) return;
    const all = make('a', 'all', "Everyone's public sessions of it");
    all.href = sessionsOf(savedId(s.result).toLowerCase());
    el('source').replaceChildren(...said, all);
    el('source').hidden = false;
  });
}

/** `moved` is a change of view someone made, so focus and scroll follow it. */
async function draw({ moved = false } = {}) {
  const mine = ++turn;
  const at = asked();
  const { handle, workout, id, list } = at;
  if (!handle && !workout && !id) { none('', 'This address has no name in it.'); return; }
  try {
    const here = shown.list === list && shown.sessions;
    let row = id && shown.sessions?.find((s) => s.id === id);
    if (id ? !row : !here) {
      view('list');
      el('who').textContent = handle && `@${handle}`;
      el('cards').replaceChildren();
      el('count').textContent = 'Loading…';
    }
    await reading;
    if (id) {
      try { row ||= toSession(await getPublicSession(id)); }
      catch (e) { if (e.status !== 404) throw e; }
      if (mine !== turn) return;
      if (!row) {
        none(handle && `@${handle}`, 'This session isn\u2019t public, or it was deleted.', handle ? [publicPage(handle), `@${handle}'s public sessions`] : undefined);
        return;
      }
      // The session is found by its id, so a link to it outlives a changed handle.
      if (row.handle !== handle) history.replaceState(history.state, '', publicPage(row.handle, id));
      drawSession(row);
      if (moved) { scrollTo(0, 0); el('title').focus({ preventScroll: true }); }
      return;
    }
    if (!here) {
      const [rows, of] = await Promise.all(workout
        ? [listWorkoutSessions(workout), workoutNow(workout)] : [listPublicSessions(handle)]);
      if (mine !== turn) return;
      shown = { list, sessions: readable(rows).sort(byDay), of };
    }
    drawList(at, shown);
    if (!moved) return;
    const link = from.list === list && [...el('cards').querySelectorAll('a')].find((a) => a.dataset.key === from.id);
    (link || el('who')).focus({ preventScroll: true });
    scrollTo(0, link ? from.y : 0);
  } catch (e) {
    if (mine !== turn) return;
    console.warn('could not load what is shared —', e.message);
    el('who').textContent = handle ? `@${handle}` : workout;
    view('failed');
  }
}

const plain = (e) => e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);
document.querySelector('main').addEventListener('click', (e) => {
  const link = e.target.closest('a[href^="../people/"]');
  if (!link || !plain(e)) return;
  e.preventDefault();
  if (link.dataset.key) from = { list: asked().list, id: link.dataset.key, y: scrollY };
  history.pushState(null, '', link.href);
  draw({ moved: true });
});
addEventListener('popstate', () => draw({ moved: true }));
el('retry').addEventListener('click', () => draw());

draw();
