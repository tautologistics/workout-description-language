import Toybox.Application;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.System;
import Toybox.Test;
import Toybox.WatchUi;

// What a model makes of the app, in Garmin's simulator: `make watch:models`. It isn't part of the app, and only
// `scripts/watch-models.mjs` builds with this folder. Several tests and not one, because a watch stops code that takes too
// long at a stretch. Every line that starts with WEX is read there.

function tell(what as String, values as Array) as Void {
    var text = "WEX " + what;
    for (var i = 0; i < values.size(); i++) {
        text = text + " " + values[i];
    }
    System.println(text);
}

// How much of its memory the app has in use.
function memory(when as String) as Void {
    var stats = System.getSystemStats();
    tell("memory", [when, stats.usedMemory, stats.totalMemory]);
}

// The sizes of the letters, for scripts/home-watch.mjs to draw the screens as this model would.
(:test)
function letters(logger as Test.Logger) as Boolean {
    var set = System.getDeviceSettings();
    var burns = set has :requiresBurnInProtection && set.requiresBurnInProtection;
    var version = set.monkeyVersion as Array;
    tell("glass", [set.screenWidth, set.screenHeight, set.isTouchScreen, set.inputButtons, version[0] + "." + version[1] + "." + version[2], burns]);
    var glass = paper();
    var dc = glass.getDc();
    var fonts = {
        "XTINY" => Graphics.FONT_XTINY, "TINY" => Graphics.FONT_TINY, "SMALL" => Graphics.FONT_SMALL,
        "MEDIUM" => Graphics.FONT_MEDIUM, "LARGE" => Graphics.FONT_LARGE, "NUMBER_MILD" => Graphics.FONT_NUMBER_MILD
    };
    var names = fonts.keys();
    for (var i = 0; i < names.size(); i++) {
        var font = fonts[names[i]] as Graphics.FontDefinition;
        var wide = [] as Array<Number>;
        for (var c = 32; c < 127; c++) {
            wide.add(dc.getTextWidthInPixels(c.toChar().toString(), font));
        }
        tell("font", [names[i], Graphics.getFontHeight(font), Graphics.getFontAscent(font), dc.getTextWidthInPixels("15 Thrusters @ 95lb", font), wide]);
    }
    return glass != null;
}

// What the workout with the most in it takes, the way it comes from the phone: read, kept, walked. No picture yet,
// since the app itself makes none.
(:test)
function room(logger as Test.Logger) as Boolean {
    memory("start");
    var board = new Board();
    var view = new BoardView(board);
    memory("app");
    var plan = WatchUi.loadResource(Rez.JsonData.largest) as Dictionary;
    memory("plan");
    Application.Storage.setValue("ptest", plan as Application.Storage.ValueType);
    memory("kept");
    Application.Storage.deleteValue("ptest");
    board.page = GETTING;
    board.got(plan);
    board.next();
    Test.assertEqual(board.page, WORK);
    memory("begun");
    standing(board, plan, 40, 20, 5);
    memory("walked");
    board.discard();
    return view != null;
}

// The list, connecting, and what is said afterwards.
(:test)
function around(logger as Test.Logger) as Boolean {
    var board = new Board();
    var view = new BoardView(board);
    var glass = paper();
    var dc = glass.getDc();
    board.title = "The longest name that a workout has here";
    for (var i = 0; i < board.choices(); i++) {
        view.onUpdate(dc);
        board.move(1);
    }
    board.page = PAIR;
    board.link.check = "4829";
    for (var i = LINK_ASKING; i <= LINK_FAILED; i++) {
        board.link.state = i;
        view.onUpdate(dc);
    }
    board.page = GETTING;
    view.onUpdate(dc);
    board.absent = true;
    view.onUpdate(dc);
    board.page = SENT;
    for (var i = SENT_KEPT; i <= SENT_NO_ROOM; i++) {
        board.sent = i;
        view.onUpdate(dc);
    }
    return glass != null;
}

