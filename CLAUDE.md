## Orchestration (temporary)

- pstack (poteto-mode) runs the workflow; the main session is the dispatcher.
- Several CLIs: dispatch through Orca (`orchestration` skill): claude (9router), opencode (company models), antigravity (Gemini).
- Prefer antigravity (cheap) for tasks that need no bank (no adapter); tasks that write the bank: opencode or pi.
- Antigravity workers edit files themselves: pstack subagents on Antigravity are read-only.
- The main session hands every task to a new session through Orca and does not do it itself; it stays in the discussion with the user.
- New session (lead): Claude CLI `--model role-lead`, running poteto-mode in the item's worktree (`--worktree path:<worktree>`); the lead plans, splits and reviews diffs, and writes no code.
- Coders and reviewers: antigravity workers through Orca. Coder `gemini-4-hydrogen-high`, reviewer `gemini-4-neon-high`; `gemini-4-argon-high` only for a unit that failed review twice. Cost and strength: argon > neon > hydrogen.

## Language

- Talk Vietnamese, keep English technical terms. Code/specs/ADRs in English.
- User dictates by voice (typos): read by closest meaning; ask only if a typo changes meaning.

## Purpose

Data lives in luna-knowledge-bank at `$MEMORY_BANK` (default `~/bank`); this repo never holds bank data.

## Layout

- Read `docs/map.md` first: code, flows, data layout, where to change what.

## Rules

- Trace code relationships (callers, blast radius, where a change ripples) by running the `graphify` CLI before reading files: `graphify query "<question>"` for relationships, `graphify explain <path>::<symbol>` to locate a symbol. Never grep or Read files inside `graphify-out/`. Refresh when stale: `graphify extract . --code-only --no-viz`. `graphify-out/` is gitignored, so it is absent in a worktree: run that extract there first (~2s) before querying.
- `graphify explain <path>::<symbol>` locates one symbol (start line + connections; node id when a name is ambiguous); it is a locator, not an outline or source reader. `query` is for relationships (output truncates at default budget). For exact structure of branch code use `grep -n`, then `Read` with offset/limit.
- Reader is an agent: short, dense, no filler.
- Never work on `main` (parallel sessions; git-guard blocks branch switches and file checkout there): one worktree per plan, merge via PR, then `git worktree remove`.
- Before opening a PR: `git fetch` and merge `origin/main` into the worktree branch; resolve conflicts before the review stack grows (parallel sessions move `main` under long-running worktrees).
- `agent-skills/` (skills, and curate agents in `agent-skills/user-invoked/curate/agents/`) are symlinked into `~/.claude/` from the main checkout by `bank setup`: merging to `main` makes them live.
- `agents/*.md` reach Claude Code only through the plugin cache (`luna-bank:<name>`, not live on merge: re-run `bank setup` after merge) and opencode through a symlink.

## Standards

- Before editing code (`bin/`, `adapters/`, `hooks/`, `tools/`): Read `rules/CODING_STANDARDS.md`.
- Before editing a product prompt (`protocol/`, `agent-skills/`, `agents/`): Read `rules/DESIGN_STANDARDS.md`.
- Before editing `hooks/` or `adapters/`, or adding a hook event: Read `rules/HOOK_STANDARDS.md`.

## Commands

- Tests: `node --test --test-reporter=dot bin/ adapters/ tools/` (dots on pass; on fail prints `Failed tests:` with name + assertion; exit 1)
- Bank check: `node bin/bank.mjs check`
- Eval: `node eval/run.mjs --dry` (no model); live `node eval/run.mjs --model sonnet --jobs 4`, control `--no-bank`. See `eval/README.md`.