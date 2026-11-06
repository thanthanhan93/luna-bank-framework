---
label: wayfinder:grilling
status: resolved
priority: 5
assignee:
blocked-by: [02]
---
# Fresh-context re-derive

## Question

`~/.claude/skills/systematic-debugging/SKILL.md:191-198` stops after three failed fixes and questions the architecture, in the same context.
Syzon adds a fresh-context re-derive: an agent given observations, never prior conclusions, that measures the user-visible symptom and confirms the real code path (`subagent/rederive-max.md:13-19,68`).
Given our incidents of repeated failed fixes, does `systematic-debugging` gain that step, run by the existing `researcher`?

## Resolution

Skip (user 2026-11-06 "skip!!"), no backlog item.
Syzon backs the step with a rule and incidents, not a measurement (`subagent/rederive-max.md`); ticket 02 found no incident of its shape (fix shipped, user says still broken, repeat).
Our looping incidents sit inside one subagent and are routed to `feat-tool-call-cap-guard` and the brief lesson.
Reopen on one real incident: a fix shipped and the user still saw the bug after three attempts.
