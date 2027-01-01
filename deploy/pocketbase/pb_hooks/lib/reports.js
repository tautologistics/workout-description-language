// What the routes of wdl_reports.pb.js do. See there for why each of them exists.

const PER_DAY = 10;       // how many things one person may report in a day
const MAILS = 10;         // how many emails go out in a day, whoever reports
const PAGE = "https://wex.androidempathy.com/apps/reports/";
const CONTACT = "wex@androidempathy.com";   // apps/shared/report.js has it too

/** What can be reported: the collection, and the column with its text. */
const KINDS = { workout: ["workouts", "source"], session: ["sessions", "shared"] };
/** In step with apps/shared/report.js, which has the words a reporter reads, and with the migration. */
const REASONS = { offensive: "Offensive or hateful", unsafe: "Could hurt somebody", spam: "Spam or advertising", copied: "Copied without permission", other: "Something else" };

const has = (table, key) => Object.keys(table).indexOf(key) !== -1;
const text = (value) => (typeof value === "string" ? value : "");
/** A moment as PocketBase writes it down, so that the two compare as text. */
const stamp = (ms) => new Date(ms).toISOString().replace("T", " ");
const yesterday = () => stamp(Date.now() - 24 * 60 * 60000);

function adminOnly(who) {
  if (!who.getBool("admin")) throw new ForbiddenError("Only an admin can do this.");
}

/** The row, hidden or not, or undefined. */
function find(app, kind, id) {
  const [row] = id === "" ? [] : app.findRecordsByFilter(KINDS[kind][0], "id = {:id}", "", 1, 0, { id });
  return row;
}

/** Whether its owner shares it still. What is private or deleted is nobody else's business, an admin's included. */
function shared(kind, row) {
  if (!row || row.getString("deleted") !== "") return false;
  return kind === "workout" ? row.getString("visibility") !== "private" : row.getString("shared") !== "";
}

/** The report that was added, or nothing where this person reported the same thing before. */
function report(app, who, body) {
  const kind = text(body.kind), item = text(body.item), reason = text(body.reason);
  if (!has(KINDS, kind)) throw new BadRequestError("Say what it is about.");
  if (!has(REASONS, reason)) throw new BadRequestError("Pick a reason.");
  if (who.getBool("blocked")) throw new ForbiddenError("This account can't report.");
  let row;
  app.runInTransaction((tx) => {
    const it = find(tx, kind, item);
    const about = it && tx.findRecordById("users", it.getString("owner"));
    // The same answer for what never was, what is private and what is hidden already.
    if (!shared(kind, it) || it.getBool("hidden") || about.getBool("blocked")) throw new BadRequestError("It isn't shared any more.");
    if (about.id === who.id) throw new BadRequestError("This is yours. You can change it or delete it.");
    if (tx.findRecordsByFilter("reports", "by = {:by} && kind = {:kind} && item = {:item}", "", 1, 0, { by: who.id, kind, item }).length) return;
    if (tx.countRecords("reports", $dbx.exp("`by` = {:by} AND created >= {:since}", { by: who.id, since: yesterday() })) >= PER_DAY) {
      throw new TooManyRequestsError(`You have reported ${PER_DAY} things since yesterday. Write to ${CONTACT} about the rest.`);
    }
    const made = new Record(tx.findCollectionByNameOrId("reports"));
    for (const [name, value] of Object.entries({ by: who.id, about: about.id, kind, item, reason, note: text(body.note).trim().slice(0, 500) })) made.set(name, value);
    tx.save(made);
    row = made;
  });
  return row;
}

const open = (app, kind, item) => app.findRecordsByFilter("reports", "kind = {:kind} && item = {:item} && settled = ''", "created", 0, 0, { kind, item });

/**
 * One email when something is reported, and no more about it until an admin dealt with that.
 * Nothing in it was written by the reporter or by whoever shared it: a mail program makes a link
 * of any address it finds, and this one is trusted. They are on the page.
 */
