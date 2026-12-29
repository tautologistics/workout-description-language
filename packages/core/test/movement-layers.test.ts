/**
 * The database's movement rows over the files, as the builder lays them
 * (apps/shared/movement-layers.js).
 *
 * The files alone can't show this going wrong: `wdl check` and every other test
 * here read them without the rows, and Toes-to-Bar had muscles in all of them
 * while the live builder showed none.
 */
import { describe, it, eq, ok } from './lib.ts';
import { Registry, fold, type MovementEntry } from '../src/fold.ts';
import { defaultRegistry, canonicalRegistry } from '../src/registry.ts';
import { musclesFor } from '../src/muscles.ts';
// @ts-ignore — plain ESM shared with the browser
import { layerMovements, overlayRow, indexOfMovementId } from '../../../apps/shared/movement-layers.js';

const curated = defaultRegistry().entries;
const merged = canonicalRegistry().entries;
const inFile = new Map(curated.map((m) => [fold(m.id), m]));
const layered = (rows: MovementEntry[], list: MovementEntry[] = merged): MovementEntry[] =>
  layerMovements(list, rows, {
    fold,
    combine: (m: MovementEntry, db: MovementEntry) => overlayRow(m, db, { fold, was: inFile.get(fold(db.id)) }),
  });
const namesOf = (m: MovementEntry) => [m.title, ...(m.aliases ?? [])];

describe('movement layers — database rows over the files', () => {
  it('no name loses its muscles', () => {
    // The database holds what `registry/movements.json` holds, so the curated
    // file stands in for its rows.
    const files = new Registry(merged);
    const both = new Registry(layered(curated));
    const lost = [...new Set([...merged, ...curated].flatMap(namesOf))].filter((name) =>
      musclesFor(name, { registry: files }) && !musclesFor(name, { registry: both }));
    eq(lost, []);
    eq(both.validate(), []);
  });

  it('a row whose id is spelled another way is still the same movement', () => {
    // As it was: the merged list called it `toes-bar`.
    const list = merged.map((m) => (m.id === 'toes-to-bar' ? { ...m, id: 'toes-bar' } : m));
    const out = layered(curated, list);
    eq(out.filter((m) => fold(m.id) === 'toesbar').map((m) => m.id), ['toes-to-bar']);
    ok(musclesFor('t2b', { registry: new Registry(out) }), 't2b has muscles');
    eq(indexOfMovementId(list, 'toes-to-bar', fold), list.findIndex((m) => m.id === 'toes-bar'));
    eq(indexOfMovementId(list, 'nothing-like-it', fold), -1);
  });

  it('a new row is added, and every record says whether a row is behind it', () => {
    const out = layered([{ id: 'yoke-carry-test', title: 'Yoke Carry Test' }], [{ id: 'run', title: 'Run' }]);
    eq(out.map((m: any) => [m.id, m.inDb]), [['run', false], ['yoke-carry-test', true]]);
  });

  it('a row keeps the other sources’ names, and can drop its own', () => {
    const record = { id: 'x-curl', title: 'X Curl', aliases: ['mine', 'theirs'] };
    const was = { id: 'x-curl', title: 'X Curl', aliases: ['mine'] };
    const over = (aliases?: string[]) =>
      overlayRow(record, { id: 'x-curl', title: 'X Curl', ...(aliases && { aliases }) }, { fold, was }).aliases;
    eq(over(['new']), ['new', 'theirs']);
    eq(over(), ['theirs']);
  });
});

describe('movement layers — one id for one movement', () => {
  it('the merged list uses the curated id', () => {
    const merges = new Set(merged.flatMap((m: any) => m.mergedFrom ?? []));
    const ids = new Set(merged.map((m) => m.id));
    eq(curated.map((m) => m.id).filter((id) => !ids.has(id) && !merges.has(id)), []);
  });
});
