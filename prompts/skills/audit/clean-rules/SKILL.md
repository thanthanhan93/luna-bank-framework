---
name: clean-rules
description: "The user asks to clean up, dedupe, compress or audit bank rules or learned skills (rules/<scope>/, skills/<scope>/). Use to run the sweep, the findings report and the batch application with user approval."
---
## Sweep

- Read every rule and learned-skill file in the scope the user names; tag each finding with `file:line`: duplicate (same trigger and outcome), conflict (contradiction or wrong witness), compress (over-long body, prunable `source:`, `summary:` over 80 chars).
- Tag a readability finding: a long rule whose bullets mix phases or scatter one ordered output; recommend regrouping under headings by phase, with the output steps numbered in order, keeping every instruction.
- Tag a placement finding too: a rule the Rules conditions in `prompts/protocol/protocol.md` no longer admit, or a learned skill those conditions route to a rule instead; recommend demote or promote with the deciding branch.
- Tag a turn-into-a-check finding: a rule whose condition a mechanical check can decide (a guard per `prompts/protocol/guard.md`, a `bank check` lint, a test); name the check that replaces it, and recommend replacing the rule only after that check exists.
- Tag a description finding: a learned skill whose `description` breaks the Description section of `prompts/protocol/rule-skill.md` or misses a case its body handles; give the rewritten line, or the vehicle that section names when no observable cue exists.
- Apply the File boundaries tests in `prompts/protocol/rule-skill.md` to every suspected duplicate: the same entity with a different trigger or outcome is not a duplicate.
- When `bank check` warns that a rules scope is over its size warning, sweep that scope and order the findings by chars saved: turn into a check, duplicate, compress, demote, then fold.
- Report a learned skill whose moment sits inside a framework skill's flow (e.g. a PR check inside /pr) as a fold candidate: fold it by a PR into that framework skill, then remove the bank copy.

## Report

- Write the findings to `docs/proposals/<date>-<slug>.md` in the item worktree (or bank `docs/<project>/proposals/<date>-<slug>.md` when the repo takes no docs PRs, per protocol Work doc), one row per finding with its recommendation, and wait for user approval before editing any rule or skill.

## Apply

- Apply approved findings in batches: uncontroversial ones first, owner choices after; never edit bank rules without an explicit go-ahead.
- A rule or learned skill whose fold or edit the user drops on review: the user judged it unneeded, so delete the bank copy too.
- After each batch, update the claimed backlog item's Todo through `backlog todo` per `prompts/protocol/backlog.md` and update the session log.
