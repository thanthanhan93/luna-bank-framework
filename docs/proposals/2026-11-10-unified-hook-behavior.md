# Proposal: Unified Hook Behavior (`before-tool` first)

Date: 2026-11-10
Superseded by: `docs/proposals/2026-11-10-shared-hook-engine-proposal.md`.

## Problem

Today, `before-tool` hook orchestration is duplicated across three places.
Claude Code (`hooks/hooks.json`) registers three separate `PreToolUse` entries: `git-guard` (matcher `Bash`), `agent-isolation` (matcher `Agent`), and `guard run before-tool --cli claude` (all tools).
opencode (`adapters/opencode/bank.js:138-158`) and pi (`adapters/pi/bank.ts:288-306`) each spawn `git-guard` and `guard run before-tool` in parallel via `Promise.all`, implement their own priority rule (`git-guard` deny wins over guard block), and duplicate `verdictOf` / `replyOf` parsing.
Adding a new `before-tool` behavior or changing priority requires editing three places and risks drift.

## Verified `before-tool` Behavior Across CLIs

| Aspect | Claude Code (`hooks/hooks.json`) | opencode (`adapters/opencode/bank.js`) | pi (`adapters/pi/bank.ts`) |
|---|---|---|---|
| Hook event | `PreToolUse` (3 entries) | `ctx.tool.hook('execute.before')` | `on('tool_call')` |
| Event input | Canonical `PreToolUse` JSON on stdin | `{ tool, sessionID, input }` (`shell` -> `Bash`, `agent` from `session.get`) | `{ toolName, input }` + `ctx.sessionManager.getSessionId()` |
| `git-guard` | Separate entry, matcher `Bash` | Parallel spawn when `tool === 'Bash'` and `command` non-empty | Parallel spawn when `tool === 'Bash'` and `command` non-empty |
| `agent-isolation` | Separate entry, matcher `Agent`, returns `updatedInput` | Not applicable (no `Agent` tool with `isolation`) | Not applicable (no `Agent` tool with `isolation`) |
| `guard run before-tool` | Separate entry, timeout 5 s | Parallel spawn with `who(sessionID, s)` | Parallel spawn when `sid` is present |
| Priority | Unverified (3 separate entries; order not assumed, needs live probe) | `git-guard` deny checked before guard `block` | `git-guard` deny checked before guard `block` |
| Block mechanism | `hookSpecificOutput.permissionDecision: 'deny'` | Throw `Error(reason)` + cache in `verdicts` for `permission.evaluate` | Return `{ block: true, reason }` |
| Inject mechanism | `hookSpecificOutput.additionalContext` (used by `git-guard` worktree reminder) | None on `execute.before` | None on `tool_call` |
| Fail-open | No `onFailure: "block"`; errors ignored | `try/catch` logs to stderr; only `blocked` error is rethrown | `try/catch` logs to stderr and returns `undefined` (never throws) |

## Settled Decisions

- **Approach 1A (shared hook behavior, CLI-specific adapters):** Move `before-tool` orchestration into `bin/`, while adapters only normalize CLI event inputs and translate the canonical reply.
- **Scope:** Implement `before-tool` first; do not extend other events (`prompt-submit`, `after-tool`, `pre-compact`, `subagent-start`, `SessionStart`, `SessionEnd`) in the first change.
- **No fake parity:** Preserve each CLI's capabilities and semantics (`agent-isolation` and `before-tool` `additionalContext` remain Claude-only).
- **Process boundary:** Keep `adapters/` and `hooks/` spawning `node bin/bank.mjs` as a subprocess; never import `bin/` from adapters.

## Proposed Seam and Contract

### 1. New Entry Point

Add a `hook` command (e.g. `node bin/bank.mjs hook before-tool --cli <claude|opencode|pi>`) backed by `bin/cmd/hook.mjs` and `bin/feature/hook-before-tool.mjs`.

### 2. Stdin Contract (Adapter -> `bin/`)

Adapters send canonical Claude Code `PreToolUse` JSON on stdin:
- `hook_event_name`: `'PreToolUse'`
- `session_id`: string (optional on Claude/opencode; when absent on pi, guard dispatch is skipped)
- `cwd`: string
- `tool_name`: normalized tool name (`Bash`, `Agent`, `Read`, `Edit`, `Write`, etc.)
- `tool_input`: normalized tool input object
- `agent_id`, `agent_type`: optional child-session identifiers (sent by Claude Code and opencode child sessions)

