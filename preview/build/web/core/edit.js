/**
 * Structural edits on a workout file, as text.
 *
 * Move a block, indent it, duplicate it, delete it. These are the operations an
 * editor needs and that are genuinely fiddly to do by hand, and they are all the
 * same shape: find the lines a thing occupies, and splice.
 *
 * They work on the text rather than on the AST, and that is the point. Going
 * through the AST would mean regenerating the file from it, which silently
 * reformats every line the author did not touch — their spacing, their
 * comments, their choice of `21-15-9` over three lines. Editing the text in
 * place changes what was asked for and nothing else. Canonicalising stays a
 * thing you ask for.
 *
 * Two things decide what goes along with a thing, and one what stays:
 *
 * **Indentation.** A block owns everything under it, so moving it moves its
 * contents. Phase 1 of the parser already computes this tree.
 *
 * **The comments above it.** `// the buy-in` written over a block is about that
 * block. Moving the block without it leaves the comment describing whatever
 * landed there instead, which is worse than losing it: it now says something
 * false.
 *
 * **The blank lines around it** belong to the place, not to the thing. Two
 * things that change places leave the gap between them where it was, so the
 * spacing of a file does not creep.
 *
 * And one rule stands above all of these: **what is written reads back as what
 * was meant** (DEC-056). An empty block takes in whatever comes next, and a flat
 * one keeps taking lines, so every edit is worked out on the tree, written, read
 * again, and written with more indentation when it came back as something else.
 *
 * And one thing that decides where a *line* begins and ends: an inline `{ … }`
 * block may wrap, and phase 1 folds it back into a single logical line. An
 * editor that writes an edit back to only the first physical line silently drops
 * the rest.
 */

                                       
import { isPreamble as isPreambleText, marked, readTree, saysRests } from './headers.js';

                       
             
                                                                  
               
                                                                        
             
     
                                                                         
                                                                               
                                                                     
     
                     
                                                                  
                
                   
 

const COMMENT = /^\s*\/\//;

const indentOf = (line        ) => line.length - line.trimStart().length;

/**
 * The last physical line of a logical one — an inline block may wrap over
 * several, and phase 1 joins them.
 */
export function logicalEnd(lines          , line        )         {
  if (isPreambleText((lines[line - 1] ?? '').trim())) return line;   // its words are its own (`readTree`)
  let to = line;
  let depth = 0;
  while (to <= lines.length) {
    const l = lines[to - 1] ?? '';
    depth += (l.match(/\{/g) ?? []).length - (l.match(/\}/g) ?? []).length;
    if (depth <= 0) break;
    to++;
  }
  return to;
}

function commentsAbove(lines          , line        )         {
  let from = line;
  const indent = indentOf(lines[line - 1] ?? '');
  while (from > 1) {
    const above = lines[from - 2];
    if (!COMMENT.test(above) || indentOf(above) !== indent) break;
    from--;
  }
  return from;
}

function blanksBelow(lines          , line        )         {
  let to = line;
  while (to < lines.length && !lines[to].trim()) to++;
  return to;
}

const deepest = (lines          , n      )         =>
  (n.children.length ? deepest(lines, n.children[n.children.length - 1]) : logicalEnd(lines, n.line));

/**
 * Every line's span, keyed by the line it starts on.
 *
 * A real node's span still *swallows* the own-line comments written above it
 * (`from` runs up over them) — moving a block has to carry `// the buy-in` with
 * it or the comment ends up describing whatever lands there instead. But an
 * own-line comment is *also* a line an editor wants to address on its own — the
 * outline renders a row for each one — so every own-line comment additionally
 * gets its own single-line span here. The two readings overlap on purpose: the
 * comment's physical line is inside the following node's span *and* is its own
 * span. Which of the two an edit means is the edit's to say.
 */
