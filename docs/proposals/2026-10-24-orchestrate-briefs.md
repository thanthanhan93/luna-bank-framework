# Orchestrate: clearer implement briefs (quick)

Status: accepted 2026-10-24 ("tôi cần cách quick cho chủ đề này"; "main tự quyết định block/non-block. spec driven để sau"); amended by `2026-10-25-orchestrate-one-item.md`.
Source: review of sessions 804da65f (PR 106) and 5e2c957c (PR 105).

## Problem
Implementer errors came from briefs, not models.
- The D1 brief contradicted itself: "Keep the #1 catch as is" while moving `git add` into the try.
- Fix C broke finding #6: the brief named no related findings.
- `parseStatus` failed on quoted paths; unmerged, `LC_ALL` and no-remote cases were missed: no edge-case list.
- The D6 brief ignored D5's report "staged comes back unstaged".
- Parallel docs agents in one worktree ran `git checkout` on each other's files; main fixed non-blocking findings under an invented rule.

## Decision
- Every implement or fix brief carries the decision verbatim, spec and code pointers as line ranges, and a fixed block: the implementer lists consumers, related findings and edge cases with `file:line` before editing, and stops on a contradiction or missing fact (`agent-skills/orchestrate/SKILL.md` step 3).
- A report's deviation, assumption or blocker touching a later call's file or function is pasted into that brief.
- Calls within a task run sequentially in its worktree; tasks run in parallel, one worktree each, merged into the integration branch.
- Main triages critic findings: blocking gets a fix call; non-blocking goes to the PR body or backlog.
- Rule `subagent-task-size`: briefs point to line ranges instead of pasting sources; decisions stay verbatim.

## Later
Spec-driven flow (planner, implementer agent definition, execution plan): backlog item `orchestrate-spec-driven`.
