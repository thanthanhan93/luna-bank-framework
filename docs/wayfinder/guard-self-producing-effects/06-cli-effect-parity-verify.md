---
label: wayfinder:research
assignee: thanthanhan93
priority: 2
status: closed
---
## Question

For every (moment, effect) cell, can Claude Code, opencode and pi each deliver it, and how? Goal (user 2026-11-06): all three CLIs equivalent on every effect and moment; a cell a CLI cannot do is recorded as a probed CLI limit, never assumed.

Cells to verify by live probe (versions: Claude Code, opencode 2.2.5, pi 1.4.0 or current):

| Moment / effect | Routed today | Open point |
|---|---|---|
| prompt-submit inject | claude, pi | opencode `session.hook('prompt')` edits `e.prompt.text` (probed once) |
| prompt-submit block | claude, pi | opencode: unknown, not probed |
| before-tool inject | claude (late) | opencode stash + `context` hook (stash route not probed); pi `sendMessage` `deliverAs:'steer'` (probed) |
| after-tool inject | claude, pi | opencode append `{type:'text'}` to `e.result.content` (probed) |
| after-tool block (late) | claude | opencode, pi: unknown |
| turn-end inject | none direct (queued) | opencode `session.synthetic` from `experimental.idle` (not probed); pi `turn_end` / `agent_before_settle` (probed) |
| pre-compact block | claude, pi | opencode: unknown |
| after-tool `script` (sync, output back to the model) | none | Claude Code not probed; opencode and pi probed with hand-written hooks |

Per cell: hook name, payload shape, delivery timing (same step, next step, next turn), probe command and log excerpt, CLI version.

## Resolution

Full findings: `docs/research/cli-effect-parity/README.md` (matrix) plus `claude.md`, `opencode.md`, `pi.md` on branch `cli-effect-parity-1106` (commit `32db1a3`, backlog `chore-probe-cli-effect-parity`).
- Every cell has a mechanism on all three CLIs: parity is adapter and `PATHS` work, not a CLI limit.
- CLI limits: prompt-submit block on opencode (throw, reason lost as `UnexpectedStatus: 500`) and pi (`{action:'handled'}`, no reason channel) stops the prompt but carries no reason.
- New routes found: opencode after-tool block (throw in `execute.after`), pre-compact block (throw in `session.hook('compaction')`), before-tool inject (stash + `context`); pi after-tool block (`{isError:true}`; `block:true` is ignored).
- after-tool script (sync, stdout back to the model) works on all three.
- Timing differs at turn-end: Claude Code continues the same run and Stop re-fires (`stop_hook_active`); opencode and pi deliver next turn.
- Not probed: pi pre-compact block, Claude Code auto-compact trigger.

Sources: `docs/wayfinder/guard-boundary/research/08-cli-effect-verification.md` (prior probes; re-run only cells marked not probed or unknown), `bin/entity/guard-effects.mjs` (`PATHS`), `adapters/opencode/bank.js`, `adapters/pi/bank.ts`, `hooks/hooks.json`, `docs/spec/memory/guards.md` Moment by effect.
