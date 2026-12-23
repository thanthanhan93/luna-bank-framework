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
- `prompts/bots/bot.md`: shared Orca project-bot template rendered into `<bot>/SOUL.md` by `bin/entity/bot.mjs` from `<bot>/bank-bot.json` (`name`, `repos`, `preset`), including per-CLI launch flags and the `agy` quota-exhaustion rule.
- `prompts/commands/lead/SKILL.md`: item lead steps (first-step `poteto-mode` read, in-session units, checks, review, PR, completion report).
- `prompts/protocol/dispatch.md`: `Roles` (role → pstack need → file) and `Presets` (one CLI per lead turn).
- `prompts/pstack/models.md`: model per role and CLI, `default effort`, `Effort levels`; `docs/adr/0045-orchestrator-picks-per-unit-effort.md` for the per-unit effort decision.
- `prompts/protocol/protocol.md` "Dispatch" (subagent vs Orca worker, model start point; `docs/adr/0046-protocol-owns-orchestration.md`), "Backlog item" and "Log"; `prompts/protocol/backlog.md` (lanes, verbs, link); `prompts/protocol/log.md` "Handoff".
- `prompts/agents/*.md`: role contracts; `prompts/protocol/dispatch.md` § Roles is the role registry, `ROLE_MODES` in `bin/entity/role-map.mjs` is the code registry (test: bin/entity/role-map.test.mjs "ROLES covers every role in protocol/dispatch.md Roles table").
- Bank guards `tool-cap-block`, `tool-cap-warn`, `tool-call-inject`, `no-nested-subagent`, `auto-mode-override`, `pull-main`: maintained under `guards/global/` and run by the guard engine (`docs/spec/memory/guards.md`).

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
| `backlog start <id> --assignee <agent>` | normal, from the ticket's repo | one command: `git fetch origin`, worktree `.worktrees/<id>` on branch `<id>` off `origin/<default-branch>` (an existing branch `<id>` or worktree is reused, never reset), claim, assign, `running`, absolute worktree path printed last | step failure: exit non-zero naming the step and what is already done | test: bin/feature/work/backlog.test.mjs "backlog start: one command fetches, creates the worktree, claims, assigns and sets running, prints the worktree path" |
| `backlog start` | item unknown, without `Intent:`, waiting on an open item, or linked to another branch | exit 2 before anything changes; no worktree, link or status written | - | test: bin/feature/work/backlog.test.mjs "backlog start: each refused precondition changes nothing" |
| `backlog start` | rerun after a partial or full start | finished steps kept, remaining steps run, same path printed, no second claim or assign comment, exit 0 | existing `.worktrees/<id>` on another branch: exit non-zero, not touched | test: bin/feature/work/backlog.test.mjs "backlog start: a partial start is completed on rerun; existing worktree on another branch or own branch commits are never reset" |
| `backlog claim` | run from the main checkout without `--branch` | exit 1, message names the worktree step | no link written | test: bin/feature/work/backlog.test.mjs "backlog: add, duplicate exit 2, claim, release, drop, done, bad id" |
| `backlog claim` | detached HEAD or non-git cwd | exit 1 | no link written | test: bin/feature/work/backlog.test.mjs "backlog claim: detached HEAD and non-git cwd are refused, no link written" |
| `backlog claim` | item linked to another branch | stdout `<id> taken by <branch>`, exit 1 | link unchanged | test: bin/feature/work/backlog.test.mjs "backlog: concurrent claimants, context output, sort, tags, cap, unavailable" |
| `backlog claim --branch --checkout` | coordinator claim from the main checkout | link written for the named branch; repeat is idempotent | conflict prints `taken by` | test: bin/feature/work/backlog.test.mjs "backlog claim --branch --checkout: delegated claim from main checkout, idempotent, conflict, validation" |
| `backlog claim` | branch is not `<id>` | link written, stdout and exit unchanged; warning on stderr naming the expected branch | none | test: bin/feature/work/backlog.test.mjs "backlog claim: warns on any branch other than the item id for both --branch and current-branch, silent when the branch is the id" |
| `git worktree add -b` | branch has no claim | reminder to add and claim an item | worktree created | test: bin/feature/guard/git-guard.test.mjs "git-guard: worktree add reminds on unclaimed branch, silent when a claim matches; deny paths untouched" |
| `git checkout`/`switch` | in the main checkout, away from main | denied | branch unchanged | test: bin/feature/guard/git-guard.test.mjs "git-guard: blocks checkout/switch away from main in main checkout, allows in worktrees, file restore, self-switch; allows push on main and in worktree without gh stub" |
| `git checkout`/`switch` | in the main checkout left on another branch, to `main` without a create flag | allowed | none | test: bin/feature/guard/git-guard.test.mjs "git-guard: main checkout left on another branch may switch back to main, every other switch or create stays denied" |
| `git checkout`/`switch` | in the main checkout left on another branch, to any other branch or with a create flag | denied, message says to switch back to main | branch unchanged | test: bin/feature/guard/git-guard.test.mjs "git-guard: main checkout left on another branch may switch back to main, every other switch or create stays denied" |

