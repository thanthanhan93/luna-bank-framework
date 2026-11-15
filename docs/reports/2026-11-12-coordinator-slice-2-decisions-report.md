# Coordinator slice 2: two open decisions

Goal (user): "backlog đã đc định nghĩa rõ. coordinator tạo ticket assign to worker"; the coordinator keeps no task store of its own.
Question 1: where does a project task hold authority level, priority across items and approval state.
Question 2: how does the coordinator map an item id to its runtime dispatch.
Run in auto mode on 2026-11-12: two thinkers (sonnet and opus), read-only, same brief.

## Thinker results

- **Opus, Q1:** new optional header fields in `protocol/backlog.md` (readers `intentOf`, `parentOf`, `items()` ignore unknown headers). Flips to a line convention if an unchecked consumer rejects a new header.
- **Opus, Q2:** look up from Orca (`run-list`, `task-list --full`, `worker-list`), brief names project and item id. Flips to a pointer in `## Notes` if Orca does not keep or list released dispatches.
- **Sonnet, Q1:** derive approval from the first `Todo:` line and `## Notes`; store a non-default `Authority:` and `Priority:` as lines in `## Notes`; no change to `protocol/backlog.md` or `bin/`. Rejects `Intent:` (`intentOf` feeds `bin/feature/context.mjs:94`, `bin/entity/log-list.mjs:70`, `bin/entity/file-history.mjs:62`). Flips to header fields if `/handoff` drops the lines in live runs or if `bank backlog list` must sort by them.
- **Sonnet, Q2:** look up on demand: `worker-start --task-title "<project>/<id>" --worktree branch:<branch>`; recover with `run-list`, then `worker-list --run <id>` and `task-list --run <id>`. Bare `worker-list` scopes to a bound Run, so recovery iterates recent runs.

## Decision

- **Q2 winner (both thinkers agree): runtime lookup.** Name the item in `--task-title "<project>/<id>"` and the worktree `branch:<branch>`. After a restart, `run-list`, then `worker-list --run` and `task-list --run`, matched on title or workspace path. Nothing is written to the item (ADR 0039: worker liveness stays out of bank files).
- **Q1 winner (they differ): lines in `## Notes`, approval derived from `Todo:`.** The user's stated goal is to use the backlog as defined; the sonnet option changes no protocol or code and meets it. Format: `Authority: <local|external write|user sign-off>` (absent means `local`), `Priority: <n>` (absent means last), approval as a first `Todo:` line `Approve <proposal path> (blocked: waiting on you: ...)` while pending, and `Approval: <user|thinkers>` in `## Notes` once settled.
- **Known cost (recorded, not solved):** `/handoff` overwrites `## Notes` (`protocol/handoff.md`). The coordinator re-reads and rewrites its three lines after a handoff; the coordinator skill states this. If a live run loses them, the flip condition (header fields) applies.

## Rejected

- **New header fields (opus Q1):** widens the global item format for coordinator-only fields; the user said the backlog is already well defined.
- **`Intent:` lines:** `Intent:` is consumed by three readers as the finish line.
- **Dispatch id in `## Notes` (Q2):** a stored worker pointer goes stale and races when one item has several workers.
