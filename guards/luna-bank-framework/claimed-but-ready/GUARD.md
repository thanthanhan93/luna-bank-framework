---
id: claimed-but-ready
behaviour: a claimed backlog item gets its assignee and running status, or its claim released, before the dispatcher turns to another step
fact: a backlog item has a .claim file while its status frontmatter is still ready
source: Failures: work/luna-bank-framework/log/2026-11-23-2223-dispatcher-bank-ui-overhaul.md (user 2026-11-23 "nãy h dispatch có chuyển state ko sao ticket nào cũng ready mà ko có state running hay review?")
created: 2026-11-23
event: prompt-submit
effect: inject
---
claimed backlog item(s) are still status ready: before the next step, for each one set the assignee and running (`node bin/bank.mjs backlog assign <id> <agent>`, then `node bin/bank.mjs backlog status <id> running`), or release a claim you are not working (`node bin/bank.mjs backlog release <id>`); `node bin/bank.mjs backlog list` shows which
