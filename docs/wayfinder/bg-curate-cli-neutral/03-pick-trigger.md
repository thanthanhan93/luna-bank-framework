---
label: wayfinder:grilling
priority: 3
blocked-by: []
---
# Pick the trigger

## Question

What starts a background run: session start in all three CLIs plus the manual command, session end, turn end, or launchd/cron?

## Recommendation (pending user answer)

Recommended 2026-11-08; not resolved until the user answers in grilling. Two thinkers (sonnet, opus) agreed; see `## Decision update (round 2)` in the bank report `work/luna-bank-framework/docs/2026-11-08-background-curate-cli-neutral-report.md`. The user can still override it.

Session start in all three CLIs, plus manual `bank curate --bg`. No cron, session end or turn end. opencode spawns behind its own per-session Set. The next SessionStart reports ready, skipped with a reason, or failed.
