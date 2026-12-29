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
 */

const WAITING = 'wdl.sessions.waiting';

/**
 *   send(entry)   saves `{ sessionId, at, source }`, `saveSession` in pocketbase.js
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

  async function deliver(entry) {
    const { owner, ...session } = entry;
    const saved = await send(session);
    // Unless it was changed while this was on its way, and there is more to send.
    write(read().filter((e) => !(same(e, entry) && e.source === entry.source)));
    return saved;
  }

  return {
    waiting,
    /**
     * Save a session. Throws what went wrong, with `kept` on it: whether the
     * session is on this device to be sent later. A browser may refuse storage.
     */
    async save(session) {
      const entry = { owner: user(), ...session };
      // One that waits may have got there, with only the answer lost.
      const before = entry.over && read().find((e) => same(e, entry));
      if (before) entry.over = [...new Set([...entry.over, ...(before.over ?? []), before.source])];
      const kept = write([...read().filter((e) => !same(e, entry)), entry]);
      try { return await deliver(entry); }
      catch (e) { throw Object.assign(e, { kept }); }
    },
    /** Send what waits for this account. Never throws; says what went and what did not. */
    async flush() {
      const out = { sent: [], failed: [] };
      for (const entry of waiting()) {
        try { await deliver(entry); out.sent.push(entry); }
        catch (error) { out.failed.push({ entry, error }); }
      }
      return out;
    },
    /** Take one off this device, unsent. */
    drop(sessionId) { write(read().filter((e) => !(e.owner === user() && e.sessionId === sessionId))); },
  };
}
