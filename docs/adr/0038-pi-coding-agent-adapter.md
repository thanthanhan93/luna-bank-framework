# 0038: pi coding agent support via a user-level bank extension

- **Status:** superseded 2026-11-23: the pi adapter was removed in e6b15f27 (accepted 2026-10-30)
- **Date:** 2026-10-30
- **Source:** decision of the user 2026-10-30; [research](https://github.com/thanthanhan93/luna-bank-framework/blob/7dee416d20624ce7b5a7bb637cb02eecb1131243/docs/reference/pi-agent-support-research.md); backlog item `pi-coding-agent-adapter`

## Context
The bank runs in two harnesses: Claude Code (hooks) and opencode (in-process plugin, `adapters/opencode/bank.js`).
The user wants pi support (the pi coding agent, `github.com/earendil-works/pi`, npm `@earendil-works/pi-coding-agent` v1.4.0).
Research found no blockers: pi has a full in-process TypeScript extension API with every lifecycle event the bank needs (`before_agent_start`, `session_shutdown`, `agent_settled`, `session_before_compact`/`session_compact`, `tool_call`), documented session JSONL on disk, and native Agent Skills support (`pi-docs/extensions.md`, `pi-docs/skills.md`).

## Decision
- Port as one user-level TypeScript extension, `~/.pi/agent/extensions/bank.ts`, installed by `bank setup`; the opencode adapter's style: spawn `node bin/bank.mjs <subcommand>` per event, never import (process boundary, CLAUDE.md).
- Event mapping: `before_agent_start` injects bank context by appending `bank.mjs context` output to the returned `systemPrompt` (the context commands run on the first run per session; the output is cached and appended on every run, since pi resets the returned `systemPrompt` per run); `session_shutdown` detached-spawns `bank.mjs log-stub` plus `bank.mjs sync --bg`; `agent_settled` runs the context-guard from `ctx.getContextUsage()`; `session_before_compact`/`session_compact` run log-stub; `tool_call` on bash runs git-guard and returns `{ block: true, reason }` on deny.
- The extension self-bounds every spawn: `pi.exec(..., { timeout: 5000 })` for context commands, detached fire-and-forget for log-stub; pi awaits handlers in-process and has no built-in handler timeout.
- Install at user level only: project-local `.pi/extensions/` loads exclusively after the project is trusted, so a project install would be silently inert; pi 1.4.0 extension discovery accepts symlinked files in `~/.pi/agent/extensions/`, so the bank's symlink install is discovered (loader.js).
- Feed the bank's skills through the `resources_discover` event (`skillPaths`), not symlinks; `disable-model-invocation: true` frontmatter keeps `/curate`, `/handoff`, `/overview` user-only.
- No MCP: the bank is file- and subprocess-based; pi's native MCP support does not map to it.

## Consequences
- pi has no rules-directory concept: global rules reach pi only via `before_agent_start` injection or `~/.pi/agent/AGENTS.md`; every rule loads in full, the `~/.claude/rules/bank` symlink path does not exist.
- `session_shutdown` misses only SIGKILL - the same exposure as Claude Code's `SessionEnd`, strictly better than opencode's absent session end.
- Extension errors are logged and swallowed; a broken bank extension degrades silently, so a live install is verified by its output (stub and context lines), not by absence of errors.
- Stub signals read the session JSONL directly (`ctx.sessionManager.getSessionFile()`, format documented, version 3, auto-migrating) - no export step, unlike opencode.
- pi requires node >= 22.19 and diffs injected prompt sections, so context injection costs one system-message patch, not a full prompt-cache miss.
- The npm names `pi` and `@mariozechner/pi` are unrelated packages today; setup and docs must pin `@earendil-works/pi-coding-agent`.

## Alternatives considered
- **MCP server as the vehicle:** pi supports MCP natively, but MCP tools are model-invoked request/response; the bank needs lifecycle events (session start/end, compaction, tool intercept) that MCP does not expose.
- **Project-local `.pi/extensions/` install:** loads only after project trust and fails silently before it; user-level loads unconditionally, matching how `~/.claude/rules/bank` works.
- **Do not support pi:** loses a third harness whose lifecycle coverage matches Claude Code's at opencode's implementation cost.
