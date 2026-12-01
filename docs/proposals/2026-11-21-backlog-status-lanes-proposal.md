# Backlog status lanes: an explicit status per item for the dispatcher

Source: owner discussion 2026-11-21 (backlog item `task-board-for-pstack-orca`).
Evidence: `~/bank/docs/luna-bank-framework/reports/2026-11-21-beads-probe-report.md`.
Spec owner: `protocol/backlog.md` (item format) and `protocol/glossary.md` (`Item status`); this proposal states the change, the spec edits restate nothing from here.

## Goal

When a task stops unfinished, the owner sees which phase it is in, where it is stuck and whose turn it is, so the next session or agent continues from there.
The main session is the dispatcher: it sends tasks to several CLIs through Orca (claude, opencode, antigravity) and is the only writer of an item's status.

## Decision

Extend the bank backlog; do not adopt beads.
- Beads 1.3.4 answers the status, shared-database and long-handoff questions (report rows 1-3).
- It fails "the board goes with the bank": its source of truth is a binary Dolt database with no non-Dolt backend (report row 4), so `bank sync` over git neither carries nor diffs it.
- Adopting it would mean a second sync channel (Dolt remote) beside git and moving every backlog reader to it.

The kanban tab in `bank ui` is its own item: `backlog-kanban-tab-bank-ui`.

## Item format

```md
---
created: 2026-11-21
kind: feat                     # fix | feat | chore | decision
status: ready                  # triage | todo | ready | running | review | blocked | done
assignee: antigravity          # Orca agent id holding the item now
waits-on: backlog-kanban-tab   # todo only: item id or a condition in words
dispatch: ctx_3fd6d792b8fe     # Orca dispatch id, written on the move to running
---
# <title>
Intent: <finish line one can check true or false>
Parent: <item id>
Plan: <bank path>
Todo:
- [ ] next action
- [x] finished action
## Notes
<handoff, overwritten on each /handoff>
## Comments
- 2026-11-21 20:10 antigravity: plan written, waiting for review
- 2026-11-21 20:15 dispatcher: blocked - owner picks A or B
```

## Statuses

Adapted from the Hermes kanban lanes ("No assignee, no run ... Running and Review: the agents' lanes, hands off. Blocked: it's waiting on you. Results come back on the card.").

| Status | Meaning | Enters when |
|---|---|---|
| `triage` | A raw idea, not yet a task | `backlog add` without `--intent` |
| `todo` | Waits on other items or a condition | `waits-on:` names an item not done, or a condition |
| `ready` | Can run now | Intent, nothing to wait on (no assignee required) |
| `running` | An agent's lane; the owner keeps hands off | The dispatcher dispatches it through Orca |
| `review` | A reviewer agent checks the plan or the PR | The worker reports a phase finished |
| `blocked` | Waits on the owner | Plan approval, merge approval, an owner choice |
| `done` | Finished | `backlog sync` sees the landing PR merged, or `backlog done` |

- Review loop: a failed review returns the item to `running`; a passed review moves it to `blocked` for the owner's merge approval.
- Scheduled (Hermes: waiting on a timer) is folded into `todo`: open items wait on conditions, not times.

## Rules

- Every write to an item goes through a `backlog` command, Todo lines included (`backlog todo <id> --done <n>`); `## Notes` stays written by `/handoff`. No agent edits the item file by hand.
- Only the dispatcher changes `status:`, through `backlog status <id> <status>`: one decider, and no two workers move the same item (Hermes, which lets workers move status, needs a run-ownership check for that: `hermes-agent/tools/kanban_tools.py:107-110`).
- Workers write comments themselves with `backlog comment <id> "<text>"` at each phase change and at the finish; the dispatch spec carries the exact command, so a worker on a CLI without a bank adapter (antigravity) can run it.
  Hermes (`kanban_comment`) and Orca Linear (one completion comment with the PR link) also let the worker comment.
- The dispatcher writes the comment when Orca reports a worker stopped without `worker_done` (`escalation`, `exited`, `lost`), since the worker can no longer write it.
- `backlog status` refuses: `running` without `assignee:`; `ready` or `running` while `waits-on:` names an open item; leaving `triage` without an Intent.
- A move to `blocked` requires a comment stating what the owner must do.
- `assignee:` is the agent holding the item now and changes with the phase (writer, then reviewer, then writer again on a failed review).
  `backlog assign <id> <agent>` writes a comment for each change (`assignee antigravity -> opencode: out of quota`), so the history lives in Comments.
