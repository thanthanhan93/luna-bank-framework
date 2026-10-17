# Backlog spikes A1 / F / B: results (2026-10-17)

Proposal: [../proposals/2026-10-17-backlog-tracker.md](../proposals/2026-10-17-backlog-tracker.md). Options and weights: [2026-10-17-backlog-options.html](2026-10-17-backlog-options.html) (section 2c). Per spike: `2026-10-17-backlog/spike-{github,file,jira}.md` + scripts. Code stays on parked branches `spike-backlog-{github,file,jira}` (bin/ conflicts; not merged). Run unattended; one opus reviewer per spike; real bugs fixed.

## Per spike
| | A1 GitHub (`thanthanhan93/tasks` + Project 1) | F file (`~/bank/work/<p>/backlog/`) | B Jira (KAN) |
|---|---|---|---|
| Seeded (6 + 1 workflow-x) | #1-#7, curate sim #18 | 7 files + curate sim item | KAN-5..11, curate sim KAN-32 |
| Session-start line | `backlog: 7 open, 0 taken` | same | same |
| Latency, median 5 (`context rules --no-mirror`) | 652 vs 111 ms (+~540); gh query 709 | 88 vs 90 ms (~0) | 475 vs 135 ms (+~340); REST 424, acli 1437 |
| Offline path | `unavailable`, exit 0, 175 ms | local; unreadable dir → `unavailable` (test only) | `unavailable`, exit 0, 152 ms |
| Claim mechanism | git ref `claim/<n>` create (422 if exists) = CAS | `linkSync` EEXIST | read `claim-*`; add label; re-read; smallest wins |
| Race, 10 rounds, 2 worktrees | 10/10 one winner, 0 double (after fix) | 10/10, 0 double | 10/10, 0 double; late claim fixed, checked on KAN-33 |
| `bank.mjs` lines | +33 | +45/-1 | +33/-1 |
| Board | Project #1; Status settable via `gh project item-edit`; auto Done on close | none | board 2 (KAN); custom workflow |
| Comment / close | #1 commented; race issues closed | appended line; `done/` | KAN-5 commented; KAN-22 → done (transition 51) |
| Manual user steps | none (gh authed, `project` scope) | none | `JIRA_SITE/EMAIL/API_TOKEN` in env of every machine/hook |
| R5 (no repo writes, hooks, daemons, auto push) | ok (only gh calls) | ok (bank files uncommitted) | ok (HTTPS only, token never printed) |
| Cost of owning | gh + GitHub account; export via `gh issue list --json` | none; markdown files | token rotation; workflow config; JQL/CSV export |

Evidence: H (hands-on) for all rows above; D only for the POSIX `link` guarantee and GitHub ref-create semantics (backed by the H race).

## Reviewer findings (opus, one per spike)
- A1: comment claim (earliest `created_at`, tie → lowest id) was unsound: all 10 original rounds were same-second ties, and ids are assigned before commit, so both sides can win. Fixed: git ref CAS (rerun 10/10, ~0.77 s per claim; `tasks` got a README commit). Also fixed: `check()` went to the network (2.78 s → 0.11 s), `BANK_BACKLOG_REPO` with a host prefix could bypass `GH_HOST`, test env order. Report error corrected: Status is settable by name.
- F: path traversal via id/`--project` (`done ../../../rules/global/x` moved a rules file). Fixed and verified on a temp bank. Noted: race proves little (process jitter ≫ link time; the OS guarantee is the proof); slug collisions drop a second title silently; no timeout for a hung mount.
- B: claim never checked an existing claim, so a later session on a smaller-named branch also won (~50% of late claims). Fixed (read first; live check KAN-33). Noted: KAN workflow is custom (`Refine` = done category, `Done` = in progress): dragging to "Done" leaves an item counted open; stale `claim-*` label after a failed PUT blocks the item; still not a CAS.
- Over-building: none material (F's `BANK_NO_BACKLOG` switch, B's dead race code).

## Re-score (user weights unchanged; only cells with evidence)
- Claim: A1 1 → 3 (ref CAS, H), B 1 → 2 (fixed, but not CAS), F stays 3.
- Setup: B 1 → 2 (site exists; REST via built-in `fetch`, no CLI; token in env remains).
- Not changed: offline/latency (A1/B 1 still right at +0.3-0.5 s), board, UI.
- Result: **A1 86%**, B 79%, F 75% (before: A1 77, F 75, B 72).

## Recommendation (decision 1 stays the user's)
A1. With a real CAS claim, A1 now matches F on the weight-5 claim criterion and keeps the board, comments and mobile that F lacks, with no new setup. Costs: ~0.5 s network per session start (cacheable) and company task text in a private github.com repo (user accepted). Pick F if 0 ms / offline matters more than the board; B only if the Jira board outweighs one more system plus a per-machine token.

## Open after spikes
- Claim release (delete ref / remove claim file / label) not built in any spike.
- A1: session start +0.5 s on every start; cache or shorter timeout (decision 4).
- `/curate` promotion was a script on a fixture log only (decision 5).
- Cleanup done: race issues closed (GitHub #8-#17, #19-#28; Jira KAN-12..31, 33), race refs, worktrees and branches removed. Seeded items and curate-sim items kept open.
