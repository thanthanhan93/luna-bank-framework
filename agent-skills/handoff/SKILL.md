---
name: handoff
description: Compact the current conversation into a handoff document in the memory bank for another agent to pick up.
argument-hint: "What will the next session be used for?"
disable-model-invocation: true
---

Arguments, when given, name what the next session will focus on; tailor the doc to that.

1. **Log.** Do the `/log` steps.
   Done when this session's log covers its last change (skip if it already does).
2. **Doc.** Read the `handoff.md` path the Memory bank protocol names, then overwrite `work/<project>/handoff/<branch>.md` in the bank per it.
   Done when the doc exists and every section points at, rather than repeats, existing artifacts.
3. **Backlog item.** Read the `backlog.md` path the protocol names, then rewrite the claimed item `work/<project>/backlog/<id>.md`: its `Todo:` per it, plus `Handoff: work/<project>/handoff/<branch>.md`.
   No claimed item but a Todo to carry: `bank.mjs backlog add <type> "<title>" --intent "<finish line>"` (type per protocol/backlog.md; name the id and Intent in your next reply to the user), then `bank.mjs backlog claim <id>` from the worktree (claim refuses in the main checkout; there, only add).
   Done when the item's Todo matches the remaining work and its `Handoff:` line names the doc.
