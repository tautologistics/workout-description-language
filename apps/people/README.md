# People

What one person has made public (DEC-065), for anyone, signed in or not.

```bash
make serve
open 'http://localhost:8081/apps/people/?u=<handle>'
```

- **`?u=<handle>` lists their public sessions and `&s=<id>` opens one.** The id is what finds a session,
  so its link outlives a changed handle.
- **There is nothing here to hide.** The server's `public_sessions` has only what the owner's app wrote
  for others: no notes, no time of day, nothing of the account but the handle.
- **A handle nobody has and one that shares nothing read the same.**
- **It is drawn by [`../shared/session-view.js`](../shared/session-view.js)**, like the owner's own page, with the
  look of [`../browse/`](../browse/) and [`../sessions/`](../sessions/).