export function spans(lines          )                    {
  const out = new Map              ();
  const walk = (nodes        ) => {
    nodes.forEach((n, index) => {
      if (!n.line) return;   // the synthetic node trailing comments produce
      const end = deepest(lines, n);
      out.set(n.line, {
        node: n,
        from: commentsAbove(lines, n.line),
        to: blanksBelow(lines, end),
        contentEnd: end,
        index,
        siblings: nodes,
      });
      walk(n.children);
    });
  };
  walk(readTree(`${lines.join('\n')}\n`));

  // Own-line comments as their own addressable, single-line spans. Added after
  // the walk so `[...out.values()][0]` stays the first real node.
  for (let k = 1; k <= lines.length; k++) {
    if (!COMMENT.test(lines[k - 1] ?? '') || out.has(k)) continue;
    out.set(k, {
      node: { text: lines[k - 1].trim(), indent: indentOf(lines[k - 1]), line: k, comments: [], children: [] },
      from: k,
      to: k,
      contentEnd: k,
      index: 0,
      siblings: [],
    });
  }
  return out;
}

/** Whether a line is an own-line comment — the whole (trimmed) line is a `//`. */
const isComment = (lines          , line        ) => COMMENT.test(lines[line - 1] ?? '');

/**
 * Move an own-line comment up or down by one outline row.
 *
 * A comment is not in the line tree, so it has no siblings to swap with the way
 * `move` does for a real node. Instead it steps over the adjacent *rendered*
 * row: another comment (a plain line swap) or a real node (the comment jumps to
 * the far side of that node's contents). Blank lines between are stepped over,
 * not disturbed.
 */
function moveComment(lines          , k        , dir        )         {
  const none = { lines, line: k };
  const rest = [...lines.slice(0, k - 1), ...lines.slice(k)];
  /** The comment, on its own after the first `n` of the other lines. */
  const after = (n        )         => ({ lines: [...rest.slice(0, n), lines[k - 1], ...rest.slice(n)], line: n + 1 });
  let j = k + dir;
  while (j >= 1 && j <= lines.length && !lines[j - 1].trim()) j += dir;
  if (j < 1 || j > lines.length) return none;
  if (isComment(lines, j)) return after(j - 1);
  if (dir < 0) {
    // The line above may be the wrapped end of one that starts higher up.
    const start = [...spans(lines).keys()].filter((l) => l <= j).sort((a, b) => a - b).pop();
    return start ? after(start - 1) : none;
  }
  const node = spans(lines).get(j);
  return node ? after(node.contentEnd - 1) : none;
}

// --- the tree, with every line of the file in it --------------------------------

/**
 * A thing and all the physical lines that are its own. Every line of the file is
 * in exactly one place in this tree, so drawing the tree is the file again.
 */
                
               
                                                                           
                
                                            
                 
                                                            
                
               
                                                     
                  
                                                                                                                      
                 
                                                                                                             
                 
 
                                                              

/** What an edit made of the file, and where the thing it was about is now. */
                                                         

/** An empty line of a block, to be filled in. An empty block can't be written: it
 *  takes in whatever comes after it (spec §2). */
const BLANK = '-';

const opens = (item      ) => item.text.endsWith(':') && !isPreamble(item);
const isBlank = (item      ) => item.text === BLANK && !item.kids.length;
const isPreamble = (item      ) => isPreambleText(item.text);
const TABLE = /^(?:variants|loads):$/i;
/** The lines `parse` lifts out to the workout when nobody indented them: see `liftScores`. */
const SCORE = /^(?:score|on cap|tiebreak|loads)\s*:/i;
const isLoose = (text        , first         ) => SCORE.test(text) || (saysRests(text) && !first);
/** The ones that say how the work is scored, which is said once. */
const RATES = /^(?:score|on cap|tiebreak)\s*:/i;
/** The ones that say more about the score above them, and mean nothing without it. */
const QUALIFIER = /^(?:on cap|tiebreak)\s*:/i;

