import Toybox.Lang;

// Where you are in the workout, and every move that got you there.
//
// This is the cursor of apps/display/board.js and the trail of apps/display/session.js,
// for a list that WEX prepared (apps/display/watch.js). A change to when the board
// moves is a change here too. Everything else, what counts as a time included, is
// worked out on WEX from the moves.
//
// packages/core/test/watch.test.ts turns this file into JavaScript and runs it, so
// that a computer without Garmin's tools can check it. It knows the rules of session.js
// and not board.js itself. That takes a plain style: no
// symbols or enums, `self.` before every field and method, no division, no comparing
// of strings, and types written as `as Name`.
//
// All times are whole milliseconds. `now` is System.getTimer(), and `total` is the
// workout's own clock, which stands still in a pause.

const BY_START = 0;
const BY_PRESS = 1;
const BY_CLOCK = 2;
const BY_CUT = 3;
const BY_GO = 4;

// What starts the clock of a timed movement: nothing to wait for, a press, or else a
// moment, as the total it is due at.
const AT_ONCE = -1;
const FOR_PRESS = -2;

const HOW_DONE = 0;
const HOW_CUT = 1;
const HOW_CAP = 2;
const HOW_HELD = 3;

// What a tick did, for the buzz.
const MOVED_NOT = 0;
const MOVED_ON = 1;
const MOVED_GO = 2;
const MOVED_END = 3;

// A press this soon after a clock started was meant for what was there before.
const MEANT_BEFORE = 700;
// Forward again this soon after Back, and Back was the slip.
const REDO = 3000;
// Back this soon after the finish, and the finish was the slip.
const STILL_GOING = 60000;

class Mark {
    var cue as Number;
    var lap as Number;
    var at as Number;
    var by as Number;
    var starts as Number;

    function initialize(cue_ as Number, lap_ as Number, at_ as Number, by_ as Number, starts_ as Number) {
        self.cue = cue_;
        self.lap = lap_;
        self.at = at_;
        self.by = by_;
        self.starts = starts_;
    }
}

class Walk {
    var cues as Array;
    var cycles as Array;
    var cap as Number;

    // The cue it is on, -1 before the start and one past the last after the end.
    var at as Number = -1;
    var lap as Number = 0;
    var marks as Array = [];
    var running as Boolean = false;
    var ended as Boolean = false;
    var endAt as Number = 0;
    var endHow as Number = 0;
    // How long the clock stood still.
    var paused as Number = 0;

    private var undone as Array = [];
    private var touched as Number = 0;
    // The total at which this cue's own clock began.
    private var cueFrom as Number = 0;
    private var led as Boolean = false;
    private var startedAt as Number = 0;
    private var held as Number = 0;
    private var pausedAt as Number = 0;
    // The finish was pressed, with the clock going.
    var endPressed as Boolean = false;
    // The finish that Back took away, and when it did; -1 for none.
    private var slipAt as Number = -1;
    private var slipTouched as Number = 0;

    function initialize(plan as Dictionary) {
        self.cues = plan["cues"] as Array;
        self.cycles = plan["cycles"] as Array;
        self.cap = -1;
        if (plan["cap"] != null) {
            self.cap = plan["cap"] as Number;
        }
    }

    // --- what the screen asks ------------------------------------------------

    function total(now as Number) as Number {
        if (self.running) {
            return now - self.startedAt;
        }
        return self.held;
    }

    // The cue on the screen: the first one before the start, and nothing after the end.
    function cue() as Dictionary? {
        var i = self.at;
        if (i < 0) {
            i = 0;
        }
        if (i >= self.cues.size()) {
            return null;
        }
        return self.cues[i] as Dictionary;
    }

    function last() as Mark {
        return self.marks[self.marks.size() - 1] as Mark;
    }

    function begun() as Boolean {
        return self.at >= 0;
    }

