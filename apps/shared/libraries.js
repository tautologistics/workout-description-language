/**
 * The curated library accounts (task L1, DEC-021): non-interactive `org` rows in
 * `users` that own the public benchmark workouts under `examples/workouts/`.
 *
 * They ship as a constant rather than being looked up, because the `users` list
 * rule (`id = @request.auth.id`) resolves an org row for nobody. The ids are the
 * ones `1756900000_add_users_handle_and_orgs.js` inserts, so adding an account
 * means a migration and a line here.
 */
export const LIBRARIES = [
  { handle: 'crossfit', label: 'CrossFit', id: 'org0crossfit001' },
  { handle: 'hyrox', label: 'HYROX', id: 'org0hyrox000001' },
  { handle: 'tabata', label: 'Tabata', id: 'org0tabata00001' },
];
