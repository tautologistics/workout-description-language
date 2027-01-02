/** Phase 2 of the two-phase parse: line tree -> AST. */

import type {
  Workout, Node, Step, Rest, Block, Interrupt, Score, TabataSaid, LoadsLine,
} from './ast.ts';
import { expandInline, type Line } from './lines.ts';
import { bareHeader, readRest, readTree, restOf, saysRests } from './headers.ts';
import { restsText } from './format.ts';
import { wdl } from './grammar/parser.ts';
import { blankStep } from './grammar/step-semantics.ts';
import { alternatives, readAlternatives } from './options.ts';
import { alsoSaid, clockTabata } from './tabata.ts';
import { loadsLines } from './loads.ts';
import { hasSets } from './rests.ts';
import { isImplement } from './sizes.ts';

export interface ParseError { line: number; message: string; text: string; }

/**
 * A duration as it may appear before the colon of a one-line form: one token
 * (`20s`, `1:30`), or several where the units are spaced off (`20 sec`, `1 min 30
 * s`). This only finds where the head ends; the grammar's `durationQty` reads it.
 * The colon inside `1:30` is not that end, so a number may not stop at one.
 */
const HEAD_DURATION = String.raw`(?:\d+(?::[0-5]\d)+(?!:[0-5]\d\b)|[^\s:]*[^\s:\d]|[^\s:]+(?!:[0-5]\d\b))`
  + String.raw`(?:\s+(?:\d+|h|hrs?|hours?|m|mins?|minutes?|s|secs?|seconds?)\b)*`;
const EVERY_BODY = new RegExp(
  String.raw`^(every\s+${HEAD_DURATION}(?:\s+(?:until\s+failure|for\s+${HEAD_DURATION}|[x×]\s*\d+))?):\s*(\S.*)$`, 'i');
const CHILD_BODY = new RegExp(
  String.raw`^(min(?:ute)?\s+\d+|work\s+${HEAD_DURATION}):\s*(\S.*)$`, 'i');

class Parser {
  errors: ParseError[] = [];

  // ---------- steps ----------

  /**
   * One step line, read by `spec/grammar.ohm`.
   *
   * Everything this used to do by hand — splitting on `or`, peeling qualifiers
   * off the end, sweeping `@` out of the line before anything else — is stated
   * in the grammar's `step` rule instead, and what each production contributes
   * is in `grammar/step-semantics.ts`. What is left here is the one thing a
   * grammar over *one line* cannot answer: where the line came from, and what to
   * do when it is not a step at all.
   *
   * `A or B or C` is one step with several ways to do it, and the first is the
   * prescription — it stays in `movement` and `quantity`, so every consumer that
   * does not care about the choice is untouched. That is the grammar's `orTail`
   * now rather than a `splitOr` here.
   */
  parseStep(text: string, line: Line): Step {
    const got = wdl().tryStep(text, line);
    if (got.ok) {
      if (bareHeader(text)) got.value.headerWords = text;
      return got.value;
    }

    // Not a step. Held rather than dropped — the text survives as the movement
    // name, which is what every consumer already does with a name it cannot
    // resolve — and reported, because the alternative is a step that silently
    // means nothing. The one line known to land here is a bare threshold
    // (`until HR > 160bpm` with nothing to do), which the old parser read as a
    // step with an empty movement; see the vocabulary form pinned beside it.
    this.errors.push({ line: line.line, message: `unreadable step "${text}"`, text: line.text });
    const step = blankStep(line);
    step.movement = text.trim();
    return step;
  }

  // ---------- rest ----------

