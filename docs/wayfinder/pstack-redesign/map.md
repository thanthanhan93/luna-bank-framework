---
label: wayfinder:map
---
# Map: redesign and extend Luna from pstack

## Destination

The proposal `docs/proposals/2026-11-08-pstack-gap-import.md` carries a `## Redesign` section with many options, including every idea earlier rejected or parked.
Each option has goal-fit scores, a size, a fit cost and one small trial whose result would kill or keep it.
The user picks which options become backlog items; nothing is built on this map.

## Notes

- User goal (2026-11-08): "Tôi muốn lấy ý tưởng, redesign hoặc mở rộng Luna từ pstack, không chỉ sửa nhỏ" and "các ý tưởng reject hay park đều đáng xem xét, tôi muốn mở rộng proposal để có nhiều option".
- Rank by goal fit; never drop a design idea by "smaller change wins" or "open fact, so park" (user constraint, same session).
- Rubric, as goals: quality (fewer defects and wrong claims reach the user), attention (less user attention per finished task), learning compounds (lessons become checks), cost (tokens and wall-clock flat or lower), knowable (we can measure whether it worked).
- Research: [fan-out, prose and automation skills](research/01-fanout-skills.md), [playbooks, router, principle bodies](research/02-playbooks-principles.md); earlier reports in bank `work/luna-bank-framework/docs/2026-11-08-pstack-analysis-report.md`.
- Skills to consult: `redesign`, `grilling`, `domain-modeling`; `present-decisions` rule for option tables.
- Tracker: local markdown, this folder; one file per ticket; `blocked-by` and `priority` in frontmatter.
- Frontier is picked by `priority` (1 = first), not file number.
- Item: chore-pstack-gap-import-proposal

## Decisions so far

- [Read the unread pstack pieces](01-read-unread-pstack.md): all read in full; prompt-only markdown, Cursor-bound in places, no measured result anywhere.
- [Score every big idea by goal fit](02-score-options.md): 22 options ranked; top tracks are lessons become checks, verified ship, measured loops; each option has a kill trial.

## Not yet specified

- Order of the three tracks and which trials run first; depends on the user's picks.
- The numbers to compare before and after each chosen trial.

## Out of scope

- Building any option: each picked option becomes its own backlog item.
- Bank-data edits named in the proposal (`ready-to-merge-claim` patch-id line, CORRECTS for `subagent-stall-no-timeout.md`): wait for the user's order.