    // It stands at a timed movement whose clock waits for a press.
    function holding() as Boolean {
        return self.begun() && !self.ended && self.last().starts == FOR_PRESS;
    }

    // Milliseconds on this cue's own clock.
    function onCue(now as Number) as Number {
        if (!self.begun() || self.last().starts != AT_ONCE) {
            return 0;
        }
        return self.total(now) - self.cueFrom;
    }

    // Milliseconds in this round, the innermost one that has more than this one movement,
    // or -1 where there is none.
    function onRound(now as Number) as Number {
        if (!self.begun() || self.ended) {
            return -1;
        }
        var deep = self.roundAt(self.last().cue);
        return deep < 0 ? -1 : self.total(now) - self.roundFrom(self.marks.size() - 1, deep);
    }

    // How deep that round is among those that a cue is in, or -1.
    private function roundAt(cue as Number) as Number {
        var from = self.innermost(cue);
        for (var deep = from; deep >= 0; deep--) {
            if (self.sharedAt(cue - 1, cue, deep) || self.sharedAt(cue + 1, cue, deep)) {
                return deep;
            }
            if (self.circles(cue)) {
                return -1;
            }
        }
        return -1;
    }

    // The deepest round to look at. Where a section goes round until something ends it, that is
    // its own, and not the rounds in it: it is the one that counts there.
    private function innermost(cue as Number) as Number {
        var list = (self.cues[cue] as Dictionary)["rounds"] as Array;
        var deep = list.size() - 1;
        if (self.circles(cue)) {
            while (deep > 0 && (list[deep] as Array)[2] != 0) {
                deep--;
            }
        }
        return deep;
    }

    private function circles(cue as Number) as Boolean {
        return self.cycleAt(cue) >= 0;
    }

    // Which round this is, of how many, and what it is called: that round, or the innermost of
    // one movement each. 0 of them where nobody knows how many, and nothing where there is none.
    function roundsHere() as Array {
        var cue = self.here();
        var list = (self.cues[cue] as Dictionary)["rounds"] as Array;
        if (list.size() == 0) {
            return [];
        }
        var deep = self.roundAt(cue);
        var r = list[deep < 0 ? self.innermost(cue) : deep] as Array;
        if (r[2] == 0) {
            return [self.lap + 1, 0, r[0]];
        }
        return [r[1], r[2], r[0]];
    }

    // Which cue of that round it stands at, counted from 0, and how many there are. Where the
    // workout has no rounds it is of all of it. Nothing where there is only one movement in it.
    function stepsHere() as Array {
        var cue = self.here();
        var deep = self.roundAt(cue);
        var on = 0;
        var all = 0;
        var moves = 0;
        for (var i = 0; i < self.cues.size(); i++) {
            var other = self.cues[i] as Dictionary;
            if (deep < 0) {
                if ((other["rounds"] as Array).size() > 0) {
                    return [];
                }
            } else if (!self.sharedAt(i, cue, deep)) {
                continue;
            }
            if (i == cue) {
                on = all;
            }
            all++;
            if (other["rest"] != true) {
                moves++;
            }
        }
        if (moves < 2) {
            return [];
        }
        return [on, all];
    }

    private function here() as Number {
        if (self.at < 0) {
            return 0;
        }
        return self.at < self.cues.size() ? self.at : self.cues.size() - 1;
    }

    // How long the section that repeats is, where it has a clock, or -1.
    function sectionLong() as Number {
        var c = self.cycleAt(self.at);
        if (c < 0 || (self.cycles[c] as Dictionary)["window"] == null) {
            return -1;
        }
        return (self.cycles[c] as Dictionary)["window"] as Number;
    }

    // When the round that this mark is in began.
    private function roundFrom(i as Number, deep as Number) as Number {
        var here = self.marks[i] as Mark;
        while (i > 0 && self.sameRound(self.marks[i - 1] as Mark, here, deep)) {
            i--;
        }
        return (self.marks[i] as Mark).at;
    }

