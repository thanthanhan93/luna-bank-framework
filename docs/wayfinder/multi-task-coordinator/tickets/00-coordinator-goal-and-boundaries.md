# Coordinator goal and operating boundaries

Label: `wayfinder:grilling` (HITL)

## Question

What goal and operating boundaries did the user settle for the multi-task coordinator?

## Resolution (settled in discussion)

- One coordinator session receives and coordinates multiple tasks in parallel, including tasks added while others run, across projects or without a project.
- The coordinator handles dependencies and conflicts, while the user communicates with one session and settles each task's goal.
- If the requested deliverable is unclear, the coordinator proposes an interpretation and asks the user to settle it; a goal definition standard is needed.
- Research and decision, execution, and operations are distinct kinds of work with appropriate playbooks; one request can contain more than one kind.
- The coordinator delegates rather than settling open technical approaches itself; an executor can carry out an already clear change directly.
- Complex work requiring an approach uses an approved proposal before execution; simple work need not have a formal proposal.
- In auto mode thinkers review the proposal; outside auto mode the user approves it.
- If coordinator and thinkers cannot settle a proposal, the user decides.
- An applicable approved proposal may be reused unless the user requests fresh research and a new decision.
- Orca supports orchestration through communicating sessions in place of nested subagent layers; Luna Bank must not depend on Orca UI.
- The coordinator chooses how to coordinate within agreed standards and authority, rather than following one rigid workflow for every task.
- Observe real use and improve handling from actual cases rather than inventing speculative rules.
