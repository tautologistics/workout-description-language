#!/usr/bin/env node
/**
 * The two ends of the Claude review (.github/workflows/claude-review.yaml).
 *
 *   node scripts/claude-review.mjs prepare   lays out what there is to read, in .review/
 *   node scripts/claude-review.mjs post      writes the answer, $RESULT, on the pull request
 *
 * One comment per pull request, edited in place. It carries what the last review
 * saw and found, so a push is read against that and no point is made twice. Claude
 * only reads files and answers in JSON: it cannot run, post or approve anything.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const OPENING = '<!-- claude-review ';
const BOT = 'github-actions[bot]'; // whose comments the workflow's own token writes
const TRUSTED = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);
const MOST_NEW = 8;

// Rebuilt by a script, and too big to read. A mistake in one is a mistake in its source.
const GENERATED = ['registry/movements.canonical.json', 'registry/workouts.canonical.json', 'packages/core/test/golden'];

/** What the last review left in its comment, or a clean start. */
export function readState(comments) {
  // Anyone can comment on a public repo, and copy the marker. Only the bot's counts.
  const comment = comments.find((c) => c.user?.login === BOT && c.body?.startsWith(OPENING));
  const fresh = { sha: null, findings: [] };
  if (!comment) return { id: null, ...fresh };
  try {
    const packed = comment.body.slice(OPENING.length).split(' ', 1)[0];
    const { sha, findings } = JSON.parse(Buffer.from(packed, 'base64').toString('utf8'));
    return { id: comment.id, sha, findings };
  } catch {
    return { id: comment.id, ...fresh };
  }
}

/** The earlier findings with their new standing, then the new ones. Unmentioned is still open. */
export function merge(earlier, answer, sha) {
  const said = new Map((answer.earlier ?? []).map((e) => [e.id, e.status]));
  const kept = earlier.map((f) => {
    const status = f.status === 'open' ? said.get(f.id) ?? 'open' : f.status;
    // A settled point is a line in a list. Its text would only fill the comment, which has a limit.
    return status === 'open' ? f : { ...f, status, body: '' };
  });
  let id = Math.max(0, ...earlier.map((f) => f.id));
  const added = [...(answer.findings ?? [])]
    .sort((a, b) => (a.severity === 'important' ? 0 : 1) - (b.severity === 'important' ? 0 : 1))
    .slice(0, MOST_NEW)
    .map(({ file, line, severity, title, body }) => ({ id: ++id, status: 'open', sha, file, line, severity, title, body }));
  return [...kept, ...added];
}

/** Text from the model, safe to print in public: nobody is pinged and no comment is opened. */
export function plain(text) {
  return String(text)
    .split(/(```[\s\S]*?```|`[^`\n]*`)/)
    .map((part, i) => (i % 2 ? part : part.replace(/(^|[^\w/])@(?=[a-z\d])/gi, '$1@\u200b').replace(/<!--/g, '&lt;!--')))
    .join('');
}

export function render({ repo, sha, summary, findings }) {
  const open = findings.filter((f) => f.status === 'open');
  const closed = findings.filter((f) => f.status !== 'open');
  const where = (f) => {
    const path = f.file.split('/').map(encodeURIComponent).join('/');
    return `[\`${f.file}:${f.line}\`](https://github.com/${repo}/blob/${f.sha}/${path}#L${f.line})`;
  };
  const count = open.length ? `${open.length} to look at` : 'nothing to fix';
  const lines = [
    `${OPENING}${Buffer.from(JSON.stringify({ sha, findings })).toString('base64')} -->`,
    `### Claude review: ${count}`,
    '',
    plain(summary),
    '',
    ...open.flatMap((f) => [
      `**${f.id}. ${f.severity === 'important' ? 'Important: ' : ''}${plain(f.title)}** (${where(f)})`,
      '',
      plain(f.body),
      '',
    ]),
  ];
  if (closed.length) {
    lines.push(`<details><summary>Settled (${closed.length})</summary>`, '');
    for (const f of closed) lines.push(`- ${f.id}. ${plain(f.title)} (${where(f)}): ${f.status}`);
    lines.push('', '</details>', '');
  }
  lines.push(`<sub>Read up to ${sha.slice(0, 7)}. Advice only: it approves nothing and blocks nothing. To drop a point, say why in a comment, and the next push takes it into account.</sub>`);
  return lines.join('\n');
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });

/** Writes .review/ and says whether there is anything new to read. */
export function layOut({ base, head, state, pull, comments, dir = '.review' }) {
  const from = git('merge-base', base, head).trim();
  const skip = GENERATED.map((path) => `:(exclude)${path}`);
  const names = (a, b) => git('diff', '--name-only', a, b).split('\n').filter(Boolean);

  // After a force-push the last commit read may be gone. Then everything is read again.
  let seen = null;
  try {
    git('merge-base', '--is-ancestor', state.sha ?? 'none', head);
    seen = state.sha;
  } catch { /* first review, or a rewritten branch */ }

  let update = '';
  if (seen) {
    // Only the pull request's own files, so a merge of main is not read as its work.
    const own = new Set([...names(from, head), ...names(git('merge-base', base, seen).trim(), seen)]);
    update = own.size ? git('diff', seen, head, '--', ...own, ...skip) : '';
    if (!update) return { run: false };
  }

  mkdirSync(dir, { recursive: true });
  const write = (name, text) => writeFileSync(`${dir}/${name}`, text);
  write('pull-request.md', `# ${pull.title}\n\n${pull.body ?? ''}\n`);
  write('files.txt', git('diff', '--stat=200', from, head));
  write('full.diff', git('diff', from, head, '--', '.', ...skip));
  if (seen) write('update.diff', update);
  write('earlier.json', JSON.stringify(state.findings.map(({ sha, ...f }) => f), null, 2));
  write('comments.md', comments
    .filter((c) => TRUSTED.has(c.author_association) && c.user?.login !== BOT)
    .map((c) => `## ${c.user.login}, ${c.created_at}\n\n${c.body}\n`).join('\n'));
  return { run: true };
}

async function github(path, method = 'GET', body) {
  const response = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}${path}`, {
    method,
    headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json' },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  return response.json();
}

async function allComments(number) {
  const all = [];
  for (let page = 1; ; page++) {
    const some = await github(`/issues/${number}/comments?per_page=100&page=${page}`);
    all.push(...some);
    if (some.length < 100) return all;
  }
}

async function main(command) {
  const { PR, HEAD_SHA, BASE_REF, RESULT, GITHUB_OUTPUT, GITHUB_REPOSITORY } = process.env;
  const comments = await allComments(PR);
  const state = readState(comments);
  if (command === 'prepare') {
    const pull = await github(`/pulls/${PR}`);
    const { run } = layOut({ base: `origin/${BASE_REF}`, head: HEAD_SHA, state, pull, comments });
    appendFileSync(GITHUB_OUTPUT, `run=${run}\n`);
    if (!run) console.log('::notice::Nothing new in this pull request since the last review.');
  } else if (command === 'post') {
    const answer = JSON.parse(RESULT);
    const findings = merge(state.findings, answer, HEAD_SHA);
    const body = render({ repo: GITHUB_REPOSITORY, sha: HEAD_SHA, summary: answer.summary, findings });
    if (state.id) await github(`/issues/comments/${state.id}`, 'PATCH', { body });
    else await github(`/issues/${PR}/comments`, 'POST', { body });
  } else {
    throw new Error('usage: claude-review.mjs prepare|post');
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main(process.argv[2]);
