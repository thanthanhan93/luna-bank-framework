---
label: wayfinder:grilling
priority: 2
blocked-by: []
---
# Select stubs independently of logs

## Question

How should prep select and mark a stub independently when its paired session log is delayed by an open item or is not yet eligible, while retaining the existing extractor signal and source mapping?
Which part of the current log-stub unit pairing remains useful, if any?
Use [the map's settled input policy](map.md#notes); this ticket chooses the unit boundary, not a new age rule.

## Notes

- [Ticket 01 Resolution](01-log-item-eligibility.md#resolution-closed-2026-11-13) removes item delay and the `curated:` stamp: "mark" becomes the move to `log/archive/`. What remains is whether prep still pairs a log with its stub when both are eligible, and what happens when only one is.

## Resolution (closed 2026-11-13)

Prep pairs nothing: each eligible log and each eligible stub is its own unit, selected by its own age per [ticket 01](01-log-item-eligibility.md#resolution-closed-2026-11-13).
- Stub unit: the extractor reads its `signals:` as today's orphan stub unit does (`bin/feature/curate/sections.mjs:117,125-128`); a claim's source is the stub file and line.
- Noise: `stubNoise()` (`bin/entity/stub.mjs:73-79`) stays; a noise stub joins no batch and is archived with the run.
- Transcript liveness: the `liveTr` hold (`bin/entity/log-list.mjs:28-34`, `bin/feature/curate/prep.mjs:62-68`) goes; the 4-hour wait after the stub's last write replaces it.
- Removed by this: `pairUnits()`, the unit's `stub` field, a candidate pointing at its unit's stub (`bin/feature/curate/schema.mjs:33-34`), stub lookups in outcome lines (`bin/feature/curate/reports.mjs:48-50`).
- Kept: `cwd:` lookup for a stub-sourced claim (`bin/feature/curate/repo-grep.mjs:77-86`) and the transcript `L<n>` pointer (`agent-skills/user-invoked/curate/agents/curate-extractor.md:43`).

Evidence (bank `work/luna-bank-framework/log/`, 2026-11-13): of 827 stubs, 182 share a session with a log (89 with `signals:`) and 645 have no log (102 with `signals:`, 155 with `bank writes:`): a stub is mainly the only record of a session without a log, not an appendix to one.
Cost accepted: the extractor no longer sees a log's `Lessons:` next to its stub's tool errors; a duplicate claim from both files is grouped later by the writer and drafter (`curate-writer.md:26`, `curate-drafter.md:33`).
Source: user 2026-11-13 "2C ko ghép"; "1. bỏ" (drop `liveTr`).
Rejected: keep pairing (the unit waits on the younger file, against ticket 01); pair only when both are eligible (two paths, keeps `pairUnits()`).
