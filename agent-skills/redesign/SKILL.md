---
name: redesign
description: Redesign by opening the option space before constraints. Use when redesigning a component or workflow, replacing X with Y (code, rule, skill or prompt text), or comparing options for a new design.
---

1. **Problem.** State it in the user's words, read from the transcript messages (handoffs carry the previous session's bias).
   Done when the statement quotes or closely paraphrases the user.
2. **Rubric.** Write criteria as goals, not technologies.
   Done when no criterion names a tool or mechanism.
3. **Option space.** List options before applying constraints, including external systems (issue trackers, note apps, CLIs) beside in-house variants.
   ADRs and rules are priced inputs: each option shows what it costs against them.
   Done when every option shows how it meets each criterion and what it costs.
4. **Advocates.** Give each option an unconstrained advocate (a devil's advocate alone is not balance); trials share one corpus and blind test data.
   Done when every option has had its advocate.
5. **Inventory** (only when replacing an existing design; otherwise skip). List every output or clause of the existing design today, session-start context included.
   Done when each is marked kept or knowingly dropped.
6. **Verify.** Count advocate scores and reviewer or thinker claims (file:line, "test missing") only after re-reading or re-running them, with near-miss cases.
   Tune safety guards toward false negatives.
   Done when every claim used in the decision is re-checked.

Evidence: `knowledge/luna-bank-framework/redesign-option-space-evidence.md` in the bank.
