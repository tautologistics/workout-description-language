import Toybox.Application;
import Toybox.Communications;
import Toybox.Lang;
import Toybox.System;
import Toybox.Timer;
import Toybox.WatchUi;

// How connecting the watch stands.
const LINK_ASKING = 0;
const LINK_WAITING = 1;
const LINK_DONE = 2;
const LINK_FAILED = 3;

// What came of looking for new workouts, where somebody asked for it.
const LOOK_NOT = 0;
const LOOK_ASKING = 1;
const LOOK_NOTHING = 2;
const LOOK_FAILED = 3;

// While the list is on the screen it looks by itself, every 15 seconds for 5 minutes. Each
// one is a message through the phone, so a watch that is left lying there stops.
const LOOK_EVERY = 15000;
const LOOKS = 20;

const TOKEN = "token";
const CONNECTED = "connected";
const SENT_LIST = "sent";
// Those that are to stay and had no room, with every other one gone. They aren't fetched by
// themselves again until the list is another one, or the others would go each time.
const NO_ROOM = "noroom";

// The way to the person's account on WEX, through the phone.
//
// The watch asks for a token of its own and opens a page on the phone, where its owner,
// signed in there, says that this watch is theirs. From then on it gets what they sent
// and leaves there what they did. The routes are in deploy/pocketbase/pb_hooks/wdl_watch.pb.js.
//
// One request at a time: `go` looks at what there is to do and does the first of it, and
// each answer calls it again. What matters most comes first, and that is a workout
// somebody did. Nothing here is waited for: with no phone near, the watch goes on with
// what it has, and asks again the next time.
class Link {
    var state as Number = LINK_ASKING;
    // The number that the page on the phone has to show too.
    var check as String = "";
    var look as Number = LOOK_NOT;

    private var board as Board;
    private var timer as Timer.Timer;
    private var code as String = "";
    private var polling as Boolean = false;
    private var looked as Number = 0;
    private var busy as Boolean = false;
    // The list of sent workouts was asked for, since the app opened or came back to its list.
    private var listed as Boolean = true;
    // What could not be had or left this time, so that it is not asked for over and over.
    private var failed as Dictionary = {};
    // Runs that WEX won't take, by when they began.
    private var away as Dictionary = {};
    // The one somebody chose before it was here, and the one that is on its way.
    private var wanted as String = "";
    private var fetching as String = "";
    private var fetchingKept as Boolean = false;
    private var posting as Number = 0;
    // A run to leave with the account though the phone was shown it: somebody asked for that.
    private var asked as Number = 0;
    private var pairing as Boolean = false;

    function initialize(board_ as Board) {
        self.board = board_;
        self.timer = new Timer.Timer();
    }

    function connected() as Boolean {
        return Application.Storage.getValue(CONNECTED) == true;
    }

    // Whether a run was tried in vain, since the last `refresh`.
    function gaveUp(began as Number) as Boolean {
        return self.failed.hasKey(began);
    }

    // Whether trying again is no use.
    function turnedAway(began as Number) as Boolean {
        return self.away.hasKey(began);
    }

    // --- connecting ----------------------------------------------------------

    function connect() as Void {
        self.state = LINK_ASKING;
        self.check = "";
        if (!near()) {
            self.state = LINK_FAILED;
            return;
        }
        // After the answer that is on its way, which may be that it is connected already.
        self.pairing = true;
        self.go();
    }

    function onPair(status as Number, data as Dictionary or String or Null) as Void {
        self.busy = false;
        if (self.board.page != PAIR) {
            self.go();
            return;
        }
        // Pressed again meanwhile, and one is enough.
        self.pairing = false;
        if (status != 200 || !(data instanceof Dictionary)) {
            self.state = LINK_FAILED;
            WatchUi.requestUpdate();
            return;
        }
        var got = data as Dictionary;
        // Kept at once. Closed before the phone has answered, the app finds out the next time.
        Application.Storage.setValue(TOKEN, got["token"] as String);
        Application.Storage.setValue(CONNECTED, false);
        self.code = got["code"] as String;
        self.check = got["check"] as String;
        self.state = LINK_WAITING;
        self.polling = true;
        self.timer.stop();
        self.timer.start(method(:onTimer), 3000, true);
        self.open();
        WatchUi.requestUpdate();
    }

    // The page on the phone, also when it was missed the first time.
    function open() as Void {
        Communications.openWebPage(SITE + "/apps/settings/", { "pair" => self.code }, null);
    }

    function onTimer() as Void {
        if (!self.polling) {
            self.looked = self.looked + 1;
            if (self.looked > LOOKS || self.board.page != PICK) {
                self.timer.stop();
                return;
            }
        }
        self.listed = false;
        self.go();
    }

