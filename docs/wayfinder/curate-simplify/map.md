---
label: wayfinder:map
---
# Map: simplify the curate flow

## Destination

An approved design for a smaller, controllable curate flow that preserves the link between processed logs and bank outcomes, prevents overwriting changed targets when staged runs stack, and bounds automatic spending.
The design names each remaining step and check, its single owner, and the checks and retry paths to remove.
Implementation belongs outside this map.

## Notes

- Goal (user 2026-11-13): simplify a flow with too much logic that is hard to control.
- Settled input policy: [ticket 01 Resolution](01-log-item-eligibility.md#resolution-closed-2026-11-13) (log and stub eligible 4 hours after own last update, no item status; curated files move to read-only `log/archive/`). It replaces the item-based policy in session log `work/luna-bank-framework/log/2026-11-13-1248-curate-simplify-decisions.md`.
- Current behavior and integrity failures: `docs/map.md` Curate flow; `docs/spec/memory/curator.md`; backlog `work/luna-bank-framework/backlog/fix-curate-integrity.md` Notes; log `work/luna-bank-framework/log/2026-11-13-0722-curate-integrity-smoke.md`.
- A stacked ready run can share a note or rule target with another run even though prep holds their log files separately (`bin/feature/curate/prep.mjs:45-55`, `bin/feature/curate/apply.mjs:18-94`).
- Skills to consult: `grilling`, `domain-modeling`; `check-cases-before-narrowing` before excluding another input class.
- Tracker: local Markdown in this folder; one file per ticket, with `blocked-by` and `priority` in frontmatter. A ticket is resolved by a `## Resolution` section.
- Item: simplify-curate-flow-map

## Decisions so far

- [01](01-log-item-eligibility.md): no item governs a log; every log and stub waits 4 hours, then curate archives it read-only.
- [02](02-independent-stub-selection.md): no log-stub pairing; each file is its own unit; the `liveTr` hold goes.
- [03](03-staged-target-conflicts.md): one ready run at a time; a changed target drops that outcome and its source files stay in `log/`.
- [04](04-check-ownership.md): files freeze in `log/curating/` during a run; repair, verify, one retry per role, verify; commit archives a file once every outcome of it has a result in `apply.json`.

## Design handoff

[Handoff](handoff.md): remaining flow, check owners, failure recovery, archive proof and implementation slices.
The linked ticket resolutions own the decisions.

## Out of scope

- Implementing the design or changing production code on this map.
- Changing extractor/drafter prompts, role model selection, timeout and ready-run cap; keep the existing integrity item responsible for its live smoke and PR.
- Changing whether knowledge notes require user acceptance or whether rule and skill drafts do.
