# Multi-task coordinator specification

Status: approved by the user on 2026-11-11. Spec, proposal and map land in one merge; the spec is not merged before the proposal.
Merged-tree note (2026-11-21): `agent-skills/orchestration/coordinator/` was deleted on `main` (replaced by `CLAUDE.md` pstack + Orca orchestration) and `orchestrate`, `orca-dispatch`, `pick-model`, `implementer-brief`, `pr`, `writing-plans`, and `delegate-to-subagent` were moved to `archive/agent-skills/orchestration/`; sections 7–10 record the backlog and Orca session-port contract.
Item: `coordinator-wayfinding-map`.
Map: [map.md](../../wayfinder/multi-task-coordinator/map.md).
User-settled baseline: [tickets/00-coordinator-goal-and-boundaries.md](../../wayfinder/multi-task-coordinator/tickets/00-coordinator-goal-and-boundaries.md).
Rationale, alternatives, probe record: [proposal.md](../../proposals/2026-11-11-multi-task-coordinator.md).
Overlap check against the bank: `$MEMORY_BANK/docs/reports/2026-11-11-coordinator-bank-overlap-report.md`.
This spec owns the contract; the proposal owns the why.

## 1. Purpose

One coordinator session takes requests from the user and runs the resulting tasks in parallel, across projects or with no project.
Tasks can be added while others run.
The user talks to the coordinator only, and settles each task's goal there.
The coordinator owns dependencies, conflicts and routing; workers own execution.
A task with no project is ad hoc: it runs and keeps no state (section 7).

**Form:** the coordinator is a skill under `agent-skills/orchestration/`; it is never CLI-only.
CLI commands may support it for the mechanical parts (sections 7, 9, 10), added from slice 2 when the slice 0 probe on concurrent writes justifies them.

**Independence:** the coordinator is a new system designed from its goal.
It does not edit `orchestrate` (auto mode included) or `orca-dispatch`.
It builds its playbooks on `orchestrate` (an execution worker runs `orchestrate` on one item, one PR) and reuses `pick-model`, `implementer-brief`, `pr` and `writing-plans`.
A narrower rule of those skills (one item, one session) holds inside one worker's task, not across the coordinator.

## 2. Terms

