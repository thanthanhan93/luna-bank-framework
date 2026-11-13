# Curate simplification: design handoff

## Purpose and authority

This handoff turns the four settled ticket resolutions into an implementation boundary.
The resolutions own the decisions: [eligibility](01-log-item-eligibility.md#resolution-closed-2026-11-13), [independent units](02-independent-stub-selection.md#resolution-closed-2026-11-13), [target conflicts](03-staged-target-conflicts.md#resolution-closed-2026-11-13), and [check ownership](04-check-ownership.md#resolution-closed-2026-11-13).
Implementation is not part of this map.

## Remaining flow

1. **Gate:** retain the spending and concurrency bounds in [ticket 04](04-check-ownership.md#spending-bounds-kept); background work starts only when no run in any project awaits review, per [ticket 03](03-staged-target-conflicts.md#resolution-closed-2026-11-13).
2. **Prep:** select logs and stubs independently under the age rule in [ticket 01](01-log-item-eligibility.md#resolution-closed-2026-11-13), freeze selected files in `log/curating/`, and batch units as specified by [tickets 02 and 04](02-independent-stub-selection.md#resolution-closed-2026-11-13).
3. **Extract and validate:** extract claims from the units and validate their source and shape; grep fact claims and assemble writer and drafter inputs.
4. **Draft and verify:** run the writer and drafter, then follow [ticket 04's repair, per-role verify and retry sequence](04-check-ownership.md#role-output-repair-verify-one-retry).
A retry affects the failing role only; a continued failure fails the run rather than restarting unrelated roles within it.
5. **Review and apply:** preserve the existing approval boundary and apply the target-change rule in [ticket 03](03-staged-target-conflicts.md#resolution-closed-2026-11-13).
6. **Commit:** use [ticket 04's archive proof](04-check-ownership.md#archive-proof) to archive or return each source file, and commit the archive moves with bank writes.
Failed or abandoned runs return their frozen files as specified in [ticket 04](04-check-ownership.md#lifecycle-of-a-source-file).

## Check ownership

The detailed checks and their removal or downgrade are owned by [ticket 04](04-check-ownership.md#resolution-closed-2026-11-13); the table is an index, not a second definition.

| Owner | Responsibility | Authority |
|---|---|---|
| Gate | Spending bounds, lock and ready-run admission | [04](04-check-ownership.md#spending-bounds-kept), [03](03-staged-target-conflicts.md#resolution-closed-2026-11-13) |
| Prep | Eligibility, independent units, noise and freeze | [01](01-log-item-eligibility.md#resolution-closed-2026-11-13), [02](02-independent-stub-selection.md#resolution-closed-2026-11-13), [04](04-check-ownership.md#lifecycle-of-a-source-file) |
| Validate | Extracted candidate shape and source mapping | `docs/map.md`, curate flow |
| Repair | Deterministic role-output corrections | [04](04-check-ownership.md#role-output-repair-verify-one-retry) |
| Verify | Per-role shape, claim coverage and evidence; warnings | [04](04-check-ownership.md#what-verify-still-rejects-binfeaturecurateverifymjs) |
| Driver | Per-role retry and failed-run recovery | [04](04-check-ownership.md#role-output-repair-verify-one-retry) |
| Apply | Target-change decision and outcome results | [03](03-staged-target-conflicts.md#resolution-closed-2026-11-13), [04](04-check-ownership.md#archive-proof) |
| Commit | Source-file archive proof and bank commit | [04](04-check-ownership.md#archive-proof) |

Frozen input replaces source-change rejection, not target-change protection.
Partial apply is handled per source file by the archive proof: a dropped outcome returns its source files for reprocessing, while complete files can be archived.
The single-ready-run gate prevents stacked background ready runs; edits made outside that run still require apply's target check.
See [tickets 03](03-staged-target-conflicts.md#resolution-closed-2026-11-13) and [04](04-check-ownership.md#archive-proof).

## Implementation slices

These are boundaries for implementation planning, not independently deployable changes.
A slice must not land alone if it breaks the existing flow; combine dependent changes into an atomic PR or provide a tested transition.

1. **Source lifecycle and readers:** implement freeze, failure recovery and archive proof together with continued-session writes and readers of all three locations.
Update the conflicting log protocol and affected documentation in the same transition.
The lifecycle and proof are owned by [ticket 04](04-check-ownership.md#lifecycle-of-a-source-file); the protocol follow-ups are in [ticket 01](01-log-item-eligibility.md#resolution-closed-2026-11-13).
2. **Independent selection and source mapping:** replace pairing, item and liveness holds with the selection and source mapping in [tickets 01](01-log-item-eligibility.md#resolution-closed-2026-11-13) and [02](02-independent-stub-selection.md#resolution-closed-2026-11-13).
Coordinate the unit shape and noise handling with slice 1 and all consumers.
3. **Ready-run and target conflicts:** implement [ticket 03](03-staged-target-conflicts.md#resolution-closed-2026-11-13), including the review flow and results consumed by slice 1's archive proof.
Keep its separately tracked repeated-apply issue outside this handoff.
4. **Repair, verify and retry:** implement the role boundary, warnings and removals in [ticket 04](04-check-ownership.md#role-output-repair-verify-one-retry), including removal of checks made redundant by the frozen-input lifecycle in slice 1.
Check the suspected duplicate-target repair defect cited in that ticket rather than assuming it is confirmed.

## Implementation verification

Plan tests around file eligibility and independent sources, continued sessions and name collisions, failed or abandoned runs, archive proof with partial and dropped outcomes, outside target edits, per-role retry and warnings, and readers across all three locations.
Trace every consumer before removing or changing a unit field, stamp, file location or retry path.
Update the curate flow in `docs/map.md`, the curator spec and affected protocol and skill documentation as behavior changes.
Keep the separate integrity worktree and its live smoke ownership intact.
