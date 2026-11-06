---
name: settle-decision
description: "The user settles a design decision or option choice in a discussion. Use right after the choice, before implementation, to record the proposal, gate spec edits and decide on an ADR."
---
- Write `docs/proposals/<date>-<slug>.md` recording the choice, the options table and the answers to the open questions.
- When the settled choice goes against your recommendation, record the dissent and its risk in the proposal, then carry it out without relitigating.
- Halt for review before touching the spec: set the proposal Status "spec edits pending".
- Write an ADR only when the decision is hard to reverse, surprising without context and a real trade-off; link the proposal from it.
- When the proposal changes an accepted ADR, add "amended by <proposal>" to its Status.
