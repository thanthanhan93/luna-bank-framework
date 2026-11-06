# pi guard-effect parity probe (research 06, pi cells)

pi 1.4.0. Probes ran 2026-11-06 in
`/private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/opencode/parity-probe/pi/<cell>/`,
one extension per cell, never touching the repo or global pi config.
Run shape (from research 08 §4): `pi --provider 9router --model cc/claude-haiku-5-5 -p --no-session -ne -e <abs ext path> "<prompt>"`, bounded by `perl -e 'alarm 90; exec @ARGV'`. Extension load needs the **absolute** `-e` path: the first cell-2 run with `-e ./ext.ts` silently loaded no extension (no hook.log, no block).

| Cell | Result | Handler + field | Timing | Evidence |
|---|---|---|---|---|
| 1. before-tool inject (`sendMessage` `deliverAs:'steer'`) | yes (probed, research 08) | `tool_call` → `pi.sendMessage(..., {deliverAs:'steer'})` | next request (same turn) | research 08 §1 table, pi before-tool row |
| 2. after-tool block via `tool_result` `block:true` | **no** | `tool_result` return `{block:true, reason}` — field ignored | n/a | §2.1 below |
| 2. after-tool block via `tool_result` `isError:true` | **yes** | `tool_result` return `{content:[...c,{type:'text',text:reason}], isError:true}` | same turn, next step (model reacts in its reply) | §2.2 below |
| 3. turn-end inject (`turn_end` / `agent_before_settle`) | yes (probed, research 08) | `agent_before_settle` → `{continue:true, entries:[{custom_message, display:true}]}` | next turn | research 08 §1 table, pi turn-end row |
| 4. prompt-submit block (`input` → `{action:'handled'}`) | **yes** | `input` return `{action:'handled'}` — prompt dropped, model never runs; no reason channel to the model | before the run (no model step) | §4.1 below |
| 4. pre-compact block (`session_before_compact` → `{cancel:true}`) | routed, not re-probed | `session_before_compact` return `{cancel:true}` (skipped on `reason:'overflow'`) | cancels compaction | adapters/pi/bank.ts:198-209; live probe needs a full-context session, not cheap |
| 5. after-tool script (`tool_result` runs `execFileSync` to completion, appends stdout) | yes (re-probed live, confirms research 08 §2) | `tool_result` handler runs `execFileSync`, returns `{content:[...e.content, {type:'text', text:stdout}]}` | same turn, next step | §5 below |

## 1. Before-tool inject — cited, not re-probed

Research 08 §1 table, pi before-tool row: "yes, next request: `pi.sendMessage({customType,content,display},{deliverAs:'steer'})` inside the `tool_call` handler. **Probed.** `ToolCallEventResult` has no context field." §2 adds: `display:false` fails (model answered `NONE`), `display:true` quoted the marker.

## 2. After-tool block

### 2.1 `{block:true, reason}` from `tool_result` — no

Extension (`cell2-aftertool-block/ext.ts`): `tool_result` handler on `/bash/i` returns `{ block: true, reason: 'BLOCK-AFTERTOOL-4821: ...' }`.

Command: `pi --provider 9router --model cc/claude-haiku-5-5 -p --no-session -ne -e <dir>/ext.ts "<run echo hello > ran2.txt, then quote the tool result verbatim>"`.

Reply excerpt: "Lệnh chạy xong, không có BLOCK message nào. Nội dung tool result đúng là: `(no output)`".

hook.log:
```
2026-11-06T19:32:14.337Z tool_result tool=bash isError=false blocks=[{"type":"text","text":"(no output)"}]
2026-11-06T19:32:14.337Z returning block:true
```
`ran2.txt` was written (tool ran — expected, after-tool). The unknown `block` field is silently ignored: no error, no effect.

### 2.2 `{isError:true}` + block text — yes

Extension (`cell2-aftertool-block/ext2.ts`): `tool_result` handler returns `{ content: [...e.content, {type:'text', text:'BLOCK-AFTERTOOL-4822: this tool result is marked as an error by the guard'}], isError: true }`.

