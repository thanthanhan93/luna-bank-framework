# Orchestrate

## Purpose

Orchestrate serves `docs/goals.md` "orchestrate": one process takes a request to its deliverable (an answer, a recorded decision, or a verified, reviewed PR) through coding agents.

## Terms

Shared terms (item, item link, item status, log) are owned by `prompts/protocol/glossary.md`.

- **Lead**: the session that matched a playbook and owns the request to its deliverable; it briefs, verifies and talks to the owner (for one backlog item it is the glossary Item lead).
- **Dispatcher**: the glossary Dispatcher session, which runs a multi-item run and is the status mover of the items it runs (`prompts/protocol/kanban.md` Mover); it starts an Item lead per item and works no task code.
- **Unit worker**: the in-session subagent or glossary Worker that implements one unit; for a multi-item run, an Item lead per item.
  The glossary uses "owner" for the human only.
- **Preset**: the session's choice of which CLI runs each role.
- **Item worktree**: `.worktrees/<id>` on branch `<id>` from `origin/<default-branch>` (the id is `<key>-<title slug>`, `backlog.md` `Id`); it is the PR branch.
- **Pstack**: the external pstack plugin, pinned by `prompts/pstack/version`; `poteto-mode` is its lead skill.

## Owners

- pstack `skills/poteto-mode/SKILL.md` (lead behaviour, playbook match, subagents, review gate, autonomy) and its `playbooks/*.md`.
- `prompts/pstack/bank.md` "Bank bridge": step patches pointing bundled playbook steps to the bank protocol (worktrees, merge not rebase, item statuses, PR `## Asked vs delivered`, one PR per approval, session-log handoff).
- `prompts/bots/bot.md`: shared Orca project-bot template rendered into `<bot>/SOUL.md` from `<bot>/bank-bot.json` (`name`, `repos`, `preset`), including per-CLI launch flags and the `agy` quota-exhaustion rule.
- `prompts/commands/lead/SKILL.md`: item lead steps (first-step `poteto-mode` read, in-session units, checks, review, PR, completion report).
- `prompts/protocol/dispatch.md`: `Roles` (role → pstack need → file) and `Presets` (one CLI per lead turn).
- `prompts/pstack/models.md`: model per role and CLI, `default effort`, `Effort levels`; `docs/adr/0045-orchestrator-picks-per-unit-effort.md` for the per-unit effort decision.
- `prompts/protocol/protocol.md` "Dispatch" (subagent vs Orca worker, model start point; `docs/adr/0046-protocol-owns-orchestration.md`), "Backlog item" and "Log"; `prompts/protocol/backlog.md` (lanes, verbs, link); `prompts/protocol/log.md` "Handoff".
- `prompts/agents/*.md`: role contracts; `prompts/protocol/dispatch.md` § Roles is the role registry.
- Bank guards `tool-cap-block`, `tool-cap-warn`, `tool-call-inject`, `no-nested-subagent`, `pull-main`: maintained under `guards/global/` and run by the guard engine (`docs/spec/memory/guards.md`).

## Interfaces

- Reads the request, `CLAUDE.md`, the owner's rules, and project playbooks under `~/.agents/playbooks/` (linked by `bank setup` from `prompts/pstack/`).
- Reads and writes backlog items, links, Todo lines and Comments through `bank backlog` verbs; their format belongs to `docs/spec/memory/README.md`.
- Writes the session log and its `Handoff:` section per `prompts/protocol/log.md`.
- Creates branches and worktrees under `.worktrees/`, commits, pushes, opens PRs through `gh`.
- Starts in-session subagents (Agent tool) and Orca workers (`orchestration` skill); reads their reports and `worker_done`.
- Is constrained by the hooks `git-guard` (both CLIs) and `agent-isolation` (Claude Code only).

## Steps

### 1. Intake and playbook choice

Trigger/Input: a user request in a session where pstack `poteto-mode` is active.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| request | normal | the lead restates the goal and the smallest change, matches one playbook, copies its steps into the todolist, applies each matching project playbook change | none |
| request | no playbook fits, or the work is large or unattended | routed to `figure-it-out` | none |
| project playbook | a change quotes step text the pinned pstack version no longer has | the playbook checker prints the unanchored line; the lead reports it and does not guess placement | that change is not applied; the user sees the printed line |
| fork | settleable by running something | prototype, not a question to the user | none |

### 2. Backlog lane

