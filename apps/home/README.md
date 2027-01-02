# Front page

What opens at `/` on the site, for somebody who has never seen it. `scripts/deploy-web.mjs` puts a copy
of `index.html` at the root, so everything in it is addressed from there. On the dev server it is at
`/apps/home/`.

- `examples.js`: the workouts its buttons run and its pictures show.
- `img/`: made by `scripts/home-shots.mjs`, from the real apps. Take them again when the board, the
  builder, the sessions page or the watch's screen changes its looks. `icon.svg` and `watch.svg` are by hand.
- **The watch's screens** are drawn by the app's own code in `watch/garmin/source/`, through
  `scripts/home-watch.mjs`. `ONLY=watch` takes those two alone. The watch around them is ours: no product
  of Garmin's, and none of its logos or pictures.
- **The watch app's link** is the address in `../shared/watch-app.js`, and a test holds the two together.
- **The box** runs on the board, or opens in the builder: `boardLink` and `builderLink` in `examples.js`.
- **The product's name** is only in `index.html`: the title, two `og:` tags, the
  logo with "Workout EXchange" under it, and the footer.
- **A claim on this page is something that works in the apps today.** Change it when they change.

Who sees it and who goes on to Browse: [DEC-074](../../docs/context/topics/settled-decisions.md#dec-074-a-front-page-for-people-who-dont-know-the-app-and-browse-for-those-who-do).
