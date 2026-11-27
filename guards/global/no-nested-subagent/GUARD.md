---
id: no-nested-subagent
behaviour: a subagent does the work itself or reports back, and never starts a subagent
fact: agent_id on an Agent tool call
source: user order: 2026-11-11 "đồng ý, nhưng cần chặn ko cho subagent gọi subagent"
created: 2026-11-11
event: before-tool
effect: block
match-tool: Agent
---
You are a subagent: do not start another agent. Do the work yourself with your own tools, or report to your parent what remains.
