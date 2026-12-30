import Toybox.Application;
import Toybox.Lang;
import Toybox.WatchUi;

class LinkTestApp extends Application.AppBase {
    private var test as Test;

    function initialize() {
        AppBase.initialize();
        self.test = new Test();
    }

    function getInitialView() as [WatchUi.Views] or [WatchUi.Views, WatchUi.InputDelegates] {
        return [new TestView(self.test), new Buttons(self.test)];
    }

    function onStop(state as Dictionary?) as Void {
        self.test.stop();
    }
}
