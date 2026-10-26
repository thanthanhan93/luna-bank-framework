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
2. Split into tasks. Input is one backlog item (its Todo list) or an ad-hoc request (`bank backlog add "<title>"` first, so it is also one item); given several items, ask the user to pick one or open one session per item. The item gets one branch + worktree `.worktrees/<item-slug>-<MMDD>` from `origin/main` after `git fetch`: the PR branch and the place tasks merge into; claim the item from there (`bank backlog claim <id>`) before work starts.
   Find the plan: glob `work/<project>/docs/*-<item-slug>-plan.md`, or the plan path named in the backlog item or handoff.
   No plan: an M Agent runs `Skill({ skill: 'writing-plans' })` on the proposal path (none: the backlog item path), skips its Execution Handoff, saves the plan to `work/<project>/docs/<date>-<item-slug>-plan.md` with the header's execution line replaced by `> Run under /orchestrate.`, and returns the path only; a `critic` (M, stance reviewer) reviews it against the item, and its `[high]` findings go to one revise call (M).
   Plan check, by you: every task has Files and Interfaces and fits the `subagent-task-size` rule, and each Consumes matches, by exact name and shape, a Produces of an earlier task. A gap, an oversized task or a mismatch: a revise call (M); a design choice: ask the user.
   With a plan: one plan task = one Agent call. Plan declined: split each todo into calls per the `subagent-task-size` rule; map each call to the files it touches and the calls it depends on.
   Calls with disjoint files and no dependency (with a plan: no Consumes/Produces link) become separate tasks, run in parallel; the rest stay in one task, sequential in plan or dependency order. A sequential task runs in the item's worktree; each parallel task gets its own branch + worktree `.worktrees/<item-slug>-<task>` from the item branch's HEAD.
   Before launching, state the split (task, calls, files, depends-on) and the plan path to the user in ≤5 lines and wait: approved: step 3; changes asked: a revise call (M) with the user's words, then ask again; plan declined: drop it, split without it, state the new split, then step 3.
3. Implement: S for a well-defined call, M otherwise.
   Calls within a task run sequentially in its worktree, in dependency order: no brief states as done what a later call creates.
   With a plan: each brief pastes its plan task verbatim (Files, Interfaces, Steps with `Expected:`) and every `Ruling:` line that touches it. Plan declined, when 2+ calls share an interface: before the task's first call, list one line per interface, the call that produces it and the calls that consume it, with exact name and shape; each brief pastes its lines verbatim. A conflict between two calls' lines: settle it before launching, ask the user if it is a design choice.
   Every implement or fix brief holds: files it may touch (nothing else), behaviour, test to add and a report line with the test's failing output before the fix (docs-only: none), the decision verbatim, spec and code pointers as line ranges (`proposal.md:146-182`, `curate.mjs:208-295`), a final commit of only its files on green (`git add <files>`, never `-A` or `.`; a fix call commits on top, never amends), the commit sha in its report, and this line verbatim:
   ```
   Execute without asking to continue; stop only on a concrete blocker (the brief contradicts the code or itself, or a needed fact is missing) and name it with `file:line`.
   ```
   A report's deviation, assumption or blocker that touches a later call's file or function: paste it verbatim into that brief.
4. Verify after every implement or fix call, in its worktree, before the next one. Before the call, record `git rev-parse HEAD` as `<base>`. After it: `git diff --stat <base>..HEAD` lists only the brief's files (else a fix call); run the project's own test/lint/build commands; plus `bank check`; judge by exit code and real output, never the subagent's word; grep each deletion or rename the subagent reports; report pass/fail + first error only.
   With a plan: compare each step's `Expected:` with the real output; code wrong: a fix call; plan wrong: append `Ruling: Task <N>: <change, why>` to the plan.
   Every new test must fail on an assertion, not on a missing module or import, at the code before the call: `git worktree add .worktrees/<item-slug>-<task>-red <base>`, copy the new test files there, run them, then `git worktree remove --force .worktrees/<item-slug>-<task>-red`. It passes there: vacuous, a fix call. `git stash` is forbidden.
   Subagents commit their own call; you merge. Red: a fix call. Green, with a plan: append `Task <N>: done <sha>` to the plan (a parallel task: after its merge below); a new session resumes at the first task without that line.
   Parallel batch done: you merge each task branch into the item's worktree, re-run these checks there and commit the merge on green, then remove each task worktree whose `git status --porcelain` is empty. A merge conflict: a fix call (back to 3) in the item's worktree, brief holds both branches' intent and the conflicting hunks.
5. Review the range `origin/main...HEAD` (after `git fetch`). Diff touches code: the `code-review` skill, args `origin/main <backlog item path>`. Docs, skills or specs only: `critic` (M, stance reviewer) gets the range and only the task in the user's words, plus "flag anything beyond the ask".
   You triage each finding: blocking = critic `[high]`, or code-review's hard Standards violation or any Spec finding; it gets a fix call (back to 3, the finding's text and repro in the brief). The rest (`UNVERIFIED`, lower severity, judgement calls) goes to the PR body or `bank backlog add`, unless the user asks to fix it. Max 2 rounds, then ask the user.
6. Ask the user before push/PR.
   On yes: `git fetch && git merge origin/main` in the worktree, re-run step 4, then `git push -u origin <branch>`, write the PR body with `Skill({ skill: 'pr' })`, listing every `Ruling:` line of the plan, create PR plus the PR link to the user.
7. End: ask the user to run `/handoff` (unfinished; you cannot invoke it) or `bank backlog done <id>` (merged); remove merged worktrees only if `git status --porcelain` is empty there.
