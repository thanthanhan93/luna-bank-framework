# Session port

The coordinator talks to workers only through these `orca orchestration` commands.
Contract and verb meaning: `docs/spec/coordinator/README.md` section 8.
Evidence for each line: probes 1, 1a, 1b, 8, 10 and 12 in `docs/proposals/2026-11-11-multi-task-coordinator.md`.

## Caller identity

- `run-create`, `worker-start`, `send` and `reply` take `--from <terminal handle>`; `check` takes `--terminal <handle>`.
- `worker-show`, `worker-read`, `worker-stop` and `worker-release` take only a dispatch id.
- `ORCA_TERMINAL_HANDLE` supplies the handle when the flag is absent. A shell with neither is refused with `no_active_sender_terminal`.

## Verbs

| Verb | Command |
|---|---|
| start | `orca orchestration worker-start --spec-file - --agent <id> --worktree branch:<branch> --run <run id> --task-title "<project>/<item id>"` (brief on stdin) |
| await | `orca orchestration check --run <run id> --types worker_done,escalation,question --wait --timeout-ms <n>` |
| read | `orca orchestration worker-read --dispatch <dispatch id>` |
| send | `orca orchestration send --to dispatch:<dispatch id> --subject <s> --body <b>` |
| reply | `orca orchestration reply --id <message id>` (to a `question`) |
| stop | `orca orchestration worker-stop --dispatch <dispatch id>` |
| release | `orca orchestration worker-release --dispatch <dispatch id>` |

Create the run first: `orca orchestration run-create --objective <text>`.
A repo Orca does not list (`orca repo list`) is registered first: `orca repo add --path <checkout>`.

## Find a dispatch

After a restart, or when the dispatch id is lost, find it from the runtime; no item holds it.
1. `orca orchestration run-list --json`: each run has an `id` and `objective`; page with `--cursor`.
2. `orca orchestration task-list --run <run id> --json`: match `title` to `<project>/<item id>`; take `id` (the task id) and `status`.
3. `orca orchestration worker-list --run <run id> --json`: join on `taskId`; read `dispatchId`, `state`, `liveness`, `terminalState` and `workspace`.
- `worker-list` and `task-list` keep a released dispatch and its title (live check, probe 14), so a settled task is still found.
- A follow-up `send` to a worker creates a second dispatch on the same task: take the latest `state`.

## Rules

- Pass the worktree the coordinator created under `.worktrees/<branch>` as `branch:<branch>`; `--worktree new-child` places it outside `.worktrees/` with no link.
- Leave `--model` unset unless `pick-model` names a model for the mode; a rejected id ends the worker with an `escalation`.
- An `escalation` ends the dispatch: run `stop`, read the output with `read`, then decide.
- An empty `check` after the timeout is not a failure: run `worker-show --dispatch <id>`; `state` says whether the worker is still running.
- A `worker_done` is a pointer: verify the deliverable on disk or in git before closing the task.
- `release` each settled dispatch.
- A headless `orca serve` takes `--bind 127.0.0.1`; its default binds every interface.

## Without Orca.app

Verified on a headless `orca serve` (probes 7 and 8 in `docs/proposals/2026-11-11-multi-task-coordinator.md`):
- Verbs: `worker-start`, `check --wait`, `worker-read`, `send`, `worker-stop`, `worker-release`, `run-create`.
- Setup: `--bind 127.0.0.1`, `orca repo add --path <checkout>`, a terminal handle (`orca terminal create --worktree branch:<branch>`) for the caller, and `--pairing-code <code>` on every client call.
- Not verified: `ask`/`reply`, `--retry-request`, a host with no Orca.app installed, push-wake of an idle coordinator, a non-Orca caller without a terminal handle (refused with `no_active_sender_terminal`).
