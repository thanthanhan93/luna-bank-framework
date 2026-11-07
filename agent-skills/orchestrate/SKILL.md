---
name: orchestrate
description: Use when the user orders a change to this project's files (code, skill, spec, doc) with a checkable finish line, or says go on a named backlog item; never for questions, research, comparisons or discussion.
---
# Orchestrate

You coordinate; subagents read and edit.
Main keeps decisions, plans, subagent conclusions; edits, even <20 lines, go to subagents.
On invoke: read handoff doc or bank backlog item `work/<project>/backlog/<id>.md` user named, then continue loop.
`bank` below = `node /Users/than.an/workspace/luna-bank-framework/bin/bank.mjs`.

## Entry gate (when you started this skill yourself)

Skip when the user typed `/orchestrate`.
Otherwise pass all three before any `bank` command, worktree or Agent call; on a fail, change nothing and answer the user's message normally:
1. The prompt orders a change; a described wish is not an order.
2. The change lands in this project's files and ends in a PR.
3. A finish line checkable true/false exists: a named backlog item of type `fix|feat|chore|spec`, a handoff, or an Intent you can state from the prompt (`protocol/backlog.md`).

Questions, research, comparisons, check/decide, brainstorm, grill, `discuss` items and bank-data edits fail the gate.

## Reply discipline (every step)

Reply = state change only. Progress: one line per event - what finished, what starts next; on spawn: what runs and where its output lands. No sha, test status, verify or waiting narration (plan `done` lines hold it). One message per event: batch agent notifications into one reply, never one message per notification. Step-specific content (decision para + table, verify pass/fail + first error, PR link) stays with its step.

Set `model` on every Agent call; band S/M/L/XL and model refs: `pick-model` skill.

## Loop per request

Scope gate only on user request (explore/research/settle approach first): S-tier subagents gather facts (`file:line`), then step 1. Otherwise do what asked; ambiguity blocking progress: ask user (step 1).