    // `2 of 3` for the round that a mark is in, the innermost, or nothing.
    function roundWas(i as Number) as String {
        var mark = self.marks[i] as Mark;
        var list = (self.cues[mark.cue] as Dictionary)["rounds"] as Array;
        if (list.size() == 0) {
            return "";
        }
        var deep = self.roundAt((self.marks[i] as Mark).cue);
        var r = list[deep < 0 ? list.size() - 1 : deep] as Array;
        return r[2] == 0 ? "" + (mark.lap + 1) : "" + r[1] + " of " + r[2];
    }

    // Milliseconds that round took, where it ended with this mark, or -1.
    function roundTook(i as Number) as Number {
        var deep = self.roundAt((self.marks[i] as Mark).cue);
        if (deep < 0) {
            return -1;
        }
        if (i + 1 < self.marks.size()) {
            var then = self.marks[i + 1] as Mark;
            return self.sameRound(then, self.marks[i] as Mark, deep) ? -1 : then.at - self.roundFrom(i, deep);
        }
        return self.ended && self.endHow == HOW_DONE ? self.endAt - self.roundFrom(i, deep) : -1;
    }

    // Whether two cues are in one round, as deep as this, if it is on the same pass.
    private function sharedAt(i as Number, k as Number, deep as Number) as Boolean {
        if (i < 0 || i >= self.cues.size()) {
            return false;
        }
        var one = (self.cues[i] as Dictionary)["rounds"] as Array;
        var other = (self.cues[k] as Dictionary)["rounds"] as Array;
        if (one.size() <= deep) {
            return false;
        }
        for (var d = 0; d <= deep; d++) {
            if ((one[d] as Array)[1] != (other[d] as Array)[1] || (one[d] as Array)[2] != (other[d] as Array)[2]) {
                return false;
            }
        }
        return !self.loops(other, deep) || self.cycleAt(i) == self.cycleAt(k);
    }

    // Whether a round, or one around it, comes again until a clock ends it. Its number is then
    // the pass, and not in the list.
    private function loops(rounds as Array, deep as Number) as Boolean {
        for (var d = 0; d <= deep; d++) {
            if ((rounds[d] as Array)[2] == 0) {
                return true;
            }
        }
        return false;
    }

    private function sameRound(was as Mark, here as Mark, deep as Number) as Boolean {
        if (!self.sharedAt(was.cue, here.cue, deep)) {
            return false;
        }
        return was.lap == here.lap || !self.loops((self.cues[here.cue] as Dictionary)["rounds"] as Array, deep);
    }

    // What is left of a cue that a clock ends, or -1 for one that a press ends.
    function cueLeft(now as Number) as Number {
        var cue = self.cue();
        if (cue == null || cue["ms"] == null) {
            return -1;
        }
        var left = (cue["ms"] as Number) - self.onCue(now);
        if (left < 0) {
            return 0;
        }
        return left;
    }

    // What is left until the clock of this round starts, for one reached early, or -1.
    function untilRound(now as Number) as Number {
        if (!self.begun() || self.ended) {
            return -1;
        }
        var due = self.due(self.marks.size() - 1);
        if (due <= self.total(now)) {
            return -1;
        }
        return due - self.total(now);
    }

    // What is left of this round, where rounds are on a cadence, or -1. It reads 0
    // once the round has run over.
    function roundLeft(now as Number) as Number {
        if (!self.begun() || self.ended) {
            return -1;
        }
        var here = self.last();
        var every = (self.cues[here.cue] as Dictionary)["every"] as Dictionary?;
        if (every == null) {
            return -1;
        }
        var ends = self.blockFrom(self.marks.size() - 1, every) + self.roundOf(here, every) * (every["every"] as Number);
        if (ends < self.total(now)) {
            return 0;
        }
        return ends - self.total(now);
    }

