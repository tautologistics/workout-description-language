import Toybox.Lang;
import Toybox.WatchUi;

class Buttons extends WatchUi.BehaviorDelegate {
    private var test as Test;

    function initialize(test_ as Test) {
        BehaviorDelegate.initialize();
        self.test = test_;
    }

    function onKey(event as WatchUi.KeyEvent) as Boolean {
        var key = event.getKey();
        if (self.test.running) {
            if (key == WatchUi.KEY_ESC) {
                self.test.stop();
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
}
