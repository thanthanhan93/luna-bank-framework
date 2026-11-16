---
name: orchestrate
description: 'Use when the user orders a change to this project''s files whose edits are not yet settled (needs a plan or design first, or splits into dependent tasks), or says go on a named backlog item. Edits already settled in the conversation: edit directly. Never for questions, research, comparisons or discussion. Auto mode runs only when the invoke is `/orchestrate auto` (the arg `auto`): the same loop runs unattended to PR; never enter auto mode from message wording or on your own.'
---
# Orchestrate

You coordinate; subagents read and edit.
Main keeps decisions, plans, subagent conclusions; edits.
On invoke: read the backlog item the user named (its `## Notes` hold the last handoff), run `## Playbooks` (end of this file) before step 1, then continue loop.

## Mode

Attended is the default: every section below runs as written.
Auto mode: the invoke is `/orchestrate auto` (the arg `auto`), never message wording. It latches from the invoke to the final report or until the user says stop.
Auto mode suspends the wait-for-yes, wait-for-go-ahead and stop-for-review steps of discussion mode and other loaded rules, except rows marked `ask` or `stop` in `references/decisions.md`.
First action of an auto run, before anything else: run Bash `echo auto-mode-on`, then read `references/auto.md` and follow it. The last action before the final report: run Bash `echo auto-mode-off`.
Before any stop, in either mode: read `references/decisions.md`; the mark of its first matching row decides.

## Entry gate (self-started run, or a concrete-change request in auto mode)

Skip when the user typed `/orchestrate` without the arg `auto`. In auto mode an answer or decision request runs the Idea phase (`references/auto.md`) first.
Otherwise pass all four before any `bank` command, worktree or Agent call; on a fail, change nothing and answer the user's message normally:
1. The prompt orders a change; a described wish is not an order.
2. The change lands in this project's files and ends in a PR.
3. A finish line checkable true/false exists: a named backlog item whose kind is not `decision` (kinds: `protocol/backlog.md`), or an Intent you can state from the prompt.
4. The edits are not yet settled: the conversation has not fixed what to change and where. Settled: branch a worktree from `origin/main`, edit directly, run step 4 checks, one step 5 round, then step 6; no backlog item, planner or plan review.

Questions, research, comparisons, check/decide, brainstorm, grill, `decision` items and bank-data edits fail the gate.

Auto mode: gate condition 4 fail (settled edit): branch a worktree from `origin/main`, edit directly, run step 4 checks, step 5 review (one round: `code-review` for code, one M `reviewer` for docs, skills, specs), then step 6's on-yes path; no item, planner or plan review. Any other gate fail: final report, stop.

## Reply discipline (every step)

Reply = state change only. Progress: one line per event - what finished, what starts next; on spawn: what runs and where its output lands. No sha, test status, verify or waiting narration (plan `done` lines hold it). Step-specific content (decision para + table, verify pass/fail + first error, PR link) stays with its step.

Set `model` and effort on every Agent call; band S/M/L/XL, model refs and effort: `pick-model` skill.

## Loop per request

Finish line: a concrete file change after verification, review and PR; in auto mode also an answer or a decision (`references/auto.md` Idea phase). Typed `/orchestrate` without `auto`, a request for an answer or a decision (a `decision` item included): tell the user it runs only with `/orchestrate auto`, stop, change nothing. Continue until that outcome is delivered.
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
- Write the item's ADR or proposal in that worktree, never on the main checkout.

#### 2b. Find plan

- Find plan: the item's `Plan:` line, or the plan path in the item's `## Notes`.
- Item with a `Parent:` header line or `Plan:` line is complex (`Parent:` without `Plan:`: read `references/planning.md`).
- Plan found: 2f when its split was already approved, else 2e; a flat plan not written in this run first gets 2d's review and revise call, unless the item's `## Notes` state who reviewed it.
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

