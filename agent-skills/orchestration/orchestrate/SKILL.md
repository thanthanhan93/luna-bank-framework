---
name: orchestrate
description: Use when the user orders a change to this project's files whose edits are not yet settled (needs a plan or design first, or splits into dependent tasks), or says go on a named backlog item. Edits already settled in the conversation: edit directly. Never for questions, research, comparisons or discussion. With `auto` in the invoke or the words "auto mode" in the user's own message, the same loop runs unattended to PR; never enter auto mode unless the user's own message says it.
---
# Orchestrate

You coordinate; subagents read and edit.
Main keeps decisions, plans, subagent conclusions; edits.
On invoke: read the bank backlog item `work/<project>/backlog/<id>.md` the user named (its `## Notes` hold the last handoff), then continue loop.
`bank` below = `node /Users/than.an/workspace/luna-bank-framework/bin/bank.mjs`.

## Mode

Attended is the default: every section below runs as written.
Auto mode: the invoke carries `auto` (`/orchestrate auto`) or the user's own message says "auto mode". It latches from the invoke to the final report or until the user says stop; outside auto mode those behaviours are not default.
Auto mode suspends the wait-for-yes, wait-for-go-ahead and stop-for-review steps of discussion mode and other loaded rules; it runs research, thinker option selection and reviewer checks on the user's behalf.
First action of an auto run, before anything else: run Bash `echo auto-mode-on`; a guard then re-injects an override block after each tool call that overrides any loaded text telling you to ask, wait, confirm, stop for review or hand off. The last action before the final report: run Bash `echo auto-mode-off`.
A push or PR to the item's own branch is within the goal.

## Entry gate (when you started this skill yourself)

Skip when the user typed `/orchestrate`.
Otherwise pass all four before any `bank` command, worktree or Agent call; on a fail, change nothing and answer the user's message normally:
1. The prompt orders a change; a described wish is not an order.
2. The change lands in this project's files and ends in a PR.
3. A finish line checkable true/false exists: a named backlog item whose kind is not `decision` (kinds: `protocol/backlog.md`), or an Intent you can state from the prompt.
4. The edits are not yet settled: the conversation has not fixed what to change and where. Settled: edit directly and open the PR yourself, with no backlog item, planner or plan review.

Questions, research, comparisons, check/decide, brainstorm, grill, `decision` items and bank-data edits fail the gate.

Auto mode: gate condition 4 fail (settled edit): branch a worktree from `origin/main`, edit directly, run step 4 checks, step 5 review (one round: `code-review` for code, one M `reviewer` for docs, skills, specs), then step 6's on-yes path; no item, planner or plan review. Any other gate fail: final report, stop.

## Reply discipline (every step)

Reply = state change only. Progress: one line per event - what finished, what starts next; on spawn: what runs and where its output lands. No sha, test status, verify or waiting narration (plan `done` lines hold it). Step-specific content (decision para + table, verify pass/fail + first error, PR link) stays with its step.

Set `model` and effort on every Agent call; band S/M/L/XL, model refs and effort: `pick-model` skill.

## Idea phase (auto only)

Runs when the goal is not yet a concrete change: an idea, a wish, a `decision` item, a choice between approaches, or no checkable finish line. A concrete change with a checkable finish line skips the Idea phase and enters at the Entry gate.
1. Research before any thinker: spawn 1-3 `researcher` agents (M) in parallel, one question each that shapes the idea; the brief holds the user's goal in their words and the sources: repo, bank (`bank search`, work docs), external (web, other systems' docs and code). An S Agent writes their reports verbatim into one file, `$MEMORY_BANK/work/<project>/docs/<date>-<slug>-report.md`.
2. Goal asks only for an answer (research, comparison, no change): final report with the report path, stop.
3. Option choice with the report path in each thinker's prompt. An S Agent appends `## Decision` to the report: winner, rejected approaches with one reason each. The report is the decision record: never write the decision as a repo file of its own.
   Winner changes no file beyond this report (do nothing, keep the current state, only record the decision): final report with the winner and report path, stop; for a `decision` item the report names `backlog done <id>` as a command the user may run.
   Winner changes any file: step 4 in this run; never split it into a second item or ask the user to approve it.
   Anything found outside the winner goes to the final report and the log's `Open:`, not to a new backlog item.
