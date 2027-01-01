/**
 * The times of a session, drawn: a table with a line for each round where the
 * rounds are alike, and a list where they are not.
 *
 * Takes what `resultData` makes of a record, so it needs nothing from the core
 * and shows exactly what the saved file says. A time that belongs to several
 * movements together is one cell across them, or said once and pointed at in
 * words by every other line it covers. Nothing with a time missing is left blank.
 */

export const clock = (seconds) => {
  const n = Math.max(0, Math.round(seconds));
  const h = Math.floor(n / 3600);
  const two = (v) => String(v).padStart(2, '0');
  return h ? `${h}:${two(Math.floor((n % 3600) / 60))}:${two(n % 60)}` : `${Math.floor(n / 60)}:${two(n % 60)}`;
};

export const cap = (t) => t[0].toUpperCase() + t.slice(1);
export const roundName = (r) => `${cap(r.name)} ${r.round}`;
export const nameOf = (m) => (m.kind === 'rest' ? 'Rest' : m.movement);

const node = (tag, text, cls) => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};

/** What is said of work that was done in another order than it is written. */
export const MOVED = 'out of order';
/** Whether any of a round was. `index` is its place in `data.rounds`. */
export const movedIn = (index, data) => data.movements.some((m) => m.outOfOrder && m.rounds.some((r) => r.index === index));

/** What a movement's own time says, with the word that qualifies it. */
export const timeText = (m) => (m.skipped ? 'skipped'
  : m.together ? `${clock(m.together.seconds)} ${m.outOfOrder ? MOVED : 'together'}`
  : clock(m.seconds) + (m.finished ? '' : ', unfinished'));

/**
 * The same for a line of the list: the first line of a shared time gives it, the others say
 * they are in it. What somebody put a part of it at goes before that, and is never alone.
 */
export function lineText(m, data, first) {
  if (!m.together || m.skipped) return timeText(m);
  const guess = m.estimatedSeconds == null ? '' : `about ${clock(m.estimatedSeconds)}, `;
  if (!first) return `${guess}part of the ${clock(m.together.seconds)}`;
  const all = data.movements.filter((x) => x.together?.group === m.together.group);
  const how = all.some((x) => x.outOfOrder) ? `, ${MOVED}` : ' together';
  return `${guess}${guess ? 'of ' : ''}${clock(m.together.seconds)}${all.length > 1 ? ` for ${all.length}` : ''}${how}${m.finished || all.length > 1 ? '' : ', unfinished'}`;
}

/** What a round's time says. One that was not timed by itself says which shared times it is in. */
export function roundTime(index, data) {
  const { seconds } = data.rounds[index];
  if (seconds !== null) return clock(seconds);
  const inside = data.movements.filter((m) => m.rounds.some((r) => r.index === index));
  if (inside.every((m) => m.skipped)) return 'skipped';
  const groups = new Map(inside.filter((m) => m.together && !m.skipped).map((m) => [m.together.group, m.together.seconds]));
  const times = [...groups.values()].map((s) => `the ${clock(s)}`).join(' and ');
  return `${inside.every((m) => m.together) ? 'part of' : 'partly in'} ${times}`;
}

/**
 * The movements split into runs: each stretch of outermost rounds that follow
 * each other, and each movement in no round.
 */
function sections(data) {
  const out = [];
  let was;
  for (const m of data.movements) {
    const r = m.rounds[0];
    if (!r) { out.push({ loose: m }); was = undefined; continue; }
    const same = was?.index === r.index;
    if (!same && !(was && r.round === was.round + 1 && r.name === was.name && r.of === was.of)) out.push({ rounds: [] });
    const rounds = out[out.length - 1].rounds;
    if (!same) rounds.push({ is: data.rounds[r.index], movements: [] });
    rounds[rounds.length - 1].movements.push(m);
    was = r;
  }
  return out;
}

/** The columns every round of a stretch fits, or nothing where they are too unlike. */
function columns(rounds, choices = []) {
  const flat = rounds.every((r) => r.is.seconds !== null && r.movements.every((m) => m.rounds.length === 1));
  if (!flat || rounds.length < 2) return undefined;
  const longest = rounds.reduce((a, b) => (b.movements.length > a.movements.length ? b : a)).movements;
  if (longest.length > 6) return undefined;
  const cols = longest.map((m) => ({ name: nameOf(m) }));
  // "Run or Row" has one column, whichever it was that round, or where nobody said.
  const offers = ({ of }, name) => of.includes(name) || name === of.join(' or ');
  const fits = (c, m) => c.name === nameOf(m) || choices.some((x) => offers(x, c.name) && offers(x, nameOf(m)));
  const groups = new Map();
  for (const r of rounds) {
    let at = 0;
    r.cells = [];
    for (const m of r.movements) {
      const col = cols.findIndex((c, i) => i >= at && fits(c, m));
      if (col === -1) return undefined;
      if (m.together) {
        // One time over the end of a round has no row to go in.
        if ((groups.get(m.together.group) ?? r) !== r) return undefined;
        groups.set(m.together.group, r);
      }
      r.cells[col] = m;
      at = col + 1;
    }
  }
  cols.forEach((c, i) => {
    const cells = rounds.map((r) => r.cells[i]).filter(Boolean);
    const texts = new Set(cells.map((m) => m.text));
    const names = new Set(cells.map(nameOf));
    if (names.size > 1) { c.name = [...new Set([...names].flatMap((n) => n.split(' or ')))].join(' or '); c.which = true; return; }
    // `5 Pull-Ups` over a column where it never changes; the amount goes in the cell where it does.
    if (texts.size === 1) c.name = cap([...texts][0]); else c.varies = true;
  });
  return cols;
}

