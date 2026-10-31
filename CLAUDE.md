# CLAUDE.md

## Language
- Talk Vietnamese, keep English technical terms. Code/specs/ADRs in English.
- User dictates by voice (typos): read by closest meaning; ask only if a typo changes meaning.

## Purpose
Code for the memory bank (ADR 0032, `docs/spec/memory/`). Data lives in luna-knowledge-bank at `$MEMORY_BANK` (default `~/bank`); this repo never holds bank data.

## Layout
- Read `docs/map.md` first: code, flows, data layout, where to change what.

## Rules
- Trace code relationships (callers, blast radius, where a change ripples) with the graphify graph in `graphify-out/` before reading files; refresh when stale: `graphify extract . --code-only --no-viz`. `graphify-out/` is gitignored, so it is absent in a worktree: run that extract there first (~2s) before querying.
- `graphify explain <path>::<symbol>` locates one symbol (start line + connections; node id when a name is ambiguous); it is a locator, not an outline or source reader. `query` is for relationships (output truncates at default budget). For exact structure of branch code use `grep -n`, then `Read` with offset/limit.
- Node.js ≥22.5 (`node:path` `matchesGlob`), ESM `.mjs`.
- No npm deps in this repo's code; external tools the bank uses are an ADR decision.
- Reader is an agent: short, dense, no filler.
- `context` always exits 0.
- Never work on `main` (parallel sessions; git-guard blocks only branch switches there): one worktree per plan, merge via PR, then `git worktree remove`.
- Before opening a PR: `git fetch` and merge `origin/main` into the worktree branch; resolve conflicts before the review stack grows (parallel sessions move `main` under long-running worktrees).
- `agent-skills/` (skills, and curate agents in `agent-skills/curate/agents/`) and `agents/implementer.md` are symlinked into `~/.claude/` from the main checkout by `bank setup`: merging to `main` makes them live (agents linked per file; new agent needs `bank setup` re-run after merge).
- `agents/critic.md` reaches Claude Code only through the plugin cache (`luna-bank:critic`, not live on merge) and opencode through a symlink.

## Design rules
- Layered, one-way imports: `bin/bank.mjs`/`bin/cmd/` (entry) → domain modules → leaf owners (`paths`, `frontmatter`, `logs`, `secrets`, `time`, `util`, `curate-lib`); no cycles, never import upward.
- One owner per invariant: a shared format, constant or naming rule lives in exactly one module; everyone else imports it — no private copies (copies are what cause shotgun surgery).
- `bin/cmd/` files are thin descriptors (`{name, help, run}`); a new command is one descriptor + one domain module; dynamic import for commands not needed at hook startup.
- Process boundary: hooks and adapters spawn `bin/bank.mjs` as a CLI; nothing imports across it.

## Commands
- Tests: `node --test --test-reporter=dot bin/ adapters/ tools/` (dots on pass; on fail prints `Failed tests:` with name + assertion; exit 1)
- Bank check: `node bin/bank.mjs check`
- Eval: `node eval/run.mjs --dry` (no model); live `node eval/run.mjs --model sonnet --jobs 4`, control `--no-bank`. See `eval/README.md`.
