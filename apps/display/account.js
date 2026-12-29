/**
 * The session on the board, saved to the account.
 *
 * One button, which says what it would do: sign in first, save, or save what has
 * changed since. Signing in leaves the page, so the wish to save goes into the
 * session kept on this device and is granted on the way back.
 */
import { beginGoogleSignIn, canShare, currentUser, refreshAuth, sharesByDefault, shareSession } from '../shared/pocketbase.js';
import { sessionStore } from '../shared/session-store.js';
import { sendSession, sharePick, textForOthers } from '../shared/share.js';

/**
 *   button, link  the button, and the way to the saved sessions once there is one
 *   share         where who can see it is chosen, for an account that can share, until it
 *                 is saved. After that it is changed on the sessions page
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
  let saves = 0;     // how often it was pressed, so an older answer can be told from a newer
  const pick = sharePick(share, () => { keep(); draw(); });

  const mine = () => !!saved && saved.owner === currentUser()?.id;
  const isSaved = () => mine() && saved.source === session().source;
  const asksWho = () => canShare() && !mine();
  const asIs = () => { if (currentUser() && !pick.touched) pick.set(sharesByDefault()); };

  function draw() {
    const { ready } = session();
    asIs();
    pick.show(ready && asksWho());
    const done = isSaved();
    button.hidden = !ready;
    button.disabled = busy || done;
    button.textContent = !currentUser() ? 'Sign in to save it'
      : busy ? 'Saving…'
      : done ? 'Saved to your account'
      : mine() ? 'Save the changes'
      // The choice is further up the panel, where a phone may not show it.
      : asksWho() && pick.on ? 'Save and make public' : 'Save to your account';
    link.hidden = !ready || !done;
  }

  async function save() {
    const { id, at, source } = session();
    const owner = currentUser().id;
    busy = true;
    want = false;
    saves++;
    say('');
    draw();
    const show = asksWho() && pick.on;
    // Reset may put another session on the board meanwhile.
    const here = () => session().id === id;
    try {
      const row = await store.save({ sessionId: id, at, source });
      // Unless it was thought better of while it was being saved.
      const still = show && (!here() || pick.on);
      if (here()) saved = { owner, source };
      if (still) {
        draw();
        await shareSession(row.id, textForOthers).then(
          () => here() && say('Everyone can see it now.'),
          (e) => say(`It is saved, but making it public may not have worked. Your sessions page says who can see it. (${e.message})`),
        );
      }
    } catch (e) {
      say(!e.kept ? 'It could not be saved, and this browser will not keep it either. Save it as a file.'
        : e.auth === 'expired' || e.auth === 'signed-out' ? 'Your sign-in has run out. The session is kept on this device: sign in to save it.'
        : `It could not be saved just now. It is kept on this device and will be sent when you open the board again.${show ? ' Only you will see it, until you make it public on your sessions page.' : ''} (${e.message})`);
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
    const before = saves;
    const { sent } = await store.flush();
    const now = sent.find((e) => e.sessionId === session().id);
    if (now && before === saves) { saved = { owner: now.owner, source: now.source }; say(''); keep(); }
    draw();
  }
  addEventListener('online', flush);
  addEventListener('wdl-auth-change', draw);
  // What new sessions start as may have been changed on another device.
  if (currentUser()) refreshAuth().then(draw);
  // Back from the sign-in without signing in: the wish to save went with it.
  addEventListener('pageshow', (e) => { if (e.persisted && want) { want = false; keep(); } });

  return {
    draw,
    flush,
    dump: () => ({ saved, want, ...(pick.choice && saved?.owner !== pick.choice.by && { share: pick.choice }) }),
    restore(kept) {
      saved = kept?.saved;
      want = false;
      pick.set(false);
      if (kept?.share) pick.choose(kept.share);
      draw();
    },
    clear() { saved = undefined; want = false; pick.set(false); },
    /** Back from signing in: `wanted` is what was asked for before leaving, as `dump` put it. Says whether it was. */
    resume(wanted) {
      if (!wanted) return false;
      if (currentUser()) save(); else { say('You are not signed in, so it is not saved yet.'); keep(); }
      return true;
    },
  };
}
