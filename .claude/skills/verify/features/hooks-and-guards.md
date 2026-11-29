# Hooks and guards

Hooks and guards verifies Claude hook JSON stdin/stdout contracts for `git-guard`, `guard run`, and `ledger-hook`.

## Sub-features

- `git-guard-deny` blocks forbidden `git checkout`/`switch` on `main` with `hookSpecificOutput.permissionDecision: "deny"`.
- `git-guard-worktree` emits an `additionalContext` reminder on `git worktree add` when no matching `.claim` exists.
- `guard-run` dispatches `guards/<scope>/<id>/` for a hook moment, prints JSON on stdout, and logs a JSONL signal under `$MEMORY_BANK/.cache/guards/`.
- `ledger-hook` records `Agent` / `Bash` / `SubagentStop` hook events into the action ledger readable by `bank ledger`.

## How to get to it (user POV)

- Trigger `PreToolUse`, `PostToolUse`, `SubagentStop`, `PreCompact`, `UserPromptSubmit`, `Stop`, or `SessionStart` in Claude Code (`hooks/hooks.json`).
- Pipe hook JSON payloads directly into `node bin/bank.mjs <git-guard|guard run|ledger-hook>`.

## Driving it with hook stdin

Preconditions:

- `verify.mjs launch --run-id "$RUN_ID"` and `verify.mjs doctor --run-id "$RUN_ID"` succeeded.
- `cd "$REPO"` (which is on `main` / default branch) with `BANK_BIN` pointing to the checkout's `bin/bank.mjs` and isolated env exported.

- **Deny branch switch on main.** Pipe `{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"git checkout other"},"cwd":"'"$REPO"'"}` into `node "$BANK_BIN" git-guard`. Exits `0` and stdout JSON has `hookSpecificOutput.permissionDecision === "deny"`.
- **Worktree claim reminder.** Pipe `{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"git worktree add .worktrees/feat-x -b feat-x"},"cwd":"'"$REPO"'"}` into `node "$BANK_BIN" git-guard`. Exits `0` and stdout JSON has `hookSpecificOutput.additionalContext` mentioning `feat-x has no linked item`.
- **Run custom guard.** Pipe `{"tool_name":"Bash","tool_input":{"command":"echo VERIFY_GUARD_FIRE"},"cwd":"'"$REPO"'"}` into `node "$BANK_BIN" guard run before-tool --cli claude`. Exits `0`, prints block JSON on stdout, and writes a JSONL signal under `$MEMORY_BANK/.cache/guards/`.
- **Record ledger hook.** Rewrite `cwd` in `adapters/claude/fixtures/PostToolUse-Agent.json` and `adapters/claude/fixtures/SubagentStop.json` to `"$REPO"` and pipe each into `node "$BANK_BIN" ledger-hook --cli=claude`, then run `node "$BANK_BIN" ledger --project repo`. `ledger-hook` exits `0` and `bank ledger` shows the recorded rows.
- **Proof.** Save stdin payloads, stdout JSON, exit codes, `$MEMORY_BANK/.cache/guards/` listing, and `bank ledger` output under `/tmp/bank-verify-evidence-$RUN_ID/hooks-and-guards/`.

## Gotchas

- `git-guard`, `guard run`, and `ledger-hook` fail open (exit `0`) on malformed JSON or missing stdin; always assert stdout JSON or side-effect files, not just exit code `0`.
- `PostToolUse-Agent.json` and `SubagentStop.json` have hardcoded `cwd`; always rewrite `cwd` to `"$REPO"` so rows land in the temp repo's project ledger.
