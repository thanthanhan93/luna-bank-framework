---
name: clean-rules
description: "The user asks to clean up, dedupe, compress or audit bank rules or learned skills (rules/<scope>/, skills/<scope>/), find idle, unused or stale skills, or compare global rules with prompts. Use to run the sweep, report and apply with user approval."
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
- Tag an idle finding for learned skills under bank `skills/<scope>/` only: run `node bin/bank.mjs audit skill-idle`; for each `status` `idle` skill, tag a finding with its `label`, evidence (`idleWeeks`, `misses`, `loads`, and `node bin/bank.mjs audit skill-idle`), the rewritten `description` per the Description section of `prompts/protocol/rule-skill.md` for `description fix`, or the proposed `match-command` regex (or `remove` when no command cue exists) for `add match-command`. List `status` `missed` skills as `description fix` candidates with `misses` as evidence; report only `idle` and `missed` statuses.

## Global against prompts

- On the user's order, compare every rule in `rules/global/`, learned skill in `skills/global/`, the global `CLAUDE.md` (`prompts/global/CLAUDE.md` in this repo) and every file it references (`@` citations and `prompts/global/references/`) with every other prompt file under `prompts/` in this repo, except `prompts/archive/`. Do not compare external plugins or skills.
- Inventory the global files before the sweep; reconcile the inventory against the files reviewed and report each file not read or not assessed.
- First Read `docs/policies/prompt-standards.md`; open both sites in this run before tagging a finding.
- Tag with `file:line` on both sides:
  - duplicate: the same trigger and outcome already in a prompt surface; recommend deleting the bank copy.
  - conflict: the global item and a prompt surface order opposite things; name the owner and fix the other side.
  - promote: the item holds no project-specific data and every project using the framework needs it; recommend a PR that extends the prompt file owning that topic (File roles row), then removes the bank copy.
  - keep-global: personal preference or machine-specific; no change.
- Promote test: without this item, a project that only has the framework repeats the miss.
- Edits to prompt files land in an item worktree through a PR; run the minimum methods prompt-standards "Testing prompt changes" sets for the change.

## Report

- Write the findings to `docs/proposals/<date>-<slug>.md` in the item worktree (or bank `docs/<project>/proposals/<date>-<slug>.md` when the repo takes no docs PRs, per protocol Work doc), one row per finding with its label and recommendation, and wait for user approval before editing any rule or skill.

## Apply

- Apply approved findings in batches: uncontroversial ones first, owner choices after; never edit bank rules without an explicit go-ahead.
- After applying each approved finding, run `bank ledger add --action clean:<type> --detail "before=<tok> after=<tok>"` where `<type>` is `merge`, `compress`, `demote`, `promote` (including folds), or `remove` and `<tok>` are the rule/skill token counts before and after the edit (for a merge, `before` is the sum of the merged copies and `after` is the surviving file; for a removal, `after` is `0`; for a `description` or `match-command` edit, `before` and `after` are the `description` token counts).
- Delete the skill folder `skills/<scope>/<name>/` by literal path for an approved idle `remove`, then log `clean:remove` per the ledger bullet above.
- Rewrite the `description` line per the Description section of `prompts/protocol/rule-skill.md` (and `match-command` when labelled `add match-command`) for an approved `description fix` or `add match-command`, then log `clean:compress` per the ledger bullet above.
- A rule or learned skill whose fold or edit the user drops on review: the user judged it unneeded, so delete the bank copy too.
- After each batch, update the claimed backlog item's Todo through `backlog todo` per `prompts/protocol/backlog.md` and update the session log.