    // Away from the page. What was asked on the phone can still be answered.
    function leave() as Void {
        self.pairing = false;
        if (self.polling) {
            self.timer.stop();
            self.polling = false;
        }
    }

    // --- what goes to and fro ------------------------------------------------

    // Look for what is new: when the app opens, and when it is back at its list.
    function refresh() as Void {
        self.listed = false;
        self.failed = {};
        if (!self.polling) {
            self.looked = 0;
            self.timer.stop();
            self.timer.start(method(:onTimer), LOOK_EVERY, true);
        }
        self.go();
    }

    // The same, for somebody who waits for the answer.
    function lookNow() as Void {
        self.look = LOOK_ASKING;
        self.refresh();
    }

    // A workout that is on the list and not on the watch. The board hears of it.
    function want(id as String) as Void {
        self.wanted = id;
        self.failed = {};
        if (!near()) {
            self.wanted = "";
            self.board.missed();
            return;
        }
        self.go();
    }

    // Leave this run with the account.
    function bring(began as Number) as Void {
        self.asked = began;
        self.refresh();
    }

    function unwant() as Void {
        self.wanted = "";
    }

    function go() as Void {
        if (self.busy) {
            return;
        }
        if (self.pairing) {
            self.pairing = false;
            if (self.connected()) {
                self.state = LINK_DONE;
            } else if (!near()) {
                self.state = LINK_FAILED;
            } else {
                self.request(Communications.HTTP_REQUEST_METHOD_POST, "pair",
                    { "name" => WatchUi.loadResource(Rez.Strings.WatchName) as String }, method(:onPair));
                return;
            }
            WatchUi.requestUpdate();
        }
        if (!near()) {
            // Out of reach since it was asked for, so nobody waits for it on the screen.
            if (!self.wanted.equals("")) {
                self.wanted = "";
                self.board.missed();
            }
            self.board.waits();
            if (self.look == LOOK_ASKING) {
                self.look = LOOK_FAILED;
            }
            return;
        }
        if (Application.Storage.getValue(TOKEN) == null) {
            return;
        }
        if (self.connected()) {
            if (!self.wanted.equals("")) {
                self.fetch(self.wanted, false);
                return;
            }
            var all = runs();
            for (var i = 0; i < all.size(); i++) {
                var run = all[i] as Array;
                if ((!wasShown(run) || run[2] == self.asked) && !self.failed.hasKey(run[2])) {
                    self.posting = run[2] as Number;
                    self.request(Communications.HTTP_REQUEST_METHOD_POST, "runs", { "run" => runText(run) }, method(:onRun));
                    return;
                }
            }
        }
        if (!self.listed) {
            self.request(Communications.HTTP_REQUEST_METHOD_GET, "workouts", null, method(:onList));
            return;
        }
        if (self.connected()) {
            // Those that are to stay come first, while there is room.
            if (!self.fetchOne(true)) {
                self.fetchOne(false);
            }
        }
    }

    // True where there was one to fetch.
    private function fetchOne(kept as Boolean) as Boolean {
        var list = sentList();
        for (var i = 0; i < list.size(); i++) {
            var one = list[i] as Array;
            var id = one[0] as String;
            if (isKept(one) == kept && sentPlan(id) == null && !self.failed.hasKey(id) && !(kept && isOn(one, noRoom()))) {
                self.fetch(id, kept);
                return true;
            }
        }
        return false;
    }

    function onRun(status as Number, data as Dictionary or String or Null) as Void {
        self.busy = false;
        if (status == 200) {
            // WEX has it now, so it needn't stay.
            dropRun(self.posting);
        } else {
            self.failed[self.posting] = true;
            if (status == 400) {
                self.away[self.posting] = true;
            }
            self.refused(status);
        }
        self.board.answered();
        self.go();
        WatchUi.requestUpdate();
    }

    function onList(status as Number, data as Dictionary or String or Null) as Void {
        self.busy = false;
        self.listed = true;
        var asked = self.look == LOOK_ASKING;
        if (status != 200 || !(data instanceof Dictionary)) {
            if (asked) {
                self.look = LOOK_FAILED;
            }
            if (self.refused(status) && self.polling) {
                // The ten minutes to answer on the phone are over.
                self.leave();
                self.state = LINK_FAILED;
            }
            self.go();
            WatchUi.requestUpdate();
            return;
        }
        var got = data as Dictionary;
        if (got["connected"] != true) {
            self.go();
            return;
        }
        var first = !self.connected();
        Application.Storage.setValue(CONNECTED, true);
        self.leave();
        self.state = LINK_DONE;
        var more = self.take(got["workouts"] as Array);
        if (asked) {
            self.look = more == null ? LOOK_NOTHING : LOOK_NOT;
        } else {
            self.look = LOOK_NOT;
        }
        if (first) {
            self.board.buzz(600);
        } else if (more != null) {
            self.board.arrived(more);
        }
        self.go();
        WatchUi.requestUpdate();
    }

