---
label: wayfinder:task
priority: 1
blocked-by: []
---
# Probe the claude runner from pi and opencode children

## Question

Does a detached child spawned at session start by pi and by opencode run `claude -p --bare --model role-fast` against 9router (ANTHROPIC_BASE_URL=$NINEROUTER_URL, ANTHROPIC_API_KEY=$NINEROUTER_KEY), survive the CLI exiting, and does opencode's per-session `context` miss branch fire once per session?

## Resolution

Probed 2026-11-08.
1. **Detached runner, VERIFIED.**
   - A detached node child ran `claude -p "say ok" --bare --model role-fast --output-format json --max-budget-usd 0.05 --tools ""` on 9router after its parent exited. Result: `subtype success`, `total_cost_usd 0.000276`.
   - The prompt must come right after `-p`. With the prompt placed after `--tools ""`, claude exits 1 with "Input must be provided".
   - The JSON output is an array of events. Pick the entry with `type:"result"`.
2. **Env reaches the child, VERIFIED by code read.**
   - The adapters spawn without `env`, so the child inherits `process.env` (`adapters/pi/bank.ts:116,126`, `adapters/opencode/bank.js:41,70`).
   - `NINEROUTER_*` are exported at `~/.zshrc:204-205`.
   - A CLI started outside zsh (GUI, launchd) lacks them, so the gate must check the key and report a skip.
   - UNVERIFIED: a child outliving a real pi or opencode exit. The adapters use the same detach pattern as probe 1.
3. **opencode per-session hook, VERIFIED by code read.**
   - The miss branch is guarded by `sys.get(sessionID) === undefined` (`bank.js:65-66`).
   - A failed session lookup retries it on the next turn, so a bg-curate spawn needs its own per-session Set, like `subStarted` (`:82-86`).
4. **No recursion, VERIFIED.** A `--bare` child with `BANK_BG` unset wrote no bank hook output or stub.
