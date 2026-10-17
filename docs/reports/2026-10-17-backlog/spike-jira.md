# Spike B: Jira Cloud Free (KAN) as backlog, 2026-10-17

## Summary
- Works end to end: seed, session-start line, claim, comment, Done, board, curate promote. REST via Node `fetch`, zero deps.
- Session-start line costs about +340 ms (REST query 424 ms alone); `acli` is 3x slower (1437 ms). Offline prints `backlog: unavailable`, exit 0, +17 ms.
- Claim race: 10/10 rounds one winner, 0 double claims, but the mechanism (label add, re-read, smallest wins) is not atomic by design.

## Setup done
- `acli jira auth status`: site thanthanhan9101.atlassian.net (checked before writes). REST creds from git-ignored `.env`, loaded into child env only.
- Seeded 7 items, idempotent by exact title (second run: 7x "exists"): KAN-5..KAN-10 (project-luna-bank-framework), KAN-11 (project-workflow-x). Type Task.
- Label `project-<name>` with hyphen works. Not tried ':' (hyphen chosen; Jira labels forbid spaces only, unverified for ':').
- Scripts: `spike-jira/{lib,seed,race,misc,curate-sim}.mjs`, `latency.sh`, `race.out`.

## Latency (median of 5, ms)
| Measure | ms |
|---|---|
| REST count query alone (Node fetch) | 424 |
| `acli jira workitem search --count` alone | 1437 |
| `context rules --no-mirror` without backlog (BANK_NO_BACKLOG=1) | 135 |
| `context rules --no-mirror` with backlog | 475 |
| offline (proxy to closed port) | 152 |
Offline to blackhole IP (10.255.255.1): `backlog: unavailable`, exit 0, 185 ms total (connect failed fast; the 2 s AbortSignal.timeout is the ceiling). Missing creds: unavailable, no network (hermetic test).

## Claim race
Two worktrees (race-jira-a/b), both spawned with a shared start instant, 10 fresh `[race-test]` items (KAN-22..31).
Winner a/b: r1 a, r2 b, r3 a, r4 a, r5 b, r6 a, r7 b, r8 b, r9 a, r10 a. Double claims: 0. Every round: loser exit 1 and printed the winner; final labels = exactly one claim-* + `taken`; consistent.
Mechanism: PUT add label `claim-<branch>`, GET labels, smallest claim-* wins, loser removes its label, winner adds `taken`. Label add is atomic server-side, so no lost update, and the re-read saw the other label whenever it already landed. Not atomic overall: if A re-reads before B's add lands and B's name sorts lower, A (won) and B (won) can both think they won; B's read would then see A and B both... B wins on sort, A already printed won. Not observed in 10 rounds, only a window of ~1 RTT; no CAS on labels.
Read-after-write: labels read immediately after PUT always included own label. JQL counts: no lag seen (count right after cleanup was correct after a 3 s sleep; not tested without the sleep).
Early run attempt had a bug in my dispatch (exit 2 x10, no writes); fixed, re-run above. 10 stray round-1 items from that run were cleaned up too.

## Comment/close/board
- Comment on KAN-5 via REST (ADF body). Transition: KAN-22 -> transition id 51 "Refine" (the workflow's done-category status; the team-managed default workflow's names differ from "Done"; found by statusCategory=done).
- Board: https://thanthanhan9101.atlassian.net/jira/software/projects/KAN/boards/2 (agile API board id 2). List output (JQL unresolved) shown by `misc.mjs board`: seeded items To Do, race items with claim-*/taken labels.
- Cleanup: all `[race-test]` issues (19 open) transitioned to done; after, `backlog: 7 open, 0 taken` (6 seeded luna + KAN-32). Pre-existing KAN-1..3 untouched.

## Curate sim
`curate-sim.mjs` reads `$TMPDIR/fixture-log.md` (`Open:` line), promoted "Stubs should not count toward CURATE_AT" -> KAN-32; second run: `exists KAN-32`. Real bank logs untouched.

## Lines added
`git diff --stat 137aa10 -- bin/`: bin/bank.mjs 30+/1-ish (backlogLine, jira helper, claim, dispatch), bin/bank.test.mjs +7 (one hermetic test). Tests: 26 pass.
Non-bin: spike-jira/ scripts (~70 lines).

## Manual user steps
- Once: Atlassian site + API token (done). Per machine: `JIRA_SITE`, `JIRA_EMAIL`, `JIRA_API_TOKEN` must be in the environment of the process running bank.mjs (agent hooks do not source `.env`: export from shell profile or a secrets file the hook wrapper sources). Without them: `backlog: unavailable`.
- Optional: `acli` login is not needed by the REST path.

## R5 checks
- No writes into project repos: bank.mjs backlog code only does HTTPS; `git status` clean apart from this report/scripts. No hooks, daemons, git push (verified by diff reading; no `git push` run).
- Token never printed: only in Authorization header, env-loaded.

## Cost of owning
- Install: none (fetch). Account and token per machine; token expires/rotates (manual). Free plan: 10 users, 2 GB.
- Upgrades: Jira REST v3 `search/jql` replaced the old `/search` (migration already happened); ADF for text; status names are workflow-specific so use statusCategory/resolution.
- Exit: JQL/CSV export of issues; labels carry all state.

## Evidence H/D per claim
- H (measured): latencies, 10 rounds, idempotent seed, offline exit 0, tests green.
- D (design/inferred): non-atomic double-claim window; no JQL lag in general; ':' label support; Free plan limits.

## Problems/surprises
- ":" in labels not tested; used `-`. Max 100 results in count (ponytail comment). `claim-<branch>` labels: slashes in branch names are allowed in labels? Not tested (spaces replaced only).
- Session-start +340 ms is on every session start; consider caching or skipping with a shorter timeout.
- Loser's label removal leaves history in the issue changelog (noise).

## Review (opus reviewer + fixes, 2026-10-17)
- High, fixed (6478626): claim never checked an existing claim, so a later session on a smaller-named branch also won (deterministic, ~50% of late claims). Now claim reads labels first and loses if any `claim-*` exists. Live check KAN-33: `spike-backlog-jira` won, later `race-jira-aaa` lost (exit 1), re-claim by the holder exit 0. H. Simultaneous claims still rely on label add + re-read + smallest name (not CAS); 10/10 one winner observed.
- Wrong in this report: KAN workflow is customised (`Refine` = done category, `Done` = in-progress category). Transition 51 sets resolution, so `resolution = Unresolved` counts right, but a person dragging a card to "Done" on the board leaves it open. Fix the workflow or query `statusCategory`. KAN-4 is 404 (deleted earlier, not this spike).
- Open: a failed PUT may leave a stale `claim-*` label (blocks the item); project name not sanitised in JQL; `project = KAN` hard-coded; `/` in labels untested (now replaced by `_`).
- bank.mjs now +33/-1 over 137aa10.
