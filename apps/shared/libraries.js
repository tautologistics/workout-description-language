/**
 * The curated library accounts (task L1, DEC-021): non-interactive `org` rows in
 * `users` that own the public library workouts. Three hold the benchmarks under
 * `examples/workouts/`; Breakfast Club's workouts are only in the database
 * (DEC-047), loaded with `make workouts:load ARGS="--from <folder> --library breakfast-club"`.
 *
 * They ship as a constant rather than being looked up, because the `users` list
 * rule (`id = @request.auth.id`) resolves an org row for nobody. The ids are the
 * ones `1756900000_add_users_handle_and_orgs.js` and
 * `1798400000_add_breakfast_club_org.js` insert, so adding an account means a
 * migration and a line here. `outsideRepo` is what stops `make workouts:dump`
 * from writing that library's workouts into this public repo.
 */
export const LIBRARIES = [
  { handle: 'crossfit', label: 'CrossFit', id: 'org0crossfit001' },
  { handle: 'hyrox', label: 'HYROX', id: 'org0hyrox000001' },
  { handle: 'tabata', label: 'Tabata', id: 'org0tabata00001' },
  { handle: 'breakfast-club', label: 'Breakfast Club', id: 'org0breakfast01', outsideRepo: true },
];

/** The library a search is of: the one whose prefix it starts with, as `hyrox:` or `crossfit:fran`. */
export const libraryNamed = (term) =>
  LIBRARIES.find((l) => String(term).trim().toLowerCase().startsWith(`${l.handle}:`));

/** Titles from A to Z as a person files them: capitals and accents make no difference, and 5 comes before 12. */
export const byTitle = new Intl.Collator(undefined, { numeric: true }).compare;
