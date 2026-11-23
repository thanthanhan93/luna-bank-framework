## Orchestration

- `pstack` (`poteto-mode`) runs the workflow; extension playbooks live in `pstack/` (`pstack/bank.md`, `pstack/orca.md`).
- Presets (`cheap` default), cross-CLI routing through Orca (`orchestration` skill), models and effort: `pstack/models.md` and `pstack/orca.md`; roles: `agents/`.
- Never merge a PR without owner approval.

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
- When quoting `graphify query` or `graphify explain` conclusions (blast radius, affected files), report the confidence mix alongside: count `graphify-out/graph.json` edges by their native `confidence` field (`EXTRACTED`/`INFERRED`/`AMBIGUOUS`, with `_origin` `ast`/`semantic`) with a one-line script over the JSON — the one permitted read inside `graphify-out/`; a claim resting on non-`EXTRACTED` edges is verified by opening the file before you rely on it.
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