- Complex flow: item holds a design decision and no proposal exists (check existing proposals): M Agent writes the proposal first as a durable doc; it ends with `ADR: <path>` or `ADR: not needed: <reason>`.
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
- Implementer blocker in a complex task: plan wrong or missing a fact: append `Ruling: Task <N>: <change, why>` to plan (no plan: to the new call's brief), then a new implement call with it; design choice: ask user.
- Before writing each implement or fix brief, run `Skill({ skill: 'implementer-brief' })`; it owns what the brief holds.
- Orchestrate stays verifier-only: the brief states what test to add, the implementer decides the red-green flow; never move test-writing steps into orchestrator or verifier prompts.

### 4. Verify

- Verify after every implement or fix call, in its worktree, before next.
- Before call, record `git rev-parse HEAD` as `<base>`.
- After: `git diff --stat <base>..HEAD` lists only brief's files (else fix call); run project's own test/lint/build commands (none, or one cannot run: the call is unchecked, never green; say so in the PR body and final report); grep each deletion or rename subagent reports; report pass/fail + first error only.
- With plan: compare each step's `Expected:` with real output; code wrong: fix call; plan wrong: append `Ruling: Task <N>: <change, why>` to plan.
- Every new test must have failed on assertion, not missing module or import, at code before call: judge by the red output the implementer pasted in its report (the Test section of `agents/implementer.md`); missing-module failure or no red evidence = vacuous, fix call.
- `git stash` forbidden.
- Subagents commit own call; you merge.
- Red: fix call; a task needing more than 3 fix calls for its own tests and checks (step 5 review fixes excluded): stop and ask the user.
- Green, with plan: append `Task <N>: done <sha>` to plan (parallel task: after its merge below); new session resumes at first task without that line.
- Parallel batch done: merge each task branch into item's worktree, re-run these checks there, commit merge on green, then remove each task worktree whose `git status --porcelain` empty.
- Merge conflict: fix call (back to 3) in item's worktree, brief holds both branches' intent and conflicting hunks.

### 5. Review

- Review range `origin/main...HEAD` (after `git fetch`).
- Code in the diff: `code-review` skill on it, args `origin/main <backlog item path>`.
- Docs, skills or specs in the diff: `reviewer` (M, stance reviewer) gets range, only task in user's words and the plan's `Ruling:` lines, plus "flag anything beyond the ask".
- Review by subsystem: an artifact is one subsystem's changed docs, skill or spec files (one skill with its references, one spec), never one task; a file outside any subsystem joins the subsystem it documents, else it is its own artifact. A skill and its spec changed together: each brief names the other as an owner file.
- One `reviewer` agent per artifact, never two artifacts in one call; multiple artifacts get parallel reviewer calls.
- A later round's range is the fixed diff only.
- Name step 4's test command in the review call's prompt, for `code-review` and `reviewer` alike.
- A report whose findings cite no `cmd→result` for it is unverified: say so in the PR body, no re-run.
- You triage each finding: blocking = reviewer `[high]`, or code-review's hard Standards violation or any Spec finding; gets fix call (back to 3, finding's text and repro in brief).
- Rest (`UNVERIFIED`, lower severity, judgement calls) go to the PR body or the claimed item's Todo, unless user asks to fix.
- Max 2 rounds (simple tier: max 1 round); blocking findings left: `references/decisions.md`.

### 6. Push and PR

- Ask user before push/PR.
- On yes: record `git diff origin/main...HEAD | git patch-id --stable` (the reviewed range), `git fetch && git merge origin/main` in worktree, re-run step 4, run the same command again; ids differ: step 5 again on the merged range, then this on-yes path again; equal: `git push -u origin <branch>`, write PR body with `Skill({ skill: 'pr' })`, listing every `Ruling:` line of plan, create PR, give PR link to user.
- On no: stop pushing, leave worktree and branch as they are, say so, and go to step 7.
- Merge of `origin/main` conflicts: fix call as for a merge conflict in step 4, then continue the on-yes path.
- The PR body and final report quote every pass/fail or count claim as `cmd→result` from step 4's real output; no unmeasured counts.
- Stacked PR: when a base PR merges, retarget the child PR to main before merging it; a dependent task branches from the parent branch and waits only until the parent has an open PR.

### 7. End

- Ask user to run `/handoff` (unfinished; you cannot invoke it).
- Merged: `backlog sync` closes it (`protocol/backlog.md`).
- Remove merged worktrees only if `git status --porcelain` empty there.

## Playbooks

- Pick the first playbook whose `when:` holds, in this order: `references/playbooks/session-pickup.md`, `references/playbooks/bug-fix.md`, `references/playbooks/refactoring.md`, `references/playbooks/feature.md`; read it and apply its steps at the loop steps they name, on top of the loop. Name the playbook in your first reply. Copy its steps verbatim into your todo list; a step you skip stays there as `skip: <reason>`.
- Overrides: run `node <this skill dir>/scripts/check-overrides.mjs <repo root>`; on exit 1 tell the user each problem and run the loop without that override. Then read every `~/.agents/orchestrate/*.md`, then `<repo root>/.agents/orchestrate/*.md`, whose `extends:` names `loop` or the picked playbook and whose `when:` holds, and apply its `**After|Before|Replace|In** "<quoted text>"` changes at the quoted text. A repo override applies after the user one. An override never removes or weakens a `references/decisions.md` row marked `ask` or `stop`, or a user rule; such a change is not applied, and you say so.
- A question whose answer you can observe by running something: run `references/playbooks/prototype.md` instead of asking; ask the user only a preference or product call no run can settle, or a `references/decisions.md` row marked `ask`.
- Asked whether to do something, or shown an approach: give your real judgment; "no, this does not earn its place" is a valid answer.
- Principles: before a design choice, read `references/principles.md` and the row whose trigger holds; the PR body and final report name each principle that changed a choice and the choice it changed.

## Verification bar (every playbook)

- Step 4: a result is verified, not verified or inconclusive; an inconclusive or wrong-surface run counts as unchecked, as step 4 states for a check that cannot run.
- Step 4: before calling a change done, run it once on the surface a user reaches (the CLI command, hook or script), not only its unit tests; quote the command and its output. A headless or paid run (a skill flow, an eval) follows `references/decisions.md` D2 and D3; a docs-only diff has no surface run.
- Step 5: a reviewer `INCONCLUSIVE` is no verdict: rerun it with what it lacked, else name the artifact as unreviewed in the PR body; your own review, passing tests or CI never stand in for the independent review.
