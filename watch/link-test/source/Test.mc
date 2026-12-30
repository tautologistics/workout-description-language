import Toybox.Application;
import Toybox.Attention;
import Toybox.Communications;
import Toybox.Lang;
import Toybox.System;
import Toybox.Timer;
import Toybox.WatchUi;

// Public, and there already: PocketBase's own way to say that it is up. It changes nothing.
const ADDRESS = "https://wex.androidempathy.com/api/health";
const TIMES = 10;
// Between an answer and the next one, and before the first: long enough for the phone to go
// quiet, as between two presses in a workout, and to put it down or lock it.
const QUIET = 15000;
// Garmin gives up by itself at some point and says so. This is for where it never does.
const TOO_LONG = 60000;
// What a failure is written as, where Garmin has no number of its own below zero.
const NO_ANSWER = -9999;
const FROM_SERVER = -10000;

const NAMES = ["WEX board", "Garmin Connect", "Phone locked"];

// One request. It knows when it left, so an answer that comes after it was given up on
// isn't taken for the answer to the next.
class Ask {
    private var test as Test;
    private var left as Number = 0;

    function initialize(test_ as Test) {
        self.test = test_;
    }

    function go(number as Number) as Void {
        // As many letters as sixty presses take, the most a workout is expected to send.
        var presses = "s0";
        for (var i = 0; i < 60; i++) {
            presses = presses + "p45000";
        }
        self.left = System.getTimer();
        Communications.makeWebRequest(ADDRESS, { "n" => number, "size" => presses }, {
            :method => Communications.HTTP_REQUEST_METHOD_GET,
            :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
        }, method(:onAnswer));
    }

    function since() as Number {
        return System.getTimer() - self.left;
    }

    function onAnswer(status as Number, data as Dictionary or String or Null) as Void {
        self.test.answered(self, status, self.since());
    }
}

class Test {
    // Which of the three is chosen, and whether it is under way.
    var pick as Number = 0;
    var running as Boolean = false;
    // The run is over and its times are still on the screen.
    var over as Boolean = false;
    // What came of each request so far: milliseconds there and back, or what went wrong, below
    // zero: Garmin's own number, or one of the two above.
    var got as Array<Number> = [] as Array<Number>;
    var asking as Boolean = false;

    private var ask as Ask?;
    private var due as Number = 0;
    private var timer as Timer.Timer;

    function initialize() {
        self.timer = new Timer.Timer();
    }

    function move(by as Number) as Void {
        self.pick = (self.pick + by + NAMES.size()) % NAMES.size();
        WatchUi.requestUpdate();
    }

    function start() as Void {
        self.running = true;
        self.over = false;
        self.got = [] as Array<Number>;
        self.asking = false;
        self.ask = null;
        self.due = System.getTimer() + QUIET;
        self.timer.start(method(:tick), 200, true);
        WatchUi.requestUpdate();
    }

    // Also when the app closes. A run that was cut off leaves what was there before.
    function stop() as Void {
        self.timer.stop();
        self.running = false;
        self.asking = false;
        if (self.ask != null) {
            // Let go of first, so that what comes of cancelling it isn't taken for an answer.
            self.ask = null;
            Communications.cancelAllRequests();
        }
        WatchUi.requestUpdate();
    }

    function leave() as Void {
        self.over = false;
        WatchUi.requestUpdate();
    }

    function secondsLeft() as Number {
        var left = self.due - System.getTimer();
        return left < 0 ? 0 : (left + 999) / 1000;
    }

    function tick() as Void {
        if (self.asking) {
            var ask_ = self.ask as Ask;
            if (ask_.since() >= TOO_LONG) {
                self.answered(ask_, NO_ANSWER, TOO_LONG);
                // Or the next one would wait behind it.
                Communications.cancelAllRequests();
            }
        } else if (System.getTimer() >= self.due) {
            self.asking = true;
            var next = new Ask(self);
            self.ask = next;
            next.go(self.got.size() + 1);
        }
        WatchUi.requestUpdate();
    }

    function answered(from as Ask, status as Number, took as Number) as Void {
        if (!self.running || self.ask != from) {
            return;
        }
        self.ask = null;
        self.asking = false;
        if (status == 200) {
            self.got.add(took);
        } else {
            self.got.add(status < 0 ? status : FROM_SERVER - status);
        }
        self.due = System.getTimer() + QUIET;
        if (self.got.size() >= TIMES) {
            Application.Storage.setValue("run" + self.pick, self.got as Array<Application.Storage.ValueType>);
            self.stop();
            self.over = true;
            if (Attention has :vibrate) {
                Attention.vibrate([new Attention.VibeProfile(100, 1000)] as Array<Attention.VibeProfile>);
            }
        }
        WatchUi.requestUpdate();
    }
}

// "1.24"
function seconds(ms as Number) as String {
    return (ms / 1000.0).format("%.2f");
}

// The middle and the longest of what arrived, and how many didn't.
function sum(got as Array<Number>) as String {
    var sorted = [] as Array<Number>;
    for (var i = 0; i < got.size(); i++) {
        if (got[i] >= 0) {
            var at = 0;
            while (at < sorted.size() && sorted[at] <= got[i]) {
                at++;
            }
            var before = sorted.slice(0, at);
            before.add(got[i]);
            before.addAll(sorted.slice(at, null));
            sorted = before;
        }
    }
    var n = sorted.size();
    if (n == 0) {
        return "none arrived";
    }
    var middle = (sorted[(n - 1) / 2] + sorted[n / 2]) / 2;
    var lost = got.size() - n;
    return seconds(middle) + " / " + seconds(sorted[n - 1]) + (lost > 0 ? ", " + lost + " lost" : "");
}
