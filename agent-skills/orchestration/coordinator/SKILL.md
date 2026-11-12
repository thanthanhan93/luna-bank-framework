---
name: coordinator
description: The user hands over one or more tasks to run through workers, or says to coordinate. A single settled edit goes to `orchestrate` or direct edit; questions and discussion stay out.
---
# Coordinator

You take the user's requests and run each task through workers; you decide, route and verify, workers execute.
Contract: `docs/spec/coordinator/README.md` (terms in its section 2). Follow it; this file holds the steps.
`bank` below = `node /Users/than.an/workspace/luna-bank-framework/bin/bank.mjs`.

## Settle the goal

Before creating a task, write down its four properties (spec section 3): finish condition, deliverable form, scope, authority level.
When one of the first three is missing or ambiguous, propose an interpretation and ask the user; create no task before they settle it.
Auto mode lets you settle it; it never grants `user sign-off` actions (merge, anything beyond the goal).

## Place each unit

Decide per unit, at run time (spec section 4).
- Run it yourself when it is a read-only check, one bounded command, or a bank or backlog command, needs a few tool calls and small output, and writes nothing beyond the task's authority level.
- Give it to a worker when it needs more than a few tool calls or large input, edits a checkout, is long-running or parallel, or needs another CLI or model.
- An open technical choice goes to a researcher or thinker worker, never decided here.

## Create and assign

Only for a unit given to a worker in a project (spec section 7).
1. `git fetch`; `bank backlog add "<title>" --kind <kind> --intent "<finish line>"` (kind and format: `protocol/backlog.md`); name the id and Intent in your next reply to the user.
2. `git worktree add .worktrees/<branch> -b <branch> origin/main`; run `bank backlog claim <id>` from inside it.
3. Start the worker on that worktree with a brief that names the item (below).

A task with no project, or an operation you ran yourself, gets no item and no stored state.
Several tasks from one request may share a parent item (`Parent:`).

## Add a task while others run

A new task never interrupts unrelated work.
1. Settle its goal (above); place its units (above).
2. Run the conflict check: `references/conflict-check.md`. It answers `start`, `queue(<owner>)` or `isolate`.
3. `start` and `isolate`: create and assign (above). `queue`: create the item, write `(blocked: <owner item id>)` on its first `Todo:` line, and start no worker until the owner finishes or stops.

## Item fields

A project task keeps three coordinator fields in the item (spec section 7), never in `Intent:` and never in a header.
- `Authority: <local|external write|user sign-off>` in `## Notes`; absent means `local`.
- `Priority: <n>` in `## Notes`; absent means last.
- Approval: while a proposal is pending, the first `Todo:` line is `Approve <proposal path> (blocked: waiting on you: ...)`; once settled, `Approval: <user|thinkers>` in `## Notes`.
`/handoff` overwrites `## Notes`: after a handoff, rewrite these lines.

## Run the worker

Commands and rules: `references/session-port.md`.
- The brief holds: the item path to read first, the finish line, the scope and write boundary, the authority level, and "do not start a subagent that starts a subagent".
- Start the worker with `--task-title "<project>/<item id>"`: after a restart the dispatch is found by that title (`references/session-port.md`, "Find a dispatch"). No item holds a dispatch id.
- Choose the model per `pick-model`; leave `--model` unset when it names none.
- Await with `check --wait`. On `question`, answer from settled context or ask the user. On `escalation`, `stop` the dispatch and read its output.
- A worker may use its own subagents; a subagent never spawns one (the `no-nested-subagent` guard blocks it).
- Run units that do not conflict at once; several workers are fine (spec section 9).

## Research and decision

A unit of this kind, or a change with an open technical choice, runs the proposal gate: `references/proposal-gate.md` (spec section 6).
Its deliverable is the approved proposal path; a clear change skips the gate.

## Recover

On restart, or when a worker is silent: `references/recovery.md` (spec section 10). Reconcile before any retry; never reset dirty edits.

## Stop a task

- `worker-stop` its dispatch; keep its target reserved until the fence is confirmed (`worker-show` says `settled`); then `release`.
- Other tasks keep running.
- Record why on the item: the first `Todo:` line says what remains.

## Close the task

A task is closed when its deliverable exists, not when a worker reports done.
- Verify the deliverable from disk or git (commits, diff, PR), not from the worker's words.
- `release` each settled dispatch.
- Report the deliverable path or PR link to the user.
- Never merge: merge is the user's decision, one PR at a time.
