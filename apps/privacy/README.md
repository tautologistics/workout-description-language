# Privacy

What WEX keeps about people, for them to read, and for Garmin, whose agreement asks an app that collects
anything for a page like this ([the listing](../../watch/garmin/store/README.md)). A draft of ours that Chris reads, and not legal advice.

- **It says what happens and not what is planned.** Change it in the pull request that changes what it says, with the date.
- **Its address stays.** Garmin's agreement allows a move only with a redirect.
- **Not in the code, so check it on the server when something there changes:** that PocketBase's log keeps five
  days and network addresses (Settings, Logs; five days is its default), and that Google's picture is stored
  (the `users` collection, OAuth2).

| What it says | Where that is |
|---|---|
| Your picture comes from Google | `drawIdentity` in `../builder/builder.js` |
| Kept in the browser | `../display/keep.js`, `../shared/session-store.js`, `../shared/edit-history.js`, `../shared/pocketbase.js` |
| From Google; the last five sign-ins | PocketBase: `apis/record_auth_with_oauth2.go`, `authAlert` in `apis/record_helpers.go` |
| What a watch sends | `said` in `../../watch/garmin/source/Walk.mc`, `watches` and `watch_runs` in `1798800000_create_watches.js` |
| What a public session shows | `forOthers` in `../../packages/core/src/result.ts` (DEC-065) |
| Erased, and hidden | `deleteAccount` and `removeSession` in `../shared/pocketbase.js` (DEC-079); hidden only: DEC-029, and [what is still to do](../../docs/deletion_plan.md) |
| Removing a watch and what was sent to it erases it | `removeWatch`, `removeSent` in `../shared/pocketbase.js` |
| What a report keeps, and who sees it | `1799000000_create_reports.js`, `../../deploy/pocketbase/pb_hooks/lib/reports.js` (DEC-084) |
| Ten sent, 100 waiting | `../../deploy/pocketbase/pb_hooks/lib/watch.js` |
| Backups | `../../deploy/README.md` §9: 30 days, then 365 and 90 |
