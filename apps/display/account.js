/**
 * The session on the board, saved to the account.
 *
 * One button, which says what it would do: sign in first, save, or save what has
 * changed since. Signing in leaves the page, so the wish to save goes into the
 * session kept on this device and is granted on the way back.
 */
import { beginGoogleSignIn, canShare, currentUser, findSession, refreshAuth, sharesByDefault, shareSession } from '../shared/pocketbase.js';
import { sessionStore } from '../shared/session-store.js';
import { sendSession, sharePick, textForOthers } from '../shared/share.js';
import { fromWatch } from './watch.js';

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
  let saved;         // `{ owner, source }`, as it was last saved. `told`: another version, that was only told of
  let want = false;  // to be saved as soon as someone is signed in
  let busy = false;
  let known = [];    // the texts of this session that were sent from here, or put here to go on with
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

  /**
   * There is another version of this session, in the account or waiting to go there, with
   * something in it that is not here: a watch can send one again after it was given its
   * weights. Saving over that takes a second press, and not the second half of a double one.
   * It isn't kept on this device: the line that tells of it is gone after a reload, so then
   * it is told again.
   */
  function another(there, owner) {
    saved = { owner, source: there.source, told: there.source !== session().source };
    say(isSaved() ? '' : 'There is another version of this session, saved before. Saving the changes replaces it.');
    keep();
    busy = true;
    setTimeout(() => { busy = false; draw(); }, 1000);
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
    const over = [...known, ...(saved?.owner === owner ? [saved.source] : [])];
    known = [...new Set([...known, source])].slice(-20);
    // Reset may put another session on the board meanwhile.
    const here = () => session().id === id;
    try {
      const row = await store.save({ sessionId: id, at, source, ...(fromWatch(id) && { over }) });
      // Unless it was thought better of while it was being saved, or it was sent by a watch and
      // was there already: then it may have been made private since.
      const still = show && !row.had && (!here() || pick.on);
      if (here()) saved = { owner, source };
      if (show && row.had && here()) say('It was in your account already, so who can see it stays as it was.');
      if (still) {
        draw();
        await shareSession(row.id, textForOthers).then(
          () => here() && say('Everyone can see it now.'),
          (e) => say(`It is saved, but making it public may not have worked. Your sessions page says who can see it. (${e.message})`),
        );
      }
    } catch (e) {
      if (e.there && here()) { another(e.there, owner); draw(); return; }
      say(e.there ? 'The session you saved was not saved: there is another version of it, saved before. Bring it back to choose.'
        : !e.kept ? 'It could not be saved, and this browser will not keep it either. Save it as a file.'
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
    const { sent, failed } = await store.flush();
    // Of a session from a watch, what waited may be a version that this board never had.
    const here = (e) => e.sessionId === session().id
      && (!fromWatch(e.sessionId) || [session().source, ...known].includes(e.source));
    const other = failed.find((f) => f.error.there && here(f.entry));
    if (other && before === saves) another(other.error.there, other.entry.owner);
    const now = sent.find(here);
    if (now && before === saves) { saved = { owner: now.owner, source: now.source }; say(''); keep(); }
    draw();
  }
  addEventListener('online', flush);
  addEventListener('wdl-auth-change', draw);
  // What new sessions start as may have been changed on another device.
  if (currentUser()) refreshAuth().then(draw);

  const dump = () => ({
    want,
    ...(!saved?.told && { saved }),
    ...(known.length && { known }),
    ...(pick.choice && saved?.owner !== pick.choice.by && { share: pick.choice }),
  });

  return {
    draw,
    flush,
    /** What waits on this device of the session on the board to be saved, for `restore`, with its text as `source`. */
    waits() {
      const it = store.waiting().find((e) => e.sessionId === session().id);
      return it && { ...dump(), known: [...known, it.source], source: it.source };
    },
    /** Leave what waits unsent. */
    drop: (id) => store.drop(id),
    /** What the account has of the session `id`, in the same way, or nothing. */
    async find(id) {
      if (!currentUser()) return undefined;
      const before = saves;
      // A sign-in that ran out reads as an account with nothing in it, so ask first.
      await refreshAuth();
      const owner = currentUser()?.id;
      if (!owner) return undefined;
      const row = await findSession(id);
      // Saved from here meanwhile, so this is about what was before.
      if (before !== saves) return undefined;
      if (row) return { ...dump(), saved: { owner, source: row.source }, source: row.source };
      // Deleted since it was saved from here.
      if (session().id === id && mine()) { saved = undefined; draw(); keep(); }
      return undefined;
    },
    dump,
    restore(kept) {
      saved = kept?.saved;
      known = kept?.known ?? [];
      want = false;
      pick.set(false);
      if (kept?.share) pick.choose(kept.share);
      draw();
    },
    clear() { saved = undefined; known = []; want = false; pick.set(false); },
    /** Back from the sign-in with the browser's Back, so it isn't wanted any more. */
    unwant() { if (want) { want = false; keep(); } },
    /** Back from signing in: `wanted` is what was asked for before leaving, as `dump` put it. Says whether it was. */
    resume(wanted) {
      if (!wanted) return false;
      if (currentUser()) save(); else { say('You are not signed in, so it is not saved yet.'); keep(); }
      return true;
    },
  };
}
