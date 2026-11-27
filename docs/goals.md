# Goals

One goal for the framework and one per part, approved by the owner on 2026-11-14.
Parts and the other artifacts of each part: `docs/project-index.md`.
Goals state outcomes; how a part reaches them belongs in its spec and ADRs.
Success lines name what is observed and the direction it should move; the measure, baseline and bar for each are not yet defined.

## Framework

- **Serves:** one user who works with coding agents across many projects.
- **Outcome:** work with coding agents delivers high-quality outcomes, at lower cost, with little need for the user to step in.
- **Values:**
  - **Quality:** results meet the requirement the first time; fewer corrections and fewer bugs the user has to fix.
  - **Cost:** less time spent running the work, and lower model spend.
  - **Automation:** fewer user interventions; the user steps in only for the decisions that are theirs to make.
- **Success is observed as:** each part's success line names in brackets the value it serves; a line marked `precondition` serves none directly but the others depend on it.

## bank-memory

Bank, guards, backlog (work layer) and adapters.

- **Serves:** coding agents working for the user, in any project, on Claude Code and opencode.
- **Outcome:** agents adapt to the user's way of working and carry what was learned across sessions.
  They have the business context and knowledge a task needs, about other systems, processes and working practices, so they meet the standards the user has set.
  Knowledge is a reference that shortens the agent's research, not a source of truth: it can be wrong or out of date, and checking it still takes less time than finding it from scratch.
- **Success is observed as:**
  - **Used:** sessions use the rules, skills and notes in the bank where they apply to the work. (precondition)
  - **Faster:** a task the bank has knowledge for takes less research time than the same task without the bank, including the time to check the knowledge. (cost)
  - **No repeated mistakes:** a mistake the bank already records does not happen again. (quality)
  - **Followed:** a behaviour the user requires every time holds in every session. (quality, automation)
  - **Right requirement:** a task that needs business context the bank holds meets the user's requirement on first delivery. (quality)
  - **Not misled:** no wrong result traces to a wrong or stale item in the bank. (quality)
  - **Read use:** agents search and read the bank items that apply to the task, and the share of notes never read in 90 days falls. (precondition)
  - **Worth its context:** the share of bank items that help no task falls. (cost)
  - **Lean context:** the context loaded at session start stays within a ceiling. (cost)
  - **Knowledge growth:** sessions turn what they learn into new bank notes each week, and the share of notes later invalidated falls. (automation)
  - **Knowledge quality:** a note's summary states what the note holds, and the share of notes with a missing or unusable summary falls. (quality)
  - **Every platform:** the success lines above hold on each of Claude Code and opencode. (precondition)

## curate

- **Serves:** the user and the coding agents that work for them.
- **Outcome:** the rules, knowledge and skills learned while working with the user, in coding agent sessions, reach the bank automatically: the user does not write them by hand.
  The user approves each rule and skill draft; knowledge notes are written without approval.
- **Success is observed as:**
  - **Captured:** a fact, correction or practice the user gives in one session reaches the bank, so the user does not give it again in a later session. (automation)
  - **Good drafts:** the user's review time per rule and skill draft falls, and the share accepted rises. (automation)
  - **Survives:** the share of written content later corrected or invalidated falls. (quality)
  - **Valuable:** what curate writes helps an agent do a task, not only gets loaded or read. (cost)
  - **Reliable:** runs complete without failure, and the user fixes no pipeline bugs. (quality)
  - **Cost per kept item:** cost per accepted rule or skill, and per surviving note, falls. (cost)

## orchestrate

- **Serves:** the user working with coding agents, in any project.
- **Outcome:** one process runs every kind of work with coding agents (design, bug fixing, ideation, audit, review, carrying out tasks and tickets) and delivers consistent, high-quality, verified code and outcomes that the user can trust with high confidence.
- **Success is observed as:**
  - **Consistency:** the same kind of task yields the same shape and quality of result, whichever agent, model or platform runs it, and the user can tell before a run which process and steps will run. (quality, automation)
  - **High quality:** results meet the task's goal on the first delivery. (quality)
  - **Verified:** no result is called done before it has been checked on the real artifact; a part left unchecked is reported as unchecked, never as passed. (quality, automation)
  - **High confidence:** each claim in a result carries its evidence, so the user can rely on it without checking it again. (automation)
  - **No bugs from the process:** the bugs found after merge that the process should have caught fall. (quality)
  - **Flexibility:** each kind of work runs through the one process without workarounds or unwanted stops. (automation)
  - **Autonomy:** the user steps in only for the decisions the process assigns to them. (automation)
  - **Time:** the time from request to accepted result falls. (cost)
  - **Lean process:** the instructions orchestrate loads stay small and shrink over time while the quality lines hold. (cost)
  - **Lower cost at kept quality:** cost per deliverable falls while the quality lines above hold. (cost)
