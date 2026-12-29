#!/usr/bin/env bash
# Publish the static apps from origin/main, on the VPS. Normally the forced
# command of the GitHub Action's key (deploy/README.md "## 11. Publishing from
# main"); by hand, `bash ~/wdl/deploy/dreamhost/deploy.sh`.
#
#  1. refuse, touching nothing, unless the target is a commit on origin/main
#     that has the apps and this script, and is not older than what is live
#  2. fast-forward the checkout, build and stage it, and check that every page
#     and module loads, all in a directory nobody is served from
#  3. point pb_public (a symlink) at the new release: one rename, so a visitor
#     gets the old site or the new one and never half of each
#  4. check PocketBase serves exactly that release; if not, put the last one back
#
# The client may name the commit its tests ran on (`deploy <40-hex sha>`), and
# nothing else. Database changes are never applied by it, only reported.
# Exit status is 0 only if the target, or something newer, is live and served.
#
# `database <40-hex sha>` is the other command. It applies the database changes of
# that commit, and is all in database.sh beside this file.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PB_DIR="${PB_DIR:-$HOME/pb}"
BASE_URL="${BASE_URL:-http://127.0.0.1:8090}"
KEEP=5 # releases kept on disk, the live one included
RELEASES="$PB_DIR/pb_releases"
LOG="$RELEASES/last-command.log"
NEEDS=(deploy/dreamhost/deploy.sh scripts/deploy-web.mjs scripts/check-site.mjs
  apps/builder/index.html apps/display/index.html)

# GitHub's logs for this repo are public, so tool output goes to $LOG and only
# its tail is shown, on failure, without the home directory. A lost connection
# must not stop the script halfway, hence `|| true`.
log() { printf '[deploy %s] %s\n' "$(date -u +%H:%M:%S)" "$*" 2>/dev/null || true; }
refuse() { log "REFUSED, nothing changed: $*"; exit 1; }
quiet() { "$@" >"$LOG" 2>&1 || { why "$@"; return 1; }; }
why() {
  log "failed: ${*//$HOME/\~}"
  tail -n 20 "$LOG" | sed -e "s#$HOME#~#g" -e 's/^/  | /' 2>/dev/null || true
}

answering() { curl -fsS -m 5 -o /dev/null "$BASE_URL/api/health" 2>/dev/null; }
served() { # is release $1 what visitors get?
  local try check=(node scripts/check-site.mjs "$RELEASES/$1" --served "$BASE_URL")
  for try in 1 2 3; do
    if [ "$try" -gt 1 ]; then sleep 2; fi
    if "${check[@]}" >"$LOG" 2>&1 && answering; then return 0; fi
  done
  why "${check[@]}"
  return 1
}

point_at() { # rename(2) over the old symlink is atomic
  ln -sfn "pb_releases/$1" "$PB_DIR/pb_public.next"
  mv -T "$PB_DIR/pb_public.next" "$PB_DIR/pb_public"
}

# Runs on every exit. Anything that stops the script between the swap and a
# passed check, a kill included, lands here and is undone.
SWAPPED=''; PREV=''; NEXT=''
finish() {
  local status=$?
  trap '' INT TERM
  if [ -n "$SWAPPED" ]; then
    log "NOT healthy; putting $PREV back"
    # Newer dates than the bad release's: a browser holding a bad file asks "changed
    # since?", and with the old dates PocketBase would answer no.
    sleep 1
    find "$RELEASES/$PREV" -type f -exec touch {} +
    point_at "$PREV"
    if served "$PREV"; then log "rolled back to $PREV and healthy"; else log "ROLLBACK ALSO UNHEALTHY: needs a human"; fi
    if [ "$status" = 0 ]; then status=1; fi
  fi
  exit "$status"
}

database_notice() {
  local file waiting=''
  for file in deploy/pocketbase/pb_migrations/*.js; do
    cmp -s "$file" "$PB_DIR/pb_migrations/${file##*/}" || waiting+=" ${file##*/}"
  done
  diff -rq deploy/pocketbase/pb_hooks "$PB_DIR/pb_hooks" >/dev/null 2>&1 || waiting+=" pb_hooks/"
  if [ -n "$waiting" ]; then log "DATABASE CHANGES NOT APPLIED:$waiting (to apply them, run Deploy with \"database\" ticked)"; fi
}