  /**
   * One rest line, without its dash, read by the grammar's `restLine` rule. Which
   * lines those are is `restOf`'s to say.
   *
   * A rest is bounded five ways — a clock, the athlete, the work before it, a
   * sensor reading, or work of its own — and the failures below are a sixth and a
   * seventh case: something behind it that a rest has no use for (`rest 3min,
   * easy`), and a bound in a spelling the language does not accept there (`rest
   * a while`).
   */
  parseRest(text: string, line: Line): Rest {
    const got = readRest(text, line);
    if (got && !got.tail) return got.rest;
    if (got) {
      this.errors.push({
        line: line.line,
        message: `\`${got.tail}\` is kept, but nothing reads it on a rest. For a note, write it after \`//\`.`,
        text: line.text,
      });
      return { ...got.rest, unknown: [got.tail!] };
    }

    const rest: Rest = { node: 'rest', afterLast: false, comments: line.comments, line: line.line };
    let t = text.replace(/^rest\s*/i, '').trim();
    // `after last` is a fact about *which* rest, not about its bound, so it is
    // read even when the bound is not — otherwise an unreadable duration would
    // quietly cost the "only after the last round" as well.
    if (/after\s+last$/i.test(t)) { rest.afterLast = true; t = t.replace(/after\s+last$/i, '').trim(); }
    if (t) {
      const length = /^:\s*(\S.*)$/.exec(t)?.[1];
      this.errors.push({ line: line.line, text: line.text, message: length && wdl().tryRest(`rest ${length}`).ok
        ? `\`rest: ${length}\` could be one rest here or the one between all the sets. Write \`rest ${length}\`, or \`rest ${length} between sets\``
        : `unreadable rest duration "${t}"` });
      // Held, not dropped: a rest with no bound reads as *unbounded*, so losing
      // the text would flip the meaning when `wdl fmt` rewrites the line (W1).
      rest.unknown = [t];
    }
    return rest;
  }

  // ---------- blocks ----------

  blank(line: Line, type: Block['type']): Block {
    return {
      node: 'block', type, inherited: [], equipment: [], flags: [],
      children: [], comments: line.comments, line: line.line,
    };
  }

  /**
   * One block header, read by the grammar's `blockHeader` rule.
   *
   * The `:` is stripped before the match and never reaches the grammar. That is
   * the same division of labour phase 1 has, and it is what lets `21-15-9` be a
   * rep scheme here and `8-12` a rep range in a step without any rule having to
   * tell the two shapes apart: which start rule the caller picks *is* the answer.
   *
   * An unrecognized header is held as a named sequence — every child and every
   * modifier kept — which is the grammar's `headerKind_unknown`. Reporting it is
   * this side's job: an error is not part of the AST, and a header nobody taught
   * the language is worth saying out loud even though nothing is lost.
   */
  parseHeader(headRaw: string, line: Line): Block {
    const head = headRaw.replace(/:\s*$/, '');
    const got = wdl().tryHeader(head, line);
    if (!got.ok) {
      this.errors.push({ line: line.line, message: `unreadable block header "${head}"`, text: line.text });
      const block = this.blank(line, 'sequence');
      block.name = head.trim();
      return block;
    }
    const block = got.value;
    // A `name` is what the grammar makes of a head it has no kind for; `sequence:`
    // itself sets no name, and a section — the fixed `sectionWord` list, or a
    // bare custom label (grammar's `customSection`, spec §11.1) — sets one but
    // sets `type: 'section'` with it. `type !== 'section'` is therefore the whole
    // guard: a clean bare label is silent here (a `note` says it out loud from
    // `validate.ts` instead), while a header that states a *kind* after a comma
    // (`cap 12min, 3 rounds:`, and equally `Barbell movements, 3 rounds:`) has
    // been turned into a real repeat by that kind, keeps its unreadable head as
    // the `name`, and is reported — reporting only untyped blocks would have let
    // the second half of that header go quiet.
    if (block.name && block.type !== 'section') {
      this.errors.push({
        line: line.line, message: `unrecognized block header "${block.name}"`, text: line.text,
      });
    }
    return block;
  }

  // ---------- dispatch ----------