- When the dispatcher reassigns a running item, it stops the old Orca worker first, then overwrites `dispatch:`.
- `## Notes` keeps its handoff role (overwritten); `## Comments` is append-only and is where worker results land.

## Reading an item: `backlog show <id>`

A bounded view built by the command, no model summary: frontmatter fields, Intent, open Todo lines, Plan path, Notes, and the latest 30 comments, each cut at 2 KB, with a `N older comments` line when more exist.
The caps follow Hermes' worker context (`hermes-agent/hermes_cli/kanban_db_context.py:23-27`: 30 comments, 2 KB each, 8 KB body); they are not measured on the bank.
Readers: the dispatcher pastes it into the Orca dispatch spec, so the worker does not look the item up; a later session picking up an unfinished item reads it instead of the whole file.
- The dispatcher claims on the worker's behalf: `backlog claim <id> --branch <b> --checkout <dir>`, since Orca creates the worker's worktree; today `claim` refuses the main checkout and reads the caller's own branch (`bin/feature/backlog.mjs:84-88`).

## Derived state becomes a drift check

Today's derived states (open, in worktree, in review, idle; `bin/entity/backlog.mjs:166-182`) stop being the status.
`itemState` stays as a check: `backlog list` flags `[drift: ...]` when `status:` disagrees with the facts, for example `running` with no worktree, or `review` with a closed PR.
This catches a status left stale when the dispatcher forgets to update it.
`backlog sync` keeps closing an item whose landing PR merged and sets `status: done`.

## Removed

- The Todo-text conventions `(blocked:` and ` when ` (parked): replaced by `status: blocked` and `status: todo` with `waits-on:`.
  In the bank on 2026-11-21, 3 of 32 open items use `(blocked:` and 10 use a parked ` when ` line; they migrate once.
- `backlog rename` and `renameRefs` (rewrites logs): drop and add instead.
- The one-line legacy link read in `linkOf`: all 5 links in the bank have 3 lines (2026-11-21).

## Readers to migrate

Counted with `grep` on this branch (base `origin/main` eb895300); test files excluded.

| Convention | Readers |
|---|---|
| `(blocked:` | `bin/entity/backlog.mjs`, `bin/feature/backlog.mjs`, `agent-skills/orchestration/coordinator/SKILL.md`, its `references/proposal-gate.md` and `references/conflict-check.md`, `protocol/backlog.md`, `protocol/glossary.md` |
| parked ` when ` | `bin/entity/backlog.mjs`, `bin/feature/serve.html`, `protocol/backlog.md`, `protocol/glossary.md` |
| `items()` states | `bin/feature/context.mjs:110` (SessionStart backlog), `bin/feature/serve.mjs:79`, `bin/feature/backlog.mjs:45`, `bin/feature/backlog-sync.mjs:21`, `bin/feature/check.mjs:236` |
| `rename` | `bin/feature/backlog.mjs` |

## Order

1. Format and `backlog status`, `assign`, `comment`, `todo`, `show`, the `claim --branch --checkout` form; `itemState` as drift check; migrate the 13 open items.
2. Readers: SessionStart context, `serve`, coordinator skill, protocol and glossary.
3. Removals: `(blocked:` and ` when ` parsing, `rename`, the legacy link read.
4. Kanban tab (`backlog-kanban-tab-bank-ui`).

## Rejected

- Beads: see Decision.
- Status derived only from worktree and PR (today): the owner prefers an explicit status, readable at a glance and by workers; derivation stays as the drift check.
- A Scheduled lane: no open item waits on a time.
- Phase prefixes in comments instead of a status: superseded by the explicit status.
- Only the dispatcher writes comments (workers report through Orca): both Hermes and Orca Linear let the worker comment, and a missing bank adapter does not stop a worker from running the CLI.
- Workers moving status (Hermes `kanban_complete`, `kanban_block`): needs a run-ownership check; one decider is simpler.
- Agents editing the item file by hand: they read the whole file and can break the format.
- Linear free (250-issue cap), Hermes kanban (workers are Hermes profiles only), Backlog.md, vibe-kanban (unmaintained): rejected earlier in `task-board-for-pstack-orca`.
