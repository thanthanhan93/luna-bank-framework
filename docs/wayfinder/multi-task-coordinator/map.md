# Wayfinder map: Multi-task coordinator

Label: `wayfinder:map` (local Markdown tracker).
Decision tickets live in `tickets/`.

## Destination

An independent specification, ready for implementation planning, for one coordinator session that orchestrates concurrent tasks across projects or without a project.
The specification covers tasks added while work is running, dependencies, conflicts, automation, and communication through one user-facing session.

## Notes

- Item: coordinator-wayfinding-map
- Design from the goal, not the current Luna architecture.
- Use pstack `poteto-mode` as reference and Orca to coordinate communicating sessions instead of nested subagent layers.
- Luna Bank must not depend on Orca UI; justify any framework extension rather than assuming one is necessary.
- The user approved four provisional implementation slices: one task end-to-end, multiple tasks, research and decision, and recovery and Orca integration.
- Slices are planning inputs, not commitments to PR boundaries; implementation is outside this map.
- A grilling ticket requires the user's participation; independent thinkers may advise but do not impersonate the user.
- In this auto-mode run, the user expressly delegated ticket choices to autonomous evaluation without intermediate involvement, so tickets 01 through 06 carry `## Resolution (proposed by auto mode)` pointers to [proposal.md](../../proposals/2026-11-11-multi-task-coordinator.md) (decision record: `$MEMORY_BANK/work/luna-bank-framework/docs/2026-11-11-coordinator-route-report.md#decision`).
- By content-derived ticket status, tickets 01 through 06 are resolved by autonomous choice (not user-approved and not pending decision), superseding their former `wayfinder:grilling` (HITL) labels under auto-mode delegation while preserving ticket 00 as the only user-settled baseline.
- Separate user assessment of [proposal.md](../../proposals/2026-11-11-multi-task-coordinator.md) is required before specification edits or implementation.
- Existing decisions are recorded in [Coordinator goal and operating boundaries](tickets/00-coordinator-goal-and-boundaries.md).

## Decisions so far

- [Coordinator goal and operating boundaries](tickets/00-coordinator-goal-and-boundaries.md): the user settled the goal, work categories, delegation boundaries, and proposal gates.

## Autonomous resolutions (awaiting separate user assessment of proposal)

- [Coordinator route proposal](../../proposals/2026-11-11-multi-task-coordinator.md): holds the autonomous auto-mode resolutions for tickets 01 through 06 (not user-approved), end-to-end cases, tradeoffs, factual probes, and provisional implementation slices.

## Specification (approved 2026-11-11)

- [Coordinator specification](../../spec/coordinator/README.md): the contract for goal standard, per-unit placement (coordinator runs small bounded operations itself, delegates the rest), playbooks, proposal gate, state, session port, conflicts, recovery. Approved by the user; lands in one merge with the proposal and map.
- Level-1 implementation plan: `$MEMORY_BANK/work/luna-bank-framework/docs/2026-11-11-multi-task-coordinator-plan.md`. Level-1 plan not yet approved.
- Probe results (4 of 7 run, 2026-11-11): [Live probe results](../../proposals/2026-11-11-multi-task-coordinator.md#live-probe-results-2026-11-11-orca-142255).

## Not yet specified

- User assessment of [proposal.md](../../proposals/2026-11-11-multi-task-coordinator.md) and [the coordinator spec](../../spec/coordinator/README.md) (tickets 01 through 06 are resolved by autonomous choice, not user-approved).
- Facts still unverified, each a slice 0 probe in the plan: worker marker and worker under its own auto-mode guard, idle push-wake, non-Orca wake, orchestration verbs on a headless `orca serve`, 5 to 10 concurrent sessions, concurrent state writes.
- Coordinator form (skill, CLI, both) and stored-state shape: open until the user approves the spec and slice 0 reports.

## Out of scope

- Implementation, production rollout, and automatic approval of merges.
