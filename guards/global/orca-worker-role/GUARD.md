---
id: orca-worker-role
behaviour: require every orca orchestration worker-start or bank agent start spec to name a valid role from prompts/agents/<role>.md, /lead <item-id>, or prompts/commands/lead/SKILL.md
fact: role file reference or /lead <item-id> line in worker-start spec against prompts/agents/*.md or prompts/commands/lead/SKILL.md
source: user order: 2026-11-28 "hook-role-registration unit 2: block orca orchestration worker-start whose spec carries no prompts/agents/<role>.md line with a role from the Roles table"
created: 2026-11-28
event: before-tool
effect: block
match-tool: Bash
match-command: (?:^|[\n;|&])\s*(?:(?:do|then|else)\s+)*(?:[A-Za-z_][A-Za-z0-9_]*=\S+\s+)*(?:orca\s+orchestration\s+worker-start|(?:node\s+["']?\S*bank\.mjs["']?|["']?\S*bank(?:\.mjs)?["']?)\s+agent\s+start)\b
---
Blocked: `orca orchestration worker-start` / `bank agent start` spec must carry a `Read .../prompts/agents/<role>.md` line whose `<role>` exists in `prompts/agents/*.md` (e.g. `implementer`, `reviewer`, `researcher`), or `/lead <item-id>` (or `Read .../prompts/commands/lead/SKILL.md`) for an item lead.
Fix: add `Read <repo>/prompts/agents/<role>.md and act as that role.` (or `/lead <item-id>` for an item lead) to the `--spec` or `--spec-file` body, or pass `--task <id>` / `--retry-of <id>` when no spec is sent.
