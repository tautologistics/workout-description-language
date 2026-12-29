# People

What people have made public, for anyone, signed in or not: one person's sessions (DEC-065), or
everyone's of one workout (DEC-070).

```bash
make serve
open 'http://localhost:8081/apps/people/?u=<handle>'
open 'http://localhost:8081/apps/people/?w=crossfit:fran'
```

- **`?u=<handle>` lists their public sessions and `&s=<id>` opens one.** The id is what finds a session,
  so its link outlives a changed handle.
- **`?w=<workout>` lists everyone's sessions of a workout,** by its ID, newest day first. The workout's page
  under Browse links here. One without a public session, one that is private and one that never was read the same,
  but for the way to a workout that can be opened.
- **There is nothing here to hide.** The server's `public_sessions` has only what the owner's app wrote
  for others: no notes, no time of day, nothing of the account but the handle.
- **A handle nobody has and one that shares nothing read the same.**
- **It is drawn by [`../shared/session-view.js`](../shared/session-view.js)**, like the owner's own page, with the
  look of [`../browse/`](../browse/) and [`../sessions/`](../sessions/).
