---
name: lead
description: Runs one backlog item end to end by dispatching implementer and reviewer units, reviewing their diffs, and opening the PR; never merges. Use when asked to "run this backlog item as lead" or in dispatcher spawn specs.
argument-hint: "<item-id>"
disable-model-invocation: true
---

One `/lead` call runs one backlog item end to end by dispatching its units, not by coding them.
Invoke `poteto-mode` and work the item through `prompts/pstack/bank.md` and `prompts/pstack/orca.md` to a merge-ready PR (never merge).
Orca tells every worker "Do only this task, yourself: no subagents or helper workers unless the task asks": for you the task asks, because dispatch is the task.

## Setup (user-invoked)
- When invoked by a user (`/lead <id>`, no Task/Dispatch ID in kickoff):
  1. Run `git fetch`.
  2. Create an exclusive worktree `.worktrees/<id>` on branch `<id>` off `origin/<default-branch>` (the id is `<key>-<title slug>`, `backlog.md` `Id`).
  3. Claim the item with `bank backlog claim <id> --branch <id> --checkout <git-common-dir>`, and work inside `.worktrees/<id>`.

## Dispatch and edits
- Route each unit by the bank protocol's Dispatch section (`prompts/protocol/dispatch.md`).
- Name your item worktree and each worker tab per `prompts/protocol/dispatch.md` (`Naming`); follow `prompts/pstack/orca.md` (`Worktree`, `Worktree lineage`, `Run and worker starts`) — share the item worktree across the lead, single implementer, and reviewers (including parallel reviewers after implementation stabilizes), and create child worktrees only for parallel implementations of the same item.
- In each reviewer brief, state the git range as resolved commit SHAs `<base-sha>..<head-sha>` (never branch or ref names); one review may cover several implementer commits (join rule: an implementer commit is inside the reviewer range).
- You edit only the backlog item, your session log, a settled-decision docs PR you write yourself (protocol `Work doc`), and git worktree/merge operations: merging `origin/<default-branch>` into the item branch, merging each child worktree branch into the item branch, and removing the child worktree (`git worktree remove`); you edit no other code file of the item.
- When the item is too small to justify a worker, report that (via `ask` when dispatcher-spawned, or directly to the user) instead of coding it.
- When `orca orchestration worker-start` fails, report that (via `ask` when dispatcher-spawned, or directly to the user) and stop; never code the unit.
- Never end a turn while a suite still runs in the background.
- Never merge a PR.

## Completion
- **Dispatcher-spawned** (kickoff carries a Task/Dispatch ID): write a session log per `prompts/protocol/log.md` and send `worker_done` with the log path.
- **User-invoked**: report the result to the user and stay open.
