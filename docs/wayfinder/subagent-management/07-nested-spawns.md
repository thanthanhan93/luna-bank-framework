---
label: wayfinder:grilling
status: resolved
priority: 2
assignee:
blocked-by: [02-what-can-bind-a-subagent.md]
---
# Nested spawns

## Question

May a subagent spawn a subagent, and if not, how is that enforced?

Measured: 143 subagents at depth 1, 11 at depth 2, 2 at depth 3, in four sessions.
In `5bf178d3` six of the 12 subagents were children, two depth-1 agents passed all their questions down.
The audited cost of the `a80aea26` tree was 0.41M eq of 83.8M, so the cost is small and the open point is control, not saving.
Decide:
1. Ban it, allow it, or allow it for named types?
2. If banned: by a line in the brief, by removing `Agent` from the agent's tools, or by a check, given [What can bind a subagent](02-what-can-bind-a-subagent.md).

## Resolution

User 2026-11-05.
- **Ban:** a subagent may not spawn a subagent. For now the ban covers every agent file (`researcher`, `implementer`, `critic`, `curate-drafter`, `curate-extractor`, `curate-writer`), with no per-type exception.
- **Enforcement:** two frontmatter keys in those six files, one per CLI. Claude Code reads `disallowedTools`: add `Agent`. opencode ignores `disallowedTools` and reads `permission`: add `task: deny`. No environment variable, no line in the brief.
- **Probed 2026-11-05 (main, throwaway projects in `/tmp`):** Claude Code with `disallowedTools: Agent`: the agent had no Agent tool. opencode v2.2.5: a control agent and an agent with only `disallowedTools: Agent` both spawned; an agent with `permission: task: deny` was refused (`No tool named "Task" is currently available`). The edited `researcher`, `implementer` files were refused on opencode, `implementer` on Claude Code.
- **`general-purpose` and `Explore`:** no change (no agent file); revisit when an agent file is created for them (see ticket 05).
- **Deferred by the user:** `curate-drafter` may need to spawn; whether to lift the ban for it is discussed later. Noted as a Todo line of backlog item `fix-curate-agent-failures`.
- **Not checked:** `critic` and the three curate files were not probed one by one (same two keys as the probed files); that `/curate` does not rely on the drafter spawning (agent definitions only, `agent-skills/curate/` skill not read). The only observed nested spawn is `curate-drafter` at depth 2 (research 02, `agent-a22f99245d840ccb6.jsonl:45`), not described in its definition.
