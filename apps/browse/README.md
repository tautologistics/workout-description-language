# Browse

The public library, readable without an account. `/` sends whoever has used the apps
here, and shows everyone else the [front page](../home/README.md).

```bash
make serve
open http://localhost:8081/apps/browse/
```

- **The workout as written leads each card.** That text is what the format is
  for. The page opens without the core: the grammar and the registry are about a
  hundred times the size of the library's text.
- **Send to watch** is on a workout's page for whoever is signed in. It loads the core and the grammar
  on the press ([`send.js`](send.js)), and asks which division, where there are any.
- **The text is colored by what each part is** (DEC-073), from
  [`../shared/workout-parts.js`](../shared/workout-parts.js), which works that out without the core.
- **What a view holds** is in [`../shared/browse-model.js`](../shared/browse-model.js),
  with no DOM, and is tested by `packages/core/test/browse.test.ts`.
- **The address is the view:** `?q=` a search, `?lib=` libraries, `?sort=` an order
  (`SORTS` in `browse-model.js`; by title where it says nothing), `?w=` one workout. So
  `?lib=breakfast-club&sort=newest` is a bookmark. Typing replaces the history entry, opening a workout adds one.
- **Only the library accounts' workouts show** ([`../shared/libraries.js`](../shared/libraries.js)).
  Anyone signed in can make a workout public, and nobody has approved those.

- **Who has done a workout** is a line on its page: how many public sessions and people, and a link to
  them ([`../people/`](../people/), DEC-070). It is asked for when the page opens.

What comes next, and why there is no time or equipment filter:
[docs/browse_page_plan.md](../../docs/browse_page_plan.md).
