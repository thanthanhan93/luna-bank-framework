# CLAUDE.md

## Language
- Talk Vietnamese, keep English technical terms. Code/specs/ADRs in English.
- User dictates by voice (typos): read by closest meaning; ask only if a typo changes meaning.

## Purpose
Code for the memory bank (ADR 0032, `docs/spec/memory/`). Data lives in luna-knowledge-bank at `$MEMORY_BANK` (default `~/bank`); this repo never holds bank data.

## Rules
- Node.js ESM `.mjs`, zero deps. Reader is an agent: short, dense, no filler.
- Budgets are constants in `bin/bank.mjs`; `context` always exits 0.
- One worktree per plan, never work directly on `main` (parallel sessions): `git worktree add .worktrees/<branch> -b <branch>`; merge back via PR/merge, then `git worktree remove`.

## Commands
- Tests: `node --test bin/ adapters/`
- Bank check: `node bin/bank.mjs check`
- Eval: `node eval/run.mjs --dry` (no model); live `node eval/run.mjs --model sonnet --jobs 4`, control `--no-bank`. See `eval/README.md`.
