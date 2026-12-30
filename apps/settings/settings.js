/**
 * The settings page: what an account can choose about itself (DEC-065). The handle
 * used to be changed from the builder's account menu, and that now leads here.
 * It is also where a watch is connected and disconnected (DEC-075), and what stays on it is
 * chosen (DEC-077).
 */
import {
  beginGoogleSignIn, canShare, connectWatch, currentUser, keepOnWatch, listSent, listWatches, refreshAuth, removeSent, removeWatch, shareByDefault,
  sharesByDefault, signOut, updateHandle, waitingWatch,
} from '../shared/pocketbase.js';
import { OTHERS_SEE, publicPage } from '../shared/share.js';
import { WATCH_APP, WATCH_APP_FOR } from '../shared/watch-app.js';

const el = (id) => document.getElementById(id);

function draw() {
  const user = currentUser();
  el('signed-out').hidden = !!user;
  el('settings').hidden = !user;
  if (!user) return;
  el('who').textContent = `Signed in as ${[user.name, user.email].filter(Boolean).join(', ') || 'yourself'}. Only you can see this page.`;
  if (document.activeElement !== el('handle')) el('handle').value = user.handle ?? '';
  // Not until the server has the setting to keep.
  el('sharing').hidden = !canShare();
  el('share').value = sharesByDefault() ? 'yes' : '';
  el('share-about').textContent = `You can change it for each session. ${OTHERS_SEE} Sessions you have saved already stay as they are, and one that the board saves without a connection is yours alone until you change that. A workout from your watch follows the choice here when it gets to your sessions.`;
  el('page').href = publicPage(user.handle ?? '');
}

el('handle-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const was = currentUser().handle;
  el('handle-save').disabled = true;
  try {
    const now = await updateHandle(el('handle').value);
    el('handle').value = now;
    el('handle-said').textContent = now === was ? 'That is your handle already.' : `Saved. You are @${now} now.`;
  } catch (err) { el('handle-said').textContent = err.message; }
  el('handle-save').disabled = false;
  draw();
});
el('handle').addEventListener('input', () => { el('handle-said').textContent = ''; });

el('share').addEventListener('change', async () => {
  const on = !!el('share').value;
  el('share').disabled = true;
  try {
    await shareByDefault(on);
    el('share-said').textContent = on ? 'Saved. New sessions will be public.' : 'Saved. New sessions will be yours alone.';
  } catch (err) { el('share-said').textContent = `It could not be saved: ${err.message}`; }
  el('share').disabled = false;
  draw();
});

el('sign-in').addEventListener('click', async () => {
  try { await beginGoogleSignIn(location.href); }
  catch (e) { el('sign-in-said').textContent = `Sign-in could not start: ${e.message}`; }
});
el('sign-out').addEventListener('click', signOut);
// --- a watch -------------------------------------------------------------------

/** The watch that opened this page and waits to be connected. */
const pairing = { code: new URLSearchParams(location.search).get('pair') ?? '', watch: undefined, done: false };
const nameOf = (watch) => watch.name || 'A watch';

function drawPair(why = '', again = false) {
  el('pair').hidden = !pairing.code;
  const signedIn = !!currentUser();
  const { watch, done } = pairing;
  el('signed-out-why').textContent = pairing.code ? 'Sign in first, with the account your sessions are in.' : 'Sign in to see your settings.';
  el('pair-what').textContent = why || (done ? 'Connected. Look at your watch.'
    : !signedIn ? 'Your workouts go to it, and what you do on it is saved to your sessions.'
    : !watch ? 'One moment…'
    : `${nameOf(watch)} asks to be connected to your account. Does it show this number? If it doesn't, or you didn't ask for this, press Not now.`);
  const ask = signedIn && !!watch && !done && (!why || again);
  for (const id of ['pair-check', 'pair-yes', 'pair-no']) el(id).hidden = !ask;
  el('pair-check').textContent = watch?.check ?? '';
}

/** The code is used once. Out of the address, a reload doesn't ask for it again. */
const forget = () => history.replaceState(null, '', location.pathname);

async function lookForPair() {
  drawPair();
  if (!pairing.code || !currentUser() || pairing.watch) return;
  try { pairing.watch = await waitingWatch(pairing.code); }
  catch (e) { drawPair(e.status === 404 ? `${e.message} Start again on the watch.` : `The watch could not be looked up: ${e.message}`); return; }
  drawPair();
}

