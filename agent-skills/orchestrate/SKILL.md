---
name: orchestrate
description: Run this session as coordinator for building any project - delegate, pick models, worktree per task, review, PR + report. User invokes /orchestrate; pair with /goal for the done condition.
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
2. Split into tasks. Input is one backlog item (its Todo list) or an ad-hoc request (`bank backlog add "<title>"` first, so it is also one item). Map each todo to the files it touches and the todos it depends on; todos with disjoint files and no dependency become separate tasks, run in parallel; dependent or file-sharing todos stay in one task, sequential. One task = one branch + worktree `.worktrees/<task>`, from `origin/main` after `git fetch`. Several tasks: integration worktree `.worktrees/<item>-integration`, and claim the item once from there (one task: claim from its worktree, `bank backlog claim <id>`) before work starts. Before launching, state the split (task, todos, files, depends-on) to the user in ≤5 lines.
3. Implement: split each task into Agent calls per the `subagent-task-size` rule; S for a well-defined call, M otherwise.
   Calls within a task run sequentially in its worktree.
   Every implement or fix brief holds: files it may touch (nothing else), behaviour, test to add, the decision verbatim, spec and code pointers as line ranges (`proposal.md:146-182`, `curate.mjs:208-295`), and this block verbatim:
   ```
   Before editing, list with `file:line` in the report (this list is outside the report's line limit):
   - every caller/consumer of what you change: kept working or changed here;
   - spec findings touching the same code: an assertion shows each still holds;
   - edge cases of each new input that can occur (e.g. empty, malformed, quoting/non-ASCII, missing, concurrent writer): a test each.
   Brief contradicts the code or itself, or a needed fact is missing: stop and report it as a blocker before editing.
   ```
   A report's deviation, assumption or blocker that touches a later call's file or function: paste it verbatim into that brief.
4. Verify in the worktree after every implement or fix call, before the next one: run the project's own test/lint/build commands; plus `bank check`; judge by exit code and real output, never the subagent's word; grep each deletion or rename the subagent reports; report pass/fail + first error only.
5. Review the range `origin/main...HEAD` (after `git fetch`). Diff touches code: the `code-review` skill, args `origin/main <backlog item path>`. Docs, skills or specs only: `critic` (M, stance reviewer) gets the range and only the task in the user's words, plus "flag anything beyond the ask".
   You triage each finding: blocking = critic `[high]`, or code-review's hard Standards violation or any Spec finding; it gets a fix call (back to 3, the finding's text and repro in the brief). The rest (`UNVERIFIED`, lower severity, judgement calls) goes to the PR body or `bank backlog add`, unless the user asks to fix it. Max 2 rounds, then ask the user.
6. Several tasks: merge task branches into integration, re-run step 4 there. A merge conflict: a fix call (back to 3) in the integration worktree, brief holds both branches' intent and the conflicting hunks. One task: its branch is the PR branch.
7. Ask the user before push/PR.
   On yes: `git fetch && git merge origin/main` in the worktree, re-run step 4, then `git push -u origin <branch>`, write the PR body with `Skill({ skill: 'pr' })`, create PR plus the PR link to the user.
8. End: bank log + ask the user to run `/handoff` (unfinished; you cannot invoke it) or `bank backlog done <id>` (merged); remove merged worktrees only if `git status --porcelain` is empty there.
