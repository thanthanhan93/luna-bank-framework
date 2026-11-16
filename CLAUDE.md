# CLAUDE.md

## Language
- Talk Vietnamese, keep English technical terms. Code/specs/ADRs in English.
- User dictates by voice (typos): read by closest meaning; ask only if a typo changes meaning.

## Purpose
Code for the memory bank (ADR 0032, `docs/spec/memory/`). Data lives in luna-knowledge-bank at `$MEMORY_BANK` (default `~/bank`); this repo never holds bank data.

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

## Orchestration
- An order to change files of this repo that touches more than one file or needs a design choice, or to land, merge or ship a PR, or to pause or pick up work: invoke the `pstack:poteto-mode` skill, run its `scripts/check-playbooks.mjs` from the repo root, then Read `~/.agents/playbooks/bank.md` and `.agents/playbooks/luna-bank-framework.md` and apply their changes to the matched playbook, all before the first edit. The playbook keeps the run on the bank's backlog, item worktrees, session log and handoff.
- `/orchestrate` runs only when the user types it; a session it started uses no pstack skill.
- pstack's Orchestrate playbook (a standing program of many subagents) runs only on the user's word.

## Standards
- Before editing code (`bin/`, `adapters/`, `hooks/`, `tools/`): Read `rules/CODING_STANDARDS.md`.
- Before editing a product prompt (`protocol/`, `agent-skills/`, `agents/`): Read `rules/DESIGN_STANDARDS.md`.
- Before editing `hooks/` or `adapters/`, or adding a hook event: Read `rules/HOOK_STANDARDS.md`.

## Commands
- Tests: `node --test --test-reporter=dot bin/ adapters/ tools/` (dots on pass; on fail prints `Failed tests:` with name + assertion; exit 1)
- Bank check: `node bin/bank.mjs check`
- Eval: `node eval/run.mjs --dry` (no model); live `node eval/run.mjs --model sonnet --jobs 4`, control `--no-bank`. See `eval/README.md`.