/** The tree of a file, with a header's words marked as what they are read as (`marked`). */
function toDoc(text          )      {
  const lines = marked(text);
  const doc      = { head: [], kids: [], tail: [] };
  let next = 1;
  const walk = (nodes        , parent             , into        ) => {
    for (const n of nodes) {
      if (!n.line) continue;
      const from = Math.max(next, commentsAbove(lines, n.line));
      const between = lines.slice(next - 1, from - 1);
      const blanks = between.length - 1 - between.findLastIndex((l) => l.trim());
      const comments = between.slice(0, between.length - blanks);
      if (comments.length) (into.at(-1)?.trail ?? parent?.own ?? doc.head).push(...comments);
      const end = logicalEnd(lines, n.line);
      const item       = {
        text: n.text,
        gap: between.slice(between.length - blanks),
        lead: lines.slice(from - 1, n.line - 1),
        own: lines.slice(n.line - 1, end),
        kids: [],
        trail: [],
        loose: isLoose(n.text, !!parent && n === nodes.find((k) => !SCORE.test(k.text))) && (!parent || !!n.adopted),
        table: !!parent?.table || TABLE.test(n.text),
      };
      into.push(item);
      next = end + 1;
      walk(n.children, item, item.kids);
    }
  };
  walk(readTree(`${lines.join('\n')}\n`), null, doc.kids);
  doc.tail = lines.slice(next - 1);
  return doc;
}

function draw(doc     , find       )         {
  const lines = [...doc.head];
  let line = 0;
  const walk = (items        ) => {
    for (const i of items) {
      lines.push(...i.gap, ...i.lead);
      if (i === find) line = lines.length + 1;
      lines.push(...i.own);
      walk(i.kids);
      lines.push(...i.trail);
    }
  };
  walk(doc.kids);
  lines.push(...doc.tail);
  return { lines: lines.length ? lines : [''], line };
}

/** What the parser makes of it: the tree, and the workout's own score lines. */
function meaning(kids        )         {
  const loose            = [];
  const walk = (items        )            => items.flatMap((i) => {
    const said = [i.text, walk(i.kids)];
    return i.loose ? (loose.push(said), []) : [said];
  });
  return JSON.stringify([walk(kids), loose]);
}

const indentAt = (item      ) => indentOf(item.own[0]);

function reindent(item      , by        )       {
  const one = (l        ) => (!l.trim() ? l : by >= 0 ? ' '.repeat(by) + l : l.slice(Math.min(-by, indentOf(l))));
  item.lead = item.lead.map(one);
  item.own = item.own.map(one);
  item.trail = item.trail.map(one);
  for (const k of item.kids) reindent(k, by);
}

/** Write a thing with the spacing that says where it is, two spaces a level. */
function respace(item      , depth        )       {
  const by = depth * 2 - indentAt(item);
  const { kids } = item;
  item.kids = [];
  reindent(item, by);
  item.kids = kids;
  for (const k of kids) respace(k, depth + 1);
}

const fresh = (text        )       => ({ text, gap: [], lead: [], own: [text], kids: [], trail: [], loose: false, table: false });
/** An empty block's one line, so that the block stays one. */
const fill = (item      ) => {
  const blank = fresh(BLANK);
  reindent(blank, indentAt(item) + 2);
  item.kids = [blank];
};

/**
 * Draw an edited tree so that it reads back as that tree.
 *
 * The file may be written flat, and then what a line belongs to depends on what
 * stands around it (`readTree`, *adoption*): an edit that is right about the
 * tree can still be read as another. So it is read back. When it says something
 * else, the blocks around the edit get the spacing that says it plainly, and
 * only if that is not enough does the rest of the file. `plainly` gives them that
 * spacing from the start, for a line that would read right and look wrong.
 */
