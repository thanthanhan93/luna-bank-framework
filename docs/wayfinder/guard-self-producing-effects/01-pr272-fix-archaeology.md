---
label: wayfinder:research
assignee: thanthanhan93
priority: 1
status: closed
---
## Question

What exactly did PR 272's `fix` effect and its opencode after-tool route do, and why were they disabled?

- Declaration fields a fix guard carried (a `command` field? `match-path`?), what the engine ran, sync or detached, what "result `ran`" recorded, and where stdout went on each CLI.
- The opencode after-tool route: adapter code shape, how the reply was (not) delivered.
- The disabling change: which PR or session removed them, and the reason it recorded.

Sources: git history of `bin/entity/guard-effects.mjs`, `bin/feature/guard-*.mjs`, `adapters/opencode/bank.js`; PR 271 and 272 diffs (`gh-axi pr diff/view`); closed map `docs/wayfinder/guard-boundary/` and its proposal Section 5; bank session logs 2026-11-06 (`remove-dead-guard-fields`, `guard-engine-refactor-orchestrate`).

## Resolution

Full findings: `research/2026-11-06-pr272-fix-archaeology.md` on throwaway branch `research/fix-effect-272` (commit `265ee01`, pushed, no PR).
- Old `fix`: guard declared `command` (+ matchers); engine awaited `/bin/sh -c <command>` in a detached process group under `BANK_GUARD_FIX_TIMEOUT_MS` (3s default), verified path changes by sha256 digest (`changed`/`unchanged`); `f71786e` added path-less fixes recording result `ran` with stdout (cap 2000 chars) wrapped as a synthetic inject message.
- Opencode route: commit `a8ed895` ran `guard run after-tool --cli opencode` synchronously in `execute.after`, but only `console.error(v.systemMessage)` - the fix message was dropped (no channel to the model); claude got `additionalContext`, pi a tool_result text block.
- Disabled by PR 291 (approved guard-boundary proposal Section 1, 3.2, 5): child process execution, digest hashing, overlap detection and time-budgeting inside hook lifecycles produced race conditions, hidden environment mutations and silent failures, violating guard condition 3 (feedback before the next step). PR 272 was closed unmerged; pull-main retired, re-added as an inject guard on claude+pi only.
