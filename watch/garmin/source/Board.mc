import Toybox.Activity;
import Toybox.ActivityRecording;
import Toybox.Attention;
import Toybox.FitContributor;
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
const PAIR = 5;
const GETTING = 6;

// What is on the list, from the top: the way to connect the watch while it isn't, workouts
// that were sent and then those that always stay, those built in, runs that WEX hasn't got, and a way to look for new ones,
// which is one press up from the top.
const IS_SENT = 0;
const IS_BUILT_IN = 1;
const IS_RUN = 2;
const IS_CONNECT = 3;
const IS_LOOK = 4;

// Long enough to get to the first movement, as on the board. Next skips it.
const COUNTDOWN = 10000;

// What became of a run: kept here, shown on the phone, on its way to the account, there.
const SENT_KEPT = 0;
const SENT_SHOWN = 1;
const SENT_GOING = 2;
const SENT_SAVED = 3;
const SENT_NO_ROOM = 4;

// What the watch does around the walk: the clock, the buzz, the Garmin activity.
class Board {
    var page as Number = PICK;
    var pick as Number = 0;
    var clocks as Boolean = false;
    var title as String = "";
    var walk as Walk?;
    var leadAt as Number = 0;
    // What became of the run that is over.
    var sent as Number = SENT_KEPT;
    // The workout on its way from the phone didn't come.
    var absent as Boolean = false;
    var link as Link;

    private var list as Array = [];
    private var fields as Array<FitContributor.Field> = [] as Array<FitContributor.Field>;
    private var plan as Dictionary?;
    private var began as Number = 0;
    private var run as Array?;
    private var said as String = "";
    private var kept as Boolean = true;
    private var activity as ActivityRecording.Session?;
    private var timer as Timer.Timer;

    function initialize() {
        self.timer = new Timer.Timer();
        self.link = new Link(self);
        self.listChanged();
    }

    // --- choosing ------------------------------------------------------------

    // Each one is [kind, title, what it takes to open it].
    function listChanged() as Void {
        var all = [] as Array;
        if (!self.link.connected()) {
            all.add([IS_CONNECT, "Connect to WEX", null]);
        }
        var sent = sentList();
        for (var i = 0; i < sent.size(); i++) {
            var one = sent[i] as Array;
            all.add([IS_SENT, one[1], one[0], isKept(one)]);
        }
        var built = plans();
        for (var i = 0; i < built.size(); i++) {
            var one = built[i] as Array;
            all.add([IS_BUILT_IN, one[0], one[1]]);
        }
        var left = runs();
        for (var i = 0; i < left.size(); i++) {
            var one = left[i] as Array;
            all.add([IS_RUN, one[0], one]);
        }
        if (self.link.connected()) {
            all.add([IS_LOOK, "Look for new workouts", null]);
        }
        // Somebody who has moved down the list stays on what they are looking at.
        var to = 0;
        if (self.pick > 0) {
            var on = self.picked();
            for (var i = 0; i < all.size(); i++) {
                if (self.isSame(all[i] as Array, on)) {
                    to = i;
                }
            }
        }
        self.pick = to;
        self.list = all;
    }

    private function isSame(one as Array, other as Array) as Boolean {
        if (one[0] != other[0]) {
            return false;
        }
        if (one[0] == IS_SENT) {
            return (one[2] as String).equals(other[2] as String);
        }
        if (one[0] == IS_RUN) {
            return (one[2] as Array)[2] == (other[2] as Array)[2];
        }
        return (one[1] as String).equals(other[1] as String);
    }

    function choices() as Number {
        return self.list.size();
    }

    function picked() as Array {
        return self.list[self.pick] as Array;
    }

    function move(by as Number) as Void {
        var n = self.choices();
        self.pick = (self.pick + by + n) % n;
        self.link.look = LOOK_NOT;
        WatchUi.requestUpdate();
    }

    function choose() as Void {
        var one = self.picked();
        var kind = one[0] as Number;
        self.title = one[1] as String;
        if (kind == IS_CONNECT) {
            self.page = PAIR;
            self.link.connect();
        } else if (kind == IS_LOOK) {
            self.link.lookNow();
        } else if (kind == IS_RUN) {
            self.run = one[2] as Array;
            self.said = runText(one[2] as Array);
            self.kept = true;
            self.send();
        } else if (kind == IS_BUILT_IN) {
            self.open(WatchUi.loadResource(one[2] as ResourceId) as Dictionary);
        } else {
            var here = sentPlan(one[2] as String);
            if (here != null) {
                self.open(here);
            } else {
                self.page = GETTING;
                self.absent = false;
                self.link.want(one[2] as String);
            }
        }
        WatchUi.requestUpdate();
    }

    // A workout that wasn't here before is. Whoever waits for it is taken there.
    function arrived(id as String) as Void {
        if (self.page != PICK) {
            return;
        }
        if ((self.picked()[0] as Number) == IS_LOOK) {
            for (var i = 0; i < self.list.size(); i++) {
                var one = self.list[i] as Array;
                if (one[0] == IS_SENT && id.equals(one[2] as String)) {
                    self.pick = i;
                }
            }
        }
        self.buzz(200);
    }

    // The workout that was waited for is here, or isn't coming.
    function got(plan_ as Dictionary) as Void {
        if (self.page == GETTING) {
            self.open(plan_);
        }
    }

