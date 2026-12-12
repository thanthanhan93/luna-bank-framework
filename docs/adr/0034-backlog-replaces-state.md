# 0034: Backlog of plain files in the bank replaces state.md and branch states

- **Status:** accepted (user 2026-10-18: done → `done/`, project Intent dropped, this ADR before `agent-workflow`); amended by [2026-10-18-task-lifecycle](../proposals/2026-10-18-task-lifecycle.md), [2026-10-18-curate-backlog-split](../proposals/2026-10-18-curate-backlog-split.md); amended by backlog release/drop split (2026-10-21); amended by [2026-10-25-drop-dead-code](../proposals/2026-10-25-drop-dead-code.md); superseded in part by [0039](0039-work-layer-derived-states.md)
- **Date:** 2026-10-18
- **Source:** design discussion with the user (2026-10-18); spikes [2026-10-17-backlog-spikes](../reports/2026-10-17-backlog-spikes.md), [proposal 2026-10-17-backlog-tracker](../proposals/2026-10-17-backlog-tracker.md) (decision 1); two critics (sonnet, opus) 2026-10-18, both CHANGES, fixes folded in below; amends [0032](0032-memory-bank.md) (WORK layer, "rewrites `state.md` at handoff", "`/curate` prunes `state.md`")

## Context
A discovery session produces several topics, but there is no place to split them into separate sessions. Today work lives in three places: `work/<p>/state.md` (Todo, ~20 lines, order = priority), `state/<branch>.md` (line 1 = item taken, a convention, not atomic), and free-text `backlog/` items from spike F. Items get duplicated between them (F1/F2), spike branch states are never cleaned (G1), and two sessions took the same `state.md` item (duplicate of 63723e7).

User, 2026-10-18: "tôi chọn F đơn giản dùng trước sau đó sẽ upgrade lên"; "backlog hoàn toàn thay state.md"; "cấu trúc của state h có nhiều thông tin hữu ích" (keep it). Earlier: "Ko muốn làm phức tạp."

Spike F measured: one file per item, `linkSync` claim, 0 double claims in 10 races, ~0 ms at session start, offline, +45 lines in `bin/bank.mjs` (branch `spike-backlog-file` a2ffbf9). Scores after spikes: A1 GitHub 86%, B Jira 79%, F 75%; F's gap is the board (weight 4), which `bank.mjs ui` can add later.

## Decision
- **One item = one file** `work/<p>/backlog/<id>.md`, id = title slug (`^[a-z0-9][a-z0-9-]*$`, ≤60 chars). `add` fails on an existing id (no silent drop).
- **Item body = today's state format**, so nothing in it is lost:
  ```
  ---
  created: YYYY-MM-DD
  prio: 1|2|3            # optional, default 2; replaces Todo order across items
  ---
  # <title>              # what, one line (old line 1)
  Intent: <why + where it stands, one line>
  Todo:
  - [ ] next action      # first = next
  - [ ] X (blocked: Y)
  - [ ] <check> when <event>
  - [ ] <action> when <trigger>   # parked, last
  Handoff: <path>        # optional
  ```
  ≤~20 lines; a long plan goes to a repo doc and `Handoff:`/Intent links it.
- **Status is derived, not a field:** file = open; `<id>.claim` beside it = taken (content = branch); every Todo line `when …` = parked; first Todo line `(blocked: …)` = blocked; in `done/` = done.
- **Claim** = `bank.mjs backlog claim <id>`: write tmp, `linkSync` to `<id>.claim`; EEXIST = lost (exit 1, prints owner). Same branch re-claiming = success (resume); claim from inside the item's worktree, so the key is that branch; claim from the main checkout (git-dir == common-dir, incl. detached/submodule) exits 1: worktree first; non-git cwd allowed (key `dir:<cwd>`). `backlog release <id>` frees the claim; `backlog drop <id>` deletes item, claim and handoff; `release`/`drop`/`done` of another branch's claim need `--force`. A claim that loses a race with `done` is removed (exit 2).
- **Done** = `backlog done <id>`: moves the item to `done/<id>-<YYYY-MM-DD>.md` (date suffix: a reused id never overwrites) and drops its claim. `context` lists only top-level files, so `done/` costs nothing at start; `rg work/<p>/backlog/done/` answers "was X done, how". Exception to the spec's "Done = delete", like `overview.md` is to invalidate-never-delete.
- **`state.md` and `state/` are removed.** `HEAD:` dropped (git knows). Project-level `Intent:` dropped: the `prio: 1` items are the direction.
- **Session start** (`bank.mjs context`): the item claimed by the current branch printed in full; then other items one line each, sorted by (taken first, `prio`, id), with `[taken: <branch>]`, `[blocked]`, parked items with their trigger; capped at a constant 30 lines + "…N more". Taken first keeps "what other agents are on" visible under the cap (spike F printed only counts); one sort key, not a second section with its own cap (critics sonnet + opus 2026-10-18, user chose this). Own claims match the claim key, `dir:<repo top>` when detached. Replaces "state Todo" and "Other branch states".

  > Update (2026-11-28): `bank context` no longer accepts or outputs backlog state (`bin/feature/context.mjs:158`, `hooks/hooks.json`).