  parseNode(line: Line): Node | null {
    const { head, inline, tail } = expandInline(line);
    const kids = inline ? [...inline, ...line.children] : line.children;
    const written = head.trim();
    if (!written) return null;
    // A header that left its colon out reads as if it were there, from here on.
    const bare = !!line.opens && !line.text.endsWith(':');
    const raw = bare ? `${written}:` : written;

    // Spec §2 states two rules that `- AMRAP 3min:` satisfies at once — a line
    // beginning `- ` is a step, a line ending in `:` opens a block — and never
    // said which wins. **The colon does**, stated 2026-08-15: a step never ends
    // in one, so the colon is the more specific signal, and phase 1 has already
    // given this line children on the strength of it. Read as a step it became a
    // movement named `AMRAP 3min:` and everything under it was dropped in
    // silence. The dash is decoration on a nested block, as it is on a step.
    //
    // The same holds for the three forms that carry their body *after* the colon
    // on one line — `- min 1: 12cal Row`, `- work 20s: Pull-Up`,
    // `- every 1min: 5 Burpee`. They don't end in `:`, so the rule above left the
    // dash on, the `/^-\s+/` step branch below claimed them, and each became a
    // step named after the whole line with its block reading and (for `every`)
    // its overlay dropped, no diagnostic — the inline-body twin of the bug that
    // rule fixed. `format` already writes all three back without the dash, so
    // stripping it here is also what stops `wdl fmt` settling on the loss.
    const undashed = raw.replace(/^-\s+/, '');
    const opensBlock = undashed.endsWith(':')
      || EVERY_BODY.test(undashed) || CHILD_BODY.test(undashed);
    const text = opensBlock ? undashed : raw;

    // A *general* `<block header>: <inline body>` on one line — `AMRAP 3min: 10
    // Push-Up`, `for time: 50 Burpee`, `21-15-9: Thruster`, dashed or not, top
    // level or nested — is not a WDL form. Only `min`/`work`/`every` and the
    // brace form `{ … }` carry a body after the colon (handled above and in
    // `expandInline`); every other kind opens a block and takes its body on the
    // next line, indented. With no rule to read it, `tryStep` swallows the whole
    // string as a movement name and nothing is said — a silent mis-parse: an
    // AMRAP scored as one open-ended movement, `wdl check` clean. It still parses
    // as that held step (the text survives, as an unresolvable name always does),
    // but loudly now. Supporting the one-liner instead is a grammar/spec change
    // with round-trip and whiteboard-readability cost, for a form no corpus,
    // spec or template file writes — left as a parser/spec question.
    //
    // The bounded interrupt overlay — `every 1min until failure: 5 Burpee`,
    // `every 90s x 5: 3 Power Clean` — is read below by handing its head to the
    // grammar's `every` production; `opensBlock` above now recognizes those bound
    // tails so the dash is stripped and this diagnostic steps aside for them.
    // `Tabata Row` is a whole Tabata on one line, and not a movement.
    if (!opensBlock && /\btabata/i.test(undashed) && !bareHeader(undashed)) {
      const one = wdl().tryTabataLine(undashed);
      if (one.ok) {
        const { said, step } = one.value;
        const block = this.blank(line, 'section');
        block.name = said.name;
        block.made = true;
        block.children = [this.holdStray(this.parseStep(step, { ...line, comments: [] }), line)];
        if (this.clocked(block, said, [], line)) return block;
        return this.holdStray(this.parseStep(undashed, line), line);
      }
    }

    if (!opensBlock) {
      const stepText = text.replace(/^-\s+/, '');
      const colon = stepText.indexOf(':');
      if (colon > 0 && restOf(stepText) === undefined) {
        const before = stepText.slice(0, colon);
        const probe = wdl().tryHeader(before, line);
        // A recognized kind — not the catch-all `headerName`, which sets a `name`
        // on a plain `sequence` and matches any prose, so `- 1:30 Row` and
        // `- 10 Thruster, note: "x"` never trip this. A section *does* trip it,
        // fixed word or bare custom label alike: `conditioning: 10 Push-Up` and
        // `Barbell movements: 10 Push-Up` both want their body on the next line.
        // An `every …:` head that reads as a clock is the overlay and is read
        // below — no diagnostic.
        const isOverlay = /^every\s/i.test(before) && probe.ok && probe.value.type === 'clock';
        if (probe.ok && !isOverlay && !(probe.value.name && probe.value.type !== 'section')) {
          this.errors.push({
            line: line.line,
            message: `\`${before.trim()}:\` opens a block — put its body on the next line, `
              + 'indented, or use the brace form `{ … }`. Only `min`, `work` and `every` '
              + 'carry a body after the colon.',
            text: line.text,
          });
        }
      }
    }

    const rest = opensBlock ? undefined : restOf(text);
    if (rest !== undefined) return this.holdStray(this.parseRest(rest, line), line);
    if (/^-\s+/.test(text)) return this.holdStray(this.parseStep(text.replace(/^-\s+/, ''), line), line);

    // `every 1min: 5 Burpee` with inline body is an interrupt overlay (spec §5.8);
    // `choice:` with alternatives under it. Still one step — the athlete does
    // one of them, so it takes one place in the order and counts once — but the
    // block form exists because three options each with their own measure is a
    // mouthful on one line, so the shape is remembered rather than normalised
    // back to the shape it was written to avoid.
    if (/^choice:$/i.test(text)) {
      const opts = line.children
        .map((c) => this.holdStray(this.parseStep(c.text.replace(/^-\s*/, ''), c), c))
        .filter((o) => o.movement)
        // `- 800m Run or 25cal Bike` under it is two of the choices.
        .flatMap((o) => (o.options ? alternatives(o) : [o]));
      if (!opts.length) {
        this.errors.push({ line: line.line, message: '`choice:` with nothing to choose between', text: line.text });
        return undefined;
      }
      // The comments over `choice:` are the step's; one over an alternative is its own.
      const step = readAlternatives(opts, false);
      step.line = line.line;
      step.comments = line.comments;
      return step;
    }

    // `every <interval>: <body>` on one line is an interrupt overlay (spec §5.8),
    // and the interval carries the same bound tails a clock-driven block header
    // takes (spec §5.5) — `every 90s x 5:`, `every 90s for 12min:`,
    // `every 1min until failure:`, or nothing. The head before the colon is read
    // by the grammar's own `every` production through `tryHeader` rather than a
    // second bound parser here — that is the whole point of "the parser is the
    // grammar" — and the bound it lands on the block (`every`, `count`,
    // `duration`, `untilFailure`) is copied straight onto the `Interrupt`, which
    // carries those same field names. A colon with nothing after it
    // (`every 90s x 5:` with indented children) is the *block* form and falls
    // through to the header branch below.
    const every = text.match(EVERY_BODY);
    if (every) {
      const hdr = wdl().tryHeader(every[1], line);
      if (hdr.ok && hdr.value.type === 'clock') {
        const b = hdr.value;
        return {
          node: 'interrupt',
          every: b.every ?? { kind: 'duration', seconds: 60 },
          ...(b.count !== undefined ? { count: b.count } : {}),
          ...(b.duration ? { duration: b.duration } : {}),
          ...(b.untilFailure ? { untilFailure: true } : {}),
          body: [this.parseStep(every[2].replace(/^-\s+/, ''), line)],
          comments: line.comments, line: line.line,
        } as Interrupt;
      }
    }

    // `min 1: 12cal Row` / `work 20s: Burpee` — header with inline single child
    const m = text.match(CHILD_BODY);
    if (m) {
      const block = this.parseHeader(m[1], line);
      const off = restOf(m[2]);
      const child = off !== undefined
        ? this.parseRest(off, line)
        : this.parseStep(m[2].replace(/^-\s+/, ''), line);
      block.children.push(child);
      return block;
    }

    if (text.endsWith(':')) {
      const block = this.parseHeader(text, line);
      if (line.adopted) block.adopted = true;
      if (bare) block.bare = true;
      let { tabata } = block;
      delete block.tabata;
      const facts: string[] = [];
      for (const k of kids) {
        // A `score:` nested inside a block belongs to that block; at the top
        // level it belongs to the workout. One rule, no ambiguity with siblings.
        const kt = k.text.trim();
        const score = readScore(kt);
        if (score) {
          block.score = score;
          nestedScoreFields(k.children, this.errors);
          continue;
        }
        const loads = readLoadsLine(k, block.loads, this.errors);
        if (loads) { block.loads = loads; continue; }
        if (readRestsLine(k, block, this.errors)) continue;
        // Which score an `on cap:` qualifies is a question about several lines,
        // so the grammar reads the line and the answer is here: the one above it.
        // With no score above it the line is not a qualifier at all and falls
        // through to the step grammar, which is what it did before.
        const q = wdl().tryQualifier(kt);
        if (q.ok && block.score) { block.score[q.value.key] = q.value.text; continue; }
        if (tabata) {
          const inRounds = k.opens && bareHeader(k.text.replace(/:$/, ''))?.type === 'repeat' ? k.children : [];
          for (const l of [k, ...inRounds]) {
            const more = this.tabataFacts(l);
            if (!more) continue;
            tabata = alsoSaid(tabata, more);
            block.comments = [...block.comments, ...l.comments];
            facts.push(l.text.replace(/^-\s+/, ''));
            l.text = '';
          }
          if (!k.text) continue;
        }
        const n = this.parseNode(k);
        if (n) block.children.push(n);
      }
      const tailScore = tail ? readScore(tail) : null;
      if (tailScore) block.score = tailScore;
      restOfRounds(block);
      if (tabata) this.clocked(block, tabata, facts, line);
      return block;
    }

    // bare step (inline-expanded bodies, and single-step workouts)
    return this.holdStray(this.parseStep(text, line), line);
  }

