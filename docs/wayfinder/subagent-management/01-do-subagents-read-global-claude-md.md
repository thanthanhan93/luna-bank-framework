---
label: wayfinder:research
priority: 1
blocked-by: []
---
# Do subagents read global CLAUDE.md

## Question

Does a subagent started with the Agent tool see the user's global `~/.claude/CLAUDE.md`, the project `CLAUDE.md`, the bank rules and the session-start context, or only its own agent file and the brief?
Check on Claude Code first, then say what is known for opencode and pi.
Method: read what a subagent transcript holds as its first request (`agent-*.jsonl` of any audited session), not documentation alone.
Answer with the list of sources a subagent sees, each with the transcript line that shows it.
It decides where the one report standard must live.

## Resolution (closed 2026-11-05)

Answered in [research](research/01-subagent-context-sources.md); the decisions that follow from it are in the map's "Decisions so far" ([map](map.md)).
