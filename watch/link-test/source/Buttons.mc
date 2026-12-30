import Toybox.Lang;
import Toybox.System;
import Toybox.WatchUi;

class Buttons extends WatchUi.BehaviorDelegate {
    private var test as Test;
    private var backAt as Number = -10000;

    function initialize(test_ as Test) {
        BehaviorDelegate.initialize();
        self.test = test_;
    }

    function onKey(event as WatchUi.KeyEvent) as Boolean {
        var key = event.getKey();
        if (self.test.running) {
            // Twice, because on some watches a swipe arrives as this button.
            if (key == WatchUi.KEY_ESC) {
                var now = System.getTimer();
                if (now - self.backAt < 2000) {
                    self.test.stop();
                }
                self.backAt = now;
            }
            return true;
        }
        if (self.test.over) {
            if (key == WatchUi.KEY_ENTER || key == WatchUi.KEY_ESC) {
                self.test.leave();
            }
            return true;
        }
        if (key == WatchUi.KEY_ENTER) {
            self.test.start();
            return true;
        }
        if (key == WatchUi.KEY_UP || key == WatchUi.KEY_DOWN) {
            self.test.move(key == WatchUi.KEY_UP ? -1 : 1);
            return true;
        }
        return false;
    }

    function onSwipe(event as WatchUi.SwipeEvent) as Boolean {
        return true;
    }
}
