# Orchestrate

## Purpose

Orchestrate serves `docs/goals.md` "orchestrate": one process takes a request to its deliverable (an answer, a recorded decision, or a verified, reviewed PR) through coding agents.

## Terms

Shared terms (item, item link, item status, log) are owned by `prompts/protocol/glossary.md`.

- **Lead**: the session that matched a playbook and owns the request to its deliverable; it briefs, verifies and talks to the owner (for one backlog item it is the glossary Item lead).
- **Dispatcher**: the glossary Dispatcher session, which runs a multi-item run and is the status mover of the items it runs (`prompts/protocol/kanban.md` Mover); it starts an Item lead per item and works no task code.
- **Unit worker**: the in-session subagent or glossary Worker that implements one unit; for a multi-item run, an Item lead per item. The glossary uses "owner" for the human only.
- **Preset**: the session's choice of which CLI runs each role.
- **Item worktree**: `.worktrees/<id>` on branch `<id>` from `origin/<default-branch>` (the id is `<key>-<title slug>`, `backlog.md` `Id`); it is the PR branch.
- **Pstack**: the external pstack plugin, pinned by `prompts/pstack/version`; `poteto-mode` is its lead skill.

## Owners

- pstack `skills/poteto-mode/SKILL.md` (lead behaviour, playbook match, subagents, review gate, autonomy) and its `playbooks/*.md`.
- `prompts/pstack/bank.md` "Bank bridge": step patches pointing bundled playbook steps to the bank protocol (worktrees, merge not rebase, item statuses, PR `## Asked vs delivered`, one PR per approval, session-log handoff).
- `prompts/pstack/orca.md` "Orca cross-CLI dispatch": Orca mechanics any role runs the same way (flags per CLI, worker spec, run and worker starts, `agy` account switch) and step patches routing a bundled delegate to an Orca worker.
- `prompts/bots/bot.md`: shared Orca project-bot template rendered into `<bot>/SOUL.md` by `bin/entity/bot.mjs` from `<bot>/bank-bot.json` (`name`, `repos`, `preset`).
- `prompts/commands/dispatcher/SKILL.md`, `prompts/commands/lead/SKILL.md`, `prompts/commands/brainstormer/SKILL.md`: each command role's steps (lead start and replacement, owner questions, `agy` account switch owner).
- `prompts/protocol/dispatch.md`: roles, presets, model start point, review and escalation.
- `prompts/pstack/models.md`: model per role and CLI, `default effort`, `Effort levels`; `docs/adr/0045-orchestrator-picks-per-unit-effort.md` for the per-unit effort decision.
- `prompts/protocol/protocol.md` "Dispatch" (subagent vs Orca worker, model start point; `docs/adr/0046-protocol-owns-orchestration.md`), "Backlog item" and "Log"; `prompts/protocol/backlog.md` (lanes, verbs, link); `prompts/protocol/log.md` "Handoff".
- `prompts/agents/*.md`: role contracts; `prompts/protocol/dispatch.md` § Roles is the role registry, `ROLE_MODES` in `bin/entity/role-map.mjs` is the code registry (test: bin/entity/role-map.test.mjs "ROLES covers every role in protocol/dispatch.md Roles table").
- Bank guards `tool-cap-block`, `tool-cap-warn`, `tool-call-inject`, `no-nested-subagent`, `auto-mode-override`, `dispatcher-no-direct-worker`, `orca-worker-role`, `pull-main`: maintained under `guards/global/` and run by the guard engine (`docs/spec/memory/guards.md`).

## Interfaces

- Reads the request, `CLAUDE.md`, the owner's rules, and project playbooks under `~/.agents/playbooks/` (linked by `bank setup` from `prompts/pstack/`).
- Reads and writes backlog items, links, Todo lines and Comments through `bank backlog` verbs; their format and code belong to `docs/spec/memory/README.md`.
- Writes the session log and its `Handoff:` section per `prompts/protocol/log.md`.
- Creates branches and worktrees under `.worktrees/`, commits, pushes, opens PRs through `gh`.
- Starts in-session subagents (Agent tool) and Orca workers (`orchestration` skill); reads their reports and `worker_done`.
- Is constrained by the hooks `git-guard` (both CLIs) and `agent-isolation` (Claude Code only).

## Steps

### 1. Intake and playbook choice

