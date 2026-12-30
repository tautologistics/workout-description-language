import Toybox.Application;
import Toybox.Communications;
import Toybox.Lang;

// The runs kept on the watch, until WEX has them.
//
// A connected watch leaves them with the account by itself (Link.mc). One that isn't asks
// the phone to open the board on WEX with the run in its address, and there the person
// looks at it, adds the weights and saves it, signed in as they are. Garmin never says
// whether the phone did, so such a run stays here and can be sent again: WEX knows it by
// when it began.

const SITE = "https://wex.androidempathy.com";
const RUNS = "runs";
// Of those that were shown on the phone. One that was neither shown nor left with the
// account is the only copy there is, and stays however many there are.
const KEPT = 5;

// Newest first: [title, seconds taken, when it began, whether the phone was shown it].
// What `readRun` takes of each is kept beside them, since a value has a limit to its size.
// The first version of the app had it in the list, in place of the last one, and nobody
// knows whether the phone was shown those.
function runs() as Array {
    var there = Application.Storage.getValue(RUNS);
    if (there == null) {
        return [];
    }
    return there as Array;
}

function wasShown(run as Array) as Boolean {
    return run[3] == true;
}

function runText(run as Array) as String {
    var there = Application.Storage.getValue("r" + run[2]);
    if (there != null) {
        return there as String;
    }
    return run[3] as String;
}

// False where the watch has no room for it, whatever makes way.
function keepRun(run as Array, text as String) as Boolean {
    if (!storeFirst("r" + run[2], text, true)) {
        return false;
    }
    var all = [run] as Array;
    var before = runs();
    var shown = 0;
    for (var i = 0; i < before.size(); i++) {
        var old = before[i] as Array;
        if (wasShown(old)) {
            shown = shown + 1;
        }
        if (wasShown(old) && shown > KEPT) {
            Application.Storage.deleteValue("r" + old[2]);
        } else {
            all.add(old);
        }
    }
    return storeFirst(RUNS, all as Application.Storage.ValueType, true);
}

// Before the workouts that can be fetched again. They make way one at a time: first those sent
// last, and then, where it matters more than `all` of them, those that are to stay for when
// there is no phone.
function storeFirst(key as String, value as Application.Storage.ValueType, all as Boolean) as Boolean {
    if (store(key, value)) {
        return true;
    }
    return makeWay(key, value, false) || (all && makeWay(key, value, true));
}

function makeWay(key as String, value as Application.Storage.ValueType, kept as Boolean) as Boolean {
    var list = sentList();
    for (var i = list.size() - 1; i >= 0; i--) {
        var one = list[i] as Array;
        if (isKept(one) == kept) {
            Application.Storage.deleteValue("p" + one[0]);
            if (store(key, value)) {
                return true;
            }
        }
    }
    return false;
}

function store(key as String, value as Application.Storage.ValueType) as Boolean {
    try {
        Application.Storage.setValue(key, value);
        return true;
    } catch (e) {
        return false;
    }
}

// Whether the phone was shown it, by when it began.
function markRun(began as Number, shown as Boolean) as Void {
    var all = runs();
    for (var i = 0; i < all.size(); i++) {
        var run = all[i] as Array;
        if (run[2] == began) {
            // One of the first version has its text where the mark goes, so that moves first.
            if (store("r" + began, runText(run))) {
                run[3] = shown;
            }
        }
    }
    store(RUNS, all as Application.Storage.ValueType);
}

function dropRun(began as Number) as Void {
    var all = [] as Array;
    var before = runs();
    for (var i = 0; i < before.size(); i++) {
        if ((before[i] as Array)[2] != began) {
            all.add(before[i]);
        }
    }
    store(RUNS, all as Application.Storage.ValueType);
    Application.Storage.deleteValue("r" + began);
}

// False where the phone is out of reach.
function sendRun(text as String) as Boolean {
    if (!near()) {
        return false;
    }
    Communications.openWebPage(SITE + "/apps/display/", { "run" => text }, null);
    return true;
}
