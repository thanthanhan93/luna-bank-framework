// Idempotent seed via `bank.mjs backlog add` (id = title slug; re-run does not duplicate).
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
const BANK = process.env.MEMORY_BANK || join(homedir(), 'bank'), S = new URL('../../../../bin/bank.mjs', import.meta.url).pathname;
const L = 'luna-bank-framework', s0 = 'bank log 2026-10-17-0753-weakness-review.md', st = 'state.md "Brainstorm later"';
const items = [
 [L, 'Parallel sessions: claim an item so two sessions never take the same one', 'two sessions took the same state.md item (opencode log-stub, duplicate of 63723e7); options A `[claimed: <branch>]` line, B claim = create state/<branch>.md first (recommended), C atomic lock.', `${s0} #3 + ${st}`],
 [L, 'Capture: session content lost when a session writes no log', 'opencode stub has no transcript (adapters/opencode/bank.js:41); stubs count toward CURATE_AT (bin/bank.mjs:77-79); no capture eval.', `${s0} #1`],
 [L, 'context robustness: cap() truncation, project-name collision, mirror swap', 'cap() cuts state+curate nudge last (bank.mjs:49-54); same dir basename = same project (:16); mirror swap failure (:98-105).', `${s0} #4`],
 [L, 'git stash: bare stash in main checkout is unguarded (lesson or hook?)', 'safe-stash guidance only appears inside a worktree.', st],
 [L, 'Bank commits: bank-protocol.md:14 vs user-approved state.md commits', 'rule says never commit in the bank; user approved 1903031, bdbce70. Clarify.', st],
 [L, 'Doc drift: eval.md:3 says twenty-one questions, live eval ran 23', '', st],
 ['workflow-x', 'workflow-x: sample non-repo task (spike item)', 'proves a non-repo project fits.', 'backlog spike 2026-10-17'],
];
for (const p of new Set(items.map(i => i[0]))) {
  const d = join(BANK, 'work', p, 'backlog'); mkdirSync(d, { recursive: true });
  if (!existsSync(join(d, 'README.md'))) writeFileSync(join(d, 'README.md'), 'SPIKE DATA (backlog spike F, 2026-10-17): not yet adopted\n\nOne file per item: <id>.md; <id>.claim = taken (content = branch); done/<id>.md = closed.\n');
}
for (const [p, t, b, src] of items) {
  const r = spawnSync('node', [S, 'backlog', 'add', t, '--project', p, '--source', src, '--body', b], { encoding: 'utf8' });
  console.log(p, r.stdout.trim(), r.status);
}
