// Idempotent seed: one issue per title. node seed.mjs
import { execFileSync } from 'node:child_process';
const R = process.env.BANK_BACKLOG_REPO || 'thanthanhan93/tasks';
const env = { ...process.env, GH_HOST: 'github.com' };
const gh = (...a) => execFileSync('gh', a, { encoding: 'utf8', env }).trim();
const L = 'luna-bank-framework', W = 'workflow-x';
const ITEMS = [
  [L, 'Parallel sessions: claim an item so two sessions never take the same one',
   'Two sessions took the same state.md item (opencode log-stub, duplicate of 63723e7). Options: A `[claimed: <branch>]` line, B claim = create state/<branch>.md first (recommended), C atomic lock.\n\nSource: bank log 2026-10-17-0753-weakness-review.md #3 + state.md "Brainstorm later".'],
  [L, 'Capture: session content lost when a session writes no log',
   'Opencode stub has no transcript (adapters/opencode/bank.js:41); stubs count toward CURATE_AT (bin/bank.mjs:77-79); no capture eval.\n\nSource: log 0753 #1.'],
  [L, 'context robustness: cap() truncation, project-name collision, mirror swap',
   'cap() cuts state+curate nudge last (bank.mjs:49-54); same dir basename = same project (:16); mirror swap failure (:98-105).\n\nSource: log 0753 #4.'],
  [L, 'git stash: bare stash in main checkout is unguarded (lesson or hook?)',
   'Safe-stash guidance only appears inside a worktree.\n\nSource: state.md "Brainstorm later".'],
  [L, 'Bank commits: bank-protocol.md:14 vs user-approved state.md commits',
   'Rule says never commit in the bank; user approved 1903031, bdbce70. Clarify.\n\nSource: state.md "Brainstorm later".'],
  [L, 'Doc drift: eval.md:3 says twenty-one questions, live eval ran 23',
   'Source: state.md "Brainstorm later".'],
  [W, 'workflow-x: sample non-repo task (spike item)',
   'Proves a non-repo project fits.\n\nSource: backlog spike 2026-10-17.'],
];
const have = JSON.parse(gh('issue', 'list', '-R', R, '--state', 'all', '--limit', '200', '--json', 'number,title'));
const existLabels = gh('label', 'list', '-R', R, '--json', 'name', '-q', '.[].name').split('\n');
for (const l of [`project:${L}`, `project:${W}`, 'taken']) {
  if (!existLabels.includes(l)) { gh('label', 'create', l, '-R', R); console.log(`label created: ${l}`); }
}
for (const [p, title, body] of ITEMS) {
  const hit = have.find(i => i.title === title);
  if (hit) { console.log(`#${hit.number} exists: ${title.slice(0,60)}`); continue; }
  const url = gh('issue', 'create', '-R', R, '--title', title, '--body', body, '--label', `project:${p}`);
  gh('project', 'item-add', '1', '--owner', 'thanthanhan93', '--url', url);
  console.log(`created+added: ${url}`);
}
