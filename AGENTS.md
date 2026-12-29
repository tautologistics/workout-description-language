# WDL

## Loading context

This project's durable memory is maintained with the **project-context**
skill, rooted at [docs/context/INDEX.md](docs/context/INDEX.md) rather than
the skill's default `.context/` — this repo already had a well-established
`docs/context/` before adopting the skill, and repointing the many source-code
comments and spec cross-references that name that path outweighed matching
the skill's default location. Invoke the skill at the start of any task that
may read or change durable project knowledge (routing to the right file,
recording a decision, closing a queue item), and otherwise start at
[docs/context/INDEX.md](docs/context/INDEX.md) directly. It is short by
design: the high-level picture, and a table of every other file saying what it
holds and when to load it.

Then load only what the task needs, from that table. Context is split by
*question asked* rather than by topic, so answering "is this already built?"
should not drag in the debts, the lessons and the run commands as well. Two or
three files is normal; all of them is almost never right.

The reflexes worth having, since they are the ones that cost time when missed:

- **Before building anything**, check it is not already built, not settled
  against, and not deliberately declined.
- **Before changing how something is structured**, check the decision is not
  already closed.
- **When something looks wrong**, check it is not a known debt before treating
  it as a discovery.
- **When no task is named**, take the next one off the queue.

If a file turns out not to answer the question, load the next one rather than
guessing — but say which files you read, so a wrong split shows up as a wrong
split rather than as a wrong answer.

## "Launch next task" / "launch next prioritized task"

When Chris says any of **"launch next task"**, **"launch the next task"**,
**"start next task"**, **"launch next prioritized task"** or a close variant,
it is shorthand for this whole sequence — do all of it, in order, without
asking him to repeat the detail:

1. **Land the current work.** Everything committed, merged, and pushed so the
   outcome is live on `origin/main` (this remote routes `git push origin
   <branch>:main` onto `main` directly — confirm the SHA moved with `git
   ls-remote origin main`, don't assume). Regenerate whatever the change
   requires, run the suite, update the owning file(s) in `docs/context/`.
   Nothing half-done is left behind. **Landing on `main` publishes the apps.**
   A push to `main` runs the tests and then puts the static apps on
   `wex.androidempathy.com` with nobody in between (once Chris has switched the
   Action on, [deploy/README.md](deploy/README.md) §11). So land only what is
   ready for visitors; anything else goes on a branch, and so does anything
   Chris asked to see first. **A session does nothing else to prod** — not
   `make deploy`, not `make deploy:db`, not any `*:load` against the live
   PocketBase, not a manual run of the Deploy workflow, with its "database" box
   ticked or not — even as the closing step of finished work. It runs those only
   when Chris says so in that session, in as many words. **A yes to a merge is not
   a yes to the database step**, and one yes is one run. If GitHub asks for a
   review before the run, that is Chris's to give, never a session's.
   A push does **not** apply migrations or hooks: when the apps need one, land it
   first in a pull request of its own, tell Chris that it waits, and merge the apps
   once it is applied. See
   [docs/context/topics/running-it.md](docs/context/topics/running-it.md)
   "## Hosting / deployment".
2. **Pick the top-prioritized next task.** Read
   [docs/context/tasks/current.md](docs/context/tasks/current.md) first and take
   its highest-priority open item. If every numbered item is closed, fall back
   to a self-contained defect from
   [docs/context/topics/known-debts.md](docs/context/topics/known-debts.md) or
   one found by driving the builder/board
   ([docs/context/topics/builder-ux.md](docs/context/topics/builder-ux.md)).
3. **Start a new session on it.** Spawn a background-task chip
   (`mcp__ccd_session__spawn_task`) whose prompt is fully self-contained the way
   these task prompts always are — context to read, the situation, the job, how
   to land it, how to update `docs/context/`, and a closing "when done" step
   that tells that session to do this same sequence again. The chain continues
   on its own.

This supersedes nothing else; it is the standing meaning of the phrase.

## Opening a pull request

Chris's rule, 2026-12-29: **the session that opens a pull request gets it reviewed, then acts on
the review.** Nothing on GitHub does this.

1. As soon as the pull request is open, start one fresh subagent on it, not a fork of the session,
   and not told what you think of the work. Its brief is
   [docs/pull_request_review.md](docs/pull_request_review.md): pass it that path, the pull request's
   number and the branch.
2. When it is done, go through every point and check it in the code. Fix what is real, in one push.
   Leave what is wrong or not worth it, and know why.
3. Tell Chris what the review found and what you did about each point, small ones included. "Nothing
   to fix" is worth saying too. An important point that is still open means the pull request isn't
   ready to merge, so say that first.

If you can't start a subagent, say so. Reading your own work again is not the review.

**When to review again** *(a suggestion, not Chris's rule):* once more, and only of what changed since,
if the fixes for an important point were more than a few lines or a later push adds behavior the first
review didn't see. Not for a merge of `main`, wording, or small fixes. A second reviewer also gets the
last commit reviewed and the points you left on purpose, with the reason, so it doesn't start over.

## Two things that are never in doubt

- The at-rest format must read on a whiteboard. That is a hard constraint, not a
  preference.
- When something lands, update the file in `docs/context/` that owns the fact,
  and record corrections rather than editing history — the wrong turns are the
  expensive knowledge. [docs/context/INDEX.md](docs/context/INDEX.md) says
  which file owns what.
