import Toybox.Lang;

// Made by scripts/watch-plans.mjs: the workouts that are built in, and where each one is.
function plans() as Array {
    return [
        ["Fran", Rez.JsonData.fran],
        ["Cindy", Rez.JsonData.cindy],
        ["Barbara", Rez.JsonData.barbara],
        ["Tabata Protocol", Rez.JsonData.protocol]
    ];
}
