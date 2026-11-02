---
label: wayfinder:research
status: closed
priority: 6
assignee: research agent
blocked-by: []
---
# opencode before-tool block

## Question

Can an opencode 2.1.0 plugin stop a tool call before it runs, and how: throwing in `ctx.tool.hook("execute.before")`, setting `effect: "deny"` in `ctx.permission.hook("evaluate")`, or both?
What reason text, if any, reaches the model?
Does pi 1.4.0 have any ask equivalent beyond `tool_call` `{block}`?

## Resolution

Live probes on opencode 2.1.0 (findings: `research/03-opencode-before-tool-block.md`):
- Throwing in `ctx.tool.hook("execute.before")` blocks the call; the model sees the thrown message verbatim; `permission.evaluate` does not fire for it.
- `effect: "deny"` with `message` in `ctx.permission.hook("evaluate")` blocks; the model sees `message` verbatim.
- `effect: "ask"` in `opencode run` is auto-rejected with a fixed text, not `message`; TUI ask unverified.
- pi 1.4.0 can ask via `ctx.ui.confirm` inside `tool_call`, then return `{block, reason}`; `ctx.hasUI` is false in print/JSON mode (docs only, not run).
- opencode 2.1.0 names the bash tool `shell`.
So block exists on all 3 CLIs; ask exists on all 3 with headless caveats.
