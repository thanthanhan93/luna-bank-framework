# opencode 2.1.0 before-tool block, pi 1.4.0 ask

Ticket: `docs/wayfinder/guard-definition/03-opencode-before-tool-block.md`.
Date: 2026-11-01.
Versions: `opencode --version` printed `v2.1.0`; `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/package.json:3` says `1.4.0`.

## Answers

1. **opencode, both mechanisms block the call before it runs, and both put the plugin's text in front of the model verbatim.** Verified live (probes below).
2. **Throwing in `execute.before` is the simplest.** It skips the permission check entirely and the model sees the thrown `message`.
3. **`effect = "deny"` in `permission.evaluate` also blocks, with `message` as the reason.** It runs after the tool's `execute.before`, and after hard deny rules.
4. **`effect = "ask"` works as an ask, but only when a user can answer.** In `opencode run` (non-interactive) it is auto-rejected with a fixed text, not the plugin's `message`. TUI behaviour is unverified.
5. **pi 1.4.0 has an ask: `ctx.ui.confirm` / `select` / `input` inside the `tool_call` handler**, then return `{block, reason}` or nothing. Documented, not live-probed.

## opencode facts

### Hook order and mechanism

- The tool runner calls `execute.before` first, via `e.trigger("tool","execute.before",{tool,sessionID,agent,messageID,id,input})`, then the tool. Source: binary string offset 16883685 in `strings -n 6 /opt/homebrew/bin/opencode` output (`/tmp/oc-strings.txt`, bundle text).
- The runner's `execute` does `$e = yield* s(call.name, call.input, ctx)` and only then resolves and runs the tool, so a failure in the hook aborts the call. Source: same bundle, same area (offset ~16885400).
- The hook is also applied to tools called through the CodeMode `execute` tool (`Ap(D,(ne,ie,$e,Nt)=>s(ne,$e,Nt).pipe(...o(...)))`). Source: same area. Not probed.
- Existing built-in uses of `execute.before` only mutate `input` (`M.input=T`): offsets 17632495 and 17885254 (`opencode.tool.input.repair`). No built-in throws, so throw-to-block is not demonstrated by opencode's own code.
- `permission.evaluate` is triggered inside the permission evaluator `L`: `if(J(W,ee)) return {effect:"deny", rules}` first (hard deny rules, hook not called), else compute `ask|allow` from rules, then `s.trigger("permission","evaluate",{sessionID,agent,action,resources,metadata,source,effect})`, and return `{effect: ke.effect, message: ke.message}`. Source: binary offset 17132335.
- opencode's own policy plugin uses the same pattern: `e.permission.hook("evaluate", p => { ... p.effect="deny", p.message=v.message })`. Source: offset 17556810.
- Deny turns into `Permission.BlockedError` with `get message(){return this.reason ?? "Permission denied: "+this.permission}`. Source: offset 17130795.
- `ask` publishes a permission request and waits for a reply; reject with feedback becomes `Permission.CorrectedError{feedback}`, reject without becomes `Permission.DeclinedError`. Source: offset 17132335 (`Permission.reply`).
- Plugin type definitions for 2.x live in `~/.config/opencode/node_modules/@opencode-ai/plugin/dist/v2/{effect,promise}/context.d.ts`. They are version 1.18.31 and do not list `tool` or `permission` on `PluginContext` (`context.d.ts` shows agent, aisdk, catalog, command, integration, plugin, reference, skill only), so the types are behind the 2.1.0 binary. Trust the binary and the probes, not the `.d.ts`.
- The tool name for bash is `shell` (hook `e.tool === "shell"`, action `shell`), not `bash`. Probe log below.
- Hook event keys in `execute.before`: `tool, sessionID, agent, messageID, id, input`. Probe log below.
- `permission.evaluate` event keys include `action, resources, effect` (also `sessionID, agent, metadata, source` per the trigger call at offset 17132335).

### Live probes

Setup, all in `/tmp/oc-probe`, never touching `~/.config/opencode`:

- `HOME=/tmp/oc-probe/home` with `.config/opencode/opencode.json` (only the `9router` provider copied, `permission.bash=allow`) and `plugins/probe.js`.
- A separate managed-service port (`HOME=... opencode service set port 49871`), because the default service is shared across HOME values; the server process had to be killed between plugin changes (it caches plugins).
- Model `9router/tier-3`, not the ticket's `jet-helix/bedrock/eu.anthropic.claude-haiku-5-5`: the Helix key is expired (`opencode run` printed `Authentication Error - Expired Key. Key Expiry time 2026-10-29`).
- Command: `HOME=/tmp/oc-probe/home opencode run -m 9router/tier-3 "Run this exact bash command and report its exact output or error verbatim: echo PROBE_BLOCK"`.
- Plugin files kept at `/tmp/oc-probe/plugin-throw.js` and `/tmp/oc-probe/plugin-deny.js`.
- Plugin shape used: `export default { id, async setup(ctx) { await ctx.tool.hook(...); await ctx.permission.hook(...) } }`, same as `adapters/opencode/bank.js:21-22`.

