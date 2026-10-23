# Proposal: docs layout written once in docs/README.md; reports one folder per topic

- **Status:** accepted 2026-10-19; spec edits pending.
- **Date:** 2026-10-19
- **Source:** discussion with the user 2026-10-19; critics sonnet + opus (reviewer stance) on the same brief.

## Problem
User: "cấu trúc docs sắp xếp lung tung nhất là report + bạn kiểm tra xem + xem nó hoạt động cùng vs bank ra sao" 2026-10-19.
- `docs/reports/` holds one topic (backlog tracker) in two shapes: 4 loose root files (`2026-10-17-backlog-spikes.md`, `-options.html`, `-decision.html`, `2026-10-18-backlog-adr.html`) and folder `2026-10-17-backlog/` with no entry file.
- Layout is written nowhere in the repo.
  Writers hardcode paths: `agent-skills/visual-doc/SKILL.md:61-62` (`docs/reports/<YYYY-MM-DD>-<slug>.html`), global rule `discussion-mode.md:10` (`docs/proposals/`), global skill `domain-modeling` (`docs/adr/`).
  Spike, critic and advocate outputs follow no convention, so each topic lands in a new shape.
- `agent-skills/visual-doc/SKILL.md:64` links new pages from `docs/README.md`, which does not exist.
- `docs/proposals/2026-10-17-backlog-tracker.md:3` still reads "decision 1 pending user"; ADR 0034 accepted it.
- PR #35 (link test `bin/docs.test.mjs`, fix of `docs/overview/backlog.html:38`) merged into `docs-links-node-floor` after that branch was merged, so it never reached main (`git merge-base --is-ancestor 7c41718 origin/main` fails).

## How docs and the bank link today
- Code reads only `docs/spec/memory/protocol.md` (`bin/bank.mjs` `PROTOCOL`, `check`).
- Protocol tells agents to `rg` the repo's `docs/` (`docs/spec/memory/protocol.md:5`).
- Bank cites reports as plain text; `bank check` only requires `source` to exist on knowledge notes.
  Live refs to reports: `knowledge/luna-bank-framework/backlog-tool-facts.md` (source), `work/luna-bank-framework/backlog/retrieval-options.md`, `handoff/agent-big-picture.md`.
  `retrieval-trials-2026-10-17.md` and `backlog/done/backlog-2026-10-18.md` cite a branch or sha, so they stay valid.

## Decisions
1. **Layout lives in `docs/README.md` only.**
   A table: folder, what it holds, file naming, entry file, who writes it; plus "moving a doc" steps and an index of `reports/` topics.
   Repo `CLAUDE.md` Docs line points to it ("read it before adding a doc").
   `visual-doc/SKILL.md:61-62` says "save where the repo's `docs/README.md` says", with today's paths as fallback for repos without one.
   Global `discussion-mode` and `domain-modeling` stay as they are: their paths match the README.
2. **Reports: one folder per topic, `docs/reports/<start-date>-<topic>/`, entry `README.md`** (conclusion, link to the proposal/ADR, file list).
   Move the 4 loose backlog files into `2026-10-17-backlog/` and keep their file names, so an `rg` on an old name still hits.
   No `raw/` subfolder: `spike-*.md` cite their scripts by relative path (`spike-file.md:9`), and `critics-*.md` are primary evidence (`handoff/agent-big-picture.md:11`).
3. **Raw spike material stays in place** (scripts, `.out`, 128K total).
   Parked item `backlog-upgrade-a1-github-b-jira` may rerun the spikes; `spike-file/` has no spike branch, so deleting it leaves the scripts only in main's history.
   Would change: material grows past a few MB, or the parked item is dropped (then delete and cite the sha of `spike-backlog-github` 747bc14 / `spike-backlog-jira` 5d0c195).
4. **No `bank check` path validation.**
   10 of 16 `docs/...` paths in bank `source:` lines are URL paths of external sites, and 1 is on a branch; a path check would flag 11/16 falsely.
   The move PR greps old paths in `$MEMORY_BANK` and fixes live refs (not `backlog/done/`).
   Would change: a second move breaks bank refs again, or repo-path refs pass ~10.
5. **Move on main now; worktrees adopt the layout when they merge.**
   No open worktree touches `docs/reports/2026-10-17-backlog*`.
   `2026-10-17-retrieval/` and `2026-10-18-agent-big-picture/` are already folders: add `README.md` on merge, keep file names (the handoff cites them).
   `jev-report` turns `2026-10-18-jev.md` into `2026-10-18-jev/README.md` before merge.
6. **Tests guard the layout** (`bin/docs.test.mjs`, from 7c41718, extended):
   relative links in `*.md`, `docs/overview/*.html` and `docs/reports/**/*.html` resolve;
   `docs/reports/` root holds only folders; each topic folder has `README.md`.
   Same PR fixes `docs/overview/backlog.html:38`, which the link test would flag.
7. **PR #35's other content** (isStub anchor, log names only in protocol.md) re-lands in its own PR.
8. **Out of scope:** an index of `docs/overview/` pages and the orphan `bank-mjs-overview.html` belong to backlog item `overview-cleanup` (`docs/overview/index.html` exists).

## Dissent kept visible
- Sonnet critic: delete `.mjs`/`.sh`/`.out` from `docs/` and cite spike-branch shas, since scripts add `rg` noise.
  Not taken: opus critic and the main session keep them (decision 3); the topic `README.md` is the search entry, and `spike-file/` has no branch.
- Sonnet critic: park an item to standardise `source:` syntax (`repo:` / `url:` / `branch:`) before any check.
  Not taken now; revisit with decision 4's trigger.

## Edits (checklist for the implementer)
- [ ] `docs/README.md` (new): layout table, moving-a-doc steps, reports index.
- [ ] `git mv` 4 loose backlog files into `docs/reports/2026-10-17-backlog/`; add its `README.md`.
- [ ] Fix relative links that move breaks: `2026-10-17-backlog-decision.html:118-121`, `2026-10-18-backlog-adr.html`, `2026-10-17-backlog-options.html`, `docs/proposals/2026-10-17-backlog-tracker.md:3,6,59`, `docs/adr/0034-backlog-replaces-state.md:5`.
- [x] `docs/proposals/2026-10-17-backlog-tracker.md:3` Status: superseded by ADR 0034.
- [x] `docs/overview/backlog.html:38`: `../../adr/` to `../adr/`.
- [ ] `bin/docs.test.mjs`: link test + reports layout test.
- [ ] `agent-skills/visual-doc/SKILL.md:8,61-64`: point at `docs/README.md`; idea pages go in a topic folder.
- [ ] `CLAUDE.md` Docs line: point at `docs/README.md`.
- [ ] Bank: fix `source` in `knowledge/luna-bank-framework/backlog-tool-facts.md`; check `backlog/retrieval-options.md`, `handoff/agent-big-picture.md`.
- [ ] `node --test bin/ adapters/` and `node bin/bank.mjs check` pass.
