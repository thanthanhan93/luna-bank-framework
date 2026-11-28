# Dispatch

Which CLI runs a delegate and which model it gets, when work crosses CLIs.
Tables live in `${BANK_REF}/../pstack/models.md`: `Presets` (CLI per role), `Models` (model per pstack role and CLI), `Effort levels`.
Orca mechanics (flags, worktree, monitor): `prompts/pstack/orca.md`.

## Target CLI
- User-named: the CLI the user names (`claude`; `opencode`; `agy` or antigravity), or the CLI whose `Models` column or model family holds a model the user names; a `provider/model` id runs on `opencode`.
- Else, in a multi-CLI run (`/dispatcher`, an item lead, or the user asks for several CLIs): the role's column in the session's preset (default `cheap`); for an `agy` cell, a task that writes the bank goes to `opencode`.
- Else, or a role with no `Presets` column: this session's CLI.

## Route
- Target is this session's CLI: in-session subagent.
- Target is another CLI: Orca worker via the `orchestration` skill, even where a playbook says subagent.
- Item lead: its own Orca session in the item worktree, one per item, CLI from the `lead` column.

## Model
- Start from the `Models` cell for the target CLI and pstack role: `implementer` → `feature, refactoring`, `bug-fix` or `perf-issue` by task; `reviewer` → `reviewer`; two failed reviews → `escalation`; item lead → `claude lead`.
- A model the user names wins; any other deviation follows the protocol's Dispatch section.
- Never pass the top of the target CLI's `Effort levels` ladder.
