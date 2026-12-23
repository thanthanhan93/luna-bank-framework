## Always loaded

Read now, at session start:
@docs/policies/graphify.md

## IMPORTANT Rules

- Reader is an agent: short, dense, no filler.
- Never edit repo files on `main` (parallel sessions; git-guard blocks branch switches there while allowing file checkout with `--`): one worktree per plan, merge via PR, then `git worktree remove`.
- Before opening a PR: `git fetch` and merge `origin/main` into the worktree branch; resolve conflicts before the review stack grows (parallel sessions move `main` under long-running worktrees).
- Never merge a PR without owner approval; an approval covers that PR only.
- `prompts/skills/` and `prompts/commands/` (skills/commands, and curate agents in `prompts/commands/curate/agents/`) are symlinked into `~/.claude/` from the main checkout by `bank setup`: merging to `main` makes them live.
- After merging a change to `prompts/agents/*.md`, re-run `bank setup`: Claude Code reads them from the plugin cache (`luna-bank:<name>`), not live on merge.
- A merged change to `hooks/hooks.json` reaches Claude Code only after `bank setup` re-runs, on user order (protocol `Bank`): Claude Code reads hooks from the plugin cache, where `bank setup` copies the file.

## Standards

- Before editing code (`bin/`, `adapters/`, `hooks/`, `tools/`, `eval/`, `guards/`): Read `docs/policies/coding-standards.md`.
- Before editing a product prompt (`prompts/protocol/`, `prompts/skills/`, `prompts/commands/`, `prompts/agents/`): Read `docs/policies/prompt-standards.md`.
- Before editing `hooks/` or `adapters/`, or adding a hook event: Read `docs/policies/hook-standards.md`.
- Before adding or editing `README.md`, a page under `docs/guide/`, or `mkdocs.yml`: Read `docs/policies/human-docs-standards.md`.
- Before adding or changing a dashboard, chart or its mock (`bin/feature/ui/`): Read `docs/policies/dashboard-standards.md`.
- Before changing `prompts/pstack/`, its setup code, or orchestration prompts that delegate to pstack: Read `docs/policies/pstack-integration-standards.md`.

## Commands

- Tests: `node tools/test-run/test-run.mjs` (full suite, machine-wide lock across worktrees, per-file timings); `node tools/test-run/test-run.mjs --changed` (only tests covering changed files, unserialized unless full fallback); raw `node --test --test-reporter=dot bin/ adapters/ tools/` is still valid but unserialized (dots on pass; on fail prints `Failed tests:` with name + assertion; exit 1)
- Bank check: `node bin/bank.mjs check`
- Eval: `node eval/suites/memory-protocol/run.mjs --dry` (no model); live `node eval/suites/memory-protocol/run.mjs --model sonnet --jobs 4`, control `--no-bank`. See `eval/README.md`.

## Bank

- Data lives in luna-knowledge-bank at `$MEMORY_BANK` (default `~/bank`); this repo never holds bank data.
- Read `docs/map.md` first: code, flows, data layout, where to change what.

## Language

- Talk Vietnamese, keep English technical terms. Code/specs/ADRs in English.
- User dictates by voice (typos): read by closest meaning; ask only if a typo changes meaning.

## Orchestration

- `pstack` (`poteto-mode`) runs the workflow; extension playbook lives at `prompts/pstack/bank.md`.
- Presets (`cheap` default) and CLI routing: `prompts/protocol/dispatch.md`; models and effort: `prompts/pstack/models.md`; roles: `prompts/agents/`.