// For time, with rounds.
(:test)
function fran(logger as Test.Logger) as Boolean {
    return drawn(Rez.JsonData.fran, [0, 3, 6], 5);
}

// A round that is skipped, and the last one, which ends it.
(:test)
function skipped(logger as Test.Logger) as Boolean {
    var board = new Board();
    var view = new BoardView(board);
    var glass = paper();
    var dc = glass.getDc();
    board.title = "Fran";
    var walk = standing(board, WatchUi.loadResource(Rez.JsonData.fran) as Dictionary, 3, 20, 5);
    for (var i = 0; i < 2; i++) {
        Test.assert(walk.skip(walk.skips()[0] as Number, System.getTimer()));
        board.page = walk.ended ? DONE : WORK;
        view.onUpdate(dc);
    }
    Test.assertEqual(board.page, DONE);
    return glass != null;
}

// An AMRAP: what is left of it, and full rounds when it is over.
(:test)
function cindy(logger as Test.Logger) as Boolean {
    return drawn(Rez.JsonData.cindy, [4], 5) && drawn(Rez.JsonData.cindy, [10], 1200);
}

// Rests with a clock.
(:test)
function barbara(logger as Test.Logger) as Boolean {
    return drawn(Rez.JsonData.barbara, [1, 4], 5);
}

// A clock that runs all of it.
(:test)
function tabata(logger as Test.Logger) as Boolean {
    return drawn(Rez.JsonData.protocol, [0], 5) && drawn(Rez.JsonData.protocol, [0], 25);
}

// The movements and the clocks, going and paused, after so many presses.
function drawn(plan as ResourceId, presses as Array<Number>, wait as Number) as Boolean {
    var board = new Board();
    var view = new BoardView(board);
    var glass = paper();
    var dc = glass.getDc();
    var read = WatchUi.loadResource(plan) as Dictionary;
    board.title = "The longest name that a workout has here";
    for (var i = 0; i < presses.size(); i++) {
        var walk = standing(board, read, presses[i], 20, wait);
        view.onUpdate(dc);
        if (board.page == WORK) {
            board.clocks = true;
            view.onUpdate(dc);
            board.clocks = false;
            walk.pause(System.getTimer());
            view.onUpdate(dc);
        }
    }
    standing(board, read, 0, 20, 0);
    board.page = LEAD;
    board.leadAt = System.getTimer() + 7000;
    view.onUpdate(dc);
    board.walk = null;
    return glass != null;
}

// A workout as it stands now, with presses that were so many seconds apart. Made-up times, since the app takes no
// press that comes too soon.
function standing(board as Board, plan as Dictionary, presses as Number, apart as Number, wait as Number) as Walk {
    var now = System.getTimer();
    var at = now - (presses * apart + wait) * 1000;
    var walk = new Walk(plan);
    walk.begin(at, true);
    for (var i = 0; i < presses; i++) {
        at = at + apart * 1000;
        settle(walk, at);
        if (!walk.ended) {
            Test.assert(walk.press(at));
        }
    }
    settle(walk, now);
    board.walk = walk;
    board.page = walk.ended ? DONE : WORK;
    return walk;
}

function settle(walk as Walk, at as Number) as Void {
    while (walk.tick(at) != MOVED_NOT) {
    }
}

// Something to draw on, as large as the glass. An older watch takes it out of the app's own memory, which in a test
// is 8 MB on every model, so this says nothing about room.
function paper() as Graphics.BufferedBitmap {
    var set = System.getDeviceSettings();
    if (Graphics has :createBufferedBitmap) {
        return Graphics.createBufferedBitmap({ :width => set.screenWidth, :height => set.screenHeight }).get() as Graphics.BufferedBitmap;
    }
    // With a :palette it would take none of the smooth letters that most of them have.
    return new Graphics.BufferedBitmap({ :width => set.screenWidth, :height => set.screenHeight });
}
