# When somebody deletes something: a plan

*Written 2026-12-30. Chris the same day: "Build it", about the first version, which is built (DEC-079). The second part
waits for Chris.* It came up with [the watch app's listing](../watch/garmin/store/README.md). Garmin's agreement asks for
it, and [the privacy page](../apps/privacy/index.html) says what happens now.

## What happened before the first version

| Deleted | What the person sees | What the server still has |
|---|---|---|
| A session, workout, movement set or goal | It is gone, a public one for everybody | All of it, with the date it was deleted, for good (DEC-029) |
| A watch, or a workout that was sent to it | It is gone | Nothing |
| An account | There is no way to do it | Everything |

**Why they are only hidden.** Hiding was chosen for the movement list, where a lost entry can't be told from a bug
(DEC-029), and the other lists took it over. That decision left erasing for later, as "a separate future task".
A session has a second reason: a phone that was offline when it was deleted may still have it waiting, and would
save it again (DEC-065). The server turns that away because it still has the deleted row.
**Only its number and its owner are needed for that,** not what is in it.

## What Garmin's agreement asks

Exhibit A, I.d, of the [agreement](https://developer.garmin.com/downloads/connect-iq/sdks/agreement.html) of August 6, 2024:

> you or your Application may not: [...] (ii) retain any user data collected through the Application or from Garmin after a user has revoked consent or asked you to delete such data

"Application" is defined as software made with Garmin's developer kit, so the watch app. By its words the clause covers
what came **through the watch app**: a session done on the watch, the watch's name, what waits to become a session. It
doesn't name what was typed on the website. I.b adds that data isn't kept "for longer than needed for the reasonable
operation of your Application". Backups aren't mentioned in either. *This is a reading and not legal advice.*

**One rule for everything is simpler, and fairer:** nobody expects that deleting works for a session from the watch and
not for one from the phone. Garmin's page on [publishing](https://developer.garmin.com/connect-iq/core-topics/publishing-to-the-store/)
points to Europe's rules too, with the "ability for a user to erase their presence entirely within your product".

## What to do

| Deleted | At once | Later |
|---|---|---|
| A session | What is in it: the times, weights, notes, and what others saw. Its number, which says when it began, its owner, and when it was saved and deleted stay. | Those go with the account. |
| A workout, movement set or goal | Gone from every page, as now | Erased after 30 days, in case it was a mistake |
| A watch, or what was sent to it | Erased, as now | |
| An account | The account and everything in it: workouts, sets, goals, sessions and watches, public ones too | |

- **Public workouts go with the account.** Copies that others made are theirs and stay. So do other people's public
  sessions of it, which have the workout's text in them. A link to the workout says that it can't be found.
- **What belongs to an organization stays.** The library's workouts are the organization's, also those an admin added
  (DEC-059), and an account that is deleted owns none of them. An organization's own account can't be deleted in the
  apps, because nobody signs in to it.
- **The handle is free afterwards.** Somebody else can take it, and then links to the old page and workouts could show
  theirs. That is so for a changed handle today. Keeping a used handle blocked means keeping the handle.
- **A phone that still has a session waiting** loses it with the account: the server doesn't know the owner any more.
- **On the watch,** the app forgets the sent workouts the next time it asks, as after Disconnect. Workouts done and
  not handed over stay on the watch.

### Backups

An erased thing is still in the backups made before: 30 days on the server, 365 and then 90 more days in the encrypted
copies at Wasabi and Backblaze, and as long as they are kept on Chris's Mac. Nobody can take one person out of an
encrypted backup. What helps:

- **After a restore, erase again.** A restore would bring deleted accounts back. The server keeps a list of the numbers
  of deleted accounts, with nothing else in it, and the steps for a restore get one more.
- **Shorter is possible.** 90 days in place of 365 would be easier to explain on the privacy page. It is a setting at
  each service. The year was chosen because "damage can take months to be noticed".

## In what order

1. **The first version is small and needs no database step.** *Built 2026-12-30.*
   - *Delete my account* in the settings, which asks twice and says what goes. The server allows it already
     (`users.deleteRule`), and everything an account owns goes with it.
   - Deleting a session empties it in the same request that hides it. The server wants a text and a start time in every
     session, so the text becomes a dash and the start time that of the deletion. When it was saved can't be changed.

   *Tried on a PocketBase 0.40.1 with this repository's migrations and hooks:* after deleting an account its workouts,
   hidden ones too, its sessions, watch, sent workouts and waiting ones were gone, and the watch's token was refused.
   An emptied session still turned away the same one sent again.
2. **Then the rest, with a database step:** a job on the server, once a night, that erases what was hidden for 30 days
   and empties the sessions that were deleted before version 1. It is a hook and changes no collection. Going back
   can't bring back what it erased, so it runs once by hand first and only says what it would erase.
   With it comes the list of deleted accounts for a restore.
3. **The privacy page changes with each,** in the same pull request.

Until the second part, Chris erases by hand what somebody wants gone and is only hidden, in PocketBase's admin page.

**Before the app goes to Garmin:** the first version covers what the clause asks for sessions from then on, the job for
those deleted before. Doing it by hand on request meets the words too, as long as somebody reads the mail.

## What Chris decides

1. Whether to build the second part.
2. 30 days for the rest: longer, shorter, or at once.
3. Whether the encrypted backups stay at a year.
