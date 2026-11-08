# Research 08: CLI effect verification

Ticket: `../08-cli-effect-verification.md`.
Base: `origin/main` at `0c33296`; PR 272 = `origin/pull-main-bank-guard-1105`.
Versions: Claude Code 2.1.318, opencode 2.2.5, pi 1.4.0.
This file replaces an earlier run by a small model that read adapter comments and ran no probe; its claim "opencode has no inject" was wrong.

## 1. Inject

Two researcher runs read each CLI's own plugin API and probed live with a marker string.
The lead opened the cited adapter lines (`adapters/opencode/bank.js:57-70`, `:145-155`; `adapters/pi/bank.ts:222`, `:242`, `:247-257`; pi `types.d.ts:330-335`) and they match.

| Moment | Claude Code | opencode | pi |
|---|---|---|---|
| prompt-submit | yes, now | yes, same turn: `session.hook('prompt')` edits `e.prompt.text`. **Probed.** | yes, same turn: `input` returns `{action:'transform', text}`. **Probed.** |
| before-tool | yes, arrives after the call (`inject:late`) | yes, next step of the same turn: the hook stashes the message, the `context` hook pushes it to `e.system`. Payload and `context` channel **probed**; the stash route **not probed**. | yes, next request: `pi.sendMessage({customType,content,display},{deliverAs:'steer'})` inside the `tool_call` handler. **Probed.** `ToolCallEventResult` has no context field. |
| after-tool | yes | yes, next step of the same turn: append `{type:'text'}` to `e.result.content`. **Probed.** Editing `result.output` does not reach the model. | yes, next request: `tool_result` returns `{content:[...e.content, {type:'text',text}]}`. **Probed.** |
| turn-end | next prompt, by relay | yes, next turn: `session.synthetic` or `session.prompt`, triggered from `session.hook('experimental.idle')`. **Not probed**, read from the binary. | yes, next turn: `turn_end` entry or `agent_before_settle` `{continue, entries}` with a `custom_message`. **Probed.** |
| any step | n/a | `session.hook('context')` pushes to `e.system` before every model step. **Probed.** The adapter already uses it for context-check. | `before_agent_start` returns `message` or `systemPrompt`; `context` returns `messages`. Types only. |

- **No CLI delivers an inject at before-tool before the call runs.** The message reaches the model on its next request.
- **Adapter and lint gaps:**
  - `PATHS.opencode` lists only before-tool `block ask` (`bin/entity/guard-lint.mjs:11-29`); the adapter comment `bank.js:74` ("no channel") is wrong for prompt, after-tool and `context`.
  - `PATHS.pi` has no `inject` in any row; pi supports it.
  - opencode keeps a per-session `guards` map that `context` reads (`bank.js:69`): the existing channel a guard inject can reuse.

## 2. Block, fix and the follow-up probes (second run, small-model agents)

The lead opened each probe extension and log; the checks below are what survived.

**pi (`--provider 9router --model cc/claude-haiku-5-5 -p --no-session -ne -e <ext>`, extensions in `/tmp/pi-probe-1106/ext/`):**
- **block:** `tool_call` returns `{block:true, reason}`; the model quoted `BLOCK_REASON_556` (`block-call.log`). **Probed.** That the tool body never ran was not checked.
- **fix (partial):** a `tool_result` handler ran `execFileSync` inside the handler; `effects.log` shows `handler-start` then `handler-end:EFFECT_COMMAND_DONE`, the file `effect1.log` exists, and the output reached the model. **Probed**, but with a hand-written extension (`probe-effects.ts`), not PR 272's route.
  Shows: pi lets a handler run a command to completion and append its output. PR 272's `bank.ts` route is **not** probed.
- **`display:false`:** the model answered `NONE` for a steer message and for a turn-end entry, one run each; with `display:true` it quoted the marker. **Probed once per kind.** Reading: inject on pi needs `display:true`.
- **Parallel tool calls:** `parallel.log` shows the `tool_call` handler sent the steer message before either result. The model said it saw no marker in the tool results, but the probe asked about tool results, so whether it saw the marker as its own message is **inconclusive**.

**opencode, small-model run: unusable.**
- `/tmp/ocx-probe/.opencode/plugins/probe.js` was overwritten with literal `\n` text inside its code and combines a throwing `execute.before`, a `synthetic` listener and the hooks of run 1. The agent's "before-tool inject pass" cites a marker (`MARK-BEFORE-INJECT-6`) that the file does not contain; its "turn-end inject fail" ran with that mixed plugin. The fix and block probes hung past 90 s.

**opencode, rerun with one clean plugin per cell (`opencode run --model 9router/role-fast`, in `/tmp/ocx2/<cell>/`, each run bounded by `perl -e 'alarm 90; exec @ARGV'` because `timeout` is absent on this host).**
The lead opened each plugin, log and artifact; all match the agent's report.
- **before-tool inject: pass.** `execute.before` sets a variable; the `context` hook pushes it to `e.system`. Log: `context marker=undefined`, `before shell`, `context marker=MARK-BEFORE-7731`. The model quoted the marker after the tool ran. The `context` hook fires again after each tool, so the message arrives at the next step of the same turn.
- **turn-end inject: pass with `delivery:'steer'`.** On `session.execution.succeeded` the plugin calls `ctx.session.synthetic({text, delivery:'steer', resume:false})`. A second prompt with `--continue` that did not contain the marker made the model answer `MARK-TURNEND`. The message lands on the next turn. The hook fires on every turn, so one synthetic message accumulates per turn. `delivery:'queue'` exists in the binary and was not tried.
- **block: pass.** `execute.before` throws `Error('MARK-BLOCK-REASON')` for the `shell` tool. The model quoted the reason and `ran.txt` does not exist, so the tool body never ran.
- **fix on after-tool: pass.** `execute.after` ran `execFileSync` to completion, then pushed its stdout into `e.result.content`. `done.txt` exists and the model quoted `FIX-DONE`. Shows that opencode lets a hook run a command to completion and feed its output back; PR 272's `bank.js` route is not probed.

**Not probed anywhere in this run:** block on Claude Code and opencode (the spec records it live-probed, `docs/spec/memory/guards.md:90`); fix on Claude Code (`hooks/hooks.json:139`); PR 272's fix route on opencode and pi (`bank.js:106-115`, `bank.ts:227-244` on that branch). Main hardcodes a detached `pull-main` on opencode and pi.

## 3. UNVERIFIED

- opencode turn-end inject with `delivery:'queue'` or `resume:true`; each opencode cell ran once, on the fast model only.
- PR 272's fix route on opencode and pi (both PRs are open and conflict; the probes show only what the CLI allows a hook to do).
- Block and fix on Claude Code: no probe in this run.
- pi inject at before-tool with parallel tool calls: whether the model reads the steer message.
- pi `nextTurn` and `followUp` timing against `steer`.
- Official opencode 2.x docs were not opened; the installed binary and a live probe were the sources.

## 4. Probe setup

- opencode: throwaway plugin `/tmp/ocx-probe/.opencode/plugins/probe.js`, model `9router/role-fast`; strings dump of the binary at `/tmp/ocx-out/strings.txt`.
- pi: `pi models` returns 401 `invalid x-api-key` (default provider). The probes ran with `--provider 9router --model cc/claude-haiku-5-5 -p --no-session -ne -e <ext>`, extensions `/tmp/pi-probe-1106/ext/probe.ts` and `probe2.ts`.
- The first pi run hung 180 s; later runs took about 6 s.