  // ---------- Tabata ----------

  /**
   * Put a Tabata's clock in the block. Where there is nothing to put it in, or its rounds
   * don't come out, what the `facts` lines under the header said goes onto the header, so
   * that nothing is lost.
   */
  clocked(block: Block, said: TabataSaid, facts: string[], line: Line): boolean {
    const { used, wrong } = clockTabata(block, said);
    if (wrong) this.errors.push({ line: line.line, message: wrong, text: line.text });
    if (!used) block.name = [block.name, ...facts].join(', ');
    return !wrong;
  }

  /**
   * `20s on, 10s off` under `Tabata`, which says something of it and is no work. The
   * line may be in the `8 rounds` under it, which has taken the lines after it along.
   */
  tabataFacts(line: Line): TabataSaid | undefined {
    if (line.opens || line.children.length) return undefined;
    const got = wdl().tryTabataFacts(line.text.replace(/^-\s+/, ''));
    return got.ok ? got.value : undefined;
  }

  /**
   * Lines indented under a step, or a rest. Neither is a container or has a child
   * form, so each is text the language cannot read. They used to vanish — `check`
   * clean, `fmt` deleting them — which for `note: "easy"` lost what the author
   * wrote (DEC-038). Held verbatim on `Step.strayLines`, written back by `fmt`,
   * and reported as an error per line, the shape W1 gave an unreadable rest.
   */
  holdStray<T extends Step | Rest>(node: T, line: Line): T {
    const held: string[] = [];
    const walk = (kids: Line[], depth: number) => {
      for (const k of kids) {
        const pad = '  '.repeat(depth);
        for (const c of k.comments) held.push(`${pad}// ${c}`);
        held.push(`${pad}${k.text}`);
        this.errors.push({
          line: k.line,
          message: `\`${k.text}\` is indented under a ${node.node}, and a ${node.node} takes no child lines — `
            + `kept as written, read by nothing. ${node.node === 'rest' ? 'Put a note after `//`.'
              : 'Put a note on the step line: `, note: "…"`.'}`,
          text: k.text,
        });
        walk(k.children, depth + 1);
      }
    };
    walk(line.children, 0);
    if (held.length) node.strayLines = held;
    return node;
  }
}

/**
 * A `score:` line, if this is one.
 *
 * The grammar's `scoreLine` carries its own keyword, so it selects the lines it
 * applies to and this returns `null` for everything else — which is why the
 * callers below ask it rather than testing a regex first and then reading.
 */
function readScore(text: string): Score | null {
  const got = wdl().tryScore(text);
  return got.ok ? got.value : null;
}

/**
 * A `loads:` line, if this is one (spec §7.2), added to the one this block or workout
 * had before. The entries may stand on lines of their own, indented under it.
 */
function readLoadsLine(line: Line, before: LoadsLine | undefined, errors: ParseError[]): LoadsLine | null {
  const got = wdl().tryLoads(line.text.trim().replace(/^-\s+/, ''));
  if (!got.ok) return null;
  const out: LoadsLine = before ?? { items: [], comments: [], line: line.line };
  out.items.push(...got.value);
  out.comments.push(...line.comments);
  for (const c of line.children) {
    const text = c.text.replace(/^-\s+/, '');
    const own = wdl().tryLoads(`loads: ${text}`);
    out.items.push(...(own.ok ? own.value : [{ of: '', targets: [], unread: text }]));
    out.comments.push(...c.comments);
    for (const k of c.children) {
      errors.push({ line: k.line, text: k.text, message: `\`${k.text}\` is indented under an entry of \`loads:\`, which takes no lines of its own` });
    }
  }
  return out;
}