function settle(doc     , about                  , near           , unchanged          , plainly = false)         {
  const reads = () => meaning(toDoc(draw(doc).lines).kids) === meaning(doc.kids);
  const scopes = [(_      ) => false, (top      ) => near.has(top), (_      ) => true];
  for (const scope of plainly ? scopes.slice(1) : scopes) {
    const wide = doc.kids.filter(scope);
    for (const top of wide) {
      // A score nobody indented stands after its block, or it would end it.
      const out         = [];
      const lift = (item      ) => {
        item.kids = item.kids.filter((k) => { lift(k); if (k.loose) out.push(k); return !k.loose; });
      };
      lift(top);
      doc.kids.splice(doc.kids.indexOf(top) + 1, 0, ...out);
      respace(top, 0);
      for (const o of out) respace(o, 0);
      const last = doc.kids.at(-1);
      const pad = (item      , isLast         ) => {
        if (opens(item) && !item.kids.length && !isLast) fill(item);
        item.kids.forEach((k, i) => pad(k, isLast && i === item.kids.length - 1));
      };
      pad(top, top === last);
    }
    if (reads()) return draw(doc, about);
  }
  return { lines: unchanged, line: 0 };
}

                                                                                                       

/** Each thing by its line, and each comment line by the thing it stands above. */
function index(doc     )                                                                     {
  const at = new Map            ();
  const above = new Map            ();
  const of = new Map          ();
  let line = doc.head.length;
  const walk = (kids        , up           ) => kids.forEach((item, i) => {
    const here     = { item, kids, index: i, parent: up?.item ?? null, up, top: up?.top ?? item };
    of.set(item, here);
    line += item.gap.length;
    for (const _ of item.lead) above.set(++line, here);
    at.set(line + 1, here);
    line += item.own.length;
    walk(item.kids, here);
    line += item.trail.length;
  });
  walk(doc.kids, null);
  return { at, above, of };
}

/** The blank lines to put between two things, going by what the others have. */
function spacing(kids        , a      , b      , top         )           {
  if (isPreamble(a) && isPreamble(b)) return [];
  const apart = (x      , y      ) => top && (opens(x) || opens(y) || x.loose || y.loose);
  const like = kids.flatMap((k, i) => (i && !isPreamble(kids[i - 1]) && apart(kids[i - 1], k) === apart(a, b) ? [k.gap] : []));
  if (like.length) return [...like.reduce((x, y) => (y.length < x.length ? y : x))];
  return apart(a, b) ? [''] : [];
}

function takeOut(kids        , i        )       {
  const [item] = kids.splice(i, 1);
  if (i === 0 && kids.length) kids[0].gap = item.gap;
}

function putIn(kids        , i        , item      , parent             )       {
  const others = [...kids];
  const [before, after] = [others[i - 1], others[i]];
  item.gap = before ? spacing(others, before, item, !parent) : after?.gap ?? [];
  if (after) after.gap = spacing(others, item, after, !parent);
  kids.splice(i, 0, item);
}

/** Lines to add, as things. A line of its own nests what is indented under it. */
function toItems(content                   )         {
  const { kids } = toDoc([content].flat().flatMap((c) => c.split('\n')));
  for (const k of kids) { k.gap = []; reindent(k, -indentAt(k)); }
  return kids;
}

/** Where something goes: in which block, before which of the things in it. */
                                                                                 

/** A step holds nothing, so what stands under one is put beside the step. */
function legal(spot      , of               )       {
  let { into, before } = spot;
  while (into && !opens(into)) {
    const here = of.get(into) ;
    before = here.index + 1;
    into = here.parent;
  }
  return { ...spot, into, before };
}

/**
 * Put things in a block at a place, whether they were in the file or are new,
 * and write the spacing that makes it so. Every edit of the structure is this.
 *
 * `moved` is taken out of where it was. Nothing it leaves behind changes
 * meaning: a block it was the last line of keeps an empty line, and the title
 * and the `@` lines stay on top.
 */
