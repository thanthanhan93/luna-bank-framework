---
label: wayfinder:research
priority: 1
blocked-by: []
---
# What can bind a subagent

## Question

Which mechanisms can limit a running subagent, and which of them work today?

1. Can a guard (PR #259, `docs/spec/memory/guards.md`) fire inside a subagent: does the dispatcher receive the subagent's tool events on Claude Code, opencode and pi?
2. Can `Agent` be removed from an agent's tools in its frontmatter (`agents/implementer.md`, `mode: subagent`), and does that stop a subagent from spawning a subagent?
3. Can a tool-call count be read or capped by the harness for one subagent?

Answer per mechanism: works, does not work, or unknown, with the file:line or command that shows it.
It decides whether the tool-call limit and the nested-spawn ban are words in a brief or checks.

## Resolution (closed 2026-11-05)

Answered in [research](research/02-what-can-bind-a-subagent.md); the decisions that follow from it are in the map's "Decisions so far" ([map](map.md)).
