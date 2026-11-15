# Multi-task coordinator implementation plan (level 1)

> Run under /orchestrate after the user approves the spec. No code before approval.

**Goal:** one coordinator session runs concurrent tasks across projects or with no project, as specified.

**Spec:** `docs/spec/coordinator/README.md` in worktree `.worktrees/coordinator-map-1111` (branch `coordinator-map-1111`, uncommitted).
Rationale and probe record: `docs/proposals/2026-11-11-multi-task-coordinator.md` (same worktree).

Delivery: one PR per slice

## Rules

- No Orca UI dependency: the port calls CLI verbs only (spec 8; slices: all).
- Coordinator creates each worktree under `.worktrees/<branch>` and passes it as an existing selector (spec 8; slices: 1, 2, 4).
- No fixed wave size, no unconditional merge train (spec 9; slices: 2).
- Merge is never automatic, in or out of auto mode (spec 12; slices: all).
- A project task is a backlog item created and claimed by the coordinator; a task with no project is ad hoc and keeps no state (spec 7; slices: 1, 2, 4).
- No edit to `orchestrate`, `auto-mode` or `orca-dispatch`: the coordinator is independent and builds playbooks on `orchestrate` (spec 1; slices: all).
- Model ids come from the pick-model policy, never hard-coded in the port (spec 8; slices: 1).
- Before editing code read `rules/CODING_STANDARDS.md`; before editing a product prompt read `rules/DESIGN_STANDARDS.md`; before editing hooks or adapters read `rules/HOOK_STANDARDS.md` (repo `CLAUDE.md`; slices: all).

## Slices

0. Probe the unverified facts - true after merge: each fact in spec 11 marked `unverified` is a proposal line with its recorded command output, or is marked not reachable.
   Spec: docs/spec/coordinator/README.md section 11
   Estimate: 7 tasks (one probe per fact: worker marker and worker under its own auto-mode guard, idle push-wake, non-Orca wake, `orca serve` orchestration verbs without the app, 5 to 10 concurrent sessions, concurrent state writes, a subagent's own `Agent` call with the guard installed)
   Blocked by: none

1. One task end to end - true after merge: a request with a settled goal runs as one task, each unit placed by the spec 4 rule: a small bounded operation runs in the coordinator, any other unit runs in one worker through the session port; the result is verified, with no nested subagents.
   Spec: docs/spec/coordinator/README.md sections 3, 4, 5 (execution and operations), 8
   Estimate: 9 tasks (adds the placement decision for a unit, creating and claiming the item and starting the worker on its worktree, and the nested-spawn guard with its per-CLI key, spec 7 and 8)
   Blocked by: slice 0 (worker marker, auto-mode guard probe)

2. Multiple tasks - true after merge: tasks added mid-run are checked on the four conflict axes, read from open items and their links, and run, queue or isolate; one task stops while others continue; the fields the backlog lacks (authority level, priority across items, approval) and the item-to-dispatch map are settled.
   Spec: docs/spec/coordinator/README.md sections 7, 9
   Estimate: 7 tasks
   Blocked by: slice 1 (session port seam), slice 0 (concurrent state writes, rate limits)

3. Research and decision - true after merge: a unit of kind research and decision runs the proposal gate: reuse check, user approval or two-thinker review, deadlock handed to the user while other tasks continue.
   Spec: docs/spec/coordinator/README.md sections 5 (research and decision), 6
   Estimate: 5 tasks
   Blocked by: slice 1 (session port seam), slice 2 (task item seam, conflict check seam)

4. Recovery and headless boundary - true after merge: a restarted coordinator rebuilds its task set from open items and runtime state, and reconciles each worker before any retry, and the port's behaviour without Orca.app is documented from probe results.
   Spec: docs/spec/coordinator/README.md sections 10, 11
   Estimate: 6 tasks
   Blocked by: slice 2 (task item seam), slice 0 (`orca serve` verbs, non-Orca wake)

Order: 0, 1, 2, then 3 and 4 (both blocked by slice 2; independent of each other after it).

## Seams

| Name | Signature or shape | Produced by | Consumed by |
|-|-|-|-|
| session port | verbs `start`, `send`, `ask`/`reply`, `await`, `read`, `stop`/`release`, retry, as the spec 8 table | 1 | 2, 3, 4 |
| task item | a backlog item per `protocol/backlog.md` (Intent, Todo, Parent, Plan, Notes, link), plus the fields spec 11 marks open | 1 (create and claim), 2 (extra fields) | 3, 4 |
| conflict check | input: a task's scope and targets; output: `start` \| `queue(<owner>)` \| `isolate`, from the four spec 9 axes | 2 | 3, 4 |
| probe facts | one proposal line per spec 11 row, with source | 0 | 1, 2, 4 |

## Spec gaps found while planning

- **Port placement:** the user's four slices put "Orca integration" in slice 4, but slice 1 needs a working port. This plan has slice 1 produce the Orca-backed port and slice 4 own recovery and the headless boundary. The user may overrule.
- **Coordinator form:** settled by the user: a skill first, never CLI-only; supporting CLI commands from slice 2 if the concurrent-write probe justifies them (spec section 1).
- **Task store:** settled by the user: the backlog is the task store and the coordinator creates the item and assigns it to a worker; a task with no project is ad hoc and keeps no state. Open for slice 2: authority level, priority across items, approval, and the item-to-dispatch map (spec 11).
- **Independence:** settled by the user: the coordinator edits no existing orchestration skill. Slice 1 must not touch `orchestrate`, `auto-mode` or `orca-dispatch`.
- **Slice 1 size:** 9 tasks passes the flat-plan limit of 8. Level-2 planning of slice 1 splits it into two slice plans on the same seams (`writing-plans`, "Large plans").