Trigger/Input: a user request in a session where pstack `poteto-mode` is active.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| request | normal | the lead restates the goal and the smallest change, matches one playbook, copies its steps into the todolist, applies each matching project playbook change | none | prompt: pstack poteto-mode `SKILL.md` § Non-negotiables, § Playbooks |
| request | no playbook fits, or the work is large or unattended | routed to `figure-it-out` | none | prompt: pstack poteto-mode `SKILL.md` § Playbooks |
| project playbook | a change quotes step text the pinned pstack version no longer has | `check-playbooks.mjs` prints the unanchored line; the lead reports it and does not guess placement | that change is not applied; the user sees the printed line | prompt: pstack poteto-mode `SKILL.md` § Playbooks |
| fork | settleable by running something | prototype, not a question to the user | none | prompt: pstack poteto-mode `SKILL.md` § Non-negotiables |

### 2. Backlog lane

Trigger/Input: a goal that outlives the session, or a ready item named by an owner order; one order may name a set ("run all ready").

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| `bank backlog add` | normal, with `--intent` | item created in lane `ready`; id printed | none | test: bin/feature/work/backlog.test.mjs "backlog add: without --intent creates triage; with --intent creates ready (no assignee required); --waits-on creates todo" |
| `bank backlog add` | no `--intent` | item created in lane `triage`, no `Intent:` line | item waits in triage | test: bin/feature/work/backlog.test.mjs "backlog add: without --intent creates triage; with --intent creates ready (no assignee required); --waits-on creates todo" |
| `bank backlog add` | `--waits-on` given | item created in lane `todo` | promoted to `ready` by `backlog sync` once its waits-on item is done | test: bin/feature/work/backlog.test.mjs "backlog add: without --intent creates triage; with --intent creates ready (no assignee required); --waits-on creates todo" |
| `bank backlog add` | `--kind` missing or not a kind | exit 2, usage on stderr | no item written | test: bin/feature/work/backlog.test.mjs "backlog add: --kind required, frontmatter kind, --parent writes Parent:" |
| queue | multi-item run | work list built from the items the owner order names (a set such as "run all ready" included) | none | prompt: `prompts/pstack/bank.md` § Bank bridge |

### 3. Worktree and claim

Trigger/Input: an item about to be worked.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| item | normal | `git fetch`, item worktree from `origin/<default-branch>`, `bank backlog claim <id>` from inside it writes the link | none | prompt: `prompts/pstack/bank.md` § Bank bridge; test: bin/feature/work/backlog.test.mjs "backlog claim: link file has branch, checkout and linked lines; a one-line legacy link is ignored by linkOf" |
| `backlog claim` | run from the main checkout without `--branch` | exit 1, message names the worktree step | no link written | test: bin/feature/work/backlog.test.mjs "backlog: add, duplicate exit 2, claim, release, drop, done, bad id" |
| `backlog claim` | detached HEAD or non-git cwd | exit 1 | no link written | test: bin/feature/work/backlog.test.mjs "backlog claim: detached HEAD and non-git cwd are refused, no link written" |
| `backlog claim` | item linked to another branch | stdout `<id> taken by <branch>`, exit 1 | link unchanged | test: bin/feature/work/backlog.test.mjs "backlog: concurrent claimants, context output, sort, tags, cap, unavailable" |
| `backlog claim --branch --checkout` | dispatcher claim from the main checkout | link written for the named branch; repeat is idempotent | conflict prints `taken by` | test: bin/feature/work/backlog.test.mjs "backlog claim --branch --checkout: delegated claim from main checkout, idempotent, conflict, validation" |
| `backlog claim` | branch is not `<id>` | link written, stdout and exit unchanged; warning on stderr naming the expected branch | none | test: bin/feature/work/backlog.test.mjs "backlog claim: warns on any branch other than the item id for both --branch and current-branch, silent when the branch is the id" |
| `git worktree add -b` | branch has no claim | reminder to add and claim an item | worktree created | test: bin/feature/guard/git-guard.test.mjs "git-guard: worktree add reminds on unclaimed branch, silent when a claim matches; deny paths untouched" |
| `git checkout`/`switch` | in the main checkout, away from main | denied | branch unchanged | test: bin/feature/guard/git-guard.test.mjs "git-guard: blocks checkout/switch away from main in main checkout, allows in worktrees, file restore, self-switch; allows push on main and in worktree without gh stub" |
| `git checkout`/`switch` | in the main checkout left on another branch, to `main` without a create flag | allowed | none | test: bin/feature/guard/git-guard.test.mjs "git-guard: main checkout left on another branch may switch back to main, every other switch or create stays denied" |
| `git checkout`/`switch` | in the main checkout left on another branch, to any other branch or with a create flag | denied, message says to switch back to main | branch unchanged | test: bin/feature/guard/git-guard.test.mjs "git-guard: main checkout left on another branch may switch back to main, every other switch or create stays denied" |

### 4. Dispatch