Results:

| Probe | Plugin action | Plugin log | What opencode printed | What the model reported |
|---|---|---|---|---|
| A throw | `ctx.tool.hook("execute.before")` throws `Error("GUARD: blocked by probe-throw (reason text XYZ-THROW)")` when input contains `PROBE_BLOCK` | `execute.before {"tool":"shell","input":{"command":"echo PROBE_BLOCK"}, keys: tool,sessionID,agent,messageID,id,input}`; no `permission.evaluate` line | `✗ echo PROBE_BLOCK failed` / `Error: GUARD: blocked by probe-throw (reason text XYZ-THROW)` | Quoted the message verbatim; command never ran (no `PROBE_BLOCK` output). |
| B deny | `ctx.permission.hook("evaluate")` sets `e.effect="deny"; e.message="GUARD: denied by probe-deny (reason text XYZ-DENY)"` | `execute.before` line, then `permission.evaluate {"action":"shell","resources":["echo PROBE_BLOCK"],"effect":"allow"}` | `✗ ... failed` / `Error: GUARD: denied by probe-deny (reason text XYZ-DENY)` | Quoted the message verbatim, plus `{"error":{"type":"permission.rejected","message":"GUARD: denied by probe-deny (reason text XYZ-DENY)"},"content":[]}`; command never ran. |
| C ask | same hook sets `e.effect="ask"` with a message | same two log lines | `! permission requested: shell (echo PROBE_BLOCK); auto-rejecting` / `Error: This non-interactive run cannot ask the user for permission, so the request was rejected. Continue without this action.` | Quoted that fixed text; the plugin `message` did not reach the model. |

Controls:

- Without a plugin, the same prompt ran the command and printed `PROBE_BLOCK`.
- `execute.before` fires before `permission.evaluate` (log order in probes B and C). Throwing in `execute.before` means `permission.evaluate` never fires for that call (probe A log).

### Caveats

- **Plugin load path.** `plugins` in `opencode.json` with a `file://` URL did not load in the probe (no log). A file in `$HOME/.config/opencode/plugins/` loaded. This matches how `~/.config/opencode/plugins/memory-bank.js` is installed.
- **Model rephrasing.** The model reported the message in all three probes, but it may rephrase on other runs. The text is in the tool error result either way.
- **Ask in the TUI** is unverified. Only the non-interactive auto-reject was observed. The `Permission.reply` code (offset 17132335) shows the user can reply `once`/`always`/`reject` (with optional feedback), so `ask` should prompt in the TUI.
- **Deny path wrapper.** In probe B the CLI error line was the plain message; the model quoted it once as plain text and once inside `{"error":{"type":"permission.rejected","message":...}}` (two deny runs, the first of which ran against a cached server with the throw plugin and is not counted). The message text is the same in both.

## pi 1.4.0 facts

- `tool_call` handler result type: `ToolCallEventResult { block?: boolean; reason?: string; ... }`. Source: `/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/types.d.ts:1089-1096`.
- A `tool_call` handler failure blocks the tool as a fail-safe. Source: `docs/extensions.md:375`.
- `ExtensionUIContext` has `select(title, options)`, `confirm(title, message)`, `input(title, placeholder)`, `notify(message, type)`. Source: `types.d.ts:72-80`.
- The handler context has `ui: ExtensionUIContext`, `mode`, `hasUI` ("true in TUI and RPC modes"). Source: `types.d.ts:215-219`.
- The docs show the ask pattern inside `tool_call`: `if (needsApproval && !(await ctx.ui.confirm("Allow tool call?", event.toolName))) return { block: true, reason: ... }`. Source: `docs/extensions.md:282-289`.
- Shipped example `examples/extensions/permission-gate.ts` (listed at `docs/extensions.md:390`): `if (!ctx.hasUI) return { block: true, reason: "Dangerous command blocked (no UI for confirmation)" }`, else `ctx.ui.select(..., ["Yes","No"])`, and `{ block: true, reason: "Blocked by user" }` on No.
- JSON and print modes have no UI; RPC forwards dialogs through the RPC Extension UI protocol. Source: `docs/extensions.md:363-366`.
- Not live-probed: whether `reason` reaches the model verbatim in pi. The recorded fact in `/Users/than.an/bank/knowledge/global/harness-hook-events.md:12` says `tool_call` takes `{block, reason}`; that note does not cover `ctx.ui`.

## Status of earlier recorded fact

`/Users/than.an/bank/knowledge/global/harness-hook-events.md:9` says "block by throwing: unverified". It is now verified for opencode 2.1.0 (probe A). Line 10 (`permission.hook("evaluate")` sets `effect` with `message`) is also verified for `deny` (probe B).

## Unverified

- opencode `ask` prompt in the TUI, and which text the model sees after a user rejects with feedback.
- Behaviour on a second turn or in a subagent session.
- Whether a thrown error from `execute.before` also fires `execute.after` (not logged; the hook was not registered in the probe).
- pi: any live run; `reason` text reaching the model.