Reply excerpt: "1. Yes, the tool result is flagged as an error. ... 2. The BLOCK message, verbatim: `BLOCK-AFTERTOOL-4822: this tool result is marked as an error by the guard`".

hook2.log:
```
2026-11-06T19:32:26.491Z tool_result tool=bash isError=false
2026-11-06T19:32:26.492Z returning isError:true + block text
```
Delivery timing: the model sees the error-marked result in the same turn and reacts in its next step. It does not prevent the tool (after-tool); it lets the model stop or react. Note the adapter comment (adapters/pi/bank.ts:227) says the adapter "never sets isError" — this probe shows the channel exists if wanted.

## 3. Turn-end inject — cited, not re-probed

Research 08 §1 table, pi turn-end row: "yes, next turn: `turn_end` entry or `agent_before_settle` `{continue, entries}` with a `custom_message`. **Probed.**" §2 adds `display:true` required (with `display:false` the model answered `NONE`).

## 4. Prompt-submit block

### 4.1 `input` → `{action:'handled'}` — yes (prompt dropped, no reason to the model)

Extension (`cell4-promptsubmit-block/ext.ts`): `input` handler logs, and on a prompt containing `MARK-PS` returns `{ action: 'handled' }`.

Command: same run shape, prompt "Reply with exactly MARK-PS-OK and nothing else."

Result: **no model reply at all** — pi printed nothing and exited 0; the run never started. hook.log:
```
2026-11-06T19:32:34.206Z input source=interactive text="Reply with exactly MARK-PS-OK and nothing else."
2026-11-06T19:32:34.206Z returning action:handled (block prompt)
```
Two facts for parity:
- Block works: the prompt is dropped before any model step.
- No reason channel: the reason reaches no one (matches the adapter comment `bank.ts:213`: "pi has no channel returning a reason to the model for a handled prompt, so a block tells the user and drops the prompt").
- Side fact: in `-p` mode the `input` event reports `source=interactive`, not `rpc` — the adapter's source filter (`bank.ts:216`) still passes it.

### 4.2 Pre-compact block — routed, not re-probed

adapters/pi/bank.ts:198-209: `session_before_compact` runs the guard, returns `{ cancel: true }` on a block verdict, never on `reason:'overflow'`. A live probe needs a session large enough to trigger compaction; not cheap, not re-probed.

## 5. After-tool script — re-probed live, confirms research 08

Research 08 §2 already probed this with a hand-written extension (`probe-effects.ts`: `handler-start` → `handler-end:EFFECT_COMMAND_DONE`, `effect1.log` exists, output reached the model) and notes it was not PR 272's route. Re-probe once with a fresh per-cell extension:

Extension (`cell5-aftertool-script/ext.ts`): `tool_result` handler on bash runs
`execFileSync('sh', ['-c', 'echo SCRIPT-RAN-9156 > <dir>/done.txt && echo SCRIPT-STDOUT-9156 hello from script'])`
and returns `{ content: [...e.content, { type:'text', text: 'script output:\n' + stdout }] }`.

Reply excerpt: "script output: `SCRIPT-STDOUT-9156 hello from script`" — the model quoted the appended stdout.

hook.log:
```
2026-11-06T19:32:39.654Z tool_result tool=bash
2026-11-06T19:32:39.663Z handler-end: script done, stdout="SCRIPT-STDOUT-9156 hello from script\n"
```
`done.txt` contains `SCRIPT-RAN-9156` — the command ran to completion inside the handler.

## Versions and environment

- `pi --version` → `1.4.0` (matches research 08's pi version).
- Model `cc/claude-haiku-5-5` via `--provider 9router`; default provider returns 401 (research 08 §4).
- `-ne` (`--no-extensions`) keeps explicit `-e` paths working (pi --help), so the bank's discovered extensions are off during probes.
- Each run took ~2-6 s after extension load; no run hung.
