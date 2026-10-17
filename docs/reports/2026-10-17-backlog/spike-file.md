# Spike F: plain files in the bank as backlog

## Summary
- Works: one file per item, `linkSync` claim, 0 double claims in 10 races, +45 lines in bin/bank.mjs.
- Session-start line costs ~0 ms (88 vs 90 ms); unreadable dir prints `backlog: unavailable`, exit 0.
- Weak: no board, no UI, no comments thread beyond appended lines, single machine only.

## Setup done
Seeded 7 items (6 luna-bank-framework, 1 workflow-x) via `spike-file/seed.mjs` (idempotent: re-run = no dupes; verified). README.md in both backlog dirs. Layout: `<id>.md` item, `<id>.claim` taken (content = branch), `done/<id>.md` closed. Commands: `bank.mjs backlog add|claim|comment|done|list [--project p]`. Cut-off agent's diff was only an import line; kept, rest rewritten.
Ids: parallel-sessions-claim-an-item-so-two-sessions-never-take-t, capture-session-content-lost-when-a-session-writes-no-log, context-robustness-cap-truncation-project-name-collision-mir, git-stash-bare-stash-in-main-checkout-is-unguarded-lesson-or, bank-commits-bank-protocol-md-14-vs-user-approved-state-md-c, doc-drift-eval-md-3-says-twenty-one-questions-live-eval-ran, workflow-x-sample-non-repo-task-spike-item.
Deviation from design-file.md: no open/taken/done folders for status except done/; taken = `.claim` sibling file (task spec said claim file). No `take/drop`, `--no-git` etc.

## Latency (median of 5, ms; `spike-file/lat.mjs`)
| case | ms |
|---|---|
| backlog list alone | 51 |
| context rules --no-mirror, with line | 88 |
| context rules --no-mirror, without (BANK_NO_BACKLOG=1) | 90 |
| unreadable backlog dir (chmod 000) | ~91, prints `backlog: unavailable`, exit 0 |
| bank dir missing (MEMORY_BANK=/nonexistent) | 60, line omitted, exit 0 |
Line is local, no timeout needed. A project with no backlog dir omits the line.

## Claim race (`spike-file/race.mjs`, two worktrees, shared start time)
10 rounds: a won 5, b won 5, double claims 0, every claim file = the winner, no tmp leftovers. Loser got exit 1 and the winner's name.
Mechanism: write branch to tmp file, `linkSync(tmp, <id>.claim)`; EEXIST = lost. Atomic: link fails if target exists, no read-modify-write. First harness run reported 10 double claims; harness bug (inner node did not propagate exit status), fixed and rerun.
Identity = branch (`dir:<cwd>` if detached). Same branch in two CLIs = both "win"? No: second gets EEXIST and sees its own name; exit 1 (not idempotent).

## Comment/close/board
Comment on item 1: appended line `- 2026-10-17T08:16 spike-backlog-file: ...`. Closed race-test-1 (`done` moves to done/, drops claim). Board: none. `backlog list` output:
`race-test-2  [taken: race-file-a]` ... one line per item; after cleanup `backlog: 7 open, 0 taken`.

## Curate sim (`spike-file/curate-sim.mjs`)
Fixture `$TMPDIR/fixture-log.md` with `Open:` line -> id `stubs-should-not-count-toward-curate-at`; run twice, one file (idempotent). Kept in the backlog (8th item) as spike data.

## Lines added
`git diff --stat 137aa10 -- bin/`: bank.mjs +45/-1, bank.test.mjs +14. Non-bin: spike-file/{seed,lat,race,curate-sim}.mjs.
Tests: 26 pass (one new hermetic). `bank.mjs check` exit 0 with new files.

## Manual user steps
None per machine (no install). Once: adopt means adding protocol line; /curate must promote `Open:` lines (not implemented).

## R5 checks
No writes to project repos (writes only under $MEMORY_BANK/work; race worktrees removed); no hooks/daemons; no push; nothing committed in ~/bank (`git -C ~/bank status`: `?? work/luna-bank-framework/backlog/`, `?? work/workflow-x/` untracked, other entries are pre-existing from other sessions).

## Cost of owning
Install none. Upgrades: ours. Exit: files are markdown + frontmatter, convertible by script.

## Evidence H/D
H: race 0/10 double (race.mjs output), latency table, test pass, check exit 0. D: not run on NFS/second machine (hard links one fs); stale claims never auto-released.

## Problems/surprises
No stale-claim release or take/drop; slugs truncated at 60 chars; item ids collide on same title (second add returns first). Comment on item: initial attempt with wrong id failed ("no item"), fine. Pre-existing unrelated changes in ~/bank status untouched.

## Review (opus reviewer + fixes, 2026-10-17)
- Fixed (ff5c873): ids and `--project` were unchecked: `done ../../../rules/global/x` could move a rules file. Now ids must match `^[a-z0-9][a-z0-9-]*$`, unknown item exits 2 (lost claim stays 1). Verified on a temp bank.
- Unconfirmed in this report: the "unreadable dir 91 ms" row (lat.mjs measured a missing bank, which omits the line; `unavailable` is proven only by the test); "a 5 / b 5" (race output not saved). bank.mjs is +45/-1.
- The race proves little: process start jitter (~50 ms) ≫ `linkSync` time; the guarantee is the OS (link fails on an existing target), which is well known. H (mechanism), D (POSIX semantics).
- Open (low): same 60-char slug for two titles silently drops the second; `done` twice overwrites `done/<id>.md`; re-claim by the same branch exits 1; no 2 s timeout (a hung network mount would block `context`); `BANK_NO_BACKLOG` is benchmark-only.
