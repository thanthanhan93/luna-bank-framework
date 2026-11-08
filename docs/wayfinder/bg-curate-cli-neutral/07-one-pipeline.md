---
label: wayfinder:grilling
priority: 7
blocked-by: [02]
---
# One pipeline for in-session and background curate

## Question

Does in-session /curate run the same driver and agent contracts as the background run, and do the writer and drafter keep their tools?

## Recommendation (pending user answer)

Recommended 2026-11-08; not resolved until the user answers in grilling. Two thinkers (sonnet, opus) agreed; see `## Decision update (round 2)` in the bank report `work/luna-bank-framework/docs/2026-11-08-background-curate-cli-neutral-report.md`. The user can still override it.

One Node driver for both modes. In-session /curate runs it in the foreground or takes the ready run. The agent files keep their tools and stay the only role contract. The writer gains a staged mode (writes only under `<run>/`).