    function missed() as Void {
        self.absent = true;
        WatchUi.requestUpdate();
    }

    private function open(plan_ as Dictionary) as Void {
        self.plan = plan_;
        self.walk = new Walk(plan_);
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
        self.link.unwant();
        self.link.leave();
        self.listChanged();
        self.link.refresh();
        WatchUi.requestUpdate();
    }

    // --- the workout ---------------------------------------------------------

    private function begin(at as Number, led as Boolean) as Void {
        self.began = Time.now().value() - (System.getTimer() - at) / 1000;
        (self.walk as Walk).begin(at, led);
        self.page = WORK;
        self.activity = ActivityRecording.createSession({
            :name => plain(self.title),
            :sport => Activity.SPORT_TRAINING,
            :subSport => Activity.SUB_SPORT_CARDIO_TRAINING
        });
        self.nameLaps(self.activity as ActivityRecording.Session);
        (self.activity as ActivityRecording.Session).start();
        self.buzz(600);
    }

    // Each lap of the Garmin activity says what was done in it: the movement, how much,
    // and with what. The numbers are the `fitField`s of resources/fit/fit.xml, and the
    // lengths, one more than the text, are those of `lapOf` in apps/display/watch.js.
    private function nameLaps(activity_ as ActivityRecording.Session) as Void {
        var lap = FitContributor.MESG_TYPE_LAP;
        var text = FitContributor.DATA_TYPE_STRING;
        self.fields = [
            activity_.createField("amount", 0, text, { :mesgType => lap, :count => 16 }),
            activity_.createField("movement", 1, text, { :mesgType => lap, :count => 48 }),
            activity_.createField("weight", 2, text, { :mesgType => lap, :count => 32 })
        ] as Array<FitContributor.Field>;
    }

    // The lap that is about to close was this movement. Garmin writes down what the fields
    // hold when it closes.
    private function lapWas(mark as Mark) as Void {
        var said = ((self.walk as Walk).cues[mark.cue] as Dictionary)["lap"] as Array?;
        if (said == null) {
            return;
        }
        for (var i = 0; i < self.fields.size(); i++) {
            self.fields[i].setData(said[i] as String);
        }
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

    // The lower right button. In a workout it only ever takes back a press. False where there
    // is none to take back.
    function back() as Boolean {
        if (self.page == LEAD) {
            self.home();
            return true;
        }
        var walk = self.walk as Walk;
        var was = walk.ended;
        var did = walk.back(System.getTimer());
        if (did) {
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
        return did;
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
        if (marks > 0 && walk.marks.size() > marks && walk.last().by != BY_GO && self.activity != null) {
            self.lapWas(walk.marks[marks - 1] as Mark);
            (self.activity as ActivityRecording.Session).addLap();
        }
        if (walk.ended && self.page == WORK) {
            self.page = DONE;
            self.timer.stop();
            if (self.activity != null) {
                self.lapWas(walk.last());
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
        self.said = walk.said(text, self.began);
        self.run = [self.title, walk.endAt / 1000, self.began, false];
        self.kept = keepRun(self.run as Array, self.said);
    }

    // A connected watch leaves it with the account, now or when the phone is near again.
    // Any other shows it on the phone, and so does this one with a run that WEX refused.
    function send() as Void {
        var began = (self.run as Array)[2] as Number;
        if (self.kept && self.link.connected() && !self.link.turnedAway(began)) {
            self.sent = near() ? SENT_GOING : SENT_KEPT;
            self.link.bring(began);
        } else if (sendRun(self.said)) {
            self.sent = SENT_SHOWN;
            markRun(began, true);
        } else {
            self.sent = self.kept ? SENT_KEPT : SENT_NO_ROOM;
        }
        self.page = SENT;
        WatchUi.requestUpdate();
    }

    // The phone went out of reach before the run could go. It goes the next time.
    function waits() as Void {
        if (self.page == SENT && self.sent == SENT_GOING) {
            self.sent = SENT_KEPT;
        }
    }

    // The account answered about a run, or the phone couldn't ask it.
    function answered() as Void {
        if (self.page != SENT) {
            self.listChanged();
            return;
        }
        if (!self.kept) {
            return;
        }
        var began = (self.run as Array)[2] as Number;
        var left = runs();
        self.sent = SENT_SAVED;
        for (var i = 0; i < left.size(); i++) {
            if ((left[i] as Array)[2] == began) {
                self.sent = self.link.gaveUp(began) ? SENT_KEPT : SENT_GOING;
            }
        }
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
                self.lapWas((self.walk as Walk).last());
                (self.activity as ActivityRecording.Session).stop();
            }
            self.keep();
        } else if (self.page == DONE) {
            self.keep();
        }
    }

    function buzz(length as Number) as Void {
        if (Attention has :vibrate) {
            Attention.vibrate([new Attention.VibeProfile(100, length)] as Array<Attention.VibeProfile>);
        }
    }
}

// The name of a Garmin activity: Garmin advises 15 letters at most, and some watches stop
// at a longer one or at letters beyond the plain ones.
function plain(title as String) as String {
    var letters = title.toCharArray();
    var out = "";
    for (var i = 0; i < letters.size() && out.length() < 15; i++) {
        var code = letters[i].toNumber();
        if (code >= 32 && code < 127) {
            out = out + letters[i];
        }
    }
    return out.equals("") ? "WEX" : out;
}
