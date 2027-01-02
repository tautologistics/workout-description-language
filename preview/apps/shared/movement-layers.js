/**
 * Lay the database's movement rows over a list read from a file.
 *
 * The same movement can carry different ids in the two: an editor writes
 * `toes-to-bar`, and a list built from the title says `toes-bar`. Matched by id
 * alone the row became a second Toes-to-Bar, two records claimed one name, and
 * the name resolved to neither, so the movement had no muscles and nothing said
 * why. Identity here is what it is in the core: the folded name.
 *
 * Pure, no DOM, and no import of the core: `fold` is passed in.
 */

/**
 * Where a record for this movement is in the list, or -1. The record with the
 * same id first, else the one whose id folds the same.
 */
export function indexOfMovementId(list, id, fold) {
  const exact = list.findIndex((m) => m.id === id);
  if (exact >= 0) return exact;
  const key = fold(id);
  return key ? list.findIndex((m) => fold(m.id) === key) : -1;
}

/** Every name in `more` that `names` doesn't already say. */
const unsaid = (names, more, fold) => {
  const said = new Set(names.map(fold));
  return more.filter((n) => !said.has(fold(n)));
};

/**
 * A database row over a merged record. The row's fields win, except that names
 * add up: the merged record's aliases come from every source it was made of, and
 * a row that carries one alias is not saying that the others are wrong.
 *
 * `was` is the curated file's copy of the row, if it has one. Its aliases are in
 * the merged record too, and those are the row's to drop.
 */
export function overlayRow(record, row, { fold, was }) {
  const dropped = new Set((was?.aliases ?? []).map(fold));
  const others = [record.title, ...(record.aliases ?? []).filter((n) => !dropped.has(fold(n)))];
  const names = row.aliases ?? [];
  const { aliases: _, ...rest } = record;
  const out = { ...rest, ...row };
  const all = [...names, ...unsaid([row.id, row.title, ...names], others, fold)];
  if (all.length) out.aliases = all;
  return out;
}

/**
 * A new list: each entry combined with the record it is, or added at the end.
 * `combine(record, entry)` says what the pair becomes; the entry's id wins, as
 * it is the one that can be read and saved.
 *
 * A movement the merge absorbed (`mergedFrom`) still has a row of its own, and
 * its aliases went to the record that absorbed it. That record keeps answering
 * to them; claimed twice, they would answer to nothing.
 */
export function layerMovements(list, entries, { fold, combine }) {
  const byId = new Map(list.map((m, i) => [m.id, i]));
  const byName = new Map();
  list.forEach((m, i) => { const k = fold(m.id); if (k && !byName.has(k)) byName.set(k, i); });

  // Same ids first, so a row never takes the place of a record that another
  // row matches exactly.
  const entryAt = new Map();
  const rest = [];
  for (const e of entries) {
    if (byId.has(e.id)) entryAt.set(byId.get(e.id), e);
    else rest.push(e);
  }
  const added = [];
  for (const e of rest) {
    const at = byName.get(fold(e.id));
    if (at === undefined || entryAt.has(at)) added.push(e);
    else entryAt.set(at, e);
  }

  const absorber = new Map(list.flatMap((m) => (m.mergedFrom ?? []).map((id) => [id, m])));
  const own = (e) => {
    const by = absorber.get(e.id);
    return by && e.aliases ? { ...e, aliases: unsaid(by.aliases ?? [], e.aliases, fold) } : e;
  };

  return [
    ...list.map((m, i) => (entryAt.has(i) ? { ...combine(m, entryAt.get(i)), inDb: true } : { ...m, inDb: false })),
    ...added.map((e) => ({ ...own(e), inDb: true })),
  ];
}
