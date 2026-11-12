# Conflict check

Run it before starting or resuming a unit that a worker will run.
Axes and rules: `docs/spec/coordinator/README.md` section 9.
Input: the task's scope and targets (branches, worktrees, bank files, shared docs, PRs, external systems).
Output: `start` | `queue(<owner item id>)` | `isolate`.

## Steps

1. **Declared dependencies.** Read `bank backlog list`: the new task's `Parent:` and any `(blocked:` on its first `Todo:` line. A dependency not done gives `queue(<that item id>)`.
2. **Overlap with open items.** For each open item with a link, read its branch and checkout (`bank backlog list`, `git worktree list`) and its `Intent:` and `## Notes` for bank files and shared docs. A hit on the same branch, worktree, bank file or shared doc gives `queue(<owner item id>)`. When the new work can take its own branch and worktree and the hit is only a shared doc that merges cleanly, give `isolate`.
3. **External target.** `gh pr list` for the same PR or branch; name the other external targets from the item. A hit gives `queue(<owner item id>)`.
4. **Runtime limits.** Count active workers: `orca orchestration worker-list --terminal-state active --json`. Above the configured cap, give `queue(runtime)`. Six concurrent workers ran without refusal (probe 10 in `docs/proposals/2026-11-11-multi-task-coordinator.md`): the cap is a setting, not a spec value.

No hit on any axis gives `start`.
The first hit in step order decides.

## After the answer

- `start`: create the item and worktree (SKILL.md "Create and assign"), then start the worker.
- `queue(<owner>)`: write `(blocked: <owner item id>)` on the item's first `Todo:` line; re-run the check when the owner finishes or is stopped.
- `isolate`: use a branch and worktree of its own; one writer per branch.
- A priority change reorders the queue only. A running unit is preempted only when it holds a contended resource: `stop` it, wait for the confirmed fence, then start the higher priority one.
