---
name: handoff
description: Compact the current conversation into a handoff document in the memory bank for another agent to pick up.
argument-hint: "What will the next session be used for?"
disable-model-invocation: true
---

Write a handoff document summarising the current conversation so a fresh agent can continue the work.

First write the session log per the bank protocol (framework `docs/spec/memory/protocol.md`: `work/<project>/log/<YYYY-MM-DD>-<HHMM>-<slug>.md`, ≤30 lines), unless this session already wrote one after its last change; then update that one.

Where: bank `$MEMORY_BANK` (default `~/bank`), file `work/<project>/handoff/<branch>.md`; overwrite it. Project = basename of the parent of `git rev-parse --path-format=absolute --git-common-dir`; branch = `git branch --show-current` (slashes = subdirs; detached HEAD: `HEAD`).

Then rewrite the claimed backlog item (`work/<project>/backlog/<id>.md`) per ADR 0034: update its `Todo:` (`- [ ]` lines, first = next) and set `Handoff: work/<project>/handoff/<branch>.md`. If no item is claimed but there is a Todo to carry, add one (`bank.mjs backlog add "<title>"`) and, in a worktree, claim it (`bank.mjs backlog claim <id>`); in the main checkout claim refuses, so only add and claim later from the worktree. The backlog item holds intent and the Todo; the doc holds the rest, never a copy of the Todo. Do not commit in the bank; no more state file writes.

Include a "suggested skills" section in the document, naming which skills the next agent should call the Skill tool for.

Do not duplicate content already captured in other artifacts (specs, plans, ADRs, issues, commits, diffs). Reference them by path or URL instead.

Redact any sensitive information, such as API keys, passwords, or personally identifiable information.

If the user passed arguments, treat them as a description of what the next session will focus on and tailor the doc accordingly.
