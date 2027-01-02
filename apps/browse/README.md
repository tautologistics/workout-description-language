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
- **It opens on one org and every type** (DEC-091): `START` in `browse-model.js`, one line to change. The org and the type are a pill each, which opens its list, where
  any number can be checked and none checked is all of them. A search
  looks in every org until one is chosen. All of them (`?lib=all`) are shown as a few from each, until somebody asks for anything more.
- **The best known come first:** `first` in [`../shared/libraries.js`](../shared/libraries.js), in that order, and then the rest by title.
- **The filters** are by org, type, a movement it has and one it leaves out (DEC-087). The last three go by facts that are
  stored beside each workout ([`../shared/facts.js`](../shared/facts.js)), and are hidden until most workouts have some. A movement stands for
  every one with its words in the name, so *Burpee* is also the weighted burpee; *Without Run* keeps a line that says `Run or Row`.
- **The address is the view:** `?q=` a search, `?lib=` orgs, `?format=` types (`all` for every one), `?has=` and `?without=` movements, `?sort=` an order
  (`SORTS` in `browse-model.js`; the best known first where it says nothing), `?w=` one workout. So
  `?lib=breakfast-club&sort=newest` is a bookmark. Typing replaces the history entry, opening a workout adds one.
- **Only the library accounts' workouts show** ([`../shared/libraries.js`](../shared/libraries.js)).
  Anyone signed in can make a workout public, and nobody has approved those.
- **Any workout opens by its link** (DEC-094), by its ID or its record's: your own, and one that somebody shared
  with you. It is fetched by itself, and says whose it is and who can open it. Yours has *Edit* in place of *Edit a copy*.

- **Who has done a workout** is a line on its page: how many public sessions and people, and a link to
  them ([`../people/`](../people/), DEC-070). It is asked for when the page opens.

What comes next, and why there is no time or equipment filter:
[docs/browse_page_plan.md](../../docs/browse_page_plan.md).
