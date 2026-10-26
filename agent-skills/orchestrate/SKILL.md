---
name: orchestrate
description: Run this session as coordinator for building any project - delegate, pick models, worktree per backlog item plus one per parallel task, review, PR + report. User invokes /orchestrate; pair with /goal for the done condition.
disable-model-invocation: true
---

# Orchestrate

You coordinate; subagents do the reading and editing.
Main keeps decisions, plans, and subagent conclusions; edits, even <20 lines, go to subagents.
On invoke: read the handoff doc or bank backlog item `work/<project>/backlog/<id>.md` named by the user, then continue the loop.
`bank` below = `node /Users/than.an/workspace/luna-bank-framework/bin/bank.mjs`.

## Models (set `model` on every Agent call)
| Tier | Role | Claude Code (model alias) | opencode (model ref) |
|---|---|---|---|
| S | search, read, summarise, logs (`Explore`); implement & test a well-defined task | haiku | jet-helix/bedrock/eu.anthropic.claude-haiku-5-5 |
| M | complex or uncertain implement (`general-purpose`); review (`critic`) | sonnet | jet-helix/bedrock/eu.anthropic.claude-sonnet-5-5 |
| L | design trade-offs nobody else can settle | opus | jet-helix/bedrock/eu.anthropic.claude-opus-5-5 |

Harness: a subagent tool taking `providerID/modelID` refs is opencode; an Agent `model` field taking bare aliases is Claude Code.
Non-default model (alternates, 9router, Lumen, agent-name mapping): read `references/models.md`.
Every subagent prompt states output format and size (≤15 lines, `file:line`, no code dumps).

## Loop per request

Scope gate only on user request (explore/research/settle the approach first): S-tier subagents gather facts (`file:line`), then step 1. Otherwise do what was asked; ambiguity that blocks progress: ask the user (step 1).

1. Decision between options for the user: brief (today, finding, options) and ask numbered questions; run 2 `critic` agents (M + L) only if the user asks. Plain clarification questions: ask directly. Don't split, create worktrees or edit files until the user answers.
2. Split into tasks. Input is one backlog item (its Todo list) or an ad-hoc request (`bank backlog add "<title>"` first, so it is also one item); given several items, ask the user to pick one or open one session per item. The item gets one branch + worktree `.worktrees/<item-slug>-<MMDD>` from `origin/main` after `git fetch`: the PR branch and the place tasks merge into; claim the item from there (`bank backlog claim <id>`) before work starts. Map each todo to the files it touches and the todos it depends on; todos with disjoint files and no dependency become separate tasks, run in parallel; dependent or file-sharing todos stay in one task, sequential. A sequential task runs in the item's worktree; each parallel task gets its own branch + worktree `.worktrees/<item-slug>-<task>` from the item branch's HEAD. Before launching, state the split (task, todos, files, depends-on) to the user in ≤5 lines.
   Plan file `work/<project>/docs/<date>-<slug>-plan.md` (writing-plans format: tasks with Files, Interfaces, test steps). It exists: its tasks and order are the split; do not re-derive. None, and the item has 2+ calls sharing an interface or file: `Skill({ skill: 'writing-plans' })` with the proposal path, save it to that path, state that the execution method is orchestrate, and wait for the user to approve the plan before step 3. Tiny item (1 call): no plan.
3. Implement: split each task into Agent calls per the `subagent-task-size` rule; S for a well-defined call, M otherwise.
   Calls within a task run sequentially in its worktree, in dependency order: no brief states as done what a later call creates.
   Before a task's first call, when 2+ calls share an interface (function, CLI subcommand or flag, file, JSON field): list one line per interface, the call that produces it and the calls that consume it, with exact name and shape; each brief pastes its lines verbatim. A conflict between two calls' lines: settle it before launching, ask the user if it is a design choice. With a plan: paste the task's Files, Interfaces and test steps verbatim in place of the scan; an Interfaces block missing, or conflicting with an earlier task's: settle it before launching.
   Every implement or fix brief holds: files it may touch (nothing else), behaviour, test to add and a report line with the test's failing output before the fix (docs-only: none), the decision verbatim, spec and code pointers as line ranges (`proposal.md:146-182`, `curate.mjs:208-295`), and this line verbatim:
   ```
   Execute without asking to continue; stop only on a concrete blocker (the brief contradicts the code or itself, or a needed fact is missing) and name it with `file:line`.
   ```
   A report's deviation, assumption or blocker that touches a later call's file or function: paste it verbatim into that brief.
4. Verify after every implement or fix call, in its worktree, before the next one: run the project's own test/lint/build commands; plus `bank check`; judge by exit code and real output, never the subagent's word; grep each deletion or rename the subagent reports; a new test reported without a failing run before the fix: rerun it on the pre-change code (`git stash` is forbidden; use `git worktree add` at the base commit or revert the non-test files in a scratch copy) or treat it as vacuous and send a fix call; report pass/fail + first error only. Commit only on green; you commit, subagents never run `git commit`.
   Parallel batch done: merge each task branch into the item's worktree, re-run these checks there and commit on green, then remove each task worktree whose `git status --porcelain` is empty. A merge conflict: a fix call (back to 3) in the item's worktree, brief holds both branches' intent and the conflicting hunks.
5. Review the range `origin/main...HEAD` (after `git fetch`). Diff touches code: the `code-review` skill, args `origin/main <backlog item path>`. Docs, skills or specs only: `critic` (M, stance reviewer) gets the range and only the task in the user's words, plus "flag anything beyond the ask".
   You triage each finding: blocking = critic `[high]`, or code-review's hard Standards violation or any Spec finding; it gets a fix call (back to 3, the finding's text and repro in the brief). The rest (`UNVERIFIED`, lower severity, judgement calls) goes to the PR body or `bank backlog add`, unless the user asks to fix it. Max 2 rounds, then ask the user.
6. Ask the user before push/PR.
   On yes: `git fetch && git merge origin/main` in the worktree, re-run step 4, then `git push -u origin <branch>`, write the PR body with `Skill({ skill: 'pr' })`, create PR plus the PR link to the user.
7. End: ask the user to run `/handoff` (unfinished; you cannot invoke it) or `bank backlog done <id>` (merged); remove merged worktrees only if `git status --porcelain` is empty there.