main() {
  trap '' HUP PIPE
  trap finish EXIT
  trap 'exit 143' INT TERM
  mkdir -p "$RELEASES"
  exec 9>"$RELEASES/.lock"
  flock -w 600 9 || refuse "another deploy has held the lock for 10 minutes"

  local asked="deploy ${1:-}" target head live file
  if [ "${1:-}" = database ]; then asked="$*"; fi
  asked="${SSH_ORIGINAL_COMMAND:-$asked}"
  asked="${asked% }"
  [[ "$asked" =~ ^(deploy|database)(\ [0-9a-f]{40})?$ ]] || refuse "this key only runs: deploy [commit], database [commit]"

  # Non-interactive ssh reads no profile, so a per-user Node is looked for by path.
  PATH="$HOME/.local/node/bin:$PATH"
  # The build strips types with Node itself, so try it: a system package can be new
  # enough and have the function, yet be compiled without what the function needs.
  node -e 'require("node:module").stripTypeScriptTypes("let x: number")' >/dev/null 2>&1 ||
    refuse "this Node ($(node -v 2>/dev/null || echo none)) cannot strip TypeScript. It takes 22.13 or later, compiled with TypeScript support: install the nodejs.org build in ~/.local/node (deploy/README.md, section 11, step 1)"

  cd "$APP_DIR"
  [ "$(git rev-parse --abbrev-ref HEAD)" = main ] || refuse "the checkout is not on main"
  [ -z "$(git status --porcelain)" ] || refuse "the checkout has local changes (git status)"
  quiet git fetch --quiet origin main || refuse "could not fetch origin/main"
  head="$(git rev-parse HEAD)"
  target="${asked#deploy}"; target="${target#database}"; target="${target# }"
  target="${target:-$(git rev-parse origin/main)}"
  git merge-base --is-ancestor "$target" origin/main 2>/dev/null || refuse "$target is not on origin/main"
  live="$(cat "$PB_DIR/pb_public/commit.txt" 2>/dev/null || true)"

  if ! answering; then
    [ ! -e "$PB_DIR/pb_database/before" ] || refuse "PocketBase is not answering, and a database run was cut off. See deploy/README.md, \"When a database run was cut off\""
    refuse "PocketBase is not answering at $BASE_URL"
  fi
  if [[ "$asked" == database* ]]; then
    source deploy/dreamhost/database.sh
    database "$target"
    return
  fi
  if [ -n "$live" ] && git merge-base --is-ancestor "$target" "$live" 2>/dev/null &&
    git merge-base --is-ancestor "$live" origin/main 2>/dev/null; then
    log "nothing to do: ${live:0:7} is live, and ${target:0:7} is not newer"
    database_notice
    return 0
  fi
  git merge-base --is-ancestor "$head" "$target" ||
    refuse "the checkout (${head:0:7}) is not behind ${target:0:7}: main was rewritten, or this is an old run"
  for file in "${NEEDS[@]}"; do
    git cat-file -e "$target:$file" 2>/dev/null || refuse "${target:0:7} has no $file"
  done
  git show "$target:deploy/dreamhost/deploy.sh" | bash -n 2>/dev/null || refuse "deploy.sh in ${target:0:7} does not parse"
  if [ -e "$PB_DIR/pb_public" ] && [ -L "$PB_DIR/pb_public" ]; then
    [[ "$(readlink "$PB_DIR/pb_public")" == pb_releases/* ]] || refuse "pb_public is a link to somewhere else"
  elif [ ! -d "$PB_DIR/pb_public" ]; then refuse "there is no $(basename "$PB_DIR")/pb_public"; fi

  quiet git merge --ff-only --quiet "$target" || refuse "could not fast-forward to ${target:0:7}"
  log "building ${target:0:7}"
  rm -rf ./build # deploy-web.mjs builds, stages, and checks that every page and module loads
  quiet node scripts/deploy-web.mjs --stage-only --skip-tests || { log "the site is unchanged"; return 1; }
  NEXT="$(date -u +%Y%m%dT%H%M%SZ)-${target:0:7}"
  cp -R build/deploy/pb_public "$RELEASES/$NEXT"
  echo "$target" >"$RELEASES/$NEXT/commit.txt"

  # The first time, pb_public is the directory `make deploy` filled: keep it as the first release.
  if [ ! -L "$PB_DIR/pb_public" ]; then
    PREV="$(date -u +%Y%m%dT%H%M%SZ)-by-hand"
    mv "$PB_DIR/pb_public" "$RELEASES/$PREV" && ln -s "pb_releases/$PREV" "$PB_DIR/pb_public"
  fi
  PREV="$(basename "$(readlink "$PB_DIR/pb_public")")"
  SWAPPED=1
  point_at "$NEXT"
  served "$NEXT" || return 1
  SWAPPED=''
  log "healthy at ${target:0:7}"
  database_notice

  # Names start with the date, so this is oldest first.
  find "$RELEASES" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort | head -n "-$KEEP" |
    while read -r file; do
      if [ "$file" != "$NEXT" ] && [ "$file" != "$PREV" ]; then rm -rf "${RELEASES:?}/${file:?}"; fi
    done
}

main "$@"
