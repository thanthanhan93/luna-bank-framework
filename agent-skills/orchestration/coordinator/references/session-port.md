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
| start | `orca orchestration worker-start --spec-file - --agent <id> --worktree branch:<branch> --run <run id>` (brief on stdin) |
| await | `orca orchestration check --run <run id> --types worker_done,escalation,question --wait --timeout-ms <n>` |
| read | `orca orchestration worker-read --dispatch <dispatch id>` |
| send | `orca orchestration send --to dispatch:<dispatch id> --subject <s> --body <b>` |
| reply | `orca orchestration reply --id <message id>` (to a `question`) |
| stop | `orca orchestration worker-stop --dispatch <dispatch id>` |
| release | `orca orchestration worker-release --dispatch <dispatch id>` |

Create the run first: `orca orchestration run-create --objective <text>`.
A repo Orca does not list (`orca repo list`) is registered first: `orca repo add --path <checkout>`.

## Rules

- Pass the worktree the coordinator created under `.worktrees/<branch>` as `branch:<branch>`; `--worktree new-child` places it outside `.worktrees/` with no link.
- Leave `--model` unset unless `pick-model` names a model for the mode; a rejected id ends the worker with an `escalation`.
- An `escalation` ends the dispatch: run `stop`, read the output with `read`, then decide.
- An empty `check` after the timeout is not a failure: run `worker-show --dispatch <id>`; `state` says whether the worker is still running.
- A `worker_done` is a pointer: verify the deliverable on disk or in git before closing the task.
- `release` each settled dispatch.
- A headless `orca serve` takes `--bind 127.0.0.1`; its default binds every interface.
