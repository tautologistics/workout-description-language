/**
 * The browse page. What a view holds is `browse-model.js`; this puts it on the
 * page and keeps the address bar in step.
 *
 * The whole library arrives in one go and is searched here, which is right up to
 * some hundreds of workouts. docs/browse_page_plan.md says what changes past that.
 */
import { listLibrary, countWorkoutSessions, currentUser, beginGoogleSignIn, needWatch } from '../shared/pocketbase.js';
import { LIBRARIES } from '../shared/libraries.js';
import {
  toEntries, select, choices, described, movementsIn, preview, readView, writeView, sessionsBy, sessionsOf, FORMATS,
} from '../shared/browse-model.js';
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

/** Whose it is, and how it is done where that is known. */
const fromOf = ({ library, format }) => [library.label, format && format.id !== 'other' ? format.label : ''].filter(Boolean).join(' · ');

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
  box.append(heading, make('p', 'from', fromOf(entry)), written);
  if (more) box.append(make('p', 'more', `and ${plural(more, 'more line')}`));
  item.append(box);
  return item;
}

function drawList(missing) {
  if (el('q').value.trim() !== view.q.trim()) el('q').value = view.q;
  el('sort').value = view.sort;
  listLink.to(`./${writeView({ ...view, workout: '' })}`);
  drawFilters();
  if (!entries) return;
  const shown = select(entries, view);
  el('show').textContent = shown.length ? `Show ${plural(shown.length, 'workout')}` : 'No workouts match';
  el('cards').replaceChildren(...shown.map(card));
  el('none').hidden = shown.length > 0 || entries.length === 0;
  const count = shown.length === entries.length
    ? plural(shown.length, 'workout')
    : `${shown.length} of ${plural(entries.length, 'workout')}`;
  el('count').textContent = missing ? `That workout isn't in the library. ${count}` : count;
}

/** What is switched on, as buttons that switch it off again, and what each choice would leave. */
function drawFilters() {
  const names = new Map(movementsIn(entries ?? []).map((m) => [m.key, m.name]));
  // A link can ask for a movement that no workout here has.
  const named = (key) => names.get(key) ?? key.replaceAll('-', ' ');
  const inUse = [
    ...view.libraries.map((h) => ['libraries', h, LIBRARIES.find((l) => l.handle === h).label]),
    ...view.formats.map((id) => ['formats', id, FORMATS.find((f) => f.id === id).label]),
    ...view.has.map((key) => ['has', key, `Has ${named(key)}`]),
    ...view.without.map((key) => ['without', key, `Without ${named(key)}`]),
  ];
  const at = document.activeElement?.closest?.('#in-use button')?.textContent;
  el('in-use').hidden = !inUse.length;
  el('in-use').replaceChildren(...inUse.map(([part, value, label]) => {
    const button = make('button', '', label);
    button.type = 'button';
    button.setAttribute('aria-label', `Remove filter: ${label}`);
    button.onclick = () => {
      go({ [part]: view[part].filter((v) => v !== value), workout: '' }, { replace: true });
      const next = el('in-use').querySelector('button') ?? (el('toggle').offsetParent ? el('toggle') : el('list-title'));
      next.focus();
    };
    const item = make('li');
    item.append(button);
    return item;
  }));
  if (at) [...el('in-use').querySelectorAll('button')].find((b) => b.textContent === at)?.focus();
  el('toggle').textContent = inUse.length ? `Filters (${inUse.length})` : 'Filters';

  for (const box of el('filters').querySelectorAll('input')) box.checked = view[box.name].includes(box.value);
  el('formats').hidden = el('movements').hidden = !(entries && described(entries));
  if (!entries) return;
  const left = choices(entries, view);
  for (const box of el('filters').querySelectorAll('input')) {
    const count = left[box.name][box.value] ?? 0;
    box.parentNode.lastChild.textContent = count;
    // A format that no workout has at all isn't a choice.
    if (box.name === 'formats') box.parentNode.hidden = !entries.some((e) => e.format?.id === box.value);
  }
  drawPick(el('has'), view.has.length ? 'Add another' : 'Any', left.has, (m) => m.count);
  drawPick(el('without'), view.without.length ? 'Add another' : 'Nothing', left.without, (m) => -m.count);
}

