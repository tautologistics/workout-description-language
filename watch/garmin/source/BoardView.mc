import Toybox.Activity;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;
import Toybox.System;
import Toybox.Time;
import Toybox.Time.Gregorian;
import Toybox.WatchUi;

// More bars than this in a row are too fine to count at a glance.
const MOST = 20;

// One screen at a time, drawn from fractions of the glass, since every model has its own
// size. The movement gets the largest type that holds it.
class BoardView extends WatchUi.View {
    private var board as Board;
    private var w as Number = 0;
    private var h as Number = 0;

    function initialize(board_ as Board) {
        View.initialize();
        self.board = board_;
    }

    function onUpdate(dc as Graphics.Dc) as Void {
        self.w = dc.getWidth();
        self.h = dc.getHeight();
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_BLACK);
        dc.clear();
        var page = self.board.page;
        if (page == PICK) {
            self.pick(dc);
        } else if (page == LEAD || page == WORK) {
            if (self.board.clocks) {
                self.clocks(dc);
            } else {
                self.movement(dc);
            }
        } else if (page == DONE) {
            self.done(dc);
        } else if (page == PAIR) {
            self.pair(dc);
        } else if (page == GETTING) {
            self.getting(dc);
        } else {
            self.sent(dc);
        }
    }

    // --- the screens ---------------------------------------------------------

    private function pick(dc as Graphics.Dc) as Void {
        var one = self.board.picked();
        var kind = one[0] as Number;
        var where = "WEX";
        if (kind == IS_SENT) {
            if (sentPlan(one[2] as String) == null) {
                // On the list, and fetched the next time the phone is near.
                where = "WEX, not here yet";
            } else {
                where = one[3] == true ? "WEX, always here" : "WEX, sent to you";
            }
        }
        self.line(dc, 0.14, where, Graphics.COLOR_LT_GRAY);
        if (kind == IS_RUN) {
            var run = one[2] as Array;
            var day = Gregorian.info(new Time.Moment(run[2] as Number), Time.FORMAT_MEDIUM);
            self.words(dc, 0.42, 0.28, one[1] as String, Graphics.COLOR_WHITE);
            self.line(dc, 0.62, up((run[1] as Number) * 1000) + "  " + day.month + " " + day.day, Graphics.COLOR_LT_GRAY);
        } else {
            self.words(dc, 0.46, 0.34, one[1] as String, Graphics.COLOR_WHITE);
        }
        var does = "START to begin";
        if (kind == IS_RUN) {
            does = "START to send it";
        } else if (kind == IS_CONNECT) {
            does = "START to connect";
        } else if (kind == IS_LOOK) {
            does = self.looks();
        }
        self.line(dc, 0.76, does, Graphics.COLOR_YELLOW);
        self.line(dc, 0.87, "" + (self.board.pick + 1) + " of " + self.board.choices(), Graphics.COLOR_LT_GRAY);
    }

    private function looks() as String {
        var look = self.board.link.look;
        if (look == LOOK_ASKING) {
            return "Looking";
        } else if (look == LOOK_NOTHING) {
            return "Nothing new";
        } else if (look == LOOK_FAILED) {
            return "No answer from WEX";
        }
        return "START to look";
    }

    private function pair(dc as Graphics.Dc) as Void {
        var link = self.board.link;
        self.line(dc, 0.12, "Connect to WEX", Graphics.COLOR_LT_GRAY);
        if (link.state == LINK_ASKING) {
            self.words(dc, 0.46, 0.34, "One moment", Graphics.COLOR_WHITE);
        } else if (link.state == LINK_WAITING) {
            self.number(dc, 0.32, link.check, Graphics.COLOR_WHITE);
            self.words(dc, 0.58, 0.28, "Press Connect on your phone if it shows this number", Graphics.COLOR_WHITE);
            self.line(dc, 0.79, "START to open it again", Graphics.COLOR_YELLOW);
        } else if (link.state == LINK_DONE) {
            self.words(dc, 0.46, 0.40, "Connected. What you do is saved to your sessions.", Graphics.COLOR_GREEN);
            self.line(dc, 0.79, "START for the list", Graphics.COLOR_YELLOW);
        } else {
            self.words(dc, 0.46, 0.40, "That didn't work. Is your phone near, and online?", Graphics.COLOR_WHITE);
            self.line(dc, 0.79, "START to try again", Graphics.COLOR_YELLOW);
        }
        if (link.state != LINK_DONE) {
            self.line(dc, 0.89, "BACK to the list", Graphics.COLOR_LT_GRAY);
        }
    }

    private function getting(dc as Graphics.Dc) as Void {
        self.line(dc, 0.14, self.board.title, Graphics.COLOR_LT_GRAY);
        if (self.board.absent) {
            self.words(dc, 0.46, 0.40, "It isn't on the watch yet, and your phone didn't answer.", Graphics.COLOR_WHITE);
            self.line(dc, 0.76, "START to try again", Graphics.COLOR_YELLOW);
        } else {
            self.words(dc, 0.46, 0.40, "Getting it from your phone", Graphics.COLOR_WHITE);
        }
        self.line(dc, 0.87, "BACK to the list", Graphics.COLOR_LT_GRAY);
    }

    private function movement(dc as Graphics.Dc) as Void {
        var now = System.getTimer();
        var walk = self.board.walk as Walk;
        var cue = walk.cue();
        if (cue == null) {
            return;
        }
        // The number that matters now, and what it is: the total, or in green what is left where
        // a clock runs down. The two small ones are the clocks that it isn't.
        var big = up(walk.total(now));
        var what = "total";
        var color = Graphics.COLOR_WHITE;
        var small = ["round", "movement"] as Array<String>;
        // What the big number leaves out where it is about less than the whole.
        var whole = walk.sectionLeft(now) >= 0 ? "left" : "total";
        var round = walk.roundsHere();
        var named = round.size() > 0 ? (round[2] as String).toLower() + " " + round[0] : "";
        // An interval can have rounds in it, and then it isn't the one that the bars show.
        var interval = walk.interval();
        var its = interval.size() > 0 ? (interval[0] as String).toLower() + " " + interval[1] : named;
        if (self.board.page == LEAD) {
            big = down(self.board.leadAt - now);
            what = "starts in";
            color = Graphics.COLOR_GREEN;
            small = [] as Array<String>;
        } else if (walk.holding()) {
            big = down(walk.cueLeft(now));
            what = "START when you are there";
            color = Graphics.COLOR_YELLOW;
            small = ["round", whole] as Array<String>;
        } else if (walk.untilRound(now) >= 0) {
            big = down(walk.untilRound(now));
            what = its + " starts in";
            color = Graphics.COLOR_YELLOW;
            small = [whole] as Array<String>;
        } else if (walk.cueLeft(now) >= 0) {
            big = down(walk.cueLeft(now));
            what = cue["rest"] == true ? "rest left" : "movement left";
            color = Graphics.COLOR_GREEN;
            small = ["round", whole] as Array<String>;
        } else if (walk.roundLeft(now) >= 0) {
            big = down(walk.roundLeft(now));
            what = "left in " + its;
            color = Graphics.COLOR_GREEN;
            small = ["movement", whole] as Array<String>;
        } else if (walk.sectionLeft(now) >= 0) {
            big = down(walk.sectionLeft(now));
            what = "left";
            color = Graphics.COLOR_GREEN;
        } else if (walk.cues.size() == 1) {
            // Its time is the total.
            small = [] as Array<String>;
        }
        var stands = self.board.page == WORK && !walk.running;
        if (stands) {
            what = "paused, START to go on";
            color = Graphics.COLOR_YELLOW;
        }
        self.pulse(dc);
        // From here down each takes the room it needs, by the sizes that the watch gives its
        // letters, and the movement gets what is left of it.
        var tall = dc.getFontHeight(Graphics.FONT_XTINY);
        var y = self.figures(dc, 0.218, big, color) + self.h * 0.02;
        self.line(dc, ((y + tall * 0.5) / self.h).toFloat(), what, color);
        y += tall + self.h * 0.008;
        // Where in the workout this is: the rounds, or the time where nobody knows how many
        // there will be, and under it the movements of this round.
        var steps = walk.stepsHere();
        if (round.size() > 0 && round[1] != 0 && walk.sectionLeft(now) < 0) {
            y = self.bars(dc, y, (round[0] as Number) - 1, round[1] as Number, true, walk.roundsDid());
        } else if (walk.sectionLeft(now) >= 0) {
            y = self.left(dc, y, walk.sectionLeft(now), walk.sectionLong());
        }
        if (steps.size() > 0) {
            y = self.bars(dc, y, steps[0] as Number, steps[1] as Number, false, walk.stepsDid());
        }
        var end = self.h * 0.725 - tall * 0.5;
        // Letters don't fill the height of their line, so it may be a little more than there is.
        self.words(dc, ((y + end) / 2 / self.h).toFloat(), ((end - y) / self.h + 0.02).toFloat(), cue["label"] as String, Graphics.COLOR_WHITE);
        self.line(dc, 0.725, stands ? "DOWN to stop" : self.coming(dc, walk), Graphics.COLOR_LT_GRAY);
        self.marks(dc, walk);
        if (self.board.page == LEAD) {
            self.line(dc, 0.82, "DOWN to stop", Graphics.COLOR_LT_GRAY);
            return;
        }
        var names = [] as Array<String>;
        var times = [] as Array<String>;
        for (var i = 0; i < small.size(); i++) {
            var name = small[i];
            var text = up(walk.total(now));
            if (name.equals("round")) {
                if (walk.onRound(now) < 0) {
                    continue;
                }
                text = up(walk.onRound(now));
                name = named;
            } else if (name.equals("movement")) {
                text = up(walk.onCue(now));
                // A round of one movement has the movement's time, and is what it is called then.
                if (round.size() > 0 && walk.onRound(now) < 0) {
                    name = named;
                }
            } else if (name.equals("left")) {
                text = down(walk.sectionLeft(now));
            }
            names.add(name);
            times.add(text);
        }
        if (names.size() == 1) {
            self.time(dc, 0.5, names[0], times[0]);
        } else if (names.size() == 2) {
            // Side by side, as far apart as the wider of each needs.
            var one = self.timeWide(dc, names[0], times[0]);
            var two = self.timeWide(dc, names[1], times[1]);
            var from = 0.5 - (one + two + 0.05) / 2;
            self.time(dc, (from + one / 2).toFloat(), names[0], times[0]);
            self.time(dc, (from + one + 0.05 + two / 2).toFloat(), names[1], times[1]);
        }
    }

    // How wide one of the small clocks is, as a part of the glass.
    private function timeWide(dc as Graphics.Dc, name as String, text as String) as Float {
        var over = dc.getTextWidthInPixels(name, Graphics.FONT_XTINY);
        var under = dc.getTextWidthInPixels(text, self.timeFont(text));
        return (over > under ? over : under) / self.w.toFloat();
    }

    // Two of an hour and more don't fit side by side in the larger type.
    private function timeFont(text as String) as Graphics.FontDefinition {
        return text.length() > 5 ? Graphics.FONT_XTINY : Graphics.FONT_TINY;
    }

    // The big number, and where the next thing can begin: the line that the figures stand on.
    private function figures(dc as Graphics.Dc, y as Float, text as String, color as Graphics.ColorType) as Float {
        self.number(dc, y, text, color);
        var font = Graphics.FONT_NUMBER_MILD;
        return (self.h * y - dc.getFontHeight(font) * 0.5 + Graphics.getFontAscent(font)).toFloat();
    }

    // The heart rate at the top, with a small heart before it.
    private function pulse(dc as Graphics.Dc) as Void {
        var info = Activity.getActivityInfo();
        var text = info == null || info.currentHeartRate == null ? "--" : "" + info.currentHeartRate;
        var r = self.w * 0.015;
        var gap = r;
        var wide = dc.getTextWidthInPixels(text, Graphics.FONT_XTINY);
        var x = self.w / 2 - (r * 4 + gap + wide) / 2 + r * 2;
        var y = self.h * 0.06;
        dc.setColor(Graphics.COLOR_RED, Graphics.COLOR_TRANSPARENT);
        dc.fillCircle(x - r * 0.95, y - r * 0.6, r);
        dc.fillCircle(x + r * 0.95, y - r * 0.6, r);
        dc.fillPolygon([[x - r * 1.8, y], [x + r * 1.8, y], [x, y + r * 2]]);
        self.put(dc, (x + r * 2 + gap + wide / 2) / self.w, 0.063, Graphics.FONT_XTINY, text, Graphics.COLOR_WHITE);
    }

    // One bar for each, as `on` of `all`: green is done, blue is the one it is on, and dark is ahead.
    // More than can be told apart are one bar that fills up. The blue one is taller, away from the
    // other row: `above` says which way that is. So it takes no room from the movement.
    // What was skipped is as dark as what is ahead, since it isn't done either, and a round that was partly
    // skipped is half green. `did` says so of each, and is empty where nothing was.
    // Gives back where the next thing can begin.
    private function bars(dc as Graphics.Dc, top as Float, on as Number, all as Number, above as Boolean, did as Array) as Float {
        var wide = self.w * 0.72;
        var x = (self.w - wide) / 2;
        var under = top + self.h * 0.03;
        var high = (self.h * 0.018).toNumber();
        var more = (self.h * 0.0092).toNumber();
        var from = above ? top - more : top;
        if (all > MOST) {
            var tip = wide / all < 5 ? 5 : wide / all;
            var at = (wide - tip) * on / (all - 1);
            dc.setColor(Graphics.COLOR_DK_GRAY, Graphics.COLOR_TRANSPARENT);
            dc.fillRectangle(x, top, wide, high);
            dc.setColor(Graphics.COLOR_GREEN, Graphics.COLOR_TRANSPARENT);
            dc.fillRectangle(x, top, at, high);
            dc.setColor(Graphics.COLOR_DK_GRAY, Graphics.COLOR_TRANSPARENT);
            for (var i = 0; i < did.size(); i++) {
                if (did[i] != DID_ALL) {
                    var part = (wide - tip) / (all - 1);
                    var half = did[i] == DID_SOME ? part / 2 : 0;
                    dc.fillRectangle(x + part * i + half, top, part - half, high);
                }
            }
            dc.setColor(Graphics.COLOR_BLUE, Graphics.COLOR_TRANSPARENT);
            dc.fillRectangle(x + at, from, tip, high + more);
            return under;
        }
        var gap = all > 12 ? 2 : 4;
        var each = (wide - gap * (all - 1)) / all;
        for (var i = 0; i < all; i++) {
            var done = i >= on ? DID_NONE : i < did.size() ? did[i] : DID_ALL;
            var color = done == DID_ALL ? Graphics.COLOR_GREEN : Graphics.COLOR_DK_GRAY;
            dc.setColor(i == on ? Graphics.COLOR_BLUE : color, Graphics.COLOR_TRANSPARENT);
            dc.fillRectangle(x + i * (each + gap), i == on ? from : top, each, i == on ? high + more : high);
            if (done == DID_SOME) {
                dc.setColor(Graphics.COLOR_GREEN, Graphics.COLOR_TRANSPARENT);
                dc.fillRectangle(x + i * (each + gap), top, each / 2, high);
            }
        }
        return under;
    }

    // The time of an AMRAP, which gets shorter.
    private function left(dc as Graphics.Dc, top as Float, ms as Number, of as Number) as Float {
        var wide = self.w * 0.72;
        var x = (self.w - wide) / 2;
        var high = (self.h * 0.018).toNumber();
        dc.setColor(Graphics.COLOR_DK_GRAY, Graphics.COLOR_TRANSPARENT);
        dc.fillRectangle(x, top, wide, high);
        dc.setColor(Graphics.COLOR_GREEN, Graphics.COLOR_TRANSPARENT);
        dc.fillRectangle(x, top, wide * ms / of, high);
        return top + self.h * 0.03;
    }

    // What comes next, clear of the sign beside it: without its weight where that is too
    // long, and then cut.
    private function coming(dc as Graphics.Dc, walk as Walk) as String {
        var next = walk.next();
        if (next == null) {
            return "last one";
        }
        var text = "next: " + (next["label"] as String);
        var lap = next["lap"] as Array?;
        var room = self.w * 0.7;
        if (lap != null && dc.getTextWidthInPixels(text, Graphics.FONT_XTINY) > room) {
            text = "next: " + lap[0] + " " + lap[1];
        }
        return self.cut(dc, text, room);
    }

    // One of the small clocks at the bottom, with its name over it.
    private function time(dc as Graphics.Dc, x as Float, name as String, text as String) as Void {
        self.put(dc, x, 0.803, Graphics.FONT_XTINY, name, Graphics.COLOR_LT_GRAY);
        self.put(dc, x, 0.87, self.timeFont(text), text, Graphics.COLOR_WHITE);
    }

    // What the two buttons do now, each at its button, the way Garmin's own screens mark
    // them. At two o'clock a check mark, since the press checks the movement off, or a play
    // sign where it starts something: the workout, a hold, or the clock after a pause. At
    // eight o'clock a pause, while there is a clock to stop.
    private function marks(dc as Graphics.Dc, walk as Walk) as Void {
        var going = self.board.page == WORK && walk.running;
        var side = self.w * 0.029;
        var right = self.w * 0.887;
        var top = self.h * 0.265;
        dc.setColor(Graphics.COLOR_GREEN, Graphics.COLOR_TRANSPARENT);
        if (going && !walk.holding()) {
            dc.setPenWidth((self.w * 0.016).toNumber());
            dc.drawLine(right - side, top, right - side * 0.3, top + side * 0.75);
            dc.drawLine(right - side * 0.3, top + side * 0.75, right + side, top - side * 0.85);
            dc.setPenWidth(1);
        } else {
            dc.fillPolygon([[right - side * 0.7, top - side], [right + side, top], [right - side * 0.7, top + side]]);
        }
        if (!going) {
            return;
        }
        var bar = (self.w * 0.014).toNumber();
        var x = (self.w * 0.082).toNumber();
        var y = (self.h * 0.735).toNumber();
        var high = (self.h * 0.05).toNumber();
        dc.setColor(Graphics.COLOR_YELLOW, Graphics.COLOR_TRANSPARENT);
        dc.fillRectangle(x, y - high / 2, bar, high);
        dc.fillRectangle(x + 2 * bar, y - high / 2, bar, high);
    }

    private function clocks(dc as Graphics.Dc) as Void {
        var now = System.getTimer();
        var walk = self.board.walk as Walk;
        var time = System.getClockTime();
        self.line(dc, 0.12, self.where(dc, walk, self.room(0.12)), Graphics.COLOR_LT_GRAY);
        self.line(dc, 0.24, "total", Graphics.COLOR_LT_GRAY);
        self.number(dc, 0.36, up(walk.total(now)), Graphics.COLOR_WHITE);
        self.line(dc, 0.50, "this movement", Graphics.COLOR_LT_GRAY);
        self.number(dc, 0.62, up(walk.onCue(now)), Graphics.COLOR_WHITE);
        self.line(dc, 0.77, time.hour.format("%02d") + ":" + time.min.format("%02d"), Graphics.COLOR_LT_GRAY);
        self.line(dc, 0.88, self.heart(), Graphics.COLOR_LT_GRAY);
        self.marks(dc, walk);
    }

    private function done(dc as Graphics.Dc) as Void {
        var walk = self.board.walk as Walk;
        var how = "Done";
        if (walk.endHow == HOW_HELD) {
            how = "Stopped";
        } else if (walk.endHow != HOW_DONE) {
            how = "Time";
        }
        self.line(dc, 0.14, how, Graphics.COLOR_GREEN);
        self.words(dc, 0.31, 0.18, self.board.title, Graphics.COLOR_WHITE);
        self.number(dc, 0.50, up(walk.endAt), Graphics.COLOR_WHITE);
        var skipped = walk.skippedAny();
        if (walk.passes() >= 0) {
            var rounds = "" + walk.passes() + (walk.passes() == 1 ? " full round" : " full rounds");
            self.line(dc, 0.65, skipped ? rounds + ", some skipped" : rounds, Graphics.COLOR_WHITE);
        } else if (skipped) {
            self.line(dc, 0.65, "some of it skipped", Graphics.COLOR_WHITE);
        }
        self.line(dc, 0.78, "START to save", Graphics.COLOR_YELLOW);
        // Where a clock ended it, there is nothing to go on with.
        if (walk.endPressed || walk.endHow == HOW_HELD) {
            self.line(dc, 0.88, "BACK to go on", Graphics.COLOR_LT_GRAY);
        }
    }

    private function sent(dc as Graphics.Dc) as Void {
        var sent = self.board.sent;
        self.line(dc, 0.14, self.board.title, Graphics.COLOR_LT_GRAY);
        if (sent == SENT_SAVED) {
            self.words(dc, 0.44, 0.44, "It is on its way to your sessions on WEX", Graphics.COLOR_GREEN);
            self.line(dc, 0.76, "START for the list", Graphics.COLOR_YELLOW);
            return;
        }
        if (sent == SENT_GOING) {
            self.words(dc, 0.44, 0.44, "Sending it to WEX", Graphics.COLOR_WHITE);
        } else if (sent == SENT_SHOWN) {
            self.words(dc, 0.44, 0.44, "Look at your phone to finish it on WEX", Graphics.COLOR_WHITE);
        } else if (sent == SENT_NO_ROOM) {
            self.words(dc, 0.44, 0.44, "The watch is full and can't keep it. Get your phone, then press START.", Graphics.COLOR_YELLOW);
        } else if (self.board.link.connected()) {
            self.words(dc, 0.44, 0.44, "It is kept here, and goes to WEX the next time you open this near your phone.", Graphics.COLOR_WHITE);
        } else {
            self.words(dc, 0.44, 0.44, "Your phone is out of reach. It is kept here.", Graphics.COLOR_WHITE);
        }
        self.line(dc, 0.76, "START to send again", Graphics.COLOR_YELLOW);
        self.line(dc, 0.87, "BACK to the list", Graphics.COLOR_LT_GRAY);
    }

    // --- what they are made of -----------------------------------------------

    // `Round 2 of 3`, and the innermost beside it where rounds are inside rounds, shorter
    // where both don't fit.
    private function where(dc as Graphics.Dc, walk as Walk, room as Float) as String {
        var all = walk.rounds();
        if (all.size() == 0) {
            return self.board.title;
        }
        var outer = all[0] as Array;
        if (all.size() == 1) {
            return (outer[0] as String) + " " + self.count(outer, " of ");
        }
        var inner = all[all.size() - 1] as Array;
        var name = (inner[0] as String).toLower();
        var text = (outer[0] as String) + " " + self.count(outer, " of ") + ", " + name + " " + self.count(inner, " of ");
        if (dc.getTextWidthInPixels(text, Graphics.FONT_XTINY) > room) {
            text = (outer[0] as String) + " " + self.count(outer, "/") + ", " + name + " " + self.count(inner, "/");
        }
        if (dc.getTextWidthInPixels(text, Graphics.FONT_XTINY) > room) {
            text = self.count(outer, "/") + ", " + name + " " + self.count(inner, "/");
        }
        return text;
    }

    private function count(r as Array, between as String) as String {
        return r[2] == 0 ? "" + r[1] : "" + r[1] + between + r[2];
    }

    private function heart() as String {
        var info = Activity.getActivityInfo();
        if (info == null || info.currentHeartRate == null) {
            return "";
        }
        return "  HR " + info.currentHeartRate;
    }

    private function number(dc as Graphics.Dc, y as Float, text as String, color as Graphics.ColorType) as Void {
        // An hour and more goes a little to the left, clear of the sign at two o'clock.
        self.put(dc, text.length() > 5 ? 0.475 : 0.5, y, Graphics.FONT_NUMBER_MILD, text, color);
    }

    // One small line, cut to what a round glass leaves at that height.
    private function line(dc as Graphics.Dc, y as Float, text as String, color as Graphics.ColorType) as Void {
        self.at(dc, y, Graphics.FONT_XTINY, self.cut(dc, text, self.room(y)), color);
    }

    private function cut(dc as Graphics.Dc, text as String, room as Float) as String {
        while (text.length() > 4 && dc.getTextWidthInPixels(text, Graphics.FONT_XTINY) > room) {
            text = (text.substring(0, text.length() - 4) as String) + "...";
        }
        return text;
    }

    private function room(y as Float) as Float {
        var off = y - 0.5;
        return (2 * Math.sqrt(0.25 - off * off) * self.w * 0.94).toFloat();
    }

    // Words in the largest type that fits, on as many lines as that takes.
    private function words(dc as Graphics.Dc, y as Float, tall as Float, text as String, color as Graphics.ColorType) as Void {
        var fonts = [Graphics.FONT_LARGE, Graphics.FONT_MEDIUM, Graphics.FONT_SMALL, Graphics.FONT_TINY, Graphics.FONT_XTINY];
        var room = (self.w * 0.88).toNumber();
        var high = (self.h * tall).toNumber();
        for (var i = 0; i < fonts.size(); i++) {
            var last = i == fonts.size() - 1;
            var fits = Graphics.fitTextToArea(text, fonts[i] as Graphics.FontDefinition, room, high, last);
            if (fits != null) {
                self.at(dc, y, fonts[i] as Graphics.FontDefinition, fits, color);
                return;
            }
        }
    }

    private function at(dc as Graphics.Dc, y as Float, font as Graphics.FontDefinition, text as String, color as Graphics.ColorType) as Void {
        self.put(dc, 0.5, y, font, text, color);
    }

    private function put(dc as Graphics.Dc, x as Float, y as Float, font as Graphics.FontDefinition, text as String, color as Graphics.ColorType) as Void {
        dc.setColor(color, Graphics.COLOR_TRANSPARENT);
        dc.drawText((self.w * x).toNumber(), (self.h * y).toNumber(), font, text,
            Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }
}

// A clock that counts up shows the seconds that are over, and one that counts down the
// second it is in, so 20 seconds opens on 0:20 and ends at 0:00. As on the board.
function up(ms as Number) as String {
    var s = ms / 1000;
    var m = s / 60;
    if (m >= 60) {
        return "" + (m / 60) + ":" + (m % 60).format("%02d") + ":" + (s % 60).format("%02d");
    }
    return "" + m + ":" + (s % 60).format("%02d");
}

function down(ms as Number) as String {
    if (ms < 0) {
        ms = 0;
    }
    return up(ms + 999);
}