/**
 * A `rest 2min between sets` line, if this is one, put on the block or workout it is in
 * (spec §6.1).
 */
function readRestsLine(line: Line, into: { rests?: Rest }, errors: ParseError[]): boolean {
  const text = line.text.trim().replace(/^-\s+/, '');
  if (!saysRests(text)) return false;
  const got = wdl().tryRests(text, line);
  if (!got.ok) return false;
  for (const c of line.children) {
    errors.push({ line: c.line, text: c.text, message: `\`${c.text}\` is indented under the rest between sets, which takes no lines of its own` });
  }
  if (into.rests) {
    errors.push({
      line: line.line, text: line.text,
      message: `\`${restsText(into.rests)}\` already says the rest between sets here. Put another one on the line of its own sets `
        + '(`5x5 Back Squat, rest 3min`), or indent it in the part it is for',
    });
  } else into.rests = got.value;
  return true;
}

/**
 * Right in `5 sets:` the rest between sets is the rest between those, which is what a
 * `rest` line there has always been. Where its steps have sets of their own it is theirs.
 */
function restOfRounds(block: Block): void {
  if (!block.rests || !['repeat', 'ladder', 'attempts'].includes(block.type)) return;
  if (block.children.some((c) => c.node === 'rest' || hasSets(c))) return;
  block.children.push(block.rests);
  delete block.rests;
}

