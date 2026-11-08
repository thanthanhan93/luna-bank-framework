---
label: wayfinder:grilling
priority: 2
blocked-by: [01]
---
# Pick the runner

## Question

Which runner runs the background roles: `claude -p --bare` on 9router (agent files and tools reused, `--max-budget-usd`), a Node call straight to 9router (inputs inlined, JSON out), or claude now behind a runner seam with Node later?

## Recommendation (pending user answer)

Recommended 2026-11-08; not resolved until the user answers in grilling. Two thinkers (sonnet, opus) agreed; see `## Decision update (round 2)` in the bank report `work/luna-bank-framework/docs/2026-11-08-background-curate-cli-neutral-report.md`. The user can still override it.

`claude -p --bare` on 9router, behind a one-function runner seam. Ticket 01 verified that it runs detached and does not recurse. Node direct comes back only if Claude Code is not guaranteed, writes cannot be confined to `<run>/`, or a metered tool loop costs more than 2x inline and an inline replay passes.
