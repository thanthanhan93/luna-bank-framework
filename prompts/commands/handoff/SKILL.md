---
name: handoff
description: Write a session log Handoff section for all touched backlog items and a starter prompt for the next session.
argument-hint: "What will the next session be used for?"
disable-model-invocation: true
---

Arguments, when given, name what the next session will focus on; tailor `Handoff:` and the starter prompt to that.
Never create, claim, or edit backlog items (skip `/log`'s Todo step and never edit `## Notes`).

1. **Log.** Call `/log` with the Skill tool (without editing any backlog item).
   Done when this session's log covers its last change (skip if it already does).
2. **Handoff section and registry.** Read the `log.md` path the Memory bank protocol names, then write or replace the `Handoff:` section at the end of this session's log per `log.md` `## Handoff`.
   Then record `- <bank-relative log path> - <next-session focus>` (`focus` = the `/handoff` argument when given) in `work/<project>/CURRENT_HANDOFF.md` in the memory bank (`<project>` = current project): re-read the file immediately before writing, replace the existing line in place if this session's log path is already listed or append it otherwise, change only that one line without rewriting or reordering existing lines, and create the file with this header when missing:
   ```markdown
   # Pending Handoffs
   Show this file only when the user asks for pending handoffs; never load it at session startup.
   After reading a listed log's `Handoff:` section, remove that line immediately and keep the log file.
   When adding or removing a line, re-read this file immediately before writing and change only that one line; never rewrite or reorder existing lines.
   ```
   Done when the session log's `Handoff:` section lists the stop position, every touched item as `(backlog <id>)`, the next step, and unverified points, with no backlog item edited, and `work/<project>/CURRENT_HANDOFF.md` contains the `- <bank-relative log path> - <next-session focus>` line.
3. **Starter prompt.** End your reply with a paste-ready prompt in the language the user wrote in this session, in one code block: the session log path to read first (its `Handoff:` section), an instruction to remove that log's line from `work/<project>/CURRENT_HANDOFF.md` (keeping the log) after reading `Handoff:` or run `/handoff` to write a new handoff if this session will not continue the work, the current position, what to run next (run ready items or the named touched items), and one hard boundary the next session must not cross.
   Done when the user can paste it unchanged into a fresh session.
