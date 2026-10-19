# Proposal: curate prep CLI and --all

- **Status:** accepted 2026-10-18; spec, skill and CLI edited; amended by `docs/proposals/2026-10-19-curate-prep-stub-drop.md`.
- **Date:** 2026-10-18
- **Source:** discussion with the user 2026-10-18.

## Problem
User: "flow của curator ... nên bỏ bớt vào script hay bank ko?" (pasted a curate run: ls 18 logs, skip rule, git state, snapshot, stub/transcript checks by hand).
Curate step 1 is mechanical but done by the agent in ~6 tool calls; that run listed 18 files, skipped 2 and reported "15 left" (16 expected, or one dropped without a reason).
User: "curate chỉ làm project nhưng nên có option all nếu user cần curate toàn bộ project".

## Decisions
1. `bank curate prep` in `bin/bank.mjs` (option A over B "also curate finish: rm + push" and C "only --json listing"). Reuses `logs()`. Bank holds data only, so the logic goes in the script.
2. Snapshot is on by default; `--dry` lists without committing. Every caller (curate step 1) snapshots before reading; a flag could be forgotten. One local bank commit, no push, none when nothing changed.
3. Output prints only files the agent must read, amended 2026-10-18.
   User: "tại sao ko chỉ log ra những file cần đọc thôi", "đồng ý U" 2026-10-18.
   Per-file skip lines are dropped; skip reasons and counts are aggregated into the summary line.
   Output lines are restricted to `read <file>`, `transcript <file> <path|opencode:sid> <size>` (with ` | signals: ...` appended if signals exist), `signals <file>: <inlined signals>` for signals-only stubs, and `drop <file> no-transcript`.
   Prep removes gone-transcript stubs with `git rm` when their `cwd:` directory exists locally, committed right after snapshot as `logs: drop no-transcript` with dropped file names in the body.
   When `cwd:` is missing locally, prep prints `drop <file> no-transcript` and leaves the file on disk for the curator ledger.
   Critic review: sonnet chose option R, while opus chose option U-made-safe.
   Sonnet objected that prep deleting files breaks the curator as sole committer to the bank.
   This objection is mitigated by snapshot commit first, keeping dropped stubs fully recoverable in git history.
4. `--all` (option A over B "curate repo-less projects as unverified" and C "mandatory repo: field in overview"): projects with logs, one at a time. Repo root from a stub's `cwd:`, else overview `source:`, checked with `git rev-parse`. Each project has its own ledger and commit. No repo found → `skip <project> no-repo`, not curated, so no unverified file:line reaches knowledge.
5. Nudge unchanged (PR #45, current project only). User: "ko quan tâm project khác, user tự all khi cần".

## Stays with the agent
Spawning transcript subagents, extracting candidates, curate steps 2-8.

## Would change it
Many projects holding logs at once → one subagent per project in parallel; then option C (explicit `repo:`) pays off.