function put(doc     , lines          , what        , spot      , moved     )         {
  const same         = { lines, line: 0 };
  const { of } = index(doc);
  const { into, before, lead } = legal(spot, of);
  const kids = into ? into.kids : doc.kids;
  const near = new Set      ();
  const touch = (item                         ) => { const top = item && of.get(item)?.top; if (top) near.add(top); };
  let at = Math.max(0, Math.min(before, kids.length));

  // A table's fields change places among themselves, and nothing else gets in.
  if ((into?.table || moved?.item.table) && moved?.kids !== kids) return same;
  if (moved) {
    const next = moved.kids[moved.index + 1];
    if (QUALIFIER.test(moved.item.text) || (moved.item.text.startsWith('score') && next && QUALIFIER.test(next.text))) return same;
    for (let up            = into ? of.get(into)  : null; up; up = up.up) if (up.item === moved.item) return same;
    if (moved.kids === kids && at > moved.index) at--;
  }
  if (!into) {
    const count = doc.kids.filter((k) => isPreamble(k) && k !== moved?.item).length;
    at = what.every(isPreamble) ? Math.min(at, count) : Math.max(at, count);
  } else if (what.some(isPreamble)) return same;
  if (moved && moved.kids === kids && at === moved.index && !lead) return same;

  if (moved) {
    touch(moved.item);
    if (moved.kids === kids) {
      // The same things in another order: the blank lines stay where they are.
      const gaps = kids.map((k) => k.gap);
      kids.splice(moved.index, 1);
      kids.splice(at, 0, moved.item);
      kids.forEach((k, i) => { k.gap = gaps[i]; });
    } else {
      takeOut(moved.kids, moved.index);
      if (moved.parent && !moved.kids.length && opens(moved.parent)) fill(moved.parent);
    }
  }
  if (!moved || moved.kids !== kids) {
    const blank = kids.length === 1 && isBlank(kids[0]) ? kids.pop() : undefined;
    if (blank) at = 0;
    const beside = [kids[at - 1], kids[at], blank, ...kids].find((k) => k && !isPreamble(k) && !k.loose);
    const indent = beside ? indentAt(beside) : into ? indentAt(into) + 2 : 0;
    what.forEach((item, i) => {
      reindent(item, indent - indentAt(item));
      item.loose = !into && isLoose(item.text, false);
      putIn(kids, at + i, item, into);
    });
  }
  if (lead) what[0].lead = [...lead, ...what[0].lead];
  touch(into);
  for (const item of what) if (!into) near.add(item);
  if (!into && kids[at - 1]) near.add(kids[at - 1]);
  return settle(doc, what[0], near, lines);
}

/** Said of the workout as a whole, and written under its work. */
const whole = (item      ) => item.loose || item.table;
const workEnd = (doc     ) => doc.kids.findLastIndex((k) => !whole(k)) + 1;

/** Beside a row: before it, or after it, which for a block's own line is into the block. */
function beside(doc     , target        , where                            )              {
  const { at, above } = index(doc);
  const comment = above.get(target);
  if (comment) {
    // Between a comment and what it stands above: it stands above this now.
    const { item } = comment;
    const first = target - [...above].find(([, a]) => a === comment) [0];
    return where === 'before' ? { into: comment.parent, before: comment.index }
      : { into: comment.parent, before: comment.index, lead: item.lead.splice(0, first + 1) };
  }
  const here = at.get(target);
  if (!here) return null;
  if (where === 'end') return { into: here.item, before: here.item.kids.length };
  if (where === 'after' && opens(here.item)) return { into: here.item, before: 0 };
  return { into: here.parent, before: here.index + (where === 'after' ? 1 : 0) };
}

/**
 * Move a thing one place up or down, contents and all, as the rows are drawn.
 *
 * Two things in one block change places. A step that comes to a block goes into
 * it, and anything at the edge of its block goes out of it, so a step can be
 * walked from one end of the workout to the other. A block doesn't walk into the
 * block beside it: that is `nest`.
 */