/**
 * A `score:` line has no children, and a line indented under one is reported.
 *
 * **The nested block form is not part of WDL 0.1**, decided 2026-08-15 — spec
 * §9.5 and §9.6 illustrated it for a while and the prose was corrected, not the
 * parser. A compound score has two spellings, sibling lines and inline braces,
 * and they cover the two cases that exist: a few lines, or one line. An indented
 * key-and-value block under `score:` is a third spelling of the same three
 * fields, and it is the one you would not write on a whiteboard — the same
 * objection that made a canonical output with braces around a compound score a
 * *bug* rather than a formatting choice.
 *
 * What is *not* acceptable either way is the old behaviour: the children were
 * never looked at, so `primary: time` and `on cap: reps` vanished without a word
 * while `wdl check` said ok. A form the language declines is still a form
 * somebody wrote, so it is named and the spelling to use is named with it.
 */
function nestedScoreFields(children: Line[], errors: ParseError[]): void {
  for (const c of children) {
    errors.push({
      line: c.line,
      text: c.text,
      message: `\`${c.text.trim()}\` is indented under \`score:\` — a score's fields are `
        + 'sibling lines (`score: time`, then `on cap: reps`) or inline braces '
        + '(`score: {primary: time, on cap: reps}`), never a nested block',
    });
  }
}

/**
 * `on cap:` and `tiebreak:` qualify the score above them, so one with no score
 * above it qualifies nothing. It used to fall through to the step grammar and
 * become a movement called `tiebreak: time + rounds` — which parsed, validated,
 * and turned up in the cue list as something to do.
 */
const orphan = (line: { line: number; text: string }, key: string): ParseError => ({
  line: line.line,
  text: line.text,
  message: `\`${key}:\` has no \`score:\` above it to qualify — add one, or drop this line`,
});

/**
 * Take a `score:` / `on cap:` / `tiebreak:` line that was never indented back out
 * to the top level, in source order. A `loads:` line goes with them, for the same
 * reason: in a flat file it is said of the workout.
 *
 * Adoption (spec §2) moves *work* into the block it was written flat under, which
 * is what the rule is for. A score is not work — it is a statement about the
 * thing as a whole, and in a flat file the only whole that can be reached is the
 * workout. **Absorbing one does damage rather than merely misplacing it**:
 * `for time:` is stored as a sequence carrying an *implied* `time` score, so a
 * `score: rounds` landing on it overwrites the header's own kind and the block
 * comes back out as `sequence:`. Indent a score to put it on a block.
 *
 * *Corrected 2026-08-15, the day the adoption rule landed. It first accepted
 * absorption for every kind of line, which measured harmless on a one-block
 * AMRAP; a real workout with a `for time:` buy-in and a trailing `score:` showed
 * what it costs. Found by typing it into the builder, not by the suite.*
 */
function liftScores(roots: Line[]): Line[] {
  const lifted: Line[] = [];
  const walk = (nodes: Line[]) => {
    for (const n of nodes) {
      const kept = n.children.filter((c) => {
        const t = c.text.trim();
        // First in its block, the rest between sets is that block's: a flat file may have one for each part.
        const rests = saysRests(t) && c !== n.children.find((k) => !wdl().tryLoads(k.text.trim()).ok);
        if (!c.adopted || !(readScore(t) || wdl().tryQualifier(t).ok || wdl().tryLoads(t).ok || rests)) return true;
        lifted.push(c);
        return false;
      });
      n.children = kept;
      walk(kept);
    }
  };
  walk(roots);
  return lifted;
}

