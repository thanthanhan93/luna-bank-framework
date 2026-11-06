# Moment x effect x CLI matrix

Date 2026-11-06.
Versions: Claude Code 2.1.318, opencode 2.2.5, pi 1.4.0.
Question (user): for each moment (pre-tool, post-tool, end-turn, compaction, prompt-submit) and each effect (block, command, inject), can Claude Code, opencode and pi deliver it, and how?
Method: official docs first, then installed source, then a live probe for every cell the docs leave open or where they disagree.
Every cell below was probed live; "doc" marks cells the docs also state.
This file replaces the matrix in [README.md](README.md) where they differ (see Corrections).

## Terms

- **block**: stop the moment's action and tell the model or the user why.
  At end-turn, block means keep the agent going and say what to do next.
  At post-tool the tool already ran, so block means flag the result as failed.
- **command**: run a shell command synchronously from the hook and get its stdout to the model.
- **inject**: add context for the model.
- **same step / next step / next turn**: when the model sees it relative to the moment.

None of the three CLIs has a first-class "command" or "inject" effect.
Both are patterns built on hooks; only "block" has a named mechanism everywhere.

## Matrix

| Moment / effect | Claude Code | opencode | pi |
|---|---|---|---|
| pre-tool block | yes, same step. `PreToolUse` `permissionDecision:"deny"` or exit 2 (doc) | yes, same step. throw in `execute.before` (doc) | yes, same step. `tool_call` returns `{block,reason}` (doc) |
| pre-tool command | yes, via `additionalContext` only. plain stdout never reaches the model | partial. run in `execute.before`; stdout reaches the model through the throw (blocks) or `context` (next step) | yes. `pi.exec` in `tool_call`; stdout through the block reason or a steer message |
| pre-tool inject | late. `additionalContext` arrives after the tool result (doc) | late. stash + `context` hook, or `session.synthetic`; next step | late. `sendMessage` `deliverAs:'steer'`; after the tool result (doc) |
| post-tool block | partial, tool already ran. `PostToolUse` `decision:"block"` or exit 2; reason shown next to the result (doc) | yes, tool already ran. throw in `execute.after` turns the result into an error | partial, tool already ran. `tool_result` `{isError:true, content+text}`; `{block:true}` is ignored |
| post-tool command | yes, via `additionalContext` only | yes. `execFileSync`, append to `e.result.content` | yes. `pi.exec`, append to `content` |
| post-tool inject | yes, same turn. `additionalContext` (doc) | yes, same step. append `{type:'text'}` to `e.result.content`; writing `e.result.output` has no effect | yes, same step. append to `content`, or steer message |
| end-turn block | yes, same run. `Stop` `decision:"block"` + `reason`, or exit 2 (doc); capped at 8 consecutive continuations | **no verdict channel**. throw in `experimental.idle` fails the run; nearest route is the inject row | yes, same run. `turn_end` or `agent_before_settle` returns `{continue:true, entries}` (doc); `agent_end` result is ignored |
| end-turn command | yes, via `additionalContext` only | partial. `execFileSync` in `experimental.idle`, then `session.synthetic` with stdout | yes. `pi.exec` in `agent_before_settle`, stdout in the entry with `continue:true` |
| end-turn inject | yes, same run, forces a continuation. `Stop` `additionalContext` (doc) | yes, same run, one more step. `session.synthetic` from `experimental.idle` (hook not in docs) | partial. entry + `continue:true` for one more request; without `continue` no request follows |
| compaction block | yes on `/compact`. `PreCompact` exit 2 or `decision:"block"`; reason goes to the user, not the model (doc). auto: hook fires, block effect unsettled | yes, but the run dies. throw in `session.hook('compaction')`, no `compaction.ended` | yes, manual and threshold. `session_before_compact` returns `{cancel:true}` (doc); the model gets no reason |
| compaction command | yes. plain stdout goes into the summary (doc) | yes. `execFileSync`, stdout in `e.result.summary` | yes. `pi.exec`, stdout in the returned `compaction.summary` |
| compaction inject | partial. plain stdout works; `additionalContext` JSON does not (undocumented) | yes. `e.system.push(...)` in the hook; `e.result={summary}` skips the summarizer (doc) | yes. write `compaction.summary`; `session_compact` is observe-only |
| prompt-submit block | yes. `UserPromptSubmit` `decision:"block"` or exit 2; reason to the user, not the model (doc) | partial. throw stops the prompt; reason lost (`UnexpectedStatus: 500`); docs: "No typed rejection API" | partial. `input` returns `{action:'handled'}`; no reason field. a reason reaches the model only through a `sendMessage` deferred with `setTimeout`, in rpc mode |
| prompt-submit command | yes. plain stdout becomes context (doc) | yes. `execFileSync`, append to `e.prompt.text` | yes. `pi.exec`, `{action:'transform', text}` |
| prompt-submit inject | yes. plain stdout or `additionalContext` (doc) | yes. append to `e.prompt.text`, or stash + `context` | yes. `input` `transform`, or `before_agent_start` `{message}` / `{systemPrompt}` |

## Limits found

1. **pre-tool inject is late on all three.**
   No CLI gets context to the model before the tool runs; use block when the call must not happen.
2. **post-tool block is feedback, not prevention, on all three.**
   The tool already ran; the side effect stays.
