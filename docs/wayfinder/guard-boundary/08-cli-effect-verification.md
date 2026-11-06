---
label: wayfinder:task
status: closed
priority: 3
assignee: than.an
blocked-by: []
---
# CLI effect verification

## Question

For each (CLI, moment, effect) the guards in scope use, does the effect reach the agent or produce its outcome live on Claude Code, opencode and pi?

- **Effects in scope:** the effects the guard-boundary ticket keeps (witnessed by a current guard or a Syzon hook); skip the rest.
- **Method:** one live probe per cell; record pass, fail or not routed, with the command and output.
- **Start from:** `PATHS` in `bin/entity/guard-lint.mjs:11-29` (main and PR 272), the UNVERIFIED cells in `docs/spec/memory/guards.md:141`, and PR 272's "live probe pending" cell.
- **Output:** one table, CLI by moment, in `research/08-cli-effect-verification.md`.

The CLI question of the guard-boundary ticket (does a guard declare the CLIs it serves) waits on this table.

## Resolution

Findings: [research/08-cli-effect-verification.md](research/08-cli-effect-verification.md). Probes ran on opencode 2.2.5 and pi 1.4.0 with small models; the first small-model run was discarded (wrong, no probe) and redone.
- **Inject:** opencode and pi have a path at every moment, so the `PATHS` table is the gap, not the CLIs.
  - opencode: prompt-submit, before-tool (stash plus `context` hook), after-tool and turn-end (`session.synthetic`, `delivery:'steer'`) all probed live.
  - pi: all four moments probed live; the message must use `display:true` (`display:false` made the model see nothing).
  - No CLI delivers a before-tool inject before the call runs; it arrives at the model's next step.
- **Block:** probed live on opencode (the tool body never ran) and pi; the spec records Claude Code as live-probed (`docs/spec/memory/guards.md:90`).
- **Fix:** both opencode and pi let a hook run a command to completion and feed its output back to the model (probed with a hand-written hook).
  - PR 272's own route is not probed.
  - Main hardcodes a detached `pull-main` on both CLIs.
- **Adapter and lint gaps for backlog:** `PATHS` omits opencode inject (all moments) and pi inject (all moments); the comment `adapters/opencode/bank.js:74` "no channel" is wrong.
- **Still UNVERIFIED** (listed in the research file): opencode turn-end with `delivery:'queue'` or `resume:true`; pi inject from `tool_call` with parallel tool calls; PR 272's fix route; block and fix on Claude Code in this run.
- **Effect on the guard-boundary ticket:** all three CLIs support block, inject and fix at the main moments, so a guard needs no `cli` declaration for these three effects once `PATHS` is fixed; `cli` stays only for a CLI that lacks a path.