const everyLine = (lines: Line[]): Line[] => lines.flatMap((l) => [l, ...everyLine(l.children)]);

/**
 * Whether the line after `loads: KB 50lb` may be meant for it: `DB 30lb`. It is work, since the
 * steps of a block may stand deeper than a `loads:` line that is flush with the header.
 */
function goesOn(line: Line, next: Line | undefined): boolean {
  if (!next || line.children.length) return false;
  const comma = line.text.trimEnd().endsWith(',');
  if (!comma && (next.indent <= line.indent || /^-\s|@/.test(next.text))) return false;
  const text = next.text.replace(/^-\s+/, '');
  const got = wdl().tryLoads(`loads: ${text}`);
  return got.ok && got.value.every((i) => i.unread === undefined && (isImplement(i.of) || /\d\s*(?:lbs?|kgs?|pood|in|cm|ft|["#])/i.test(text)));
}

export function parse(source: string): { workout: Workout; errors: ParseError[] } {
  const p = new Parser();
  const workout: Workout = { node: 'workout', directives: {}, body: [], comments: [] };
  const tree = readTree(source);
  const inOrder = everyLine(tree);
  const roots = [...tree, ...liftScores(tree)];

  for (const line of roots) {
    const text = line.text.trim();

    if (!text) { workout.comments.push(...line.comments); continue; }

    // `@id`, `# Fran` — each carries its own marker, so like the score line the
    // grammar's rules select the lines they apply to and there is nothing to
    // test for first.
    const dm = wdl().tryDirective(text);
    if (dm.ok) { workout.directives[dm.value.key] = dm.value.value; continue; }
    const title = wdl().tryTitle(text);
    if (title.ok) { workout.title = title.value; continue; }
    const score = readScore(text);
    if (score) {
      // A second one used to overwrite the first without a word, so a workout
      // scored two ways kept whichever was written last and then failed
      // validation over a score its author had not chosen as the primary.
      if (workout.score) {
        p.errors.push({
          line: line.line, text: line.text,
          message: `already scored by \`${workout.score.primary}\` — a workout has one score; `
            + 'put the other on the block it belongs to, or use `tiebreak:`',
        });
        continue;
      }
      workout.score = score;
      nestedScoreFields(line.children, p.errors);
      continue;
    }
    const loads = readLoadsLine(line, workout.loads, p.errors);
    if (loads) { workout.loads = loads; continue; }
    if (readRestsLine(line, workout, p.errors)) continue;
    // `on cap:` and `tiebreak:` are continuations of the score above them.
    const cont = wdl().tryQualifier(text);
    if (cont.ok) {
      if (workout.score) { workout.score[cont.value.key] = cont.value.text; continue; }
      p.errors.push(orphan(line, cont.value.key === 'onCap' ? 'on cap' : 'tiebreak'));
      continue;
    }
    // `variants:` opens a table. *Which* variant a field belongs to is a
    // question about several lines, so the grammar reads `women:` and
    // `load: 65lb` and this puts one inside the other — the same division that
    // leaves `on cap:` attaching to its score up here.
    if (/^variants:$/i.test(text)) {
      workout.variants = {};
      for (const v of line.children) {
        const vt = v.text.trim();
        const variant = wdl().tryVariant(vt);
        if (!variant.ok) {
          p.errors.push({ line: v.line, message: `unreadable variant "${vt}"`, text: v.text });
          continue;
        }
        // Inline braces, or a field per indented line. Two spellings because one
        // variant with one field is a line where three with three is a table.
        const fields = variant.value.fields
          ?? v.children.flatMap((c) => {
            const f = wdl().tryField(c.text.trim());
            if (f.ok) return [f.value];
            p.errors.push({ line: c.line, message: `unreadable variant field "${c.text.trim()}"`, text: c.text });
            return [];
          });
        const entries: Record<string, string> = {};
        for (const f of fields) entries[f.key] = f.value;
        workout.variants[variant.value.name] = entries;
      }
      continue;
    }

    const node = p.parseNode(line);
    if (node) workout.body.push(node);
  }

  for (const l of loadsLines(workout)) {
    const at = inOrder.findIndex((n) => n.line === l.line);
    const next = inOrder[at + 1];
    if (at >= 0 && goesOn(inOrder[at], next)) l.next = { line: next.line, text: next.text.replace(/^-\s+/, '') };
  }

  return { workout, errors: p.errors };
}
