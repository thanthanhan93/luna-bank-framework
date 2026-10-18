# Task lifecycle after ADR 0034: what is still open

- **Status:** accepted (A + E, critics sonnet + opus 2026-10-18)
- **Date:** 2026-10-18
- **Source:** backlog item `task-lifecycle` ("check G1, G3, F1/F2 still open after ADR 0034; close what the backlog solved"); bank `59c997e:work/luna-bank-framework/state.md:4`

## Check

| Gap (state.md:4, 59c997e) | Status | Evidence |
|---|---|---|
| G4 define "done" | solved | `backlog done` moves item to `done/<id>-<date>.md`, drops claim (`bin/bank.mjs:159-168`, ADR 0034:31) |
| G1 spike branch states never cleaned | solved for states (`state/` removed, ADR 0034:34); **residual: claims** | see below |
| G3 `/handoff` always writes Todo | solved | `agent-skills/handoff/SKILL.md:14` rewrites the claimed item's Todo + `Handoff:` |
| F1/F2 backlog vs state.md duplicates | solved | one store `work/<p>/backlog/` (ADR 0034:42); no `state.md` left in bank or code (only fixture `bin/serve.test.mjs:20`) |

## Residual: G1 moved from branch states to claims

Who runs `backlog done`: the session, "when its PR merges or the user approves" (`bin/bank.mjs:189`, `docs/spec/memory/README.md:117`). The user's normal flow is "check after the PR exists" (user 2026-10-18): the PR is merged on GitHub after the session ended. Then (local branch and worktree stay after a GitHub merge):
- the item stays `[taken: <branch>]` at every session start;
- `/curate` step 3 releases a claim only when the branch is gone (`agent-skills/curate/SKILL.md:42`), which never happens while the worktree exists; and `drop` would put the finished item back to open.

No live instance yet: merged PRs #18-#20 had their item done by a still-running session (`done/` holds 4 items). ADR 0034 lists "stale-claim expiry" under upgrade later.

## Options

- **A. Close only.** All four gaps solved; `backlog done task-lifecycle`; add a parked item "claim of merged PR stays taken, when it happens". Zero code.
- **B. Curate closes merged work.** `/curate` step 3: for each claimed item, `gh pr list --head <branch> --state merged` non-empty → `backlog done <id> --force` (outcome `done:<id>`); branch gone and no merged PR → `drop` (today). One SKILL.md line; network only in curate (already user-run), never at session start.
- **C. CLI check.** `bank.mjs backlog list`/`check` flags claims whose branch is merged into `main` (`git merge-base --is-ancestor`). Offline, but a fresh branch with 0 commits is also an ancestor (false positive, e.g. a just-created worktree); needs +code +test.
- **D. Done at PR open.** Close the item when the PR is opened. Loses the "PR rejected / changes asked" case; contradicts ADR 0034 "when its PR merges".

- **E. Curate asks.** `/curate` step 3: for each claim whose branch has a PR merged after the claim was taken (`gh pr list --head <b> --state merged --json number,mergedAt`, `mergedAt` > `.claim` mtime), ask the user "done <id> (PR #n merged)? y/n"; yes → `backlog done <id> --force` + delete `handoff/<branch>.md`. `gh` missing/failing → skip (today's rule). No auto-close, so a reused branch name or fork PR costs one "n".

## Critics (2026-10-18)
- sonnet: A + parked item; B later needs hardening (`--force` on a live claim, `gh` error read as "no PR", fork/reused branch names); proposed E-like "user confirms" step.
- opus: A, but the residual is worse: after a GitHub merge the local branch and worktree stay, so curate's "branch gone" never fires and the claim stays forever (all 5 claimed branches exist locally). Also: `done` leaves `handoff/<branch>.md` behind (only the drop path deletes it); `protocol.md:9` has no trigger, the source is `docs/spec/memory/README.md:117` + `bin/bank.mjs:189`; C needs `git fetch` and fails on squash merges. Proposed E.

## Decision
A + E. G1/G3/G4/F1/F2 are solved by ADR 0034; close the item. The merged-claim residual will occur on this item's own PR (reviewed after the session ends), so E ships now: docs in curate SKILL.md/curator.md/backlog.html plus +4 lines in `backlog done` (removes `handoff/<branch>.md`). B/C rejected (auto-close risk, offline false positives); D contradicts ADR 0034.
Review round (sonnet + opus): curate step 1 stopped before the check when no logs; check scoped to cwd project, `dir:` claims skipped; slash-branch --force test.
