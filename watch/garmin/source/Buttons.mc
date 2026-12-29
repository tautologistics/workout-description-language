import Toybox.Lang;
import Toybox.WatchUi;

// The buttons, and nothing else: touch is refused, so a sleeve or sweat can't press Next.
//
// `onSelect` would be the obvious place for the upper right button and it is the wrong
// one, because a tap on the glass calls it too. It is left alone here, and then Garmin
// passes a button on to `onKey` and a tap to `onTap`. On some watches a swipe to the
// right arrives as the lower right button, and nothing tells the two apart.
class Buttons extends WatchUi.BehaviorDelegate {
    private var board as Board;

    function initialize(board_ as Board) {
        BehaviorDelegate.initialize();
        self.board = board_;
    }

    function onKey(event as WatchUi.KeyEvent) as Boolean {
        var key = event.getKey();
        var page = self.board.page;
        if (key == WatchUi.KEY_ENTER) {
            if (page == PICK) {
                self.board.choose();
            } else if (page == SENT) {
                self.board.send();
            } else {
                self.board.next();
            }
            return true;
        }
        if (key == WatchUi.KEY_ESC) {
            if (page == PICK) {
                // The one place where it leaves the app.
                return false;
            }
            if (page == SENT) {
                self.board.home();
            } else {
                self.board.back();
            }
            return true;
        }
        if (key == WatchUi.KEY_UP || key == WatchUi.KEY_DOWN) {
            if (page == PICK) {
                self.board.move(key == WatchUi.KEY_UP ? -1 : 1);
            } else {
                self.board.clocks = !self.board.clocks;
                WatchUi.requestUpdate();
            }
            return true;
        }
        return false;
    }

    // Up, held.
    function onMenu() as Boolean {
        var page = self.board.page;
        if (page != WORK && page != DONE) {
            return true;
        }
        var walk = self.board.walk as Walk;
        var menu = new WatchUi.Menu2({ :title => self.board.title });
        if (page == WORK) {
            if (walk.running) {
                menu.addItem(new WatchUi.MenuItem("Pause", null, "pause", {}));
            } else {
                menu.addItem(new WatchUi.MenuItem("Resume", null, "resume", {}));
            }
            if (walk.inSection()) {
                menu.addItem(new WatchUi.MenuItem("End this part", "Go on to what follows", "leave", {}));
            }
            menu.addItem(new WatchUi.MenuItem("Stop here", "Keep what is done", "stop", {}));
        }
        menu.addItem(new WatchUi.MenuItem("Discard", "Keep nothing", "discard", {}));
        WatchUi.pushView(menu, new Choices(self.board), WatchUi.SLIDE_IMMEDIATE);
        return true;
    }

    function onTap(event as WatchUi.ClickEvent) as Boolean {
        return true;
    }

    function onHold(event as WatchUi.ClickEvent) as Boolean {
        return true;
    }

    function onSwipe(event as WatchUi.SwipeEvent) as Boolean {
        return true;
    }
}

class Choices extends WatchUi.Menu2InputDelegate {
    private var board as Board;

    function initialize(board_ as Board) {
        Menu2InputDelegate.initialize();
        self.board = board_;
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        var id = item.getId() as String;
        WatchUi.popView(WatchUi.SLIDE_IMMEDIATE);
        // The clock went on behind the menu, and may have ended the workout.
        if (id.equals("discard")) {
            self.board.discard();
        } else if (self.board.page != WORK) {
            return;
        } else if (id.equals("pause")) {
            self.board.pause();
        } else if (id.equals("resume")) {
            self.board.resume();
        } else if (id.equals("leave")) {
            self.board.leave();
        } else if (id.equals("stop")) {
            self.board.stopHere();
        }
    }
}
