---
name: clean-rules
description: "The user asks to clean up, dedupe, compress or audit bank rules or learned skills (rules/<scope>/, skills/<scope>/). Use to run the sweep, the findings report and the batch application with user approval."
---
## Sweep

- Read every rule and learned-skill file in the scope the user names; tag each finding with `file:line`: duplicate (same trigger and outcome), conflict (contradiction or wrong witness), compress (over-long body, prunable `source:`, `summary:` over 80 chars).
- Apply the File boundaries tests in `protocol/rule-skill.md` to every suspected duplicate: the same entity with a different trigger or outcome is not a duplicate.

## Report

- Write the findings to `docs/proposals/<date>-<slug>.md` in the item worktree, one row per finding with its recommendation, and wait for user approval before editing any rule or skill.

## Apply

- Apply approved findings in batches: uncontroversial ones first, owner choices after; never edit bank rules without an explicit go-ahead.
- After each batch, update the backlog item Todo and the session log.
