#!/usr/bin/env node
/**
 * What GitHub does with the watch app once it is built and tried (.github/workflows/watch.yaml):
 *
 *     node scripts/watch-release.mjs offer         ask Chris, if there is something to ask
 *     node scripts/watch-release.mjs notes         the text of the release
 *
 * `offer` puts what is in the version on the run's page, where the button to approve it is, and says
 * `ask=true` to the workflow. It says `ask=false` when that version has a release already, or when nobody
 * would be asked: GitHub makes an environment that a workflow names by itself, open to all, and a release
 * would then come out with no approval. So it looks, and doesn't assume.
 *
 * Neither goes near Garmin. Its terms are against that, and the upload is Chris's: DEC-078.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { listing } from './watch-build.mjs';

/** Where Chris uploads it. */
export const DASHBOARD = 'https://apps.garmin.com/developer/dashboard';
/** The environment whose reviewer is asked. */
export const GATE = 'garmin-store';
export const tag = (version) => `watch-${version}`;

/** A text in a box that GitHub gives a copy button, whatever is in the text. */
const box = (text) => {
  const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(([run]) => run.length + 1)));
  return `${fence}text\n${text}\n${fence}`;
};

/** The text of the release: what to do with the file, and what to paste. */
export const notes = ({ version, models, parts }, commit = '') => `Version ${version} of the watch app, as it goes to Garmin's store.${commit && ` Built from ${commit}.`}

1. Download **WEX.iq** below.
2. Open the [developer dashboard](${DASHBOARD}), then WEX, and upload the file as its next version: \`${version}\`.
3. Paste the texts, and submit.

### Title

${box(parts.Title)}

### What's new

${box(parts["What's new"])}

### Description

${box(parts.Description)}

<details><summary>${models.length} models</summary>

${models.join(', ')}

</details>
`;

/** Whether to ask, and if not, why. `environment` and `made` are GitHub's answers, null where there is none. */
export function decide(environment, made, version) {
  if (made) return { ask: false, why: `Version ${version} has its release already. For the next one raise "version" in watch/garmin/store/listing.json. To make this one again, delete the release and its tag, ${tag(version)}.` };
  if (!environment?.protection_rules?.some(({ type, reviewers }) => type === 'required_reviewers' && reviewers?.length)) {
    return { ask: false, why: `No release of version ${version}: nobody is set to approve it yet. Setting that up: watch/garmin/store/README.md, "The approval, once". Then press Run workflow on Watch app.` };
  }
  return { ask: true, why: `Version ${version} waits for approval.` };
}

/** What GitHub answers, or null where there is no such thing. Any other fault stops it, so that none is taken for a no. */
function api(path) {
  const done = spawnSync('gh', ['api', path], { encoding: 'utf8' });
  if (done.status === 0) return JSON.parse(done.stdout);
  if (/HTTP 404/.test(done.stderr)) return null;
  console.error(`GitHub refused (${path}):\n${done.stderr?.trim() || done.error?.message}`);
  return process.exit(1);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const what = listing();
  if (process.argv[2] === 'notes') console.log(notes(what, process.env.GITHUB_SHA));
  else if (process.argv[2] === 'offer') {
    const repo = `repos/${process.env.GITHUB_REPOSITORY}`;
    // The tag and not the release: deleting a release leaves its tag, and a new one would sit on that old commit.
    const { ask, why } = decide(api(`${repo}/environments/${GATE}`), api(`${repo}/git/ref/tags/${tag(what.version)}`), what.version);
    appendFileSync(process.env.GITHUB_OUTPUT, `ask=${ask}\ntag=${tag(what.version)}\n`);
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, ask
      ? `## Release ${what.version} of the watch app?\n\nIt compiled and drew its screens for every model that the store lists. **Review deployments**, above, makes a release on GitHub with the text below and the app. Nothing goes to Garmin.\n\n---\n\n${notes(what, process.env.GITHUB_SHA)}`
      : `${why}\n`);
    console.log(`::notice::${why}`);
  } else {
    console.error('Say what to do: offer or notes.');
    process.exit(1);
  }
}
