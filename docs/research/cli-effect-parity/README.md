# CLI effect parity: probe summary

Date 2026-11-06. Versions: Claude Code 2.1.318, opencode 2.2.5, pi 1.4.0.
Goal (user): every (moment, effect) cell equivalent on Claude Code, opencode and pi; a cell a CLI cannot do is a probed CLI limit.
Current full matrix (pre-tool, post-tool, end-turn, compaction, prompt-submit x block, command, inject): [matrix.md](matrix.md); it supersedes the Matrix below where they differ.
Per-CLI evidence: [claude.md](claude.md), [opencode.md](opencode.md), [pi.md](pi.md); earlier probes: `docs/wayfinder/guard-boundary/research/08-cli-effect-verification.md` (branch `feat-extract-graph-worktree-1106`).
Probes ran on `jet-executor/glm-5p3-flash` agents, one clean hook or plugin per cell; the lead spot-checked hook logs and replies for Claude Code after-tool script, opencode before-tool inject and after-tool block, pi after-tool block.

## Matrix

Cell = can the CLI deliver it; timing; mechanism. `routed` = already in `PATHS` (`bin/entity/guard-effects.mjs`).

| Moment / effect | Claude Code | opencode | pi |
|---|---|---|---|
| prompt-submit inject | yes, same step (routed) | yes, same turn: `session.hook('prompt')` edits `e.prompt.text` (research 08) | yes, same turn: `input` transform (routed) |
| prompt-submit block | yes, reason to caller (routed) | **partial**: throw stops the prompt, reason lost (`UnexpectedStatus: 500`); `{deny, reason}` ignored | **partial**: `input` `{action:'handled'}` drops the prompt; no reason channel to the model (routed) |
| before-tool block | yes, deny, tool not run (routed) | yes, throw (routed) | yes, `tool_call` block (routed) |
| before-tool inject | yes, after the call (routed, late) | yes, next step: `execute.before` stash, `context` hook pushes to `e.system` | yes, next request: `sendMessage` `deliverAs:'steer'` (research 08) |
| after-tool inject | yes, same turn (routed) | yes, same step: append text to `e.result.content` (research 08) | yes, `tool_result` text block (routed) |
| after-tool block (late) | yes, reason fed back same turn (routed) | yes, same step: throw in `execute.after` replaces the result with an error | yes: `tool_result` `{isError:true}` + text; `block:true` is ignored silently |
| turn-end inject | yes, Stop `additionalContext`, model continues same run; Stop re-fires (`stop_hook_active`), loop risk | yes, next turn: `session.synthetic` `delivery:'steer'` on `execution.succeeded` (research 08) | yes, next turn: `agent_before_settle` custom message (research 08) |
| pre-compact block | yes for manual `/compact` (routed); auto-compact not probed | yes: throw in `session.hook('compaction')` aborts it, step ends with the reason as CLI error | routed `{cancel:true}` (`adapters/pi/bank.ts:198-209`), **not probed** |
| after-tool script (sync, stdout to model) | yes, `additionalContext` | yes, `execFileSync` + `e.result.content` (research 08) | yes, `execFileSync` + text block (re-probed) |

## Findings

- Every cell has a mechanism on all three CLIs; parity is an adapter and `PATHS` job, not a CLI limit, except the two partial cells.
- **Partial cells (CLI limits as probed):** prompt-submit block on opencode and pi stops the prompt but no block reason reaches the model or user as a message.
- **before-tool inject is late on all three:** no CLI delivers it before the call; equivalent.
- **turn-end inject timing differs:** Claude Code continues the same run (and Stop re-fires: a turn-end guard must check `stop_hook_active`); opencode and pi deliver at the next turn.
- **Not probed:** pi pre-compact block (needs a session full enough to compact); Claude Code auto-compact trigger.
- Side facts: `claude -p` exits 0 even when a hook blocks; pi `-e` needs an absolute path (a relative path loads nothing, silently); opencode plugins load only with `opencode run --standalone`; opencode auto-compaction can be forced with `"compaction":{"keep":2000}` and a model `limit.context: 3000`.
