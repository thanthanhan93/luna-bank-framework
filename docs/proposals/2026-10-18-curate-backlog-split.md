# Proposal: split curate backlog maintenance into backlog clean CLI

- **Status:** accepted 2026-10-18; spec, skill and CLI edited. Amends [ADR 0034](../adr/0034-backlog-replaces-state.md).
- **Date:** 2026-10-18
- **Source:** discussion with the user 2026-10-18; critics sonnet+opus.

## Problem
User: "cảm thấy đang handle quá nhiều việc", "tách curator thành backlog clean và curator 3 b c d bỏ", "ko xóa [x] mà filter", "dùng gh cho đáng tin, implement luôn xong cho curate nhận cmd này vì ko còn nặng logic".
Old curate step 3 had 4 jobs: 3a add, 3b prune (delete [x], fold sections; folding dead: no live item had them), 3c gh merged-PR y/n, 3d branch-gone drop.
Evidence: PR #21/#22 merged, branches deleted, items still [taken] at session start.

## Options
- A: flag `[gone]` in context (opus critic).
- B: `backlog clean` command (CLI with gh).
- C: both A and B (sonnet critic).
User chose B. Branch-gone alone rejected as merge signal (`git branch --merged` flagged a fresh 0-commit branch as merged); `merge-base --is-ancestor` had the same false positive and missed squash merges.

## Decision
- Curate step 3 = add only, then `backlog clean --apply`.
- `backlog clean [--apply]`: merged PR (`gh`, `mergedAt > .claim` mtime) → done; no worktree → drop; else keep. Failure in gh/worktree → exit 1, no change. `dir:` claims and non-cwd projects skipped.
- `[x]` lines kept until done, hidden in context's claimed-item print and not counted in check's `ITEM_WARN`.
- Ceilings: gh `--limit 200`; a worktree kept for an abandoned branch keeps its claim.
