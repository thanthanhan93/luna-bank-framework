---
label: wayfinder:grilling
blocked-by: 02-fix-semantics
assignee: thanthanhan93
priority: 3
status: superseded
---
## Question

Effect identity and authoring contract:

- Revive the name `fix` (history remembers it; semantics will differ) or mint a fresh name that states the positive property (the engine makes the outcome so)?
- The declaration shape (match keys, event/effect combos) and the check-return contract for the self-producing effect.
- Lint rules per (moment, effect, CLI): which moments allow it, what the lint must warn or reject.

## Resolution

Settled with the user 2026-11-06.

- **Name:** the effect is `script`: the engine runs the guard's script. Not `fix` (implies repair, and carries PR 272's different semantics) and not `run` (taken by the `run: sync|async` field). `fix` stays in `DISABLED_EFFECTS`.
- **Declaration pairing:** `effect: script` requires the declaration's `script` key (stored as `run.sh`); a `script` key or `run.sh` without `effect: script` is a lint error; `run:` is valid only with `effect: script`, default `sync`.
- **Check:** `check.mjs` stays optional - a match key (e.g. `match-command` on `git worktree add`) can decide alone; when present it returns `{fire, detail}` only.
- **Moment:** `script` is allowed at `after-tool` only for now; any other moment is a lint error (other moments stay in Not yet specified).
- **Alone:** `script` cannot be combined with `inject` or `block` in one guard; a combination is a lint error. A message to the agent goes in a separate `inject` guard.
- **CLI lint:** after-tool script works on all three CLIs (CLI effect parity verify), so no per-CLI warning; the only warning is for `run: async`: "failure reaches the agent at the next prompt".
