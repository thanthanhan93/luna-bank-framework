---
name: handoff
description: Compact the current conversation into handoff notes in the claimed item for another agent to pick up.
argument-hint: "What will the next session be used for?"
disable-model-invocation: true
---

Arguments, when given, name what the next session will focus on; tailor the Notes to that.

1. **Log.** Call `/log` with the Skill tool.
   Done when this session's log covers its last change (skip if it already does).
2. **Backlog item.** Read the `backlog.md` path the protocol names, then rewrite the claimed item `work/<project>/backlog/<id>.md`'s `Todo:` per it.
   No claimed item but a Todo or Notes to carry: `bank.mjs backlog add "<title>" --kind <kind> --intent "<finish line>"` (kind per protocol/backlog.md; name the id and Intent in your next reply to the user), then `bank.mjs backlog claim <id>` from the worktree (claim refuses in the main checkout; there, only add).
   Write each Todo and Notes line as the next action and its finish line, never where it runs (main thread or subagent): the picking-up agent decides.
   Done when the item exists and its Todo matches the remaining work.
3. **Notes.** Read the `handoff.md` path the Memory bank protocol names, then overwrite the `## Notes` section of the item from step 2 per it.
   Done when the item's `## Notes` exists and points to existing artifacts rather than repeating them.
4. **Starter prompt.** End your reply with a paste-ready prompt in the language the user wrote in this session, in one code block: the item path to read first (its `## Notes`), the current position, the next step (the item's first open Todo line), and one hard boundary the next session must not cross.
   Done when the user can paste it unchanged into a fresh session.