    // The round that is on a cadence, as [word, round], or nothing where there is none. It is
    // the one that `untilRound` and `roundLeft` are about, and can have rounds of its own in it.
    function interval() as Array {
        if (!self.begun() || self.ended) {
            return [];
        }
        var here = self.last();
        var cue = self.cues[here.cue] as Dictionary;
        var every = cue["every"] as Dictionary?;
        if (every == null) {
            return [];
        }
        var round = self.roundOf(here, every);
        var list = cue["rounds"] as Array;
        var word = (list[0] as Array)[0];
        for (var i = 0; i < list.size(); i++) {
            var r = list[i] as Array;
            if ((every["loops"] as Boolean) ? r[2] == 0 : (r[2] != 0 && r[1] == round)) {
                word = r[0];
            }
        }
        return [word, round];
    }

    // What is left of the section that repeats, where it has a clock, or -1.
    function sectionLeft(now as Number) as Number {
        var c = self.cycleAt(self.at);
        if (c < 0 || self.ended) {
            return -1;
        }
        var cycle = self.cycles[c] as Dictionary;
        if (cycle["window"] == null) {
            return -1;
        }
        var left = (cycle["window"] as Number) - (self.total(now) - self.sectionFrom(cycle));
        if (left < 0) {
            return 0;
        }
        return left;
    }

    // The cue after this one, in the order of the list, or null where there is none.
    function next() as Dictionary? {
        var i = self.at;
        if (i < 0) {
            i = 0;
        }
        var c = self.cycleAt(i);
        i = i + 1;
        if (c >= 0) {
            var cycle = self.cycles[c] as Dictionary;
            if (i >= (cycle["to"] as Number)) {
                i = cycle["from"] as Number;
            }
        }
        if (i >= self.cues.size()) {
            return null;
        }
        return self.cues[i] as Dictionary;
    }

    // Which round, from the outermost: [word, round, of], with 0 for a count nobody knows.
    function rounds() as Array {
        var cue = self.cue();
        var out = [];
        if (cue == null) {
            return out;
        }
        var list = cue["rounds"] as Array;
        for (var i = 0; i < list.size(); i++) {
            var r = list[i] as Array;
            var n = r[1] as Number;
            if (r[2] == 0) {
                n = self.lap + 1;
            }
            out.add([r[0], n, r[2]]);
        }
        return out;
    }

    // Rounds done of the one section that repeats, or -1 where there is none, or two.
    function passes() as Number {
        if (self.cycles.size() != 1) {
            return -1;
        }
        var cycle = self.cycles[0] as Dictionary;
        for (var i = self.marks.size() - 1; i >= 0; i--) {
            if (self.inside(cycle, self.marks[i] as Mark)) {
                return (self.marks[i] as Mark).lap;
            }
        }
        return 0;
    }

    // Whether that section is the whole workout.
    function allRounds() as Boolean {
        if (self.cycles.size() != 1) {
            return false;
        }
        var cycle = self.cycles[0] as Dictionary;
        return cycle["from"] == 0 && cycle["to"] == self.cues.size();
    }

    function inSection() as Boolean {
        return self.begun() && !self.ended && self.cycleAt(self.at) >= 0;
    }

    // The run, as `readRun` in apps/display/watch.js takes it: what was pressed and
    // when. `text` is the plan's own, and `began` is in seconds since 1970.
    function said(text as String, began as Number) as String {
        var out = "1." + text + "." + began + "." + ["d", "x", "c", "h"][self.endHow] + self.endAt
            + "." + self.paused + "." + self.last().cue + "." + self.last().lap + ".";
        var before = 0;
        for (var i = 0; i < self.marks.size(); i++) {
            var m = self.marks[i] as Mark;
            out = out + ["s", "p", "c", "x", "g"][m.by] + (m.at - before);
            before = m.at;
        }
        return out;
    }

    // --- what a button does --------------------------------------------------

    // `led_` says that a countdown came first, `now` when that was out.
    function begin(now as Number, led_ as Boolean) as Void {
        self.led = led_;
        self.running = true;
        self.startedAt = now;
        self.goTo(0, BY_START, 0);
    }

