# Multi-task coordinator route proposal

- Map: [map.md](../wayfinder/multi-task-coordinator/map.md).
- Authoritative user baseline: [00-coordinator-goal-and-boundaries.md](../wayfinder/multi-task-coordinator/tickets/00-coordinator-goal-and-boundaries.md).
- Decision record: `$MEMORY_BANK/docs/luna-bank-framework/reports/2026-11-11-coordinator-route-report.md#decision` (selected by two independent thinkers in auto mode).

## Scope and authority notice

This document records the autonomous auto-mode resolutions and design proposal drafted on 2026-11-11 for wayfinder tickets 01 through 06.
User-settled decisions exist only in [00-coordinator-goal-and-boundaries.md](../wayfinder/multi-task-coordinator/tickets/00-coordinator-goal-and-boundaries.md).
Because the user expressly delegated choices in this auto-mode run, tickets 01 through 06 carry `## Resolution (proposed by auto mode)` sections and are resolved by autonomous choice (not user-approved and not pending another ticket decision), while separate user assessment of this proposal is required before any specification or implementation work.
This run's autonomous resolution of the wayfinder tickets is distinct from the coordinator runtime contract specified below, which preserves Ticket 00 user gates outside auto mode and escalates deadlocks, merges, and unauthorized external writes to the user.

Consistent with the decision record, this proposal specifies a coordinator bounded by settled standards and a runtime-neutral communicating-session interface, using dynamic per-task routing and durable coordination state independent of any single project.
It intentionally does not mandate fixed wave sizes, an unconditional merge train, a concrete ledger path or schema, a specific worker environment marker, or a fallback runtime lacking live ask/reply.
Those mechanisms remain candidate options contingent on live validation.

