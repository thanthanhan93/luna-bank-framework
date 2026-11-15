# Report: orchestrate planner hit the 32000 output token cap
## Problem
Orchestrate step 2 runs `writing-plans` in one Agent call and the planner writes the whole plan in one response.
A plan with many tasks, each carrying Files, Interfaces and numbered Steps with `Expected:`, can exceed the output cap of one response.
The agent then dies with no file written, and the orchestrator learns it only from the notification.
## Evidence
- **Failed run:** planner `a6161c4f702a752fd`, item `feat-build-guard-engine`, 2026-11-01, notification summary ends `Claude's response exceeded the 32000 output token maximum. To configure this behavior, set the CLAUDE_CODE_MAX_OUTPUT_TOKENS environment variable. (error type max_output_tokens)`.
- **Where:** session transcript `~/.claude/projects/-Users-than-an-workspace-luna-bank-framework/4c787df7-2655-4245-855c-b0bcaa753f3b.jsonl` line 859 (notification), repo worktree `.worktrees/guard-engine-1101`.
- **Cost:** no plan file written; about 44 minutes of wall time before the notification (figure from the session summary, not re-measured here).
- **Brief that caused it:** one call asked for the full plan of the engine in one write; the contract (`docs/spec/memory/guards.md`) spans dispatcher, three adapters, five commands, curate and docs.
- **Fix that worked:** skeleton planner `a688933ac17204433` wrote `docs/2026-11-01-guard-engine-plan-skeleton.md` (159 lines, 24 tasks, 7 waves) in 461303 ms with small tool calls; six agents then expanded one group each into `docs/2026-11-01-guard-engine-plan-part-*.md`, one task per write call.
- **Size signal:** the first brief expected about 14 tasks; the skeleton found 24, so task count is not known before planning.
## Rejected
- Raise `CLAUDE_CODE_MAX_OUTPUT_TOKENS`: a bigger cap moves the failure point, and one long write also blocks parallel expansion.
## Proposed change
In `~/.claude/skills/orchestrate/SKILL.md` step 2, where `writing-plans` is invoked, add one sentence set:
- Plan expected over about 8 tasks: planner writes a skeleton first (per task Files, Blocked by, Produces, Consumes, one-line behaviour), at most 160 lines.
- Then one expansion call per task group, in parallel, each writing its own part file one task per write call.
- Orchestrator merges the parts and runs the plan check.
- No planner call writes a whole large plan in one response.
Witness for `source:` if it becomes a skill line: planner `a6161c4f702a752fd`, `max_output_tokens`, 2026-11-01.
## Open
- Whether the threshold (8 tasks) belongs in the text or the planner decides by size; prefer the planner brief stating the cap.
- Whether `writing-plans` itself should carry the rule, since it is the skill that writes the plan; check its text before editing orchestrate.