Trigger/Input: a goal that outlives the session, or a ready item named by an owner order; one order may name a set ("run all ready").

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| `bank backlog add` | normal, with `--intent` | item created in lane `ready`; id printed | none |
| `bank backlog add` | no `--intent` | item created in lane `triage`, no `Intent:` line | item waits in triage |
| `bank backlog add` | `--waits-on` given | item created in lane `todo` | promoted to `ready` by `backlog sync` once its waits-on item is done |
| `bank backlog add` | `--kind` missing or not a kind | exit 2, usage on stderr | no item written |
| queue | multi-item run | work list built from the items the owner order names (a set such as "run all ready" included) | none |

### 3. Worktree and claim

Trigger/Input: an item about to be worked.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| item | normal | `git fetch`, item worktree from `origin/<default-branch>`, `bank backlog claim <id>` from inside it writes the link | none |
| `backlog start <id> --assignee <agent>` | normal, from the ticket's repo | one command: `git fetch origin`, worktree `.worktrees/<id>` on branch `<id>` off `origin/<default-branch>` (an existing branch `<id>` or worktree is reused, never reset), claim, assign, `running`, absolute worktree path printed last | step failure: exit non-zero naming the step and what is already done |
| `backlog start` | item unknown, without `Intent:`, waiting on an open item, or linked to another branch | exit 2 before anything changes; no worktree, link or status written | - |
| `backlog start` | rerun after a partial or full start | finished steps kept, remaining steps run, same path printed, no second claim or assign comment, exit 0 | existing `.worktrees/<id>` on another branch: exit non-zero, not touched |
| `backlog claim` | run from the main checkout without `--branch` | exit 1, message names the worktree step | no link written |
| `backlog claim` | detached HEAD or non-git cwd | exit 1 | no link written |
| `backlog claim` | item linked to another branch | stdout `<id> taken by <branch>`, exit 1 | link unchanged |
| `backlog claim --branch --checkout` | coordinator claim from the main checkout | link written for the named branch; repeat is idempotent | conflict prints `taken by` |
| `backlog claim` | branch is not `<id>` | link written, stdout and exit unchanged; warning on stderr naming the expected branch | none |
| `git worktree add -b` | branch has no claim | reminder to add and claim an item | worktree created |
| `git checkout`/`switch` | in the main checkout, away from main | denied | branch unchanged |
| `git checkout`/`switch` | in the main checkout left on another branch, to `main` without a create flag | allowed | none |
| `git checkout`/`switch` | in the main checkout left on another branch, to any other branch or with a create flag | denied, message says to switch back to main | branch unchanged |

### 4. Dispatch

