---
label: wayfinder:grilling
blocked-by: 01-pr272-fix-archaeology
priority: 2
---
## Question

Who produces the outcome, and how?

- Engine runs the command the check returns (keeps "the check decides only; the engine performs the effect") vs the check spawns detached itself (engine only records the fire).
- Synchronous run with a timeout and env override vs detached fire-and-forget - extract takes ~2s, over the 2s check timeout under load.
- What is recorded on success, failure and timeout (`ran` vs error states), and how fixtures exercise a spawning check without spawning (env override).
