// Idempotent seed: match by exact title. Run: set -a; . .env; set +a; node seed.mjs
import { search, create } from './lib.mjs';
const L = 'project-luna-bank-framework';
const S = (t, b, l = L) => [t, b, [l]];
const items = [
 S('Parallel sessions: claim an item so two sessions never take the same one', 'Two sessions took the same state.md item (opencode log-stub, duplicate of 63723e7). Options: A `[claimed: <branch>]` line, B claim = create state/<branch>.md first (recommended), C atomic lock. Source: bank log 2026-10-17-0753-weakness-review.md #3 + state.md "Brainstorm later".'),
 S('Capture: session content lost when a session writes no log', 'opencode stub has no transcript (adapters/opencode/bank.js:41); stubs count toward CURATE_AT (bin/bank.mjs:77-79); no capture eval. Source: log 0753 #1.'),
 S('context robustness: cap() truncation, project-name collision, mirror swap', 'cap() cuts state+curate nudge last (bank.mjs:49-54); same dir basename = same project (:16); mirror swap failure (:98-105). Source: log 0753 #4.'),
 S('git stash: bare stash in main checkout is unguarded (lesson or hook?)', 'Safe-stash guidance only appears inside a worktree. Source: state.md "Brainstorm later".'),
 S('Bank commits: bank-protocol.md:14 vs user-approved state.md commits', 'Rule says never commit in the bank; user approved 1903031, bdbce70. Clarify. Source: state.md "Brainstorm later".'),
 S('Doc drift: eval.md:3 says twenty-one questions, live eval ran 23', 'Source: state.md "Brainstorm later".'),
 S('workflow-x: sample non-repo task (spike item)', 'Proves a non-repo project fits. Source: backlog spike 2026-10-17.', 'project-workflow-x'),
];
const have = new Map((await search('project = KAN')).map(i => [i.fields.summary, i.key]));
for (const [t, b, l] of items) console.log(have.has(t) ? `exists ${have.get(t)}` : `created ${(await create(t, b, l)).key}`, t.slice(0, 40));