export function move(lines          , line        , dir        )         {
  if (isComment(lines, line)) return moveComment(lines, line, dir);
  const doc = toDoc(lines);
  const here = index(doc).at.get(line);
  if (!here) return { lines, line };
  const next = here.kids[here.index + dir];
  let spot      ;
  if (next && opens(next) && !next.table && !opens(here.item) && !isPreamble(here.item) && !here.item.loose) {
    spot = { into: next, before: dir > 0 ? 0 : next.kids.length };
  } else if (next) spot = { into: here.parent, before: here.index + (dir > 0 ? 2 : -1) };
  else if (here.up) spot = { into: here.up.parent, before: here.up.index + (dir > 0 ? 1 : 0) };
  else return { lines, line };
  return or(put(doc, lines, [here.item], spot, here), line);
}

/**
 * Into the block above, as its last line (`1`), or out of the one it is in, to
 * stand after it (`-1`).
 */
export function nest(lines          , line        , dir        )         {
  const doc = toDoc(lines);
  const here = index(doc).at.get(line);
  if (!here) return { lines, line };
  const above = here.kids[here.index - 1];
  if (dir > 0 ? !above || !opens(above) : !here.up) return { lines, line };
  const spot = dir > 0 ? { into: above, before: above.kids.length } : { into: here.up .parent, before: here.up .index + 1 };
  return or(put(doc, lines, [here.item], spot, here), line);
}

/**
 * Put a thing before or after a row: one that is in the file, by its line, or
 * new lines. After a block's own line is the top of the block, and at its `end`
 * is below everything in it. After the whole block is before the next thing, or
 * `null`, the end of the workout.
 *
 * Dropping something into itself is not a move, and one that would change
 * nothing leaves the file alone.
 */
export function moveTo(
  lines          , what                            , target               , where                             = 'after',
)         {
  const none = { lines, line: typeof what === 'number' ? what : target ?? 0 };
  if (what === target) return none;
  if (typeof what === 'number' && isComment(lines, what)) {
    const rest = [...lines.slice(0, what - 1), ...lines.slice(what)];
    // A comment reads as about what comes after it, so it has no end of a block
    // to stand at, only of the workout.
    if (where === 'end') return none;
    if (target === null) return { lines: [...rest, lines[what - 1].trim()], line: lines.length };
    const placed = commentAt(rest, lines[what - 1].trim(), target > what ? target - 1 : target, where);
    return placed.lines.join('\n') === lines.join('\n') ? none : placed;
  }
  if (target !== null && where !== 'end' && typeof what === 'string' && COMMENT.test(what)) return commentAt(lines, what, target, where);
  const doc = toDoc(lines);
  const here = typeof what === 'number' ? index(doc).at.get(what) : undefined;
  if (typeof what === 'number' && !here) return none;
  const spot = target === null ? { into: null, before: workEnd(doc) } : beside(doc, target, where);
  if (!spot || (here && spot.lead && spot.into === here.parent && spot.before === here.index)) return none;
  return or(put(doc, lines, here ? [here.item] : toItems(what                     ), spot, here), none.line);
}

/**
 * Add new lines near a row, where someone pressing "add" there means them.
 *
 * With a block's own line picked, a step goes in at the end of the block. With a
 * step picked it goes after the step. A new block goes after the one you are in,
 * not into it: two blocks in a row is the ordinary workout. With nothing picked,
 * or the title, everything goes at the end. A step takes the place of an empty
 * line, and a new block has one.
 */
export function add(lines          , near                           , content                   )         {
  if (typeof content === 'string' && COMMENT.test(content)) {
    return near == null ? { lines: [...lines, content], line: lines.length + 1 } : commentAt(lines, content, near, 'after');
  }
  const doc = toDoc(lines);
  const what = toItems(content);
  if (!what.length) return { lines, line: near ?? 0 };
  for (const item of what) if (opens(item) && !item.kids.length) fill(item);
  const block = what.some(opens);
  const { at } = index(doc);
  const here = near == null ? undefined : at.get(near);
  let spot             ;
  if (near != null && !here) spot = beside(doc, near, 'after');
  else if (!here || isPreamble(here.item) || whole(here.item)) {
    const end = workEnd(doc);
    let into              = null;
    for (let k                   = doc.kids[end - 1]; !block && k && opens(k); k = k.kids.findLast((c) => !whole(c))) into = k;
    spot = { into, before: into ? into.kids.length : end };
  } else if (block) {
    const from = opens(here.item) || !here.up ? here : here.up;
    spot = { into: from.parent, before: from.index + 1 };
  } else if (opens(here.item)) spot = { into: here.item, before: here.item.kids.length };
  else spot = { into: here.parent, before: here.index + 1 };
  if (!spot) return { lines, line: near ?? 0 };
  if (here && !block && isBlank(here.item) && here.kids.length > 1) {
    takeOut(here.kids, here.index);
    spot = { ...spot, before: here.index };
  }
  return or(put(doc, lines, what, spot), near ?? 0);
}

