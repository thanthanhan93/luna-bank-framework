---
id: tool-cap-warn
behaviour: tell a subagent it spent 80 percent of its tool-call budget so it wraps up
fact: successful tool-call count of the calling subagent
source: user order: 2026-11-06 cap logic lives in the guard's own check.mjs (backlog feat-tool-call-cap-guard, level-1 plan slice 6)
created: 2026-11-07
event: after-tool
effect: inject
---
You have used 80 percent of your tool-call budget: finish the current step, then report what is done and what remains. Accepted limit: when calls fail, this warning (successful calls) can land after the block (every attempt).
