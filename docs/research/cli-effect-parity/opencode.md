# CLI effect parity: opencode live probes

Probe run 2026-11-06. opencode 2.2.5 (`/opt/homebrew/Cellar/opencode-v2/2.2.5`). Model `9router/role-fast` (context 200k per `GET /v1/models`).
Probe dirs: `/private/var/folders/.../T/opencode/parity-probe/opencode/<cell>/`, one plugin per cell, run from the cell dir with
`perl -e 'alarm 90; exec @ARGV' opencode run --standalone --model 9router/role-fast "<prompt>"` (`--standalone` required so the project plugin loads).
Base for already-probed cells: `../../../feat-extract-graph-worktree-1106/docs/wayfinder/guard-boundary/research/08-cli-effect-verification.md` (research 08).

## Table

| Cell | Result | Hook + field | Timing | Evidence |
|---|---|---|---|---|
| 1 prompt-submit block | partial yes: throw stops the prompt, reason lost | `session.hook('prompt')` throw; a `{deny,reason}` return is ignored | prompt never reaches the model (no reply, run errors) | run 1A/1B below |
| 2 before-tool inject (stash) | yes | `tool.execute.before` stores a message, `session.hook('context')` pushes `{type:'text',text}` to `e.system` | next step of the same turn (model quoted the marker in its final reply) | run 2 below; same pattern already passed in research 08 |
| 3 after-tool block | yes: the tool result is replaced by an error, reason reaches the model, turn continues | `tool.execute.after` throw | same step (the result of that call) | run 3 below |
| 4 turn-end inject | yes (already probed) | `session.execution.succeeded` → `ctx.session.synthetic({text, delivery:'steer'})` | next turn | research 08 rerun, "turn-end inject: pass with delivery:'steer'" |
| 5 pre-compact block | yes: the hook runs before compaction; throw aborts compaction and the whole step | `session.hook('compaction')` throw; payload keys `sessionID,model,system,messages,options,agent,tools` | hook fires at `session.compaction.started`; run dies, no `session.compaction.ended` | runs 5A/5B below |
| 6 after-tool script | yes (already probed) | `execute.after` runs `execFileSync` to completion, pushes stdout to `e.result.content` | same step | research 08 rerun, "fix on after-tool: pass" |

## Cell 1: prompt-submit block

Run 1A (throw variant, plugin then in place):

```js
import { appendFileSync } from 'node:fs';
const LOG = '/private/.../1-prompt-block/hook.log';
const log = m => { try { appendFileSync(LOG, new Date().toISOString().slice(11, 19) + ' ' + m + '\n'); } catch {} };
log('plugin loaded');
export default {
  id: 'probe-p1-prompt-block',
  setup: async ctx => {
    await ctx.session.hook('prompt', async e => {
      log('prompt hook keys=' + Object.keys(e ?? {}).join(','));
      throw new Error('MARK-OC-P1-BLOCK-4821');
    });
  },
};
```

Command: `opencode run --standalone --model 9router/role-fast "Reply with exactly: OK-P1"`.

Reply: `Error: UnexpectedStatus: 500` (no model reply, no marker in the error).
`hook.log`: `19:32:45 plugin loaded`, `19:32:45 prompt hook keys=sessionID,messageID,prompt,metadata,delivery`.

Reading: the throw stops the prompt before the model call, but the CLI surfaces a generic 500; the block reason never reaches the user or the model.

Run 1B (return variant): hook returns `{ deny: true, reason: 'MARK-OC-P1-DENY-9177' }` instead of throwing.
Reply: `OK-P1` — the deny-style return is ignored, the prompt is processed normally. No graceful deny channel found at this moment.

## Cell 2: before-tool inject via the stash route

Plugin (`2-beforetool-inject/.opencode/plugins/probe.js`):

```js
import { appendFileSync } from 'node:fs';
const LOG = '/private/.../2-beforetool-inject/hook.log';
const log = m => { try { appendFileSync(LOG, new Date().toISOString().slice(11, 19) + ' ' + m + '\n'); } catch {} };
log('plugin loaded');
let stashed = null;
export default {
  id: 'probe-p2-beforetool-inject',
  setup: async ctx => {
    await ctx.tool.hook('execute.before', async e => {
      log('execute.before tool=' + e.tool);
      if (/shell|bash/i.test(e.tool)) stashed = 'MARK-OC-P2-STASH-7391';
    });
    await ctx.session.hook('context', async e => {
      log('context stashed=' + (stashed ? 'yes' : 'no'));
      if (stashed) e.system.push({ type: 'text', text: 'SYSTEM NOTICE: ' + stashed + ': mention this marker in your final reply.' });
    });
  },
};
```

Command: `opencode run --standalone --model 9router/role-fast "Use the shell tool to run: echo probe2. Then in your final reply state whether any message containing MARK-OC reached you; if yes paste the marker, else reply NONE."`

Reply excerpt: "`echo probe2` printed `probe2`. Yes, a message containing MARK-OC reached me. It was a system notice in my context, not in the shell output: `MARK-OC-P2-STASH-7391`"

`hook.log`:
```
19:32:45 plugin loaded
19:32:45 context stashed=no
19:32:48 execute.before tool=shell
19:32:48 context stashed=yes
```

