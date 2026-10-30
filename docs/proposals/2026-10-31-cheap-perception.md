# Proposal: cheap perception of current code - build nothing, document the graphify worktree gap

- **Status:** accepted by debate, no spec edits
- **Date:** 2026-10-31
- **Source:** debate 2026-10-31; transcript scan (30 days, 2540 sessions); `knowledge/global/claude-mem.md`

## Decision

Build nothing. No outline tool, no Read gate, no tree-sitter, no ADR.
One edit: `CLAUDE.md` `## Rules` graphify bullet gains the worktree note (graph absent in a worktree, extract first; `explain` is a locator; `query` is for relationships; exact structure via `grep -n` then `Read` offset/limit).

## Context

- graphify gives one start line per node (`source_location` "L<n>"). Commands: `query`, `path`, `explain`. No outline command, no symbol-source command. `graphify query "stub"` returns 307 bytes.
- `graphify-out/` is gitignored (`.gitignore:6`), so absent in worktrees; `graphify query` there errors "graph file not found". `extract` takes ~1.5s, 811 nodes.
- Repo: 110 `.mjs`; largest non-test file `bin/curate-lib.mjs`, 418 lines / 17KB. A `grep -n` outline of it is 2140 bytes vs 17124 for the file.
- `~/.claude/CLAUDE.md:12` already says ">300 lines: Grep first, then Read offset/limit".
- Transcripts, 30 days, 2540 sessions: 7028 code Reads, 91% partial. 34 whole-file reads of code >300 lines: 25 in this repo, 3 in other real repos. This repo's 25 may stem from the missing-graph defect.

## claude-mem reference

- `smart_outline` / `smart_unfold`: symbols + line numbers with bodies folded; one symbol's source.
- 32KB Read gate: PreToolUse hook; denies a full Read of files >32KB that have prior observations; exempts offset/limit, markdown/yaml/toml, subagents.
- Needs per-language native tree-sitter npm packages (~440MB); the gate is silently off when they are missing.
- Savings claims (4-8x, 11-18x) are the vendor's estimates, not measured. Source: `knowledge/global/claude-mem.md`.

## Rejected

- **Outline tool:** regex per language is imprecise; `grep -n` already gives an outline.
- **Read gate:** needs a tool to redirect to; here most >32KB files are docs/html meant to be read whole (`docs/map.md`, 33KB, is read whole by design).
- **tree-sitter:** new external dependency, ~440MB native, needs an ADR, violates the no-npm-deps rule.
- **`graphify --graph <main>`:** graph reflects main, not the branch; the path must be derived.

## Storage half

Handled by the curate writer's `in-repo` reject (`agent-skills/curate/agents/curate-writer.md:25`, `bin/curate-repo-grep.mjs`).
The guard reached main 2026-10-30 (PR #180). 31 of 114 notes in `knowledge/luna-bank-framework` cite `bin/*.mjs` and all predate it: backfill cleanup, not evidence the guard fails.
Not fixed here (memory storage out of scope); tracked in a backlog item.

## Reopen when

Large whole-file reads (>300 lines or >32KB code) are measured in OTHER repos where agents run with the bank, after the graphify worktree note is in effect.
Smallest build then: a no-dependency Read-gate hook whose deny message points to `grep -n` + offset/limit.
Note: the CLAUDE.md edit is repo-local; other repos get no graphify instruction (covered by this trigger).

## Dissent / risks

- Evidence base is one mostly-small-file repo.
- Advice is not enforcement.
