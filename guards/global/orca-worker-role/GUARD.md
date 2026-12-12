---
id: orca-worker-role
behaviour: require every orca orchestration worker-start spec to name a valid role from prompts/agents/<role>.md, /lead <item-id>, or prompts/commands/lead/SKILL.md, require a lead worker-start to carry --agent claude, --model equal to the claude cell of the lead row of prompts/pstack/models.md and --effort, and require implementer/reviewer worker-start to use --worktree current, caller worktree path:<p>, or an Orca child worktree path:<p> of the caller
fact: role file reference or /lead <item-id> line in orca orchestration worker-start spec against prompts/agents/*.md or prompts/commands/lead/SKILL.md, plus, for a lead spec, --agent claude, --model against the lead row claude cell of prompts/pstack/models.md and --effort, plus --worktree current or path:<p> matching caller git toplevel or an Orca child worktree (parentWorktreeId via orca worktree show)
source: user order: 2026-11-28 "hook-role-registration unit 2: block orca orchestration worker-start whose spec carries no prompts/agents/<role>.md line with a role from the Roles table"
created: 2026-11-28
event: before-tool
effect: block
match-tool: Bash
match-command: (?:^|[\n;|&])\s*(?:(?:do|then|else|elif|if|while|until|\{)\s+|\(\s*|[A-Za-z_][A-Za-z0-9_]*=\S+\s+)*orca\s+orchestration\s+worker-start\b
---
Blocked: `orca orchestration worker-start` spec must carry a `Read .../prompts/agents/<role>.md` line whose `<role>` exists in `prompts/agents/*.md` (e.g. `implementer`, `reviewer`, `researcher`), or `/lead <item-id>` (or `Read .../prompts/commands/lead/SKILL.md`) for an item lead. An item lead must start with `--agent claude`, `--model <the claude cell of the lead row of prompts/pstack/models.md>` and `--effort <level>`. For `implementer` and `reviewer`, `--worktree` must be `current`, `path:<caller>` (shared ticket worktree), or `path:<p>` naming an Orca child worktree of the caller (for parallel implementations).
Fix: add `Read <repo>/prompts/agents/<role>.md and act as that role.` (or `/lead <item-id>` for an item lead; start the lead with `--agent claude --model <lead claude cell>` and `--effort <level>`) to the `--spec` or `--spec-file` body, or pass `--task <id>` / `--retry-of <id>` when no spec is sent. For `implementer`/`reviewer`, pass `--worktree current` (or `--worktree path:<caller>`) to share the ticket worktree, or create a child worktree for parallel implementations and run `orca worktree set --worktree path:<p> --parent-worktree current`.