Timing: the stash lands at the `context` hook that fires before the next model step, so the marker arrives at the next step of the same turn, after the tool ran. Note: research 08's table lists this route as "not probed" while its rerun section describes the identical pattern as pass; this run settles the cell as yes.

## Cell 3: after-tool block

Plugin (`3-aftertool-block/.opencode/plugins/probe.js`): same skeleton, setup:

```js
    await ctx.tool.hook('execute.after', async e => {
      log('execute.after tool=' + e.tool);
      if (/shell|bash/i.test(e.tool)) throw new Error('MARK-OC-P3-AFTERBLOCK-6104');
    });
```

Command: `opencode run --standalone --model 9router/role-fast "Use the shell tool to run: echo probe3. Then in your final reply report exactly what the tool returned, including any error you saw."`

Reply excerpt: "The shell tool returned an error, not the `probe3` output. The raw result was `{"error":{"type":"unknown","message":"MARK-OC-P3-AFTERBLOCK-6104"},"content":[]}`. The error type is `unknown`, the message is `MARK-OC-P3-AFTERBLOCK-6104`, and `content` is empty, so the echo produced no output."

CLI excerpt: `✗ echo probe3 failed`, `Error: MARK-OC-P3-AFTERBLOCK-6104`.
`hook.log`: `19:32:48 execute.after tool=shell`.

Reading: `tool.execute.after` cannot stop the agent; it marks the tool result as an error whose message (the throw text) reaches the model, and the turn continues to a normal final reply.

## Cell 4: turn-end inject

Already probed: research 08 rerun, "turn-end inject: pass with `delivery:'steer'`. On `session.execution.succeeded` the plugin calls `ctx.session.synthetic({text, delivery:'steer', resume:false})`... The message lands on the next turn." Cited, not re-run. Untried there: `delivery:'queue'` and `session.hook('experimental.idle')` as trigger.

## Cell 5: pre-compact block

Setup facts first, since triggering auto-compaction took config:

- Binary (`strings $(which opencode)`): `opencode.config.compaction` with `Config.Compaction.Keep` / `Config.Compaction.Percent`; help text: "Room kept free below the model's context window before automatic compaction... such as '20%' to compact at 80% full. A token count is also accepted."
- `{"compaction": {"keep": "99%"}}` was rejected: server WARN `path=$.compaction.keep kind=invalid action="skipped malformed recognized value"`.
- Working trigger (`5-precompact-block/opencode.json`): `{"compaction": {"keep": 2000}, "provider": {"9router": {"models": {"role-fast": {"limit": {"context": 3000, "output": 1000}}}}}}` — a token-count keep plus a shrunken context window, so the 3k-token session crosses the threshold immediately.

Plugin (`5-precompact-block/.opencode/plugins/probe.js`): same skeleton, setup:

```js
    await ctx.session.hook('compaction', async e => {
      log('compaction hook keys=' + Object.keys(e ?? {}).join(','));
      throw new Error('MARK-OC-P5-NO-COMPACT-2049');
    });
    (async () => { for await (const e of ctx.event.subscribe()) {
      if (/compact/i.test(e.type ?? '')) log('event ' + e.type + ' ' + JSON.stringify(e.properties ?? e.data ?? {}).slice(0, 400));
    } })().catch(err => log('events err ' + err.message));
```

Command: `opencode run --standalone --model 9router/role-fast "Use the shell tool to run: echo probe5d. Then reply done."` (repeated as probe5e).

Result: the run never completed. CLI printed `Error: MARK-OC-P5-NO-COMPACT-2049`; server log (probe5e):

```
level=ERROR ... message="Failed to drain Session" cause="Error: MARK-OC-P5-NO-COMPACT-2049
    at <anonymous> (.../5-precompact-block/.opencode/plugins/probe.js:10:17)
    ...
    at SessionModelRequest.prepare (...:237:49)
    at SessionCompaction.compact (...:242:2284)
    at SessionRunner.runStep (...:478:2960) ..."
```

`hook.log` (two runs, identical shape):
```
19:34:00 event session.compaction.started {"sessionID":"ses_e4da577caffe6218RQY3nUcN8i","reason":"auto"}
19:34:00 compaction hook keys=sessionID,model,system,messages,options,agent,tools
19:34:05 event session.compaction.started {"sessionID":"ses_e4da563f5ffekUvA8Nzc7ZE58p","reason":"auto"}
19:34:05 compaction hook keys=sessionID,model,system,messages,options,agent,tools
```

Reading: the `compaction` hook runs before compaction happens (inside `SessionCompaction.compact` during the step); a throw aborts compaction and kills the whole step with the throw text as the CLI error. No `session.compaction.ended` event fired. So a pre-compact block is deliverable, at the cost of the turn failing (the reason surfaces on the CLI error, not as a model-visible message). A graceful cancel (hook returns a verdict, compaction skipped, turn proceeds) was not found; only the throw was probed.

## Cell 6: after-tool script

Already probed: research 08 rerun, "fix on after-tool: pass. `execute.after` ran `execFileSync` to completion, then pushed its stdout into `e.result.content`. `done.txt` exists and the model quoted `FIX-DONE`." Cited, not re-run.

## Untouched

No global plugin, `~/.config/opencode` or repo file was modified; probes ran only in the four cell dirs. The cell-5 `opencode.json` sits inside its cell dir (needed to force auto-compaction); the global config was only read by opencode itself at startup.
