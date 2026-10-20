---
name: handoff
description: Compact the current conversation into a handoff document in the memory bank for another agent to pick up.
argument-hint: "What will the next session be used for?"
disable-model-invocation: true
---

Arguments, when given, name what the next session will focus on; tailor the doc to that.

1. **Log.** Do the `/log` steps.
   Done when this session's log covers its last change (skip if it already does).
2. **Doc.** Overwrite `work/<project>/handoff/<branch>.md` in the bank (path and project per the bank protocol).
   Branch = `git branch --show-current`; slashes become subdirs; detached HEAD is `HEAD`.
   The doc holds everything a fresh agent needs to continue that the Todo does not: state, decisions, gotchas, a "Suggested skills" section naming the skills to call with the Skill tool.
   Reference specs, plans, ADRs, issues, commits and diffs by path or URL; copy none of them, and leave the Todo to the backlog item.
   Redact secrets and personal data (API keys, passwords, PII).
   Done when the file exists and every section points at, rather than repeats, existing artifacts.
3. **Backlog item.** Rewrite the claimed item `work/<project>/backlog/<id>.md`: its `Todo:` per the protocol format, plus `Handoff: work/<project>/handoff/<branch>.md`.
   No claimed item but a Todo to carry: `bank.mjs backlog add "<title>"`, then `bank.mjs backlog claim <id>` from the worktree (claim refuses in the main checkout; there, only add).
   Done when the item's Todo matches the remaining work and its `Handoff:` line names the doc.