    // The list is the one on WEX. What is no longer on it leaves the watch. Gives back the
    // first that wasn't here.
    private function take(sent as Array) as String? {
        var before = sentList();
        var now = [] as Array;
        for (var i = 0; i < sent.size(); i++) {
            var one = sent[i] as Dictionary;
            now.add([one["id"], one["title"], one["keep"] == true]);
        }
        var more = null as String?;
        var other = false;
        for (var i = now.size() - 1; i >= 0; i--) {
            if (!isOn(now[i] as Array, before)) {
                more = (now[i] as Array)[0] as String;
                other = true;
            }
        }
        for (var i = 0; i < before.size(); i++) {
            if (!isOn(before[i] as Array, now)) {
                Application.Storage.deleteValue("p" + (before[i] as Array)[0]);
                other = true;
            }
        }
        if (other) {
            Application.Storage.deleteValue(NO_ROOM);
        }
        // What went made room, and more makes way for the list. Without any it stays as it was,
        // and nothing new is said to be there, or every look would say so.
        if (!storeFirst(SENT_LIST, now as Application.Storage.ValueType, false)) {
            more = null;
        }
        self.board.listChanged();
        return more;
    }

    private function fetch(id as String, kept as Boolean) as Void {
        self.fetching = id;
        self.fetchingKept = kept;
        self.request(Communications.HTTP_REQUEST_METHOD_GET, "workouts/" + id, null, method(:onPlan));
    }

    function onPlan(status as Number, data as Dictionary or String or Null) as Void {
        self.busy = false;
        var id = self.fetching;
        var asked = self.wanted.equals(id);
        if (asked) {
            self.wanted = "";
        }
        if (status == 200 && data instanceof Dictionary) {
            var plan = data as Application.Storage.ValueType;
            if (self.fetchingKept ? !storeFirst("p" + id, plan, false) : !store("p" + id, plan)) {
                // The watch is full. It is fetched again when it is chosen.
                self.failed[id] = true;
                if (self.fetchingKept) {
                    var big = noRoom();
                    big.add([id]);
                    store(NO_ROOM, big as Application.Storage.ValueType);
                }
            }
            if (asked) {
                self.board.got(data as Dictionary);
            }
        } else {
            self.failed[id] = true;
            self.refused(status);
            if (asked) {
                self.board.missed();
            }
        }
        self.go();
        WatchUi.requestUpdate();
    }

    // The account doesn't know this watch any more: it was disconnected there, or never
    // connected in time. Then it is as it was before it was connected.
    private function refused(status as Number) as Boolean {
        if (status != 401) {
            return false;
        }
        Application.Storage.deleteValue(TOKEN);
        Application.Storage.deleteValue(CONNECTED);
        self.take([] as Array);
        if (!self.wanted.equals("")) {
            self.wanted = "";
            self.board.missed();
        }
        return true;
    }

    private function request(how as Communications.HttpRequestMethod, what as String, body as Dictionary?,
            answer as Method(status as Number, data as Dictionary or String or Null) as Void) as Void {
        self.busy = true;
        var headers = {} as Dictionary;
        if (body != null) {
            headers["Content-Type"] = Communications.REQUEST_CONTENT_TYPE_JSON;
        }
        var token = Application.Storage.getValue(TOKEN);
        if (token != null) {
            headers["X-Watch-Token"] = token as String;
        }
        Communications.makeWebRequest(SITE + "/api/watch/" + what, body, {
            :method => how,
            :headers => headers,
            :responseType => Communications.HTTP_RESPONSE_CONTENT_TYPE_JSON
        }, answer);
    }
}

function near() as Boolean {
    return System.getDeviceSettings().phoneConnected;
}

// What was sent, newest first, and then what always stays: [id, title, whether it does].
function sentList() as Array {
    var there = Application.Storage.getValue(SENT_LIST);
    if (there == null) {
        return [];
    }
    return there as Array;
}

// Of the list, those that had no room: [id].
function noRoom() as Array {
    var there = Application.Storage.getValue(NO_ROOM);
    if (there == null) {
        return [];
    }
    return there as Array;
}

// Whether this one, by its id, is on the list.
function isOn(one as Array, list as Array) as Boolean {
    for (var i = 0; i < list.size(); i++) {
        if ((one[0] as String).equals((list[i] as Array)[0] as String)) {
            return true;
        }
    }
    return false;
}

// A list from before there were any has no third part.
function isKept(one as Array) as Boolean {
    return one.size() > 2 && one[2] == true;
}

function sentPlan(id as String) as Dictionary? {
    return Application.Storage.getValue("p" + id) as Dictionary?;
}
