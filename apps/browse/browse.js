/**
 * The browse page. What a view holds is `browse-model.js`; this puts it on the
 * page and keeps the address bar in step.
 *
 * The whole library arrives in one go and is searched here, which is right up to
 * some hundreds of workouts. docs/browse_page_plan.md says what changes past that.
 */
import { listLibrary, countWorkoutSessions, currentUser, beginGoogleSignIn, needWatch } from '../shared/pocketbase.js';
import { LIBRARIES } from '../shared/libraries.js';
import { toEntries, select, preview, readView, writeView, sessionsBy, sessionsOf } from '../shared/browse-model.js';
import { workoutText } from '../shared/workout-text.js';
import { copyLink } from '../shared/copy-link.js';
import { askReport } from '../shared/report.js';
import { WATCH_APP_FOR, appFor } from '../shared/watch-app.js';

const el = (id) => document.getElementById(id);
const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const HOME = document.title;
const listLink = copyLink(el('list-title'));
const workoutLink = copyLink(el('title'));

/** `null` until the library has loaded. */
let entries = null;
let view = readView(location.search);
/** Where the list was left, so Back returns to it. */
let left = { key: '', y: 0 };

// The browser would restore a scroll position before the list is drawn again.
history.scrollRestoration = 'manual';

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

function card(entry) {
  const item = make('li');
  const box = make('div', 'card');
  const heading = make('h2');
  const link = make('a', '', entry.title);
  link.href = `./${writeView({ ...view, workout: entry.key })}`;
  link.dataset.key = entry.key;
  heading.append(link);
  const { text, more } = preview(entry.text);
  const written = make('pre');
  written.append(...workoutText(text));
  box.append(heading, make('p', 'from', entry.library.label), written);
  if (more) box.append(make('p', 'more', `and ${plural(more, 'more line')}`));
  item.append(box);
  return item;
}

function drawList(missing) {
  if (el('q').value.trim() !== view.q.trim()) el('q').value = view.q;
  el('sort').value = view.sort;
  listLink.to(`./${writeView({ ...view, workout: '' })}`);
  for (const box of el('libraries').querySelectorAll('input')) box.checked = view.libraries.includes(box.value);
  if (!entries) return;
  const shown = select(entries, view);
  el('cards').replaceChildren(...shown.map(card));
  el('none').hidden = shown.length > 0 || entries.length === 0;
  const count = shown.length === entries.length
    ? plural(shown.length, 'workout')
    : `${shown.length} of ${plural(entries.length, 'workout')}`;
  el('count').textContent = missing ? `That workout isn't in the library. ${count}` : count;
}

function drawWorkout(entry) {
  el('back').href = `./${writeView({ ...view, workout: '' })}`;
  el('title').textContent = entry.title;
  workoutLink.to(`./${writeView({ workout: entry.key })}`);
  el('from').textContent = entry.library.label;
  el('text').replaceChildren(...workoutText(entry.text));
  const key = encodeURIComponent(entry.key);
  el('run').href = `../display/?w=${key}`;
  el('copy').href = `../builder/?w=${key}`;
  el('report').onclick = () => askReport({ kind: 'workout', item: entry.id, name: entry.title });
  el('said').textContent = '';
  el('as').hidden = el('sent').hidden = el('no-watch').hidden = true;
  drawDone(entry.key);
}

let sending = false;

/**
 * To the watch of whoever is signed in. Where the workout has divisions, which one is asked
 * first, so that the watch shows the weights of that one. `''` is the workout as it is written.
 */
async function sendToWatch(entry, division) {
  if (sending) { el('said').textContent = 'The last one is still being sent. Press again in a moment.'; return; }
  sending = true;
  el('as').hidden = el('sent').hidden = el('no-watch').hidden = true;
  const here = () => view.workout === entry.key;
  const said = (text) => { if (here()) el('said').textContent = text; };
  said('Sending it to your watch…');
  try {
    await needWatch();
    const { divisionsOf, send } = await import('./send.js');
    const names = division === undefined ? await divisionsOf(entry.source) : [];
    if (names.length) {
      said('');
      if (here()) askWhich(entry, names);
    } else {
      const keep = await send(entry, division ?? '');
      said(`${entry.title} is on its way to your watch. Open WEX there with your phone near. To do it with weights of your own, set them on the board and send it from there.`);
      if (here()) drawSent(entry, keep, said);
    }
  } catch (e) {
    const app = appFor(e);
    said(`It could not be sent to your watch: ${e.message}${app && ` ${WATCH_APP_FOR}`}`);
    if (app && here()) { el('get-app').href = app; el('no-watch').hidden = false; }
  }
  sending = false;
}

/** What can be done with it once it is sent: have it stay on the watch, or see all that is there. */
function drawSent(entry, keep, said) {
  el('sent').hidden = false;
  el('keep').hidden = !keep;
  el('keep').disabled = false;
  el('keep').onclick = async () => {
    el('keep').disabled = true;
    try { await keep(); el('keep').hidden = true; said(`${entry.title} stays on your watch now.`); }
    catch (e) { el('keep').disabled = false; said(`It was sent, but it could not be kept there for good: ${e.message}`); }
  };
}

