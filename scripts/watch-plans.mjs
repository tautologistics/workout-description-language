#!/usr/bin/env node
/**
 * Put workouts into the Garmin app: `make watch:plans`, or with a list of its own,
 * `make watch:plans FILES="examples/workouts/crossfit/helen.wdl my.wdl"`.
 *
 * Until the watch can fetch a workout from WEX, the ones it has are built in. Each is
 * prepared by the code WEX will send one with (`planOf` in apps/display/watch.js), so
 * the watch can't tell the difference.
 *
 * Writes watch/garmin/resources/plans/ and watch/garmin/source/Plans.mc, both whole.
 */
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../packages/core/node.ts';
import { parse } from '../packages/core/src/parse.ts';
import { compile } from '../packages/core/src/timeline.ts';
import { run } from '../packages/core/src/run.ts';
import { planOf } from '../apps/display/watch.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** One by time, one by rounds, one with long rests, one that a clock runs. */
export const USUAL = ['crossfit/fran', 'crossfit/cindy', 'crossfit/barbara', 'tabata/protocol']
  .map((name) => join(root, 'examples/workouts', `${name}.wdl`));

/** A name as Monkey C will have it. */
const idOf = (file) => basename(file, '.wdl').replace(/\W+/g, '_').replace(/^(?=\d)/, '_');

/** What the files come to: `[name of a file under watch/garmin/, its text]`. */
export function plansFrom(files) {
  const plans = files.map((file) => {
    const text = readFileSync(file, 'utf8').trimEnd();
    const { workout, errors } = parse(text);
    if (errors.length) throw new Error(`${relative(root, file)}: line ${errors[0].line}: ${errors[0].message}`);
    const laid = run(compile(workout));
    if (!laid.cues.length) throw new Error(`${relative(root, file)}: nothing to do in it`);
    const title = workout.title ?? basename(file, '.wdl');
    return { id: idOf(file), title, plan: planOf({ text, title, laid }) };
  });
  const ids = plans.map((p) => p.id);
  const twice = ids.find((id, i) => ids.indexOf(id) !== i);
  if (twice) throw new Error(`two files are called ${twice}`);
  return [
    ...plans.map(({ id, plan }) => [`resources/plans/${id}.json`, `${JSON.stringify(plan)}\n`]),
    ['resources/plans/plans.xml', `<!-- Made by scripts/watch-plans.mjs. -->\n<resources>\n${
      ids.map((id) => `    <jsonData id="${id}" filename="${id}.json"/>\n`).join('')}</resources>\n`],
    ['source/Plans.mc', `import Toybox.Lang;\n\n// Made by scripts/watch-plans.mjs: the workouts that are built in, and where each one is.\nfunction plans() as Array {\n    return [\n${
      plans.map(({ id, title }) => `        [${JSON.stringify(title)}, Rez.JsonData.${id}]`).join(',\n')}\n    ];\n}\n`],
  ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = process.argv.slice(2);
  const made = plansFrom(files.length ? files : USUAL);
  const app = join(root, 'watch/garmin');
  const folder = join(app, 'resources/plans');
  mkdirSync(folder, { recursive: true });
  for (const old of readdirSync(folder)) if (/\.(json|xml)$/.test(old)) rmSync(join(folder, old));
  for (const [name, text] of made) writeFileSync(join(app, name), text);
  console.log(`${made.length - 2} workouts in the watch app: ${made.slice(0, -2).map(([n]) => basename(n, '.json')).join(', ')}`);
}
