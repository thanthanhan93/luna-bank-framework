---
label: wayfinder:grilling
priority: 4
blocked-by: []
---
# Ready runs that wait for review

## Question

When a run is ready and the user does not review it for days, does it expire after 7 days and rerun, wait with no expiry, or let a second run take the newer logs?

## Recommendation (pending user answer)

Recommended 2026-11-08; not resolved until the user answers in grilling. Two thinkers (sonnet, opus) agreed; see `## Decision update (round 2)` in the bank report `work/luna-bank-framework/docs/2026-11-08-background-curate-cli-neutral-report.md`. The user can still override it.

No time expiry. A ready run waits for review, and the gate refuses new runs meanwhile, so runs never pile up. At review, units whose target changed since the run started are dropped and released. SessionStart nags with the run age. The 30-day prune stays for reviewed and failed runs.

## Resolution

User 2026-11-08: "Tôi chỉ duyệt khi tôi muốn đó là điều chắc chắn".
- A ready run has no time expiry: it waits until the user reviews it.
- While it waits, the gate starts no new run.
- At review, units whose target changed since the run started are dropped and released.
