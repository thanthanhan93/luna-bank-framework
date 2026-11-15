---
name: delegate-to-subagent
description: "Spawning a subagent, briefing it, watching it run, or using its report. Use to pick the tier, set the report format, handle a stalled agent, and check cited lines before a claim enters a reply, doc or decision."
---
## Before spawning

- Pick the tier with `pick-model`.
- Before a long multi-agent run, show the remaining steps with their cost and a cheaper option, and wait.

## Brief

- State the user's goal in their words, the question or task, and the files to read; the agent file owns its report format: never restate it.
- List the rulings already settled, each with its date or source, or write `none`: the agent judges and proposes inside them and raises one only as a contradiction it can cite.
- When briefing `Explore` or `general-purpose` for findings, ask for every claim with its `file:line` or `cmd→result`, tagged `observed` or `inferred`, and figures only from a command it ran.
- Ask for the whole report as the final message; a doc file only when the user asked for one, and you write it from the checked report.
- Long multi-layer run (audit, grading, scan): name a checkpoint path; the agent saves each finished layer's table there before the next and reads it first when it exists. A dead agent or a model change: start a fresh agent from the checkpoint.

## While it runs

- Make no tool calls on its scope (clock, status checks, re-reading its files) and spawn no overlapping agent; wait for the notification, doing only independent work.
- When the user asks for progress, check the files the agent writes, never the harness output transcript.
- On a notification, give one progress line unless a finding changes scope; report a scope change at once.
- On a question mid-run, give what is known plus what is pending.
- When all agents finish, reply once: never relay results one by one.
- When an agent stops at its tool-call cap, its report says what remains: route the remainder as a new task under the CLAUDE.md delegation threshold; never resume the capped agent.

## Using the report

- Findings (`Explore`, `researcher`, `thinker`, `reviewer`): before a claim enters a reply, doc or decision, open its cited line or rerun its command; a claim with neither is unverified: say so.
- Work (`implementer`): judge by the diff and your own test run, never its word: the report can miss a pre-existing or flaky failure.
- Missing, truncated or inconclusive report: a gap, never a pass; route the gap as a new task or report it.
