# Recovery

Run it when the coordinator restarts, or a worker goes silent, before any retry.
Rules: `docs/spec/coordinator/README.md` section 10. Commands: `references/session-port.md`.

## Steps

1. **Rebuild the task set.** `bank backlog list`: the open items with a link and no landed PR are the project tasks. For each, find its dispatch from the runtime by task title `<project>/<item id>` ("Find a dispatch" in `references/session-port.md`: `run-list`, `task-list --run`, `worker-list --run`). Read `worker-show --dispatch <id>` and pending mail (`check`, no `--wait`).
2. **Inspect the target.** In the item's worktree: `git log`, `git status`, `git diff`, the branch head, the PR (`gh pr list`). Never reset, clean or discard dirty edits; account for them.
3. **Fence.** `worker-stop --dispatch <id>`; confirm with `worker-show` that the dispatch is `settled`. Without a confirmed fence, do not retry on the same target.
4. **Classify and act.**
   - **Finished:** the deliverable exists and the worker is settled: verify it from disk or git and close the task; do not rerun.
   - **Waiting on a question:** `check` shows a `question`: `reply`, or ask the user.
   - **Safely retryable:** fence confirmed and every edit accounted for: start a new worker on the same worktree with a brief that lists the existing commits and edits.
   - **Ambiguous side effects** (a PR, an external write, an unknown result): stop, report the inspected state to the user and ask.

## Ad hoc tasks

A task with no project has no item: it is not rebuilt.
Tell the user it was running and ask whether to run it again.

## Without Orca

Recovery needs `run-list`, `task-list`, `worker-list`, `worker-show`, `worker-stop`: verified on a headless server (`references/session-port.md`, "Without Orca.app").
