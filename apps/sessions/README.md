# Sessions

What you have done: the sessions saved to your account from the board (DEC-051).

```bash
make serve
open http://localhost:8081/apps/sessions/
```

- **A row is a `.wdlr`**, the same text the board saves to a file, and the page reads it with
  the core. Which sessions are the same workout and how they compare is
  [`../shared/session-model.js`](../shared/session-model.js), with no DOM, tested by
  `packages/core/test/sessions.test.ts`.
- **The newest is first,** by when a session began, not when it was saved. `?sort=oldest` turns the
  list round.
- **`?s=<id>` is one session.** Where the workout was done more than once, every time is set
  side by side: the weights and time for each movement, and each round.
- **`?s=<id>&edit` corrects one**, with the board's own result panel
  ([`../display/record-panel.js`](../display/record-panel.js)) over the saved record. The markup
  and the behavior are the panel's; how it looks here is `sessions.css`. A board on this device
  that still has the session is told (`keep.correct`). A time that several movements share can be
  split there by an estimate (DEC-085), which the comparison over time calls *about*. A round can be marked as done
  out of order (DEC-086). Taken off one that was saved with it, the mark goes and the shared time stays, since the
  single ones were never saved.
- **It links to the workout** where the session holds an id, after looking it up: the browse page
  if it is listed there, else the board. One that can't be opened is named, with the reason.
- **Both movement lists are loaded** (`session-view.js`), because a weight can be under a name that only the merged
  one has.
- **Saving goes through [`../shared/session-store.js`](../shared/session-store.js)**, which keeps
  a session on the device until the server has answered. What is still waiting shows in the list
  and is sent when the page opens.
- **Only the owner can read a session.** The rules are in
  `deploy/pocketbase/pb_migrations/1798500000_create_sessions.js`. One made public is read by others
  through a view that has what `../shared/share.js` wrote for them (DEC-065), on the
  [people page](../people/README.md).
- **How a session is drawn is [`../shared/session-view.js`](../shared/session-view.js)**, for this page and
  that one.
