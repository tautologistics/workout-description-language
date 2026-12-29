/**
 * Saving a session to the account, without ever being the way one is lost.
 *
 * It is written down on this device first and taken off once the server has
 * answered. So a dropped connection, a server that is down, a sign-in that ran
 * out or a page closed too soon all leave it here, and it is sent again the next
 * time the board or the sessions page opens, signed in as the same person.
 *
 * What waits belongs to the account it was saved from. A shared screen in a gym
 * must not put one person's session in the next one's account.
 *
 * What waits is also old. The session may have been made private or deleted since,
 * from anywhere, so one sent `again` may not show it to everyone or bring it back
 * (DEC-065).
 */

const WAITING = 'wdl.sessions.waiting';

/**
 *   send(session, { sure, again })
 *                 saves `{ sessionId, at, source, share }`, `saveSession` in pocketbase.js.
 *                 `sure` is that who can see it was chosen in this very press, and
 *                 `again` that nobody pressed anything: it had been waiting
 *   user()        the id of the account signed in, or nothing
 *   storage       `localStorage`, or what stands in for it
 */
export function sessionStore({ send, user, storage }) {
  const read = () => { try { return JSON.parse(storage().getItem(WAITING)) ?? []; } catch { return []; } };
  const write = (list) => {
    try {
      if (list.length) storage().setItem(WAITING, JSON.stringify(list)); else storage().removeItem(WAITING);
      return true;
    } catch { return false; }
  };
  const same = (a, b) => a.owner === b.owner && a.sessionId === b.sessionId;
  const waiting = () => read().filter((e) => e.owner === user());

  // All of an entry, or one that differs only in who can see it is taken for this one.
  const is = (a) => { const text = JSON.stringify(a); return (b) => JSON.stringify(b) === text; };
  const takeOff = (entry) => { const it = is(entry); write(read().filter((e) => !it(e))); };

  /** The sends under way, by session. One session is sent once at a time, so an older one can't arrive last. */
  const underWay = new Map();
  async function deliver(entry, how) {
    const { owner, ...session } = entry;
    const key = `${owner} ${entry.sessionId}`;
    while (underWay.has(key)) await underWay.get(key);
    // Saved anew, dropped or signed out while this waited its turn.
    if (how.again && !waiting().some(is(entry))) return undefined;
    let done;
    underWay.set(key, new Promise((r) => { done = r; }));
    try {
      const saved = await send(session, how);
      takeOff(entry);
      return saved;
    } catch (e) {
      if (e.deleted) takeOff(entry);
      throw e;
    } finally { underWay.delete(key); done(); }
  }

  return {
    waiting,
    /**
     * Save a session. Throws what went wrong, with `kept` on it: whether the
     * session is on this device to be sent later. A browser may refuse storage.
     *
     * `sure` is false where `share` is only what new sessions start as. Without
     * `share`, a choice that waits from an earlier try is kept with it.
     */
    async save(session, { sure = session.share !== undefined } = {}) {
      const owner = user();
      const before = read().find((e) => same(e, { owner, sessionId: session.sessionId }));
      const share = session.share ?? before?.share;
      const entry = { owner, ...session, ...(share !== undefined && { share }) };
      const kept = write([...read().filter((e) => !same(e, entry)), entry]);
      try { return await deliver(entry, { sure, again: false }); }
      catch (e) { throw Object.assign(e, { kept }); }
    },
    /** Send what waits for this account. Never throws; says what went, with the `row` it is now, and what did not. */
    async flush() {
      const out = { sent: [], failed: [] };
      for (const entry of waiting()) {
        try {
          const row = await deliver(entry, { sure: false, again: true });
          if (row) out.sent.push({ ...entry, row });
        } catch (error) { if (!error.deleted) out.failed.push({ entry, error }); }
      }
      return out;
    },
    /** Take one off this device, unsent. */
    drop(sessionId) { write(read().filter((e) => !(e.owner === user() && e.sessionId === sessionId))); },
    /** Who can see it was settled some other way, so what waits says nothing about it. */
    settleShare(sessionId) {
      write(read().map((e) => { if (!same(e, { owner: user(), sessionId })) return e; const { share, ...rest } = e; return rest; }));
    },
  };
}
