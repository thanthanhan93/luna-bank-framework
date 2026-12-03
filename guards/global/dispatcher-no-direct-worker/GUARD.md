---
id: dispatcher-no-direct-worker
behaviour: the project's dispatcher starts implementer or reviewer orca workers only through an item lead, never directly
fact: caller's ORCA_TERMINAL_HANDLE equals a registered dispatcher handle in the bank while the command starts an implementer or reviewer worker
source: user order: 2026-11-30 "dispatcher must go through a lead; a dispatcher that starts implementers directly has become the lead"
created: 2026-11-30
event: before-tool
effect: block
match-tool: Bash
match-command: (?:^|[\n;|&])\s*(?:(?:do|then|else)\s+)*(?:[A-Za-z_][A-Za-z0-9_]*=\S+\s+)*(?:orca\s+orchestration\s+worker-start|(?:node\s+["']?\S*bank\.mjs["']?|["']?\S*bank(?:\.mjs)?["']?)\s+agent\s+start)\b
---
Blocked: the project's dispatcher must start implementer or reviewer orca workers only through an item lead, never directly.
Fix: start one lead per item (`/lead <item-id>` spec, or `--task <id>`), and let that lead start implementer/reviewer workers.