    // Next, or the start of a hold. False where it was too soon to have been meant.
    function press(now as Number) as Boolean {
        if (!self.begun() || self.ended || !self.running) {
            return false;
        }
        // A clock got there first: the press was for what that ended.
        if (self.tick(now) != MOVED_NOT) {
            return true;
        }
        var total = self.total(now);
        if (self.tooSoon(total)) {
            return false;
        }
        if (self.holding()) {
            self.mark(self.at, self.lap, total, BY_GO, AT_ONCE);
            self.arrived(total, false);
            return true;
        }
        self.forward(BY_PRESS, total, now);
        return true;
    }

    // Take the last move back, as if it had not been made, the finish included.
    function back(now as Number) as Boolean {
        if (!self.begun() || (self.ended && self.endHow == HOW_CAP)) {
            return false;
        }
        var total = self.total(now);
        if (!self.ended && !self.undo(total)) {
            return false;
        }
        var n = self.marks.size();
        if (n > 1) {
            // A hold that was over waits to be started again.
            var go = self.marks[n - 1] as Mark;
            var there = self.marks[n - 2] as Mark;
            var was = self.cues[go.cue] as Dictionary;
            if (go.by == BY_GO && there.starts == FOR_PRESS && total - go.at >= (was["ms"] as Number)) {
                self.undo(total);
            }
        }
        self.at = self.last().cue;
        self.lap = self.last().lap;
        self.slipAt = -1;
        if (self.ended) {
            self.ended = false;
            var since = now - self.pausedAt;
            if (self.endPressed && since < STILL_GOING) {
                self.running = true;
                self.startedAt = now - (self.endAt + since);
            }
            if (self.endHow == HOW_DONE) {
                self.slipAt = self.endAt;
                self.slipTouched = self.total(now);
            }
        }
        self.arrived(self.total(now), true);
        return true;
    }

    function pause(now as Number) as Void {
        if (self.running) {
            self.held = self.total(now);
            self.pausedAt = now;
            self.running = false;
        }
    }

    function resume(now as Number) as Void {
        if (!self.running && self.begun() && !self.ended) {
            self.paused = self.paused + (now - self.pausedAt);
            self.startedAt = now - self.held;
            self.running = true;
        }
    }

    // Leave the section that repeats, from wherever it stands.
    function leave(now as Number) as Void {
        if (self.inSection()) {
            // Where its clock had run out before, it ended then.
            var cycle = self.cycles[self.cycleAt(self.at)] as Dictionary;
            var when = self.total(now);
            var pressed = true;
            if (cycle["window"] != null && when >= self.sectionFrom(cycle) + (cycle["window"] as Number)) {
                when = self.sectionFrom(cycle) + (cycle["window"] as Number);
                pressed = false;
            }
            self.cut(when, now, pressed);
        }
    }

    // The person stops here, partway.
    function stop(now as Number) as Void {
        if (self.begun() && !self.ended) {
            self.finish(HOW_HELD, self.total(now), now, false);
        }
    }

    // --- what a clock does ---------------------------------------------------

    // One thing that time has brought about, the outermost deadline first. It says what,
    // and is asked again until nothing is left, since a watch may have been busy.
    function tick(now as Number) as Number {
        if (!self.running || !self.begun() || self.ended) {
            return MOVED_NOT;
        }
        var total = self.total(now);
        if (self.cap >= 0 && total >= self.cap) {
            self.finish(HOW_CAP, self.cap, now, false);
            return MOVED_END;
        }
        if (self.sectionLeft(now) == 0) {
            var cycle = self.cycles[self.cycleAt(self.at)] as Dictionary;
            self.cut(self.sectionFrom(cycle) + (cycle["window"] as Number), now, false);
            return self.ended ? MOVED_END : MOVED_ON;
        }
        var starts = self.last().starts;
        if (starts >= 0 && total >= starts) {
            self.mark(self.at, self.lap, starts, BY_GO, AT_ONCE);
            self.arrived(total, false);
            return MOVED_GO;
        }
        if (starts == AT_ONCE && self.cueLeft(now) == 0) {
            // It ended when its time did, and not when that was noticed.
            self.forward(BY_CLOCK, self.cueFrom + ((self.cue() as Dictionary)["ms"] as Number), now);
            return self.ended ? MOVED_END : MOVED_ON;
        }
        return MOVED_NOT;
    }

