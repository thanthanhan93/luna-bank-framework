---
label: wayfinder:grilling
blocked-by: 01-pr272-fix-archaeology
assignee: thanthanhan93
priority: 2
status: superseded
---
## Question

Who produces the outcome, and how?

- Engine runs the command the check returns (keeps "the check decides only; the engine performs the effect") vs the check spawns detached itself (engine only records the fire).
- Synchronous run with a timeout and env override vs detached fire-and-forget - extract takes ~2s, over the 2s check timeout under load.
- What is recorded on success, failure and timeout (`ran` vs error states), and how fixtures exercise a spawning check without spawning (env override).

## Resolution

Settled with the user 2026-11-06.

- **Roles:** `check.mjs` is only the condition that the effect fires; the engine runs the script. The check never spawns: its 2s timeout would cut long commands, and `bank guard add` runs fixtures through the check, so a spawning check would pull or extract on every test.
- **Script:** a script may be complex, so it is a bash file of the guard. The declaration carries a `script` key holding the bash text; `bank guard add` writes it as `run.sh` in `guards/<scope>/<id>/`, as it writes `check.mjs`. Fixtures test `check.mjs` only, never `run.sh`.
- **Input:** the engine runs `bash run.sh` in the event's `cwd` and passes the event JSON on stdin; the script reads what it needs. No event data is spliced into a command string.
- **Sync and async:** `GUARD.md` declares `run: sync | async`, default `sync`.
  - `sync`: the engine waits; timeout default 5s with an env override. The Claude Code hook timeout (`hooks/hooks.json`, `"timeout": 5` on `PreToolUse`/`PostToolUse`) must leave room for the engine to record a timeout.
  - `async`: the engine starts the script through a wrapper and replies at once; timeout default 120s with an env override. `graphify extract` uses `async`: it can run longer than expected.
- **Recording:** the outcome is `ran`, `failed` or `timeout`, written to the guard signal file (async: by the wrapper).
- **Failure reaches the agent:** on `failed` or `timeout` the script's stderr (capped like inject messages, 2000 chars) goes to the agent: sync through the reply where the CLI has an inject channel, async through the inject queue (`bin/feature/guard-inject-queue.mjs`), delivered at the next prompt-submit on Claude Code and pi. opencode has no inject channel there: the signal file only.
- **Definition change:** guard condition 3 ("acts before the next step") must admit an async effect whose outcome lands after the next step, provided failure reaches the agent on a later turn. The proposal records this; `protocol/glossary.md` is edited with it.
- **Counters are not this effect:** a guard that only counts, warns or blocks (tool-call cap) keeps its state in `check.mjs` via `ctx.state.dir` and uses `inject`/`block`; the script effect is for guards that change something outside (git pull, graphify extract).

Dissent recorded (agent recommendation, user chose otherwise): async reopens the PR 291 risks - the agent can act on stale state (e.g. `graphify query` before extract finishes) and a background failure surfaces only on the next prompt. Mitigations above: wrapper records the outcome, failures go through the inject queue, async timeout.

Feeds: Fix identity and declaration (the `script` key, `run.sh`, `run:` field are settled here; the effect name and lint rules stay open there); Routing and recording (outcome states and inject-queue delivery settled here; `PATHS` cells and the opencode adapter stay open there).
