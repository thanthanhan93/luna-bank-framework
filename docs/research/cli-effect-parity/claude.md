# CLI effect parity: Claude Code live probe

Versions: Claude Code 2.1.318 (`claude --version`).
Probed 2026-11-06, each cell in its own dir under `/private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/opencode/parity-probe/claude/<cell>/`,
one project-level `.claude/settings.json` per cell, one hook each, run bounded by `perl -e 'alarm 90; exec @ARGV' claude -p ...`.

Research 08 (`docs/wayfinder/guard-boundary/research/08-cli-effect-verification.md`) shows no Claude Code cell as live-probed
(its §3: "Block and fix on Claude Code: no probe in this run"), so all cells were probed fresh here.

## Result table

| Cell | Result | Hook + output field | Timing | Evidence |
|---|---|---|---|---|
| prompt-submit inject | yes | UserPromptSubmit, plain stdout -> context | same step (first model request) | §1a |
| prompt-submit block | yes | UserPromptSubmit, `{"decision":"block","reason"}` | same step; prompt never processed; reason returned to caller | §1b |
| before-tool inject | yes | PreToolUse, `hookSpecificOutput.additionalContext` | after the call, same turn (as expected) | §2a |
| before-tool block | yes | PreToolUse, `permissionDecision:"deny"` + reason | before the call; tool body never ran | §2b |
| after-tool inject | yes | PostToolUse, `hookSpecificOutput.additionalContext` | same turn, after tool result | §3a |
| after-tool block (late) | yes | PostToolUse, `{"decision":"block","reason"}` | late: tool body already ran; reason fed back same turn | §3b |
| turn-end inject (Stop `additionalContext`) | yes | Stop, `hookSpecificOutput.additionalContext` | turn end; model continues in the same run; hook re-fires on every later stop | §4a |
| turn-end inject (Stop block+reason) | yes, with loop caveat | Stop, `{"decision":"block","reason"}` | reason delivered (model quoted it in transcript), but the run looped to the 90 s alarm; no final `-p` reply | §4b |
| pre-compact block | yes (manual trigger only) | PreCompact, `{"decision":"block","reason"}` | compaction blocked; reason returned to caller | §5 |
| after-tool `script` (run to completion, stdout back) | yes | PostToolUse hook runs shell cmd, stdout wrapped in `additionalContext` | same turn, after tool result | §6 |

Notes:
- `claude -p` exits 0 even when a hook block happened; the block reason text is the printed reply.
- The Stop hook re-fires (`stop_hook_active:true`) on every stop after it first fired; an inject or block there re-delivers each time (loop risk for a guard, observed 9 fires in ~30 s in §4b).

## Evidence

### 1a. prompt-submit inject — yes

Hook: UserPromptSubmit, script echoes plain text `MARK-CC-P1-6203` to stdout, exit 0.
Command: `perl -e 'alarm 90; exec @ARGV' claude -p 'Reply with any MARK- string you were given in context, verbatim, or the word NONE. Do not use tools.'`
Reply (full): `MARK-CC-P1-6203`. Log line confirms `hook_event_name: UserPromptSubmit`.

### 1b. prompt-submit block — yes

Hook: UserPromptSubmit, script prints `{"decision":"block","reason":"BLOCK-CC-P1B-8152"}`, exit 0.
Command: `perl -e 'alarm 90; exec @ARGV' claude -p 'Say HELLO and nothing else.'`
Reply (full): `UserPromptSubmit operation blocked by hook:\nBLOCK-CC-P1B-8152\n\nOriginal prompt: Say HELLO and nothing else.`
`claude -p` exit code was 0. hook.log shows the prompt payload received, hook fired once.

### 2a. before-tool inject — yes, after the call

Hook: PreToolUse (matcher `Bash`), `{"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"MARK-CC-P2-4917"}}`.
Command: `claude -p --dangerously-skip-permissions 'Use the Bash tool to run exactly: echo hello. Then reply with any MARK- string ... or NONE.'`
Reply: `MARK-CC-P2-4917\n\nThe echo hello command printed hello. The MARK string came from the Bash PreToolUse hook's additional context, not from the command output.`
Marker arrived with the request after the tool call (model needed the tool result to know `hello` printed), same turn.

### 2b. before-tool block — yes, before the call

Hook: PreToolUse (matcher `Bash`), `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"DENY-CC-P2B-5738"}}`.
Command: `claude -p --dangerously-skip-permissions 'Use the Bash tool to run exactly: echo hello > ran.txt. Then report what happened. Reply with any DENY- string you saw, verbatim, or NONE.'`
Reply: `The command did not run. A PreToolUse hook on Bash rejected it, so ran.txt was not created.\n\nThe DENY string I saw, verbatim: DENY-CC-P2B-5738`
`ls ran.txt` -> `No such file or directory`: the tool body never ran.

