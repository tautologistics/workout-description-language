import Toybox.Application;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

class TestView extends WatchUi.View {
    private var test as Test;

    function initialize(test_ as Test) {
        View.initialize();
        self.test = test_;
    }

    function onUpdate(dc as Graphics.Dc) as Void {
        dc.setColor(Graphics.COLOR_WHITE, Graphics.COLOR_BLACK);
        dc.clear();
        if (self.test.running || self.test.over) {
            self.run(dc);
        } else {
            self.results(dc);
        }
    }

    // All three on one screen, so that one photo has them.
    private function results(dc as Graphics.Dc) as Void {
        self.line(dc, 0, "mid / longest", Graphics.COLOR_LT_GRAY);
        for (var i = 0; i < NAMES.size(); i++) {
            var got = Application.Storage.getValue("run" + i) as Array<Number>?;
            var on = i == self.test.pick;
            self.line(dc, 1 + 2 * i, (on ? "> " : "") + NAMES[i], on ? Graphics.COLOR_GREEN : Graphics.COLOR_WHITE);
            self.line(dc, 2 + 2 * i, got == null ? "not yet" : sum(got), Graphics.COLOR_LT_GRAY);
        }
        self.line(dc, 7, "START", Graphics.COLOR_GREEN);
    }

    private function run(dc as Graphics.Dc) as Void {
        var got = self.test.got;
        var on = self.test.running;
        self.line(dc, 0, (on ? got.size() + 1 : got.size()) + " of " + TIMES, Graphics.COLOR_LT_GRAY);
        self.line(dc, 1, NAMES[self.test.pick], Graphics.COLOR_GREEN);
        self.line(dc, 2, !on ? "done" : (self.test.asking ? "asking" : "in " + self.test.secondsLeft() + " s"), Graphics.COLOR_WHITE);
        // Every one as it comes, three to a line: seconds, or the number of what went wrong.
        for (var row = 0; row * 3 < got.size(); row++) {
            var text = "";
            for (var i = row * 3; i < got.size() && i < row * 3 + 3; i++) {
                text = text + (i > row * 3 ? "  " : "") + (got[i] >= 0 ? seconds(got[i]) : "(" + got[i] + ")");
            }
            self.line(dc, 3 + row, text, Graphics.COLOR_LT_GRAY);
        }
        self.line(dc, 7, on ? "BACK x2" : "START", on ? Graphics.COLOR_LT_GRAY : Graphics.COLOR_GREEN);
    }

    // Eight lines, inside the round glass.
    private function line(dc as Graphics.Dc, number as Number, text as String, color as Graphics.ColorType) as Void {
        var h = dc.getHeight();
        dc.setColor(color, Graphics.COLOR_TRANSPARENT);
        dc.drawText(dc.getWidth() / 2, h * (12 + 11 * number) / 100, Graphics.FONT_XTINY, text,
            Graphics.TEXT_JUSTIFY_CENTER | Graphics.TEXT_JUSTIFY_VCENTER);
    }
}
