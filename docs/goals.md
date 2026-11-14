# Goals

One goal per part of the framework, approved by the owner on 2026-11-14.
Parts and the other artifacts of each part: `docs/project-index.md`.
Success lines name what is observed; the measure, baseline and bar for each are not yet defined.

## bank-memory

Bank, backlog (work layer) and adapters.

- **Serves:** coding agents working for the user, in any project, on Claude Code, opencode and pi.
- **Outcome:** agents adapt to the user's way of working and carry what was learned across sessions.
  They have the business context and knowledge a task needs, about other systems, processes and working practices, so they meet the standards the user has set.
  Knowledge is a reference that shortens the agent's research, not a source of truth: it can be wrong or out of date, and checking it still takes less time than finding it from scratch.
- **Success is observed as:**
  - **Used:** sessions use the rules, skills and notes in the bank where they apply to the work.
  - **Faster:** a task the bank has knowledge for takes less research time than the same task without the bank, including the time to check the knowledge.
  - **No repeated mistakes:** a mistake the bank already records does not happen again.
  - **Right requirement:** no task misses the user's requirement for lack of business context the bank holds or should hold.
  - **Lean context:** the context loaded at session start stays within a ceiling.
  - **Every platform:** the adapters give Claude Code, opencode and pi the same bank, with the same effect.

## curate

- **Serves:** the user and the coding agents that work for them.
- **Outcome:** the rules, knowledge and skills learned while working with the user, in coding agent sessions, reach the bank automatically: the user does not write them by hand.
  The user approves each rule and skill draft; knowledge notes are written without approval.
- **Success is observed as:**
  - **Captured:** a lesson or fact from a session reaches the bank without the user restating it.
  - **Good drafts:** rule and skill drafts are good enough that the user's review takes little time and most are accepted.
  - **Survives:** a low share of written content is later corrected or invalidated.
  - **Reliable:** runs end ready, not failed, and the user fixes no pipeline bugs.
  - **Known cost:** cost per run is known.

## orchestrate

- **Serves:** the user working with coding agents, in any project.
- **Outcome:** one process runs every kind of work with coding agents (design, bug fixing, ideation, audit, review, carrying out tasks and tickets) and delivers consistent, high-quality code and outcomes.
- **Success is observed as:**
  - **Consistency:** the same kind of task goes through the same steps and yields the same shape of result, whoever runs it.
  - **High quality:** results meet the task's goal on the first delivery, with few user corrections.
  - **No bugs from the process:** few bugs found after merge that the process should have caught.
  - **Flexibility:** each kind of work runs through the one process without workarounds or unwanted stops.
  - **Lower cost at kept quality:** cost per deliverable goes down while the quality signals above hold.
