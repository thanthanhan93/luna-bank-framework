## Orchestration

- `pstack` (`poteto-mode`) runs the workflow; extension playbooks live in `prompts/pstack/` (`prompts/pstack/bank.md`, `prompts/pstack/orca.md`).
- Presets (`cheap` default), cross-CLI routing through Orca (`orchestration` skill), models and effort: `prompts/pstack/models.md` and `prompts/pstack/orca.md`; roles: `prompts/agents/`.
- Never merge a PR without owner approval.

## Language

- Talk Vietnamese, keep English technical terms. Code/specs/ADRs in English.
- User dictates by voice (typos): read by closest meaning; ask only if a typo changes meaning.

## Purpose

Data lives in luna-knowledge-bank at `$MEMORY_BANK` (default `~/bank`); this repo never holds bank data.

## Layout

- Read `docs/map.md` first: code, flows, data layout, where to change what.

## IMPORTANT Rules

- Reader is an agent: short, dense, no filler.
- Agreeing to a proposal or answering its questions is not a go: start no work (file edit or agent launch) until the user orders it; after the answers, restate the settled plan and stop.
- Before reading code you cannot place, editing a function, class or constant, or reviewing a diff: Read `docs/policies/graphify.md`. Never guess relationships; never grep or Read files inside `graphify-out/`.
- Never work on `main` (parallel sessions; git-guard blocks branch switches and file checkout there): one worktree per plan, merge via PR, then `git worktree remove`.
- Before opening a PR: `git fetch` and merge `origin/main` into the worktree branch; resolve conflicts before the review stack grows (parallel sessions move `main` under long-running worktrees).
- `prompts/skills/` and `prompts/commands/` (skills/commands, and curate agents in `prompts/commands/curate/agents/`) are symlinked into `~/.claude/` from the main checkout by `bank setup`: merging to `main` makes them live.
- After merging a change to `prompts/agents/*.md`, re-run `bank setup`: Claude Code reads them from the plugin cache (`luna-bank:<name>`), not live on merge.

## Standards

- Before editing code (`bin/`, `adapters/`, `hooks/`, `tools/`): Read `docs/policies/coding-standards.md`.
- Before editing a product prompt (`prompts/protocol/`, `prompts/skills/`, `prompts/commands/`, `prompts/agents/`): Read `docs/policies/design-standards.md`.
- Before editing `hooks/` or `adapters/`, or adding a hook event: Read `docs/policies/hook-standards.md`.

## Commands

- Tests: `node tools/test-run.mjs` (full suite, machine-wide lock across worktrees, per-file timings); `node tools/test-run.mjs --changed` (only tests covering changed files, unserialized unless full fallback); raw `node --test --test-reporter=dot bin/ adapters/ tools/` is still valid but unserialized (dots on pass; on fail prints `Failed tests:` with name + assertion; exit 1)
- Bank check: `node bin/bank.mjs check`
- Eval: `node eval/run.mjs --dry` (no model); live `node eval/run.mjs --model sonnet --jobs 4`, control `--no-bank`. See `eval/README.md`.