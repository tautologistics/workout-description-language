/**
 * What one person has made public (DEC-065). A session is drawn by the same code as
 * on its owner's page, from the text its owner's app wrote for others.
 */
import { getPublicSession, listPublicSessions } from '../shared/pocketbase.js';
import {
  boardLink, plural, reading, sessionCard, sessionParts, sourceLine, summary, toSession,
} from '../shared/session-view.js';
import { copyLink } from '../shared/copy-link.js';
import { publicPage } from '../shared/share.js';

const el = (id) => document.getElementById(id);
const asked = () => {
  const q = new URLSearchParams(location.search);
  return { handle: (q.get('u') ?? '').trim().toLowerCase().replace(/^@/, ''), id: q.get('s') ?? '' };
};

/** The newest day first. The time of day isn't shared, so two on one day have no order to show. */
const byDay = (a, b) => (b.result.date ?? '').localeCompare(a.result.date ?? '');

/** The sessions of one handle, once its list has been asked for. */
let shown = { handle: '', sessions: undefined };
/** Which look at the page this is: an answer to an earlier one is dropped. */
let turn = 0;
let from = { id: '', y: 0 };
history.scrollRestoration = 'manual';
const personLink = copyLink(el('who'));
const sessionLink = copyLink(el('title'));

function view(is) {
  el('list').hidden = is === 'session';
  el('session').hidden = is !== 'session';
  el('failed').hidden = is !== 'failed';
  el('none').hidden = is !== 'none';
  if (is !== 'list') el('count').textContent = '';
  personLink.to('');   // until there is a list to show
}

/** `theirs` is whether the rest of what this person shares is where to go from here. */
function none(handle, why, theirs = false) {
  view('none');
  el('cards').replaceChildren();
  el('who').textContent = handle ? `@${handle}` : 'Shared sessions';
  document.title = `${el('who').textContent} — WEX`;
  el('none-why').textContent = why;
  el('none-go').href = theirs ? publicPage(handle) : '../browse/';
  el('none-go').textContent = theirs ? `@${handle}'s public sessions` : 'Find a workout';
}

function drawList(handle, sessions) {
  // The same for nobody by that name and for somebody who shares nothing.
  if (!sessions.length) { none(handle, `Nothing public under @${handle}.`); return; }
  view('list');
  el('who').textContent = `@${handle}`;
  document.title = `@${handle} — WEX`;
  personLink.to(publicPage(handle));
  el('count').textContent = plural(sessions.length, 'public session');
  el('cards').replaceChildren(...sessions.map((s) => {
    const { item, link } = sessionCard(s, publicPage(handle, s.id));
    link.dataset.key = s.id;
    return item;
  }));
}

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
  const mine = turn;
  el('source').hidden = true;
  // Where it can't be opened there is nothing to tell a stranger about it.
  sourceLine(s.result, () => undefined).then((said) => {
    if (!said || mine !== turn) return;
    el('source').replaceChildren(...said);
    el('source').hidden = false;
  });
}

/** `moved` is a change of view someone made, so focus and scroll follow it. */
async function draw({ moved = false } = {}) {
  const mine = ++turn;
  const { handle, id } = asked();
  if (!handle && !id) { none('', 'This address has no name in it.'); return; }
  try {
    if (!shown.sessions || shown.handle !== handle) { view('list'); el('cards').replaceChildren(); el('count').textContent = 'Loading…'; }
    await reading;
    if (id) {
      let row = shown.handle === handle && shown.sessions?.find((s) => s.id === id);
      try { row ||= toSession(await getPublicSession(id)); }
      catch (e) { if (e.status !== 404) throw e; }
      if (mine !== turn) return;
      if (!row) { none(handle, 'This session isn\u2019t public, or it was deleted.', !!handle); return; }
      // The session is found by its id, so a link to it outlives a changed handle.
      if (row.handle !== handle) history.replaceState(history.state, '', publicPage(row.handle, id));
      drawSession(row);
      if (moved) { scrollTo(0, 0); el('title').focus({ preventScroll: true }); }
      return;
    }
    if (!shown.sessions || shown.handle !== handle) {
      const sessions = (await listPublicSessions(handle)).map(toSession).sort(byDay);
      if (mine !== turn) return;
      shown = { handle, sessions };
    }
    drawList(handle, shown.sessions);
    if (!moved) return;
    const link = [...el('cards').querySelectorAll('a')].find((a) => a.dataset.key === from.id);
    (link ?? el('who')).focus({ preventScroll: true });
    scrollTo(0, link ? from.y : 0);
  } catch (e) {
    if (mine !== turn) return;
    console.warn('could not load what is shared —', e.message);
    el('who').textContent = handle ? `@${handle}` : '';
    view('failed');
  }
}

const plain = (e) => e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);
document.querySelector('main').addEventListener('click', (e) => {
  const link = e.target.closest('#cards a, #back, #none-go[href*="?u="]');
  if (!link || !plain(e)) return;
  e.preventDefault();
  if (link.dataset.key) from = { id: link.dataset.key, y: scrollY };
  history.pushState(null, '', link.href);
  draw({ moved: true });
});
addEventListener('popstate', () => draw({ moved: true }));
el('retry').addEventListener('click', () => draw());

draw();
