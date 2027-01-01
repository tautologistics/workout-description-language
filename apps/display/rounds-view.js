/**
 * The times of a session for a phone: a bar for each round, and its movements
 * under it when it is tapped. A table with a column for each movement does not fit
 * there. It takes the same data as `timesView` and says the same words.
 */
import { clock, explain, roundName, roundTime, timesList } from '../shared/times-view.js';

const node = (tag, className = '', ...children) => {
  const e = document.createElement(tag);
  e.className = className;
  e.append(...children);
  return e;
};

/** Consecutive movements by the outermost round they are in. */
function byRound(movements) {
  const out = [];
  for (const m of movements) {
    const index = m.rounds[0]?.index;
    const last = out[out.length - 1];
    if (last && last.index === index) last.movements.push(m);
    else out.push({ index, movements: [m] });
  }
  return out;
}

/** `was` is the box this goes into, so that what was open there stays open. */
export function roundsView(data, was) {
  const open = new Set([...was.querySelectorAll('details[open]')].map((d) => d.dataset.round));
  const box = document.createDocumentFragment();
  const longest = Math.max(1, ...data.rounds.map((r) => (r.within.length ? 0 : r.seconds ?? 0)));
  for (const { index, movements } of byRound(data.movements)) {
    if (index === undefined) { box.append(timesList(movements, data)); continue; }
    const round = data.rounds[index];
    const timed = round.seconds !== null;
    const not = round.skipped ? 0 : movements.filter((m) => m.skipped).length;
    const bar = node('i', 'bar');
    if (timed) bar.style.width = `${Math.max(2, (100 * round.seconds) / longest)}%`;
    const d = node('details', '',
      node('summary', timed ? '' : 'untimed',
        node('span', 'which', roundName(round)),
        ...(timed ? [node('span', 'track', bar)] : []),
        node('b', '', ...(not ? [node('small', '', `${not} skipped`)] : []), timed ? clock(round.seconds) + (round.finished ? '' : '…') : roundTime(index, data))),
      timesList(movements, data, 1));
    d.dataset.round = String(index);
    d.open = open.has(d.dataset.round);
    box.append(d);
  }
  if (data.rounds.some((r) => !r.finished)) box.append(node('p', 'hint', '… is where the session stopped, partway through.'));
  explain(box, data);
  return box;
}
