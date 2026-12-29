/**
 * The session on the board, saved to the account.
 *
 * One button, which says what it would do: sign in first, save, or save what has
 * changed since. Signing in leaves the page, so the wish to save goes into the
 * session kept on this device and is granted on the way back.
 */
import { beginGoogleSignIn, canShare, currentUser, refreshAuth, sharesByDefault } from '../shared/pocketbase.js';
import { sessionStore } from '../shared/session-store.js';
import { sendSession, sharePick } from '../shared/share.js';

/**
 *   button, link  the button, and the way to the saved sessions once there is one
 *   share         where who can see it is chosen, for an account that can share
 *   say(text)     one line beside them
 *   session()     `{ id, at, source, ready }` for what is on the board, `ready`
 *                 when it is over or held and can be read
 *   keep()        write the board down on this device; false where that is refused
 */
export function account({ button, link, share, say, session, keep }) {
  const store = sessionStore({ send: sendSession, user: () => currentUser()?.id, storage: () => localStorage });
  let saved;         // `{ owner, source }`, as it was last saved
  let want = false;  // to be saved as soon as someone is signed in
  let busy = false;
  const pick = sharePick(share, () => { keep(); draw(); });

  const mine = () => !!saved && saved.owner === currentUser()?.id;
  const isSaved = () => mine() && saved.source === session().source && (!canShare() || pick.on === !!saved.open);
  /** Until it is chosen here: what the server has, and before that what new ones start as. */
  const asIs = () => { if (currentUser() && !pick.touched) pick.set(mine() ? !!saved.open : sharesByDefault()); };

  function draw() {
    const { ready } = session();
    asIs();
    pick.show(ready && canShare());
    const done = isSaved();
    button.hidden = !ready;
    button.disabled = busy || done;
    button.textContent = !currentUser() ? 'Sign in to save it'
      : busy ? 'Saving…'
      : done ? (saved.open ? 'Saved and public' : 'Saved to your account')
      // The choice is further up the panel, where a phone may not show it.
      : canShare() && pick.on && !(mine() && saved.open) ? 'Save and make public'
      : mine() ? 'Save the changes' : 'Save to your account';
    link.hidden = !ready || !done;
  }

  async function save() {
    const { id, at, source } = session();
    const owner = currentUser().id;
    busy = true;
    say('');
    draw();
    try {
      // A new one goes as the choice reads, whoever made it. One saved before keeps what
      // the server has unless it was chosen here: it may have been changed elsewhere.
      const chosen = pick.on;
      const sure = pick.touched;
      const row = await store.save({ sessionId: id, at, source, ...(canShare() && (sure || !mine()) && { share: chosen }) }, { sure });
      // Reset may have put another session on the board meanwhile.
      if (session().id === id) { saved = { owner, source, open: !!row.shared }; if (pick.on === chosen) pick.set(saved.open); }
    } catch (e) {
      say(!e.kept ? 'It could not be saved, and this browser will not keep it either. Save it as a file.'
        : e.auth === 'expired' || e.auth === 'signed-out' ? 'Your sign-in has run out. The session is kept on this device: sign in to save it.'
        : `It could not be saved just now. It is kept on this device and will be sent when you open the board again. (${e.message})`);
    }
    busy = false;
    draw();
    keep();
  }

  async function signIn() {
    want = true;
    if (!keep()) {
      want = false;
      say('This browser will not keep the session while you sign in. Save it as a file first.');
      return;
    }
    try { await beginGoogleSignIn(location.href); }
    catch (e) { want = false; keep(); say(`Sign-in could not start: ${e.message}`); }
  }

  button.onclick = () => (currentUser() ? save() : signIn());

  /** Send what an earlier try left on this device. */
  async function flush() {
    if (!currentUser() || busy) return;
    const { sent } = await store.flush();
    const now = sent.find((e) => e.sessionId === session().id);
    if (now) { saved = { owner: now.owner, source: now.source, open: !!now.row.shared }; say(''); keep(); }
    draw();
  }
  addEventListener('online', flush);
  addEventListener('wdl-auth-change', draw);
  // What new sessions start as may have been changed on another device.
  if (currentUser()) refreshAuth().then(draw);

  return {
    draw,
    flush,
    dump: () => ({ saved, want, ...(pick.choice && { share: pick.choice }) }),
    restore(kept) {
      ({ saved, want = false } = kept ?? {});
      pick.set(false);
      if (kept?.share) pick.choose(kept.share);
      draw();
    },
    clear() { saved = undefined; want = false; pick.set(false); },
    /** Back from signing in: what was asked for before leaving. Says whether it was. */
    resume() {
      if (!want) return false;
      want = false;
      if (currentUser()) save(); else { say('You are not signed in, so it is not saved yet.'); keep(); }
      return true;
    },
  };
}
