import Toybox.Application;
import Toybox.Communications;
import Toybox.Lang;
import Toybox.System;

// The runs kept on the watch, and the way to WEX.
//
// There is no account on the watch. It asks the phone to open the board on WEX with
// the run in its address, and there the person looks at it, adds the weights and saves
// it, signed in as they are. Garmin never says whether the phone did, so a run stays
// here and can be sent again: WEX knows it by when it began.

const WEX = "https://wex.androidempathy.com/apps/display/";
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
    Application.Storage.setValue(RUNS, all as Application.Storage.ValueType);
}

// False where the phone is out of reach.
function sendRun(run as Array) as Boolean {
    if (!System.getDeviceSettings().phoneConnected) {
        return false;
    }
    Communications.openWebPage(WEX, { "run" => run[3] as String }, null);
    return true;
}