function askWhich(entry, names) {
  el('as-list').replaceChildren(...[...names, ''].map((name) => {
    const button = make('button', '', name || 'As written');
    button.type = 'button';
    button.onclick = () => { el('watch').focus(); sendToWatch(entry, name); };
    return button;
  }));
  el('as').hidden = false;
  el('as-list').firstChild.focus();
}
el('watch').onclick = () => sendToWatch(entries.find((e) => e.key === view.workout));

/** Who has done it (DEC-070). It comes after the page, in a line kept free for it, which stays empty where it can't be had. */
async function drawDone(key) {
  el('done').replaceChildren();
  let count;
  try { count = await countWorkoutSessions(key); }
  catch (e) { console.warn('could not count its sessions —', e.message); return; }
  if (view.workout !== key) return;
  if (!count.sessions) { el('done').textContent = 'No public sessions yet'; return; }
  const link = make('a', '', sessionsBy(count));
  link.href = sessionsOf(key);
  el('done').replaceChildren(link);
}

/** Put `view` on the page. `moved` is a change of view someone made, so focus and scroll follow it. */
function draw({ moved = false } = {}) {
  const entry = entries?.find((e) => e.key === view.workout);
  const opening = Boolean(entry) && el('workout').hidden;
  const closing = !entry && !el('workout').hidden;
  if (opening && moved) left.y = scrollY;
  if (entry) { drawWorkout(entry); left.key = entry.key; }
  else drawList(Boolean(entries && view.workout));
  el('list').hidden = Boolean(entry);
  el('workout').hidden = !entry;
  document.title = entry ? `${entry.title} — WEX` : HOME;
  if (!moved) return;
  if (entry) {
    scrollTo(0, 0);
    el('title').focus({ preventScroll: true });
  } else if (closing) {
    const link = [...el('cards').querySelectorAll('a')].find((a) => a.dataset.key === left.key);
    (link ?? el('list-title')).focus({ preventScroll: true });
    scrollTo(0, left.y);
  }
}

/** Change the view and the address. A search replaces its entry: Back shouldn't undo typing. */
function go(next, { replace = false } = {}) {
  view = { ...view, ...next };
  try {
    history[replace ? 'replaceState' : 'pushState']({ inPage: !replace || history.state?.inPage }, '', `./${writeView(view)}`);
  } catch { /* Safari refuses a hundred changes in a few seconds; the next one catches up */ }
  draw({ moved: !replace });
}

/** A plain click, not one asking for a new tab or window. */
const plain = (e) => e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);

el('cards').addEventListener('click', (e) => {
  const link = e.target.closest('a[data-key]');
  if (!link || !plain(e)) return;
  e.preventDefault();
  go({ workout: link.dataset.key });
});

el('back').addEventListener('click', (e) => {
  if (!plain(e)) return;
  e.preventDefault();
  // Opened from the list, it is the Back button. Opened from a link, there is no list to go back to.
  if (history.state?.inPage) history.back();
  else go({ workout: '' });
});

addEventListener('popstate', () => { view = readView(location.search); draw({ moved: true }); });

el('find').addEventListener('submit', (e) => { e.preventDefault(); el('q').blur(); });
el('q').addEventListener('input', () => go({ q: el('q').value, workout: '' }, { replace: true }));
el('libraries').addEventListener('change', () => go({
  libraries: [...el('libraries').querySelectorAll('input:checked')].map((box) => box.value),
  workout: '',
}, { replace: true }));
el('sort').addEventListener('change', () => go({ sort: el('sort').value, workout: '' }, { replace: true }));
el('clear').addEventListener('click', () => { go({ q: '', libraries: [] }, { replace: true }); el('q').focus(); });

async function load() {
  el('failed').hidden = true;
  el('count').textContent = 'Loading workouts…';
  try {
    entries = toEntries(await listLibrary());
    draw();
  } catch (e) {
    console.warn('could not load the library —', e.message);
    el('count').textContent = '';
    el('failed').hidden = false;
  }
}
el('retry').addEventListener('click', load);

function drawIdentity() {
  const user = currentUser();
  el('watch').hidden = !user;
  if (user) {
    const link = make('a', '', user.name || user.handle || 'Your account');
    link.href = '../settings/';
    el('identity').replaceChildren(link);
    return;
  }
  const button = make('button', '', 'Sign in');
  button.type = 'button';
  button.addEventListener('click', async () => {
    try { await beginGoogleSignIn(location.href); }
    catch (e) { el(el('list').hidden ? 'said' : 'count').textContent = `Sign-in could not start: ${e.message}`; }
  });
  el('identity').replaceChildren(button);
}
addEventListener('wdl-auth-change', drawIdentity);

for (const { handle, label } of LIBRARIES) {
  const chip = make('label', 'chip');
  const box = make('input');
  box.type = 'checkbox';
  box.value = handle;
  chip.append(box, make('span', '', label));
  el('libraries').append(chip);
}
drawIdentity();
draw();
load();
