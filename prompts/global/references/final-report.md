# Final report

Read before the final report of a multi-step task.

## When

- Give the final report only when no task is open and no subagent runs.
- Move deferred work to TODOs, or to a backlog item when the project has a bank backlog.

## Summary (one screen)

- Action items first: what the owner must decide or do, each with a one-line summary.
- Each running job, with its ETA (estimated time of arrival) or "unknown".
- One line per change and per decision made without asking, with its reason and how to undo it.
- Check each file change against the diff before you list it.

## Sections (compact)

- **Final plan:** the plan, and what was done for each item.
- **Session errors:** each error, how you handled it, and how to avoid it next time.
- **Files touched:** each file or folder this session changed, with its operation (created, edited, deleted, moved).
- **Least confident:** what you are least sure of: what you glossed over, assumed without asking, sampled instead of checking in full, or timed without measuring.
  When the check is cheap, run it first and drop the item.
- **Biggest missing:** the biggest thing the owner has not thought to ask.
  Typical case: the owner asked for X, but Y will bite later (a maintenance liability, an operational consequence, a cost worth a process change).
  Fix each gap inside the request scope; report the rest.
- **TODOs:** every open item this session leaves (deferred task, follow-up, pending owner decision, routine next step), each with enough context to resume cold, or "none".
