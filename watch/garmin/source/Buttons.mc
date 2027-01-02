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
                if (self.board.sent == SENT_SAVED) {
                    self.board.home();
                } else {
                    self.board.send();
                }
            } else if (page == PAIR) {
                self.pair();
            } else if (page == GETTING) {
                if (self.board.absent) {
                    self.board.choose();
                }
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
            if (page == SENT || page == PAIR || page == GETTING) {
                self.board.home();
            } else if (!self.board.back() && page == WORK) {
                // Back at the very beginning, so it is out that somebody wants. The clock goes on,
                // because this may have been a swipe.
                self.ask();
            }
            return true;
        }
        if (key == WatchUi.KEY_UP || key == WatchUi.KEY_DOWN) {
            if (page == PICK) {
                self.board.move(key == WatchUi.KEY_UP ? -1 : 1);
            } else if (key == WatchUi.KEY_DOWN && (page == WORK || page == DONE)) {
                self.halt();
            } else if (key == WatchUi.KEY_DOWN && page == LEAD) {
                self.board.home();
            } else if (page == LEAD || page == WORK) {
                self.board.clocks = !self.board.clocks;
                WatchUi.requestUpdate();
            }
            return true;
        }
        return false;
    }

    // The lower left button stops the clock and asks what now. Going on is what the list
    // opens at, so the upper right button does that, and every way out is on it.
    private function halt() as Void {
        if (self.board.page == WORK && (self.board.walk as Walk).running) {
            self.board.pause();
        }
        self.ask();
    }

    private function pair() as Void {
        var state = self.board.link.state;
        if (state == LINK_DONE) {
            self.board.home();
        } else if (state == LINK_FAILED) {
            self.board.link.connect();
        } else if (state == LINK_WAITING) {
            self.board.link.open();
        }
        WatchUi.requestUpdate();
    }

    // Up, held.
    function onMenu() as Boolean {
        if (self.board.page == WORK || self.board.page == DONE) {
            self.ask();
        }
        return true;
    }

    private function ask() as Void {
        var page = self.board.page;
        var walk = self.board.walk as Walk;
        var menu = new WatchUi.Menu2({ :title => self.board.title });
        // Where a skip goes on, as it is named on the list, and where one of a single movement does.
        var to = -1;
        var next = -1;
        if (page == WORK) {
            if (walk.running) {
                menu.addItem(new WatchUi.MenuItem("Pause", null, "pause", {}));
            } else {
                menu.addItem(new WatchUi.MenuItem("Resume", null, "resume", {}));
            }
            var past = walk.skips();
            if (past.size() > 0) {
                to = past[0] as Number;
                var first = walk.cues[past[1] as Number] as Dictionary;
                if ((past[2] as Number) < 0) {
                    menu.addItem(new WatchUi.MenuItem("Skip movement", first["label"] as String, "skip", {}));
                } else {
                    menu.addItem(new WatchUi.MenuItem("Skip " + self.called(first["rounds"] as Array, past[2] as Number), "Go on without it", "skip", {}));
                }
            }
            var one = walk.skipsOne();
            if (one.size() > 0) {
                next = one[0] as Number;
                menu.addItem(new WatchUi.MenuItem("Skip movement", (walk.cues[one[1] as Number] as Dictionary)["label"] as String, "skipOne", {}));
            }
            if (walk.inSection()) {
                menu.addItem(new WatchUi.MenuItem("End this part", "Go on to what follows", "leave", {}));
            }
            menu.addItem(new WatchUi.MenuItem("Stop here", "Keep what is done", "stop", {}));
        }
        menu.addItem(new WatchUi.MenuItem("Discard", "Keep nothing", "discard", {}));
        WatchUi.pushView(menu, new Choices(self.board, to, next), WatchUi.SLIDE_IMMEDIATE);
    }

    // `round 3`, or `inner round 2` where the one around it is called that too. As on the board.
    private function called(rounds as Array, deep as Number) as String {
        var r = rounds[deep] as Array;
        var word = (r[0] as String).toLower();
        for (var i = 0; i < deep; i++) {
            if ((r[0] as String).equals((rounds[i] as Array)[0] as String)) {
                return "inner " + word + " " + r[1];
            }
        }
        return word + " " + r[1];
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
    private var to as Number;
    private var next as Number;

    function initialize(board_ as Board, to_ as Number, next_ as Number) {
        Menu2InputDelegate.initialize();
        self.board = board_;
        self.to = to_;
        self.next = next_;
    }

    function onSelect(item as WatchUi.MenuItem) as Void {
        var id = item.getId() as String;
        if (id.equals("discard")) {
            // It can't be had back, so it is asked once more. By a list, because in Garmin's own
            // `Confirmation` the lower right button closes the whole app on a Fenix 7.
            var menu = new WatchUi.Menu2({ :title => "Discard it?" });
            menu.addItem(new WatchUi.MenuItem("Keep it", null, "keep", {}));
            menu.addItem(new WatchUi.MenuItem("Discard", "Keep nothing", "gone", {}));
            WatchUi.switchToView(menu, new Choices(self.board, -1, -1), WatchUi.SLIDE_IMMEDIATE);
            return;
        }
        WatchUi.popView(WatchUi.SLIDE_IMMEDIATE);
        // The clock may have gone on behind the menu, and have ended the workout.
        if (id.equals("gone")) {
            self.board.discard();
        } else if (self.board.page != WORK) {
            return;
        } else if (id.equals("pause")) {
            self.board.pause();
        } else if (id.equals("resume")) {
            self.board.resume();
        } else if (id.equals("skip") || id.equals("skipOne")) {
            if (!(self.board.walk as Walk).running) {
                self.board.resume();
            }
            self.board.skip(id.equals("skip") ? self.to : self.next);
        } else if (id.equals("leave")) {
            if (!(self.board.walk as Walk).running) {
                self.board.resume();
            }
            self.board.leave();
        } else if (id.equals("stop")) {
            self.board.stopHere();
        }
    }
}