    // --- the moves -----------------------------------------------------------

    private function forward(by as Number, when as Number, now as Number) as Void {
        var c = self.cycleAt(self.at);
        var next = self.at + 1;
        if (c >= 0) {
            var cycle = self.cycles[c] as Dictionary;
            if (next >= (cycle["to"] as Number)) {
                self.lap = self.lap + 1;
                self.goTo(cycle["from"] as Number, by, when);
                return;
            }
        }
        if (next < self.cues.size()) {
            self.goTo(next, by, when);
            return;
        }
        // Finished, Back by mistake, and finished again: it ended when it first did.
        if (self.slipAt >= 0 && when - self.slipTouched < REDO
                && self.slipAt - self.last().at >= self.least(self.last().cue)) {
            when = self.slipAt;
        }
        self.finish(HOW_DONE, when, now, by == BY_PRESS);
    }

    private function cut(when as Number, now as Number, pressed as Boolean) as Void {
        var cycle = self.cycles[self.cycleAt(self.at)] as Dictionary;
        var to = cycle["to"] as Number;
        if (to < self.cues.size()) {
            self.goTo(to, BY_CUT, when);
        } else {
            self.finish(HOW_CUT, when, now, pressed);
        }
    }

    private function goTo(index as Number, by as Number, when as Number) as Void {
        if (self.cycleAt(index) != self.cycleAt(self.at)) {
            self.lap = 0;
        }
        self.at = index;
        self.slipAt = -1;
        var total = when;
        if (by != BY_START) {
            total = self.last().at;
            if (when > total) {
                total = when;
            }
        }
        self.mark(index, self.lap, total, by, AT_ONCE);
        self.arrived(total, false);
    }

    private function finish(how as Number, when as Number, now as Number, pressed as Boolean) as Void {
        self.ended = true;
        self.endHow = how;
        self.endAt = when;
        self.endPressed = pressed && self.running;
        self.slipAt = -1;
        if (self.running) {
            self.pausedAt = now;
        }
        self.held = when;
        self.running = false;
        if (how == HOW_DONE || how == HOW_CUT) {
            self.at = self.cues.size();
        }
    }

    // The clock of the cue it is on. Going back to a timed one finds what is left of it,
    // and starts it again only when nothing is.
    private function arrived(total as Number, again as Boolean) as Void {
        self.cueFrom = self.last().at;
        if (again) {
            var length = (self.cues[self.at] as Dictionary)["ms"];
            if (length != null && total - self.cueFrom >= (length as Number)) {
                self.cueFrom = total;
            }
        }
    }

    // --- the trail -----------------------------------------------------------

    private function mark(cue_ as Number, lap_ as Number, when as Number, by as Number, starts as Number) as Void {
        if (self.undone.size() > 0) {
            var was = self.undone[self.undone.size() - 1] as Mark;
            self.undone = self.undone.slice(0, self.undone.size() - 1);
            if (by != BY_GO && was.cue == cue_ && was.lap == lap_ && when - self.touched < REDO
                    && (was.by != BY_PRESS || was.at - self.last().at >= self.least(self.last().cue))) {
                self.marks.add(was);
                self.touched = when;
                return;
            }
        }
        self.undone = [];
        self.marks.add(new Mark(cue_, lap_, when, by, starts));
        if (by != BY_GO) {
            self.last().starts = self.startsBy();
        }
    }

