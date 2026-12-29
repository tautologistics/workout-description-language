import Toybox.Activity;
import Toybox.ActivityRecording;
import Toybox.Attention;
import Toybox.Lang;
import Toybox.Sensor;
import Toybox.System;
import Toybox.Time;
import Toybox.Timer;
import Toybox.WatchUi;

// Which screen it is on.
const PICK = 0;
const LEAD = 1;
const WORK = 2;
const DONE = 3;
const SENT = 4;

// Long enough to get to the first movement, as on the board. Next skips it.
const COUNTDOWN = 10000;

// What the watch does around the walk: the clock, the buzz, the Garmin activity.
class Board {
    var page as Number = PICK;
    var pick as Number = 0;
    var clocks as Boolean = false;
    var title as String = "";
    var walk as Walk?;
    var leadAt as Number = 0;
    // Whether the phone was there to send to.
    var sent as Boolean = false;

    private var plan as Dictionary?;
    private var began as Number = 0;
    private var run as Array?;
    private var activity as ActivityRecording.Session?;
    private var timer as Timer.Timer;

    function initialize() {
        self.timer = new Timer.Timer();
    }

    // --- choosing ------------------------------------------------------------

    function choices() as Number {
        return plans().size() + runs().size();
    }

    // The run under the cursor, where it is on one: they come after the workouts.
    function pickedRun() as Array? {
        var i = self.pick - plans().size();
        if (i < 0) {
            return null;
        }
        return runs()[i] as Array;
    }

    function move(by as Number) as Void {
        var n = self.choices();
        self.pick = (self.pick + by + n) % n;
        WatchUi.requestUpdate();
    }

    function choose() as Void {
        var old = self.pickedRun();
        if (old != null) {
            self.run = old;
            self.title = old[0] as String;
            self.send();
            return;
        }
        var picked = plans()[self.pick] as Array;
        self.plan = WatchUi.loadResource(picked[1] as ResourceId) as Dictionary;
        self.title = picked[0] as String;
        self.walk = new Walk(self.plan as Dictionary);
        self.clocks = false;
        Sensor.setEnabledSensors([Sensor.SENSOR_HEARTRATE] as Array<Sensor.SensorType>);
        self.leadAt = System.getTimer() + COUNTDOWN;
        self.page = LEAD;
        self.timer.start(method(:tick), 200, true);
        WatchUi.requestUpdate();
    }

    function home() as Void {
        self.timer.stop();
        Sensor.setEnabledSensors([] as Array<Sensor.SensorType>);
        self.walk = null;
        self.plan = null;
        self.run = null;
        self.pick = 0;
        self.page = PICK;
        WatchUi.requestUpdate();
    }

    // --- the workout ---------------------------------------------------------

    private function begin(at as Number, led as Boolean) as Void {
        self.began = Time.now().value() - (System.getTimer() - at) / 1000;
        (self.walk as Walk).begin(at, led);
        self.page = WORK;
        self.activity = ActivityRecording.createSession({
            :name => self.title,
            :sport => Activity.SPORT_TRAINING,
            :subSport => Activity.SUB_SPORT_CARDIO_TRAINING
        });
        (self.activity as ActivityRecording.Session).start();
        self.buzz(600);
    }

    // The upper right button.
    function next() as Void {
        var now = System.getTimer();
        if (self.page == LEAD) {
            self.begin(now, true);
        } else if (self.page == WORK) {
            var walk = self.walk as Walk;
            if (!walk.running) {
                self.resume();
            } else {
                var marks = walk.marks.size();
                // A short buzz says that the press was taken.
                if (walk.press(now)) {
                    self.moved(marks);
                    if (!walk.ended) {
                        self.buzz(80);
                    }
                }
            }
        } else if (self.page == DONE) {
            self.save();
        }
        WatchUi.requestUpdate();
    }

