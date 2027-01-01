/**
 * A PocketBase of its own for one test, which can't hold the whole run up.
 *
 * On 2027-01-01 a run on GitHub waited ten minutes for one that neither answered nor ended, and
 * was cut off with nothing to say why. So: one that is still up after `LONGEST`, or hasn't ended
 * `GRACE` after it was told to, is asked where it stands (Go answers SIGQUIT with every stack it
 * has), then ended. What it said goes to stderr, which a run on GitHub shows in its log.
 */
import { spawn } from 'node:child_process';
import { closeSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const LONGEST = 60_000;
const GRACE = 10_000;

/**
 * Start one at `base` and wait until it answers. `dir` is a directory of the test's own, for its log.
 * `stop` always comes back. Being slow to end is not what the tests are about, so it fails none of them.
 */
export async function serve(binary, base, dir, args, { longest = LONGEST, grace = GRACE } = {}) {
  const log = join(dir, 'serve.log');
  const fd = openSync(log, 'w');
  const server = spawn(binary, ['serve', '--http', base.slice('http://'.length), ...args], { stdio: ['ignore', fd, fd], env: { ...process.env, GOTRACEBACK: 'all' } });
  closeSync(fd);
  let ended = false, never = '';
  const gone = new Promise((done) => {
    server.once('exit', () => { ended = true; done(); });
    server.once('error', (e) => { ended = true; never = `${e.message}\n`; done(); });
  });
  // Its timer doesn't keep a finished test waiting: what does, while it runs, is PocketBase itself.
  const within = (ms) => Promise.race([gone, new Promise((done) => setTimeout(done, ms).unref())]).then(() => ended);
  let forced;
  const force = (why) => forced ??= (async () => {
    server.kill('SIGQUIT');
    await within(3000);
    console.error(`PocketBase ${why}. It was here:\n${readFileSync(log, 'utf8').slice(0, 60_000)}`);
    server.kill('SIGKILL');
    await gone;
  })();
  // A request it never answers fails when it ends, and the test with it.
  const late = setTimeout(() => force(`was still up after ${longest / 1000} seconds`), longest);
  const stop = async () => {
    clearTimeout(late);
    if (!forced) {
      server.kill();
      if (!(await within(grace))) force(`had not ended ${grace / 1000} seconds after it was told to`);
    }
    await forced;
  };
  for (let i = 0; !(await fetch(`${base}/api/health`).then((r) => r.ok, () => false)); i++) {
    if (ended || i >= 100) {
      await stop();
      throw new Error(`PocketBase did not start:\n${never}${readFileSync(log, 'utf8').slice(0, 4000)}`);
    }
    await new Promise((done) => setTimeout(done, 100));
  }
  return { stop };
}
