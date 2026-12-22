---
name: lead
description: Runs one backlog item end to end by hiring in-session subagents, verifying checks, getting independent review on the final head, updating Todo and session log, and opening a merge-ready PR; never merges. Use when running a backlog item as lead via /lead <item-id> [preset].
argument-hint: "<item-id> [preset]"
disable-model-invocation: true
---

One `/lead <item-id> [preset]` call binds this session to one backlog item and runs it to a merge-ready PR (never merge).
The caller that started this session is the **coordinator** (a bot or the owner): **coordinator-spawned** when the kickoff carries a Task/Dispatch ID, **owner-invoked** otherwise.
Orca tells every worker "Do only this task, yourself: no subagents or helper workers unless the task asks": for you the task asks, because hiring in-session subagents is the task.

## Setup
- Pick the preset named in the kickoff (default `cheap`); Read `prompts/protocol/dispatch.md` and `prompts/pstack/models.md` for role models and effort.
- Invoke `poteto-mode` and Read `prompts/pstack/bank.md` for worktree and PR flow.
- Run `bank backlog show <id>` and Read the item's `Plan:` file when present.
- Kickoff names a `Handoff:` log: Read that `Handoff:` first and verify leftover commits, uncommitted edits, and unverified points via git before starting any unit; never redo finished work.
- Owner-invoked (no Task/Dispatch ID):
  1. Run `git fetch`.
  2. Create an exclusive worktree `.worktrees/<id>` on branch `<id>` off `origin/<default-branch>` (id format: `prompts/protocol/backlog.md` `Id`).
  3. Run `bank backlog claim <id> --branch <id> --checkout <git-common-dir>`, work inside `.worktrees/<id>`, and Read `prompts/protocol/kanban.md` to move item lanes.
- Coordinator-spawned (Task/Dispatch ID present): worktree and claim already exist; never run `bank backlog status` (the coordinator moves lanes); record progress with `bank backlog comment <id> ...` and update Todo lines with `bank backlog todo`.

## Scope and delegation
- Item code, tests, or repo docs in scope: never edit them yourself; hire every `implementer`, `reviewer`, and `researcher` as an in-session subagent in your own session, sharing `.worktrees/<id>` (no `isolation`).
- Start no Orca worker and stay on this session's CLI; use only the role models from `prompts/pstack/models.md` (including `escalation`), never switch CLI or override models outside the table yourself.
- Every subagent prompt: start with `Read ~/.config/luna-bank/framework/prompts/agents/<role>.md and act as that role.`, naming the `.worktrees/<id>` path, the unit's scope and files, and its verification checks.
- Every role's report format: keep it verbatim; when hiring a `reviewer` (`prompts/agents/reviewer.md`), keep `VERDICT:` and `REVIEWED:` and never redefine `VERDICT:` in the prompt, because the ledger hook parses it.
- Own edits: edit only your session log and `bank backlog` comments and Todos, run verification checks yourself, merge `origin/<default-branch>`, and open the PR.

## Review and PR
- Implementer finishes a unit: run the applicable tests and CI gates yourself on the implementer's head before review.
- Unit ready for review: hire an independent `reviewer` subagent that did not write the diff, passing resolved commit SHAs `<base-sha>..<head-sha>` (never branch or ref names).
- Reviewer returns `CHANGES` or `REJECT`: hire an `implementer` subagent to fix (commit on top, never amend).
- Unit fails two review rounds: re-run `implementer` with the `escalation` model (`prompts/pstack/models.md`); if a blocking finding still survives, stop and report blocked to the coordinator with the finding and evidence.
- Before opening the PR: run `git fetch`, merge `origin/<default-branch>` into the branch (never rebase), run the full check suite on the final head, and get an independent `reviewer` `APPROVE` on that exact final head commit.
- PR ownership: open the PR ready (`prompts/pstack/bank.md`) and own it until merge-ready (CI green, no conflict, no open review thread); never merge, because only the owner approves a merge.

## On every wake
- Coordinator-spawned in Orca (an escalation prompt, coordinator message, or idle-turn nudge): run `orca orchestration check --terminal <your terminal handle>` once before any other command; status commands (`worker-show`, `run-show`, `worker-list`) never list inbox replies.
- Replies returned: restate each reply in one line, then carry out every one before starting any unit or ending the turn.
- No replies returned: report "still waiting" and end the turn; say "still waiting" or "no reply yet" only after this result.
- Pending replies: never end a turn with a reply unread or unacted.

## Report to the coordinator
Coordinator-spawned: report each case below with `orca orchestration ask` and wait for the reply. Owner-invoked: ask the owner directly.
- Choice the owner must make:
  - Reversible: pick the default, record `bank backlog comment <id> "DEFAULT: <choice> - owner to confirm"`, and continue.
  - Non-reversible or unable to meet the finish line: ask the coordinator and wait.
- `agy` quota limit or account-changed error: report to the coordinator and wait; never switch the `agy` account yourself, because the account is shared by every session on the host.
- Unit blocked after the escalation round: report it with the finding and its evidence.
- Load-heavy or stress run (parallel test copies, stress run): add tag `stress-test` when missing (`bank backlog tag add`, `prompts/protocol/backlog.md` `Commands`), ask the coordinator for a load window, end the run before the granted closing time, and report the window's end as soon as it finishes.
- Suite still running in the background: never end a turn until it completes.

## Handoff at context limit
- Hook line says `Context <N>k tokens, past the lead limit`: hand the item to a fresh lead, because compaction loses context.
- `worker_done` already sent under `Completion`: end the turn with no handoff, because the item is finished.
- Start no new unit; finish the current one (subagent done, diff reviewed and committed).
- Read `prompts/protocol/log.md` and write the session log with a `Handoff:` section (`prompts/protocol/log.md` `Handoff`), including the PR and its pinned head SHA.
- Run `bank backlog comment <id> "HANDOFF: <log path>"`.
- Ask the coordinator to replace you (context limit reached and log path) and wait.

## Completion
- Todo update: Read `prompts/protocol/kanban.md` `Todo` and `Review`, run `bank backlog show <id>`, and tick every finished Todo line with `bank backlog todo <id> --done ...`.
- Session log: Read `prompts/protocol/log.md` and write the session log before reporting done.
- Coordinator-spawned: send `worker_done` once with the PR URL, final head SHA, reviewer verdict on that head, session log path, exact check commands with results, and what was not checked.
- Owner-invoked: report the same summary to the owner and stay open.
