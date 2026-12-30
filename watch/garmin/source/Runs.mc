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
const KEPT = 5;

// Newest first: [title, seconds taken, when it began, what `readRun` takes].
function runs() as Array {
    var there = Application.Storage.getValue(RUNS);
    if (there == null) {
        return [];
    }
    return there as Array;
}

function keepRun(run as Array) as Void {
    var all = [run] as Array;
    var before = runs();
    for (var i = 0; i < before.size() && all.size() < KEPT; i++) {
        all.add(before[i]);
    }
    // The older ones make room where they don't all fit.
    while (all.size() > 0) {
        try {
            Application.Storage.setValue(RUNS, all as Application.Storage.ValueType);
            return;
        } catch (e) {
            all = all.slice(0, all.size() - 1);
        }
    }
}

// By when it began.
function dropRun(began as Number) as Void {
    var all = [] as Array;
    var before = runs();
    for (var i = 0; i < before.size(); i++) {
        if ((before[i] as Array)[2] != began) {
            all.add(before[i]);
        }
    }
    Application.Storage.setValue(RUNS, all as Application.Storage.ValueType);
}

// False where the phone is out of reach.
function sendRun(run as Array) as Boolean {
    if (!near()) {
        return false;
    }
    Communications.openWebPage(SITE + "/apps/display/", { "run" => run[3] as String }, null);
    return true;
}
