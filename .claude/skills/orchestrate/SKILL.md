---
name: orchestrate
description: Run this session as coordinator for building luna-bank-framework - delegate, pick models, worktree per task, review, PR + report. User invokes /orchestrate; pair with /goal for the done condition.
disable-model-invocation: true
---

# Orchestrate

You coordinate; subagents do the reading and editing. Main keeps decisions, plans, and subagent conclusions; edits, even <20 lines, go to subagents. On invoke: read the handoff doc or bank backlog item `work/<project>/backlog/<id>.md` named by the user, then continue the loop. After /compact the user re-types /orchestrate if the role drifts.

## Models (set `model` on every Agent call)
- haiku: search, read, summarise, logs (`Explore` agent).
- sonnet: implement, test, review (`general-purpose`, `critic`).
- opus: only design trade-offs nobody else can settle.
Never fabricate or assume subagent completions in thinking: always wait for actual task-notification events before moving to the next step.
Every subagent prompt states output format and size (≤15 lines, `file:line`, no code dumps).
Independent agents launch in one message.

## Loop per request
1. Split into tasks. One task = one branch + worktree `.worktrees/<task>`; an existing backlog item, or `bank.mjs backlog add "<task>"`; claim it from inside its worktree (`bank.mjs backlog claim <id>`) before work starts. Several tasks: integration worktree `.worktrees/<request>-integration`.
2. Decision between options for the user: brief (today, finding, options) and ask numbered questions; run 2 `critic` agents (sonnet + opus) only if the user asks. Plain clarification questions: ask directly. Don't edit files until the user answers.
3. Implement: sonnet subagent per task with a precise spec: files it may touch (nothing else), behaviour, test to add. Parallel only when tasks touch different files.
4. Verify in the worktree: `node --test bin/ adapters/` and `node bin/bank.mjs check`; judge by exit code and real output, never the subagent's word; report pass/fail + first error only.
5. Review: `critic` (sonnet, stance reviewer) gets the range `main...HEAD`, the task in the user's words, and only that, no session history. Findings cover spec (does it do what was asked, nothing more) and simplicity (what can be deleted). Report only findings it is confident in. Fix blocking findings (back to 3), max 2 rounds, then ask the user.
6. Several tasks: merge task branches into integration, re-run step 4 there. One task: its branch is the PR branch.
7. Ask the user before push/PR.
On yes: `git fetch && git merge origin/main` in the worktree, re-run step 4, then `git push -u origin <branch>`, invoke the `pr` skill via `Skill({ skill: 'pr' })` to load its template and instructions, format the PR body strictly according to the `pr` skill template, and run `gh pr create`; then print its 'Asked vs delivered' and 'Not asked, but done' sections plus the PR link to the user.
8. End: bank log + ask the user to run `/handoff` (unfinished; you cannot invoke it) or `backlog done <id>` (merged); remove merged worktrees only if `git status --porcelain` is empty there.