function tell(app, row) {
  const kind = row.getString("kind");
  try {
    if (open(app, kind, row.getString("item")).some((r) => r.getBool("mailed"))) return;
    const sent = app.countRecords("reports", $dbx.exp("mailed = TRUE AND created >= {:since}", { since: yesterday() }));
    if (sent >= MAILS) return;
    const to = app.findRecordsByFilter("users", "admin = true && email != ''", "", 0, 0).map((who) => ({ address: who.email() }));
    if (!to.length) return;
    const last = sent === MAILS - 1 ? [`This is the ${MAILS}th email since yesterday, so no more are sent for now. The page has everything.`] : [];
    const says = [`Somebody reported a shared ${kind} on WEX. The reason: ${REASONS[row.getString("reason")].toLowerCase()}.`,
      "See who it was and what it is about, and hide it or leave it:", PAGE, ...last,
      "If others report it too, no other email comes until you have dealt with it."];
    const { senderAddress } = app.settings().meta;
    app.newMailClient().send(new MailerMessage({
      // PocketBase comes with an address at example.com, which no mailbox takes mail from.
      from: { address: /@example\.(com|org)$/.test(senderAddress) || !senderAddress ? CONTACT : senderAddress, name: "WEX" },
      to,
      subject: `A shared ${kind} was reported on WEX`,
      text: says.join("\n\n"),
      html: says.map((line) => `<p>${line === PAGE ? `<a href="${PAGE}">${PAGE}</a>` : line}</p>`).join("\n"),
    }));
    row.set("mailed", true);
    app.save(row);
  } catch (err) {
    app.logger().error("no email about a report", "report", row.id, "error", String(err));
  }
}

const person = (user) => ({ id: user.id, handle: user.getString("handle"), org: user.getBool("org"), admin: user.getBool("admin"), blocked: user.getBool("blocked") });

/** All an admin needs to see: what was reported, the newest first, and what is hidden and who is blocked. */
function list(app) {
  const people = {};
  const who = (id) => { people[id] = people[id] || person(app.findRecordById("users", id)); return people[id]; };
  const show = (kind, row) => ({ kind, item: row.id, by: who(row.getString("owner")), title: kind === "workout" ? row.getString("title") : "", text: row.getString(KINDS[kind][1]), unlisted: row.getString("visibility") === "unlisted" });

  const things = {};
  for (const r of app.findRecordsByFilter("reports", "id != ''", "-created", 0, 0)) {
    const key = `${r.getString("kind")} ${r.getString("item")}`;
    things[key] = [...(things[key] || []), r];
  }
  const reported = [];
  for (const all of Object.values(things)) {
    const now = all.filter((r) => r.getString("settled") === "");
    if (!now.length) continue;
    const kind = now[0].getString("kind");
    const row = find(app, kind, now[0].getString("item"));
    // It comes back here if it is shared again.
    if (!shared(kind, row)) continue;
    reported.push({
      ...show(kind, row), before: all.length - now.length, mailed: now.some((r) => r.getBool("mailed")),
      reports: now.map((r) => ({ handle: who(r.getString("by")).handle, reason: r.getString("reason"), note: r.getString("note"), created: r.getString("created") })),
    });
  }
  const hidden = Object.entries(KINDS).flatMap(([kind, [name]]) =>
    app.findRecordsByFilter(name, "hidden = true", "-updated", 0, 0).filter((row) => shared(kind, row)).map((row) => show(kind, row)));
  return { reported, hidden, blocked: app.findRecordsByFilter("users", "blocked = true", "handle", 0, 0).map(person) };
}

function act(app, what, body) {
  app.runInTransaction((tx) => {
    const settle = (rows) => { for (const r of rows) { r.set("settled", stamp(Date.now())); tx.save(r); } };
    if (what === "block" || what === "unblock") {
      const [user] = tx.findRecordsByFilter("users", "id = {:id}", "", 1, 0, { id: text(body.user) });
      if (!user) throw new NotFoundError("There is no such account any more.");
      if (user.getBool("org") || user.getBool("admin")) throw new BadRequestError("A library or an admin can't be blocked.");
      user.set("blocked", what === "block");
      tx.save(user);
      if (what === "block") settle(tx.findRecordsByFilter("reports", "about = {:id} && settled = ''", "", 0, 0, { id: user.id }));
      return;
    }
    const kind = text(body.kind), item = text(body.item);
    if (!has(KINDS, kind) || ["hide", "show", "leave"].indexOf(what) === -1) throw new NotFoundError("There is no such thing to do.");
    const row = find(tx, kind, item);
    if (!shared(kind, row)) throw new NotFoundError("It isn't shared any more, so there is nothing to do.");
    if (what !== "leave") { row.set("hidden", what === "hide"); tx.save(row); }
    if (what !== "show") settle(open(tx, kind, item));
  });
}

module.exports = { adminOnly, report, tell, list, act, KINDS, REASONS, CONTACT, PER_DAY, MAILS };
