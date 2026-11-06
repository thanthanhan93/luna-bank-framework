---
label: wayfinder:grilling
status: closed
priority: 7
assignee: than.an
blocked-by: []
---
# Passive guard writing

## Question

Is writing a guard only ever started by the user?

**Leaning, user 2026-11-06:** passive, not auto-learned, because real guards carry many exceptions. PR 271 and PR 272 each needed engine changes.

**To settle:**
- **PR 265** (curate drafter proposes guard declarations, open, base `guard-engine-1101`): park or close.
- **The `protocol.md` line "Propose when the user corrects the same behaviour twice":** keep it as a text suggestion, or drop it.

## Resolution

Grilled with the user 2026-11-06.

- **Guard writing is strictly passive (user-initiated / collaborative exploration):**
  - Guards are never automatically drafted by pipelines (e.g. `/curate`).
  - Guards carry high complexity, runtime intervention (`block`/`inject`), edge cases, and often require engine capabilities that cannot be assumed.
  - Guard creation is only considered when a user inquires, or when the agent and user collaboratively notice an observation/failure that violates rules—and even then, only explored as a possibility because a guard might not be technically viable or feasible.
- **PR 265: Close PR 265.**
  - Curate drafter will not propose guard declarations. Curate remains scoped to Rules and Skills.
- **Protocol line on proposing guards:**
  - Drop the rigid formulaic trigger ("Propose when the user corrects the same behaviour twice").
  - Replace with: guards are written only upon explicit user order or deliberate discussion when an observation violates expectations and technical feasibility is confirmed.