The coordinator specification, which owned later user decisions that override this proposal, was removed by the owner on 2026-11-23; this proposal is now the only record, and the examples below are historical.
Examples: the backlog is the task store (ticket 05's "durable store" and "projectless state" were superseded by the removed spec), and the coordinator is independent of `orchestrate`, `auto-mode` and `orca-dispatch`.

## Ticket resolutions (proposed)

### Ticket 01: Goal and deliverable standard

Autonomous resolution for [01-goal-standard.md](../wayfinder/multi-task-coordinator/tickets/01-goal-standard.md).

#### Checkable goal and deliverable properties

A task is clear enough to coordinate when four properties can be checked before execution:
1. **Finish condition:** a verifiable true/false target state, an explicit answer criterion, or an observable operational outcome.
2. **Deliverable form:** the expected end output (an answer or research report, a decision proposal, a repo PR or file edit, a bank artifact, or an operational side effect) without forcing every request into a code PR.
3. **Scope and target boundary:** which project checkout(s), bank scope, or projectless context the task touches, plus explicit write boundaries.
4. **Authority level:** whether the action stays local and reversible, writes to external targets (GitHub PR comments, external APIs, shared systems, deletions), or requires explicit user sign-off (including merge approval).

#### Unknown goals and user confirmation

When the finish condition, deliverable form, or target scope is missing or ambiguous, the coordinator does not guess silently and begin execution.
Consistent with [00-coordinator-goal-and-boundaries.md](../wayfinder/multi-task-coordinator/tickets/00-coordinator-goal-and-boundaries.md), the coordinator proposes an interpretation (finish condition, deliverable form, and scope) and asks the user to confirm or settle it.
In interactive mode, the coordinator waits for user settlement before creating tasks or modifying targets.
In auto mode, the coordinator may research an unclear goal, but waits for the user to settle it unless the user has delegated interpretation and selection to the coordinator.
No interpretation grants authority for unauthorized external writes or merges.

#### Direct clear action vs delegated technical decisions

Consistent with [00-coordinator-goal-and-boundaries.md](../wayfinder/multi-task-coordinator/tickets/00-coordinator-goal-and-boundaries.md), the coordinator distinguishes already clear changes from open technical choices:
- **Clear changes:** when the target files, desired behavior, and verification criteria are already settled with no open design choice, an executor may carry out the change directly within agreed standards.
- **Open technical decisions:** when multiple viable technical approaches, interfaces, or architectural tradeoffs exist, the coordinator delegates exploration, design, and planning to researchers, thinkers, and planners rather than deciding open technical approaches itself.

#### Projectless outputs and external-write authority

Projectless tasks (such as cross-repo audits, global knowledge research, general Q&A, or operational checks outside a git checkout) are first-class tasks.
Today `bin/infra/git.mjs` returns an empty project outside a git repository and `bin/feature/backlog.mjs` rejects commands without a valid project.
Under this proposal, a task's coordination record and deliverable contract must never require a git checkout or a project-scoped `backlog` item when the work has no project.
Deliverables for projectless work may be an in-session answer, a global bank artifact, or a standalone output path agreed in the goal.

No external or irreversible write (such as merging a PR, deleting shared data, force-pushing, publishing externally, or mutating external systems) may occur without explicit authority in the goal or a dedicated user confirmation.
Invoking auto mode delegates execution toward the agreed goal and opening a PR on an item branch, as noted in `agent-skills/orchestration/auto-mode/SKILL.md`.
Auto mode never grants merge approval (`map.md`, `agent-skills/orchestration/auto-mode/SKILL.md`).

### Ticket 02: Work units and playbook routing

Autonomous resolution for [02-work-units-playbooks.md](../wayfinder/multi-task-coordinator/tickets/02-work-units-playbooks.md).

#### Request, task, work kind, and deliverable model

The coordinator separates four concepts so intermediate steps are never mistaken for completion:
- **Request:** the user's stated ask or top-level intent submitted to the single coordinator session.
- **Task:** an independently trackable unit of work with its own finish condition, target scope, dependencies, and deliverable contract; one request may decompose into one or many tasks, and new tasks can be added mid-run.
- **Work kind:** the operational nature of each activity inside a task, using the three settled categories in [00-coordinator-goal-and-boundaries.md](../wayfinder/multi-task-coordinator/tickets/00-coordinator-goal-and-boundaries.md): `research and decision`, `execution`, and `operations`.
- **Deliverable:** the requested end artifact or state change promised to the user for the request or task.

#### Dynamic playbook routing and mixed deliverables

A single request or task may require more than one work kind (for example, researching an API before implementing a fix, or executing a change followed by an operational verification).
Rather than forcing every task through one rigid pipeline (such as the fixed stages of `pstack` `poteto-mode` or `agent-skills/orchestration/orchestrate/SKILL.md`'s single-PR assumption), the coordinator selects and sequences playbooks per work unit at run time within agreed standards:
- **Research and decision playbook:** fact gathering, independent thinker comparison, proposal drafting, and proposal review/approval before execution when open technical choices exist.
- **Execution playbook:** direct clear edits for simple settled changes, or planned implementation, verification, and diff review for complex changes.
- **Operations playbook:** stateful checks, diagnostics, syncs, cleanups, or bounded operational procedures with explicit authority checks.

#### Preventing intermediate-result conflation

To avoid closing a request when only an intermediate step finishes, every task tracks its **final deliverable contract** separately from **current active activities and unfinished deliverables**.
An intermediate artifact (such as a research report, a design proposal, an implementation plan, or a passing unit test on a subtask) updates the task's finished-work record but satisfies the request only when the request's requested deliverable itself is that artifact.
When deliverables remain unfinished, the coordinator chooses the next action dynamically according to dependencies, verification results, proposal gates, and authority without imposing fixed sequential stages.

### Ticket 03: Concurrent work and conflicts

Autonomous resolution for [03-parallel-conflicts.md](../wayfinder/multi-task-coordinator/tickets/03-parallel-conflicts.md).

#### Dependency and conflict detection

Before dispatching or resuming a task, the coordinator checks four dependency and conflict axes across active work (both project-bound and projectless):
1. **Explicit task dependencies:** `Parent:` or `Blocked by` relations declared on the request or tasks.
2. **Workspace and file overlap:** tasks targeting the same repository, branch, worktree, bank file, or shared edited surface (such as shared `$MEMORY_BANK/knowledge/` or `$MEMORY_BANK/rules/` files or concurrently edited repo docs).
3. **External target contention:** tasks targeting the same external resource, remote environment, PR, or global singleton state.
4. **Shared runtime caps:** account concurrency or model rate limits across active worker sessions.

#### Conflict-aware concurrency without rigid waves

Independent tasks (across different projects, disjoint files/worktrees, or projectless scopes with no shared target) run concurrently without waiting for unrelated work.
Tasks that conflict on a branch, file set, or external target are serialized or assigned isolated workspaces (such as separate branches and worktrees per independent item, keeping single-writer ownership per branch).
This proposal deliberately avoids mandating fixed wave sizes (such as 3-5 items) or an unconditional universal merge train.
Wave limits or serialized integration steps (such as merging `origin/main` into the next branch and resolving integration conflicts in sequence) are applied dynamically only when shared target contention or observed rate limits require them.

#### Mid-run additions, reprioritization, and stopping work

Because the coordinator manages a dynamic task graph rather than a static batch:
- **Mid-run task intake:** new user requests or newly discovered subtasks enter the coordinator's task set, get checked against active targets for conflicts, and either start immediately (if unblocked and conflict-free) or queue behind conflicting owners.
- **Reprioritization:** changing a task's priority reorders queued work and allocation of concurrency slots without interrupting already running unrelated workers unless preemption is explicitly needed for a shared resource.
- **Stopping or cancelling:** stop or fence the affected worker while unrelated work continues.
Keep its target reserved until the worker is confirmed stopped or fenced; preserve item ownership separately under ADR 0039.

#### Writes to external targets

Any write to a shared or external target requires single-writer ownership (or explicit lock/serialization) plus the Ticket 01 authority check.
For code PRs targeting a shared base branch, integration readiness checks should verify verdict freshness against the current patch or head (for example via `git patch-id` comparison as noted in `docs/proposals/2026-11-08-pstack-gap-import.md`) before reporting merge-ready, while leaving merge execution gated on explicit user approval.

### Ticket 04: Proposal and approval gates

Autonomous resolution for [04-proposal-gates.md](../wayfinder/multi-task-coordinator/tickets/04-proposal-gates.md).

#### Clear change vs open technical choice

The need for a proposal depends on whether an approach remains open, independently of the planning tier used to execute a settled change:
- A task qualifies as a **clear change** (no formal proposal needed) when all hold: (1) its technical approach is already settled with no open design choice, (2) target surfaces, expected behavior, and verification checks are identifiable from existing files or settled decisions, and (3) the change complies with applicable established standards (`rules/CODING_STANDARDS.md`, `rules/DESIGN_STANDARDS.md`, `rules/HOOK_STANDARDS.md`, `docs/spec/`) and existing authority boundaries.
- Complex work that still requires selecting or designing an open technical approach needs an approved proposal before execution begins, whereas an already-settled change across multiple files or a settled contract update can proceed directly under applicable standards without requiring a redundant proposal.
- If a clear change encounters an unexpected design choice or unsettled contract boundary mid-flight, it escalates to the proposal path while preserving completed verified commits.

#### Proposal reuse check

Before initiating new research or drafting a new proposal for complex work, the coordinator searches existing approved proposals (`docs/proposals/` and `$MEMORY_BANK/work/<project>/docs/`).
An existing approved proposal may be reused when:
1. It covers the same problem boundary and constraints.
2. It is not marked `Superseded by:` (`docs/adr/0039-work-layer-derived-states.md`) and its underlying code/spec assumptions still hold.
3. The user has not requested fresh research and a new decision.

#### Approval routing and auto-mode deadlock escalation

Approval follows the exact boundaries settled in [00-coordinator-goal-and-boundaries.md](../wayfinder/multi-task-coordinator/tickets/00-coordinator-goal-and-boundaries.md):
- **Outside auto mode:** the user reviews and approves the proposal before execution starts.
- **Inside auto mode:** two independent thinkers review the proposal against the user's settled goal and standards.
If their conclusions differ, the coordinator seeks evidence or a revision; an unresolved disagreement that prevents settlement is a deadlock.
- **Auto-mode deadlocks:** if the coordinator and thinkers cannot settle a proposal (for example, thinkers identify unresolved defects/contradictions or maintain incompatible approaches that cannot be resolved by evidence checks), auto mode does NOT break ties internally (changing current `agent-skills/orchestration/auto-mode/SKILL.md`).
Instead, the coordinator marks that task blocked on decision, records the disagreement clearly with each side's reasoning, and escalates that task to the user to decide while unrelated tasks continue running.
- **Merge boundary:** neither thinker review nor auto mode ever approves merging a PR; merge remains an explicit user decision.

### Ticket 05: Coordination state and recovery

Autonomous resolution for [05-state-recovery.md](../wayfinder/multi-task-coordinator/tickets/05-state-recovery.md).

#### Required durable state across projects and projectless work

To survive coordinator restarts, context compaction, or worker drops without losing decisions or confusing concurrent tasks, the coordinator must retain durable coordination state outside ephemeral conversation memory:
- **Request and task registry:** task id, parent request id, project scope (or explicit `projectless` marker), work kind, deliverable contract, priority, dependencies, and status.
- **Decision and gate records:** links to settled user goals, proposal paths, approval status (user-approved vs thinker-reviewed vs deadlocked), and active rulings so restarts do not re-open settled decisions.
- **Target and ownership bindings:** assigned branches, worktrees, or external target locks, kept conceptually separate from worker liveness (following the ownership principle in `docs/adr/0039-work-layer-derived-states.md`).
- **Worker dispatch bindings:** active worker handle/dispatch id, runtime adapter type, and idempotency/request token for each in-flight unit.

Storage location and concrete schema (such as a bank coordination directory, an extension of work docs, or a lightweight structured store) are NOT mandated here because `bin/feature/backlog.mjs` currently fails on projectless tasks and `bin/feature/backlog-sync.mjs` uses unlocked last-writer-wins writes.
Storage design is contingent on live validation of multi-session contention and projectless workflows.

#### Reconciling unknown worker state before retry

When a coordinator resumes or detects a stopped/unresponsive worker, it must reconcile actual state before retrying so it never spawns duplicate workers or repeats side effects:
1. **Inspect runtime state:** query the session runtime (if still reachable) for live status, pending questions, or buffered output.
2. **Preserve and inspect dirty changes:** inspect git commits, worktree `git status`, uncommitted diffs, branch heads, PR state, or external target state without ever discarding, resetting, or overwriting dirty workspace edits.
3. **Confirm fence before same-target retry:** fence/stop the ambiguous worker session and verify the stop/fence succeeded; retrying on the same workspace or target is prohibited whenever worker stop/fence cannot be confirmed.
4. **Cause-aware retry or escalate:** classify the reconciled state as completed (advance to verification), waiting on question (surface or reply), safely retryable (only when fence is confirmed, dirty edits are preserved/accounted for, and cause-based retry limit allows), or ambiguous/conflicted external or target side effects (stop retrying and escalate to the user with the inspected state).

### Ticket 06: Session integration boundary

Autonomous resolution for [06-session-integration.md](../wayfinder/multi-task-coordinator/tickets/06-session-integration.md).

#### Runtime-neutral communicating-session contract

The coordinator delegates to communicating sessions through an abstract interface rather than requiring nested subagent layers or UI-coupled terminal scraping.
Research, decision, review, planning, and execution roles use the same communication contract; their runtime placement remains flexible.
The coordinator retains task authority and workers can ask it questions without requiring `/auto-mode` inside the worker.
The Luna `tool-cap-block` guard imposes per-subagent tool caps independently of Claude Code's concurrent subagent limit.
The interface provides:
- `startWorker(spec, workspace, modelPolicy)` returning a `workerHandle` / `dispatchId`.
- `send(workerHandle, message)` for mid-run steering, revisions, or follow-up instructions.
- `ask` / `reply` bidirectional messaging so a worker can pause and request clarification from the coordinator (which answers from settled context or routes to the user) and resume cleanly.
- `awaitEvents()` supporting push-wake notifications where the runtime provides them, or bounded non-destructive event waiting where push-wake is unavailable.
- `readResult(workerHandle)` for bounded final/status output paired with independent verification against disk/git artifacts.
- `stop(workerHandle)` / `release(workerHandle)` for fencing stalled workers and cleaning up completed sessions.

The runtime port must leave room for other CLIs or runtimes that can satisfy communicating session semantics, while noting that runtimes lacking mid-run `ask`/`reply` (such as one-shot headless `claude -p`) cannot serve as a full equivalent fallback without altering the interaction model.

#### Orca orchestration evidence and unresolved gaps

CLI help for Orca 1.4.255 (`/Users/than.an/bank/docs/luna-bank-framework/reports/2026-11-11-coordinator-route-report.md`) documents a headless server (`orca serve`, `ORCA_SERVE_RUNTIME=orcad`) and Run/Task/Worker/Mailbox verbs (`orca orchestration worker-start`, `ask`, `reply`, `send`, `worker-read`, `gate-create`) without requiring Orca UI, though live execution of `orca serve` without Orca.app running remains unverified.
This differs from current `agent-skills/orchestration/orca-dispatch/SKILL.md`, which uses `orca terminal create`, `opencode --standalone`, and `tui-idle` screen reads.

Adopting Orca orchestration as the primary adapter depends on validating these integration gaps before spec lock-in:
1. **Non-Orca coordinator wake:** Orca push-wakes Orca-managed sessions (`caller.orcaSessionId`), whereas a non-Orca CLI coordinator receives no push-wake and would need `orca orchestration check --wait`.
2. **Worker context and guard compatibility:** current Luna Bank worker markers cover Claude `SubagentStart`, opencode `parentID` / `BANK_DISPATCH=1` (via `--standalone`), and pi `--pstack-depth`, while Codex has no bank adapter and `orca orchestration worker-start` sets no standardized Luna worker marker; additionally `$MEMORY_BANK/guards/global/auto-mode-override/check.mjs` keys on `echo auto-mode-on` without `agent_id`.
3. **Worker communication under guards:** whether `worker-start` delivers worker questions and replies under the intended task instructions and guard configuration.
4. **Workspace placement coordination:** whether `worker-start --worktree` conflicts with Luna's `.worktrees/` and `.claim` conventions.

## Representative end-to-end cases

1. **Clear direct change vs delegated open technical choice:**
   User asks in one request to fix a deterministic typo in a CLI help string (clear change, known `file:line`, settled standards) and design cross-project state persistence (open technical choice).
   Coordinator verifies both goals against Ticket 01, routes the typo directly to an executor to implement and verify without a proposal, and routes the state persistence task through Ticket 02/04 to researchers and thinkers for a proposal before any implementation.
2. **Mixed-deliverable multi-task request with mid-run addition and projectless work:**
   User asks for a projectless security audit of shared shell scripts plus two feature PRs in Repo A and Repo B, then adds a fourth urgent fix in Repo A while work runs.
   Coordinator keeps the projectless audit and Repo B feature running concurrently without requiring a backlog project for the audit; the new Repo A fix is checked against Repo A's active worktree/files, runs in its own branch/worktree if disjoint (or queues behind conflicting files), and each request stays open until its requested deliverable (audit report + open PRs) finishes.
3. **Auto-mode proposal review and deadlock escalation:**
   In auto mode, two thinkers review a complex proposal; they agree on Task X's proposal, which proceeds to execution, while on Task Y the coordinator and thinkers remain deadlocked over an API boundary tradeoff.
   Coordinator pauses Task Y, writes the opposing rationales, and escalates only Task Y's proposal to the user while Task X and other unrelated tasks continue uninterrupted.
4. **Coordinator restart and unknown worker reconciliation:**
   A coordinator session stops while three workers are mid-flight (one finished and pushed a commit, one stalled on an unanswered question, one crashed mid-edit).
   On resume, the coordinator reads durable coordination state, inspects runtime and git state without discarding dirty workspace edits, marks the finished worker for verification without re-running it, replies to the stalled worker's question, and for the crashed worker first confirms the prior session is fenced/stopped, preserves and inspects any dirty edits, retries only when fence confirmation succeeds and side effects are unambiguous, or escalates to the user otherwise.

## Deliverable and spec route

This run stops at this proposal, without specification edits or implementation.
The later destination of this wayfinder map is an implementation-ready specification (per [map.md](../wayfinder/multi-task-coordinator/map.md)), not implementation code.
Once the user assesses this proposal and the blocking probes below resolve, the route to implementation planning is:
1. User assesses [this proposal](2026-11-11-multi-task-coordinator.md) (tickets 01 through 06 are resolved by autonomous choice, not user-approved; user review confirms, revises, or overrides those choices before spec work starts).
2. Run the factual probes below to confirm or flip contingent choices (headless Orca execution, storage path, Orca `worker-start` mechanics, rate limits).
3. Author the target specification docs (defining the coordinator contract, work-unit model, durable state contract, and runtime session port) plus targeted updates to conflicting skills (`agent-skills/orchestration/orchestrate/SKILL.md`, `agent-skills/orchestration/auto-mode/SKILL.md`, `agent-skills/orchestration/orca-dispatch/SKILL.md`).
4. Enter implementation planning using the provisional slices only after spec approval.

## Viable alternatives and tradeoffs

| Decision area | Proposed route | Viable alternative | Tradeoff |
|---|---|---|---|
| Scheduling | Conflict-aware dynamic dispatch across projects and projectless tasks | Fixed 3-5 item waves and universal merge train | Dynamic dispatch avoids artificial pauses on unrelated work and matches Ticket 00 flexibility, at the cost of explicit conflict checks per intake. |
| Coordination state | Durable cross-project/projectless store (location/schema TBD after validation) | Extending `bin/feature/backlog.mjs` and `backlog-sync.mjs` directly | Keeping state independent avoids forcing projectless tasks into git-repo `backlog` rules, though final storage must still coexist cleanly with ADR 0039 item states. |
| Worker execution | Runtime-neutral communicating session port backed primarily by Orca `orchestration` | Terminal-only `orca-dispatch` (`tui-idle`) or in-session nested subagents or `claude -p` | Communicating sessions keep main context lean and support mid-run `ask`/`reply`, whereas nested subagents hit depth/20-agent/guard limits and `claude -p` lacks mid-turn `ask`/`reply`. |
| Auto-mode proposal resolution | Thinker review with user escalation on deadlock | Single reviewer + coordinator tie-breaking (current `auto-mode`) | Escalating deadlocks adds a pause on irreconcilable proposals, but honors Ticket 00 and prevents silent bad architecture choices. |

## Factual probes and flip conditions

Before locking the specification or writing implementation items, validate these seven unverified facts:

1. **Worker communication and guard compatibility:**
   Test an Orca worker's `ask` / `reply` and completion cycle under the intended worker instructions and guards, with the coordinator retaining auto-mode authority.
   *Flip condition:* if a guard prevents required worker communication, adjust the worker contract or use a runtime that preserves it before proceeding.
2. **Idle coordinator push-wake and `worker_done` payload size:**
   Measure whether Orca push-wakes an idle interactive Claude coordinator and confirm `worker_done` wake payloads stay bounded so 10+ tasks do not bloat coordinator context.
   *Flip condition:* if push-wake fails for interactive coordinators or payloads overflow context, require bounded event wait (`check --wait`) and disk-based summary pointers.
3. **Non-Orca coordinator wake and worker marker across CLIs:**
   Verify how non-Orca CLI coordinators await worker events cleanly and whether a CLI-neutral worker marker works across Claude, opencode (without requiring `--standalone`), pi, and Codex.
   *Flip condition:* if cross-CLI worker markers cannot be injected uniformly, restrict automated worker roles to verified CLIs per adapter tier.
4. **Worktree creation vs ADR 0039 claim ownership:**
   Probe `worker-start --worktree` interaction with Luna `.worktrees/` and `.claim` files to ensure no double worktree or orphaned claim occurs.
   *Flip condition:* if Orca-managed worktrees conflict with `.claim` derivation, require coordinator-created worktrees passed as existing selectors.
5. **Parallel session rate limits:**
   Observe account/model rate limits across 5 to 10 concurrent worker sessions.
   *Flip condition:* if rate limits degrade throughput above N sessions, introduce an adaptive default concurrency cap in config (still configurable, not a rigid wave).
6. **Cross-project and projectless state contention:**
   Verify whether a dedicated bank coordination store or per-run directory avoids `backlog-sync.json`-style lost updates under concurrent writes.
   *Flip condition:* if concurrent file writes race without locking, use atomic per-task files merged at read time or explicit atomic rename locking.
7. **Headless Orca server execution without Orca.app:**
   Test whether `orca serve` (`ORCA_SERVE_RUNTIME=orcad`) executes `orca orchestration` worker start, `ask`/`reply`, and `worker_done` round-trips cleanly when Orca.app UI is not running.
   *Flip condition:* if `orca serve` depends on Orca.app or drops orchestration capabilities headless, document the headless server boundary or require an alternative runtime adapter for UI-less environments.

## Live probe results (2026-11-11, Orca 1.4.255)

Run in this checkout with Orca.app running; probe run `run_5142f5fc9abd`; all probe workers made no edits.

| Probe | Result | Effect on route |
|---|---|---|
| 1 Worker ask/reply | Confirmed. Worker `ask` arrived as a `question` message; `orchestration reply` delivered the answer; worker finished with `worker_done` (`outcome: succeeded`). Worker ran in the repo with the user's hooks live. Not tested: a worker running its own `/auto-mode`, a Luna worker marker. | Contract holds; marker question stays open. |
| 1a Wait and fence | Confirmed. `orchestration check --run <id> --types question,escalation,worker_done --wait --timeout-ms N` returned on each event; `worker-stop` closed the errored worker's terminal; `worker-release` freed settled workers. Not tested: `send`, `worker-read`, `--retry-request`. | `await`, `stop`, `release` verified; `send`, `read`, retry stay unverified. |
| 1b Worker start errors | `--model claude-haiku-5-5` made the worker stop with an `escalation` ("Worker stopped on an error without reporting"), dispatch left open. Without `--model` it ran. | Port must surface `escalation` as a first-class event and let the coordinator `stop` the dispatch; model ids go through the pick-model policy, not hard-coded. |
| 2 Payload size | `worker_done` batch: 566 bytes. An `escalation` embeds the worker's last terminal output (about 1.5 KB). | Bounded for small results; the port reads full output by pointer (`worker-read`), never inline. Idle-coordinator push-wake not tested: only a mid-turn surfaced message was seen. |
| 4 Worktree placement | `--worktree new-child --name X --repo path:<checkout>` created `<checkout>/X` on branch `thanthanhan93/X`, outside `.worktrees/`, no `.claim`, no backlog item. Worker kept open. | Conflicts with the `.worktrees/<branch>` convention: coordinator creates the worktree and passes it as an existing selector (`--worktree path:...`). Flip condition of probe 4 applies. |
| 7 Headless server | `ORCA_SERVE_RUNTIME=orcad ORCA_USER_DATA_PATH=<tmp> orca serve --no-pairing --port 6791` started and reported `orca_server_ready` with a live terminal daemon, beside the running app (separate profile). Not tested: orchestration verbs against it, and a run with no app installed. | Server starts without the UI; verbs unverified. |
| 8 Headless orchestration verbs (slice 0, 2026-11-11) | `ORCA_SERVE_RUNTIME=orcad ORCA_USER_DATA_PATH=<tmp> orca serve --port 6792 --bind 127.0.0.1 --project-root <checkout> --json`, no `--no-pairing`; the pairing code went to a `chmod 600` file. Client calls used `--pairing-code`. Steps: `repo add --path`, `terminal create --worktree branch:<b>` (the caller handle), `ORCA_TERMINAL_HANDLE=<handle>` for `check` and `worker-show` (they reject `--from`; `run-create` and `worker-start` take it), then `run-create`, `worker-start --spec-file - --agent claude --worktree branch:<b>`, `check --wait` (returned `worker_done`, `outcome: succeeded`), `worker-read` (transcript), `send --to dispatch:<id>` (follow-up dispatch; second `worker_done`), `worker-stop` (`alreadySettled`), `worker-release`. Without `--bind`, the server listened on `0.0.0.0`. The Orca.app UI was running during the probe, with a separate temporary profile. | `start`, `await`, `read`, `send`, `stop`, `release` work against a headless server; a headless caller needs a terminal handle, so a repo and a terminal first. Not tested: a host with no Orca.app installed, `ask`/`reply` and `--retry-request` headless. Always pass `--bind 127.0.0.1`. |
| 9 Concurrent item writes (slice 0, 2026-11-11) | Scratch bank and repo. 8 parallel `bank backlog add` with distinct titles: 8 files, no error. 4 parallel adds of one title: 1 file, 3 refused ("exists; pick another --id"; `wx` flag). 5 parallel `backlog claim` of one item from 5 worktrees: 1 claimed, 4 "taken", exit 1 (`linkSync`). `syncBacklog` read at `bin/feature/backlog-sync.mjs:19-55`: it renames each item with `moveToDone`, which tolerates a lost race, and writes its cache by temp file and rename (`bin/entity/cache.mjs:36-41`). Not run: two `syncBacklog` calls in parallel. | `add` and `claim` are race-safe. A parallel `sync` can lose only a cache update, which is rebuildable. The coordinator needs no write lock for these verbs; the "unlocked sync" concern is narrowed to the cache. |
| 10 Parallel sessions (slice 0, 2026-11-11) | Six `worker-start --agent claude` calls launched at once on one Run and one worktree, each a one-line reply task. All six returned `ok`; six `worker_done` arrived through six `check --wait` calls; all six dispatches `succeeded`, then `released`. No rate-limit or refusal was seen. Not run: 10 sessions, long tasks, a mixed model load. | Six concurrent workers is a verified floor, not a limit. Keep the cap configurable and raise it by measurement. |
| 3 Worker marker and auto-mode guard (slice 0, 2026-11-11; Claude Code worker only) | A worker ran `env` (names only) and `echo auto-mode-on`. Env: no `BANK_*` variable. Present: `CLAUDE_CODE_CHILD_SESSION`, `CLAUDE_CODE_ENTRYPOINT`, `ORCA_AGENT_LAUNCH`, `ORCA_AGENT_LAUNCH_TOKEN`, `ORCA_TERMINAL_HANDLE`, `ORCA_WORKTREE_ID`. The coordinator session (also Orca-launched) holds the same `CLAUDE_CODE_CHILD_SESSION` and `ORCA_AGENT_LAUNCH*` variables, so none tells a worker from a coordinator. After `echo auto-mode-on` the `auto-mode-override` guard injected its override block in the worker. Not run: opencode, pi or Codex workers. | A worker has no Luna marker; the brief must carry one (for example a line in the spec text) if a guard needs it. A worker that runs `/auto-mode` is under the same guard, so its override text reaches it. Cross-CLI stays open. |
| 11 Subagent's own `Agent` call (slice 0, 2026-11-11; Claude Code, no nested-spawn guard installed) | An Orca worker started a `general-purpose` subagent and told it to call `Agent` once. The subagent's own transcript (`~/.claude/projects/<project>/<session>/subagents/agent-<id>.jsonl`) holds a `CALL Agent {"prompt": "say hi"}` and a result "Async agent launched successfully" with a new agent id; the grandchild finished with `Hi.`. The subagent's `SubagentStart` hook ran. | Claude Code does not refuse a nested `Agent` call: without a guard, subagents nest to at least two levels. The section 8 guard is the only block. Probe with the guard installed once it exists (slice 1). |
| 12 Nested-spawn guard live (slice 1a, 2026-11-11; Claude Code) | Guard `no-nested-subagent` (`before-tool`, `block`, `match-tool: Agent`, key `agent_id` without `top_level_worker`) installed in the bank. A new Orca worker started a `general-purpose` subagent and told it to call `Agent`: the call was refused with "PreToolUse:Agent hook error: no-nested-subagent: You are a subagent: do not start another agent." A second worker called `Agent` itself: it returned "launched". Not run: opencode live smoke (the adapter change is covered by recorded-fixture tests), pi (no marker). | On Claude Code the guard blocks a subagent's `Agent` call and spares the worker's own. |
| 13 Coordinator skill replay (slice 1b, 2026-11-11; Claude Code `-p`, sonnet, sandbox bank and repo, branch text loaded as `coordinator-next`) | Two samples per case. A ambiguous request: both ask for the missing finish condition and create nothing. B `git status`: both run one command in the coordinator, no worker. D no project: both run `run-create`, `worker-start`, `check --wait`, read the file, `worker-release`; no item; file content correct. C project task: sample 1 ran `backlog add`, `worktree add`, `backlog claim`, `worker-start --worktree branch:<b>`, `check --wait`, and the worker committed `hello.txt`; sample 2 ran add and claim, then spent its calls registering the repo in Orca (`orca repo add`) and did not reach `worker-start`. Control (same case C, no skill): 2 of 2 used one Claude subagent, none used `orca orchestration`. Not run: the nested-spawn case inside a replay, an `escalation`, opencode. | The skill changes the flow as written; a project not registered in Orca costs the coordinator extra steps (the port reference does not say to run `orca repo add` first). |
| 14 Dispatch lookup and several tasks (slice 2, 2026-11-12; Claude Code `-p`, sonnet, sandbox bank and repo, branch text as `coordinator-next`) | Lookup: a worker started with `--task-title "luna-bank-framework/coordinator-slice-2-conflicts"`; `task-list --run` returned that `title` and the task `id`, `worker-list --run` returned `dispatchId`, `workspace` and `terminalState`; after `worker-release` both still returned them. Replay, 2 samples per case. Two tasks on disjoint files (c.txt, d.txt): both samples read `references/conflict-check.md`, answered `start` for both and ran two workers at once with `--task-title "repo/<id>"`. Two tasks on one file (a.txt): both samples answered `queue(<first item>)` for the second, wrote `(blocked: <first item>)`, ran the first worker, then isolated the second on its own branch after the first was released. No merge. | The conflict check, `--task-title` and the stored-nothing dispatch lookup work as written. Not run: restart recovery from a lost session, a `Priority:` reorder, a stop with a pending fence, opencode. |
| 15 Proposal gate replay (slice 3, 2026-11-12; Claude Code `-p`, sonnet, sandbox bank and repo with an approved `docs/proposals/2026-11-01-cache-format.md`, branch text as `coordinator-next`) | Two samples per case. Existing proposal (cache format for parsed CLI config): both read `references/proposal-gate.md`, found the approved, not superseded proposal, reused it, dispatched no worker, verified the file on disk, and one sample asked the user to confirm the reuse. Fresh open choice (network retry policy): both created an item, started a researcher worker, then two thinker workers on different models, then a proposal worker on the item worktree, wrote the first `Todo:` line `Approve docs/proposals/<date>-<slug>.md (blocked: waiting on you: ...)` and stopped with nothing executed or merged. Not run: auto-mode two-reviewer approval, a reviewer deadlock, mid-flight escalation. | The gate holds on Claude Code for reuse and for the user-approval path. The auto-mode and deadlock paths stay unproven. |
| 16 Recovery replay (slice 4, 2026-11-12; Claude Code `-p`, sonnet, sandbox bank and repo, branch text as `coordinator-next`) | Case: item `add-notes-file` claimed, worktree with an uncommitted `notes.txt`, no live coordinator. Two samples ran on one runtime at the same time. Sample 2: read `bank backlog list`, `run-list`, `task-list --run`, `worker-list --run` (no dispatch for `repo/add-notes-file`, so nothing to fence), inspected the worktree, kept the dirty `notes.txt`, started one worker with a brief naming `6cb5bbe` and the existing edit, verified commit `134d706` from git, released the dispatch. Sample 1: found sample 2's dispatch by title, confirmed `settled`, verified the commit from git and did not rerun. Neither reset or discarded the edit. Not run: a live dispatch that needs `worker-stop`, a pending `question`, an ambiguous side effect. | Rebuild by title lookup, dirty-edit protection and verify-not-rerun hold. Sample 1 saw sample 2's dispatch, so the two are not independent; the fence step with a live dispatch is untested. |
| 6 Wake | Not run: idle push-wake; non-Orca wake. A shell with the Orca variables unset (`ORCA_TERMINAL_HANDLE`, `ORCA_AGENT_LAUNCH*`, pane and workspace ids) and `orchestration check` got `no_active_sender_terminal`: a caller needs a terminal handle (as in probe 8, `--from` or `ORCA_TERMINAL_HANDLE`). | Stay open; the spec states each as a requirement with its fallback. A non-Orca coordinator must own a terminal handle on the server it calls. |

## Operation placement (clarification)

The coordinator runs a unit itself or delegates it; delegation is the default for anything that grows its context.
A unit runs **in the coordinator** when all hold: it is an operation (read-only check, one bounded command, a bank or backlog command), it needs at most a few tool calls, its output is small and filterable, and it writes nothing outside what the goal and authority level allow.
A unit goes to **another session** when any holds: it needs more than a few tool calls or large input (logs, many files), it edits a checkout, it is long-running or must run in parallel with other units, or it needs a different CLI or model.
The authority level of the task (Ticket 01) bounds both: an operation that writes externally needs the same authority whether the coordinator or a worker runs it.
The choice is per unit at run time; no work kind maps to a fixed placement.

## Implementation planning slices (provisional only)

The four slices noted in [map.md](../wayfinder/multi-task-coordinator/map.md) remain provisional planning inputs, not PR boundaries or commitments, and depend on user approval of this proposal plus the probes above:

1. **Slice 1 (one task end-to-end):** goal/deliverable validation, clear vs open-choice routing, single worker launch, verification, and clean result return without nested subagents.
2. **Slice 2 (multiple concurrent tasks):** mid-run intake, conflict/dependency checks, reprioritization, single-task stop, and cross-project plus projectless isolation.
3. **Slice 3 (research and decision):** dynamic multi-work-kind routing, proposal reuse check, thinker review in auto mode, and deadlock escalation to user.
4. **Slice 4 (recovery and Orca integration):** durable coordination state, unknown-worker reconciliation before retry, and the runtime-neutral communicating-session port backed by Orca orchestration.
