---
id: orca-worker-role
behaviour: require every orca orchestration worker-start spec to name a valid role from prompts/agents/<role>.md, /lead <item-id>, or prompts/commands/lead/SKILL.md, and require implementer/reviewer worker-start to use --worktree path:<p> where <p> is an Orca child worktree of the caller
fact: role file reference or /lead <item-id> line in orca orchestration worker-start spec against prompts/agents/*.md or prompts/commands/lead/SKILL.md, plus --worktree path:<p> parentWorktreeId via orca worktree show against caller git toplevel id
source: user order: 2026-11-28 "hook-role-registration unit 2: block orca orchestration worker-start whose spec carries no prompts/agents/<role>.md line with a role from the Roles table"
created: 2026-11-28
event: before-tool
effect: block
match-tool: Bash
match-command: (?:^|[\n;|&])\s*(?:[A-Za-z_][A-Za-z0-9_]*=\S+\s+)*orca\s+orchestration\s+worker-start\b
---
Blocked: `orca orchestration worker-start` spec must carry a `Read .../prompts/agents/<role>.md` line whose `<role>` exists in `prompts/agents/*.md` (e.g. `implementer`, `reviewer`, `researcher`), or `/lead <item-id>` (or `Read .../prompts/commands/lead/SKILL.md`) for an item lead. For `implementer` and `reviewer`, `--worktree path:<p>` must name an Orca child worktree of the caller (not `current` or the caller itself).
Fix: add `Read <repo>/prompts/agents/<role>.md and act as that role.` (or `/lead <item-id>` for an item lead) to the `--spec` or `--spec-file` body, or pass `--task <id>` / `--retry-of <id>` when no spec is sent. For `implementer`/`reviewer`, create a child worktree and run `orca worktree set --worktree path:<p> --parent-worktree current`.
