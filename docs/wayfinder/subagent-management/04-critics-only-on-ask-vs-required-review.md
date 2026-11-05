---
label: wayfinder:grilling
status: resolved
priority: 1
assignee:
blocked-by: []
---
# Critics only on ask versus required review

## Question

`rules/global/discussion-mode.md:34` says give critic verdicts only when the user asks.
`agent-skills/orchestrate/SKILL.md:37` requires a plan critic and `:55` requires a code-review or critic pass before the PR, with `:56` capping review at 2 rounds.
In the audited sessions the second ran without a separate ask, and in `ba30ff51` the user ordered more rounds than the cap.
Which rule governs when main spawns a critic or reviewer, and how does the cap interact with a user order for more rounds?
Settle it by replacing or removing a line in one of the two places, not by adding an exception to either.

## Resolution

User 2026-11-04: agreed with option A, no line changes.
- `rules/global/discussion-mode.md:34` governs replies to an option or decision question; `orchestrate/SKILL.md:37` and `:55` govern execution after `/orchestrate`. The scopes do not overlap, so no rule is edited.
- `orchestrate/SKILL.md:56` ("Max 2 rounds, then ask user") already takes a user order for more rounds as its answer.
- The plan critic at `orchestrate/SKILL.md:37` stays a required step.
- Evidence: audit doc `work/luna-bank-framework/docs/2026-11-04-orchestrate-subagent-cost-audit.md` lines 84-98, 186-191 (not re-opened against transcripts).