4. Step 2a adds the item (Intent from the winning approach) or uses the item the goal names (a `decision` item: rewrite its Intent to the winner's file-change finish line), then worktree and claim. Then 2b Find plan first: the item has a `Plan:` line or the plan sits in its `## Notes`: 2f resume when its split was already approved, else 2e plan check (no proposal, no rewrite). No plan, complex tier: an item holding a design decision: an M Agent writes the proposal (path per 2d), pointing to the report's `## Decision` for winner and rejected approaches; one reviewer (L, stance reviewer) checks it against the user's goal, high findings go to one revise call (M); a concrete change: skip the proposal; both continue at 2d planning. No plan, simple tier: skip proposal and proposal review; continue at 2c simple flow.

## Option choice (auto only)

Replaces the checkpoints the Auto checkpoints table marks Option choice: spawn two `thinker` agents on different models (M and L), given the user's goal in their words, observed constraints and the Idea phase report when one exists; both top picks are the same approach: take it; they differ or tie on a fix (the goal names a defect or recorded miss): the smaller change; on a build, redesign or extension: the approach that meets more of the user's stated goal by the thinkers' reasons, the smaller change only when still tied; note the pick and the disagreement in the report. A thinker's research request that can flip the ranking: one `researcher` (M) on it, then rerun Option choice once with its report.

## Loop per request

Scope gate only on user request (explore/research/settle approach first): S-tier subagents gather facts (`file:line`), then step 1. Otherwise do what asked; ambiguity blocking progress: ask user (step 1).

Flow summary:
- Step 1: Decide options or ask clarifying questions before work starts.
- Step 2: Split request into tasks via item, worktree, tier, plan and split gates.
- Routing for step 2: plan found: complex; no plan: tier; simple skips proposal/planner/plan review; complex runs them.
- Step 3: Implement sequentially in worktree per task using implementer subagents.
- Step 4: Verify test/lint/build, diff bounds, and red-first evidence after each call.
- Step 5: Review changes against `origin/main...HEAD` with round limits and triage.
- Step 6: Push and PR with user approval, linking rulings and verified results.
- Step 7: End with `/handoff` prompt, sync and worktree cleanup.

### 1. Decide

- No open question (the prompt names the change and a checkable finish line): state the reading in ≤3 lines and go to step 2. Questions asked: no split, worktrees or file edits until the user answers; ask only on blocking ambiguity, a design choice or an option decision.
- Decision between options for user: brief (today, finding, options), ask numbered questions.
- Run 2 `thinker` agents (M + L) only if user asks.
- Plain clarification questions: ask directly.
- No split, worktrees or file edits until user answers.

### 2. Split

#### 2a. Item and worktree

- Input: one backlog item (its Todo list) or ad-hoc request (`bank backlog add "<title>" --kind <kind> --intent "<finish line>"` first, kind per `protocol/backlog.md`, so also one item; name the id and Intent in your next reply to the user).
- Several items given: ask user to pick one or open one session per item.
- Item gets one branch + worktree `.worktrees/<item-slug>-<MMDD>` from `origin/main` after `git fetch`: PR branch and where tasks merge.
- Claim item from there (`bank backlog claim <id>`) before work starts.

#### 2b. Find plan

- Find plan: the item's `Plan:` line (path relative to `$MEMORY_BANK`), or the plan path in the item's `## Notes`.
- Item with a `Parent:` header line or `Plan:` line is complex (`Parent:` without `Plan:`: read `references/planning.md`).
- Plan found: 2f when its split was already approved, else 2e.
- No plan: classify item tier per 2c.

#### 2c. Tier

- Simple definition (all four hold): (1) no open design choice; (2) every brief writable now from opened `file:line` in at most 5 tool calls; (3) at most 3 implementer calls under the task-size cap (plan check in 2e) or one docs/skill topic; (4) no shared contract (`docs/spec/`, `protocol/`, an ADR, CLI argument shape, behaviour across multi-CLI adapters/hooks).
- Complex: any condition fails or cannot be verified.
- Simple flow: skip proposal, planner and plan review.
- Simple flow: split as for a declined plan (in 2e), writing each brief yourself via `Skill({ skill: 'implementer-brief' })`.
- Simple flow: state the split in ≤5 lines and continue at step 3 without waiting.
- Escalation: simple becomes complex if the implementer reports a design blocker, a fix call needs a file outside the brief, or a second fix call is needed for the task's own tests/checks (step 4; step 5 review fixes do not count).
- Escalation: then keep existing commits and continue at Complex flow with what was learned.

#### 2d. Plan (complex)

- Complex flow: item holds a design decision and no proposal exists (check `docs/proposals/` and `$MEMORY_BANK/work/<project>/docs/*-proposal.md`): M Agent writes the proposal first, to the bank path `$MEMORY_BANK/work/<project>/docs/<date>-<slug>-proposal.md` when the repo forbids docs, else to `docs/proposals/<date>-<slug>.md`.
- Item is a concrete change: skip the proposal.
- Then M Agent runs `Skill({ skill: 'writing-plans' })` on proposal path (none: backlog item path), returns path only.
- Flat plan: `reviewer` (L, stance reviewer) reviews it against item, its `[high]` findings go to one revise call (M).

#### 2e. Plan check and split

- Plan is a level-1 plan (it has a `## Slices` section), returned by the planner or found by `Plan:`: read `references/planning.md` and follow it instead of the plan check and flat split below.
- Plan check, by you: every task has Files, Interfaces and `Blocked by`, fits the task-size cap (one behaviour + its test per Agent call, ≤2 non-test files; docs-only call: no file cap, one topic; batched same-shape call: no file cap, every file's change listed line-by-line in the brief).
- Plan check consistency: each Consumes matches, by exact name and shape, a Produces of a task its `Blocked by` names, or copies a seam-table line verbatim.
- Gap, oversized task or mismatch: revise call (M); design choice: ask user.
- With plan: one plan task = one Agent call.
- Exception: small same-shape tasks (the same narrow edit repeated across files, no test worth its own review gate) batch into one Agent call - one brief pastes each batched task verbatim, verified and reviewed as one diff.
- Plan declined: split each todo into calls per the same task-size cap.
- Plan declined: map each call to files it touches and calls it depends on.
- Calls with disjoint files and no dependency (with plan: `Blocked by` all done - dispatch by frontier, not waves) become separate tasks, run parallel; rest stay in one task, sequential in plan or dependency order.
- Sequential task runs in item's worktree.
- Each parallel task gets own branch + task worktree `.worktrees/<item-slug>-<task>` from item branch's HEAD.

#### 2f. Resume

- Resume (plan and task split already approved, worktree and claim already exist): before any call, read plan's `Task <N>: done <sha>` lines, check each sha is in the item worktree's `git log`, and `git status --porcelain` is empty.
- Do not rerun plan check.
- Clean resume: state in one line 'done: <N list>, next: <N>' and continue directly at first task without a done line without waiting on the gate in 2g.
- Mismatch (sha missing, dirty tree): ask user.
- Unapproved plan or new plan: run plan check and split gate.

#### 2g. Fresh split

- Fresh split: before launch, state split (task, calls, files, depends-on) and plan path to user in ≤5 lines and wait.
- Approved: step 3.
- Changes asked: revise call (M) with user's words, then ask again.
- Plan declined: drop it, split without it, state new split, then step 3.

### 3. Implement

- Implement: implement and fix calls use `subagent_type: luna-bank:implementer` (opencode: `implementer`; model band from `pick-model`, via Agent `model` param); name the task worktree in the brief.
- Calls within task run sequentially in its worktree, dependency order: no brief states as done what later call creates.
- With plan: each brief pastes its plan task verbatim (Files, Interfaces, Steps with `Expected:`) and every `Ruling:` line touching it.
- Plan declined, 2+ calls share interface: before task's first call, list one line per interface, call producing it, calls consuming it, exact name and shape; each brief pastes its lines verbatim.
- Conflict between two calls' lines: settle before launch, ask user if design choice.
- Before writing each implement or fix brief, run `Skill({ skill: 'implementer-brief' })`; it owns what the brief holds.
- Orchestrate stays verifier-only: the brief states what test to add, the implementer decides the red-green flow; never move test-writing steps into orchestrator or verifier prompts.

### 4. Verify

- Verify after every implement or fix call, in its worktree, before next.
- Before call, record `git rev-parse HEAD` as `<base>`.
- After: `git diff --stat <base>..HEAD` lists only brief's files (else fix call); run project's own test/lint/build commands; grep each deletion or rename subagent reports; report pass/fail + first error only.
- With plan: compare each step's `Expected:` with real output; code wrong: fix call; plan wrong: append `Ruling: Task <N>: <change, why>` to plan.
- Every new test must have failed on assertion, not missing module or import, at code before call: judge by the red output the implementer pasted in its report (the Test section of `agents/implementer.md`); missing-module failure or no red evidence = vacuous, fix call.
- `git stash` forbidden.
- Subagents commit own call; you merge.
- Red: fix call.
- Green, with plan: append `Task <N>: done <sha>` to plan (parallel task: after its merge below); new session resumes at first task without that line.
- Parallel batch done: merge each task branch into item's worktree, re-run these checks there, commit merge on green, then remove each task worktree whose `git status --porcelain` empty.
- Merge conflict: fix call (back to 3) in item's worktree, brief holds both branches' intent and conflicting hunks.

### 5. Review

- Review range `origin/main...HEAD` (after `git fetch`).
- Diff touches code: `code-review` skill, args `origin/main <backlog item path>`.
- Docs, skills or specs only: `reviewer` (M, stance reviewer) gets range, only task in user's words and the plan's `Ruling:` lines, plus "flag anything beyond the ask".
- One `reviewer` agent per artifact, never two artifacts in one call; multiple artifacts get parallel reviewer calls.
- Name step 4's test command in the review call's prompt, for `code-review` and `reviewer` alike.
- A report whose findings cite no `cmd→result` for it is unverified: say so in the PR body, no re-run.
- You triage each finding: blocking = reviewer `[high]`, or code-review's hard Standards violation or any Spec finding; gets fix call (back to 3, finding's text and repro in brief).
- Rest (`UNVERIFIED`, lower severity, judgement calls) go to the PR body or the claimed item's Todo, unless user asks to fix.
- Max 2 rounds (simple tier: max 1 round), then ask user.

### 6. Push and PR

- Ask user before push/PR.
- On yes: `git fetch && git merge origin/main` in worktree, re-run step 4, then `git push -u origin <branch>`, write PR body with `Skill({ skill: 'pr' })`, listing every `Ruling:` line of plan, create PR, give PR link to user.
- The PR body and final report quote every pass/fail or count claim as `cmd→result` from step 4's real output; no unmeasured counts.
- Stacked PR: when a base PR merges, retarget the child PR to main before merging it; a dependent task branches from the parent branch and waits only until the parent has an open PR.

### 7. End

- Ask user to run `/handoff` (unfinished; you cannot invoke it).
- Merged: `backlog sync` closes it (`protocol/backlog.md`).
- Remove merged worktrees only if `git status --porcelain` empty there.

## Auto checkpoints (auto only)

| Stop point (attended) | Auto mode |
|---|---|
| `### 1. Decide` blocking ambiguity, plain clarification | Idea phase step 1, then Option choice on the readings; take the winner |
| Scope gate (loop intro, on user request) | Idea phase step 1 replaces it |
| `### 1. Decide` option decision | Option choice on the options; take the winner |
| `#### 2a. Item and worktree` several items given | Take the item the goal names, else the first |
| `#### 2e. Plan check and split` design choice | A design choice found at plan check or by a simple-tier implementer escalates the task to complex (2c escalation); then Option choice on the plan |
| `#### 2f. Resume` sha missing | Redo that task and every later one |
| `#### 2f. Resume` dirty tree | Another session may own it: write the final report and stop |
| `#### 2g. Fresh split` approval wait | Simple tier: main session's brief split stands as approval (no plan review, no user ask); continue at step 3. Complex tier: the plan's one review (2d, or `planning.md` step 5 for a slice plan) stands as approval; continue at step 3 |
| `planning.md` step 1 show level 1 and stop | That step's one review stands as approval; continue at step 2 |
| `planning.md` step 1 design choice | Option choice; write the winner into the proposal first, then one revise call |
| `planning.md` step 1 wrong proposal line, or `planning.md` step 6 result contradicts a proposal decision | Option choice; write the winner into the proposal, then re-plan from `planning.md` step 1 |
| `### 3. Implement` conflicting interface lines | Option choice on the interface lines, written to a file |
| `### 5. Review` triage and "max 2 rounds, then ask" | Simple tier: one M `reviewer` for docs, skills, specs; complex tier: M and L reviewers (`code-review` for code in both). Round limit: step 5. Fix real defects only (bug, factual error, contradiction, goal miss), each via a fix call (step 3, then step 4); nits, UNVERIFIED and beyond-the-ask findings go to the PR body; a further round only when the previous one had blocking findings and the limit allows, on the fixed diff; blocking findings left after the last round: fix call, then name them in the final report instead of asking |
| `### 6. Push and PR` ask before push or PR | Run step 6's on-yes path |
| `### 7. End` ask the user to run `/handoff` | Name that follow-up in the final report |

## Done (auto only)

- Tests and checks pass; PR open after step 5's review; no review after the PR opens. Or an Idea phase stop at step 2 or 3.
- A task needing more than 3 fix calls for its own tests and checks (step 5 review fixes excluded): final report, stop.
- Ask the user nothing except under Still asks; message the user at done or at a stop (final report); the one-line progress replies of the reply discipline stay.
- The last action before the final report: run Bash `echo auto-mode-off`.
- The final report names each follow-up (`backlog done`, `/handoff`) as a command the user may run, never as a question.

## Still asks (auto only)

- **Merge**: the final report asks for explicit approval.
- **Irreversible or outward-facing action** beyond the user's stated goal (force push, delete, message, publish): confirm first.
