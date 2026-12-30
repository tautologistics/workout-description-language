import Toybox.Application;
import Toybox.Lang;
import Toybox.WatchUi;

class WexApp extends Application.AppBase {
    private var board as Board;

    function initialize() {
        AppBase.initialize();
        self.board = new Board();
    }

    function getInitialView() as [WatchUi.Views] or [WatchUi.Views, WatchUi.InputDelegates] {
        return [new BoardView(self.board), new Buttons(self.board)];
    }

    // What was sent since the last time is fetched, and what was done is left there.
    function onStart(state as Dictionary?) as Void {
        self.board.link.refresh();
    }

    // Closed in the middle of a workout: what there is of it is kept.
    function onStop(state as Dictionary?) as Void {
        self.board.close();
    }
}
