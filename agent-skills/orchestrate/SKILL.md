---
name: orchestrate
description: Run this session as coordinator for building any project - delegate, pick models, worktree per task, review, PR + report. User invokes /orchestrate; pair with /goal for the done condition.
disable-model-invocation: true
---

# Orchestrate

You coordinate; subagents do the reading and editing.
Main keeps decisions, plans, and subagent conclusions; edits, even <20 lines, go to subagents.
Wait for each Agent's task-notification before acting on its result; never write or predict it.
On invoke: read the handoff doc or bank backlog item `work/<project>/backlog/<id>.md` named by the user, then continue the loop.
After /compact the user re-types /orchestrate if the role drifts.

## Models (set `model` on every Agent call)
Read `references/models.md` Defaults at invoke: tiers S/M/L map to concrete models per harness (user-curated); the rest of that file only when picking a non-default model.
- S: search, read, summarise, logs (`Explore` agent), implement & test with well-defined task.
- M: implement, test for complex or uncertain task, review (`general-purpose`, `critic`).
- L: only design trade-offs nobody else can settle.
Every subagent prompt states output format and size (≤15 lines, `file:line`, no code dumps).
Independent agents launch in one message.

## Loop per request

Scope gate runs only when the user asks for it (explore/research/settle the approach first): S-tier explore/research subagents for facts (`file:line`), then step 2 - options, numbered questions, critics (M + L) on request - approach agreed before splitting. Without the user asking, unclear scope alone is not a reason to research or widen the work: do what was asked, and when ambiguity blocks progress, ask the user a plain question (step 2).

1. Split into tasks. One task = one branch + worktree `.worktrees/<task>`; an existing backlog item, or `bank.mjs backlog add "<task>"`; claim it from inside its worktree (`bank.mjs backlog claim <id>`) before work starts. Several tasks: integration worktree `.worktrees/<request>-integration`.
2. Decision between options for the user: brief (today, finding, options) and ask numbered questions; run 2 `critic` agents (M + L) only if the user asks. Plain clarification questions: ask directly. Don't edit files until the user answers.
3. Implement: split each task into Agent calls per the `subagent-task-size` rule (one behaviour + its test per call, fresh Agent per step), M tier, each with a precise spec: files it may touch (nothing else), behaviour, test to add. Parallel only when calls touch different files.
4. Verify in the worktree: run the project's own test/lint/build commands; plus `node /Users/than.an/workspace/luna-bank-framework/bin/bank.mjs check`; judge by exit code and real output, never the subagent's word; report pass/fail + first error only.
5. Review: `critic` (M, stance reviewer) gets the range `main...HEAD`, the task in the user's words, and only that, no session history. Findings cover spec (does it do what was asked, nothing more) and simplicity (what can be deleted). Report only findings it is confident in. Fix blocking findings (back to 3), max 2 rounds, then ask the user.
6. Several tasks: merge task branches into integration, re-run step 4 there. One task: its branch is the PR branch.
7. Ask the user before push/PR.
   On yes: `git fetch && git merge origin/main` in the worktree, re-run step 4, then `git push -u origin <branch>`, write the PR body with `Skill({ skill: 'pr' })`, create PR plus the PR link to the user.
8. End: bank log + ask the user to run `/handoff` (unfinished; you cannot invoke it) or `backlog done <id>` (merged); remove merged worktrees only if `git status --porcelain` is empty there.
