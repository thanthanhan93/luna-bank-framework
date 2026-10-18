# Proposal: curate prep CLI and --all

- **Status:** accepted 2026-10-18; spec, skill and CLI edited.
- **Date:** 2026-10-18
- **Source:** discussion with the user 2026-10-18.

## Problem
User: "flow của curator ... nên bỏ bớt vào script hay bank ko?" (pasted a curate run: ls 18 logs, skip rule, git state, snapshot, stub/transcript checks by hand).
Curate step 1 is mechanical but done by the agent in ~6 tool calls; that run listed 18 files, skipped 2 and reported "15 left" (16 expected, or one dropped without a reason).
User: "curate chỉ làm project nhưng nên có option all nếu user cần curate toàn bộ project".

## Decisions
1. `bank curate prep` in `bin/bank.mjs` (option A over B "also curate finish: rm + push" and C "only --json listing"). Reuses `logs()`. Bank holds data only, so the logic goes in the script.
2. Snapshot is on by default; `--dry` lists without committing. Every caller (curate step 1) snapshots before reading; a flag could be forgotten. One local bank commit, no push, none when nothing changed.
3. Output is compact text to save tokens: one line per file `<kind> <file> <transcript> <size>`, kind = log | signals | stub; then one `skip <file> <reason>` line per skipped file.
4. `--all` (option A over B "curate repo-less projects as unverified" and C "mandatory repo: field in overview"): projects with logs, one at a time. Repo root from a stub's `cwd:`, else overview `source:`, checked with `git rev-parse`. Each project has its own ledger and commit. No repo found → `skip <project> no-repo`, not curated, so no unverified file:line reaches knowledge.
5. Nudge unchanged (PR #45, current project only). User: "ko quan tâm project khác, user tự all khi cần".

## Stays with the agent
Spawning transcript subagents, extracting candidates, curate steps 2-8.

## Would change it
Many projects holding logs at once → one subagent per project in parallel; then option C (explicit `repo:`) pays off.
