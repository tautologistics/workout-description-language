# WDL — task runner.  `make` (or `make help`) lists the targets.
#
# Thin wrappers over the commands documented in
# docs/context/topics/running-it.md.  This file is the single memorable surface,
# not new build logic: every target's underlying `node scripts/*` form still
# runs directly if you want it.
#
# This repo is install-free by design — no node_modules, no lockfile; ohm-js is
# vendored into packages/core/src/grammar/vendor/.  Keep it that way: no target
# here may introduce a dependency or a package manager step.

# Load ./.env (git-ignored) when it exists, so the database and deploy targets
# pick up WDL_PB_URL / WDL_PB_ADMIN_* / WDL_DEPLOY_* without an inline
# `VAR=… make …` prefix.  Copy .env.example to .env and fill it in.  GNU Make
# parses the file: no quotes, no '#' mid-value, no '$'.  `export` (inside the
# guard, so nothing changes when .env is absent) pushes the values into every
# recipe's environment, where the `node scripts/*` commands read them.  The
# `?=` defaults below still fill in anything .env leaves unset.  Precedence:
# `make VAR=x <target>` (a make argument) overrides .env; .env overrides the
# `?=` defaults and a `VAR=x make` shell prefix.
ifneq (,$(wildcard ./.env))
include .env
export
endif

PORT ?= 8081

# Deploy target host: set WDL_DEPLOY_SSH in `.env` (an `~/.ssh/config` alias or
# user@host).  No default in the repo, which is public, so the server's address
# stays out of it.  `export` pushes the value into the recipes so
# `scripts/deploy-web.mjs` sees it.
export WDL_DEPLOY_SSH
need_ssh = @test -n "$(WDL_DEPLOY_SSH)" || { echo "WDL_DEPLOY_SSH is not set: add it to .env (see .env.example)"; exit 1; }

# Where `make backups:pull` drops the DB snapshots it fetches off the VPS.
# Repo-relative by default — `db-backups/` at the repo root, whose contents are
# git-ignored (the directory and its README are tracked).  No `--delete` on that
# rsync, so it keeps history past the box's own 30-day prune (deploy/README.md
# §9).  Set an absolute path in `.env` / the environment to keep backups
# elsewhere.
WDL_BACKUP_DIR ?= db-backups

.DEFAULT_GOAL := help

.PHONY: help install test test\:deploy build serve registry goldens versions aliases corpora watch\:plans watch\:build watch\:package watch\:store watch\:models watch\:secrets \
        curation\:sheet curation\:check curation\:apply movements\:load movements\:dump \
        movements\:load\:dry workouts\:load workouts\:dump workouts\:describe vocab\:load goals\:load deploy deploy\:dry deploy\:db deploy\:unit backups\:pull backups\:check clean

help: ## List the targets
	@grep -hE '^[a-z][a-z:\\-]*:.*## ' $(MAKEFILE_LIST) \
		| sort \
		| awk 'BEGIN { FS = ":.*## " } { name = $$0; sub(/:[^:]*##.*/, "", name); gsub(/\\/, "", name); printf "  \033[36m%-15s\033[0m %s\n", name, $$2 }'

install: ## Nothing to install — this repo is install-free by design
	@echo "Nothing to install: no node_modules, no lockfile. ohm-js is vendored."

test: ## Run the core test suite
	npm --prefix packages/core test

test\:deploy: ## Run the scripts that live on the VPS against a pretend one  (needs Linux: flock, GNU mv; and age)
	node --test deploy/dreamhost/deploy.test.mjs deploy/dreamhost/database.test.mjs deploy/dreamhost/connect.test.mjs deploy/pocketbase/backup-to-s3.test.mjs deploy/pocketbase/test-server.test.mjs deploy/pocketbase/pb_hooks.test.mjs deploy/pocketbase/pb_rules.test.mjs deploy/pocketbase/proxy.test.mjs

build: ## Emit the core as browser modules into build/web/core/
	node scripts/build-web.mjs

serve: build ## Build, then serve the repo root  (override with PORT=NNNN)
	node scripts/serve.mjs $(PORT)

registry: ## Rebuild registry/ from its sources (the whole canonical pipeline)
	node scripts/build-canonical.ts

goldens: ## Regenerate the golden files, then show what moved
	node packages/core/test/golden/generate.ts
	@git --no-pager diff --stat -- \
		packages/core/test/golden registry/workouts.canonical.json || true

versions: ## Date every form in the vocabulary, and write spec/versions.md  (after adding a version or a case)
	node packages/core/test/golden/vocabulary.ts
	node packages/core/test/golden/ledger.ts $(ARGS)

aliases: ## Report every name two records answer to, and who wins
	node scripts/check-aliases.mjs

curation\:sheet: ## Emit curation-sheet.csv (the movement-modifier hand-pass sheet)
	node scripts/export-movement-curation.mjs curation-sheet.csv

curation\:check: ## Dry-run a curated CSV against the registry — report only  (CSV=path)
	$(if $(CSV),,$(error set CSV=<curated.csv> — e.g. make curation:check CSV=chunk.csv))
	node scripts/import-movement-curation.mjs $(CSV)

