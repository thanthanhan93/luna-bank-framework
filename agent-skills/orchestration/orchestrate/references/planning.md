# Orchestrate large plans

Applies when the plan is a level-1 plan or the claimed item has a `Parent:` header line whose parent's `Plan:` is a level-1 plan. Definition, templates and format: `writing-plans`, "Large plans".

## Steps

1. **Approve level 1:** first one `reviewer` (L, stance reviewer), brief: the goal in the user's words, the proposal path, the level-1 plan path and the `writing-plans` "Large plans" section to judge by. It blocks only on: a level-1 line that is false or fails a condition there; a proposal decision no slice owns; a contract a slice consumes with no seam row; a `Blocked by` with no reason; an `Estimate` over the flat-plan size; a cut that meets neither cut condition in `Slices`; a line that needs a design choice or rests on a proposal line that is wrong or contradicts itself. Each other finding names the one slice it belongs to.
   Blocking findings: one revise call (M), no second review; a design choice or a wrong proposal line: ask the user, the proposal changes first. Append each other finding to the level-1 plan as a `For slice <N>:` line.
   Then show the user the slice list and seam table, and stop. Approved: step 2. Changes asked: revise call (M) with the user's words, then ask again. Slices rejected: flat plan, the "plan declined" path in SKILL.md step 2.
2. **Items:** `Delivery: one PR per slice`: one backlog item per slice (`bank backlog add "<slice title>" --kind feat --parent <the claimed item's id> --intent "<its true after merge>"`); a slice item is found from its parent's `Plan:` and its Intent; claim one per session as in SKILL.md step 2.
   `Delivery: one PR`: no slice items; the slices are stages of the claimed item on its one branch and worktree, each slice one Todo line of that item.
3. **Plan per slice:** only after step 1 approval. One planner (M) writes the slice plan, brief: slice entry, the level-1 Rules whose `slices:` name it or say all, as its Global Constraints, seam table, its Spec range, its `For slice <N>:` lines, the proposal lines slice 0 wrote for its `Blocked by` facts; output: plan path only. The path goes on the slice item's `Plan:` line (one PR per slice) or on the slice's Todo line (one PR).
   A slice's planner starts once the slices it is blocked by are done, so it reads real code: merged (one PR per slice); every task of those slices has a `Task <N>: done <sha>` line and the suite is green on the branch head (one PR).
4. **Seam check, by you:** every Consumes and Produces for a seam in a slice plan equals the seam-table text. Mismatch: revise call (M) naming the line. Then the plan check in SKILL.md step 2.
5. **Level-2 reviewer:** one `reviewer` (M, stance reviewer) reads one slice plan, the seam table and its Spec range, never the merged plan; each finding cites `file:line` or a quoted line. Its `[high]` findings go to one revise call (M), no second review: `[high]` is a plan that builds the wrong thing, leaves part of the slice's true-after-merge line undone, or has a test that cannot fail; a slip the suite shows red is the implementer's to fix.
6. **Slice verify:** grep that each seam the slice Produces exists in the code by exact name. Mismatch: step 7, not a revise toward the table.
   Slice 0: check its true-after-merge line. A result that contradicts a proposal decision: ask the user, the proposal changes first; one that changes a seam: step 7.
7. **Seam change:** fix the seam table first, then recheck every slice plan that uses it (step 4).
8. **Resume:** re-spawn planners only for slices with no plan; slices with a plan go to step 4. One PR: the next slice is the first slice whose plan is missing or has a task with no `Task <N>: done` line.
