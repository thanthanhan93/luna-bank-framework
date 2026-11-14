# Goals

One goal for the framework and one per part, approved by the owner on 2026-11-14.
Parts and the other artifacts of each part: `docs/project-index.md`.
Success lines name what is observed; the measure, baseline and bar for each are not yet defined.

## Framework

- **Serves:** one user who works with coding agents across many projects.
- **Outcome:** work with coding agents needs fewer user interventions, fewer corrections, less time, fewer bugs the user has to fix, and lower cost.
- **Success is observed as:** each part's success lines below roll up to these five measures.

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
  - **Followed:** a behaviour the user requires every time holds even when the agent forgets or drifts from the rule or skill that states it.
  - **Right requirement:** no task misses the user's requirement for lack of business context the bank holds.
  - **Not misled:** a wrong or stale note is caught when the agent checks it, so it does not lead to a wrong result.
  - **Worth its context:** each rule, skill and note in the bank helps agents do the user's work; an item that does not is removed, so it does not take agents' context.
  - **Lean context:** the context loaded at session start stays within a ceiling.
  - **Every platform:** the success lines above hold on each of Claude Code, opencode and pi, through the adapters.

## curate

- **Serves:** the user and the coding agents that work for them.
- **Outcome:** the rules, knowledge and skills learned while working with the user, in coding agent sessions, reach the bank automatically: the user does not write them by hand.
  The user approves each rule and skill draft; knowledge notes are written without approval.
- **Success is observed as:**
  - **Captured:** a lesson or fact from a session reaches the bank without the user restating it.
  - **Coverage:** context the user had to supply twice reaches the bank.
  - **Good drafts:** rule and skill drafts are good enough that the user's review takes little time and most are accepted.
  - **Survives:** a low share of written content is later corrected or invalidated.
  - **Valuable:** what curate writes helps an agent do a task, not only gets loaded or read; content with no such value is not written.
  - **Reliable:** runs end ready, not failed, and the user fixes no pipeline bugs.
  - **Cost per kept item:** cost per accepted rule or skill, and per surviving note, stays low or falls.

## orchestrate

- **Serves:** the user working with coding agents, in any project.
- **Outcome:** one process runs every kind of work with coding agents (design, bug fixing, ideation, audit, review, carrying out tasks and tickets) and delivers consistent, high-quality, verified code and outcomes that the user can trust with high confidence.
- **Success is observed as:**
  - **Consistency:** the same kind of task goes through the same steps and yields the same shape of result, whichever agent, model or platform runs it.
  - **High quality:** results meet the task's goal on the first delivery, with few user corrections.
  - **Verified:** every result is checked on the real artifact (tests, a live run, the source re-read) before it is called done, and the report states what was checked and what was not.
  - **High confidence:** each claim in a result carries its evidence, so the user can rely on it without checking it again.
  - **No bugs from the process:** few bugs found after merge that the process should have caught.
  - **Flexibility:** each kind of work runs through the one process without workarounds or unwanted stops.
  - **Autonomy:** the user steps in only for the decisions the process assigns to them.
  - **Time:** the time from request to accepted result falls.
  - **Lower cost at kept quality:** cost per deliverable goes down while the quality signals above hold.