/** Take a thing out, contents and all. A block's last line leaves an empty one,
 *  and taking that out takes the block. */
export function remove(lines          , line        )         {
  if (isComment(lines, line)) {
    const out = [...lines.slice(0, line - 1), ...lines.slice(line)];
    return { lines: out.length ? out : [''], line: Math.min(line, Math.max(1, out.length)) };
  }
  const doc = toDoc(lines);
  let here = index(doc).at.get(line);
  if (!here) return { lines, line };
  while (isBlank(here.item) && here.kids.length === 1 && here.up) here = here.up;
  const { kids, index: i, parent } = here;
  takeOut(kids, i);
  if (parent && !kids.length && opens(parent)) fill(parent);
  if (!doc.kids.length) doc.tail = doc.tail.filter((l) => l.trim());
  const left = parent?.kids ?? kids;
  const focus = left[i] ?? left[i - 1] ?? parent ?? undefined;
  return settle(doc, focus, new Set([here.top, doc.kids[i - 1]].filter((k) => doc.kids.includes(k))), lines);
}

/** A second one, directly below. */
export function duplicate(lines          , line        )         {
  if (isComment(lines, line)) return { lines: [...lines.slice(0, line), lines[line - 1], ...lines.slice(line)], line: line + 1 };
  const doc = toDoc(lines);
  const here = index(doc).at.get(line);
  if (!here || isPreamble(here.item)) return { lines, line };
  return or(put(doc, lines, [structuredClone(here.item)], { into: here.parent, before: here.index + 1 }), line);
}

/** The lines picked, as things, without those inside another that is picked. */
function chosen(doc     , picked          )       {
  const { at } = index(doc);
  const want = new Set(picked);
  const all = new Set([...at].filter(([line]) => want.has(line)).map(([, here]) => here.item));
  const inside = (here    ) => { for (let up = here.up; up; up = up.up) if (all.has(up.item)) return true; return false; };
  return [...at.values()].filter((here) => all.has(here.item) && !inside(here));
}

/** Whether a thing is work, that can be taken into a block. */
const isWork = ({ item }    ) => !isPreamble(item) && !whole(item) && !SCORE.test(item.text);

/**
 * Put lines in a block of their own, where the first of them stands. `header` is
 * the block's line, with its colon.
 *
 * The lines need not be next to each other, or in one block: the others come to
 * the first, in the order they are written.
 */
export function group(lines          , picked          , header        )         {
  const none         = { lines, line: picked[0] ?? 0 };
  const doc = toDoc(lines);
  const what = chosen(doc, picked);
  if (!what.length || !what.every(isWork)) return none;
  const [first] = what;
  const { kids, index: i, parent } = first;
  const block = fresh(header);
  reindent(block, indentAt(first.item));
  block.gap = first.item.gap;
  const near = new Set      ([parent ? first.top : block]);
  if (!parent && kids[i - 1]) near.add(kids[i - 1]);
  kids[i] = block;
  what.forEach((here, n) => {
    const { item } = here;
    if (n) {
      const at = here.kids.indexOf(item);
      // Lines that stood together keep the blank ones between them.
      const together = here.kids === kids && at === kids.indexOf(block) + 1;
      const { gap } = item;
      takeOut(here.kids, at);
      item.gap = together ? gap : [];
      if (here.parent && !here.kids.length) fill(here.parent);
      if (here.top !== item) near.add(here.top);
    } else item.gap = [];
    reindent(item, indentAt(block) + 2 - indentAt(item));
    block.kids.push(item);
  });
  const at = kids.indexOf(block);
  for (const [a, b] of [[kids[at - 1], block], [block, kids[at + 1]]]) {
    if (!a || !b) continue;
    const gap = spacing(kids, a, b, !parent);
    if (gap.length > b.gap.length) b.gap = gap;
  }
  // A block that lines up with the one it is in reads right, but nobody would see it.
  const flat = !!parent && indentAt(block) <= indentAt(parent);
  return or(settle(doc, block, near, lines, flat), none.line);
}

