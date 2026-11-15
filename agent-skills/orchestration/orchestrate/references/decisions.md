# Decisions in a run

Which decisions inside one orchestrate run stop for the user.
Before any stop, find the first row whose property holds; a stop that fits no earlier row is D7.
The entry gate runs before a run starts: `SKILL.md` Entry gate owns its outcome.
Marks:
- `ask`: ask the user and wait.
- `settle`: decide and continue; a decision that changes a plan task goes to the plan as a `Ruling:` line, any other to the PR body.
- `stop`: final report, the run ends.

| # | Decision (property) | Attended | Auto | Fires at |
|-|-|-|-|-|
| D1 | Merge into the default branch, per PR | ask | stop | step 6; rule `get-merge-approval` |
| D2 | A reservation by the user for one named action: at invoke, in a later turn of this run, or a loaded skill line that requires the user's confirm before an action outside the run's own steps; a rule's general go-ahead or wait step is no reservation (D7) | ask | ask | e.g. `smoke-skill-edit-headless` before a headless run starts |
| D3 | An effect outside the item branch, the run's worktrees and its own backlog item that the run cannot undo (force push or delete outside the item branch, message, publish, paid live run) | ask | ask | live eval, smoke |
| D4 | A choice the goal does not decide that changes a contract or a result the user sees (blocking ambiguity, design, options, which item when several are given, complex-tier split or slice approval) | ask | settle: Option choice; split or slice: the plan review stands as approval; several items: the item the goal names, else the first | steps 1, 2a, 2e, 2g, 3; `planning.md` steps 1 and 6 |
| D5 | Push or open the PR of the item branch | ask | settle | step 6 |
| D6 | The run is stuck: fix-call cap, dirty tree at resume | ask | stop | steps 4, 2f |
| D7 | Anything else inside the run: its own steps (the prompt ordering the change is the go-ahead, entry gate condition 1), bank bookkeeping, removing its own worktrees, sha missing at resume (redo that task and every later one), review round limit with blocking findings left (one fix call, then name the findings left in the PR body and final report), simple-tier split | settle | settle | default |