curation\:apply: ## Land a curated CSV into registry/movements.json  (CSV=path)
	$(if $(CSV),,$(error set CSV=<curated.csv> — e.g. make curation:apply CSV=chunk.csv))
	node scripts/import-movement-curation.mjs $(CSV) --apply

watch\:plans: ## Put workouts into the Garmin app  (FILES="a.wdl b.wdl", or the usual four)
	node scripts/watch-plans.mjs $(FILES)

watch\:build: ## Build the Garmin app into watch/garmin/bin/WEX.prg  (DEVICE=fr965 for another model than fenix7)
	@node scripts/watch-build.mjs $(DEVICE)

watch\:package: ## Pack the Garmin app into watch/garmin/bin/WEX.iq, for Garmin's store
	@node scripts/watch-build.mjs store

watch\:store: ## Everything for the public listing in Garmin's store, into watch/garmin/bin/store/
	@node scripts/watch-build.mjs public

watch\:models: ## Try the Garmin app on every model whose files are here, in Garmin's simulator  (DEVICE="fr965 fenix6pro" for some)
	@node scripts/watch-models.mjs $(DEVICE)

watch\:secrets: ## Give GitHub the key that signs the Garmin app, so that it can build it too
	@node scripts/watch-secrets.mjs

corpora: ## Check SOURCES.json/.md still count the corpora right
	node scripts/describe-corpora.mjs

movements\:load: ## Ingest registry/movements.json -> the movements collection over /api  (idempotent; WDL_PB_URL / admin creds for prod)
	node scripts/movements-to-db.mjs

movements\:load\:dry: ## Same as movements:load, but reports what would change and writes nothing  (still needs admin creds, read from .env)
	node scripts/movements-to-db.mjs --dry-run

movements\:dump: ## Dump the movements collection -> registry/movements.json over /api  (reviewable diff; --dry-run / --check via ARGS=)
	node scripts/movements-from-db.mjs $(ARGS)

workouts\:load: ## Ingest examples/workouts/**/*.wdl -> the workouts collection over /api + regenerate fixtures  (idempotent; ARGS=--dry-run, or --from <folder> --library <handle>; superuser creds for prod)
	node scripts/workouts-to-db.mjs $(ARGS)

workouts\:dump: ## Copy the live library workouts back into examples/workouts/ over /api, before a load overwrites them  (ARGS=--dry-run, or --to <folder> --library <handle>; no creds)
	node scripts/workouts-from-db.mjs $(ARGS)

workouts\:describe: ## Store each library workout's format and movements in the database, for the browse page's filters  (idempotent; ARGS=--dry-run; superuser creds for prod)
	node scripts/describe-workouts.mjs $(ARGS)

vocab\:load: ## Ingest registry/{equipment,patterns}.json -> the equipment + patterns collections over /api  (idempotent; ARGS=--dry-run; WDL_PB_URL / admin creds for prod)
	node scripts/vocab-to-db.mjs $(ARGS)

goals\:load: ## Ingest examples/goals/*.wdlg -> the goals collection over /api as global rows  (idempotent; ARGS=--dry-run; WDL_PB_URL / admin creds for prod)
	node scripts/goals-to-db.mjs $(ARGS)

deploy: ## Deploy the static apps  (needs WDL_DEPLOY_SSH in .env)
	node scripts/deploy-web.mjs

deploy\:dry: ## Same as deploy, but rsync runs with -n (no writes)
	node scripts/deploy-web.mjs --dry-run

deploy\:db: ## Sync pb_migrations/ and pb_hooks/ to the VPS and restart PocketBase to apply. No backup, no way back: the Deploy workflow with "database" ticked has both
	$(need_ssh)
	rsync -av deploy/pocketbase/pb_migrations/*.js $(WDL_DEPLOY_SSH):pb/pb_migrations/
	rsync -av --delete deploy/pocketbase/pb_hooks/ $(WDL_DEPLOY_SSH):pb/pb_hooks/
	ssh $(WDL_DEPLOY_SSH) 'systemctl --user restart pocketbase && sleep 2 && curl -fsS http://127.0.0.1:8090/api/health && echo'

deploy\:unit: ## Install deploy/pocketbase/pocketbase.user.service on the VPS (daemon-reload + restart)
	$(need_ssh)
	rsync -av deploy/pocketbase/pocketbase.user.service $(WDL_DEPLOY_SSH):.config/systemd/user/pocketbase.service
	ssh $(WDL_DEPLOY_SSH) 'systemctl --user daemon-reload && systemctl --user restart pocketbase && sleep 2 && curl -fsS http://127.0.0.1:8090/api/health && echo'

backups\:pull: ## Pull the VPS DB backups off the box into db-backups/ (WDL_BACKUP_DIR; no --delete)
	$(need_ssh)
	mkdir -p $(WDL_BACKUP_DIR)
	rsync -av $(WDL_DEPLOY_SSH):pb/pb_backups/ $(WDL_BACKUP_DIR)/

backups\:check: ## Check that a downloaded DB snapshot is fit to restore  (FILE=path; default the newest in WDL_BACKUP_DIR)
	node deploy/pocketbase/backup-to-s3.mjs check $(or $(FILE),$(shell ls -t $(WDL_BACKUP_DIR)/data-*.db 2>/dev/null | head -1))

clean: ## Remove build/ and scratch output
	rm -rf build pairs.json curation-sheet.csv
