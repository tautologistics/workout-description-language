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
 * from writing that library's workouts into this public repo.
 */
export const LIBRARIES = [
  { handle: 'crossfit', label: 'CrossFit', id: 'org0crossfit001' },
  { handle: 'hyrox', label: 'HYROX', id: 'org0hyrox000001' },
  { handle: 'tabata', label: 'Tabata', id: 'org0tabata00001' },
  { handle: 'breakfast-club', label: 'Breakfast Club', id: 'org0breakfast01', outsideRepo: true },
  { handle: 'wex', label: 'WEX', id: 'org0wex00000001' },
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
