import Toybox.Activity;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;
import Toybox.System;
import Toybox.Time;
import Toybox.Time.Gregorian;
import Toybox.WatchUi;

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
        self.line(dc, 0.14, kind == IS_SENT ? "WEX, sent to you" : "WEX", Graphics.COLOR_LT_GRAY);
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
        var total = walk.total(now);
        var color = Graphics.COLOR_WHITE;
        // The one number that matters now, and what it is.
        var big = up(total);
        var what = "";
        if (self.board.page == LEAD) {
            big = down(self.board.leadAt - now);
            what = "starts in";
            color = Graphics.COLOR_GREEN;
        } else if (!walk.running) {
            what = "paused, START to go on";
            color = Graphics.COLOR_YELLOW;
        } else if (walk.holding()) {
            big = down(walk.cueLeft(now));
            what = "START when you are there";
            color = Graphics.COLOR_YELLOW;
        } else if (walk.untilRound(now) >= 0) {
            big = down(walk.untilRound(now));
            what = "until it starts";
            color = Graphics.COLOR_YELLOW;
        } else if (walk.cueLeft(now) >= 0) {
            big = down(walk.cueLeft(now));
            what = "left";
            color = Graphics.COLOR_GREEN;
        } else if (walk.roundLeft(now) >= 0) {
            big = down(walk.roundLeft(now));
            what = "left in this round";
        } else if (walk.sectionLeft(now) >= 0) {
            big = down(walk.sectionLeft(now));
            what = "left";
        }
        self.line(dc, 0.09, self.where(walk), Graphics.COLOR_LT_GRAY);
        self.number(dc, 0.25, big, color);
        self.line(dc, 0.38, what, color);
        self.words(dc, 0.58, 0.30, cue["label"] as String, Graphics.COLOR_WHITE);
        var next = walk.next();
        if (self.board.page == WORK && !walk.running) {
            self.line(dc, 0.79, "DOWN to stop", Graphics.COLOR_LT_GRAY);
            self.line(dc, 0.90, up(total) + self.heart(), Graphics.COLOR_LT_GRAY);
            return;
        }
        self.line(dc, 0.79, next == null ? "last one" : "next: " + (next["label"] as String), Graphics.COLOR_LT_GRAY);
        self.line(dc, 0.90, up(total) + self.heart(), Graphics.COLOR_LT_GRAY);
    }

    private function clocks(dc as Graphics.Dc) as Void {
        var now = System.getTimer();
        var walk = self.board.walk as Walk;
        var time = System.getClockTime();
        self.line(dc, 0.12, self.where(walk), Graphics.COLOR_LT_GRAY);
        self.line(dc, 0.24, "total", Graphics.COLOR_LT_GRAY);
        self.number(dc, 0.36, up(walk.total(now)), Graphics.COLOR_WHITE);
        self.line(dc, 0.50, "this movement", Graphics.COLOR_LT_GRAY);
        self.number(dc, 0.62, up(walk.onCue(now)), Graphics.COLOR_WHITE);
        self.line(dc, 0.77, time.hour.format("%02d") + ":" + time.min.format("%02d"), Graphics.COLOR_LT_GRAY);
        self.line(dc, 0.88, self.heart(), Graphics.COLOR_LT_GRAY);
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
        if (walk.passes() >= 0) {
            self.line(dc, 0.65, "" + walk.passes() + (walk.passes() == 1 ? " full round" : " full rounds"), Graphics.COLOR_WHITE);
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

    // `Round 2 of 3`, and the innermost beside it where rounds are inside rounds.
    private function where(walk as Walk) as String {
        var all = walk.rounds();
        if (all.size() == 0) {
            return self.board.title;
        }
        var text = self.round(all[0] as Array);
        if (all.size() > 1) {
            text = text + ", " + self.round(all[all.size() - 1] as Array).toLower();
        }
        return text;
    }

    private function round(r as Array) as String {
        var text = (r[0] as String) + " " + r[1];
        if (r[2] != 0) {
            text = text + " of " + r[2];
        }
        return text;
    }

    private function heart() as String {
        var info = Activity.getActivityInfo();
        if (info == null || info.currentHeartRate == null) {
            return "";
        }
        return "  HR " + info.currentHeartRate;
    }

    private function number(dc as Graphics.Dc, y as Float, text as String, color as Graphics.ColorType) as Void {
        // An hour and more is too wide for the larger figures.
        var font = text.length() > 5 ? Graphics.FONT_NUMBER_MILD : Graphics.FONT_NUMBER_MEDIUM;
        self.at(dc, y, font, text, color);
    }

    // One small line, cut to what a round glass leaves at that height.
    private function line(dc as Graphics.Dc, y as Float, text as String, color as Graphics.ColorType) as Void {
        var off = y - 0.5;
        var room = 2 * Math.sqrt(0.25 - off * off) * self.w * 0.94;
        var font = Graphics.FONT_XTINY;
        while (text.length() > 4 && dc.getTextWidthInPixels(text, font) > room) {
            text = (text.substring(0, text.length() - 4) as String) + "...";
        }
        self.at(dc, y, font, text, color);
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
        dc.setColor(color, Graphics.COLOR_TRANSPARENT);
        dc.drawText(self.w / 2, (self.h * y).toNumber(), font, text,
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