/**
 * Take a block away and leave its lines where it stood. An empty one just goes.
 *
 * Its own `score:` says how to score what it is in now, unless that has one.
 */
export function ungroup(lines          , line        )         {
  const doc = toDoc(lines);
  const here = index(doc).at.get(line);
  if (!here || !opens(here.item) || !isWork(here)) return { lines, line };
  const { item, kids, index: i, parent } = here;
  const scored = kids.some((k) => RATES.test(k.text));
  const inner = item.kids.filter((k) => !isBlank(k) && !(scored && RATES.test(k.text)));
  if (!inner.length) return remove(lines, line);
  const [first, last] = [inner[0], inner.at(-1) ];
  for (const k of inner) {
    reindent(k, indentAt(item) - indentAt(k));
    k.loose = !parent && isLoose(k.text, false);
  }
  first.gap = item.gap;
  first.lead = [...item.lead, ...item.own.filter((l) => COMMENT.test(l)).map((l) => ' '.repeat(indentAt(item)) + l.trim()), ...first.lead];
  last.trail.push(...item.trail);
  kids.splice(i, 1, ...inner);
  const near = new Set      (parent ? [here.top] : inner);
  if (!parent && kids[i - 1]) near.add(kids[i - 1]);
  return or(settle(doc, first, near, lines), line);
}

/** Take several things out at once. */
export function removeAll(lines          , picked          )         {
  const doc = toDoc(lines);
  const { at } = index(doc);
  const from = new Set(chosen(doc, picked).map((here) => here.item));
  return [...at].filter(([, here]) => from.has(here.item)).reverse()
    .reduce        ((so, [line]) => remove(so.lines, line), { lines, line: picked[0] ?? 0 });
}

const or = (placed        , line        )         => (placed.line ? placed : { ...placed, line });

/**
 * A comment written beside a row. It carries no structure, so it is placed as a
 * line and nothing needs reading back.
 */
function commentAt(lines          , text        , target        , where                    )         {
  const span = spans(lines).get(target);
  if (!span) return { lines, line: target };
  const inside = where === 'after' && !isComment(lines, target) && !!span.node.opens;
  const child = span.node.children[0]?.line;
  const indent = !inside ? indentOf(lines[target - 1]) : child ? indentOf(lines[child - 1]) : indentOf(lines[target - 1]) + 2;
  const at = where === 'before' ? target - 1 : inside ? logicalEnd(lines, target) : span.contentEnd;
  return { lines: [...lines.slice(0, at), ' '.repeat(indent) + text, ...lines.slice(at)], line: at + 1 };
}

/** One logical line's text, with any wrapped continuation joined onto it. */
export function logicalText(lines          , line        )         {
  return lines.slice(line - 1, logicalEnd(lines, line)).map((l) => l.trim()).join(' ');
}

/**
 * Replace a logical line, keeping its indent and consuming any continuation it
 * wrapped onto.
 */
export function replaceLogical(lines          , line        , content        )           {
  const end = logicalEnd(lines, line);
  const indent = ' '.repeat(indentOf(lines[line - 1] ?? ''));
  return [...lines.slice(0, line - 1), indent + content, ...lines.slice(end)];
}
