# Proposal gate

Run it for a unit of kind research and decision, and for an execution unit whose change may hold an open technical choice.
Rules: `docs/spec/coordinator/README.md` section 6.
The coordinator never decides an open technical choice itself: researcher and thinker workers do (`references/session-port.md`).

## Steps

1. **Classify the change.** A clear change has a settled approach, identifiable target files, behaviour and checks, and meets the standards named in spec section 6: it needs no proposal, at any size; hand it to an execution worker. An open technical choice needs an approved proposal first: continue.
2. **Reuse check.** Search `docs/proposals/` and `$MEMORY_BANK/work/<project>/docs/`. Reuse a proposal that covers the same problem and constraints, is not `Superseded by:` and whose assumptions still hold, unless the user asked for fresh research. A reused proposal goes to step 5.
3. **Research.** Start researcher workers, one question each; the brief holds the user's goal in their words and the sources. Reports go to a file; read them by pointer.
4. **Decide.** Start two thinker workers on different models (`pick-model`), briefed with the goal and the report path, not with a preferred option. Write the proposal to `docs/proposals/<date>-<slug>.md` in the item's worktree: the choice, the rejected options with one reason each.
5. **Approve.**
   - Outside auto mode: write the first `Todo:` line `Approve <proposal path> (blocked: waiting on you: ...)` and ask the user; start no execution until they approve.
   - In auto mode: start two independent reviewer workers on the proposal, briefed with the user's goal and the standards. When both accept, write `Approval: thinkers` in `## Notes`.
   - When they disagree after one evidence check or revision: the task is `blocked on decision`. Record each side's reasoning on the item, ask the user, and keep running unrelated tasks.
   - Auto mode never approves a merge.
6. **Close.** The deliverable of a research and decision task is the approved proposal path; verify it exists in the worktree or `docs/proposals/`.

## Escalate mid-flight

A clear change whose worker meets an unsettled choice stops at the choice: keep its verified commits, then run steps 2 to 5 for that choice, and resume execution only after approval.
