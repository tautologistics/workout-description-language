# Apply the database changes of a commit on main: its pb_migrations and pb_hooks.
# deploy.sh reads this file for the command `database [commit]` and has by then taken
# the lock, and checked that the commit is on main and PocketBase answers. Only a
# person starts it (deploy/README.md, "Database changes"). A push never does.
#
#  1. refuse, touching nothing, if main has newer database files than this commit
#  2. rehearse on a copy of the live database: run the migrations, start PocketBase on
#     it with the new hooks, read from it. The live one goes on serving meanwhile
#  3. stop PocketBase, so that nothing can be saved that a way back would lose
#  4. take a snapshot, check it, and keep it in pb_backups
#  5. move the new files in, run the migrations, start PocketBase and check it
#
# Whatever fails from 3 on, a kill included, puts files and database back as they were.
# The log is public: of what PocketBase says only the lines that name an error are shown.

WORK="$PB_DIR/pb_database" # holds copies of the database, and is gone after each run
UNDO="$WORK/before"        # what was moved out; there from the stop until all is well, so a run that was cut off leaves it
DATA="$PB_DIR/pb_data"
BACKUPS="$PB_DIR/pb_backups"
MINE=''; REHEARSAL=''; STOPPED=''; CHANGED=''; STARTED=''; BACKUP=''; STAMP=''

# A command run over SSH may not be told where the user's systemd listens.
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
# Without 9>&- and 3>&- whatever it starts could go on holding the lock and the connection.
service() { systemctl --user "$1" pocketbase 9>&- 3>&-; }

# hooksWatch: with it on, PocketBase starts without a hook that does not load, so a guard
# would be gone and nothing would say so. dev: it prints every statement, with its values.
STRICT=(--hooksWatch=false --dev=false)
migrations() { "$PB_DIR/pocketbase" migrate up --dir "$1" "${STRICT[@]}" 9>&- 3>&-; }

fail() { # from here on something ran, so say what it said, and let finish_database undo it
  log "failed: $1"
  cp "$LOG" "$RELEASES/last-database-failure.log" || true
  { grep -aE 'panic:|[Ff]ailed|[Ee]rror' "$LOG" | head -n 5 |
    sed -E -e "s#$HOME#~#g" -e 's/[^[:space:]]+@[^[:space:]]+/(address)/g' -e 's/^/  | /' 2>/dev/null; } || true
  exit 1
}

snapshot() { sqlite3 "$1" ".timeout 10000" ".backup '$2'" && [ -s "$2" ]; }
fit() { node deploy/pocketbase/backup-to-s3.mjs check "$1"; } # opens, is whole, has users, workouts and movements

pending() { # which migrations in directory $1 has database $2 not had?
  node -e '
    const [dir, file] = process.argv.slice(1);
    const db = new (require("node:sqlite").DatabaseSync)(file, { readOnly: true });
    const had = new Set(db.prepare("SELECT file FROM _migrations").all().map((row) => row.file));
    console.log(require("node:fs").readdirSync(dir).filter((name) => name.endsWith(".js") && !had.has(name)).join(" "));
  ' "$1" "$2" 2>"$LOG"
}

reads() { # does the PocketBase at $1 give a visitor a workout? ($2: its process, if it is ours)
  local try
  for ((try = 0; try < ${TRIES:-60}; try++)); do
    if curl -fsS -m 5 "$1/api/collections/workouts/records?perPage=1" 2>/dev/null | grep '"id":' >/dev/null; then return 0; fi
    if [ -n "${2:-}" ] && ! kill -0 "$2" 2>/dev/null; then return 1; fi
    sleep 0.5
  done
  return 1
}

stop_rehearsal() {
  if [ -n "$REHEARSAL" ]; then kill "$REHEARSAL" 2>/dev/null || true; wait "$REHEARSAL" 2>/dev/null || true; REHEARSAL=''; fi
}

put_back() { # the renames and the copy each leave either the old or the new, so this can start from any point
  local dir
  service stop || return 1
  if [ -n "$STARTED" ]; then
    # PocketBase ran on it for a moment, so somebody may have saved something.
    if snapshot "$DATA/data.db" "$BACKUPS/data-$STAMP-undone.db"; then log "the database as it was just now is kept: data-$STAMP-undone.db"
    else log "could not keep a copy of the database as it was just now"; return 1; fi
  fi
  cp "$BACKUPS/$BACKUP" "$DATA/data.db.next" || return 1
  rm -f "$DATA/data.db-wal" "$DATA/data.db-shm" # left beside another database, they would spoil it
  mv "$DATA/data.db.next" "$DATA/data.db" || return 1
  for dir in pb_migrations pb_hooks; do
    if [ -d "$UNDO/$dir" ]; then rm -rf "${PB_DIR:?}/$dir" && mv "$UNDO/$dir" "$PB_DIR/$dir" || return 1; fi
  done
}

finish_database() {
  local status=$? back=1
  trap '' INT TERM
  set +e
  exec >&3 2>&3 # a signal can end the run inside a function whose output goes to $LOG
  stop_rehearsal
  if [ -n "$CHANGED" ]; then
    log "putting the database and its files back as they were"
    put_back >"$LOG.undo" 2>&1 || back=''
    cat "$LOG.undo" 2>/dev/null | grep -a '^\[deploy'
  fi
  if [ -n "$STOPPED" ]; then
    service start >/dev/null 2>&1
    if [ -z "$back" ]; then log "COULD NOT PUT EVERYTHING BACK: needs a human. The database from before is $BACKUP in pb_backups"
    elif reads "$BASE_URL"; then log "PocketBase is running and healthy, as before this run"
    else log "POCKETBASE IS NOT ANSWERING: needs a human"; fi
    if [ "$status" = 0 ]; then status=1; fi
  fi
  if [ -n "$MINE" ] && [ -n "$back" ]; then rm -rf "$WORK"; fi
  exit "$status"
}

