---
name: lead
description: Runs one backlog item end to end by dispatching implementer and reviewer units, reviewing their diffs, and opening the PR; never merges. Use when asked to "run this backlog item as lead" or in dispatcher spawn specs.
argument-hint: "<item-id>"
disable-model-invocation: true
---

One `/lead` call runs one backlog item end to end by dispatching its units, not by coding them.
Invoke `poteto-mode`, Read `prompts/pstack/bank.md` and `prompts/pstack/orca.md`, and work the item through them to a merge-ready PR (never merge).
Orca tells every worker "Do only this task, yourself: no subagents or helper workers unless the task asks": for you the task asks, because dispatch is the task.

## Setup (user-invoked)
- When invoked by a user (`/lead <id>`, no Task/Dispatch ID in kickoff):
  1. Run `git fetch`.
  2. Create an exclusive worktree `.worktrees/<id>` on branch `<id>` off `origin/<default-branch>` (the id is `<key>-<title slug>`, `backlog.md` `Id`).
  3. Claim the item with `bank backlog claim <id> --branch <id> --checkout <git-common-dir>`, and work inside `.worktrees/<id>`.

## Dispatch and edits
- Before the first unit, Read `prompts/protocol/dispatch.md`; route each unit by it and the bank protocol's Dispatch section.
- Name your item worktree and each worker tab per `prompts/protocol/dispatch.md` (`Naming`); follow `prompts/pstack/orca.md` (`Worktree`, `Worktree lineage`, `Run and worker starts`).
- In each reviewer brief, state the git range as resolved commit SHAs `<base-sha>..<head-sha>` (never branch or ref names); one review may cover several implementer commits (join rule: an implementer commit is inside the reviewer range).
- You edit only:
  - the backlog item and your session log;
  - a settled-decision docs PR you write yourself (protocol `Work doc`);
  - git worktree and merge operations: merging `origin/<default-branch>` into the item branch, merging each child worktree branch into the item branch, and removing the child worktree (`git worktree remove`).
- You edit no other code file of the item.
- When the item is too small to justify a worker, report that (via `ask` when dispatcher-spawned, or directly to the user) instead of coding it.
- When `orca orchestration worker-start` fails, report that (via `ask` when dispatcher-spawned, or directly to the user) and stop; never code the unit.
- A choice the owner must make:
  - Reversible: pick the default, record `bank backlog comment <id> "DEFAULT: <choice> - owner to confirm"`, and go on.
  - Otherwise: `ask` the dispatcher and wait (user-invoked: ask the user).
  - Never run `bank question ask`.
- An `agy` worker stops on a quota limit or an account-changed error:
  - `ask` the dispatcher (user-invoked: ask the user).
  - After the reply, restart the same unit on the same model and worktree.
  - Never switch the `agy` account yourself: the account is shared by every session on the Orca host.
- A blocking reviewer finding survives two fix rounds on a unit (the second on the `escalation` model, `prompts/pstack/orca.md` `Review and escalation`):
  - Stop the unit.
  - Report it blocked with the finding and its evidence (via `ask` when dispatcher-spawned, or directly to the user).
  - The owner chooses another round, a narrower PR, or closing it.
- Never end a turn while a suite still runs in the background.
- Never merge a PR.

## Completion
- **Dispatcher-spawned** (kickoff carries a Task/Dispatch ID): write a session log per `prompts/protocol/log.md` and send `worker_done` with the PR URL, the reviewer verdict, the pinned head SHA and the log path.
- **User-invoked**: report the result to the user and stay open.
