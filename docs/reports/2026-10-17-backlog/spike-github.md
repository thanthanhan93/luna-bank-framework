# Spike A1: GitHub Issues + Project #1

## Summary
Works and is cheap to build (26 bank.mjs lines), but the session-start line adds ~540 ms and needs network.
Claim race: 0 double claims in 10 rounds, but all comments shared the same-second `created_at`; the winner came from comment-id tie-break, not time.
Company task text would live in a github.com private repo (thanthanhan93/tasks), outside company infra.

## Setup done
Private repo thanthanhan93/tasks, labels `project:<name>` + `taken`, issues #1-#7 seeded (idempotent seed.mjs, title match), all in Project #1 (https://github.com/users/thanthanhan93/projects/1). GH_HOST=github.com forced everywhere; github.je-labs.com untouched.

## Latency (median of 5, ms)
| case | ms |
|---|---|
| gh query alone | 709 |
| context rules, backlog on | 652 |
| context rules, backlog off (BANK_BACKLOG_REPO=) | 111 |
| offline (HTTPS_PROXY=127.0.0.1:9) | 175, prints `backlog: unavailable`, exit 0 |
Normal output: `backlog: 6 open, 0 taken`. Timeout 2 s caps a hung network.

## Claim race
10 rounds (#8-#17), two processes started via Promise.all (race.mjs). Double claims: 0. Both-lost: 0. `taken` label set on every item. Store consistent each round (2 claim comments).
Every round: both comments had identical created_at (1 s resolution), so ties 10/10; lowest comment id decided. Winner was a/b about evenly (a 3, b 7).
Mechanism: append comment, re-read, deterministic order. Not atomic locking, but both readers see the same ordered set, so they agree. Risk: a claim comment lands after the other reader already re-read (reader sees only itself and "wins"). Not observed; not excluded. Key unverified: ties are resolved by comment id, assumed monotonic by server.

## Comment/close/board
Commented on #1. Closed #8-#17 (race items). Board: `gh project item-list 1 --owner thanthanhan93` lists Issue/title/number/repo/item id (7 seeded + #8 + #18). Status field exists (single-select) but setting it needs `gh project item-edit` with field/option ids (not tried); closed issues stay on the board.

## Curate sim
curate-sim.mjs reads fixture `Open: ... (project X)`; created #18, re-run printed `#18 exists`.

## Lines added
bin/bank.mjs +26, bin/bank.test.mjs +11/-1 (hermetic: fake gh exits 1 -> unavailable; bad claim id -> exit 2). Scripts: seed.mjs, race.mjs, curate-sim.mjs. Tests 26 pass.

## Manual user steps
Once per machine: install gh, `gh auth login` on github.com (second host logged in is ok). Once: create repo, Project, labels (seed.mjs does labels/issues; Project creation manual).

## R5 checks
No writes to project repos, no hooks/daemons, no push (bank.mjs only calls gh; verified by diff). Race worktrees removed.

## Cost of owning
Depends on gh + network + GitHub account. Upgrade: cache count. Exit: `gh issue list --json` export.
Rate limit: core API 87 -> 117 used of 5000/h over the whole spike; each session start = 1 call (REST/GraphQL), a claim = ~4 calls.

## Evidence H/D
H: line works, offline path, race 0 doubles, curate idempotent (all run). D: atomicity under delayed comments (unobserved); Status settable via gh (field exists, not tried).

## Problems/surprises
Cut-off agent's code was sound and kept. Test helper got BANK_BACKLOG_REPO='' default so other tests never hit network. I accidentally added closed #8 to the Project while testing item-add. Open issues now: 7 seeded + #18 (spike artifact, open).

## Review (opus reviewer + fixes, 2026-10-17)
- Comment claim unsound: comment ids are assigned before commit and reads may lag, so both sides can win; the 10 rounds were all same-second ties, never testing it. Fixed (3989c25..HEAD): claim = create git ref `claim/<n>` in `tasks` (API returns 422 if it exists = true compare-and-set). Rerun 10 rounds (#19-#28, `spike-github/race-cas.out`): 10/10 one winner, 0 double, 0 none; a ref create takes ~0.77 s. Needs one commit in `tasks` (README added); release = delete the ref (not built). H.
- Fixed: backlog line moved out of `rulesOutput` (check() hit the network: 2.78 s → 0.11 s); `BANK_BACKLOG_REPO` must be `owner/repo` (a `host/` prefix could bypass `GH_HOST`); test env override order.
- Wrong in this report: Project Status IS settable by name (`gh project item-edit ... --field Status --value "In Progress"`); project automation sets Done on close. #8 later removed from the board. Open: label `taken` must exist; backlog line is cut first by `cap()`.
- bank.mjs now +33 lines over 137aa10.
