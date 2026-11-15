# Tool-call cap guard: design options

User goal (their words): "claim task và thực hiện feat-tool-call-cap-guard".
Backlog Intent: A before-tool guard counts each subagent's tool calls by agent_id, warns at 80 percent of its per-type cap and blocks at the cap with a report-now message; caps live in one table; proven in a live subagent run on Claude Code and opencode.
Decision already made (merged, not reopened): `docs/proposals/2026-11-05-subagent-management.md` decision 3, `docs/wayfinder/subagent-management/06-tool-call-limit.md` Resolution.
Repo: /Users/than.an/workspace/luna-bank-framework, worktree `.worktrees/tool-call-cap-guard-1105`.

## Probed facts (live, 2026-11-05, Claude Code and opencode 2.1.0)

- Claude Code PreToolUse event inside a subagent carries `agent_id` (`a<hex16>`) and `agent_type`; main session carries neither.
- `agent_type` values: `probe` (--agents key), `Explore`, `general-purpose`, `luna-bank:critic` (plugin agents keep the namespace). User-level `critic` was not probed.
- `additionalContext` on PreToolUse reaches the subagent's model on the next turn (the current call still runs); `permissionDecision: deny` with a reason reaches it at once; both held over several consecutive calls.
- opencode `tool.execute.before` fires for child sessions with a different `sessionID` and an `agent` string; a thrown Error reaches the child model.
- One PreToolUse firing per tool call; one assistant message can hold several parallel `tool_use` blocks, so turns are not tool calls.

## Constraints from the engine (read in code)

- A guard declares one effect: the dispatcher tests `EFFECTS.includes(String(g.fm.effect))` (`bin/feature/guard-dispatch.mjs:45 and :127`), so a list is "unknown-effect" at run time although lint accepts lists (`bin/entity/guard-lint.mjs:72`).
- Declarations share no check code and no state (`docs/spec/memory/guards.md:116`); `check.mjs` times out at 2000 ms and fails open.
- opencode routes only before-tool `block` and `ask`; `inject` has no path there (`bin/entity/guard-lint.mjs:24`, `adapters/opencode/bank.js:74`). So the 80 percent warning can reach only Claude Code; on opencode the guard can only block at the cap.
- The opencode adapter sends `session_id: e.sessionID` and no `agent_id` / `agent_type` (`adapters/opencode/bank.js:86`); a child session is known there (`session()` returns `child`, `:52`).
- The bank holds guards (`guards/<scope>/<id>/`), the repo holds code and tests; `bank guard add` is the only writer.

## Options for delivering warn at 80 percent and block at the cap with one counter and one table

| Option | What it does | Gain | Cost/risk |
|---|---|---|---|
| A | Two bank guards (inject, block), each `check.mjs` self-contained with its own counter file | No engine change | Table duplicated in two folders; breaks "one table" |
| B | Two bank guards; both `check.mjs` import one repo module (table, counter idempotent by `tool_use_id`, decision) by framework path | One table; logic and tests in repo | Bank code imports repo path (breaks in a worktree, env needed); two guards to add and remove together |
| C | One bank guard declaring `effect: [block, inject]`; `check.mjs` returns `{fire, effect, detail}`; dispatcher picks the fire's effect from the declared list | One guard, one counter, one table in its folder | Engine contract change: dispatcher, targeting, lint, spec edit |
| D | One guard, effect `block` only; no warning | Smallest | Misses the Intent's warning |

Common to A, B, C: the opencode adapter passes `agent_id` (child sessionID) and `agent_type` (`e.agent`) for child sessions and a `tool_use_id` (`e.id`) so the same check works there; cap lookup normalises `luna-bank:critic` and `critic` to one key; main session (no `agent_id`) never counts; counter is one small file per `agent_id` under the temp dir with an env override; check fails open.

## Ask of the critics

1. Rank A, B, C, D on the user's goal and the Intent.
2. Flag any factual error or contradiction in the facts or constraints above, checking the cited lines.
3. Say whether the opencode warning limit (block only) is an acceptable reading of "proven on Claude Code and opencode", or what else would meet it.

## Decision (auto mode, critic round 1: reviewer and red-team, both rank C > B > A > D)

Option C: one guard whose declaration lists `effect: [inject, block]`; `check.mjs` returns `{fire, effect, detail}` and the dispatcher performs the effect the check names, which must be in the declared list.
- Engine change: dispatcher targeting and `fireOf` (`bin/feature/guard-dispatch.mjs:45`, `:127`), `guard-check.mjs` `normalise`, spec `docs/spec/memory/guards.md`.
- opencode: adapter passes `agent_id` (child sessionID), `agent_type` (`e.agent`) and `tool_use_id` for child sessions; only the block at the cap reaches the model there (no inject channel).
- Counter: idempotent by `tool_use_id` (parallel calls), one small file per `agent_id`, env override for its dir; the main session (no `agent_id`) never counts.
- Open for the plan: how fixtures stage counter state (fixtures are `{expect, event}` only), and where the counting code lives (guard folder vs a framework module reached through the `BANK_FRAMEWORK` path that `hooks/hooks.json` already uses).
