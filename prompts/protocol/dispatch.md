# Dispatch

Which CLI runs a delegate and which model it gets, when work crosses CLIs.
`Roles` and `Presets` below; `Models` and `Effort levels` in `prompts/pstack/models.md`.
Orca mechanics (flags, worktree, monitor): `prompts/pstack/orca.md`.

## Roles

Registry: each framework role and the file that defines it.

| role | file |
| --- | --- |
| implementer | prompts/agents/implementer.md |
| reviewer | prompts/agents/reviewer.md |
| thinker | prompts/agents/thinker.md |
| researcher | prompts/agents/researcher.md |
| dumbee | prompts/agents/dumbee.md |
| comment-sicko | prompts/agents/comment-sicko.md |
| thermo-nuclear-reviewer | prompts/agents/thermo-nuclear-reviewer.md |
| poteto-agent | prompts/agents/poteto-agent.md |

- Every `orca orchestration worker-start` spec must include `Read .../prompts/agents/<role>.md` naming a role from the table above, except an item lead, whose spawn spec is owned by `prompts/commands/dispatcher/SKILL.md` (step 4).
- When delegating a read-only investigation (reading code, logs or data, no edits) to a subagent, use the `researcher` role, not `general-purpose`.
- Never run `bank role-register` from a prompt; it is a manual command only.

## Presets

A session picks one preset; default `cheap`.
Cells name the CLI that runs the role.
The `lead` column names the CLI that runs each item lead; the `lead` row of `prompts/pstack/models.md` `Models` holds its model.
Soft guidance for `prompts/pstack/orca.md`, not enforced.

| preset | lead | implementer | reviewer | thinker | researcher |
| --- | --- | --- | --- | --- | --- |
| cheap (default) | claude | agy | agy | agy | agy |
| cross-family | claude | opencode | agy | claude | agy |
| claude-only | claude | claude | claude | claude | claude |

## Target CLI
- User-named: the CLI the user names (`claude`; `opencode`; `agy` or antigravity), or the CLI whose `Models` column or model family holds a model the user names; a `provider/model` id runs on `opencode`.
- Else, in a multi-CLI run (`/dispatcher`, an item lead, or the user asks for several CLIs): the role's column in the session's preset in `Presets` above (default `cheap`);
- Else, or a role with no `Presets` column above: this session's CLI.

## Route
- Target is this session's CLI: in-session subagent.
- Target is another CLI: Orca worker via the `orchestration` skill, even where a playbook says subagent; never a bare CLI run from a shell (`opencode run`, `agy`).
- Item lead: its own Orca session in the item worktree, one per item, CLI from the `lead` column.

## Model
- Start from the `Models` cell for the target CLI and pstack role: `implementer` → `feature, refactoring`, `bug-fix` or `perf-issue` by task; `reviewer` → `reviewer`; `thinker` → `judgment and prose`, or `strongest judgment` when the user asks for the strongest; `researcher` → `judgment and prose`, or `explore` when the task only reads and sorts (search, sweep, label each file against a fixed rubric); two failed reviews → `escalation`; item lead → `lead`.
- A model the user names wins; any other deviation follows the protocol's Dispatch section.
- Never go past the top of the target CLI's `Effort levels` ladder (the top level itself is allowed).

## Review
- An `implementer` diff is reviewed by an independent `reviewer` that did not write it, before `worker_done` or the PR.
- State each reviewer's range as resolved commit SHAs `<base-sha>..<head-sha>`, never branch or ref names; one review may cover several implementer commits in that range.
- A unit that fails review twice re-runs `implementer` on its CLI in the session preset with the `escalation` model (`Model` above).
- A blocking finding that survives the escalation round: stop the unit and report it blocked with the finding and its evidence; the owner chooses another round, a narrower PR, or closing it.

## Naming

Names of dispatch-flow tabs and item worktrees (new sessions only; no backfill of existing tabs or worktrees):

- Worker tab: `<Role> <item-id> <project>`; the dispatcher or lead renames the tab after `worker-start` (mechanics in `prompts/pstack/orca.md`), the worker never renames.
- Dispatcher and brainstormer tabs: `<Role> <project>` (no item id), renamed by their own skills at Register.
- Item worktree: display name `<item-id>: <short title>`, `--comment` the item's `Intent:`, `--pr` once the PR exists.
