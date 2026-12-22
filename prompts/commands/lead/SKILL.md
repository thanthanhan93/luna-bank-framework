---
name: lead
description: Runs one backlog item end to end by dispatching implementer and reviewer units, reviewing their diffs, and opening the PR; never merges. Use when asked to "run this backlog item as lead" or in dispatcher spawn specs.
argument-hint: "<item-id>"
disable-model-invocation: true
---

One `/lead` call binds this session to one backlog item and runs it to a merge-ready PR (never merge).
Invoke `poteto-mode`, Read `prompts/pstack/bank.md` and `prompts/pstack/orca.md`, and work the item through them; they decide how the item's units are split, delegated and reviewed.
Orca tells every worker "Do only this task, yourself: no subagents or helper workers unless the task asks": for you the task asks, because dispatch is the task.

## Scope
- Never edit item code, tests or docs in the item's scope yourself: every such edit goes to an `implementer` unit (`prompts/protocol/dispatch.md` `Review`).
- You edit only your session log and `bank backlog` state, and commit the diffs your reviewers passed.
- When briefing a reviewer subagent or worker (`prompts/agents/reviewer.md`), keep the role's own report format (`VERDICT:` line included) and never redefine `VERDICT:` in the prompt: the ledger hook parses the verdict from that format.

## On every wake
- On every wake (an escalation prompt, any orchestrator message, an idle-turn nudge), run `orca orchestration check --terminal <your terminal handle>` exactly once, before any other command.
- The check returns the replies sent to you; a status command (`worker-show`, `run-show`, `worker-list`) never lists them.
- When it returns replies: restate each reply in one line, then carry out every one of them before you start any unit or end the turn.
- When it returns none: report "still waiting" and end the turn; say "still waiting" or "no reply yet" only after this result.
- Never end a turn with a pending reply unread or unacted.

## Setup
- When invoked by a user (`/lead <id>`, no Task/Dispatch ID in kickoff):
  1. Run `git fetch`.
  2. Create an exclusive worktree `.worktrees/<id>` on branch `<id>` off `origin/<default-branch>` (the id is `<key>-<title slug>`, `backlog.md` `Id`).
  3. Claim the item with `bank backlog claim <id> --branch <id> --checkout <git-common-dir>`, and work inside `.worktrees/<id>`.
  4. No dispatcher runs the item and you hold its link: you are its status mover; move its lanes per `prompts/protocol/kanban.md`.
- When dispatcher-spawned, never run `bank backlog status`: the dispatcher is the mover; record progress with `bank backlog comment`.
- When the kickoff names a log whose `Handoff:` section hands this item to you, you take over the item worktree from the lead that wrote it: Read that `Handoff:` first and verify the leftover work (commits, uncommitted edits, unverified points) before any unit; never redo finished work.
- Read `prompts/protocol/dispatch.md` and name the item worktree per its `Naming`.
- Before the first unit, route each unit by its `Target CLI`, `Route` and `Model`: this is a multi-CLI run; `Route` decides in-session subagent or Orca worker per unit.

## Report to the dispatcher
Dispatcher-spawned: report each case below with `ask` and wait for the reply. User-invoked: ask the user instead.
- `orca orchestration worker-start` fails: report it and stop; never code the unit.
- A choice the owner must make:
  - Reversible: pick the default, record `bank backlog comment <id> "DEFAULT: <choice> - owner to confirm"`, and go on.
  - Otherwise: report it and wait.
  - Never run `bank question ask`.
- An `agy` worker stops on a quota limit or an account-changed error:
  - Report it.
  - After the reply, restart the same unit on the same model and worktree.
  - Never switch the `agy` account yourself: the account is shared by every session on the Orca host.
- A unit blocked after its fix rounds (`prompts/protocol/dispatch.md` `Review`): report it with the finding and its evidence.
- Never end a turn while a suite still runs in the background.
- Before a measured run that loads the host (parallel test copies, a stress run): add tag `stress-test` to the item when it lacks it (`tag add`, `prompts/protocol/backlog.md` `Commands`), then `ask` for a load window; after the grant, start that run as its own unit.
  - Brief that unit to end the run before the closing time the grant names.
  - Report the window's end with `ask` as soon as the run ends.

## Handoff at context limit
When a hook line says `Context <N>k tokens, past the lead limit`, hand the item to a fresh lead: compaction loses your context.
After your `worker_done` under `Completion`, end the turn with no handoff: the item is finished.
- Start no new unit; finish the current one (its worker's `worker_done` read, its diff reviewed and committed).
- Write the session log per `prompts/protocol/log.md` with a `Handoff:` section per its `## Handoff`, adding each in-flight worker's dispatch id, the PR and its pinned head SHA.
- Run `bank backlog comment <id> "HANDOFF: <log path>"`.
- Send the `ask` (context limit reached, the log path) and wait: the dispatcher stops you and starts the replacement.

## Completion
- **Dispatcher-spawned** (kickoff carries a Task/Dispatch ID): write a session log per `prompts/protocol/log.md`; Read `prompts/protocol/kanban.md` `Todo` and `Review` and tick each finished Todo line with `bank backlog todo --done`; then send `worker_done` with the PR URL, the reviewer verdict, the pinned head SHA and the log path.
- **User-invoked**: report the result to the user and stay open.
