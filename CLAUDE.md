# CLAUDE.md

## Language
- Talk Vietnamese, keep English technical terms. Code/specs/ADRs in English.
- User dictates by voice (typos): read by closest meaning; ask only if a typo changes meaning.

## Purpose
Code for the memory bank (ADR 0032, `docs/spec/memory/`). Data lives in luna-knowledge-bank at `$MEMORY_BANK` (default `~/bank`); this repo never holds bank data.

## Layout
- Map for agents: `docs/map.md` (read first for unfamiliar areas).
- `bin/bank.mjs`: the CLI (`check`, `context`, `backlog`, `curate`, `sync`, `ui`, `setup`; hook commands `log-stub`, `context-guard`, `git-guard`). Budgets are constants at the top (`RULES_MAX`, `INDEX_MAX`, `BACKLOG_MAX`).
- `hooks/hooks.json`: Claude Code hooks calling `bank.mjs`. `adapters/opencode/`: opencode port.
- `bin/session-audit.mjs`: token-waste audit of Claude Code sessions (transcripts under `~/.claude/projects`, optional 9router USD).
- `agent-skills/` (curate, handoff, log, map, pr, redesign, session-audit) and `agents/critic.md` are symlinked into `~/.claude/` from the main checkout: merging to `main` makes them live.
- `eval/`: bank eval (see Commands). Docs: `docs/spec/memory/`, `docs/adr/`, `docs/proposals/`.

## Rules
- Node.js ≥22.5 (`node:path` `matchesGlob`), ESM `.mjs`.
- No npm deps in this repo's code; external tools the bank uses are an ADR decision.
- Reader is an agent: short, dense, no filler.
- `context` always exits 0.
- Never work on `main` (parallel sessions; git-guard blocks only branch switches there): one worktree per plan, merge via PR, then `git worktree remove`.

## Commands
- Tests: `node --test bin/ adapters/`
- Bank check: `node bin/bank.mjs check`
- Eval: `node eval/run.mjs --dry` (no model); live `node eval/run.mjs --model sonnet --jobs 4`, control `--no-bank`. See `eval/README.md`.
