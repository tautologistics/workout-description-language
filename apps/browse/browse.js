/**
 * The browse page. What a view holds is `browse-model.js`; this puts it on the
 * page and keeps the address bar in step.
 *
 * The whole library arrives in one go and is searched here, which is right up to
 * some hundreds of workouts. docs/browse_page_plan.md says what changes past that.
 */
import {
  listLibrary, getByAnyId, linkKey, countWorkoutSessions, currentUser, refreshAuth, beginGoogleSignIn, needWatch,
} from '../shared/pocketbase.js';
import { libraryNamed } from '../shared/libraries.js';
import {
  toEntries, toEntry, select, choices, described, movementsIn, preview, readView, writeView, sessionsBy, sessionsOf,
  settle, shelves, toggled, ORGS, FORMATS,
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
/** Workouts that are in no list and were opened by a link, by what the link calls them. `null` for one that can't be had. */
const apart = new Map();
let view = readView(location.search);
/** Where the list was left, so Back returns to it. */
let left = { key: '', y: 0 };

// The browser would restore a scroll position before the list is drawn again.
history.scrollRestoration = 'manual';

/** Whose it is, and how it is done where that is known. */
const fromOf = ({ from, format }) => [from, format && format.id !== 'other' ? format.label : ''].filter(Boolean).join(' · ');

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** `heading` is one level lower where a library's name is above it. */
function card(entry, heading = 'h2') {
  const item = make('li');
  const box = make('div', 'card');
  const title = make(heading);
  const link = make('a', '', entry.title);
  link.href = `./${writeView({ ...view, workout: entry.key })}`;
  link.dataset.key = entry.key;
  title.append(link);
  const { text, more } = preview(entry.text);
  const written = make('pre');
  written.append(...workoutText(text));
  box.append(title, make('p', 'from', fromOf(entry)), written);
  if (more) box.append(make('p', 'more', `and ${plural(more, 'more line')}`));
  item.append(box);
  return item;
}

/** A link to a view of this page. Following one is a step that Back takes back. */
function to(next, text, className) {
  const link = make('a', className, text);
  link.href = `./${writeView(next)}`;
  return link;
}

/** A library's name, what it is, a few of its workouts, and the way to the rest. */
function shelf({ library, count, first }) {
  const box = make('section', 'shelf');
  const all = { ...view, libraries: [library.handle], workout: '' };
  const name = make('h2');
  name.append(to(all, library.label));
  const cards = make('ul', 'row');
  cards.append(...first.map((entry) => card(entry, 'h3')));
  const top = make('div', 'shelf-top');
  top.append(name);
  if (count > first.length) {
    const rest = to(all, `See all ${count}`, 'all');
    rest.setAttribute('aria-label', `See all ${count} from ${library.label}`);
    top.append(rest);
  }
  box.append(top, make('p', 'about', library.about), cards);
  return box;
}

/** `asked` is the workout of the address, where it isn't on the page: still on its way, or not to be had. */
function drawList(asked) {
  if (el('q').value.trim() !== view.q.trim()) el('q').value = view.q;
  el('sort').value = view.sort;
  listLink.to(`./${writeView({ ...view, workout: '' })}`);
  drawFilters();
  if (asked && !apart.has(asked)) { el('count').textContent = 'Loading the workout…'; return; }
  if (!entries) return;
  el('failed').hidden = true;   // the list may have come after one workout didn't
  const now = settle(view);
  const shown = select(entries, now);
  const rows = shelves(entries, now);
  el('shelves').hidden = !rows;
  el('shelves').replaceChildren(...(rows ?? []).map(shelf));
  el('cards').replaceChildren(...(rows ? [] : shown.map((entry) => card(entry))));
  const count = plural(shown.length, 'workout');
  el('count').textContent = asked ? `That workout isn't here, or it is private. ${count}` : count;
  el('none').hidden = shown.length > 0 || entries.length === 0;
  if (shown.length) return;
  const others = now.libraries.length ? select(entries, { ...now, libraries: [] }).length : 0;
  el('none-said').textContent = `No ${now.libraries.length ? `${named(ORGS, 'handle', now.libraries).replace(/, (?=[^,]*$)/, ' or ')} ` : ''}workouts match all of that.`;
  el('elsewhere').hidden = !others;
  el('elsewhere').textContent = `See ${others} from other orgs`;
  el('elsewhere').href = `./${writeView({ ...view, libraries: ['all'] })}`;
}

const named = (list, id, chosen) => list.filter((one) => chosen.includes(one[id])).map((one) => one.label).join(', ');

/** The org and the type, one pill each with how many more there are, and the lists that they open. */
function drawFilters() {
  const now = settle(view);
  const known = Boolean(entries && described(entries));
  const left = entries && choices(entries, now);
  for (const button of el('libraries').querySelectorAll('button')) {
    const { id } = button.dataset;
    button.setAttribute('aria-pressed', id === 'all' ? !now.libraries.length : now.libraries.includes(id));
  }
  pill('org', named(ORGS, 'handle', now.libraries), now.libraries.length, ORGS.length);

  el('type').parentNode.hidden = !known;
  for (const button of el('formats').querySelectorAll('button')) {
    const { id } = button.dataset;
    const on = id === 'all' ? !now.formats.length : now.formats.includes(id);
    button.setAttribute('aria-pressed', on);
    // One that these orgs have none of stays where it is, and does nothing.
    button.setAttribute('aria-disabled', !(on || id === 'all' || left?.formats[id]));
    button.parentNode.hidden = id !== 'all' && !types(now).includes(id);
  }
  pill('type', named(FORMATS, 'id', now.formats), now.formats.length, types(now).length);

  const only = (list, id, chosen) => (chosen.length === 1 ? list.find((one) => one[id] === chosen[0]).about : '');
  el('about').textContent = (known && only(FORMATS, 'id', now.formats)) || only(ORGS, 'handle', now.libraries);
  el('about').hidden = !el('about').textContent;

  drawMovements(known, left);
}
/** The types to choose from. `other` is only there for a link that asks for it. */
const types = ({ formats }) => FORMATS.map((f) => f.id).filter((id) => id !== 'other' || formats.includes(id));
/** Several are counted, so that the row stays one line while they are checked. A wide screen has room to name two. */
function pill(which, names, chosen, all) {
  const on = make('span', 'on');
  if (chosen < 3) on.append(make('b', chosen === 2 ? 'wide' : '', names || 'All'));
  if (chosen > 1) on.append(make('b', chosen === 2 ? 'narrow' : '', `${chosen} ${which}s`));
  el(which).replaceChildren(on, make('span', 'rest', `+${all - chosen}`));
  el(which).setAttribute('aria-label', `${which === 'org' ? 'Org' : 'Type'}: ${names || 'All'}, ${all - chosen} more`);
}

/** Opens one of the two lists, and closes the other. `null` closes both. */
const LISTS = { org: 'libraries', type: 'formats' };
function unfold(which) {
  for (const [button, list] of Object.entries(LISTS)) {
    el(button).setAttribute('aria-expanded', button === which);
    el(list).hidden = button !== which;
  }
}
for (const which of Object.keys(LISTS)) {
  el(which).addEventListener('click', () => unfold(el(which).getAttribute('aria-expanded') === 'true' ? null : which));
  // Any number can be checked, so the list stays open, and like the movements it is no step for Back.
  el(LISTS[which]).addEventListener('click', ({ target }) => {
    const button = target.closest('button');
    if (!button || button.getAttribute('aria-disabled') === 'true') return;
    const now = settle(view);
    const { id } = button.dataset;
    // The rest stays, also where nothing is left: the page says so, and pressing again takes it back.
    const next = which === 'org' ? { libraries: toggled(ORGS.map((l) => l.handle), now.libraries, id) }
      : { formats: toggled(types(now), now.formats, id) };
    go({ ...next, workout: '' }, { replace: true });
  });
  for (const part of [which, LISTS[which]]) {
    el(part).addEventListener('keydown', (e) => { if (e.key === 'Escape') { unfold(null); el(which).focus(); } });
  }
}

function drawMovements(known, left) {
  const names = new Map(movementsIn(entries ?? []).map((m) => [m.key, m.name]));
  // A link can ask for a movement that no workout here has.
  const title = (key) => names.get(key) ?? key.replaceAll('-', ' ');
  const inUse = [
    ...view.has.map((key) => ['has', key, `Has ${title(key)}`]),
    ...view.without.map((key) => ['without', key, `Without ${title(key)}`]),
  ];
  const at = document.activeElement?.closest?.('#in-use button')?.textContent;
  el('in-use').hidden = !inUse.length;
  el('hint').hidden = !view.without.length;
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
  el('toggle').textContent = inUse.length ? `By movement (${inUse.length})` : 'By movement';
  el('toggle').hidden = el('movements').hidden = !known;
  if (!left) return;
  drawPick(el('has'), view.has.length ? 'Add another' : 'Any movement', left.has, (m) => m.count);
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

/** The one on the page. The list may bring it again while somebody is sending it to a watch, and then it stays as it is. */
let drawn = null;
const same = (a, b) => Boolean(a && b) && ['id', 'source', 'title', 'from', 'link'].every((part) => a[part] === b[part]);

function drawWorkout(entry) {
  if (same(drawn, entry)) return;
  drawn = entry;
  el('back').href = `./${writeView({ ...view, workout: '' })}`;
  el('title').textContent = entry.title;
  workoutLink.to(entry.link && `./${writeView({ workout: entry.link })}`);
  el('from').textContent = fromOf(entry);
  el('text').replaceChildren(...workoutText(entry.text));
  const key = encodeURIComponent(entry.key);
  el('run').href = `../display/?w=${key}`;
  el('copy').href = `../builder/?w=${key}`;
  const user = currentUser();
  const own = Boolean(user) && entry.owner === user.id;
  // What the builder saves over, it opens as it is. Anybody else gets a copy.
  el('copy').textContent = own || (user?.admin && entry.library) ? 'Edit' : 'Edit a copy';
  el('report').hidden = own;
  el('report').onclick = () => askReport({ kind: 'workout', item: entry.id, name: entry.title });
  el('said').textContent = '';
  el('as').hidden = el('sent').hidden = el('no-watch').hidden = true;
  drawDone(entry);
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
  const here = () => opened()?.id === entry.id;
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
el('watch').onclick = () => sendToWatch(opened());

/** Who has done it (DEC-070). It comes after the page, in a line kept free for it, which stays empty where it can't be had. */
async function drawDone(entry) {
  el('done').replaceChildren();
  const key = entry.wdlId;
  if (!key) return;
  let count;
  try { count = await countWorkoutSessions(key); }
  catch (e) { console.warn('could not count its sessions —', e.message); return; }
  if (opened()?.id !== entry.id) return;
  if (!count.sessions) { el('done').textContent = 'No public sessions yet'; return; }
  const link = make('a', '', sessionsBy(count));
  link.href = sessionsOf(key);
  el('done').replaceChildren(link);
}

/** The workout of the address, where it has arrived. A link can name one of the library's by its record's id too. */
const opened = () => (view.workout
  && (entries?.find((e) => e.key === view.workout || e.id === view.workout) ?? apart.get(view.workout))) || undefined;

/**
 * Fetch the workout of the address by itself, where it isn't the library's: somebody's own, or one
 * they shared. One that a library's name leads to is waited for, since the library is on its way.
 */
const asking = new Set();
async function fetchApart(key, { again = false } = {}) {
  if ((apart.has(key) && !again) || asking.has(key) || (!entries && libraryNamed(key))) return;
  asking.add(key);
  try {
    const row = await getByAnyId(key);
    apart.set(key, toEntry(row, linkKey(row)));
  } catch (e) {
    if (e.status === 404) {
      // Somebody whose sign-in has run out is a guest to the server, and the page should offer signing in again.
      if (currentUser()) await refreshAuth().catch(() => {});
      apart.set(key, null);
    } else console.warn('could not load that workout —', e.message);
  }
  asking.delete(key);
  if (view.workout !== key) return;
  if (apart.has(key)) draw(); else failed();
}

/** Put `view` on the page. `moved` is a change of view someone made, so focus and scroll follow it. */
function draw({ moved = false } = {}) {
  const entry = opened();
  const opening = Boolean(entry) && el('workout').hidden;
  const closing = !entry && !el('workout').hidden;
  if (opening && moved) left.y = scrollY;
  if (entry) { drawWorkout(entry); left.key = entry.key; }
  else { drawn = null; drawList(view.workout); }
  el('list').hidden = Boolean(entry);
  el('workout').hidden = !entry;
  document.title = entry ? `${entry.title} — WEX` : HOME;
  if (view.workout && !entry) fetchApart(view.workout);
  if (!moved) return;
  if (entry) {
    scrollTo(0, 0);
    el('title').focus({ preventScroll: true });
  } else if (closing) {
    const link = [...el('list').querySelectorAll('a[data-key]')].find((a) => a.dataset.key === left.key);
    (link ?? el('list-title')).focus({ preventScroll: true });
    // Sideways in its row, which starts again at the first card.
    link?.closest('li').scrollIntoView({ block: 'nearest', inline: 'nearest' });
    scrollTo(0, left.y);
  }
}

/** Change the view and the address. A search replaces its entry: Back shouldn't undo typing. */
function go(next, { replace = false } = {}) {
  view = { ...view, ...next };
  try {
    // How far down this one was, for Back.
    if (!replace) history.replaceState({ ...history.state, y: scrollY }, '');
    history[replace ? 'replaceState' : 'pushState']({ inPage: !replace || history.state?.inPage }, '', `./${writeView(view)}`);
  } catch { /* Safari refuses a hundred changes in a few seconds; the next one catches up */ }
  draw({ moved: !replace });
}

/** A plain click, not one asking for a new tab or window. */
const plain = (e) => e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);

/** Every link in the list is to a view of this page: a workout, or a library. */
el('list').addEventListener('click', (e) => {
  const link = e.target.closest('a[href]');
  if (!link || !plain(e)) return;
  e.preventDefault();
  go(readView(link.search));
  if (view.workout) return;
  // From further down the page to another list, which starts at its top.
  scrollTo(0, 0);
  el('org').focus({ preventScroll: true });
});

el('back').addEventListener('click', (e) => {
  if (!plain(e)) return;
  e.preventDefault();
  // Opened from the list, it is the Back button. Opened from a link, there is no list to go back to.
  if (history.state?.inPage) history.back();
  else go({ workout: '' });
});

addEventListener('popstate', ({ state }) => {
  const fromList = !el('list').hidden;
  view = readView(location.search);
  draw({ moved: true });
  if (fromList && !el('list').hidden) scrollTo(0, state?.y ?? 0);
});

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

el('movements').addEventListener('change', ({ target }) => {
  const part = ['has', 'without'].find((name) => name === target.id);
  if (part && target.value) go({ [part]: [...view[part], target.value], workout: '' }, { replace: true });
});
el('movements').addEventListener('submit', (e) => e.preventDefault());
el('toggle').addEventListener('click', () => {
  el('toggle').setAttribute('aria-expanded', el('movements').classList.toggle('open'));
});
el('sort').addEventListener('change', () => go({ sort: el('sort').value, workout: '' }, { replace: true }));
el('clear').addEventListener('click', () => { go({ ...readView(''), sort: view.sort }, { replace: true }); el('q').focus(); });

function failed() {
  el('count').textContent = '';
  el('failed').hidden = false;
}
/** The library's rows, drawn only if they differ from those that are here, or a row moved sideways would jump back. */
let library = '';
function takeLibrary(rows) {
  const now = JSON.stringify(rows);
  if (entries && now === library) return;
  library = now;
  entries = toEntries(rows);
  draw();
}
async function load() {
  el('failed').hidden = true;
  el('count').textContent = 'Loading workouts…';
  draw();
  try {
    takeLibrary(await listLibrary());
  } catch (e) {
    console.warn('could not load the library —', e.message);
    failed();
  }
}
el('retry').addEventListener('click', load);

/**
 * Back from the builder, the browser may show this page as it was left, with the text from before the
 * edit. So it is asked for again, and stands until the answer is here.
 */
addEventListener('pageshow', ({ persisted }) => {
  if (!persisted) return;
  const key = view.workout;
  const shown = apart.get(key);
  apart.clear();
  if (shown) { apart.set(key, shown); fetchApart(key, { again: true }); }
  listLibrary().then(takeLibrary, () => { /* what is here stays */ });
});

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

const fill = (list, choices) => list.append(...choices.map(([id, label]) => {
  const item = make('li');
  const button = make('button', '', label);
  button.type = 'button';
  button.dataset.id = id;
  item.append(button);
  return item;
}));
fill(el('libraries'), [['all', 'All'], ...ORGS.map(({ handle, label }) => [handle, label])]);
fill(el('formats'), [['all', 'All'], ...FORMATS.map(({ id, label }) => [id, label])]);
drawIdentity();
load();