Trigger/Input: a unit of work ready to delegate.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| unit | normal, `prompts/protocol/dispatch.md` keeps the role in-session | Agent call to `pstack:poteto-agent` with an explicit model from the role row and a kickoff starting `Read <path>/worker.md before anything else.` | none | prompt: pstack poteto-mode `SKILL.md` § Subagents, § Non-negotiables; `prompts/protocol/dispatch.md` |
| unit | `prompts/protocol/dispatch.md` routes the role to another CLI | Orca worker started with `--worktree current` or `--worktree path:<worktree>` (shared item worktree for single implementer and reviewers; separate child worktree only for parallel implementations), model from the `prompts/pstack/models.md` row, effort picked per unit; spec starts with the `worker.md` and role file reads | none | prompt: `prompts/pstack/orca.md` § Orca cross-CLI dispatch; `prompts/protocol/dispatch.md` |
| investigation trace | normal | `researcher` via `prompts/protocol/dispatch.md` `Presets`: in-session subagent on the same CLI, Orca worker when a bot or the user explicitly chooses another CLI | none | prompt: `prompts/pstack/orca.md` § Orca cross-CLI dispatch |
| effort choice | any dispatch | one `DEFAULT: effort <level> for <unit> - <reason>` backlog comment | none | prompt: `prompts/protocol/protocol.md` § Dispatch |
| file-writing delegate | normal | shares the item worktree `.worktrees/<id>` named in the brief, spawned without `isolation`; separate `.worktrees/<branch>` child worktrees only for parallel implementations | none | prompt: `prompts/pstack/bank.md` § Bank bridge |
| Agent call | `isolation` set and the type is a framework role or Explore, or the brief names `.worktrees/` (Claude Code) | `isolation` stripped, other fields kept | none | test: bin/feature/guard/agent-isolation.test.mjs "agent-isolation: strips isolation for read-only and implementer tiers even without an item path"; test: bin/feature/guard/agent-isolation.test.mjs "agent-isolation: strips isolation when the brief names an item worktree, keeps every other field" |
| `/lead <id> [preset]` | self-contained item lead (coordinator-spawned or owner-invoked; default preset `cheap`) | binds the session to one backlog item, hires `implementer`, `reviewer`, and `researcher` as in-session subagents sharing `.worktrees/<id>` (starts no Orca worker and stays on this session's CLI; uses only the role models from `prompts/pstack/models.md` including `escalation`, never switches CLI or overrides models outside the table itself), runs tests and CI gates, gets independent `reviewer` `APPROVE` on the final head, updates Todo lines, writes the session log, opens the PR, and reports to the coordinator (bot or owner); never merges | blocked unit after escalation, non-reversible choice, or `agy` quota error: reports to the coordinator and waits; context past lead limit: writes `Handoff:` log, comments `HANDOFF:`, asks coordinator for replacement | prompt: `prompts/commands/lead/SKILL.md` |
| project bot (`prompts/bots/bot.md`) | rendered from `<bot>/bank-bot.json` (`name`, `repos`, `preset`) by `bank setup` | discusses and writes one-repo tickets (cross-repo work split into ordered tickets via `--waits-on`), hires `researcher` only for deep reading before a lead exists, places each ticket worktree under itself (`orca worktree set --worktree path:<worktree> --parent-worktree current`), starts one lead per ticket in two terminal steps (`orca agent launch --surface terminal`, then `orca orchestration worker-start --terminal <handle>`) sending only the ticket id and preset (`/lead <id> <preset>`), verifies PR, ledger review verdict on final commit, and session log on `worker_done`, and merges only on explicit owner approval per PR | incomplete `worker_done` sent back to the same lead; stuck or out-of-context lead stopped first then replaced; invalid `bank-bot.json` reported as setup conflict | prompt: `prompts/bots/bot.md`; test: bin/entity/bot.test.mjs "renderBotSoul and renderSoul: renders single-repo, multi-repo, and static reviewer SOUL without frontmatter"; test: bin/feature/setup/setup-bots.test.mjs "fresh run renders SOUL.md for multi-repo, single-repo, and static reviewer bots; leaves unmanaged bots and Orca files untouched" |
| multi-item run | one Item lead per item the dispatcher takes | Orca Claude lead per item in `.worktrees/<id>`, claimed by the dispatcher with `--branch --checkout` | a stuck or failed lead (worker flags in `backlog list`) is replaced by a fresh Orca lead on the same worktree | prompt: `prompts/commands/dispatcher/SKILL.md` steps 4-5 |
| status write | the item's mover (`prompts/protocol/kanban.md` Mover) | `running` with `assignee:` and `--dispatch` when an owner starts | a non-mover only comments | prompt: `prompts/pstack/bank.md` § Bank bridge; test: bin/feature/work/backlog.test.mjs "backlog status: validates transitions, assignee, waits-on, intent, blocked comment, dispatch; works on claimed items" |
| `agy` worker | stops on quota | the lead reports to the coordinator and waits (never switches the shared account itself); the dispatcher switches the host-wide account and records a `DEFAULT:` comment; with no bot coordinator the session asks the owner | running workers keep the old account | prompt: `prompts/commands/dispatcher/SKILL.md` step 5, `prompts/commands/lead/SKILL.md` § Report to the coordinator, `prompts/pstack/orca.md` § `agy` account switch |
| subagent | Agent call from a subagent | blocked | the subagent does the work or reports back | none (bank guard `no-nested-subagent`) |
| dispatcher, brainstormer or lead | top-level session (classified as `main` in `role-map`) | no read-cap warning or block and no budget injection | none | test: bin/feature/guard/guard-dispatch.test.mjs "role map: main-role sessions are uncapped while their subagents and workers remain capped" |
| worker or subagent | prompt-defined agent (`prompts/agents/*.md`, `prompts/commands/curate/agents/*.md`) or namespaced alias | explicit read-call cap in one table (`guards/global/tool-cap-block/caps.mjs`) read by `tool-call-inject`, `tool-cap-warn`, and `tool-cap-block`; unknown external agents fall back to default cap `120` | none | test: bin/map.test.mjs "structure[agent-caps]: every prompt-defined agent and worker role has an explicit cap in the one tool-cap table every tool-cap guard imports"; test: bin/feature/guard/guard-dispatch.test.mjs "role map: every worker role and prompt-defined agent gets its explicit default budget without env override" |
| worker or subagent | read-call budget spent | further read calls blocked; subagents of all roles remain capped | report lists what is done and what remains; remainder goes to a fresh subagent | test: guards/global/tool-cap-block/tool-cap-block.test.mjs "sequence: every attempt counted, block holds after the cap, agents are separate"; test: bin/feature/guard/guard-dispatch.test.mjs "role map: main-role sessions are uncapped while their subagents and workers remain capped"; test: guards/global/tool-cap-block/tool-cap-block.test.mjs "GUARD.md body is the block reason" |
| `orca orchestration worker-start` | run by the registered dispatcher (its terminal handle in the bank) with an implementer spec (`--spec`, `--spec-file` or heredoc), also behind `if`, `for`, `while`, subshell, brace or env-assignment prefixes | blocked (bank guard `dispatcher-no-direct-worker`) | the dispatcher starts one lead per item and the lead starts implementers | test: guards/global/dispatcher-no-direct-worker/dispatcher-no-direct-worker.test.mjs "blocks registered dispatcher starting implementer worker directly, allows reviewer"; test: guards/global/dispatcher-no-direct-worker/dispatcher-no-direct-worker.test.mjs "blocks clause-prefixed worker-start and allows non-worker-start clause-prefixed commands" |
| `orca orchestration worker-start` | run by the registered dispatcher with a reviewer, researcher or lead spec (`/lead <id>`, `prompts/commands/lead/SKILL.md`), or with `--task`, `--retry-of` or `--help` | allowed | none | test: guards/global/dispatcher-no-direct-worker/dispatcher-no-direct-worker.test.mjs "blocks registered dispatcher starting implementer worker directly, allows reviewer" |
| `orca orchestration worker-start` with an implementer spec | `ORCA_TERMINAL_HANDLE` unset, empty or not a registered dispatcher handle | allowed | none | test: guards/global/dispatcher-no-direct-worker/dispatcher-no-direct-worker.test.mjs "allows worker-start when ORCA_TERMINAL_HANDLE is unset or does not match any dispatcher file" |
| `orca orchestration worker-start` with an implementer spec | an Orca restart changed the dispatcher's terminal handle | blocked when the session id equals the registered dispatcher session; other sessions and events without a session id allowed | none | test: guards/global/dispatcher-no-direct-worker/dispatcher-no-direct-worker.test.mjs "blocks the registered dispatcher session after an Orca restart changed its terminal handle; spares other sessions" |
| `orca orchestration worker-start` | spec names no role, a `prompts/agents/<role>.md` with no such file, a bare `/lead`, `/lead` inside a line, or a command `SKILL.md` other than lead; or no spec and no `--task`/`--retry-of`; inline, `--spec-file`, heredoc or piped heredoc, also behind `if`, `for`, `while`, `until`, subshell, brace, env-assignment or command-substitution prefixes | blocked (bank guard `orca-worker-role`) | the caller adds `Read <repo>/prompts/agents/<role>.md` or `/lead <item-id>` to the spec | test: guards/global/orca-worker-role/orca-worker-role.test.mjs "blocks worker-start with missing or unlisted role across --spec, --spec-file, and heredoc"; test: guards/global/orca-worker-role/orca-worker-role.test.mjs "blocks role-less worker-start after leading shell keywords and allows valid role in loops"; test: guards/global/orca-worker-role/orca-worker-role.test.mjs "handles command substitutions and subshell-scoped cd without bypass or cwd leak" |
| `orca orchestration worker-start` | spec names an existing role, `/lead <item-id>` or `prompts/commands/lead/SKILL.md` (a lead with the lead flags below); or `--task`, `--retry-of` or `--help`; or the command only mentions worker-start (`echo`, heredoc body) | allowed | none | test: guards/global/orca-worker-role/orca-worker-role.test.mjs "blocks worker-start with missing or unlisted role across --spec, --spec-file, and heredoc" |
| `orca orchestration worker-start --spec-file` | file not readable when the hook runs (a `$var` path, a missing file, a file written earlier in the same command) | blocked; reason says to write the file in a prior command and avoid shell variables | none | test: guards/global/orca-worker-role/orca-worker-role.test.mjs "blocks unreadable --spec-file paths (including $var and same-command writes) and allows prior-written valid spec files" |
| `orca orchestration worker-start --spec-file` | file with a valid role written by a prior command, started plain, in a subshell or in a loop; a `cd` inside a subshell does not move later commands | allowed | none | test: guards/global/orca-worker-role/orca-worker-role.test.mjs "blocks unreadable --spec-file paths (including $var and same-command writes) and allows prior-written valid spec files"; test: guards/global/orca-worker-role/orca-worker-role.test.mjs "handles command substitutions and subshell-scoped cd without bypass or cwd leak" |
| `orca-worker-role` role lookup | `prompts/agents/` found from a parent of the cwd, a leading `cd <dir> &&` or `BANK_FRAMEWORK` | roles checked against that directory; none found: allowed | none | test: guards/global/orca-worker-role/orca-worker-role.test.mjs "resolves prompts/agents from nested cwd, cd prefix, and BANK_FRAMEWORK fallback; fails open when none exist" |
| lead worker-start | `--agent` not `claude`, `--model` not the claude cell of the `lead` row of `prompts/pstack/models.md`, or no `--effort` | blocked; reason names the missing or wrong flag | none | test: guards/global/orca-worker-role/orca-worker-role.test.mjs "lead worker-start must carry --agent claude, the lead row claude model, and --effort" |
| lead worker-start | `models.md` or its `lead` row unreadable | `--model` not checked; `--agent claude` still required | none | test: guards/global/orca-worker-role/orca-worker-role.test.mjs "lead model check follows the lead row claude cell and fails open when models.md or the row is unreadable" |
| implementer or reviewer worker-start | `--worktree current`, `path:<caller worktree>`, `path:.`, or `path:<p>` of an Orca child worktree of the caller | allowed | none | test: guards/global/orca-worker-role/orca-worker-role.test.mjs "allows shared lead worktree for implementer and parallel reviewers, isolated child worktrees for parallel implementations, and blocks invalid worktrees" |
| implementer or reviewer worker-start | `--worktree` missing, `new-top-level`, `new-child`, `branch:<b>`, or `path:<p>` of a worktree that is neither the caller's nor its Orca child | blocked; reason names `--worktree current` or `orca worktree set --worktree path:<p> --parent-worktree current` | none | test: guards/global/orca-worker-role/orca-worker-role.test.mjs "allows shared lead worktree for implementer and parallel reviewers, isolated child worktrees for parallel implementations, and blocks invalid worktrees" |
| reviewer worker-start on an item worktree with no Orca parent | started from another checkout, or after `cd <item worktree> &&` | blocked from another checkout; allowed from inside the item worktree | none | test: guards/global/orca-worker-role/orca-worker-role.test.mjs "reviewer on an item worktree with no Orca parent passes only when started from inside that worktree" |
| `dispatcher-no-direct-worker` or `orca-worker-role` | malformed event (null, not an object, a non-Bash tool) | no block | action proceeds | test: guards/global/dispatcher-no-direct-worker/dispatcher-no-direct-worker.test.mjs "fails open on malformed events"; test: guards/global/orca-worker-role/orca-worker-role.test.mjs "fails open on malformed events" |

### 5. Implement

Trigger/Input: a brief naming the worktree and files.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| brief | normal | implementer edits listed files only, writes a failing test first, commits its own files, reports | none | prompt: `prompts/agents/implementer.md` § Scope, § Test, § Commit, § Report |
| brief | needs a file outside the brief | blocker in the report | no edit outside the brief | prompt: `prompts/agents/implementer.md` § Scope |
| change | runnable path exists | run once on real inputs before done | fixture-only pass reported as not done | prompt: `prompts/agents/implementer.md` § Test |
| delegate report | lead receives it | lead reviews the diff and writes its own summary | none | prompt: pstack poteto-mode `SKILL.md` § Subagents |

### 6. Review and escalation

Trigger/Input: an implementer diff.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| diff | normal | an independent reviewer that did not write it returns `VERDICT: APPROVE \| CHANGES \| REJECT` and `REVIEWED: <base-sha>..<head-sha>` (`prompts/agents/reviewer.md:29-30`) after implementer `COMMIT: <sha>` / `TESTS: pass \| fail` (`prompts/agents/implementer.md:34-35`), before `worker_done` or PR | none | prompt: `prompts/protocol/dispatch.md` § Review; `prompts/agents/reviewer.md:29-30`; `prompts/agents/implementer.md:34-35` |
| diff | `prompts/protocol/dispatch.md` routes `reviewer` to another CLI | Orca reviewer worker with `prompts/agents/reviewer.md` and the `reviewer` row | none | prompt: `prompts/protocol/dispatch.md` § Review; `prompts/pstack/orca.md` § Orca cross-CLI dispatch |
| unit | fails review twice | implementer re-run on its CLI with the `escalation` model | none | prompt: `prompts/protocol/dispatch.md` § Review |
| unit | a blocking finding survives the escalation round | lead stops the unit and reports it blocked to the coordinator with the finding and evidence; the owner chooses another round, a narrower PR, or closing | none | prompt: `prompts/protocol/dispatch.md` § Review, `prompts/commands/lead/SKILL.md` § Report to the coordinator |
| review gate | no independent reviewer can run | `BLOCKED: independent review` in the todolist; merge-ready stays closed | report names which reviewers ran and which are missing | prompt: pstack poteto-mode `SKILL.md` § Subagents |
| ledger hook | `dispatch`, `unit:done`, `review`, or `pr:open` event | `appendAction()` records the row with parsed report fields in `meta` to the monthly action ledger; a dispatch row's role comes from the first role marker in the worker spec (lead skill path, `/lead <id>` or a valid `prompts/agents/<role>.md`; the `orca-worker-role` guard reads the same order), falling back to the Orca task spec via `worker-show`/`task-list` when the command carries no spec (retry starts); `item` resolves from branch claim, `role-map` entry, or unique item id/key in the spec or subagent prompt; `unit:done`/`review` recover missing role or item from the matching `dispatch` row or `worker-show`; a CLI agent type outside the bank roles maps to the generic `subagent` role; `appendAction()` stores only a bank role (`ROLES`) or `subagent` and writes `?` for any other role string; a claude `SubagentStop` with no `agent_type` and no matching `dispatch` row (a CLI-internal forked agent, not a dispatched unit) writes no row | none | code: `bin/feature/work/ledger-hook.mjs`, `bin/entity/action-ledger.mjs`; test: bin/feature/work/ledger-hook.test.mjs "orca worker-start with --task --retry-of reads the task spec via orca and records role at depth 1 and depth 2"; test: bin/feature/work/ledger-hook.test.mjs "orca worker-start records the first role marker of the spec: a reviewer spec naming prompts/commands/lead/SKILL.md is a reviewer"; test: bin/feature/work/ledger-hook.test.mjs "claude SubagentStop of an internal fork (no agent_type, no dispatch row) writes no unit:done; built-in agent types store the generic subagent role"; test: bin/entity/action-ledger.test.mjs "appendAction stores a bank role or the generic subagent role, and ? for any other role string"; test: bin/feature/work/ledger-hook.test.mjs "G4: worker-start attributes item from backlog key on unclaimed branch, worker_done recovers role/item without role-map, and subagent attributes item from prompt" |
| `bank ledger add --action <a> [--item <id>] [--detail <text>]` | normal | appends an action-ledger row with CLI, session id prefix, Orca handle, its role-map role, item, action and detail | missing bank: exits 0, nothing written | test: bin/feature/work/ledger.test.mjs "bank ledger add/read round-trips in time order, fails open on add, and joins PRs on read" |
| `bank ledger [--item <id>] [--session <prefix>]` | normal | prints the matching rows, joined with the item's PR from `gh` | `gh` fails: rows print without the PR | test: bin/feature/work/ledger.test.mjs "bank ledger add/read round-trips in time order, fails open on add, and joins PRs on read" |
| capture points | `backlog add`, `assign`, `status`, `claim`, `done` or `drop`; `handoff add` or `remove`; `log-close`; the SessionEnd close of a log the session wrote | each appends one row (`backlog:<verb>`, `handoff:add`, `handoff:remove`, `log:close` with the logged item); `backlog comment`, `backlog todo` and `role-register` append none; rows survive log deletion | none | test: bin/feature/work/ledger.test.mjs "capture points: backlog mutating verbs, handoff add/remove, log-close; role-register writes no duplicate dispatch; ledger survives log deletion" |

### 7. Pull request

Trigger/Input: a reviewed branch.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| branch | normal | finished Todo lines ticked, `git fetch` and merge of `origin/<default-branch>`, PR opened ready with an `## Asked vs delivered` section, Todo ticked again | none | prompt: `prompts/pstack/bank.md` § Bank bridge; pstack `playbooks/opening-a-pr.md`; `prompts/protocol/kanban.md` § Steps (Review) |
| pushed branch | update needed | merge of the default branch, never rebase | none | prompt: `prompts/pstack/bank.md` § Bank bridge |
| `git push` | the branch's PR is merged and none is open | denied | nothing pushed | test: bin/feature/guard/git-guard.test.mjs "git-guard: push is denied only when gh lists a MERGED PR and no OPEN one; gh failure allows" |
| `git push` | `gh` fails | allowed | none | test: bin/feature/guard/git-guard.test.mjs "git-guard: push is denied only when gh lists a MERGED PR and no OPEN one; gh failure allows" |
| item | PR exists | dispatcher sets `review` | never before the PR exists | prompt: `prompts/protocol/kanban.md` § Steps (Review); `prompts/pstack/bank.md` § Bank bridge |
| Orca lead | reports done | ticks finished Todo lines, writes the session log before reporting, and sends `worker_done` with PR URL, final head SHA, reviewer verdict on that head, session log path, and check results | missing log path: dispatcher rejects and sends the lead back | prompt: `prompts/commands/lead/SKILL.md` § Completion, `prompts/commands/dispatcher/SKILL.md` step 5 |

### 8. Merge approval

Trigger/Input: a merge-ready PR.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| PR | normal | owner asked before each merge by the dispatcher or the session talking to the owner (never a worker; an item lead never merges); one approval covers one PR; worktree removed after merge | none | prompt: `prompts/pstack/bank.md` § Bank bridge; `CLAUDE.md` § IMPORTANT Rules |
| PR | no owner approval | not merged | PR stays open | prompt: `prompts/pstack/bank.md` § Bank bridge |
| `gh pr merge` or `gh-axi pr merge` | a Bash command runs it, alone or chained after `&&` | after the tool, context tells the agent to pull main in the main checkout with `git pull --ff-only` (bank guard `pull-main`); never blocks | none | test: guards/global/pull-main/pull-main.test.mjs "fires on chained gh/gh-axi pr merge and passes on non-merge bash commands"; test: guards/global/pull-main/pull-main.test.mjs "fixtures pass"; test: guards/global/pull-main/pull-main.test.mjs "a merge injects context after the tool telling the agent to pull main in the main checkout, never blocks" |
| Bash command | another `gh pr` command, or `gh pr merge` only mentioned in `echo` text | no context injected | none | test: guards/global/pull-main/pull-main.test.mjs "fires on chained gh/gh-axi pr merge and passes on non-merge bash commands"; test: guards/global/pull-main/pull-main.test.mjs "fixtures pass" |
| reversible choice | during the run | default picked, `DEFAULT: <choice> - owner to confirm` comment; all listed once in the final report | none | prompt: `prompts/commands/dispatcher/SKILL.md` steps 8-9, `prompts/commands/lead/SKILL.md` § Report to the coordinator |
| merged PR | `backlog sync` runs | linked item moved to `done/` | an open PR keeps the item open | test: bin/feature/work/backlog-sync.test.mjs "sync: a landing PR merged after link time moves the item to done/ with the Done line and drops link and cache entry"; test: bin/feature/work/backlog-sync.test.mjs "sync: an open landing PR keeps the item and caches OPEN with the PR number, even beside an older merged one" |

### 9. Handoff

Trigger/Input: end of the run, a pause, or a pickup.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| run end | normal | session log written or updated when the work is reported done, PR or not | none | prompt: `prompts/protocol/protocol.md` § Log |
| pause | normal | `Handoff:` section written per `prompts/protocol/log.md`; a lead may write the `HANDOFF: <log>` comment; no lane or link change (no create, claim, release or status) | none | prompt: `prompts/pstack/bank.md` § Bank bridge; `prompts/protocol/log.md` § Handoff; `prompts/protocol/kanban.md` § Steps (Start) |
| pickup | normal | previous `Handoff:` (`bank recent`) and claimed item (`bank backlog show`) read first | none | prompt: `prompts/pstack/bank.md` § Bank bridge |
| `bank handoff add <log> [focus]` | normal | upserts `- <log> - <focus>` (or `- <log>` without focus) in `bank:work/<p>/CURRENT_HANDOFF.md`, created with its fixed header when missing; a known log path updates in place and other lines stay; parallel adds keep both lines; only a trailing `--project <name>` sets the project, an inner `--project` stays in the focus | none | test: bin/feature/work/handoff.test.mjs "handoff add: creates CURRENT_HANDOFF.md with exact header on missing file", "handoff add: bare entry without focus and upsert same log path in place", "handoff add: preserves unrelated lines and updates matching line in place", "handoff add concurrency: two parallel child processes preserve both lines without lost update", "handoff add: focus containing literal --project is preserved; only trailing --project <name> overrides project" |
| `bank handoff remove <log>` | registry exists | deletes only the matching line; an absent line exits 0 with no output | registry file missing: error on stderr, nonzero exit, no file created | test: bin/feature/work/handoff.test.mjs "handoff remove: deletes only matching line, silent on absent, errors when file missing" |
| `bank handoff list` | normal | prints the registry entries, or `no pending handoffs` when none or the file is missing (no file created) | none | test: bin/feature/work/handoff.test.mjs "handoff list: prints no pending handoffs on missing file without creating it, and lists entries when present" |
| dispatcher | all items settle | dispatcher writes its own session log and hands merge-ready PRs to the owner | none | prompt: `prompts/commands/dispatcher/SKILL.md` step 8 |
| dispatcher | owner asks for a report, or a batch settles | one self-contained message: `Needs you` (numbered), `Finished`, `Running`, one line per item, `Needs you` items relisted in every report until the owner handles them, `Finished` and `Running` only changes since the last report with unchanged items as one count line, the full list on request; silent between settles | none | prompt: `prompts/commands/dispatcher/SKILL.md` steps 6, 8, 9; measured by role invariants D12-D14 (`bin/feature/audit/role-invariants-dispatcher-report.mjs`) |

## Invariants

- No item is claimed and no branch is switched in the main checkout without an explicit dispatcher claim. Proven by: test: bin/feature/work/backlog.test.mjs "backlog: add, duplicate exit 2, claim, release, drop, done, bad id"; test: bin/feature/guard/git-guard.test.mjs "git-guard: blocks checkout/switch away from main in main checkout, allows in worktrees, file restore, self-switch; allows push on main and in worktree without gh stub".
- A PR merges only on the owner's approval for that PR. Proven by: prompt: `prompts/pstack/bank.md` § Bank bridge.
- Every diff gets an independent review before PR; self-review, tests or CI never count as that verdict. Proven by: prompt: pstack poteto-mode `SKILL.md` § Subagents.
- Only the item's mover writes item status (`prompts/protocol/kanban.md` Mover). Proven by: prompt: `prompts/pstack/bank.md` § Bank bridge; `prompts/commands/lead/SKILL.md` § Setup.
- A pushed branch is never rebased. Proven by: prompt: `prompts/pstack/bank.md` § Bank bridge.
- Model names live only in `prompts/pstack/models.md` Models. Proven by: test: bin/entity/pstack-models.test.mjs "registryProblems: real repo is clean, accepts bare cells, and reports fixture errors".
- Reviewer, thinker, researcher and dumbee change no file or git state. Proven by: prompt: `prompts/agents/reviewer.md`, `prompts/agents/thinker.md`, `prompts/agents/researcher.md`, `prompts/agents/dumbee.md`.

## Reference

- Goal: `docs/goals.md` "orchestrate".
- ADRs: `docs/adr/0042-orchestrate-one-item-loop.md` (superseded skill loop), `docs/adr/0045-orchestrator-picks-per-unit-effort.md`.
- Proposals: `docs/proposals/2026-11-22-orca-dispatch-design-proposal.md`, `docs/proposals/2026-11-23-orchestrator-picks-model-tier.md`, `docs/proposals/2026-11-23-specs-as-behaviour-contracts.md`.
- Map: `docs/map.md` "Annotated directory tree" (`prompts/pstack/`, `prompts/agents/`), `docs/overview/11-backlog-orchestrate.html`.

## Open

### Code versus intent

- None found.

### Undecided

- `docs/proposals/2026-11-22-orca-dispatch-design-proposal.md:34` names the agy reviewer `gemini-4-neon-high`; `prompts/pstack/models.md` `reviewer` row holds `gemini-4-neon` with effort picked per unit (ADR 0045).
- No owner states a progress-reply format or the auto-mode entry for pstack runs; the bank guard `auto-mode-override` still keys on `echo auto-mode-on`, which no live skill emits.