/** A list of movements to pick one from. `most` puts the ones most people want ahead of the long tail. */
function drawPick(pick, nothing, movements, most) {
  const options = (list) => list.map(({ key, name, count }) => new Option(`${name} (${count})`, key));
  const group = (label, list) => {
    const node = make('optgroup');
    node.label = label;
    node.append(...options(list));
    return node;
  };
  const common = [...movements].sort((a, b) => most(b) - most(a)).slice(0, 10);
  pick.replaceChildren(new Option(movements.length ? nothing : 'No other movement', ''), ...(movements.length > 20
    ? [group('Most common', common), group('All, A to Z', movements)] : options(movements)));
  pick.disabled = !movements.length;
}

function drawWorkout(entry) {
  el('back').href = `./${writeView({ ...view, workout: '' })}`;
  el('title').textContent = entry.title;
  workoutLink.to(`./${writeView({ workout: entry.key })}`);
  el('from').textContent = fromOf(entry);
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
/**
 * With the list closed, Windows and Linux change a select on every arrow key and letter, and each
 * would be taken as a pick. So what the keys alone chose waits for Enter, or for leaving the list.
 * A Mac opens the list first for all but the letters, and a space opens it unless it is part of a name.
 */
for (const pick of [el('has'), el('without')]) {
  let byKey = false;
  let typed = -Infinity;
  const take = () => { if (pick.value) pick.dispatchEvent(new Event('change', { bubbles: true })); };
  pick.addEventListener('pointerdown', () => { byKey = false; });
  pick.addEventListener('keydown', (e) => {
    const typing = e.key.length === 1 && (e.key !== ' ' || e.timeStamp - typed < 1000);
    if (typing) typed = e.timeStamp;
    const opens = e.altKey || e.key === 'F4' || (!typing && (e.key === ' ' || /Mac/.test(navigator.platform)));
    byKey = !opens && e.key !== 'Enter';
    if (e.key === 'Enter' && pick.value) { e.preventDefault(); take(); }
  });
  pick.addEventListener('change', (e) => { if (byKey) e.stopPropagation(); });
  // After the focus has moved on, since taking it draws the buttons above again.
  pick.addEventListener('blur', () => { byKey = false; setTimeout(take); });
}

el('filters').addEventListener('change', ({ target }) => {
  const part = ['libraries', 'formats', 'has', 'without'].find((name) => name === (target.name || target.id));
  if (!part) return;
  const next = target.type === 'checkbox'
    ? [...el('filters').querySelectorAll(`input[name=${part}]:checked`)].map((box) => box.value)
    : [...view[part], target.value].filter(Boolean);
  go({ [part]: next, workout: '' }, { replace: true });
});
el('filters').addEventListener('submit', (e) => e.preventDefault());
function openFilters(open) {
  el('filters').classList.toggle('open', open);
  el('toggle').setAttribute('aria-expanded', open);
}
el('toggle').addEventListener('click', () => openFilters(el('toggle').getAttribute('aria-expanded') !== 'true'));
el('show').addEventListener('click', () => {
  openFilters(false);
  el('toggle').focus({ preventScroll: true });
  el('toggle').scrollIntoView({ block: 'nearest' });
});
el('sort').addEventListener('change', () => go({ sort: el('sort').value, workout: '' }, { replace: true }));
el('clear').addEventListener('click', () => { go({ q: '', libraries: [], formats: [], has: [], without: [] }, { replace: true }); el('q').focus(); });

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

const option = (name, value, label) => {
  const row = make('label', 'option');
  const box = make('input');
  box.type = 'checkbox';
  box.name = name;
  box.value = value;
  row.append(box, make('span', '', label), make('span', 'left'));
  return row;
};
el('libraries').append(...LIBRARIES.map(({ handle, label }) => option('libraries', handle, label)));
el('formats').append(...FORMATS.map(({ id, label }) => option('formats', id, label)));
drawIdentity();
draw();
load();