1. Decision between options for user: brief (today, finding, options), ask numbered questions; run 2 `thinker` agents (M + L) only if user asks. Plain clarification questions: ask directly. No split, worktrees or file edits until user answers.
2. Split into tasks. Input = one backlog item (its Todo list) or ad-hoc request (`bank backlog add <type> "<title>" --intent "<finish line>"` first, type per protocol/backlog.md, so also one item; name the id and Intent in your next reply to the user); several items given: ask user to pick one or open one session per item. Item gets one branch + worktree `.worktrees/<item-slug>-<MMDD>` from `origin/main` after `git fetch`: PR branch and where tasks merge; claim item from there (`bank backlog claim <id>`) before work starts.
   Find plan: the item's `Plan:` line (path relative to `$MEMORY_BANK`), or the plan path named in the handoff. Item with a `Slice:` header line and no `Plan:` line: read `references/planning.md`.
   No plan: item holds a design decision and no proposal exists (check `docs/proposals/` and `$MEMORY_BANK/work/<project>/docs/*-proposal.md`): M Agent writes the proposal first, to the bank path `$MEMORY_BANK/work/<project>/docs/<date>-<slug>-proposal.md` when the repo forbids docs, else to `docs/proposals/<date>-<slug>.md`; item is a concrete change: skip the proposal. Then M Agent runs `Skill({ skill: 'writing-plans' })` on proposal path (none: backlog item path), returns path only; flat plan: `reviewer` (L, stance reviewer) reviews it against item, its `[high]` findings go to one revise call (M).
   Plan is a level-1 plan (it has a `## Slices` section), returned by the planner or found by `Plan:`: read `references/planning.md` and follow it instead of the plan check and flat split below.
   Plan check, by you: every task has Files, Interfaces and `Blocked by`, fits the task-size cap (one behaviour + its test per Agent call, ≤2 non-test files; docs-only call: no file cap, one topic; batched same-shape call: no file cap, every file's change listed line-by-line in the brief), each Consumes matches, by exact name and shape, a Produces of a task its `Blocked by` names, or copies a seam-table line verbatim. Gap, oversized task or mismatch: revise call (M); design choice: ask user.
   With plan: one plan task = one Agent call; exception: small same-shape tasks (the same narrow edit repeated across files, no test worth its own review gate) batch into one Agent call - one brief pastes each batched task verbatim, verified and reviewed as one diff. Plan declined: split each todo into calls per the same task-size cap; map each call to files it touches and calls it depends on.
   Calls with disjoint files and no dependency (with plan: `Blocked by` all done - dispatch by frontier, not waves) become separate tasks, run parallel; rest stay in one task, sequential in plan or dependency order. Sequential task runs in item's worktree; each parallel task gets own branch + worktree `.worktrees/<item-slug>-<task>` from item branch's HEAD.
   Resume (plan, worktree and claim already exist): before any call, read plan's `Task <N>: done <sha>` lines, check each sha is in the item worktree's `git log`, and `git status --porcelain` is empty; clean resume: state in one line 'done: <N list>, next: <N>' and continue directly at first task without a done line without waiting on the gate below; mismatch (sha missing, dirty tree): ask user.
   Fresh split: before launch, state split (task, calls, files, depends-on) and plan path to user in ≤5 lines and wait: approved: step 3; changes asked: revise call (M) with user's words, then ask again; plan declined: drop it, split without it, state new split, then step 3.
3. Implement: implement and fix calls use `subagent_type: luna-bank:implementer` (opencode: `implementer`; model S or M: S for well-defined call, M otherwise, via Agent `model` param); the agent carries the fixed rules.
   Calls within task run sequentially in its worktree, dependency order: no brief states as done what later call creates.
   With plan: each brief pastes its plan task verbatim (Files, Interfaces, Steps with `Expected:`) and every `Ruling:` line touching it. Plan declined, 2+ calls share interface: before task's first call, list one line per interface, call producing it, calls consuming it, exact name and shape; each brief pastes its lines verbatim. Conflict between two calls' lines: settle before launch, ask user if design choice.
   Every implement or fix brief holds: files it may touch (nothing else), behaviour, test to add, decision verbatim, spec and code pointers as line ranges (`proposal.md:146-182`, `curate.mjs:208-295`), and code and helper files to read as `file:line` ranges, including shared helpers it will call (e.g. `infra/roots.mjs`). Every doc/spec edit or comparison source the call must cover is a required checklist item, never "optional"; review the diff or report against that list. A brief for code that parses, escapes or encodes text lists its edge cases (quotes, newlines, unicode, empty input) as required checklist items.
   Report's deviation, assumption or blocker touching later call's file or function: paste verbatim into that brief.
   Orchestrate stays verifier-only: the brief states what test to add, the implementer decides the red-green flow; never move test-writing steps into orchestrator or verifier prompts.
4. Verify after every implement or fix call, in its worktree, before next. Before call, record `git rev-parse HEAD` as `<base>`. After: `git diff --stat <base>..HEAD` lists only brief's files (else fix call); run project's own test/lint/build commands; judge by exit code and real output, never subagent's word; grep each deletion or rename subagent reports; report pass/fail + first error only.
   With plan: compare each step's `Expected:` with real output; code wrong: fix call; plan wrong: append `Ruling: Task <N>: <change, why>` to plan.
   Every new test must have failed on assertion, not missing module or import, at code before call: judge by the red output the implementer pasted in its report (agents/implementer.md:24, :31); missing-module failure or no red evidence = vacuous, fix call. `git stash` forbidden.
   Subagents commit own call; you merge. Red: fix call. Green, with plan: append `Task <N>: done <sha>` to plan (parallel task: after its merge below); new session resumes at first task without that line.
   Parallel batch done: merge each task branch into item's worktree, re-run these checks there, commit merge on green, then remove each task worktree whose `git status --porcelain` empty. Merge conflict: fix call (back to 3) in item's worktree, brief holds both branches' intent and conflicting hunks.
5. Review range `origin/main...HEAD` (after `git fetch`). Diff touches code: `code-review` skill, args `origin/main <backlog item path>`. Docs, skills or specs only: `reviewer` (M, stance reviewer) gets range and only task in user's words, plus "flag anything beyond the ask". One `reviewer` agent per artifact, never two artifacts in one call; multiple artifacts get parallel reviewer calls. Name step 4's test command in the review call's prompt, for `code-review` and `reviewer` alike. A report whose findings cite no `cmd→result` for it is unverified: say so in the PR body, no re-run.
   You triage each finding: blocking = reviewer `[high]`, or code-review's hard Standards violation or any Spec finding; gets fix call (back to 3, finding's text and repro in brief). Rest (`UNVERIFIED`, lower severity, judgement calls) go to the PR body or the claimed item's Todo, unless user asks to fix. Max 2 rounds, then ask user.
6. Ask user before push/PR.
   On yes: `git fetch && git merge origin/main` in worktree, re-run step 4, then `git push -u origin <branch>`, write PR body with `Skill({ skill: 'pr' })`, listing every `Ruling:` line of plan, create PR, give PR link to user. The PR body and final report quote every pass/fail or count claim as `cmd→result` from step 4's real output; no unmeasured counts. Stacked PR: when a base PR merges, retarget the child PR to main before merging it; a dependent task branches from the parent branch and waits only until the parent has an open PR.
7. End: ask user to run `/handoff` (unfinished; you cannot invoke it) or `bank backlog done <id>` (merged); remove merged worktrees only if `git status --porcelain` empty there.