---
when: The run resumes an item an earlier session left (its `## Notes` hold a handoff, or the user says continue).
---
# Session pickup

Read the prior trail; do not redo it. These steps run on invoke, before step 1.

1. Read the item's `## Notes` and Todo, then `bank recent`; locate its worktree and plan.
2. Reconstruct state per step 2f: branch, `git log origin/main..HEAD`, `git status --porcelain`, the plan's done lines.
3. Name the resume point: what landed against what was planned; landed work is not redone.
4. Recheck each inherited claim the remaining work rests on against the repo (open the `file:line`, rerun the command); a prior report or summary is not proof. A claim found stale: say so and correct it in the item's Todo.
5. Pick the playbook for the remaining work and continue the loop with it.
