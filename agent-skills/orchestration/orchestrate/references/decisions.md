# Decisions in a run

Which decisions inside one orchestrate run stop for the user.
Before any stop, find the first row whose property holds; a stop that fits no earlier row is D7.
The entry gate runs before a run starts, and run ends the process text defines (final report, Idea phase stops, the `/handoff` request) are not decisions: `SKILL.md` and `auto.md` own them.
Marks:
- `ask`: ask the user and wait.
- `settle`: decide and continue; a decision that changes a plan task goes to the plan as a `Ruling:` line; a D5 choice outside a plan goes to the PR body.
- `stop`: final report, the run ends.

| # | Decision (property) | Attended | Auto | Fires at |
|-|-|-|-|-|
| D1 | Merge into the default branch, per PR | ask | stop: the final report names it | after step 6; rule `get-merge-approval` |
| D2 | A reservation by the user for one named action: at invoke, in a later turn of this run, or a loaded skill line that requires the user's confirm before an action outside the run's own steps; a rule's general go-ahead or wait step is no reservation (D7) | ask | ask | e.g. `smoke-skill-edit-headless` before a headless run starts |
| D3 | An effect the user's prompt did not order by name and the run cannot undo: any force push; delete outside the item branch, its worktrees and its own backlog item; message; publish; paid live run | ask | ask | live eval, smoke, a rejected push |
| D4 | The run is stuck: fix-call cap, dirty tree or sha missing at resume | ask | stop; sha missing: settle, redo that task and every later one | steps 4, 2f |
| D5 | A choice the goal does not decide that changes a contract or a result the user sees (blocking ambiguity, design, options, which item when several are given, complex-tier split or slice approval) | ask | settle: Option choice; split or slice: the plan review stands as approval; several items: the item the goal names, else the first | steps 1, 2a, 2e, 2g, 3; `planning.md` steps 1 and 6 |
| D6 | Push (no force) or open the PR of the item branch | ask; name blocking findings left from step 5 in the question | settle | step 6 |
| D7 | Anything else inside the run: its own steps (the prompt ordering the change is the go-ahead, entry gate condition 1), bank bookkeeping, removing its own worktrees, review round limit with blocking findings left (one fix call, then name the findings left in the PR body and final report), simple-tier split | settle | settle | default |