database() {
  local target="$1" waiting file port since from=(deploy/pocketbase/pb_migrations deploy/pocketbase/pb_hooks)
  exec 3>&1
  trap finish_database EXIT
  umask 077

  [ ! -e "$UNDO" ] || refuse "an earlier run was cut off while it changed the database. See deploy/README.md, \"When a database run was cut off\""
  git diff --quiet "$target" origin/main -- "${from[@]}" ||
    refuse "main has newer database files than ${target:0:7}. Start a new run, which takes the newest"
  for file in "$PB_DIR/pocketbase" "$DATA/data.db" "$PB_DIR/pb_migrations" "$PB_DIR/pb_hooks"; do
    [ -e "$file" ] || refuse "there is no ${file//$HOME/\~}"
  done
  [ -n "$(command -v sqlite3)" ] || refuse "there is no sqlite3 to take the snapshot with"
  service is-active >/dev/null 2>&1 || refuse "systemd does not say that the service pocketbase is running, so it could not be stopped and started"

  MINE=1
  STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
  rm -rf "$WORK"
  mkdir -p "$WORK/pb_data" "$BACKUPS"
  snapshot "$DATA/data.db" "$WORK/pb_data/data.db" >"$LOG" 2>&1 || fail "copying the live database. Nothing changed"

  # The box can hold migrations that its admin page wrote, so the repo's go in beside them.
  mkdir "$WORK/repo"
  git archive "$target" "${from[@]}" | tar -x -C "$WORK/repo" || fail "reading the files of ${target:0:7}. Nothing changed"
  cp -R "$PB_DIR/pb_migrations" "$WORK/pb_migrations"
  for file in "$WORK/repo/deploy/pocketbase/pb_migrations/"*.js; do
    if [ -e "$WORK/pb_migrations/${file##*/}" ] && ! cmp -s "$file" "$WORK/pb_migrations/${file##*/}"; then
      log "note: ${file##*/} is not the file the server has. If it ran before, it does not run again"
    fi
    cp "$file" "$WORK/pb_migrations/"
  done
  mv "$WORK/repo/deploy/pocketbase/pb_hooks" "$WORK/pb_hooks"
  waiting="$(pending "$WORK/pb_migrations" "$WORK/pb_data/data.db")" || fail "reading which migrations the database has had. Nothing changed"
  if [ -z "$waiting" ] && diff -rq "$WORK/pb_migrations" "$PB_DIR/pb_migrations" >/dev/null && diff -rq "$WORK/pb_hooks" "$PB_DIR/pb_hooks" >/dev/null; then
    log "nothing to do: the database has every change in ${target:0:7}"
    return 0
  fi
  log "to apply from ${target:0:7}: ${waiting:-no migrations}$(diff -rq "$WORK/pb_hooks" "$PB_DIR/pb_hooks" >/dev/null || echo ', and new hooks')"

  log "rehearsing on a copy"
  migrations "$WORK/pb_data" >"$LOG" 2>&1 || fail "the migrations, on a copy. Nothing changed"
  port="$(node -e 'const s = require("node:net").createServer().listen(0, "127.0.0.1", () => { console.log(s.address().port); s.close(); })')"
  "$PB_DIR/pocketbase" serve --http "127.0.0.1:$port" --dir "$WORK/pb_data" "${STRICT[@]}" >"$LOG" 2>&1 9>&- 3>&- &
  REHEARSAL=$!
  reads "http://127.0.0.1:$port" "$REHEARSAL" || fail "starting PocketBase on the copy and reading from it. Nothing changed"
  stop_rehearsal
  fit "$WORK/pb_data/data.db" >"$LOG" 2>&1 || fail "checking the copy after the migrations. Nothing changed"

  log "stopping PocketBase"
  since=$SECONDS
  mkdir "$UNDO"
  STOPPED=1
  service stop >"$LOG" 2>&1 || fail "stopping PocketBase"
  BACKUP="data-$STAMP-before-${target:0:7}.db"
  snapshot "$DATA/data.db" "$BACKUPS/$BACKUP" >"$LOG" 2>&1 || fail "taking the snapshot"
  fit "$BACKUPS/$BACKUP" >"$LOG" 2>&1 || fail "checking the snapshot"
  log "snapshot taken and checked: $BACKUP"

  CHANGED=1
  for file in pb_migrations pb_hooks; do
    mv "$PB_DIR/$file" "$UNDO/$file"
    mv "$WORK/$file" "$PB_DIR/$file"
  done
  migrations "$DATA" >"$LOG" 2>&1 || fail "the migrations"
  STARTED=1
  service start >"$LOG" 2>&1 || fail "starting PocketBase"
  reads "$BASE_URL" || fail "PocketBase does not answer, or does not give a visitor workouts"
  file="$(pending "$PB_DIR/pb_migrations" "$DATA/data.db")" || fail "reading which migrations the database has had"
  [ -z "$file" ] || fail "these have not run: $file"

  CHANGED=''; STOPPED=''
  log "database changes of ${target:0:7} applied and healthy. The site was away for about $((SECONDS - since)) seconds. The database from before is kept for 30 days: $BACKUP"
}
