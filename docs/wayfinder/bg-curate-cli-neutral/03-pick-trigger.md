---
label: wayfinder:grilling
priority: 3
blocked-by: []
---
# Pick the trigger

## Question

What starts a background run: session start in all three CLIs plus the manual command, session end, turn end, or launchd/cron?

## Resolution

User 2026-11-08: "Tôi đồng ý các điểm trên còn lại cho thinker vào. Ý là 2 điểm về curate và user duyệt". The user delegated this point to the thinkers, so the two thinkers' agreed pick stands. Two thinkers (sonnet, opus) agreed; see `## Decision update (round 2)` in the bank report `work/luna-bank-framework/docs/2026-11-08-background-curate-cli-neutral-report.md`. The user can still override it.

Session start in all three CLIs, plus manual `bank curate --bg`. No cron, session end or turn end. opencode spawns behind its own per-session Set. The next SessionStart reports ready, skipped with a reason, or failed.