- **Request:** what the user asks the coordinator.
- **Task:** an independently trackable unit with its own finish condition, scope, dependencies and deliverable. One request yields one or more tasks. In a project a task is a backlog item (section 7).
- **Unit:** one activity inside a task, with one work kind.
- **Work kind:** `research and decision`, `execution` or `operations`. One task may hold units of several kinds.
- **Deliverable:** the artifact or state change the user asked for. An intermediate artifact is not the deliverable unless the user asked for it.
- **Worker:** a communicating session started by the coordinator for one unit (section 8).
- **Authority level:** `local` (reversible, inside the task's scope), `external write` (GitHub comment, API call, deletion, publish, shared system), or `user sign-off` (merge, anything beyond the goal).

## 3. Goal standard

A task starts only when four properties are written down:
1. **Finish condition:** a true/false state, an answer criterion, or an observable outcome.
2. **Deliverable form:** answer, report, proposal, PR or file edit, bank artifact, or operational effect.
3. **Scope:** project checkouts, bank scope, or `projectless`, plus write boundaries.
4. **Authority level.**

When 1, 2 or 3 is missing or ambiguous, the coordinator proposes an interpretation and asks the user to settle it before creating the task.
A user delegation to interpret (auto mode) lets the coordinator settle it; it never grants `user sign-off` actions.

## 4. Placement of a unit

Per unit, at run time; no work kind maps to a fixed placement.

**Coordinator runs it itself** when all hold:
- it is an operation: a read-only check, one bounded command, a bank or backlog command;
- it needs at most a few tool calls and its output is small or filterable;
- it writes nothing beyond the task's authority level.

**Another session runs it** when any holds:
- it needs more than a few tool calls, or reads large input (logs, many files);
- it edits a checkout;
- it is long-running or must run beside other units;
- it needs another CLI or model.

The authority level binds both placements equally.
An open technical choice is never decided by the coordinator itself: it goes to a research or thinker worker.

## 5. Playbooks

The coordinator picks and orders playbooks per unit; a task may skip, repeat or reorder them.

- **Research and decision:** gather facts; independent thinkers compare options; a proposal records the choice.
- **Execution:** a clear change goes straight to an executor; a change with an open technical choice needs an approved proposal first (section 6); verify and review the diff. An execution worker runs `orchestrate` on the task's item.
- **Operations:** run a bounded procedure with its authority check; report the observed state.

A task is closed only when its deliverable exists, not when a unit finishes.
Intermediate results update the task's item (section 7).

## 6. Proposal gate

A **clear change** has: a settled approach, identifiable target files, behaviour and checks, and compliance with `rules/CODING_STANDARDS.md`, `rules/DESIGN_STANDARDS.md`, `rules/HOOK_STANDARDS.md` and `docs/spec/`.
It needs no proposal, at any size.
A change with an open technical choice needs an approved proposal before execution.
A clear change that meets an unsettled choice mid-flight escalates to the proposal path and keeps its verified commits.

**Reuse:** before new research, search repo `docs/proposals/` and, for a repo that forbids docs, bank `docs/<project>/proposals/`.
Reuse a proposal that covers the same problem and constraints, is not `Superseded by:` and whose assumptions still hold, unless the user asked for fresh research.

**Approval:**
- Outside auto mode: the user approves.
- In auto mode: two independent thinkers review the proposal against the user's goal and the standards.
- When they cannot agree after one evidence check or revision, the task is `blocked on decision`: the coordinator records each side's reasoning and asks the user; unrelated tasks continue.
- Auto mode never approves a merge.

## 7. Coordination state

A task in a project is a backlog item; the coordinator keeps no task store of its own.
The item format, link and status are owned by `protocol/backlog.md` and the glossary entry "Item status"; this section cites them and does not restate them.

**Creating and assigning:**
1. The coordinator follows the backlog creation rule (`protocol/backlog.md`): an item exists when the goal must outlive the session or the task ends in a PR the session will not see merged. An operation the coordinator runs itself, or an answer it returns in its own session, needs none.
2. For a task given to a worker, the coordinator runs `bank backlog add`, creates the worktree under `.worktrees/<branch>`, runs `bank backlog claim <id> --branch <branch> --checkout .worktrees/<branch>` (or inside it), starts the worker on that worktree with `bank backlog show <id>` in the brief, and moves the item to `running` (`bank backlog status <id> running --dispatch <id>`).
3. A request that yields several tasks may use a parent item (`Parent:`); a single-task request needs none.

**What the item holds:**

| Task concern | Held by |
|---|---|
| finish condition, deliverable | `Intent:` |
| actions toward it | `Todo:` (via `backlog todo`) |
| dependencies | `Parent:`, `waits-on:` (`status: todo`) |
| proposal path, settled-goal link | `Plan:`, `## Notes` |
| branch, worktree | the item link and its worktree |
| status, assignee, dispatch, comments | frontmatter `status:`, `assignee:`, `dispatch:` and `## Comments` (`protocol/backlog.md`) |

**What the backlog does not hold, and where it goes** (updated by `docs/proposals/2026-11-21-backlog-status-lanes-proposal.md`):
- **Runtime handle details** (worker handle, run, terminal, retry token): held by the runtime; the item records `dispatch:` when moving to `running` (`backlog status <id> running --dispatch <id>`). The coordinator still starts each worker with `--task-title "<project>/<id>"` and `--worktree branch:<branch>` so recovery can fall back to `run-list`, `task-list --run` and `worker-list --run`.
- **Authority level and priority:** lines in the item's `## Notes`: `Authority: <local|external write|user sign-off>` (absent means `local`) and `Priority: <n>` (absent means last).
- **Approval:** while pending, `bank backlog status <id> blocked --comment "Approve <proposal path>: ..."` (glossary "Item status"); once settled, `Approval: <user|thinkers>` in `## Notes`.
- `/handoff` overwrites `## Notes` (`protocol/handoff.md`): after a handoff the coordinator rewrites its lines.

**Ad hoc tasks:** a task with no project has no item, no claim and no stored state.
The coordinator runs it and returns the result; after a restart it is not rebuilt.

## 8. Session port

The coordinator talks to workers only through this port.
Research, review, planning and execution workers use the same port.
The coordinator starts each worker as a session, never as a subagent of a subagent.
A worker may use its own subagents under its session's rules; the coordinator does not count on them.

**A subagent must not spawn a subagent.**
The block is a before-tool guard that refuses the `Agent` tool for a calling subagent and does not fire for a worker's own top-level session.
Its key differs per CLI:
- Claude Code: the hook input carries `agent_id` in subagents only (`docs/spec/memory/guards.md:51`).
- opencode: the adapter also sends `agent_id` for a dispatched top-level worker (`adapters/opencode/bank.js:27,70,75`), so `agent_id` alone would block that worker's own `Agent` calls.
- pi: no marker is sent (`docs/spec/memory/guards.md:80`).

The per-CLI key: Claude `agent_id`; opencode `agent_id` unless the event carries `top_level_worker: true` (sent by the adapter for a dispatched top-level session); pi has no marker, so the guard is unenforced there.
The guard is `no-nested-subagent` under `protocol/guard.md` (bank `guards/global/`), written test first.

| Port verb | Meaning | Orca 1.4.255 verb | Verified |
|---|---|---|---|
| `start(spec, workspace, agent, model?)` | start one worker for one unit | `orchestration worker-start --spec-file - --worktree <selector> --agent <id>` | yes |
| `send(handle, message)` | steer a running worker | `orchestration send --to dispatch:<id>` | yes (headless, probe 8) |
| `ask` (worker side) / `reply` | worker pauses for the coordinator | `orchestration ask` / `reply --id <msg>` | yes, one round trip |
| `await(types, timeoutMs)` | block for `question`, `escalation`, `worker_done` | `orchestration check --run <id> --types ... --wait --timeout-ms` | yes |
| `read(handle)` | bounded output of a worker | `orchestration worker-read` | yes (headless, probe 8) |
| `stop(handle)` / `release(handle)` | fence a stalled worker / free a settled one | `worker-stop` / `worker-release` | yes |
| retry | replay a mutation after an unknown result | `--retry-request <id>` | no |

Rules:
- Orca UI is not a dependency: the port uses CLI verbs only. `orca serve` with `ORCA_SERVE_RUNTIME=orcad` started without the UI; the verbs `start`, `check`, `read`, `send`, `stop`, `release` ran against it (probe 8); `ask`/`reply` and retry did not.
- Model ids come from the pick-model policy. Observed once: `--model claude-haiku-5-5` made the worker report a model error and end with an `escalation`, dispatch left open. Treat `escalation` as a first-class event and `stop` the dispatch.
- Results come back by pointer: one `worker_done` batch was 566 bytes (observed once; no general bound is established); full output is read with `read`, never inlined.
- The coordinator creates the worktree under `.worktrees/<branch>`, claims the item from inside it (section 7) and passes the worktree as an existing selector. `--worktree new-child` places the worktree at `<checkout>/<name>`, outside `.worktrees/`, with no `.claim` (observed).
- Another runtime may implement the port if it keeps `ask`/`reply` and a wake or bounded wait. One-shot `claude -p` has no mid-run `ask`/`reply` and is not an equivalent.

## 9. Concurrency and conflicts

Before dispatching or resuming a unit, check four axes against active work:
1. declared dependencies (`Parent:`, `waits-on:`);
2. overlapping branch, worktree, bank file or shared doc (read from open items and their links);
3. the same external target (PR, API, shared system);
4. runtime concurrency or rate limits.

- Independent units run at once; conflicting units queue behind the owner or take an isolated branch and worktree, one writer per branch.
- A new task enters the same checks and starts, or queues, without interrupting unrelated work.
- Changing priority reorders the queue; it preempts a running unit only for a contended resource.
- Stopping a task fences its worker and keeps its target reserved until the fence is confirmed.
- No fixed wave size and no unconditional merge train. A cap or serial integration applies only when axis 3 or 4 shows contention. Before reporting a PR merge-ready, compare the review verdict's patch id with the current head.
- Merge stays an explicit user decision.

## 10. Recovery

On resume or a silent worker, before any retry:
1. read the open items (`bank backlog list`; explicit `status:` and `[drift: ...]`), then the runtime state (`worker-show`, pending mail);
2. inspect commits, `git status`, diffs, branch heads, PR and external state; never reset or discard dirty edits;
3. `stop` the ambiguous worker and confirm the fence; without a confirmed fence, do not retry on the same target;
4. classify: finished (verify, do not rerun), waiting on a question (reply), safely retryable (fence confirmed, edits accounted for), or ambiguous side effects (stop and ask the user with the inspected state).

An ad hoc task (section 7) has no item: it is not rebuilt, and the coordinator asks the user whether to run it again.

## 11. Open facts and fallbacks

Each fact is a requirement with a fallback; probe 1, 2 (payload), 4 and 7 (server starts) are recorded in [proposal.md](../../proposals/2026-11-11-multi-task-coordinator.md#live-probe-results-2026-11-11-orca-142255).

| Fact | Status | If it fails |
|---|---|---|
| Worker ask/reply under user guards | confirmed (one round trip) | adjust the worker contract |
| Worker marker across CLIs, and a worker running under its own auto-mode guard | Claude worker: no Luna marker in its env; the auto-mode guard fires in it (probe 3). Other CLIs: unverified | limit worker roles to verified CLIs |
| Idle interactive coordinator push-wake | unverified (a mid-turn message was seen) | use `check --wait` plus disk pointers |
| Non-Orca coordinator wake | unverified | `check --wait` as a bounded wait |
| `orca serve` orchestration verbs without the app | `start`, `await`, `read`, `send`, `stop`, `release` confirmed on a headless server beside the app (probe 8); a host with no app installed, `ask`/`reply` and retry unverified | document the boundary; other runtime adapter |
| 5 to 10 concurrent sessions | 6 concurrent workers confirmed, no refusal (probe 10); 10 and long tasks unverified | configurable default cap |
| Concurrent item writes: claims use an atomic `linkSync`; item mutations and `closeItem()` use `withItemLock()`; `syncBacklog` cache writes without a lock (`bin/entity/backlog.mjs`, `bin/feature/backlog-sync.mjs`) | `add` and `claim` confirmed race-safe; `sync` loses at most a cache update (probe 9) | lock the sync cache only if a probe shows harm |
| Fields the backlog lacks: authority level and priority across items (approval moved to `status: blocked`) | decided: `Authority:`, `Priority:` and `Approval:` lines in `## Notes`, pending approval via `backlog status <id> blocked --comment ...` (section 7); earlier probe 14 used the retired `(blocked:` line, `Authority:`/`Priority:` not exercised | optional header fields in `protocol/backlog.md` after a consumer check |
| How an item id maps to its runtime dispatch | decided: `dispatch:` frontmatter written on `backlog status <id> running --dispatch <id>`, with fallback to runtime lookup by task title and workspace path (section 7); lookup verbs after release and recovery from a lost session confirmed (probes 14, 16); fence of a live dispatch not yet run | runtime lookup by `--task-title` and `--worktree branch:<branch>` when `dispatch:` is missing or stale |
| A worker session can spawn a subagent | confirmed (probe 11: a worker started a `general-purpose` subagent) | n/a |
| A subagent's own `Agent` call is refused or reaches the guard | not refused without a guard (probe 11); refused with `no-nested-subagent` installed, on Claude Code (probe 12) | the guard in section 8 is the only block; opencode live smoke and pi (unenforced) remain |
| The nested-spawn guard has a per-CLI key | Claude: `agent_id` in subagents only; opencode: `agent_id` also on a dispatched worker; pi: no marker | opencode: a marker that tells a real child from a dispatched worker (an adapter change, checked against `docs/spec/memory/adapters.md`); pi: limit pi workers to roles that need no subagent, or leave it unenforced and say so |

## 12. Authority

- No merge, deletion, force push, publish or external-system write without authority in the goal or a dedicated user confirmation.
- Auto mode delegates execution toward the goal and an item-branch PR; nothing more.
- The coordinator may improve routing from observed cases; it adds no speculative rule (ticket 00).

## 13. Out of scope

Implementation, rollout, automatic merge approval, a fixed workflow for every task, a fixed wave size.
Edits to `orchestrate`, `auto-mode` and `orca-dispatch` (section 1: the coordinator is independent of them).
