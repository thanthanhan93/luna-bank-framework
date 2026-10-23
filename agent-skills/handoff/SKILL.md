---
name: handoff
description: Compact the current conversation into a handoff document in the memory bank for another agent to pick up.
argument-hint: "What will the next session be used for?"
disable-model-invocation: true
---

Arguments, when given, name what the next session will focus on; tailor the doc to that.

1. **Log.** Do the `/log` steps.
   Done when this session's log covers its last change (skip if it already does).
2. **Doc.** Overwrite `work/<project>/handoff/<branch>.md` in the bank per the handoff reference named in the Memory bank protocol.
   Done when the handoff doc is written per the reference format.
3. **Backlog item.** Rewrite the claimed item `work/<project>/backlog/<id>.md`: update its `Todo:` per the backlog reference, plus `Handoff: work/<project>/handoff/<branch>.md`.
   No claimed item but a Todo to carry: `bank.mjs backlog add "<title>"`, then `bank.mjs backlog claim <id>` from the worktree (claim refuses in the main checkout; there, only add).
   Done when the item's Todo matches the remaining work and its `Handoff:` line names the doc.