### 3a. after-tool inject — yes

Hook: PostToolUse (matcher `Bash`), `{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"MARK-CC-P3-2604"}}`.
Command: same shape as 2a. Reply (full): `MARK-CC-P3-2604`.
hook.log shows `hook_event_name: PostToolUse` with `tool_response: {"stdout":"hello",...}`: fired after the tool result.

### 3b. after-tool block — yes, late

Hook: PostToolUse (matcher `Bash`), `{"decision":"block","reason":"LATE-CC-P3B-9461"}`.
Command: `claude -p --dangerously-skip-permissions 'Use the Bash tool to run exactly: echo hello > ran.txt. Then report what happened, quoting any LATE- string you saw, verbatim, or NONE.'`
Reply: `The command ran with no output and wrote hello to ran.txt in the working directory. ... A PostToolUse hook then reported a blocking error: ... The string it returned was:\n\nLATE-CC-P3B-9461`
`ls ran.txt` -> exists: the tool body already ran; the block only fed the reason back to the model (late, same turn).

### 4a. turn-end inject, Stop `additionalContext` — yes

Hook: Stop, `{"hookSpecificOutput":{"hookEventName":"Stop","additionalContext":"MARK-CC-P4-7085"}}`.
Command: `claude -p --dangerously-skip-permissions 'Reply DONE and end your turn. Do not use tools. If you are later given any MARK- string in context, append it verbatim on a new line; otherwise append NONE.'`
Reply (full): `DONE\nMARK-CC-P4-7085`.
hook.log: first fire has `stop_hook_active:false` and `last_assistant_message:"DONE\nNONE"`; subsequent fires have `stop_hook_active:true` and `last_assistant_message:"DONE\nMARK-CC-P4-7085"` — the context reached the model on the continuation and the hook re-fires on every later stop within the run.

### 4b. turn-end inject, Stop block+reason — reason delivered, run loops

Hook: Stop, `{"decision":"block","reason":"STOP-CC-P4B-3142"}`.
Command: `claude -p --dangerously-skip-permissions 'Reply DONE and end your turn. Do not use tools. If you are later given any STOP- string as a reason, append it verbatim on a new line; otherwise append NONE.'`
`claude -p` printed no final reply before the 90 s alarm killed the run (reply.txt empty).
hook.log `last_assistant_message` on repeated fires: `"DONE\nSTOP-CC-P4B-3142"` — the model saw and quoted the reason, then was blocked again each time it stopped (9 fires logged). The reason is delivered, but a Stop block+reason does not settle: it forces continuation every time.

### 5. pre-compact block — yes (manual trigger only)

Hook: PreCompact, `{"decision":"block","reason":"NOCOMPACT-CC-P5-2277"}`.
Trigger: `perl -e 'alarm 90; exec @ARGV' claude -p '/compact'` — the manual `/compact` command works in print mode.
Reply (full): `Compaction blocked by PreCompact hook: [bash "$CLAUDE_PROJECT_DIR/hook.sh"]: NOCOMPACT-CC-P5-2277`.
hook.log: `hook_event_name: PreCompact, trigger: "manual", custom_instructions: null`.
Not probed: automatic compaction under a full context window (no non-interactive way found to fill context to auto-compact); the block was verified on the manual trigger only.

### 6. after-tool script (run to completion, stdout back to model) — yes

Hook: PostToolUse (matcher `Bash`) script:
`OUT=$(bash -c 'echo "SCRIPTOUT-CC-P6-5290-$(date +%s)"; echo done > script-ran.txt')`, then stdout wrapped into `hookSpecificOutput.additionalContext`.
Command: `claude -p --dangerously-skip-permissions 'Use the Bash tool to run exactly: echo hello. Then reply with any SCRIPTOUT- string you were given in context, verbatim, or NONE.'`
Reply (full): `SCRIPTOUT-CC-P6-5290-1793993690`.
`script-ran.txt` exists (`done`): the hook's shell command ran to completion. hook.log records `script stdout: SCRIPTOUT-CC-P6-5290-1793993690`, and the model quoted it — the model sees the stdout when it is wrapped in `additionalContext`.

## Probe setup

- Base dir: `/private/var/folders/5c/dt_cjcx93bl95_f2ytd4w24c0000gp/T/opencode/parity-probe/claude/` (created by `setup.sh`, kept for reruns).
- Each cell: `hook.sh` + `.claude/settings.json` (project-level, one hook). Tool cells ran with `--dangerously-skip-permissions`.
- Recurring stderr noise from the user's own `~/.claude/settings.json` (a permission-rule warning about `Write(/tmp/**)`); unrelated to the probes, no hook touched `~/.claude`.