    // The lower right button. In a workout it only ever takes back a press.
    function back() as Void {
        if (self.page == LEAD) {
            self.home();
            return;
        }
        var walk = self.walk as Walk;
        var was = walk.ended;
        if (walk.back(System.getTimer())) {
            if (was) {
                self.page = WORK;
                if (walk.running && self.activity != null) {
                    (self.activity as ActivityRecording.Session).start();
                }
                self.timer.start(method(:tick), 200, true);
            }
            self.buzz(80);
        }
        WatchUi.requestUpdate();
    }

    function pause() as Void {
        (self.walk as Walk).pause(System.getTimer());
        if (self.activity != null) {
            (self.activity as ActivityRecording.Session).stop();
        }
        WatchUi.requestUpdate();
    }

    function resume() as Void {
        (self.walk as Walk).resume(System.getTimer());
        if (self.activity != null) {
            (self.activity as ActivityRecording.Session).start();
        }
        WatchUi.requestUpdate();
    }

    function leave() as Void {
        var walk = self.walk as Walk;
        var marks = walk.marks.size();
        walk.leave(System.getTimer());
        self.moved(marks);
        WatchUi.requestUpdate();
    }

    function stopHere() as Void {
        (self.walk as Walk).stop(System.getTimer());
        self.moved(-1);
        WatchUi.requestUpdate();
    }

    // Five times a second. The times don't rest on it: a clock that ran out between two
    // of these ran out when it did.
    function tick() as Void {
        var now = System.getTimer();
        if (self.page == LEAD) {
            if (now >= self.leadAt) {
                self.begin(self.leadAt, true);
            }
        } else if (self.page == WORK) {
            var walk = self.walk as Walk;
            var marks = walk.marks.size();
            var did = walk.tick(now);
            if (did != MOVED_NOT) {
                while (walk.tick(now) != MOVED_NOT) {
                }
                self.moved(marks);
                // Nobody looks at a wrist just then, so it is told. The end has its own.
                if (!walk.ended) {
                    self.buzz(600);
                }
            }
        }
        WatchUi.requestUpdate();
    }

    // After any move: a lap for each movement reached, and the end where it is one.
    private function moved(marks as Number) as Void {
        var walk = self.walk as Walk;
        if (marks >= 0 && walk.marks.size() > marks && walk.last().by != BY_GO && self.activity != null) {
            (self.activity as ActivityRecording.Session).addLap();
        }
        if (walk.ended && self.page == WORK) {
            self.page = DONE;
            self.timer.stop();
            if (self.activity != null) {
                (self.activity as ActivityRecording.Session).stop();
            }
            self.buzz(1000);
        }
    }

    // --- afterwards ----------------------------------------------------------

    private function save() as Void {
        self.keep();
        self.send();
    }

    // The Garmin activity is saved and the run is kept, whatever the phone does.
    private function keep() as Void {
        var walk = self.walk as Walk;
        if (self.activity != null) {
            (self.activity as ActivityRecording.Session).save();
            self.activity = null;
        }
        var text = (self.plan as Dictionary)["text"] as String;
        self.run = [self.title, walk.endAt / 1000, self.began, walk.said(text, self.began)];
        keepRun(self.run as Array);
    }

    function send() as Void {
        self.sent = sendRun(self.run as Array);
        self.page = SENT;
        WatchUi.requestUpdate();
    }

    function discard() as Void {
        if (self.activity != null) {
            (self.activity as ActivityRecording.Session).stop();
            (self.activity as ActivityRecording.Session).discard();
            self.activity = null;
        }
        self.home();
    }

    // The app is closing.
    function close() as Void {
        if (self.page == WORK) {
            (self.walk as Walk).stop(System.getTimer());
            if (self.activity != null) {
                (self.activity as ActivityRecording.Session).stop();
            }
            self.keep();
        } else if (self.page == DONE) {
            self.keep();
        }
    }

    private function buzz(length as Number) as Void {
        if (Attention has :vibrate) {
            Attention.vibrate([new Attention.VibeProfile(100, length)] as Array<Attention.VibeProfile>);
        }
    }
}
