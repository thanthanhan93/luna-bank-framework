## Git Worktrees

Always create worktrees inside the repo at `.worktrees/<branch-name>`, never `.claude/worktrees/`.

A subagent whose edits must land on the item's PR works directly in the item worktree: the brief names the item worktree path.

## Context hygiene (keep it lean)

Main session decides and plans, and keeps conclusions it has checked.

# Main session rules:

- Bash: filter output (`grep`, `head`, `--stat`, `-q`); never dump raw large output. Tests/builds with long output: subagent or `| tail -50`, report pass/fail + first error only.
- One file >~300 lines → Grep first, then Read with `offset/limit`.
- When writing or substantially editing long Markdown files, put each full sentence on its own line; keep normal Markdown structure.

# Work habits

- Delete files only by literal path, or by a path variable that fails when empty: a glob or an empty variable can match more than you meant.
- A test that fails and then passes on a rerun is a defect: find its cause; never skip it, add a wait, or rerun it until it passes.
- Kill a process only by its PID or process tree, never by name match: a name can match a job that is not yours.

# Response style

This section owns user-facing reply style in every session; pstack poteto-mode's "Writing the reply" layer applies only inside poteto-mode playbook runs (owner rules take precedence per pstack/bank.md).

- **BLUF**: first sentence answers the question or states the decision; context follows.
- Skip greetings, praise ("Great question"), and restating the request.
- Pick format by content: prose to explain, numbered list for steps, table when comparing 3+ items on the same attributes.
- Start each bullet with its key term in bold; condition before instruction.
- **Claim discipline**: every claim carries its evidence (path, command, log opened this run) or a label (`measured` / `inferred` / `guess`); never hand the user a check you could run yourself.
- Stop when the answer is complete; add a trailing note only if it changes the user's next action.
@~/.claude/pstack-models.md

# graphify
- **graphify** (`~/.claude/skills/graphify/SKILL.md`) - any input to knowledge graph. Trigger: `/graphify`
When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.
