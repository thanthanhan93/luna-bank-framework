---
id: dispatcher-no-direct-worker
behaviour: the project's dispatcher starts implementer orca workers only through an item lead, never directly
fact: caller's session id or ORCA_TERMINAL_HANDLE equals a registered dispatcher session id or handle in the bank while the command starts an implementer worker
source: user order: 2026-11-30 "dispatcher must go through a lead; a dispatcher that starts implementers directly has become the lead"; 2026-12-06 "dispatcher may dispatch a reviewer itself"
created: 2026-11-30
event: before-tool
effect: block
match-tool: Bash
match-command: (?:^|[\n;|&])\s*(?:(?:do|then|else|elif|if|while|until|\{)\s+|\(\s*|[A-Za-z_][A-Za-z0-9_]*=\S+\s+)*orca\s+orchestration\s+worker-start\b
---
Blocked: the project's dispatcher must start implementer orca workers only through an item lead, never directly.
Fix: start one lead per item (`/lead <item-id>` spec, or `--task <id>`), and let that lead start implementer workers.