### 4. Dispatch

Trigger/Input: a unit of work ready to delegate.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| unit | normal, `prompts/protocol/dispatch.md` keeps the role in-session | Agent call to `pstack:poteto-agent` with an explicit model from the role row and a kickoff starting `Read ~/.config/luna-bank/framework/prompts/agents/<role>.md and act as that role.` | none | prompt: `prompts/global/CLAUDE.md` § Dispatch; `prompts/protocol/dispatch.md` |
| unit | inside a lead turn | in-session subagent on the lead's CLI with model from `prompts/pstack/models.md`; kickoff starts with `Read ~/.config/luna-bank/framework/prompts/agents/<role>.md and act as that role.` | none | prompt: `prompts/commands/lead/SKILL.md` step 2; `prompts/protocol/dispatch.md` |
| investigation trace | normal | `researcher` via `prompts/protocol/dispatch.md` `Presets`: in-session subagent inside a lead turn | none | prompt: `prompts/protocol/dispatch.md` `Presets`; `prompts/commands/lead/SKILL.md` |
| effort choice | any dispatch | one `DEFAULT: effort <level> for <unit> - <reason>` backlog comment | none | prompt: `prompts/protocol/protocol.md` § Dispatch |
| file-writing delegate | normal | shares the item worktree `.worktrees/<id>` named in the brief, spawned without `isolation`; separate `.worktrees/<branch>` child worktrees only for parallel implementations | none | prompt: `prompts/pstack/bank.md` § Bank bridge |
| skill (`swarm`, `arena`, `interrogate`) | on a backlog item, directly or through a playbook | shares `.worktrees/<id>`; only parallel file-writing implementations take child worktrees at `.worktrees/<child-branch>` | none | prompt: `prompts/global/CLAUDE.md` § Git Worktrees |
| Agent call | `isolation` set and the type is a framework role or Explore, or the brief names `.worktrees/` (Claude Code) | `isolation` stripped, other fields kept | none | test: bin/feature/guard/agent-isolation.test.mjs "agent-isolation: strips isolation for read-only and implementer tiers even without an item path"; test: bin/feature/guard/agent-isolation.test.mjs "agent-isolation: strips isolation when the brief names an item worktree, keeps every other field" |
| `/lead <id> [preset]` | self-contained item lead (coordinator-spawned or owner-invoked; default preset `cheap`) | binds the session to one backlog item, hires `implementer`, `reviewer`, and `researcher` as in-session subagents sharing `.worktrees/<id>` (starts no Orca worker and stays on this session's CLI; `prompts/pstack/models.md` is the starting point, and a change of model follows `prompts/protocol/protocol.md` `Dispatch` with the reason recorded in a `DEFAULT:` comment), runs tests and CI gates, gets independent `reviewer` `APPROVE` on the final head, updates Todo lines, writes the session log, opens the PR, and reports to the coordinator (bot or owner); never merges | blocked unit after escalation, non-reversible choice, or `agy` quota error: reports to the coordinator and waits; context past lead limit: writes `Handoff:` log, comments `HANDOFF:`, asks coordinator for replacement | prompt: `prompts/commands/lead/SKILL.md` |
| project bot (`prompts/bots/bot.md`) | rendered from `<bot>/bank-bot.json` (`name`, `repos`, `preset`) by `bank setup` | answers about its repos in the chat; discusses scope with the owner and writes the ticket once the owner settles or asks for it (one topic, one repo); writes owner-settled text itself (own worktree, PR, independent review, green CI); places each ticket worktree under itself (`orca worktree set --worktree path:<worktree> --parent-worktree current`); starts one lead per ticket in two terminal steps (`orca agent launch --surface terminal`, then `orca orchestration worker-start --terminal <handle> --item <n>`) sending only the ticket id and preset (`/lead <id> <preset>`); verifies PR, ledger review verdict on final commit, and session log on `worker_done`; reports ticket state from `bank backlog list`, open PRs and running workers; replaces a lead only when out of quota, stuck or out of context; merges only on explicit owner approval per PR | incomplete `worker_done` sent back to the same lead; invalid `bank-bot.json` reported as setup conflict | prompt: `prompts/bots/bot.md`; test: bin/entity/bot.test.mjs "renderBotSoul and renderSoul: renders single-repo, multi-repo, and static reviewer SOUL without frontmatter"; test: bin/feature/setup/setup-bots.test.mjs "fresh run renders SOUL.md for multi-repo, single-repo, and static reviewer bots; leaves unmanaged bots and Orca files untouched" |
| status write | the item's mover (`prompts/protocol/kanban.md` Mover) | `running` with `assignee:` and `--dispatch` when an owner starts | a non-mover only comments | prompt: `prompts/pstack/bank.md` § Bank bridge; test: bin/feature/work/backlog.test.mjs "backlog status: validates transitions, assignee, waits-on, intent, blocked comment, dispatch; works on claimed items" |
| `agy` worker | stops on quota | the lead commits and posts `HANDOFF:` if still able, reports to the coordinator and waits (never switches the shared account itself); the coordinator switches to an `agy` account with quota left without asking (`DEFAULT:` comment) and starts a new lead on the same preset, or asks the owner before switching preset; always confirms the old lead stopped and comments reason and preset on the ticket | running workers keep the old account | prompt: `prompts/commands/lead/SKILL.md` § Need a decision or blocked, `prompts/bots/bot.md` § Replace a lead |
| subagent | Agent call from a subagent | blocked | the subagent does the work or reports back | none (bank guard `no-nested-subagent`) |
| coordinator or lead | top-level session (classified as `main` in `role-map`) | no read-cap warning or block and no budget injection | none | test: bin/feature/guard/guard-dispatch.test.mjs "role map: main-role sessions are uncapped while their subagents and workers remain capped" |
| worker or subagent | prompt-defined agent (`prompts/agents/*.md`, `prompts/commands/curate/agents/*.md`) or namespaced alias | explicit read-call cap in one table (`guards/global/tool-cap-block/caps.mjs`) read by `tool-call-inject`, `tool-cap-warn`, and `tool-cap-block`; unknown external agents fall back to default cap `120` | none | test: bin/map.test.mjs "structure[agent-caps]: every prompt-defined agent and worker role has an explicit cap in the one tool-cap table every tool-cap guard imports"; test: bin/feature/guard/guard-dispatch.test.mjs "role map: every worker role and prompt-defined agent gets its explicit default budget without env override" |
| worker or subagent | read-call budget spent | further read calls blocked; subagents of all roles remain capped | report lists what is done and what remains; remainder goes to a fresh subagent | test: guards/global/tool-cap-block/tool-cap-block.test.mjs "sequence: every attempt counted, block holds after the cap, agents are separate"; test: bin/feature/guard/guard-dispatch.test.mjs "role map: main-role sessions are uncapped while their subagents and workers remain capped"; test: guards/global/tool-cap-block/tool-cap-block.test.mjs "GUARD.md body is the block reason" |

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
| diff | normal | an independent reviewer that did not write it returns `VERDICT: APPROVE \| CHANGES \| REJECT` and `REVIEWED: <base-sha>..<head-sha>` (`prompts/agents/reviewer.md:29-30`) after implementer `COMMIT: <sha>` / `TESTS: pass \| fail` (`prompts/agents/implementer.md:34-35`), before `worker_done` or PR | none | prompt: `prompts/commands/lead/SKILL.md` step 3; `prompts/agents/reviewer.md:29-30`; `prompts/agents/implementer.md:34-35` |
| unit | fails review twice | implementer re-run on its CLI with the `escalation` model | none | prompt: `prompts/commands/lead/SKILL.md` step 3 |
| unit | a blocking finding survives the escalation round | lead stops the unit and reports it blocked to the coordinator with the finding and evidence; the owner chooses another round, a narrower PR, or closing | none | prompt: `prompts/commands/lead/SKILL.md` step 3, § Need a decision or blocked |
| review gate | no independent reviewer can run | `BLOCKED: independent review` in the todolist; merge-ready stays closed | report names which reviewers ran and which are missing | prompt: pstack poteto-mode `SKILL.md` § Subagents |
| ledger hook | `dispatch`, `unit:done`, `review`, or `pr:open` event | `appendAction()` records the row with parsed report fields in `meta` to the monthly action ledger; a dispatch row's role comes from the first role marker in the worker spec (lead skill path, `/lead <id>` or a valid `prompts/agents/<role>.md`), falling back to the Orca task spec via `worker-show`/`task-list` when the command carries no spec (retry starts); `item` resolves from branch claim, `role-map` entry, or unique item id/key in the spec or subagent prompt; `unit:done`/`review` recover missing role or item from the matching `dispatch` row or `worker-show`; a CLI agent type outside the bank roles maps to the generic `subagent` role; `appendAction()` stores only a bank role (`ROLES`) or `subagent` and writes `?` for any other role string; a claude `SubagentStop` with no `agent_type` and no matching `dispatch` row (a CLI-internal forked agent, not a dispatched unit) writes no row; a child (same cli and child session) that stops again keeps the role and item of its first stop, takes no further `dispatch` row, and writes one `unit:done` per stop; for a reviewer child, a stop with no `VERDICT` line adds no `review` row, a stop repeating that child's latest verdict and range adds no `review` row, and a new verdict or range is a new review round and adds a `review` row | none | code: `bin/feature/work/ledger-hook.mjs`, `bin/entity/action-ledger.mjs`; test: bin/feature/work/ledger-hook.test.mjs "orca worker-start with --task --retry-of reads the task spec via orca and records role at depth 1 and depth 2"; test: bin/feature/work/ledger-hook.test.mjs "orca worker-start records the first role marker of the spec: a reviewer spec naming prompts/commands/lead/SKILL.md is a reviewer"; test: bin/feature/work/ledger-hook.test.mjs "claude SubagentStop of an internal fork (no agent_type, no dispatch row) writes no unit:done; built-in agent types store the generic subagent role"; test: bin/entity/action-ledger.test.mjs "appendAction stores a bank role or the generic subagent role, and ? for any other role string"; test: bin/feature/work/ledger-hook.test.mjs "repeat stop of one agy reviewer: pause stop then verdict stop leaves one review row with the final verdict and range, both unit:done keep role reviewer"; test: bin/feature/work/ledger-hook.test.mjs "a child returning to an earlier verdict on one range is a new review row: CHANGES, APPROVE, CHANGES keeps all three"; test: bin/feature/work/ledger-hook.test.mjs "G4: worker-start attributes item from backlog key on unclaimed branch, worker_done recovers role/item without role-map, and subagent attributes item from prompt" |
| `bank ledger add --action <a> [--item <id>] [--detail <text>]` | normal | appends an action-ledger row with CLI, session id prefix, Orca handle, its role-map role, item, action and detail | missing bank: exits 0, nothing written | test: bin/feature/work/ledger.test.mjs "bank ledger add/read round-trips in time order, fails open on add, and joins PRs on read" |
| `bank ledger [--item <id>] [--session <prefix>]` | normal | prints the matching rows, joined with the item's PR from `gh` | `gh` fails: rows print without the PR | test: bin/feature/work/ledger.test.mjs "bank ledger add/read round-trips in time order, fails open on add, and joins PRs on read" |
| capture points | `backlog add`, `assign`, `status`, `claim`, `done` or `drop`; `log-close`; the SessionEnd close of a log the session wrote | each appends one row (`backlog:<verb>`, `log:close` with the logged item); `backlog comment`, `backlog todo` and `role-register` append none; rows survive log deletion | none | test: bin/feature/work/ledger.test.mjs "capture points: backlog mutating verbs, log-close; role-register writes no duplicate dispatch; ledger survives log deletion" |

### 7. Pull request

Trigger/Input: a reviewed branch.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| branch | normal | finished Todo lines ticked, `git fetch` and merge of `origin/<default-branch>`, PR opened ready with an `## Asked vs delivered` section, Todo ticked again | none | prompt: `prompts/pstack/bank.md` § Bank bridge; pstack `playbooks/opening-a-pr.md`; `prompts/protocol/kanban.md` § Steps (Review) |
| pushed branch | update needed | merge of the default branch, never rebase | none | prompt: `prompts/pstack/bank.md` § Bank bridge |
| `git push` | the branch's PR is merged and none is open | denied | nothing pushed | test: bin/feature/guard/git-guard.test.mjs "git-guard: push is denied only when gh lists a MERGED PR and no OPEN one; gh failure allows" |
| `git push` | `gh` fails | allowed | none | test: bin/feature/guard/git-guard.test.mjs "git-guard: push is denied only when gh lists a MERGED PR and no OPEN one; gh failure allows" |
| item | PR exists | coordinator sets `review` | never before the PR exists | prompt: `prompts/protocol/kanban.md` § Steps (Review); `prompts/pstack/bank.md` § Bank bridge |
| Orca lead | reports done | ticks finished Todo lines, writes the session log before reporting, and sends `worker_done` with PR URL, final head SHA, reviewer verdict on that head, session log path, and check results | missing log path: coordinator sends the lead back | prompt: `prompts/commands/lead/SKILL.md` step 5, `prompts/bots/bot.md` |

### 8. Merge approval

Trigger/Input: a merge-ready PR.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| PR | normal | owner asked before each merge by the coordinator or the session talking to the owner (never a worker; an item lead never merges); one approval covers one PR; worktree removed after merge | none | prompt: `prompts/pstack/bank.md` § Bank bridge; `CLAUDE.md` § IMPORTANT Rules |
| PR | no owner approval | not merged | PR stays open | prompt: `prompts/pstack/bank.md` § Bank bridge |
| `gh pr merge` or `gh-axi pr merge` | a Bash command runs it, alone or chained after `&&` | after the tool, context tells the agent to pull main in the main checkout with `git pull --ff-only` (bank guard `pull-main`); never blocks | none | test: guards/global/pull-main/pull-main.test.mjs "fires on chained gh/gh-axi pr merge and passes on non-merge bash commands"; test: guards/global/pull-main/pull-main.test.mjs "fixtures pass"; test: guards/global/pull-main/pull-main.test.mjs "a merge injects context after the tool telling the agent to pull main in the main checkout, never blocks" |
| Bash command | another `gh pr` command, or `gh pr merge` only mentioned in `echo` text | no context injected | none | test: guards/global/pull-main/pull-main.test.mjs "fires on chained gh/gh-axi pr merge and passes on non-merge bash commands"; test: guards/global/pull-main/pull-main.test.mjs "fixtures pass" |
| reversible choice | during the run | default picked, `DEFAULT: <choice> - owner to confirm` comment; all listed once in the final report | none | prompt: `prompts/commands/lead/SKILL.md` § Need a decision or blocked |
| merged PR | `backlog sync` runs | linked item moved to `done/` | an open PR keeps the item open | test: bin/feature/work/backlog-sync.test.mjs "sync: a landing PR merged after link time moves the item to done/ with the Done line and drops link and cache entry"; test: bin/feature/work/backlog-sync.test.mjs "sync: an open landing PR keeps the item and caches OPEN with the PR number, even beside an older merged one" |

### 9. Handoff

Trigger/Input: end of the run, a pause, or a pickup.

| Input | Condition | Observable result | On failure | Proven by |
|---|---|---|---|---|
| run end | normal | session log written or updated when the work is reported done, PR or not | none | prompt: `prompts/protocol/protocol.md` § Log |
| pause | normal | `Handoff:` section written per `prompts/protocol/log.md`; a lead may write the `HANDOFF: <log>` comment; no lane or link change (no create, claim, release or status) | none | prompt: `prompts/pstack/bank.md` § Bank bridge; `prompts/protocol/log.md` § Handoff; `prompts/protocol/kanban.md` § Steps (Start) |
| pickup | normal | previous `Handoff:` (`bank recent`) and claimed item (`bank backlog show`) read first | none | prompt: `prompts/pstack/bank.md` § Bank bridge |

## Invariants

- No item is claimed and no branch is switched in the main checkout without an explicit coordinator claim. Proven by: test: bin/feature/work/backlog.test.mjs "backlog: add, duplicate exit 2, claim, release, drop, done, bad id"; test: bin/feature/guard/git-guard.test.mjs "git-guard: blocks checkout/switch away from main in main checkout, allows in worktrees, file restore, self-switch; allows push on main and in worktree without gh stub".
- A PR merges only on the owner's approval for that PR. Proven by: prompt: `prompts/pstack/bank.md` § Bank bridge.
- Every diff gets an independent review before PR; self-review, tests or CI never count as that verdict. Proven by: prompt: pstack poteto-mode `SKILL.md` § Subagents.
- Only the item's mover writes item status (`prompts/protocol/kanban.md` Mover). Proven by: prompt: `prompts/pstack/bank.md` § Bank bridge; `prompts/commands/lead/SKILL.md` step 1.
- A pushed branch is never rebased. Proven by: prompt: `prompts/pstack/bank.md` § Bank bridge.
- Model names live only in `prompts/pstack/models.md` Models. Proven by: test: bin/entity/pstack-models.test.mjs "registryProblems: real repo is clean, accepts bare cells, and reports fixture errors".
- Reviewer, thinker and researcher change no file or git state. Proven by: prompt: `prompts/agents/reviewer.md`, `prompts/agents/thinker.md`, `prompts/agents/researcher.md`.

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