- **Who writes:** the agent `add`s a topic outside the current scope when it appears, or when the user asks; edits the Todo of the item it claimed; `/handoff` rewrites the claimed item's Todo and `Handoff:` (creates + claims an item only if there is a Todo to carry and none is claimed). `/curate` step 3 becomes "prune backlog": state candidates → new item or Todo line; each item ≤~20 lines; a claim is released only when its branch is gone **and** cwd is that project's repo; ledger outcome `backlog:<id>`.
- **Work without an item** (quick fix) is allowed; claims only guard items.
- **Upgrade later, not now:** board view in `bank.mjs ui`; stale-claim expiry; move to A1 GitHub if mobile/remote add is missed.

## Consequences
- One source for open work: F1/F2 duplicates and G1 stale spike states go away; G3 (`/handoff` writes Todo) maps to the claimed item.
- Parallel sessions never take the same item (OS-atomic link), single machine only (hard links, one filesystem).
- Breaks today: `bank.mjs` context/statePath/check (:22-24, :78-83, :289), `bin/bank-cli.test.mjs` (18 state refs), `bin/feature/serve.test.mjs`, opencode adapter test, eval `run.mjs:76` + questions `work-1/2`, spec README/glossary/adapters/curator/eval, `/curate` step 3, `/handoff`, rule `bank-protocol.md:14` (user-approved edit). Migration: `state.md` Todo, 6 branch states, 7 spike items → items.
- No board, no mobile, no comments thread: the user reads items in `bank.mjs ui` file view.

  > Update (2026-12-12): the shipped code differs from this decision. (a) `backlog comment` exists (`bin/feature/work/backlog.mjs` `commentVerb`, line 330), so "no comments thread" and the rejected `comment` verb no longer hold (`docs/spec/memory/README.md` rows `assign`, `comment`). (b) Item ids are `<key>-<title slug>` (key `LBF-264` gives `lbf-264-...`; `bin/feature/work/backlog.mjs:190`; `docs/spec/memory/README.md:114`), not the bare title slug. (c) `bank ui` has a kanban board (`bin/feature/ui/core/kanban-lanes.mjs`, `bin/feature/ui/views/kanban/board.mjs`; `docs/spec/memory/README.md:286`), so "no board" no longer holds; lane states are the explicit `status:` lanes of [0039](0039-work-layer-derived-states.md) (Update 2026-11-28).
- opencode adapter unchanged (same script); its per-session cache is already stale after a claim.

## Rejected options
- **A1 GitHub Issues + Project / B Jira:** board and mobile, but +0.3-0.5 s network per session start, company task text off-machine (A1) or a per-machine token (B); kept as upgrade paths.
- **Backlog beside `state.md`:** two places for open work is the F1/F2 problem.
- **`parked/` folder:** derivable from Todo `when` lines, like blocked.
- **`comment` verb / comment lines:** overlap Intent and the session log; curate would have to prune them.
- **One ordered id-list file for priority:** a shared file again, races and drifts from the item set.
- **Mandatory item for every branch:** breeds junk and duplicate items.
- **Done = delete the file:** history only in bank `git log`, which agents rarely search; an item added and finished between two curates is lost (`work/` is uncommitted until curate).
- **Project Intent in `overview.md` `summary:`:** a durable-fact field (≤80 chars) holding volatile focus; `overview.md` body never reaches start context.

