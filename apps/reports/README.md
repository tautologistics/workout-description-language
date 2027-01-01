# Reports

What people reported, for an admin (DEC-084). The email about a report links here, and so do an admin's settings.

```bash
make serve
open http://localhost:8081/apps/reports/
```

- **A card is one workout or session,** with how many people reported it, who, why and when, and its text. The newest
  report is first.
- **Hide it** takes it from everyone but its owner, by its link too. **Leave it** closes the reports. The next report
  brings it back, from the same person too: it may have been changed since. **Block** does for everything a person shares, later
  things included. A library or an admin can't be blocked.
- **Hidden and Blocked** are below, each with the way back.
- **What is private or deleted isn't here.** It comes back with its reports when it is shared again.
- **Who reported is on this page alone.** Whoever shared it is told that it is hidden, in the builder, on the sessions
  page or in the settings, and not who reported it.
- **The server decides who sees this:** [`wdl_reports.pb.js`](../../deploy/pocketbase/pb_hooks/wdl_reports.pb.js). The
  dialog others report with is [`../shared/report.js`](../shared/report.js).
