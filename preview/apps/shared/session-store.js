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
 * What waits says nothing about who can see it, and a new session starts out private.
 * By the time it is sent its owner may have made it private, or deleted it, from
 * anywhere, so showing one to everyone is a press of its own (DEC-065).
 */

const WAITING = 'wdl.sessions.waiting';

/**
 *   send(entry, { again })   saves `{ sessionId, at, source }`, `saveSession` in
 *                 pocketbase.js. `again` is that nobody pressed anything: it had been waiting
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

  const is = (a) => (b) => same(a, b) && a.source === b.source;
  // Unless it was changed while this was on its way, and there is more to send.
  const takeOff = (entry) => { const it = is(entry); write(read().filter((e) => !it(e))); };

  async function deliver(entry, again) {
    const { owner, ...session } = entry;
    try {
      const saved = await send(session, { again });
      takeOff(entry);
      return saved;
    } catch (e) {
      if (e.deleted) takeOff(entry);
      throw e;
    }
  }

  return {
    waiting,
    /**
     * Save a session. Throws what went wrong, with `kept` on it: whether the
     * session is on this device to be sent later. A browser may refuse storage.
     *
     * `over` in it is every text of this session that the page has shown or sent (see
     * `saveSession`). Where another one waits here or is in the account, this throws with
     * that one as `there`, and nothing has changed, neither here nor there.
     */
    async save(session) {
      const entry = { owner: user(), ...session };
      const before = entry.over && read().find((e) => same(e, entry));
      if (before) {
        if (![entry.source, ...entry.over].includes(before.source)) {
          throw Object.assign(new Error('another version of this session waits to be saved'), { there: before, kept: true });
        }
        // It may have got there, with only the answer lost, and what it was to replace is known too.
        entry.over = [...new Set([...entry.over, before.source, ...(before.over ?? [])])];
      }
      const kept = write([...read().filter((e) => !same(e, entry)), entry]);
      try { return await deliver(entry, false); }
      catch (e) {
        if (e.there) { takeOff(entry); if (before && !read().some((x) => same(x, entry))) write([...read(), before]); }
        throw Object.assign(e, { kept });
      }
    },
    /** Send what waits for this account. Never throws; says what went and what did not. */
    async flush() {
      const out = { sent: [], failed: [] };
      for (const entry of waiting()) {
        // Saved anew or dropped, or its owner signed out, while the ones before it were on their way.
        if (!waiting().some(is(entry))) continue;
        try { await deliver(entry, true); out.sent.push(entry); }
        catch (error) { if (!error.deleted) out.failed.push({ entry, error }); }
      }
      return out;
    },
    /** Take all of this account's off this device, unsent: the account is gone. */
    dropAll() { write(read().filter((e) => e.owner !== user())); },
    /** Take one off this device, unsent. */
    drop(sessionId) { write(read().filter((e) => !(e.owner === user() && e.sessionId === sessionId))); },
  };
}