3. **Prompt-submit block loses its reason to the model on all three.**
   Claude Code sends the reason to the user only.
   opencode loses it.
   pi has no field for it and a workaround that works only in rpc mode.
4. **Compaction block does not tell the model on any CLI.**
   On opencode the run also dies.
5. **opencode has no end-turn block.**
   The route is an extra synthetic message from `experimental.idle`, a hook the docs do not list; it can change between versions.
6. **Claude Code plain stdout reaches the model only at some moments.**
   Plain stdout works at prompt-submit and pre-compact (hooks.md:823-826).
   At pre-tool, post-tool and Stop the command output must be wrapped in `additionalContext`.
7. **pi uses two different block mechanisms.**
   `tool_call` uses `{block:true}`; `tool_result` uses `isError:true`, and `block:true` there is silently ignored.
8. **Loop risk.**
   Claude Code `Stop` re-fires with `stop_hook_active`; pi `turn_end` and `agent_before_settle` re-fire after the extra turn.
   Both loop if the guard continues unconditionally.
   Observed on Claude Code (`claude.md` section 4b): an unconditional Stop `decision:"block"` fired 9 times in 90 s and no final reply printed.
   The 8-continuation cap is from the docs (hooks.md:2857); this probe hit the 90 s alarm first, so the cap was not seen to end the loop.
   opencode `experimental.idle` fired twice in the probe (`fired=0`, `fired=1`) before the run succeeded.

## Not verified

- **Claude Code auto-compact block.**
  PreCompact fires with `trigger:"auto"` (set `CLAUDE_CODE_AUTO_COMPACT_WINDOW=100000`), but compaction never completed in the probe, so whether a block takes effect is only documented (hooks.md:3320).
- **Claude Code `SubagentStop`** (doc only), the Stop 8-continuation cap, `updatedInput` and `updatedToolOutput`.
- **pi:** overflow compaction (`reason:"overflow"`); a user-facing reason through `ctx.ui.notify`; `isError` presentation on non-Anthropic providers; `deliverAs:'nextTurn'` from `input`.
- **opencode:** manual-compaction throw (only the hook firing was probed); `Tool.Error` versus a plain `Error`; `delivery` and `resume` options of `session.synthetic`.
- **All CLIs:** only the shell tool (Bash) was probed for tool moments; modes were `claude -p`, `opencode run --standalone`, `pi -p --mode json` and rpc; one run per cell, one model per CLI (opencode `9router/role-fast`).

## Corrections to README.md

- **opencode turn-end:** README says next turn through `session.synthetic` on `execution.succeeded`.
  Probed here: `session.synthetic` from `experimental.idle` resumes the same run.
- **pi pre-compact block:** README says not probed; now probed, works (`{cancel:true}`).
- **pi prompt-submit block:** README says no reason channel; a deferred `sendMessage` carries one in rpc mode.
- **Claude Code auto-compact:** README says not probed; PreCompact fires, completion not reached.
- **opencode docs:** README does not note that `prompt`, `experimental.idle` and `session.synthetic` are missing from `/build/plugins/effect/`.
  `prompt` and `synthetic` are on `/build/plugins/server/`; `experimental.idle` is only in the 2.2.5 binary.

## Evidence

**Claude Code**
- Docs: https://code.claude.com/docs/en/hooks (copy read at hooks.md lines 795-830, 997-1036, 1125-1150, 1480-1562, 1745-2002, 2211-2290, 2617-2650, 2764-2867, 3312-3372).
- Config: `hooks/hooks.json:124-147`, `bin/entity/guard-effects.mjs:6-18` (`PATHS`).
- Probes: `claude -p --settings <tmp>` with throwaway hook scripts in `/tmp/cchooks/`.

**opencode**
- Docs: https://opencode.ai/docs/build/plugins/effect/, https://opencode.ai/docs/build/plugins/server/, https://opencode.ai/docs/build/plugins/.
- Source: the compiled 2.2.5 binary (`strings`, `grep -a`); no file:line available.
- Adapter: `adapters/opencode/bank.js:55-143`.
- Probes: throwaway plugin `.opencode/plugins/probe.js` in `/tmp/oc-probe-cells-*`, `/tmp/oc-probe-moments-*`, `/tmp/oc-probe-compact-*`, run with `opencode run --standalone --auto`.

**pi**
- Docs: `docs/extensions.md` (lines 209, 216, 218, 230, 375), `docs/compaction.md:299`, `docs/rpc-commands.md:26`, `docs/security.md:38` under `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/`.
- Source: `dist/core/extensions/types.d.ts` (607, 613-621, 792-795, 922-930, 1089-1092, 1114-1120, 1125-1140, 1258-1261, 1280), `dist/core/extensions/runner.js` (900-955, 1215-1221), `dist/core/agent-session.js` (340-344, 505-516, 1572-1596, 2246-2265, 2553-2555), `agent-loop.js:517-524, 607-630`, `anthropic-messages.js:1039`.
- Adapter: `adapters/pi/bank.ts:198-265`.
- Probes: throwaway extensions in `/tmp/pi-probe-1106/` and `/tmp/pi-probe-1106b/`; compaction probes need `--approve` so the project `.pi/settings.json` loads.

The `/tmp` probe directories are not kept; rerun from the commands above if a cell must be rechecked.
