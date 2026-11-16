---
when: The run resumes an item an earlier session left (its `## Notes` hold a handoff, or the user says continue).
---
# Session pickup

Read the prior trail; do not redo it.

1. Read the item's `## Notes` and Todo, then `bank recent`; locate its worktree and plan.
2. Reconstruct state: branch, `git log origin/main..HEAD`, `git status --porcelain`, the plan's done lines (step 2f).
3. Name the resume point: what landed against what was planned; landed work is not redone.
4. Recheck each inherited claim the remaining work rests on against the repo (open the `file:line`, rerun the command); a prior report or summary is not proof. A claim found stale: say so and correct it in the item's Todo.
5. Match the remaining work to its playbook and continue there.