### 3. Internal Orchestration (`bin/feature/hook-before-tool.mjs`)

`beforeTool(input, { cli })` runs the applicable checks in-process:
1. `git-guard`: runs when `tool_name === 'Bash'` and `tool_input.command` is a non-empty string.
2. `agent-isolation`: runs when `cli === 'claude'` and `tool_name === 'Agent'` with `tool_input.isolation !== undefined`.
3. `guard run before-tool`: runs when `session_id` is present, passing `{ cli }`.

Priority order for combining results:
1. `git-guard` `permissionDecision === 'deny'` (wins over all).
2. `guard` `block` verdict.
3. `agent-isolation` `updatedInput` (Claude-only).
4. `git-guard` `additionalContext` reminder (Claude-only).

Fail-open guarantee:
- Each check is isolated so a throw or invalid output from one check does not prevent the others from running or crash the hook.
- Any `systemMessage` from guard dispatch (e.g. fail-open error notice) is preserved in the canonical output.

### 4. Stdout Contract (`bin/` -> Adapter)

`hook before-tool` prints at most one canonical Claude Code `PreToolUse` JSON object on stdout (or nothing when no check fires):
- Block: `{ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason }, systemMessage? }`
- Input rewrite (Claude-only): `{ hookSpecificOutput: { hookEventName: 'PreToolUse', updatedInput }, systemMessage? }`
- Inject (Claude-only): `{ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext }, systemMessage? }`
- Notice only: `{ systemMessage }`

Adapters (`adapters/opencode/bank.js`, `adapters/pi/bank.ts`) replace their two parallel `Promise.all` spawns with a single `bank(..., 'hook', 'before-tool', '--cli', '<cli>')` call and translate `permissionDecision === 'deny'` to their native block mechanism.

## Verification Plan

### Migration Tests

- Unit tests for `bin/feature/hook-before-tool.mjs` covering: `git-guard` deny beating guard block, `agent-isolation` stripping `isolation` only for `claude`, `git-guard` `additionalContext` on `worktree add`, fail-open when a check throws, and `systemMessage` propagation.
- Adapter tests in `adapters/opencode/` and `adapters/pi/` verifying single-spawn `hook before-tool --cli <cli>` invocation, `deny` translation, and fail-open on malformed JSON or spawn timeout.

### 2-Turn Live Smoke

- Run a 2-turn live session on Claude Code, opencode (`-m 9router/role-fast`), and pi:
  - Turn 1: trigger a `before-tool` block (e.g. `git checkout` in main checkout) and verify it is blocked with the expected reason.
  - Turn 2: run a normal tool call in the same session and verify the hook still runs cleanly without stale block state.

### Post-Implementation Docs

- Add an adapter parity authoring guide (under `docs/spec/memory/adapters.md` or a dedicated `docs/reference/` doc) explaining: how to normalize CLI events to canonical JSON, how to preserve the process boundary, how to translate canonical replies, how to document CLI limits in `UNROUTED` / `guards.md`, and how to run the 2-turn live smoke.

## Options Discussed

| Option | Summary | Gain | Cost / Risk | Status |
|---|---|---|---|---|
| 1A: Gradual engine (`before-tool` first) | Extract `before-tool` into `bin/`; adapters translate I/O | Stops drift on `before-tool` with small blast radius | Other events stay duplicated until later PRs | Chosen |
| Test-only parity | Keep duplicated adapter logic; add cross-CLI contract tests | Zero runtime refactor | Drift continues; every new feature still edits 3 files | Rejected |
| Full rewrite (all events at once) | Unify all 6+ hook events in one PR | Single-shot uniformity | High blast radius; hard to live-smoke all CLIs at once | Rejected |

## Unresolved Choices

1. **Command naming:** `bank hook before-tool --cli <cli>` vs `bank before-tool --cli <cli>`.
2. **Claude Code `hooks/hooks.json` consolidation:** Collapse the 3 `PreToolUse` entries into 1 `hook before-tool --cli claude` entry (requires a live probe to verify `updatedInput` + `additionalContext` + `deny` behavior in a single Claude `PreToolUse` hook), or keep `hooks/hooks.json` as 3 entries initially.
3. **Priority configurability:** Keep `git-guard` deny > `guard` block fixed, or allow guards to declare priority later.
