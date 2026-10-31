# Proposal: cheap perception of current code - build nothing, document the graphify worktree gap

- **Status:** proposed (critic-agreed), awaiting user, no spec edits
- **Date:** 2026-10-31
- **Source:** debate 2026-10-31; transcript scan (30 days, 2540 sessions); claude-mem 15.4.0 plugin (see `## claude-mem reference`)

## Problem

Agents need cheap structure reads (outline, one symbol's source) so repo-visible facts need not be stored in the bank.
Question: does graphify already cover it, and if not, what is the smallest change?

## Decision

Build nothing. No outline tool, no Read gate, no tree-sitter, no ADR.
One edit: `CLAUDE.md` `## Rules` graphify bullet gains the worktree note (graph absent in a worktree, extract first; `explain` is a locator; `query` is for relationships; exact structure via `grep -n` then `Read` offset/limit).

## Context

- graphify gives one start line per node (`source_location` "L<n>"). Commands: `query`, `path`, `explain`. No outline command, no symbol-source command. `graphify query "stub"` returns 307 bytes.
- `graphify-out/` is gitignored (`.gitignore:6`), so absent in worktrees; `graphify query` there errors "graph file not found". `extract` takes ~2s, ~800 nodes.
- Repo: 110 `.mjs`; largest non-test file `bin/curate-lib.mjs`, 418 lines / 17KB. `grep -nE '^(export |async |function |const |class )' bin/curate-lib.mjs | wc -c` gives 2261 bytes vs 17124 for the whole file.
- `~/.claude/CLAUDE.md:12` already says ">300 lines: Grep first, then Read offset/limit".
- Transcripts, 30 days, 2540 sessions (ad hoc scan of `~/.claude/projects/*/*.jsonl`, last 30 days, Read tool_use inputs; not a saved script): 7028 code Reads, 91% partial. 34 whole-file reads of code >300 lines: 25 in this repo, 3 in other real repos.

## claude-mem reference

- `smart_outline` / `smart_unfold`: symbols + line numbers with bodies folded; one symbol's source.
- 32KB Read gate (threshold `32*1024`, `scripts/worker-service.cjs`): PreToolUse hook; denies a full Read of files >32KB that have prior observations; exempts offset/limit and markdown/yaml/toml.
- Needs per-language native tree-sitter npm packages (~441MB, `du -sch` of `node_modules/tree-sitter*`, 2026-10-31); the gate is silently off when the tree-sitter CLI is missing (`scripts/worker-service.cjs`: `sWr(...,()=>WLe().loadable)` returns false, so no deny, when `WLe` reports the CLI not found or not loadable; verified by `grep -o '.\{200\}loadable.\{200\}'`).
- Savings claims (4-8x, 11-18x) are vendor estimates from `skills/smart-explore/SKILL.md:145`, not measured. Source: claude-mem 15.4.0 plugin (`~/.claude/plugins/cache/thedotmack/claude-mem/15.4.0/`).
- `knowledge/global/claude-mem.md` gives only "~10x" for search (progressive disclosure), not the figures above.

## Rejected

- **Outline tool:** regex per language is imprecise; `grep -n` already gives an outline.
- **Read gate:** needs a tool to redirect to; here most >32KB files are docs/html meant to be read whole (`docs/map.md`, 33KB, is read whole by design).
- **tree-sitter:** new external dependency, ~441MB native, needs an ADR, violates the no-npm-deps rule.
- **`graphify --graph <main>`:** graph reflects main, not the branch; the path must be derived.

## Storage half

Handled by the curate writer's `in-repo` reject (`agent-skills/curate/agents/curate-writer.md:25`, `bin/curate-repo-grep.mjs`).
The guard reached main 2026-10-30 (PR #180). about 31 of 114 notes (regex `bin/[a-z-]*\.mjs`; count varies 31-34 with the pattern; `rg -l 'bin/[a-z-]*\.mjs' ~/bank/knowledge/luna-bank-framework | wc -l` gives 31) in `knowledge/luna-bank-framework` cite `bin/*.mjs` and all predate it: backfill cleanup, not evidence the guard fails.
Not fixed here (memory storage out of scope); tracked in backlog item `verify-curate-in-repo-guard-on-next-run-and-backfill-repo-vi` (work/luna-bank-framework/backlog/).

## Reopen when

Large whole-file reads (>300 lines or >32KB code) are measured in OTHER repos where agents run with the bank, after the graphify worktree note is in effect.
Smallest build then: a no-dependency Read-gate hook whose deny message points to `grep -n` + offset/limit.
Note: the CLAUDE.md edit is repo-local; other repos get no graphify instruction (covered by this trigger).

## Dissent / risks

- Evidence base is one mostly-small-file repo.
- Advice is not enforcement.
