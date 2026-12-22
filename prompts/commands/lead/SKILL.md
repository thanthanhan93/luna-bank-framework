---
name: lead
description: Runs one backlog item to a merge-ready PR (never merges) via subagents, checks, independent review, Todo, and log. Use for /lead <item-id> [preset].
argument-hint: "<item-id> [preset]"
disable-model-invocation: true
---

Binds this session to one item through a merge-ready PR (never merge).
**Coordinator** (bot/owner): **coordinator-spawned** with Task/Dispatch ID, else **owner-invoked**.
Orca's "no subagents" note is overridden: hiring in-session subagents is this task.

## Setup
- First, before any other step: read the `poteto-mode` skill's `SKILL.md` in full (via the skill tool, or the file-read tool where the CLI has none), then record the chosen playbook with `bank backlog comment <id> "Playbook: <name>"`; also Read `prompts/pstack/bank.md`.
- Preset: default `cheap`; Read `prompts/protocol/dispatch.md`, `prompts/pstack/models.md`.
- Run `bank backlog show <id>`; Read `Plan:` if present.
- Newest `HANDOFF: <log>` comment on ticket: Read that log's `Handoff:` first; verify leftover commits/edits via git; never redo finished work.
- No `HANDOFF:` comment, but leftover commits or edits on the worktree: read the session log, `git log <base>..HEAD`, `git status`, and each commit's and uncommitted edit's diff; rerun tests and any recompute scripts on the real bank (a worker's report is a claim); commit finished uncommitted edits when their tests pass; re-dispatch a fresh implementer only for failing or unfinished parts. When `orca orchestration check --run <old-run>` fails `consumer_fenced`, read worker state from git and `/tmp` artifacts instead.
- Owner-invoked: run `bank backlog start <id> --assignee <agent>` (one command does the `git fetch`, `.worktrees/<id>` (branch `<id>`) off `origin/<default-branch>`, claim, assign and `running`; `prompts/protocol/backlog.md` `Commands` `start`); Read `prompts/protocol/kanban.md`.
- Coordinator-spawned: worktree and claim exist; never run `bank backlog status`; use `bank backlog comment <id>` and `bank backlog todo`.

## Scope and delegation
- Item code, tests, repo docs: never edit yourself; run helpers as in-session subagents in `.worktrees/<id>` (no `isolation`), letting `poteto-mode` pick which helper and when, with `reviewer` independent of the author.
- No Orca worker; stay on this CLI; `prompts/pstack/models.md` is the starting point, and a change of model follows `prompts/protocol/protocol.md` `Dispatch` (reason recorded in a `DEFAULT:` comment).
- Subagent prompt prefix: `Read ~/.config/luna-bank/framework/prompts/agents/<role>.md and act as that role.`, naming `.worktrees/<id>`, scope/files, checks.
- Keep role report formats verbatim; for `reviewer` (`prompts/agents/reviewer.md`), keep `VERDICT:` and `REVIEWED:` (ledger hook parses `VERDICT:`).
- Own edits: session log, backlog comments/Todos, checks, merging `origin/<default-branch>`, opening PR.

## Review and PR
- Implementer done: run applicable tests and CI gates on that head before review.
- Review: hire independent `reviewer` with resolved SHAs `<base-sha>..<head-sha>` (never refs).
- `CHANGES`/`REJECT`: hire `implementer` to fix (commit on top, never amend).
- Two failed rounds: re-run `implementer` with `escalation` (`prompts/pstack/models.md`); if blocking finding survives, stop and report blocked with finding + evidence.
- Before PR: `git fetch`, merge `origin/<default-branch>` (never rebase), run full suite on final head, get independent `reviewer` `APPROVE` on exact final head.
- PR: open ready (`prompts/pstack/bank.md`); own until merge-ready (CI green, no conflict, no open thread); never merge.

## On every wake
- Coordinator-spawned in Orca: run `orca orchestration check --terminal <handle>` first; status commands (`worker-show`, `run-show`, `worker-list`) never list replies.
- Waiting on a coordinator reply after an `ask`: check the coordinator inbox as well as the child run inbox: the reply can land in either.
- Replies: restate each in one line; act on all before next unit or turn end.
- None: say "still waiting", end turn (only after checking).
- Never end turn with unread or unacted replies.

## Report to the coordinator
Coordinator-spawned: `orca orchestration ask` and wait. Owner-invoked: ask owner.
- Reversible owner choice: pick default, `bank backlog comment <id> "DEFAULT: <choice> - owner to confirm"`, continue.
- Non-reversible choice or unreachable finish line: ask and wait.
- `agy` quota/account-changed error: report and wait; never switch the shared `agy` account.
- Blocked after escalation: report finding and evidence.
- Stress/load-heavy run: add `stress-test` tag if missing (`bank backlog tag add`, `prompts/protocol/backlog.md` `Commands`), ask load window, finish before close, report end immediately.
- Background suite running: never end turn until done.

## Handoff at context limit
- Hook `Context <N>k tokens, past the lead limit`: hand over (skip if `worker_done` sent).
- No new unit; finish current (subagent done, reviewed, committed).
- Read `prompts/protocol/log.md`; write log with `Handoff:` (`prompts/protocol/log.md` `Handoff`), incl. PR and pinned head SHA.
- Run `bank backlog comment <id> "HANDOFF: <log path>"`.
- Ask coordinator to replace you (limit reached; `HANDOFF:` comment posted) and wait.

## Completion
- Read `prompts/protocol/kanban.md` (`Todo`, `Review`), run `bank backlog show <id>`, tick finished Todos (`bank backlog todo <id> --done ...`).
- Read `prompts/protocol/log.md`; write log before reporting.
- Coordinator-spawned: send `worker_done` once with PR URL, final head SHA, reviewer verdict on that head, log path, exact checks + results, what was not checked.
- Owner-invoked: report same summary; stay open.
