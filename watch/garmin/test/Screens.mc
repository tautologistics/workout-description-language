import Toybox.Application;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.System;
import Toybox.Test;
import Toybox.WatchUi;

// What a model makes of the app, in Garmin's simulator: `make watch:models`. It isn't part of the app, and only
// `scripts/watch-models.mjs` builds with this folder. Every line that starts with WEX is read there.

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
    var dc = paper(8, 8).getDc();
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
    return true;
}

// Every screen drawn once, and what the largest workout takes.
(:test)
function screens(logger as Test.Logger) as Boolean {
    var set = System.getDeviceSettings();
    memory("start");
    var board = new Board();
    var view = new BoardView(board);
    memory("app");
    var glass = paper(set.screenWidth, set.screenHeight);
    var dc = glass.getDc();
    memory("glass");
    for (var i = 0; i < board.choices(); i++) {
        view.onUpdate(dc);
        board.move(1);
    }
    board.page = PAIR;
    for (var i = LINK_ASKING; i <= LINK_FAILED; i++) {
        board.link.state = i;
        view.onUpdate(dc);
    }
    board.page = GETTING;
    view.onUpdate(dc);
    memory("list");
    var plan = WatchUi.loadResource(Rez.JsonData.largest) as Dictionary;
    memory("largest");
    board.title = "The largest workout there is";
    board.got(plan);
    Test.assertEqual(board.page, LEAD);
    view.onUpdate(dc);
    board.next();
    Test.assertEqual(board.page, WORK);
    memory("begun");
    for (var i = 0; i < 40 && board.page == WORK; i++) {
        view.onUpdate(dc);
        board.clocks = i % 2 == 0;
        board.next();
    }
    board.clocks = false;
    if (board.page == WORK) {
        board.pause();
        view.onUpdate(dc);
        board.stopHere();
    }
    Test.assertEqual(board.page, DONE);
    view.onUpdate(dc);
    memory("done");
    board.discard();
    board.page = SENT;
    for (var i = SENT_KEPT; i <= SENT_NO_ROOM; i++) {
        board.sent = i;
        view.onUpdate(dc);
    }
    memory("end");
    return true;
}

function paper(wide as Number, high as Number) as Graphics.BufferedBitmap {
    var size = { :width => wide, :height => high };
    if (Graphics has :createBufferedBitmap) {
        return Graphics.createBufferedBitmap(size).get() as Graphics.BufferedBitmap;
    }
    return new Graphics.BufferedBitmap(size);
}
