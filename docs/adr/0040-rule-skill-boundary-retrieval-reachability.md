# 0040: Rule/skill boundary as retrieval reachability

- **Status:** accepted (defined and approved in the rule-skill-boundary definition work, 2026-11-13)
- **Date:** 2026-11-13
- **Source:** session log `work/luna-bank-framework/log/2026-11-13-0527-claude-sess555-diagnosis-claude-md-trim.md`; plan `~/bank/docs/luna-bank-framework/reports/2026-11-13-rule-skill-boundary-plan.md`; dry-run over the bank inventory (42 rules, 28 learned skills) with 9 boundary scenarios and 5 stress cases.
- **Extends:** ADR 0037 (layer membership definitions).

## Context
- `prompts/protocol/rule-skill.md:11` requires a rule body's top line phrased "when X, do Y", yet Rules condition (4) demoted any trigger a skill description line could name: read together, no rule could exist.
- Conditions (1) "self-hidden: nothing in the situation prompts a lookup" and (4) "not demotable" stated one test twice without naming it; ADR 0037 defined the four conditions but left the boundary inside them implicit.

## Decision
- The rule/skill boundary is reachability of the trigger moment by skill retrieval.
- Three unreachable shapes: (A) the behaviour applies continuously during generation, with no action pause to fire on; (B) the trigger is a cue nothing else in the work attends to; (C) recognizing the moment takes this instruction's own content. A trigger naming an attended action at a pause is reachable: that lesson is a skill.
- Conditions (1) and (4) in `prompts/protocol/protocol.md` state this in place; four slots kept. Condition (2) stays the rule/knowledge boundary (does vs believes); condition (3) stays witness admission.
- A rule with several trigger moments stays a rule when any one moment is unreachable: a skill cannot inject for one moment only.
- Composition is generation: choices made while writing a command or a document (a pipe suffix, a `=word`, a date-slice expression, a restated sentence) have no action pause to fire on, and at any pause nothing distinguishes the hazardous instance.
- A skill description counts as firing at the right moment only when its own semantics pick the trigger moments out of what the situation visibly presents at a pause: a broad superset (every command, every doc, every mention) does not count, and naming an unmarked property (stale, differs, restated) makes the description the instruction.
- Branch C shape: the situation reads as if the behaviour were already satisfied or inapplicable (an approval that seems to cover it, a message that reads as an order, a risk assumed checked), and only this instruction's criteria show otherwise.
- Frequency is not part of the definition: high-fire reachable lessons cluster into one skill instead (known costs go to context, not clauses). 100%-compliance needs stay guards, not rules or skills.

## Consequences
- Curate verdicts become two-reader stable on contested lessons (feeds backlog item `measure-curate-reliability`).
- Inventory moves apply in approved batches only, never automatically: ~22 rules demote to clustered skills, 3 skills promote to rules (`agent-reported-metrics`, `probe-cli-behaviour-before-stating`, `ready-to-merge-claim`), 2 duplicate rules removed (`prefer-9router-web-fetch`, `prefer-9router-web-search`).
- `curate-drafter.md` drops its restatement of the four conditions: the drafter receives the Rules block verbatim in its task prompt and judges by it.

## Rejected options
- **Merge conditions (1)+(4) into one, renumber to three:** 7 files plus 2 ADRs plus a diagram regeneration for zero semantic gain (definition work, 2026-11-13).
- **A frequency clause in the definition:** known costs go to context, not clauses; clustering handles high-fire demotions.
- **Content-type as the differentia (policy vs procedure):** `live-smoke-before-merge` reads as policy yet should be a skill; `shell-pitfalls-in-scripts` reads procedural yet must be a rule; the Anthropic memory doc served as genus reference only.
- **Move the boundary into a guard or per-file metadata:** a file-type boundary must be decidable by two readers from the instruction and the lesson alone.