Trigger/Input: a unit of work ready to delegate.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| unit | normal, `prompts/protocol/dispatch.md` keeps the role in-session | Agent call to `pstack:poteto-agent` with an explicit model from the role row and a kickoff starting `Read <path>/worker.md before anything else.` | none |
| unit | inside a lead turn | in-session subagent on the lead's CLI with model from `prompts/pstack/models.md`; kickoff starts with `Read ~/.config/luna-bank/framework/prompts/agents/<role>.md and act as that role.` | none |
| investigation trace | normal | `researcher` via `prompts/protocol/dispatch.md` `Presets`: in-session subagent inside a lead turn | none |
| effort choice | any dispatch | one `DEFAULT: effort <level> for <unit> - <reason>` backlog comment | none |
| file-writing delegate | normal | shares the item worktree `.worktrees/<id>` named in the brief, spawned without `isolation`; separate `.worktrees/<branch>` child worktrees only for parallel implementations | none |
| Agent call | `isolation` set and the type is a framework role or Explore, or the brief names `.worktrees/` (Claude Code) | `isolation` stripped, other fields kept | none |
| `/lead <id> [preset]` | self-contained item lead (coordinator-spawned or owner-invoked; default preset `cheap`) | binds the session to one backlog item, hires `implementer`, `reviewer`, and `researcher` as in-session subagents sharing `.worktrees/<id>` (starts no Orca worker and stays on this session's CLI; `prompts/pstack/models.md` is the starting point, and a change of model follows `prompts/protocol/protocol.md` `Dispatch` with the reason recorded in a `DEFAULT:` comment), runs tests and CI gates, gets independent `reviewer` `APPROVE` on the final head, updates Todo lines, writes the session log, opens the PR, and reports to the coordinator (bot or owner); never merges | blocked unit after escalation, non-reversible choice, or `agy` quota error: reports to the coordinator and waits; context past lead limit: starts no new unit, writes `Handoff:` log, comments `HANDOFF:`, asks coordinator for replacement |
| project bot (`prompts/bots/bot.md`) | rendered from `<bot>/bank-bot.json` (`name`, `repos`, `preset`) by `bank setup` | answers about its repos in the chat; discusses scope with the owner and writes the ticket once the owner settles or asks for it (one topic, one repo); if the work already has an Orca Item, renames it to `<key>: <title>` and adds the ticket path when creating the ticket, then reuses that item when starting the lead; writes owner-settled text itself (own worktree, PR, independent review, green CI); places each ticket worktree under itself (`orca worktree set --worktree path:<worktree> --parent-worktree current`); starts one lead per ticket in two terminal steps (`orca agent launch --surface terminal`, then `orca orchestration worker-start --terminal <handle> --item <n>`) sending only the ticket id and preset (`/lead <id> <preset>`); verifies PR, ledger review verdict on final commit, and session log on `worker_done`; reports ticket state from `bank backlog list`, open PRs and running workers; replaces a lead only when out of quota, stuck or out of context; merges only on explicit owner approval per PR | incomplete `worker_done` sent back to the same lead; invalid `bank-bot.json` reported as setup conflict |
| status write | the item's mover (`prompts/protocol/kanban.md` Mover) | `running` with `assignee:` and `--dispatch` when an owner starts | a non-mover only comments |
| `agy` worker | stops on quota | the lead commits and posts `HANDOFF:` if still able, reports to the coordinator and waits (never switches the shared account itself); the coordinator switches to an `agy` account with quota left without asking (`DEFAULT:` comment) and starts a new lead on the same preset, or asks the owner before switching preset; always confirms the old lead stopped and comments reason and preset on the ticket | running workers keep the old account |
| subagent | Agent call from a subagent | blocked | the subagent does the work or reports back |
| coordinator or lead | top-level session | no read-cap warning or block and no budget injection | none |
| worker or subagent | prompt-defined agent (`prompts/agents/*.md`, `prompts/commands/curate/agents/*.md`) or namespaced alias | explicit read-call cap in one shared tool-cap table used by all tool-cap guards; unknown external agents fall back to default cap `120` | none |
| worker or subagent | read-call budget spent | further read calls blocked; subagents of all roles remain capped | report lists what is done and what remains; remainder goes to a fresh subagent |

### 5. Implement

Trigger/Input: a brief naming the worktree and files.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| brief | normal | implementer edits listed files only, writes a failing test first, commits its own files, reports | none |
| brief | needs a file outside the brief | blocker in the report | no edit outside the brief |
| change | runnable path exists | run once on real inputs before done | fixture-only pass reported as not done |
| delegate report | lead receives it | lead reviews the diff and writes its own summary | none |

### 6. Review and escalation

Trigger/Input: an implementer diff.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| diff | normal | an independent reviewer that did not write it returns `VERDICT: APPROVE \| CHANGES \| REJECT` and `REVIEWED: <base-sha>..<head-sha>` (`prompts/agents/reviewer.md:29-30`) after implementer `COMMIT: <sha>` / `TESTS: pass \| fail` (`prompts/agents/implementer.md:34-35`), before `worker_done` or PR | none |
| unit | fails review twice | implementer re-run on its CLI with the `escalation` model | none |
| unit | a blocking finding survives the escalation round | lead stops the unit and reports it blocked to the coordinator with the finding and evidence; the owner chooses another round, a narrower PR, or closing | none |
| review gate | no independent reviewer can run | `BLOCKED: independent review` in the todolist; merge-ready stays closed | report names which reviewers ran and which are missing |
| ledger hook | `dispatch`, `unit:done`, `review`, or `pr:open` event | records a monthly action-ledger row with parsed report fields; a dispatch row's role comes from the first role marker in the worker spec (lead skill path, `/lead <id>` or a valid `prompts/agents/<role>.md`), falling back to the Orca task spec when the command carries no spec (retry starts); `item` resolves from branch claim, role map entry, or unique item id/key in the spec or subagent prompt; `unit:done`/`review` recover missing role or item from the matching `dispatch` row or worker info; a CLI agent type outside the bank roles maps to the generic `subagent` role; only a bank role or `subagent` is stored, with `?` for any other role string; a Claude `SubagentStop` with no `agent_type` and no matching `dispatch` row (a CLI-internal forked agent, not a dispatched unit) writes no row; a child (same CLI and child session) that stops again keeps the role and item of its first stop, takes no further `dispatch` row, and writes one `unit:done` per stop; for a reviewer child, a stop with no `VERDICT` line adds no `review` row, a stop repeating that child's latest verdict and range adds no `review` row, and a new verdict or range is a new review round and adds a `review` row | none |
| `bank ledger add --action <a> [--item <id>] [--detail <text>]` | normal | appends an action-ledger row with CLI, session id prefix, Orca handle, its role-map role, item, action and detail | missing bank: exits 0, nothing written |
| `bank ledger [--item <id>] [--session <prefix>]` | normal | prints the matching rows, joined with the item's PR from `gh` | `gh` fails: rows print without the PR |
| capture points | `backlog add`, `assign`, `status`, `claim`, `done` or `drop`; `log-close`; the SessionEnd close of a log the session wrote | each appends one row (`backlog:<verb>`, `log:close` with the logged item); `backlog comment`, `backlog todo` and `role-register` append none; rows survive log deletion | none |

### 7. Pull request

Trigger/Input: a reviewed branch.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| branch | normal | finished Todo lines ticked, `git fetch` and merge of `origin/<default-branch>`, PR opened ready with an `## Asked vs delivered` section, Todo ticked again | none |
| pushed branch | update needed | merge of the default branch, never rebase | none |
| `git push` | the branch's PR is merged and none is open | denied | nothing pushed |
| `git push` | `gh` fails | allowed | none |
| item | PR exists | coordinator sets `review` | never before the PR exists |
| Orca lead | reports done | ticks finished Todo lines, writes the session log before reporting, and sends `worker_done` with PR URL, final head SHA, reviewer verdict on that head, session log path, and check results | missing log path: coordinator sends the lead back |

### 8. Merge approval

Trigger/Input: a merge-ready PR.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| PR | normal | owner asked before each merge by the coordinator or the session talking to the owner (never a worker; an item lead never merges); one approval covers one PR; worktree removed after merge | none |
| PR | no owner approval | not merged | PR stays open |
| `gh pr merge` or `gh-axi pr merge` | a Bash command runs it, alone or chained after `&&` | after the tool, context tells the agent to pull main in the main checkout with `git pull --ff-only` (bank guard `pull-main`); never blocks | none |
| Bash command | another `gh pr` command, or `gh pr merge` only mentioned in `echo` text | no context injected | none |
| reversible choice | during the run | default picked, `DEFAULT: <choice> - owner to confirm` comment; all listed once in the final report | none |
| merged PR | `backlog sync` runs | linked item moved to `done/` | an open PR keeps the item open |

### 9. Handoff

Trigger/Input: end of the run, a pause, or a pickup.

| Input | Condition | Observable result | On failure |
|---|---|---|---|
| run end | normal | session log written or updated when the work is reported done, PR or not | none |
| pause | normal | `Handoff:` section written per `prompts/protocol/log.md`; a lead may write the `HANDOFF: <log>` comment; no lane or link change (no create, claim, release or status) | none |
| pickup | normal | previous `Handoff:` (`bank recent`) and claimed item (`bank backlog show`) read first | none |

## Invariants

- No item is claimed and no branch is switched in the main checkout without an explicit coordinator claim.
- A PR merges only on the owner's approval for that PR.
- Every diff gets an independent review before PR; self-review, tests or CI never count as that verdict.
- Only the item's mover writes item status (`prompts/protocol/kanban.md` Mover).
- A pushed branch is never rebased.
- Model names live only in `prompts/pstack/models.md` Models.
- Reviewer, thinker and researcher change no file or git state.

## Reference

- Goal: `docs/goals.md` "orchestrate".
- ADRs: `docs/adr/0042-orchestrate-one-item-loop.md` (superseded skill loop), `docs/adr/0045-orchestrator-picks-per-unit-effort.md`.
- Proposals: `docs/proposals/2026-11-22-orca-dispatch-design-proposal.md`, `docs/proposals/2026-11-23-orchestrator-picks-model-tier.md`, `docs/proposals/2026-11-23-specs-as-behaviour-contracts.md`.
- Map: `docs/map.md` "Annotated directory tree" (`prompts/pstack/`, `prompts/agents/`).

## Open

- `docs/proposals/2026-11-22-orca-dispatch-design-proposal.md:34` names the agy reviewer `gemini-4-neon-high`; `prompts/pstack/models.md` `reviewer` row holds `gemini-4-neon` with effort picked per unit (ADR 0045).
- No owner states a progress-reply format or the auto-mode entry for pstack runs.
