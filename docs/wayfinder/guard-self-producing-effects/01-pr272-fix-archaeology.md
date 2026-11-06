---
label: wayfinder:research
assignee: thanthanhan93
priority: 1
---
## Question

What exactly did PR 272's `fix` effect and its opencode after-tool route do, and why were they disabled?

- Declaration fields a fix guard carried (a `command` field? `match-path`?), what the engine ran, sync or detached, what "result `ran`" recorded, and where stdout went on each CLI.
- The opencode after-tool route: adapter code shape, how the reply was (not) delivered.
- The disabling change: which PR or session removed them, and the reason it recorded.

Sources: git history of `bin/entity/guard-effects.mjs`, `bin/feature/guard-*.mjs`, `adapters/opencode/bank.js`; PR 271 and 272 diffs (`gh-axi pr diff/view`); closed map `docs/wayfinder/guard-boundary/` and its proposal Section 5; bank session logs 2026-11-06 (`remove-dead-guard-fields`, `guard-engine-refactor-orchestrate`).
