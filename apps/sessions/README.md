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
- **`?s=<id>` is one session.** Where the workout was done more than once, every time is set
  side by side: the weights and time for each movement, and each round.
- **Saving goes through [`../shared/session-store.js`](../shared/session-store.js)**, which keeps
  a session on the device until the server has answered. What is still waiting shows in the list
  and is sent when the page opens.
- **Only the owner can read a session.** The rules are in
  `deploy/pocketbase/pb_migrations/1798500000_create_sessions.js`.
