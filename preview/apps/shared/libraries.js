/**
 * The curated library accounts (task L1, DEC-021): non-interactive `org` rows in
 * `users` that own the public library workouts. Three hold the benchmarks under
 * `examples/workouts/`; Breakfast Club's workouts are only in the database
 * (DEC-047), loaded with `make workouts:load ARGS="--from <folder> --library breakfast-club"`.
 *
 * They ship as a constant rather than being looked up, because the `users` list
 * rule (`id = @request.auth.id`) resolves an org row for nobody. The ids are the
 * ones `1756900000_add_users_handle_and_orgs.js`, `1798400000_add_breakfast_club_org.js`
 * and `1799150000_add_wex_org.js` insert, so adding an account means a migration and a
 * line here. `outsideRepo` is what stops `make workouts:dump`
 * from writing that library's workouts into this public repo. `about` is for somebody
 * who doesn't know the name, and `first` its best known workouts, which the browse page
 * puts ahead of the rest. The first four stand for the library where all of them are shown.
 */
export const LIBRARIES = [
  { handle: 'crossfit', label: 'CrossFit', id: 'org0crossfit001',
    about: 'The benchmark workouts, like Fran and Murph.',
    first: ['fran', 'murph', 'cindy', 'helen', 'grace', 'diane', 'annie', 'karen', 'fight-gone-bad', 'filthy-fifty', 'dt', 'jackie', 'isabel'] },
  { handle: 'hyrox', label: 'HYROX', id: 'org0hyrox000001',
    about: 'The race, and each of its stations alone.',
    // The race, then its stations in the order it has them.
    first: ['race', 'skierg', 'sled-push', 'sled-pull', 'burpee-broad-jump', 'row', 'farmers-carry', 'sandbag-lunges', 'wall-balls'] },
  { handle: 'tabata', label: 'Tabata', id: 'org0tabata00001',
    about: '20 seconds of work and 10 of rest, 8 times.',
    first: ['protocol', 'something-else', 'this'] },
  { handle: 'breakfast-club', label: 'Breakfast Club', id: 'org0breakfast01', outsideRepo: true,
    about: 'Longer group workouts, at weights you choose.' },
  { handle: 'wex', label: 'WEX', id: 'org0wex00000001',
    about: 'Strength days, and running, rowing, cycling and swimming.',
    first: ['five-by-five-back-squat', 'tempo-run', '2k-row-test', 'triathlon'] },
];

/**
 * The library a search is of: the one whose prefix it is, `hyrox:`, or begins with, `crossfit:fran`.
 * An ID has no spaces, so `Tabata: push` is a title, anybody's, and no library's.
 */
export const libraryNamed = (term) => {
  const [, handle] = /^([^\s:]+):\S*$/.exec(String(term).trim().toLowerCase()) ?? [];
  return LIBRARIES.find((l) => l.handle === handle);
};

/** Titles from A to Z as a person files them: capitals and accents make no difference, and 5 comes before 12. */
export const byTitle = new Intl.Collator(undefined, { numeric: true }).compare;