/** `21` of `21 Thrusters`, `400m` of `400m Run`. */
export const amount = (m) => (m.text.match(/^[\d:]+\S*(?=\s)/)?.[0] ?? '');

function table(rounds, cols) {
  const t = node('table', undefined, 'times-table');
  const head = t.createTHead().insertRow();
  for (const text of ['', 'Time', ...cols.map((c) => c.name)]) head.append(Object.assign(node('th', text), { scope: 'col' }));
  const body = t.createTBody();
  for (const r of rounds) {
    const row = body.insertRow();
    row.append(Object.assign(node('th', roundName(r.is)), { scope: 'row' }));
    row.append(node('td', clock(r.is.seconds) + (r.is.finished ? '' : '…'), 'sum'));
    for (let i = 0; i < cols.length; i++) {
      const m = r.cells[i];
      const cell = row.insertCell();
      if (!m) { cell.textContent = ''; continue; }
      if (m.together) {
        let end = i;
        while (r.cells[end + 1]?.together?.group === m.together.group) end++;
        cell.colSpan = end - i + 1;
        cell.className = 'together';
        i = end;
      }
      if (cols[i].which && !m.together) cell.append(node('span', `${cap(m.text)} in `, 'amount'));
      if (cols[i].varies && !m.together && amount(m)) cell.append(node('span', `${amount(m)} in `, 'amount'));
      cell.append(m.skipped || m.together ? timeText(m) : clock(m.seconds) + (m.finished ? '' : '…'));
      const guesses = m.together && !m.skipped ? r.movements.filter((x) => x.together?.group === m.together.group).map((x) => x.estimatedSeconds) : [];
      if (guesses.length && guesses.every((g) => g != null)) cell.append(node('span', `about ${guesses.map(clock).join(' + ')}`, 'guess'));
      if (!m.finished || m.skipped) cell.classList.add('partial');
    }
  }
  if (rounds.some((r) => !r.is.finished)) {
    t.append(node('caption', '… is where the session stopped, partway through.'));
  }
  const wrap = node('div', undefined, 'times-scroll');
  wrap.append(t);
  return wrap;
}

/**
 * One line a movement, with each round it goes into named as it opens. `skip` leaves
 * out that many of the outer ones, for a page that has already named them.
 */
export function timesList(movements, all, skip = 0) {
  const ul = node('ul', undefined, 'times-list');
  let open = [];
  const line = (depth, name, time, cls) => {
    const li = node('li', undefined, cls);
    li.style.setProperty('--depth', depth);
    li.append(node('span', name), node('span', time, 'time'));
    ul.append(li);
  };
  let group;
  for (const m of movements) {
    const rounds = m.rounds.slice(skip);
    rounds.forEach((r, i) => {
      if (open[i]?.index === r.index) return;
      const cls = all.rounds[r.index].seconds === null ? 'round untimed' : 'round';
      line(i, roundName(r) + (r.of ? ` of ${r.of}` : ''), roundTime(r.index, all), cls);
    });
    open = rounds;
    const first = m.together?.group !== group;
    group = m.together?.group;
    line(rounds.length, cap(m.text), lineText(m, all, first), !m.finished || m.skipped ? 'partial' : m.together && !first ? 'shared' : '');
  }
  return ul;
}

/** What the words in the times mean, where any of them are there. */
export function timesHints(data) {
  const box = document.createDocumentFragment();
  const why = (text) => box.append(node('p', text, 'hint'));
  const together = data.movements.some((m) => m.together && !m.skipped && !m.outOfOrder);
  const skipped = data.movements.some((m) => m.skipped);
  if (together) {
    why('Movements share a time where nobody saw one end and the next begin, like when one is passed too quickly to have been '
      + 'done. Only their time together is known, and a round they run across has no time of its own.');
  }
  if (data.movements.some((m) => m.outOfOrder)) {
    why('Out of order means they were done in another order than the workout has them, so nobody knows which took how long.');
  }
  if (data.movements.some((m) => m.estimatedSeconds != null)) {
    why('About is an estimate, put in afterwards. The time it is part of is what was measured.');
  }
  if (skipped) why('Skipped means it was passed too quickly to have been done.');
  // `least` in the board's session.js.
  if (together || skipped) {
    why('WEX counts at most 3 reps a second, so 21 reps need at least 7 seconds, and a rest or a timed movement counts from '
      + '2 seconds. Press Next as you finish each one to time it alone.');
  }
  return box;
}

/**
 * Put what the words mean with the times in `box`: under them, or first where most
 * movements have no time of their own, because then it is what there is to know.
 */
export function explain(box, data) {
  const work = data.movements.filter((m) => m.kind !== 'rest');
  const untimed = work.filter((m) => m.skipped || m.together);
  if (untimed.length > work.length / 2) box.prepend(timesHints(data)); else box.append(timesHints(data));
}

/** Everything the clock saw, for a page. */
export function timesView(data) {
  const box = document.createDocumentFragment();
  let loose = [];
  const flush = () => { if (loose.length) box.append(timesList(loose, data)); loose = []; };
  for (const s of sections(data)) {
    const cols = s.rounds && columns(s.rounds, data.choices);
    if (cols) { flush(); box.append(table(s.rounds, cols)); } else loose.push(...(s.loose ? [s.loose] : s.rounds.flatMap((r) => r.movements)));
  }
  flush();
  explain(box, data);
  return box;
}
