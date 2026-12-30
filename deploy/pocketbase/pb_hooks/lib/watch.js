// What the routes of wdl_watch.pb.js do. See there for why each of them exists.

const MINUTES = 10;       // how long a watch waits to be connected
const WAITING = 300;      // how many may wait at once, from everybody together
const WATCHES = 10;       // how many one person may connect
const SENT = 10;          // how many of the workouts sent to a watch stay, the newest
const KEPT = 20;          // and how many more its owner may keep there for good
const RUNS = 100;         // how many done workouts wait for WEX to be opened
const RUN_MAX = 100000;   // `run` in the migration

const TOKEN = 40;

/** A moment as PocketBase writes it down, so that the two compare as text. */
const stamp = (ms) => new Date(ms).toISOString().replace("T", " ");
const tooOld = () => stamp(Date.now() - MINUTES * 60000);

function startPairing(app, name) {
  const token = $security.randomString(TOKEN);
  const code = $security.randomString(24);
  const check = $security.randomStringWithAlphabet(4, "0123456789");
  app.runInTransaction((tx) => {
    for (const old of tx.findRecordsByFilter("watches", "owner = '' && created < {:t}", "", 0, 0, { t: tooOld() })) tx.delete(old);
    if (tx.countRecords("watches", $dbx.exp("owner = ''")) >= WAITING) throw new TooManyRequestsError("Too many watches are waiting to be connected. Try again in a few minutes.");
    const watch = new Record(tx.findCollectionByNameOrId("watches"));
    watch.set("tokenHash", $security.sha256(token));
    watch.set("code", code);
    watch.set("check", check);
    watch.set("name", typeof name === "string" ? name.replace(/[^\w .+-]/g, "").slice(0, 40) : "");
    tx.save(watch);
  });
  return { token, code, check };
}

/** The watch that waits with this code, or 404. */
function waitingFor(app, code) {
  const [watch] = code === "" ? [] : app.findRecordsByFilter("watches", "code = {:code} && owner = '' && created >= {:t}", "", 1, 0, { code, t: tooOld() });
  if (!watch) throw new NotFoundError("This link was used already, or is older than ten minutes.");
  return watch;
}

function connect(app, code, owner) {
  app.runInTransaction((tx) => {
    const watch = waitingFor(tx, code);
    if (tx.countRecords("watches", $dbx.exp("owner = {:owner}", { owner })) >= WATCHES) throw new BadRequestError("You have ten watches connected. Disconnect one first.");
    watch.set("owner", owner);
    watch.set("code", "");
    watch.set("check", "");
    tx.save(watch);
  });
}

/** The watch that asks, by its token, or 401. It may still be waiting to be connected. */
function watchOf(e) {
  const token = e.request.header.get("X-Watch-Token");
  const [watch] = token.length !== TOKEN ? [] : e.app.findRecordsByFilter("watches", "tokenHash = {:hash}", "", 1, 0, { hash: $security.sha256(token) });
  if (!watch || (watch.getString("owner") === "" && watch.getString("created") < tooOld())) throw new UnauthorizedError("This watch isn't connected.");
  return watch;
}

/** The person the watch is connected to, or 401. */
function ownerOf(watch) {
  const owner = watch.getString("owner");
  if (owner === "") throw new UnauthorizedError("This watch isn't connected.");
  return owner;
}

const newest = (app, owner, limit, skip) => app.findRecordsByFilter("watch_workouts", "owner = {:owner} && keep = false", "-created,-id", limit, skip, { owner });

/**
 * Refuses one more to keep where there are enough. Several marked in the same moment can get
 * past it, and `sentTo` lists those too, so that none is said to stay and doesn't. One that is new
 * may be the 21st: it takes the place of an older one.
 */
function roomToKeep(app, row) {
  if (!row.getBool("keep")) return;
  const others = app.countRecords("watch_workouts", $dbx.exp("owner = {:owner} AND keep = TRUE AND id != {:id}", { owner: row.getString("owner"), id: row.id }));
  if (others >= (row.isNew() ? KEPT + 1 : KEPT)) throw new BadRequestError(`${KEPT} workouts stay on your watch already. Take one off first.`);
}

function keepNewest(app, owner) {
  app.runInTransaction((tx) => { for (const old of newest(tx, owner, 100, SENT)) tx.delete(old); });
}

function sentTo(app, watch) {
  const owner = ownerOf(watch);
  // For the list of watches in the settings. Once a minute is enough to say.
  if (watch.getString("seen") < stamp(Date.now() - 60000)) {
    watch.set("seen", stamp(Date.now()));
    app.save(watch);
  }
  const kept = app.findRecordsByFilter("watch_workouts", "owner = {:owner} && keep = true", "title,id", 200, 0, { owner });
  return [...newest(app, owner, SENT, 0), ...kept]
    .map((w) => ({ id: w.id, title: w.getString("title"), keep: w.getBool("keep") }));
}

function planFor(app, watch, id) {
  const [sent] = app.findRecordsByFilter("watch_workouts", "id = {:id} && owner = {:owner}", "", 1, 0, { id, owner: ownerOf(watch) });
  try { return JSON.parse(sent.getString("plan")); }
  catch (_) { throw new NotFoundError("This workout isn't there."); }
}

/** `run` is what `readRun` in apps/display/watch.js takes; the third part is the second it began. */
function keepRun(app, watch, run) {
  const owner = ownerOf(watch);
  const parts = typeof run === "string" && run.length <= RUN_MAX ? /^\d{1,3}\.[\w-]+\.(\d{1,10})\.[a-z]\d+[\w.]*$/.exec(run) : null;
  if (!parts) throw new BadRequestError("This isn't a workout done on a watch.");
  app.runInTransaction((tx) => {
    const [had] = tx.findRecordsByFilter("watch_runs", "owner = {:owner} && began = {:began}", "", 1, 0, { owner, began: parts[1] });
    if (!had && tx.countRecords("watch_runs", $dbx.exp("owner = {:owner}", { owner })) >= RUNS) throw new TooManyRequestsError("Open WEX first: 100 workouts wait there to be saved.");
    const row = had || new Record(tx.findCollectionByNameOrId("watch_runs"));
    row.set("owner", owner);
    row.set("began", parts[1]);
    row.set("run", run);
    tx.save(row);
  });
}

module.exports = { startPairing, waitingFor, connect, watchOf, sentTo, planFor, roomToKeep, keepNewest, keepRun };