    private function undo(total as Number) as Boolean {
        var n = self.marks.size();
        if (n < 2) {
            return false;
        }
        self.undone.add(self.marks[n - 1]);
        self.marks = self.marks.slice(0, n - 1);
        self.touched = total;
        return true;
    }

    // What starts the clock of the cue the last mark reached. WEX worked it out for
    // every way of getting there, and left the moments, which depend on the day.
    private function startsBy() as Number {
        var i = self.marks.size() - 1;
        var cue = self.cues[self.last().cue] as Dictionary;
        if (i == 0 || cue["ms"] == null || cue["rest"] != null) {
            return AT_ONCE;
        }
        if (cue["every"] != null) {
            var due = self.due(i);
            if (due > self.last().at) {
                return due;
            }
            return AT_ONCE;
        }
        if (cue["waits"] != null && (cue["waits"] as Array).indexOf((self.marks[i - 1] as Mark).cue) >= 0) {
            return FOR_PRESS;
        }
        return AT_ONCE;
    }

    // On a cadence, the total at which this round starts, for the mark that opens one
    // after the first, and -1 for any other.
    private function due(i as Number) as Number {
        var here = self.marks[i] as Mark;
        var every = (self.cues[here.cue] as Dictionary)["every"] as Dictionary?;
        if (every == null) {
            return -1;
        }
        var round = self.roundOf(here, every);
        if (round == 1) {
            return -1;
        }
        if (i > 0) {
            var was = self.marks[i - 1] as Mark;
            var each = (every["loops"] as Boolean) || (every["inside"] as Boolean);
            if (was.cue >= (every["from"] as Number) && was.cue < (every["to"] as Number)
                    && (was.lap == here.lap || !each)) {
                return -1;
            }
        }
        return self.blockFrom(i, every) + (round - 1) * (every["every"] as Number);
    }

    // Which round of its cadence a mark is in. The passes of a section are counted here.
    private function roundOf(here as Mark, every as Dictionary) as Number {
        if (every["loops"] as Boolean) {
            return here.lap + 1;
        }
        return every["round"] as Number;
    }

    // The total at which the block on this cadence began, for a mark that is in it.
    private function blockFrom(i as Number, every as Dictionary) as Number {
        var lap_ = (self.marks[i] as Mark).lap;
        for (var k = 0; k < i; k++) {
            var m = self.marks[k] as Mark;
            if (m.cue >= (every["first"] as Number) && m.cue < (every["last"] as Number)
                    && (m.lap == lap_ || !(every["inside"] as Boolean))) {
                return m.at;
            }
        }
        return (self.marks[i] as Mark).at;
    }

    // --- small questions -----------------------------------------------------

    private function tooSoon(total as Number) as Boolean {
        var m = self.last();
        return total - m.at < MEANT_BEFORE
            && (self.holding() || m.by == BY_GO || (m.by == BY_START && self.led));
    }

    // The least the work of a cue could take.
    private function least(i as Number) as Number {
        var quickest = (self.cues[i] as Dictionary)["least"];
        if (quickest == null) {
            return 1000;
        }
        return quickest as Number;
    }

    private function cycleAt(i as Number) as Number {
        for (var c = 0; c < self.cycles.size(); c++) {
            var cycle = self.cycles[c] as Dictionary;
            if (i >= (cycle["from"] as Number) && i < (cycle["to"] as Number)) {
                return c;
            }
        }
        return -1;
    }

    private function inside(cycle as Dictionary, m as Mark) as Boolean {
        return m.cue >= (cycle["from"] as Number) && m.cue < (cycle["to"] as Number);
    }

    // The total at which the present stay in a section began.
    private function sectionFrom(cycle as Dictionary) as Number {
        var i = self.marks.size() - 1;
        while (i > 0 && self.inside(cycle, self.marks[i - 1] as Mark)) {
            i--;
        }
        return (self.marks[i] as Mark).at;
    }
}