el('pair-yes').addEventListener('click', async () => {
  el('pair-yes').disabled = true;
  try {
    await connectWatch(pairing.code);
    pairing.done = true;
    forget();
    drawPair();
    drawWatches();
  } catch (e) { drawPair(`It could not be connected: ${e.message}`, e.status !== 404); }
  el('pair-yes').disabled = false;
});
el('pair-no').addEventListener('click', () => { pairing.code = ''; forget(); drawPair(); });

const day = (date) => new Date(date.replace(' ', 'T')).toLocaleDateString([], { dateStyle: 'medium' });

/** One row of a list in this section: what it says, and its buttons, `[label, what it is about, what it does]`. */
function row(name, detail, buttons) {
  const item = document.createElement('li');
  const says = document.createElement('span');
  says.textContent = name;
  if (detail) says.append(Object.assign(document.createElement('small'), { textContent: detail }));
  item.append(says, ...buttons.map(([label, about, act]) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
    button.setAttribute('aria-label', `${label}: ${about}`);
    button.onclick = async () => {
      button.disabled = true;
      try { el('watch-said').textContent = await act() ?? ''; }
      catch (e) { el('watch-said').textContent = `That didn't work: ${e.message}`; }
      await drawWatches();
      button.disabled = false;
    };
    return button;
  }));
  return item;
}

const watchRow = (watch) => row(`${nameOf(watch)}, connected ${day(watch.created)}${watch.seen ? `, last here ${day(watch.seen)}` : ''}`, '', [
  ['Disconnect', nameOf(watch), async () => {
    if (confirm(`Disconnect ${nameOf(watch)}? It gets no more workouts, and what you do on it is not saved here by itself. Your sessions stay.`)) await removeWatch(watch.id);
  }],
]);

/** The first movements of what was sent, with the weights it has there. */
function movementsOf(sent) {
  let plan;
  try { plan = JSON.parse(sent.plan); } catch { return ''; }
  const all = [...new Set((plan.cues ?? []).filter((c) => !c.rest).map((c) => c.label))];
  return `${all.slice(0, 3).join(', ')}${all.length > 3 ? ' and more' : ''}`;
}

/** `newer` is how many that aren't kept were sent after it: with ten, the server lets it go as soon as it isn't kept. */
const sentRow = (sent, newer) => row(sent.title, movementsOf(sent), [
  [sent.keep ? "Don't keep" : 'Keep', sent.title, async () => {
    const goes = sent.keep && newer >= 10;
    if (goes && !confirm(`Take ${sent.title} off your watch? Ten newer ones were sent since, so it goes now, with the weights it was sent with.`)) return '';
    await keepOnWatch(sent.id, !sent.keep);
    if (!sent.keep) return `${sent.title} stays on your watch now.`;
    return goes ? `${sent.title} is off your watch.` : `${sent.title} isn't kept any more. It goes once ten newer ones are sent.`;
  }],
  ['Remove', sent.title, async () => { await removeSent(sent.id); return `${sent.title} is off your watch.`; }],
]);

let drawnWatches = false;

async function drawWatches() {
  const owner = currentUser()?.id;
  let [all, sent] = [[], []];
  if (owner) try { [all, sent] = await Promise.all([listWatches(), listSent()]); } catch { return; }
  if (owner !== currentUser()?.id) return;
  el('watches').hidden = !all.length && !sent.length;
  // Not to somebody who came here from the app on the watch.
  el('no-watch').hidden = !WATCH_APP || !owner || !!pairing.code || !el('watches').hidden;
  el('watch-list').replaceChildren(...all.map(watchRow));
  const kept = sent.filter((w) => w.keep).sort((a, b) => a.title.localeCompare(b.title));
  const others = sent.filter((w) => !w.keep);
  el('kept-list').replaceChildren(...kept.map((w) => sentRow(w, others.filter((o) => o.created > w.created).length)));
  el('kept-none').hidden = kept.length > 0;
  el('sent-list').replaceChildren(...others.map((w) => sentRow(w, 0)));
  // A link to this part comes before there is one to go to.
  if (!drawnWatches && owner && location.hash === '#watches') el('watches').scrollIntoView();
  drawnWatches ||= !!owner;
}

el('get-app').href = WATCH_APP;
el('no-watch-which').textContent = WATCH_APP_FOR;

function drawAll() { draw(); drawWatches(); }
addEventListener('wdl-auth-change', () => { pairing.watch = undefined; drawAll(); lookForPair(); });

draw();
refreshAuth().then(() => { drawAll(); lookForPair(); });
drawPair();
