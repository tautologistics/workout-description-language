# Front page

What opens at `/` on the site, for somebody who has never seen it. `scripts/deploy-web.mjs` puts a copy
of `index.html` at the root, so everything in it is addressed from there. On the dev server it is at
`/apps/home/`.

- `examples.js`: the workouts its buttons run and its pictures show.
- `img/`: made by `scripts/home-shots.mjs`, from the real apps. Take them again when the board, the
  builder or the sessions page changes its looks. `icon.svg` is by hand.
- **The product's name** is only in `index.html`: the title, two `og:` tags, the header and the footer.
- **A claim on this page is something that works in the apps today.** Change it when they change.

Who sees it and who goes on to Browse: [DEC-073](../../docs/context/topics/settled-decisions.md#dec-073-a-front-page-for-people-who-dont-know-the-app-and-browse-for-those-who-do).
